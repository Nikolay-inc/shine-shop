// npm run ios:check — is the iOS project ready for an archive: TestFlight by default, `-- --store` for the App Store.
// Reads the project, then starts the Release build on a fresh iPhone and iPad simulator (scripts/launch-check.ts;
// `-- --no-launch` leaves that out).
import { existsSync, readFileSync } from 'node:fs';
import { launchCheck } from './launch-check';
import { adProblems, APP_ID, appEnv, bundleProblems, debugMenuProblems, firebaseProblems, purchaseProblems, readBundle, report, secretsInGit, sentryProblems } from './releaseChecks';

const store = process.argv.includes('--store');
const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const env = appEnv();
const r = report(store ? 'App Store' : 'TestFlight');
const app = 'ios/App/App', pbx = read('ios/App/App.xcodeproj/project.pbxproj'), plist = read(`${app}/Info.plist`), privacy = read(`${app}/PrivacyInfo.xcprivacy`);
const { version } = JSON.parse(read('package.json')) as { version: string };
const { build } = JSON.parse(read('app-build.json')) as { build: number };
const off = (key: string) => new RegExp(`<key>${key}</key>\\s*<false/>`).test(plist);

r.is(`version ${version}, build ${build} in the Xcode project`, pbx.includes(`MARKETING_VERSION = ${version};`) && pbx.includes(`CURRENT_PROJECT_VERSION = ${build};`));
r.is(`bundle id ${APP_ID}`, pbx.includes(`PRODUCT_BUNDLE_IDENTIFIER = ${APP_ID};`));
r.check('signing', /DEVELOPMENT_TEAM = [A-Z0-9]{10};/.test(pbx) ? [] : ['no team: Xcode → App → Signing & Capabilities → Team']);
r.is('no question about encryption at the upload', off('ITSAppUsesNonExemptEncryption'));
// Apple refuses NSPrivacyTracking = true without a list of domains (ITMS-91064)
r.is('privacy manifest in the app', pbx.includes('PrivacyInfo.xcprivacy in Resources') && !/<key>NSPrivacyTracking<\/key>\s*<true\/>/.test(privacy));
r.is('the question about tracking, ad networks', plist.includes('NSUserTrackingUsageDescription') && (plist.match(/\.skadnetwork<\/string>/g) ?? []).length >= 50);
r.is('no statistics before the player agrees', off('FIREBASE_ANALYTICS_COLLECTION_ENABLED'));
const icon = readFileSync(`${app}/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`);
r.is('icon 1024×1024 without transparency', icon.readUInt32BE(16) === 1024 && icon.readUInt32BE(20) === 1024 && icon[25] === 2);

const firebase = `${app}/GoogleService-Info.plist`;
r.check('Firebase', [...firebaseProblems(existsSync(firebase) ? read(firebase) : null, firebase), ...(existsSync(firebase) && !pbx.includes('GoogleService-Info.plist in Resources') ? ['the file is not in the target App: drag it into Xcode'] : [])]);
r.check('AdMob', adProblems(env, 'ios', store, /<key>GADApplicationIdentifier<\/key>\s*<string>([^<]*)</.exec(plist)?.[1] ?? ''));
r.check('RevenueCat', purchaseProblems(env, 'ios'));
r.check('Sentry', sentryProblems(env, store));
r.check('debug menu', debugMenuProblems(env, store));
const bundle = readBundle(`${app}/public`);
r.check('the game inside the app', bundleProblems(bundle.html, bundle.js, env, 'ios'));
r.check('no keys in git', secretsInGit());
void (async () => {
  if (!process.argv.includes('--no-launch')) r.check('starts on a clean iPhone and iPad', await launchCheck());
  r.done();
})();
