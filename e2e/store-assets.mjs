// Generates the Chrome Web Store and Figma Community images from the real, built product:
//   store/chrome/screenshot-1..4.png (1280×800), store/chrome/promo-small.png (440×280)
//   store/figma/cover.png (1920×960), store/figma/icon.png (128×128)
// Run after `npm run build`: node e2e/store-assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { open, servers, ROOT, renderFigmaPayload } from './lib.mjs';
import { scenarios } from './run.mjs';

const CH = path.join(ROOT, 'store', 'chrome'), FG = path.join(ROOT, 'store', 'figma');
fs.mkdirSync(CH, { recursive: true }); fs.mkdirSync(FG, { recursive: true });
const icon = `data:image/png;base64,${fs.readFileSync(path.join(ROOT, 'extension', 'icon128.png')).toString('base64')}`;

/** A store image: the real screen on a quiet background with one line saying what it shows. */
async function frame(ctx, shotPng, title, sub, out, w = 1280, h = 800) {
  const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: h });
  const img = `data:image/png;base64,${shotPng.toString('base64')}`;
  await p.setContent(`<!doctype html><html><body style="margin:0;width:${w}px;height:${h}px;background:#17151f;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#fff;overflow:hidden">
    <div style="display:flex;align-items:center;gap:14px;padding:${Math.round(h * 0.045)}px ${Math.round(w * 0.045)}px 0"><img src="${icon}" style="width:${Math.round(h * 0.06)}px;height:${Math.round(h * 0.06)}px;border-radius:10px"><div><div style="font-size:${Math.round(h * 0.042)}px;font-weight:700;letter-spacing:-.01em">${title}</div><div style="font-size:${Math.round(h * 0.024)}px;color:#c9c4d9;margin-top:4px">${sub}</div></div></div>
    <div style="position:absolute;left:${Math.round(w * 0.045)}px;right:${Math.round(w * 0.045)}px;top:${Math.round(h * 0.17)}px;bottom:0;border-radius:12px 12px 0 0;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.5)"><img src="${img}" style="width:100%;display:block"></div></body></html>`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: out });
  await p.close();
}

const shots = [];
{ // 1–3: the audit of a live page
  const env = await open({ width: 1440, height: 900 });
  await scenarios.audit(env);
  shots.push(['screenshot-1.png', await env.page.screenshot(), 'Audit any live page at every screen size', 'Captured in your own browser at phone, tablet and desktop widths; findings marked on the page']);
  await env.page.getByRole('complementary', { name: 'Audit results' }).getByRole('button').filter({ hasText: /contrast/i }).first().click().catch(() => {});
  await env.page.waitForTimeout(500);
  shots.push(['screenshot-2.png', await env.page.screenshot(), 'Every finding says whether it was measured', 'Evidence, the rule behind it, where it is on the page, and what to change']);
  await env.page.getByRole('region', { name: 'Captured design' }).getByRole('button', { name: 'More', exact: true }).click();
  await env.page.getByRole('menuitem', { name: /^Optimised version/ }).click();
  const dlg = env.page.getByRole('dialog', { name: /Original vs optimised/ });
  await dlg.getByRole('button', { name: /Render optimised version/ }).click();
  await dlg.getByText(/^Resolved \(/).waitFor({ timeout: 240000 });
  await env.page.waitForTimeout(600);
  shots.push(['screenshot-3.png', await env.page.screenshot(), 'See the fixes on the real page, then re-measure', 'The optimised version is rendered live and audited again with the same rules']);
  await env.ctx.close();
}
{ // 4: a recorded journey
  const env = await open({ width: 1440, height: 900 });
  await scenarios.record(env);
  await env.page.waitForTimeout(800);
  shots.push(['screenshot-4.png', await env.page.screenshot(), 'Record a journey and map the flow', 'Click through a site as a customer; dead ends, extra steps and effort per step are checked']);
  // Figma cover: frames sent from Figma, audited.
  await renderFigmaPayload(env.ctx);
  await scenarios.figma(env);
  const app = env.ctx.pages().at(-1);
  await app.setViewportSize({ width: 1600, height: 1000 }); await app.waitForTimeout(600);
  await frame(env.ctx, await app.screenshot(), 'Audit Figma frames like live pages', 'Send to audit · findings and an optimised copy back in Figma', path.join(FG, 'cover.png'), 1920, 960);
  for (const [file, png, title, sub] of shots) await frame(env.ctx, png, title, sub, path.join(CH, file));
  // Small promo tile.
  const t = await env.ctx.newPage(); await t.setViewportSize({ width: 440, height: 280 });
  await t.setContent(`<body style="margin:0;width:440px;height:280px;background:#17151f;color:#fff;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 32px;box-sizing:border-box"><img src="${icon}" style="width:56px;height:56px;border-radius:12px"><div style="font-size:26px;font-weight:700;margin-top:16px;line-height:1.15">Audit any page at<br>every screen size</div><div style="font-size:14px;color:#c9c4d9;margin-top:8px">Conversion Studio Reader</div></body>`);
  await t.screenshot({ path: path.join(CH, 'promo-small.png') });
  await env.ctx.close();
}
fs.copyFileSync(path.join(ROOT, 'extension', 'icon128.png'), path.join(FG, 'icon.png'));
servers.forEach((s) => s.close());
console.log('Store images written to store/chrome and store/figma');
process.exit(0);
