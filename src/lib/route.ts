// A link for every object: #/<workspace>[/<id>][?key=value]. Examples:
//   #/audit/<captureId>?size=m390&issue=t-contrast   one audited page, at a size, with a finding open
//   #/flows/<flowId>?screen=<nodeId>                  one flow, with a screen selected
//   #/system  #/reports  #/design  #/learn            a workspace
// Other hashes (share links, extension and plugin hand-offs) are left alone. Data stays in the
// browser, so a link opens the object in this browser; to share with others use Reports or sync.
export interface Route { mode: string; id?: string; params: Record<string, string> }
export const ROUTE_EVENT = 'cs:route';

export function readRoute(hash = typeof window === 'undefined' ? '' : window.location.hash): Route | null {
  if (!hash.startsWith('#/')) return null;
  const [path, query = ''] = hash.slice(2).split('?');
  const [mode, ...rest] = path.split('/').filter(Boolean);
  if (!mode || !/^[a-z]+$/.test(mode)) return null;
  const params: Record<string, string> = {};
  new URLSearchParams(query).forEach((v, k) => { params[k] = v.slice(0, 200); });
  return { mode, id: rest.length ? decodeURIComponent(rest.join('/')).slice(0, 200) : undefined, params };
}

export function routeHash(r: Route): string {
  const q = new URLSearchParams(Object.entries(r.params).filter(([, v]) => v !== undefined && v !== '')).toString();
  return `#/${r.mode}${r.id ? `/${encodeURIComponent(r.id)}` : ''}${q ? `?${q}` : ''}`;
}

/** Updates the address without reloading. Never replaces a non-route hash (share links, hand-offs). */
export function writeRoute(r: Route, push = false) {
  if (typeof window === 'undefined') return;
  const cur = window.location.hash;
  if (cur && !cur.startsWith('#/')) return;
  const h = routeHash(r);
  if (cur === h) return;
  history[push ? 'pushState' : 'replaceState'](null, '', window.location.pathname + window.location.search + h);
}

/** The full address of a route, for "Copy link". */
export const routeUrl = (r: Route) => `${window.location.origin}${window.location.pathname}${routeHash(r)}`;

/** Calls back when the user moves back/forward or edits the address. */
export function onRouteChange(fn: (r: Route | null) => void) {
  const h = () => fn(readRoute());
  window.addEventListener('popstate', h); window.addEventListener('hashchange', h);
  return () => { window.removeEventListener('popstate', h); window.removeEventListener('hashchange', h); };
}
