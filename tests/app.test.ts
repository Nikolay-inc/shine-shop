// 11.1: the store app — its storage, the reminder, what the sound does after iOS, and the native projects themselves.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createState, defaultProfile, normalizeProfile, PRODUCT_KEYS, QUIET_FROM, QUIET_TO, reminderAt, SaveService, type KV } from '../src/core';
import { prefsStorage, type PrefsPlugin } from '../src/app/prefs';
import { Reminder, REMINDER_ID, type NotificationsPlugin } from '../src/app/reminder';
import { Sound } from '../src/audio/sound';
import { productId } from '../src/monetization/config';
import { sentryEnvironment } from '../src/monitoring/rules';
import { fakeContext } from './fakeAudio';

const read = (f: string) => readFileSync(f, 'utf8');

describe('the save in the system storage', () => {
  const plugin = (start: Record<string, string> = {}) => {
    const disk = new Map(Object.entries(start));
    const writes: string[] = [];
    const p: PrefsPlugin = {
      keys: async () => ({ keys: [...disk.keys()] }),
      get: async ({ key }) => ({ value: disk.get(key) ?? null }),
      set: async ({ key, value }) => (writes.push(key), void disk.set(key, value)),
      remove: async ({ key }) => void disk.delete(key),
    };
    return { p, disk, writes };
  };

  it('what is written goes to the system at once: a reload right after it loses nothing', async () => {
    const { p, disk, writes } = plugin();
    const saves = new SaveService(await prefsStorage(p), () => 5);
    const { data } = saves.load();
    data.state.economy.coins = 77;
    saves.save(data);
    expect(JSON.parse(disk.get('shine-shop/save')!).state.economy.coins).toBe(77); // no waiting
    saves.save(data);
    expect(writes).toHaveLength(1); // the same text is not written again
    const again = new SaveService(await prefsStorage(p)).load();
    expect(again.isNew).toBe(false);
    expect(again.data.state.economy.coins).toBe(77);
    saves.reset();
    expect(disk.has('shine-shop/save')).toBe(false);
  });

  it('a system that refuses to write does not stop the game', async () => {
    const { p } = plugin({ a: '1' });
    p.set = () => Promise.reject(new Error('full'));
    const kv: KV = await prefsStorage(p);
    kv.setItem('a', '2');
    expect(kv.getItem('a')).toBe('2');
    kv.removeItem('a');
    expect(kv.getItem('a')).toBeNull();
  });
});

