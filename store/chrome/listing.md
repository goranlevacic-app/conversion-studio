# Chrome Web Store listing — Conversion Studio Reader

Paste these into the Developer Dashboard (Store listing, Privacy practices). Images are in this folder.

## Store listing

- **Name:** Conversion Studio Reader
- **Summary (max 132 characters):** Capture and audit any web page at phone, tablet and desktop sizes for Conversion Studio, in your own browser.
- **Category:** Developer Tools
- **Language:** English
- **Homepage:** https://goranlevacic-app.github.io/conversion-studio/
- **Support:** https://github.com/goranlevacic-app/conversion-studio/issues
- **Images:** `screenshot-1.png` … `screenshot-4.png` (1280×800), `promo-small.png` (440×280), icon from the extension (128×128).

### Description

Conversion Studio Reader lets the free Conversion Studio web app audit a live web page the way people really see it.

When you start an audit in Conversion Studio (or press "Audit this page" in the toolbar), the extension loads the page at the phone, tablet and desktop sizes you pick, takes full-page screenshots, and measures layout, text, colours, accessibility, keyboard focus and loading speed. Conversion Studio then shows each finding on the page, says whether it was measured or is a judgement, and explains what to change.

You can also:
• audit a tab that is already open (for pages behind a login),
• record a journey by clicking through a site, to map and check the flow,
• preview an optimised version of the page with fixes applied, and re-measure it.

Private by design: everything happens in your own browser. Screenshots and measurements go only to the Conversion Studio tab that asked for them. Nothing is sent to us or anyone else, and there are no analytics.

## Privacy practices

- **Single purpose:** Capture and measure web pages that the user chooses, for design and usability audits in the Conversion Studio web app.
- **Permission justifications:**
  - `debugger`: Emulates phone, tablet and desktop screen sizes for the page the user chose, takes full-page screenshots, and measures loading performance and keyboard focus. Attached only to the tab or window opened for a capture the user started, and detached when it ends.
  - `tabs`: Opens the page the user asked to capture, lists open tabs when the user chooses to audit one of them, and opens Conversion Studio from the toolbar popup.
  - `scripting`: Reads the layout, text, colours and structure of the page being captured; during a journey recording the user started, notes the text of the link or button clicked.
  - `storage`: Keeps the state of a journey recording (session storage) while the user clicks through a site, and, if the user connects PostHog, their PostHog address, project number and personal API key (local storage), so the key never has to be kept by the web page.
  - **Host permissions (all sites):** The user can audit a page on any website, so the extension must be able to open and read the site they name. It reads a site only when the user starts a capture or recording.
- **Remote code:** No, the extension does not use remote code.
- **Data usage:** The extension does not send data to the developer. Captured page content is passed only to the Conversion Studio page in the same browser that requested it. If the user connects PostHog, the extension stores their PostHog API key on the device and sends it only to the PostHog address the user entered, to run the read-only queries the user asks for. Tick **Authentication information** (the user's own PostHog key, handled as described); certify the three disclosures (not sold, not used for unrelated purposes, not used for creditworthiness).
- **Privacy policy URL:** https://goranlevacic-app.github.io/conversion-studio/privacy.html

## Package to upload

`conversion-studio-reader-store.zip` from `dist/` after `npm run build` (also on the site). It has `manifest.json` at its root, as the store requires. The other zip, with a top folder, is for unpacked installs.
