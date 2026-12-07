// Known problems injected into the clean benchmark pages. Each seed names the rule that must find it
// (`also`: another rule that covers the same problem for a particular element, e.g. the main button).
const style = (html, css) => html.replace('</head>', `<style>${css}</style></head>`);
export const SEEDS = {
  'low-contrast': { rule: 't-contrast', pages: ['landing', 'pricing'], apply: (h) => style(h, 'p{color:#b8b8b8!important}') },
  'small-targets': { rule: 'r-targets', also: ['cta-size'], pages: ['landing', 'pricing'], apply: (h) => style(h, '.btn,button{min-height:0!important;padding:1px 4px!important;font-size:12px!important;line-height:14px!important}nav a{font-size:11px}') },
  'no-labels': { rule: 'a-labels', pages: ['signup', 'checkout'], apply: (h) => h.replace(/<label[^>]*>[\s\S]*?<\/label>/g, '') },
  'no-alt': { rule: 'a-alt', pages: ['landing'], apply: (h) => h.replace(/\salt="[^"]*"/g, '') },
  'prechecked': { rule: 'b-prechecked', pages: ['checkout'], apply: (h) => h.replace('id="addon" type="checkbox"', 'id="addon" type="checkbox" checked') },
  'no-focus': { rule: 'kb-focus', pages: ['signup', 'landing'], apply: (h) => style(h.replace(/:focus-visible\{[^}]*\}/g, ''), '*:focus,*:focus-visible{outline:none!important;box-shadow:none!important}') },
  'icon-button': { rule: 'a-unnamed', pages: ['checkout', 'signup'], apply: (h) => h.replace(/<button type="submit">[^<]*<\/button>/, '<button type="submit"><svg width="20" height="20" viewBox="0 0 20 20"><path d="M4 10h12M10 4l6 6-6 6" stroke="#fff" fill="none"/></svg></button>') },
  'no-lang': { rule: 'a-lang', pages: ['pricing', 'signup'], apply: (h) => h.replace('<html lang="en">', '<html>') },
};
/** axe-core rule ids that check the same thing as an engine rule. */
export const AXE_PAIRS = { 't-contrast': ['color-contrast'], 'a-alt': ['image-alt'], 'a-labels': ['label'], 'a-unnamed': ['button-name', 'link-name'], 'a-lang': ['html-has-lang'] };
