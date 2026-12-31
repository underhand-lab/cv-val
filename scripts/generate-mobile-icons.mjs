import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const capacitorAssetsRequire = createRequire(require.resolve('@capacitor/assets/package.json'));
const sharp = capacitorAssetsRequire('sharp');

const source = fileURLToPath(new URL('../icons/cv-val.png', import.meta.url));
const androidResources = new URL('../frontend/mobile/android/app/src/main/res/', import.meta.url);
const iosIcon = new URL('../frontend/mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', import.meta.url);

const androidIconSizes = {
    ldpi: [36, 81],
    mdpi: [48, 108],
    hdpi: [72, 162],
    xhdpi: [96, 216],
    xxhdpi: [144, 324],
    xxxhdpi: [192, 432],
};

await Promise.all([
    sharp(source).resize(1024, 1024).flatten({ background: '#ffffff' })
        .png().toFile(fileURLToPath(iosIcon)),
    ...Object.entries(androidIconSizes).map(async ([density, [launcherSize, foregroundSize]]) => {
        const destination = (name) => fileURLToPath(new URL(`mipmap-${density}/${name}.png`, androidResources));
        const radius = launcherSize / 2;
        const circle = Buffer.from(
            `<svg width="${launcherSize}" height="${launcherSize}"><circle cx="${radius}" cy="${radius}" r="${radius}" fill="white"/></svg>`,
        );
        const launcher = await sharp(source).resize(launcherSize, launcherSize).png().toBuffer();

        await Promise.all([
            sharp(launcher).toFile(destination('ic_launcher')),
            sharp(launcher).composite([{ input: circle, blend: 'dest-in' }]).toFile(destination('ic_launcher_round')),
            sharp(source).resize(foregroundSize, foregroundSize).png().toFile(destination('ic_launcher_foreground')),
        ]);
    }),
]);
