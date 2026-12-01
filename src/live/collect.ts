// Reads a page's DOM into PageFacts. The same function runs in two places:
//  - on a live page, inside the bookmarklet (with layout and computed styles: `win` is the page's window);
//  - in the app, on pasted/uploaded HTML parsed with DOMParser (no layout: `win` is null).
// It must stay SELF-CONTAINED: no imports, no references outside its body, because the bookmarklet
// is built from collectPage.toString(). It only reads; it never changes the page.
import type { PageFacts } from './facts';

export function collectPage(doc: Document, win: Window | null, url: string): PageFacts {
  const PRICE = /(R\$|A\$|CHF|US\$|[€$£¥₹])\s?(\d{1,6}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)|(\d{1,6}(?:[.,]\d{1,2})?)\s?(€|zł|kr|EUR|USD|GBP)/;
  const SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, SVG: 1, HEAD: 1, META: 1, LINK: 1 } as Record<string, 1>;
  const clean = (s: string | null | undefined, n = 300) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const styleOf = (el: Element) => (win ? win.getComputedStyle(el) : null);
  const hiddenAttr = (el: Element | null): boolean => {
    for (let e = el; e; e = e.parentElement) {
      if (e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === 'true') return true;
      const st = (e.getAttribute('style') || '').replace(/\s/g, '');
      if (/display:none|visibility:hidden/.test(st)) return true;
    }
    return false;
  };
  const visible = (el: Element): boolean => {
    if (!win) return !hiddenAttr(el);
    const st = styleOf(el)!;
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const transparent = (c: string) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  // The colour behind an element. Unknown (undefined) when an image or gradient is in the way,
  // because then the real contrast can't be computed from colours alone.
  const bgOf = (el: Element | null): string | undefined => {
    if (!win) return undefined;
    for (let e = el; e; e = e.parentElement) {
      const st = styleOf(e)!;
      if (st.backgroundImage && st.backgroundImage !== 'none') return undefined;
      if (!transparent(st.backgroundColor)) return st.backgroundColor;
    }
    return 'rgb(255, 255, 255)';
  };
  const box = (el: Element) => { if (!win) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + win.scrollX), y: Math.round(r.top + win.scrollY), h: Math.round(r.height), w: Math.round(r.width) }; };
  const fam = (st: CSSStyleDeclaration | null) => (st ? clean(st.fontFamily.split(',')[0].replace(/["']/g, ''), 40) : undefined);
  const labelOf = (el: Element): string => {
    const aria = el.getAttribute('aria-label'); if (aria) return clean(aria, 80);
    const id = el.getAttribute('id');
    if (id) { const l = doc.querySelector(`label[for="${id.replace(/"/g, '')}"]`); if (l) return clean(l.textContent, 80); }
    const wrap = el.closest('label'); if (wrap) return clean(wrap.textContent, 160);
    return clean(el.getAttribute('placeholder') || el.getAttribute('name') || el.getAttribute('title') || '', 80);
  };

  // ---- texts: leaf-ish elements that hold their own text
  const texts: PageFacts['texts'] = [];
  const seen = new Set<Element>();
  const walker = doc.createTreeWalker(doc.body || doc.documentElement, 4 /* SHOW_TEXT */);
  for (let n = walker.nextNode(); n && texts.length < 1200; n = walker.nextNode()) {
    const el = n.parentElement; if (!el || seen.has(el) || SKIP[el.tagName.toUpperCase()]) continue;
    const own = clean(Array.from(el.childNodes).filter((c) => c.nodeType === 3).map((c) => c.textContent).join(' '));
    if (!own || !visible(el)) continue;
    seen.add(el);
    const st = styleOf(el), b = box(el);
    const hm = /^H([1-6])$/.exec(el.tagName.toUpperCase());
    texts.push({ t: own, size: st ? parseFloat(st.fontSize) : undefined, weight: st ? Number(st.fontWeight) || undefined : undefined, color: st ? st.color : undefined, bg: bgOf(el), x: b ? b.x : undefined, y: b ? b.y : undefined, w: b ? b.w : undefined, h: b ? b.h : undefined, heading: hm ? Number(hm[1]) : undefined, font: fam(st), lh: st && st.lineHeight !== 'normal' ? parseFloat(st.lineHeight) || undefined : undefined });
  }

  // ---- buttons: real buttons, submit inputs, and links styled as buttons
  const buttons: PageFacts['buttons'] = [];
  doc.querySelectorAll('button,[role=button],input[type=submit],input[type=button],a').forEach((el) => {
    if (buttons.length >= 200 || !visible(el)) return;
    const st = styleOf(el);
    const isA = el.tagName === 'A' && el.getAttribute('role') !== 'button';
    if (isA) {
      const cls = (el.getAttribute('class') || '').toLowerCase();
      const styled = st ? !transparent(st.backgroundColor) && parseFloat(st.paddingLeft) >= 8 : /btn|button|cta/.test(cls);
      if (!styled) return;
    }
    const label = clean(el.tagName === 'INPUT' ? (el as HTMLInputElement).value : el.textContent || el.getAttribute('aria-label'), 80);
    if (!label) return;
    const b = box(el);
    buttons.push({ label, w: b ? b.w : undefined, h: b ? b.h : undefined, bg: st ? (transparent(st.backgroundColor) ? bgOf(el) : st.backgroundColor) : undefined, color: st ? st.color : undefined, x: b ? b.x : undefined, y: b ? b.y : undefined, size: st ? parseFloat(st.fontSize) : undefined, filled: st ? !transparent(st.backgroundColor) : undefined });
  });

  // ---- form fields
  const inputs: PageFacts['inputs'] = [];
  const checkboxes: PageFacts['checkboxes'] = [];
  doc.querySelectorAll('input,select,textarea,[role=checkbox]').forEach((el) => {
    const type = (el.getAttribute('type') || el.tagName).toLowerCase();
    if (/^(hidden|submit|button|image|reset)$/.test(type)) return;
    if (win && !visible(el) && type !== 'checkbox') return;
    if (type === 'checkbox' || el.getAttribute('role') === 'checkbox') {
      const checked = el.getAttribute('role') === 'checkbox' ? el.getAttribute('aria-checked') === 'true' : win ? (el as HTMLInputElement).checked : el.hasAttribute('checked');
      // Unlabelled hidden inputs are usually parts of custom controls (billing switches), not real choices.
      const label = labelOf(el);
      if (checkboxes.length < 60 && label && (visible(el) || !win || label.length > 2)) { const lb = el.closest('label') || el; const b = box(visible(el) ? lb : el.parentElement || el); checkboxes.push({ label, checked, ...(b && b.w ? { box: b } : {}) }); }
      return;
    }
    if (type === 'radio') return;
    if (inputs.length < 100) { const b = box(el), st = styleOf(el); inputs.push({ type, label: labelOf(el), required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true', ...(b ? { box: b } : {}), ...(st ? { size: parseFloat(st.fontSize) } : {}) }); }
  });

  // ---- plan cards: the smallest container holding exactly one price (and, with layout, a card-like height)
  const priceEls: Element[] = [];
  // A price element is mostly the price ("€12", "$9/mo"), not a sentence or a form label that mentions one.
  seen.forEach((el) => { const t = clean(el.textContent, 60); const rest = t.replace(PRICE, '').replace(/[\s/.,*]|per|mo(nth)?|yr|year|user|seat/gi, ''); if (((PRICE.test(t) && rest.length <= 6) || /^free$/i.test(t)) && !el.closest('label,form,select,option')) priceEls.push(el); });
  // A card's plan name is often "Free" next to a "$0" price: count "free" only where there's no numeric price.
  const isFreeWord = (el: Element) => /^free$/i.test(clean(el.textContent, 10));
  const countPrices = (c: Element) => { const inside = priceEls.filter((p) => c.contains(p)); const numeric = inside.filter((p) => !isFreeWord(p)).length; return numeric || inside.length; };
  const cards: PageFacts['cards'] = [];
  const used = new Set<Element>();
  const textEls = Array.from(seen); // same order as `texts`
  for (const pe of priceEls) {
    let c: Element | null = pe.parentElement, found: Element | null = null;
    while (c && c !== doc.body) {
      const n = countPrices(c);
      if (n > 1) break;
      const b = box(c);
      const textCount = c.querySelectorAll('*').length;
      // Card-sized: taller than a line of text, smaller than a page section. Any width (cards stack on narrow screens).
      if ((b ? b.h > 120 && b.h < Math.max(1400, (win ? win.innerHeight : 900) * 1.6) : textCount >= 6) && n === 1) found = c;
      c = c.parentElement;
    }
    if (!found || used.has(found) || cards.length >= 8) continue;
    if (isFreeWord(pe) && priceEls.some((p) => p !== pe && !isFreeWord(p) && found!.contains(p))) continue; // the numeric price in this card wins
    used.add(found);
    const own: string[] = [];
    texts.forEach((t, i) => { if (found!.contains(textEls[i])) own.push(t.t); });
    const pt = clean(pe.textContent, 60), m = PRICE.exec(pt);
    const price = /^free$/i.test(pt) || !m ? 0 : Number((m[2] || m[3] || '0').replace(/[.,](\d{3})(?!\d)/g, '$1').replace(',', '.'));
    const name = (own.find((t) => t !== pt && !PRICE.test(t) && t.length < 30 && !/popular|recommended|best value|\bsave\b|per (month|year)|\/ ?(mo|month|yr|year)\b|billed|^(month|year)$/i.test(t)) || `Plan ${cards.length + 1}`).replace(/[*†‡¹²³]+$/, '');
    const st = styleOf(found);
    const highlighted = own.some((t) => /most popular|recommended|best value|most chosen/i.test(t)) || (st ? parseFloat(st.borderTopWidth) >= 2 && !transparent(st.borderTopColor) : false);
    const btn = found.querySelector('button,[role=button],a');
    const cb = box(found);
    cards.push({ name, price, currency: m ? (m[1] || m[4] || '') : '', texts: own.slice(0, 60), highlighted, cta: clean(btn ? btn.textContent : '', 60), ...(cb ? { box: cb } : {}) });
  }

  const vw = win ? win.innerWidth : 0;
  // Fixed and sticky layers (cookie banners, sticky bars, modals) that cover part of the screen.
  const overlays: { el: Element; kind: 'fixed' | 'sticky'; label: string; box: { x: number; y: number; w: number; h: number } }[] = [];
  if (win) {
    const all = doc.body ? doc.body.querySelectorAll('*') : [];
    for (let i = 0; i < all.length && i < 6000 && overlays.length < 12; i++) {
      const el = all[i] as Element; const st = styleOf(el)!;
      if (st.position !== 'fixed' && st.position !== 'sticky') continue;
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height < win.innerWidth * win.innerHeight * 0.04) continue;
      if (overlays.some((o) => o.el === el || o.el.contains(el))) continue;
      overlays.push({ el, kind: st.position as 'fixed' | 'sticky', label: clean(el.textContent, 100), box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } });
    }
  }
  const de = doc.documentElement;

  // ---- Structure: landmarks, navigation, links, headings, images, forms, dialogs, unnamed controls.
  const q = (sel: string, root: ParentNode = doc) => Array.from(root.querySelectorAll(sel));
  const bx = (el: Element) => { const b = box(el); return b && b.w > 0 && b.h > 0 ? b : undefined; };
  const accName = (el: Element): string => {
    const lab = el.getAttribute('aria-labelledby');
    const byId = lab ? lab.split(/\s+/).map((id) => doc.getElementById(id)).filter(Boolean).map((x) => (x as Element).textContent).join(' ') : '';
    const img = el.querySelector('img[alt]');
    return clean(el.getAttribute('aria-label') || byId || (el as HTMLElement).innerText || el.textContent || el.getAttribute('title') || (img ? img.getAttribute('alt') : '') || (el as HTMLInputElement).value || '', 80);
  };
  const origin = (() => { try { return new URL(url).origin; } catch { return ''; } })();
  const absUrl = (h: string | null) => { try { return h ? new URL(h, url || undefined).toString() : ''; } catch { return ''; } };
  const navEls = q('nav,[role=navigation]').filter((n) => !win || visible(n)).slice(0, 4);
  const navs = navEls.map((n) => ({
    label: clean(n.getAttribute('aria-label') || '', 40),
    items: q('a[href]', n).filter((a) => !win || visible(a)).slice(0, 30).map((a) => ({ text: accName(a), href: absUrl(a.getAttribute('href')), current: a.getAttribute('aria-current') === 'page' || /(^|\s)(active|current|selected)(\s|$)/.test(a.className && typeof a.className === 'string' ? a.className : '') })),
    box: bx(n),
  }));
  const links = q('a[href]').filter((a) => !win || visible(a)).slice(0, 300).map((a) => { const href = absUrl(a.getAttribute('href')); return { text: accName(a), href, internal: !!origin && href.startsWith(origin), box: bx(a) }; }).filter((l) => /^https?:/.test(l.href));
  const headings = q('h1,h2,h3,h4,h5,h6').filter((h) => !win || visible(h)).slice(0, 80).map((h) => { const b = bx(h); return { level: Number(h.tagName[1]), text: clean(h.textContent, 100), y: b ? b.y : undefined, box: b }; });
  const imgs = q('img').filter((i) => !win || visible(i));
  const images = { total: imgs.length, missingAlt: imgs.filter((i) => !i.hasAttribute('alt') && i.getAttribute('role') !== 'presentation').map((i) => ({ src: clean((i.getAttribute('src') || '').split('/').pop() || '', 60), box: bx(i) })).slice(0, 20), noSize: imgs.filter((i) => !i.getAttribute('width') && !i.getAttribute('height') && !(i as HTMLElement).style.aspectRatio).length };
  const forms = q('form').filter((f) => !win || visible(f)).slice(0, 10).map((f) => {
    const fs = q('input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea', f);
    const labelled = fs.filter((x) => { const id = x.getAttribute('id'); return !!(x.getAttribute('aria-label') || x.getAttribute('aria-labelledby') || x.closest('label') || (id && doc.querySelector(`label[for="${id.replace(/"/g, '')}"]`))); }).length;
    const sub = f.querySelector('button[type=submit],input[type=submit],button:not([type])');
    return { fields: fs.length, labelled, required: fs.filter((x) => x.hasAttribute('required') || x.getAttribute('aria-required') === 'true').length, placeholderOnly: fs.filter((x) => x.getAttribute('placeholder') && !x.closest('label') && !x.getAttribute('aria-label') && !(x.getAttribute('id') && doc.querySelector(`label[for="${(x.getAttribute('id') || '').replace(/"/g, '')}"]`))).length, submit: sub ? accName(sub) : '', box: bx(f) };
  });
  const dialogs = q('dialog,[role=dialog],[role=alertdialog],[aria-modal=true]').slice(0, 8).map((d) => ({ label: accName(d).slice(0, 60), open: !win || visible(d), modal: d.getAttribute('aria-modal') === 'true' || (() => { try { return d.matches(':modal'); } catch { return false; } })(), named: !!(d.getAttribute('aria-label') || d.getAttribute('aria-labelledby')), box: bx(d) }));
  const unnamed: { kind: 'button' | 'link' | 'field'; html: string; box?: { x: number; y: number; w: number; h: number } }[] = [];
  for (const el of q('button,[role=button],a[href],input:not([type=hidden]),select,textarea')) {
    if (unnamed.length >= 25) break;
    if (win && !visible(el)) continue;
    const kind = el.tagName === 'A' ? 'link' : /INPUT|SELECT|TEXTAREA/.test(el.tagName) && !/button|submit|reset/.test((el as HTMLInputElement).type) ? 'field' : 'button';
    const name = kind === 'field' ? labelOf(el) || clean(el.getAttribute('aria-label') || el.getAttribute('title') || '', 60) : accName(el);
    if (!name) unnamed.push({ kind, html: clean(el.outerHTML, 100), box: bx(el) });
  }
  const structure = {
    landmarks: { header: q('header,[role=banner]').length, nav: navEls.length, main: q('main,[role=main]').length, footer: q('footer,[role=contentinfo]').length },
    navs, links, headings, images, forms, dialogs, unnamed,
    search: q('input[type=search],[role=search]').length > 0,
    breadcrumbs: q('[aria-label*=readcrumb i],.breadcrumb,.breadcrumbs').length > 0,
    skipLink: q('a[href^="#"]').slice(0, 5).some((a) => /skip|jump to/i.test(a.textContent || '')),
    interactive: q('a[href],button,[role=button],input:not([type=hidden]),select,textarea').filter((x) => { if (!win) return true; const b = box(x); return !!b && b.y < win.innerHeight && visible(x); }).length,
  };

  // ---- Style inventory: colours, sizes, radii, button styles, alignment and spacing (rendered pages only).
  let style: Record<string, unknown> | undefined;
  if (win) {
    const tally = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) || 0) + 1);
    const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
    const tc = new Map<string, number>(), bc = new Map<string, number>(), fsz = new Map<string, number>();
    texts.forEach((t) => { if (t.color) tally(tc, t.color); if (t.bg) tally(bc, t.bg); if (t.size) tally(fsz, String(Math.round(t.size))); });
    const sigs = new Map<string, { count: number; sample: string; box?: { x: number; y: number; w: number; h: number } }>();
    const radii = new Set<number>();
    for (const el of q('button,[role=button],a[class*=btn],a[class*=button],input[type=submit]').slice(0, 200)) {
      if (!visible(el)) continue;
      const st = styleOf(el)!; const b = box(el); if (!b) continue;
      const filled = !transparent(st.backgroundColor);
      const sig = `${filled ? st.backgroundColor : 'outline'}|${Math.round(parseFloat(st.borderTopLeftRadius) || 0)}|${Math.round(b.h / 4) * 4}|${Math.round(parseFloat(st.fontSize))}|${st.fontWeight}`;
      const cur = sigs.get(sig); if (cur) cur.count++; else sigs.set(sig, { count: 1, sample: accName(el).slice(0, 30), box: b });
      radii.add(Math.round(parseFloat(st.borderTopLeftRadius) || 0));
    }
    for (const el of q('input:not([type=hidden]),select,textarea').slice(0, 60)) { if (visible(el)) radii.add(Math.round(parseFloat(styleOf(el)!.borderTopLeftRadius) || 0)); }
    // Left edges of text blocks in the first screen (alignment) and vertical gaps between stacked blocks (spacing rhythm).
    const firstH = win.innerHeight;
    const edges = new Map<string, number>();
    texts.forEach((t) => { if (t.x !== undefined && t.y !== undefined && t.y < firstH && t.t.length > 12) tally(edges, String(Math.round(t.x))); });
    const blocks = texts.filter((t) => t.y !== undefined && t.h && t.x !== undefined).sort((a, b) => a.y! - b.y!);
    const gaps = new Map<string, number>();
    for (let i = 1; i < blocks.length && i < 400; i++) { const g = blocks[i].y! - (blocks[i - 1].y! + blocks[i - 1].h!); if (g > 2 && g < 200 && Math.abs(blocks[i].x! - blocks[i - 1].x!) < 4) tally(gaps, String(Math.round(g))); }
    style = {
      textColors: top(tc, 16), bgColors: top(bc, 16), fontSizes: top(fsz, 20),
      buttons: [...sigs.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 16).map(([sig, v]) => ({ sig, ...v })),
      radii: [...radii].sort((a, b) => a - b).slice(0, 20),
      leftEdges: top(edges, 20), gaps: top(gaps, 20),
    };
  }

  return {
    v: 1,
    source: { kind: win ? 'web' : 'html', url: url || undefined, title: clean(doc.title, 120) || 'Untitled page' },
    capturedAt: new Date().toISOString(),
    viewport: win ? { w: vw, h: win.innerHeight } : null,
    lang: clean(doc.documentElement.getAttribute('lang'), 20) || undefined,
    texts, buttons, inputs, checkboxes, cards,
    page: win ? { w: Math.max(de.scrollWidth, doc.body ? doc.body.scrollWidth : 0), h: Math.max(de.scrollHeight, doc.body ? doc.body.scrollHeight : 0) } : undefined,
    overlays: win ? overlays.map((o) => ({ kind: o.kind, label: o.label, box: o.box })) : undefined,
    structure,
    style: style as PageFacts['style'],
    tables: doc.querySelectorAll('table').length,
    images: doc.querySelectorAll('img,picture,[role=img]').length,
    iframes: doc.querySelectorAll('iframe').length,
  };
}

/** Pasted or uploaded HTML: parsed without running any of its scripts, and without layout. */
export function collectFromHtml(html: string, url = ''): PageFacts {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return collectPage(doc, null, url);
}

/**
 * The bookmarklet: runs collectPage on the open page, samples countdown-looking texts twice to see
 * if a timer is ticking, compresses the result and opens Conversion Studio with it in the URL
 * fragment (#analyze=…). The fragment is never sent to any server.
 */
export function bookmarkletSource(appUrl: string): string {
  return `(async()=>{const say=(m,href)=>{let d=document.getElementById('cs-analyze-msg');if(!d){d=document.createElement('div');d.id='cs-analyze-msg';d.setAttribute('role','status');d.style.cssText='position:fixed;z-index:2147483647;top:16px;right:16px;max-width:340px;padding:14px 16px;border-radius:12px;background:#17151f;color:#fff;font:14px/1.45 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.35)';document.body.appendChild(d)}d.textContent=m;if(href){const a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener';a.textContent='Open the analysis';a.style.cssText='display:block;margin-top:8px;color:#c4b5fd;font-weight:600';a.onclick=()=>setTimeout(()=>d.remove(),300);d.appendChild(a)}};
try{say('Conversion Studio is reading this page…');const collect=${collectPage.toString()};
const re=/\\b\\d{1,2}:\\d{2}(:\\d{2})?\\b/;const timers=(f)=>f.texts.filter(t=>re.test(t.t)).map(t=>t.t).join('|');
const f=collect(document,window,location.href);const a=timers(f);await new Promise(r=>setTimeout(r,1200));f.tickingTimer=!!a&&a!==timers(collect(document,window,location.href));
const bytes=new TextEncoder().encode(JSON.stringify(f));let tag='j',out=bytes;
if(window.CompressionStream){out=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());tag='z'}
let s='';for(let i=0;i<out.length;i++)s+=String.fromCharCode(out[i]);
const url=${JSON.stringify(appUrl)}+'#analyze='+tag+btoa(s).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const w=window.open(url,'_blank');if(w){say('Done: the analysis opened in a new tab.');setTimeout(()=>{const d=document.getElementById('cs-analyze-msg');if(d)d.remove()},3500)}else say('Read '+f.texts.length+' texts and '+f.buttons.length+' buttons. Your browser blocked the new tab:',url)}
catch(e){say('Conversion Studio couldn’t read this page: '+(e&&e.message||e))}})()`;
}

export const bookmarkletHref = (appUrl: string) => 'javascript:' + encodeURIComponent(bookmarkletSource(appUrl));
