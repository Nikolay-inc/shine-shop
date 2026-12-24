// npm run android:bundle — the signed AAB for Google Play in artifacts/android/: the web part, cap sync, Gradle.
// The build number stays the one of app-build.json (`npm run build:app` or `version:bump` raises it, shared with iOS).
// `-- --try` — the same release build (R8 and all) as an APK signed with the debug key: to try it on an emulator or a
// phone, also without the upload key. Play does not take it.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { androidEnv, buildTools } from './android-env';

const attempt = process.argv.includes('--try');
const props = existsSync('android/keystore.properties') ? readFileSync('android/keystore.properties', 'utf8') : '';
const key = /^storeFile=(.+)$/m.exec(props)?.[1].trim();
// (Gradle would build an unsigned AAB without a word)
if (!attempt && (!key || !existsSync(`android/${key}`))) {
  console.error('no upload key: android/keystore.properties and the file it names (docs/release-checklist.md)');
  process.exit(1);
}
const env = androidEnv();
const run = (cmd: string, args: string[], cwd = '.') => execFileSync(cmd, args, { stdio: 'inherit', cwd, env });
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const { build } = JSON.parse(readFileSync('app-build.json', 'utf8')) as { build: number };
run('npx', ['tsc', '--noEmit']);
run('npx', ['vite', 'build', '--mode', 'app']);
run('npx', ['cap', 'sync', 'android']);
run('./gradlew', ['--no-daemon', attempt ? 'assembleRelease' : 'bundleRelease'], 'android');
mkdirSync('artifacts/android', { recursive: true });
const name = `artifacts/android/shine-shop-${version}-${build}`;
if (attempt) {
  const dir = 'android/app/build/outputs/apk/release';
  const apk = [`${dir}/app-release-unsigned.apk`, `${dir}/app-release.apk`].find(existsSync)!;
  run(join(buildTools(), 'zipalign'), ['-f', '-P', '16', '4', apk, `${name}-try.apk`]);
  run(join(buildTools(), 'apksigner'), ['sign', '--ks', join(homedir(), '.android/debug.keystore'), '--ks-pass', 'pass:android', `${name}-try.apk`]);
  console.log(`\n✓ ${name}-try.apk (debug key, not for Play)`);
} else {
  copyFileSync('android/app/build/outputs/bundle/release/app-release.aab', `${name}.aab`);
  console.log(`\n✓ ${name}.aab\nnow npm run android:check`);
}
