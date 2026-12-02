# Publishing checklist

Everything needed to publish the Reader extension and the Figma plugin. The images are generated from the real, built product: `npm run build && node e2e/store-assets.mjs`.

## Chrome Web Store (Reader extension)

1. Sign in at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) and register as a developer (one-time registration fee; verify your email).
2. **New item** → upload `conversion-studio-reader-store.zip` (version from `extension/manifest.json`).
3. Fill **Store listing** and **Privacy practices** from [`chrome/listing.md`](chrome/listing.md); upload the images in `chrome/`.
4. Distribution: Public. Submit for review. The `debugger` permission and all-sites access mean a closer review; the justifications in the listing explain each one.
5. After approval, put the store link in the app (`EXTENSION_ZIP` notices in `src/live/extension.ts`) so installs no longer need Developer mode.

## Figma Community (plugin)

1. Follow *Before publishing* in [`figma/listing.md`](figma/listing.md) to get a Figma-issued plugin id.
2. Publish from the Figma desktop app with the texts and images in `figma/`.
3. After approval, link the Community page from the Audit's "Import from Figma" panel.

## Privacy policy

Served at https://goranlevacic-app.github.io/conversion-studio/privacy.html (source: `public/privacy.html`). Update its date when the extension's permissions or data handling change.
