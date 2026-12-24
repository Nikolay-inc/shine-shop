// npm run icons — the icon and the splash screen of both apps, drawn in code (scripts/iconPage.ts): renders the pictures
// in Chrome and cuts them into ios/App/App/Assets.xcassets and android/app/src/main/res. The big originals for the
// stores' pages go to artifacts/store.
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { artist, withChrome } from './artPage';

const IOS = 'ios/App/App/Assets.xcassets', RES = 'android/app/src/main/res';
/** Densities of Android: the old square icon is 48 dp, the layers of the adaptive one 108 dp. */
const DPI = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

async function save(img: sharp.Sharp, file: string) {
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  const buf = await img.png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(file, buf);
  console.log(`${file} ${(buf.length / 1024).toFixed(0)} KB`);
}

void withChrome(async (browser, url) => {
  const art = await artist(browser, url);
  const [icon, foreground, background, monochrome, splash] = [await art('icon', 1024), await art('foreground', 864), await art('background', 864), await art('monochrome', 864), await art('splash', 2048)];
  // App Store refuses an icon with transparency
  await save(sharp(icon).flatten({ background: '#06140f' }).removeAlpha(), `${IOS}/AppIcon.appiconset/AppIcon-512@2x.png`);
  await save(sharp(splash).removeAlpha(), `${IOS}/Splash.imageset/splash.png`);
  for (const [dpi, k] of Object.entries(DPI)) {
    const at = `${RES}/mipmap-${dpi}`, n = 48 * k, round = Buffer.from(`<svg width="${n}" height="${n}"><circle cx="${n / 2}" cy="${n / 2}" r="${n / 2}"/></svg>`);
    const square = Buffer.from(`<svg width="${n}" height="${n}"><rect width="${n}" height="${n}" rx="${n * 0.2}"/></svg>`);
    await save(sharp(icon).resize(n).composite([{ input: square, blend: 'dest-in' }]), `${at}/ic_launcher.png`);
    await save(sharp(icon).resize(n).composite([{ input: round, blend: 'dest-in' }]), `${at}/ic_launcher_round.png`);
    await save(sharp(foreground).resize(108 * k), `${at}/ic_launcher_foreground.png`);
    await save(sharp(background).resize(108 * k).removeAlpha(), `${at}/ic_launcher_background.png`);
    await save(sharp(monochrome).resize(108 * k), `${at}/ic_launcher_monochrome.png`);
  }
  await save(sharp(icon).removeAlpha(), 'artifacts/store/icon-1024.png');
  await save(sharp(icon).resize(512).removeAlpha(), 'artifacts/store/icon-google-512.png');
});
