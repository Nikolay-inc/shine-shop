// Where the JDK and the Android SDK are: JAVA_HOME and ANDROID_HOME, else the usual places of Android Studio and Homebrew.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const first = (list: (string | undefined)[]) => list.find((p) => p && existsSync(p)) ?? '';

export const javaHome = () =>
  first([process.env.JAVA_HOME, '/Applications/Android Studio.app/Contents/jbr/Contents/Home', ...[21, 17].map((v) => `/opt/homebrew/opt/openjdk@${v}/libexec/openjdk.jdk/Contents/Home`)]);

export const sdkRoot = () =>
  first([process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'Library/Android/sdk'), '/opt/homebrew/share/android-commandlinetools', join(homedir(), 'Android/Sdk')]);

/** The newest build-tools (apksigner, zipalign). */
export function buildTools(): string {
  const dir = join(sdkRoot(), 'build-tools');
  const v = existsSync(dir) ? readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1) : undefined;
  return v ? join(dir, v) : '';
}

/** The environment for Gradle; writes android/local.properties (not in git). */
export function androidEnv(): NodeJS.ProcessEnv {
  const java = javaHome(), sdk = sdkRoot();
  if (!java) throw new Error('no JDK 17+: install Android Studio or `brew install openjdk@21`');
  if (!sdk) throw new Error('no Android SDK: install Android Studio');
  writeFileSync('android/local.properties', `sdk.dir=${sdk}\n`);
  return { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk, PATH: `${join(java, 'bin')}:${join(sdk, 'platform-tools')}:${process.env.PATH}` };
}
