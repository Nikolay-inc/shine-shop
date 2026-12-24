// The Release build starts on a clean iPhone and iPad with the newest iOS, is alive 20 seconds later and shows the game,
// not the splash screen (an iPad runs it in a phone's window: the app is for iPhone only). App Review
// refuses an app that closes at once, and a simulator that has had the app before may hide it. The simulators are
// made for the check, one after the other, and deleted at the end. Screenshots — artifacts/ios-launch/.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { APP_ID } from './releaseChecks';

interface DeviceType {
  identifier: string;
  name: string;
}
interface Runtime {
  identifier: string;
  version: string;
  platform: string;
  isAvailable: boolean;
  supportedDeviceTypes: DeviceType[];
}

const ALIVE_SECONDS = 20;
/** A loaded Mac: the simulator is slow, the game may need longer than on a phone. */
const GAME_SECONDS = 120;
const run = (cmd: string, args: string[], timeout = 300_000) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20, timeout });
const simctl = (...args: string[]) => run('xcrun', ['simctl', ...args]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function targets(): { runtime: Runtime; devices: DeviceType[] } {
  const all = (JSON.parse(simctl('list', 'runtimes', '-j')) as { runtimes: Runtime[] }).runtimes;
  const runtime = all.filter((r) => r.platform === 'iOS' && r.isAvailable).sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true })).at(-1);
  if (!runtime) throw new Error('no iOS simulator is installed: xcodebuild -downloadPlatform iOS');
  const newest = (re: RegExp) => runtime.supportedDeviceTypes.map((t) => [Number(re.exec(t.name)?.[1] ?? 0), t] as const).filter(([n]) => n).sort((a, b) => b[0] - a[0])[0]?.[1];
  return { runtime, devices: [newest(/^iPhone (\d+) Pro$/), newest(/^iPad Air .*\(M(\d+)\)/)].filter((d): d is DeviceType => !!d) };
}

/** The splash is one dark colour above the home bar; the game has its tabs there. */
async function gameShown(png: string) {
  const { width, height } = await sharp(png).metadata();
  const strip = { left: Math.round(width! * 0.35), top: Math.round(height! * 0.87), width: Math.round(width! * 0.3), height: Math.round(height! * 0.08) };
  const { channels } = await sharp(await sharp(png).extract(strip).toBuffer()).stats();
  return Math.max(...channels.slice(0, 3).map((c) => c.stdev)) > 8;
}

async function start(app: string, runtime: Runtime, type: DeviceType): Promise<string | null> {
  const label = `${type.name}, iOS ${runtime.version}`;
  const id = simctl('create', `shine-shop-check ${type.name}`, type.identifier, runtime.identifier).trim();
  try {
    simctl('boot', id);
    simctl('bootstatus', id, '-b');
    simctl('install', id, app);
    simctl('launch', id, APP_ID);
    for (let i = 0; i < ALIVE_SECONDS; i++) {
      await sleep(1000);
      if (!simctl('spawn', id, 'launchctl', 'list').includes(`UIKitApplication:${APP_ID}`)) return `${label}: the app closed ${i + 1} s after the start`;
    }
    const png = `artifacts/ios-launch/${type.name.replace(/[^\w.-]+/g, '_')}.png`;
    const from = Date.now();
    for (;;) {
      simctl('io', id, 'screenshot', png);
      if (await gameShown(png)) break;
      if (Date.now() - from > GAME_SECONDS * 1000) return `${label}: still the splash screen after ${ALIVE_SECONDS + GAME_SECONDS} s (${png})`;
      await sleep(3000);
    }
    console.log(`  ${label}: the game is on the screen`);
    return null;
  } finally {
    try {
      simctl('shutdown', id);
    } catch {
      /* it did not get as far as starting */
    }
    simctl('delete', id);
  }
}

export async function launchCheck(): Promise<string[]> {
  if (!existsSync('ios/App/App/public/index.html')) return ['the web part is not built: npm run cap:sync'];
  mkdirSync('artifacts/ios-launch', { recursive: true });
  const derived = mkdtempSync(join(tmpdir(), 'shine-shop-launch-'));
  const out: string[] = [];
  try {
    const { runtime, devices } = targets();
    console.log('… building Release for the simulator');
    run('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release', '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', derived, 'CODE_SIGNING_ALLOWED=NO', '-quiet', 'build'], 1_800_000);
    for (const d of devices) {
      const bad = await start(join(derived, 'Build/Products/Release-iphonesimulator/App.app'), runtime, d);
      if (bad) out.push(bad);
    }
  } catch (e) {
    const { message, stderr } = e as Error & { stderr?: string };
    out.push(`${message.split('\n')[0]}${stderr ? `\n${stderr.split('\n').filter((l) => /error/i.test(l)).slice(0, 5).join('\n')}` : ''}`);
  } finally {
    rmSync(derived, { recursive: true, force: true });
  }
  return out;
}