describe('«the helpers have earned the maximum»', () => {
  const TZ = 'Europe/Kyiv';
  const at = (h: number, min = 0) => Date.UTC(2026, 6, 10, h - 3, min); // Kyiv is UTC+3 in July
  const state = () => {
    const s = createState(1);
    s.helpers.bench = 1;
    return s;
  };

  it('comes at the offline cap, which grows with the furniture', () => {
    const s = state();
    expect(reminderAt(s, at(12), TZ)).toBe(at(14));
    s.workshopFurniture = 3;
    expect(reminderAt(s, at(12), TZ)).toBe(at(17));
  });

  it('never at night: waits for the morning', () => {
    const s = state();
    expect(reminderAt(s, at(20, 30), TZ)).toBe(at(24 + QUIET_TO));
    expect(reminderAt(s, at(23, 10), TZ)).toBe(at(24 + QUIET_TO));
    expect(reminderAt(s, at(2, 45), TZ)).toBe(at(QUIET_TO));
    expect(reminderAt(s, at(QUIET_TO - 2), TZ)).toBe(at(QUIET_TO));
    expect(reminderAt(s, at(QUIET_FROM - 3, 59), TZ)).toBe(at(QUIET_FROM - 1, 59));
  });

  it('nobody works — nothing to say; showcases count too', () => {
    const s = createState(1);
    expect(reminderAt(s, at(12), TZ)).toBeNull();
    s.display[0] = { itemId: 'mug', rarity: 'rare', golden: false, price: 100 } as never;
    expect(reminderAt(s, at(12), TZ)).toBe(at(14));
  });

  it('off by default; the answer is kept', () => {
    expect(defaultProfile().reminder).toBe(false);
    expect(normalizeProfile({ name: 'a' }).reminder).toBe(false);
    expect(normalizeProfile({ name: 'a' }).vibration).toBe(true);
    expect(normalizeProfile({ reminder: true, vibration: false })).toMatchObject({ reminder: true, vibration: false });
  });

  const plugin = (display = 'granted', answer = display) => {
    const calls: string[] = [];
    let sent: { id: number; schedule: { at: Date } }[] = [];
    const p: NotificationsPlugin = {
      checkPermissions: async () => ({ display }),
      requestPermissions: async () => (calls.push('ask'), { display: answer }),
      createChannel: async () => void calls.push('channel'),
      schedule: async (o) => (calls.push('schedule'), (sent = o.notifications as typeof sent)),
      cancel: async (o) => void calls.push(`cancel ${o.notifications[0].id}`),
    };
    return { p, calls, sent: () => sent };
  };

  it('asks the system only when it has not agreed yet', async () => {
    const yes = plugin();
    expect(await new Reminder(yes.p, false).allow()).toBe(true);
    expect(yes.calls).toEqual([]);
    const asked = plugin('prompt', 'granted');
    expect(await new Reminder(asked.p, false).allow()).toBe(true);
    expect(asked.calls).toEqual(['ask']);
    expect(await new Reminder(plugin('denied').p, false).allow()).toBe(false);
    expect(await new Reminder(undefined, false).allow()).toBe(false); // the site
  });

  it('one notification with one id; a quick return takes it back after it was set', async () => {
    const { p, calls, sent } = plugin();
    const r = new Reminder(p, true);
    void r.set(1000);
    await r.clear();
    expect(calls).toEqual(['channel', 'schedule', `cancel ${REMINDER_ID}`]);
    expect(sent()[0]).toMatchObject({ id: REMINDER_ID, schedule: { at: new Date(1000) } });
  });

  it('without the permission nothing is set, a broken service does not throw', async () => {
    const no = plugin('denied');
    await new Reminder(no.p, false).set(1);
    expect(no.calls).toEqual([]);
    const { p } = plugin();
    p.schedule = () => Promise.reject(new Error('x'));
    const r = new Reminder(p, false);
    await r.set(1);
    await r.clear();
  });
});

describe('sound after the background of iOS', () => {
  let sound: Sound | null = null;
  afterEach(() => sound?.dispose());

  it('«interrupted» (a call, an alarm) is woken like «suspended»; a refusal waits for the next touch', async () => {
    const ctx = fakeContext();
    sound = new Sound(() => ctx as unknown as AudioContext);
    sound.unlock();
    sound.hide();
    (ctx as { state: string }).state = 'interrupted';
    const resume = vi.spyOn(ctx, 'resume').mockRejectedValueOnce(new Error('NotAllowedError'));
    sound.show();
    await Promise.resolve();
    expect(ctx.state).toBe('interrupted');
    sound.unlock();
    expect(resume).toHaveBeenCalledTimes(2);
    expect(ctx.state).toBe('running');
  });
});

