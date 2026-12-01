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
  return {
    v: 1,
    source: { kind: win ? 'web' : 'html', url: url || undefined, title: clean(doc.title, 120) || 'Untitled page' },
    capturedAt: new Date().toISOString(),
    viewport: win ? { w: vw, h: win.innerHeight } : null,
    lang: clean(doc.documentElement.getAttribute('lang'), 20) || undefined,
    texts, buttons, inputs, checkboxes, cards,
    page: win ? { w: Math.max(de.scrollWidth, doc.body ? doc.body.scrollWidth : 0), h: Math.max(de.scrollHeight, doc.body ? doc.body.scrollHeight : 0) } : undefined,
    overlays: win ? overlays.map((o) => ({ kind: o.kind, label: o.label, box: o.box })) : undefined,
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
