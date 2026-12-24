// The build number of the app (CFBundleVersion / versionCode): one more with every `npm run build:app`, kept in
// app-build.json (in git), shared by iOS and Android. `-- --build 42` sets it (a store has already taken that number),
// `-- --keep` leaves it. The version itself comes from package.json. Both go into the Xcode project here; Gradle reads
// the two files itself (android/app/build.gradle).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'app-build.json';
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const prev = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as { build: number }).build : 0;
const at = process.argv.indexOf('--build');
const asked = at > 0 ? Number(process.argv[at + 1]) : prev + 1;
if (at > 0 && !(Number.isInteger(asked) && asked > prev)) {
  console.error(`--build: a whole number above ${prev} is needed, the stores never take a smaller one`);
  process.exit(1);
}
const build = process.argv.includes('--keep') && prev ? prev : asked;
writeFileSync(FILE, `${JSON.stringify({ version, build }, null, 2)}\n`);

const pbx = 'ios/App/App.xcodeproj/project.pbxproj';
if (existsSync(pbx)) {
  const s = readFileSync(pbx, 'utf8');
  writeFileSync(pbx, s.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`).replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`));
}
console.log(`Shine Shop ${version}, build ${build}`);