describe('the native projects', () => {
  const pkg = JSON.parse(read('package.json')) as { version: string };
  const { version, build } = JSON.parse(read('app-build.json')) as { version: string; build: number };
  const pbx = read('ios/App/App.xcodeproj/project.pbxproj'), plist = read('ios/App/App/Info.plist'), manifest = read('android/app/src/main/AndroidManifest.xml');

  it('one id, one version, one build number', () => {
    expect(read('capacitor.config.ts')).toContain("appId: 'com.severgames.shineshop'");
    expect([...pbx.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((m) => m[1])).toEqual(['com.severgames.shineshop', 'com.severgames.shineshop']);
    expect(read('android/app/build.gradle')).toContain('applicationId "com.severgames.shineshop"');
    expect(version).toBe(pkg.version);
    expect([...pbx.matchAll(/MARKETING_VERSION = ([^;]+);/g)].every((m) => m[1] === version)).toBe(true);
    expect([...pbx.matchAll(/CURRENT_PROJECT_VERSION = ([^;]+);/g)].every((m) => m[1] === String(build))).toBe(true);
  });

  it('portrait only; statistics off until the player agrees; the scene life cycle iOS 27 demands', () => {
    const turns = /<key>UISupportedInterfaceOrientations<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)![1];
    expect([...turns.matchAll(/<string>(\w+)<\/string>/g)].map((m) => m[1])).toEqual(['UIInterfaceOrientationPortrait']);
    expect(manifest).toContain('android:screenOrientation="portrait"');
    expect(plist).toMatch(/<key>FIREBASE_ANALYTICS_COLLECTION_ENABLED<\/key>\s*<false\/>/);
    expect(manifest).toMatch(/firebase_analytics_collection_enabled" android:value="false"/);
    expect(plist).toContain('$(PRODUCT_MODULE_NAME).SceneDelegate');
    expect(read('ios/App/App/AppDelegate.swift')).toMatch(/class SceneDelegate: UIResponder, UIWindowSceneDelegate/);
  });

  it('iOS 27: the page answers the questions of the bridge itself and does not wait for the system (Б26)', () => {
    expect(read('ios/App/App/Base.lproj/Main.storyboard')).toMatch(/customClass="GameViewController" customModule="App"/);
    const js = /answers = """\n([\s\S]*?)\n {4}"""/.exec(read('ios/App/App/AppDelegate.swift'))![1];
    const asked: string[] = [];
    const win = { prompt: (t: string) => (asked.push(t), 'system') };
    new Function('window', js)(win);
    // what Capacitor's bridge asks before the first line of the page: it must not reach the system
    const bridge = read('node_modules/@capacitor/ios/Capacitor/Capacitor/assets/native-bridge.js');
    const types = ['CapacitorCookies.isEnabled', 'CapacitorHttp'];
    for (const type of types) {
      expect(bridge).toContain(`type: '${type}'`);
      expect(win.prompt(JSON.stringify({ type }))).toBe('false');
    }
    expect(bridge.match(/type: 'Capacitor[\w.]+'/g)!.length).toBe(4); // and get / set of the cookies, which are off
    expect(asked).toEqual([]);
    expect(win.prompt('hello')).toBe('system');
    expect(read('capacitor.config.ts')).not.toMatch(/CapacitorCookies|CapacitorHttp/); // off, as the page answers
  });

  it('the question about tracking is in every language; test products are the ones of the game', () => {
    for (const l of ['en', 'ru', 'uk']) expect(read(`ios/App/App/${l}.lproj/InfoPlist.strings`)).toMatch(/"NSUserTrackingUsageDescription" = ".{20,}";/);
    const products = (JSON.parse(read('ios/App/ShineShop.storekit')) as { products: { productID: string }[] }).products.map((p) => p.productID);
    expect(products.sort()).toEqual(PRODUCT_KEYS.map(productId).sort());
  });

  it('nothing of the model game is left', () => {
    for (const f of ['ios/App/App.xcodeproj/project.pbxproj', 'ios/App/App/Info.plist', 'ios/App/App/AppDelegate.swift', 'android/app/build.gradle', 'android/app/src/main/AndroidManifest.xml', 'capacitor.config.ts']) expect(read(f), f).not.toMatch(/glowtrail/i);
  });

  it('the site has no line of Capacitor: its plugins are only behind the app build', () => {
    expect(read('src/main.ts')).toMatch(/import\.meta\.env\.MODE === 'app' \? import\('\.\/app\/native'\)/);
  });

  it('a report says which app it came from', () => {
    expect(sentryEnvironment({}, { platform: 'ios' })).toBe('testflight');
    expect(sentryEnvironment({}, { platform: 'android' })).toBe('closed-test');
    expect(sentryEnvironment({ VITE_SENTRY_ENV: 'production' }, { platform: 'ios' })).toBe('production');
    expect(sentryEnvironment({ VITE_SENTRY_ENV: 'production' }, { platform: 'ios', debug: true })).toBe('development');
  });
});
