// npm run android:check — is the AAB of `npm run android:bundle` ready for the closed test of Google Play;
// `-- --store` for the release to everybody.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { adProblems, APP_ID, appEnv, bundleProblems, debugMenuProblems, elfLoadAlign, firebaseProblems, manifestProblems, purchaseProblems, readBundle, report, secretsInGit, sentryProblems } from './releaseChecks';

const store = process.argv.includes('--store');
const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const env = appEnv();
const r = report(store ? 'Google Play' : 'Google Play, closed test');
const { version } = JSON.parse(read('package.json')) as { version: string };
const { build } = JSON.parse(read('app-build.json')) as { build: number };
const res = 'android/app/src/main/res';

r.is(`application id ${APP_ID}`, read('android/app/build.gradle').includes(`applicationId "${APP_ID}"`));
r.is('icon with a layer for themed icons, notification icon', /<monochrome/.test(read(`${res}/mipmap-anydpi-v26/ic_launcher.xml`)) && existsSync(`${res}/mipmap-xxxhdpi/ic_launcher_monochrome.png`) && existsSync(`${res}/drawable/ic_stat_shine.xml`));
const google = 'android/app/google-services.json';
r.check('Firebase', firebaseProblems(existsSync(google) ? read(google) : null, google));
r.check('AdMob', adProblems(env, 'android', store, env.ADMOB_ANDROID_APP_ID ?? ''));
r.check('RevenueCat', purchaseProblems(env, 'android'));
r.check('Sentry', sentryProblems(env, store));
r.check('debug menu', debugMenuProblems(env, store));
const bundle = readBundle('android/app/src/main/assets/public');
r.check('the game inside the app', bundleProblems(bundle.html, bundle.js, env, 'android'));
r.check('no keys in git', secretsInGit());

const aab = `artifacts/android/shine-shop-${version}-${build}.aab`;
if (!existsSync(aab)) r.check('AAB', [`no ${aab}: npm run android:bundle`]);
else {
  const files = execFileSync('unzip', ['-Z1', aab], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n');
  r.is('AAB is signed', files.some((f) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/.test(f)));
  r.is('names for the stacks of Play (R8 mapping)', files.includes('BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map'));
  const small = files.filter((f) => /^base\/lib\/[^/]+\/[^/]+\.so$/.test(f)).filter((f) => (elfLoadAlign(execFileSync('unzip', ['-p', aab, f], { maxBuffer: 256 << 20 })) ?? 16384) < 16384);
  r.check('native libraries for 16 KB pages', small);
  const merged = 'android/app/build/intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml';
  r.check('manifest of the built app', manifestProblems(read(merged)));
}
r.done();
