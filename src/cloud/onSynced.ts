// Lets a workspace that keeps objects in memory reload them when a sync brought changes.
import { useEffect, useRef } from 'react';
import { SYNCED_EVENT } from './kinds';
import type { ItemKind } from './remote';

export function useOnSynced(kind: ItemKind, reload: () => void) {
  const fn = useRef(reload); fn.current = reload;
  useEffect(() => {
    const on = (e: Event) => { const k = (e as CustomEvent<{ kinds: ItemKind[] }>).detail?.kinds ?? []; if (k.includes(kind)) fn.current(); };
    window.addEventListener(SYNCED_EVENT, on);
    return () => window.removeEventListener(SYNCED_EVENT, on);
  }, [kind]);
}
