// Two-way token sync in W3C DTCG format (the same format the app exports).
const toHex = (c: RGB | RGBA) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255 });

/** Export the file's local variables (first mode of each collection) as DTCG JSON. */
export async function exportTokens(): Promise<{ json: string; count: number }> {
  const out: Record<string, any> = {};
  let count = 0;
  for (const col of await figma.variables.getLocalVariableCollectionsAsync()) {
    const mode = col.modes[0].modeId;
    for (const id of col.variableIds) {
      const v = await figma.variables.getVariableByIdAsync(id);
      if (!v) continue;
      let val = v.valuesByMode[mode];
      // Follow aliases to a concrete value.
      for (let i = 0; i < 5 && val && typeof val === 'object' && 'type' in val && (val as VariableAlias).type === 'VARIABLE_ALIAS'; i++) {
        const t = await figma.variables.getVariableByIdAsync((val as VariableAlias).id);
        val = t ? t.valuesByMode[Object.keys(t.valuesByMode)[0]] : undefined as unknown as VariableValue;
      }
      const path = v.name.split('/').map((s) => s.trim()).filter(Boolean);
      let node = out;
      for (const seg of path.slice(0, -1)) node = node[seg] = node[seg] ?? {};
      const leaf = path[path.length - 1] ?? v.name;
      if (v.resolvedType === 'COLOR' && val && typeof val === 'object' && 'r' in val) { node[leaf] = { $type: 'color', $value: toHex(val as RGB) }; count++; }
      else if (v.resolvedType === 'FLOAT' && typeof val === 'number') { node[leaf] = { $type: 'dimension', $value: `${val}px` }; count++; }
      else if (v.resolvedType === 'STRING' && typeof val === 'string') { node[leaf] = { $type: /font/i.test(v.name) ? 'fontFamily' : 'string', $value: val }; count++; }
    }
  }
  return { json: JSON.stringify({ $description: `Tokens exported from Figma file “${figma.root.name}” by Conversion Studio`, ...out }, null, 2), count };
}

/** Create or update variables from DTCG JSON (colors and dimensions) in a "Conversion Studio tokens" collection. */
export async function importTokens(json: string): Promise<{ created: number; updated: number; skipped: number }> {
  const data = JSON.parse(json);
  const cols = await figma.variables.getLocalVariableCollectionsAsync();
  const col = cols.find((c) => c.name === 'Conversion Studio tokens') ?? figma.variables.createVariableCollection('Conversion Studio tokens');
  const mode = col.modes[0].modeId;
  const existing = new Map<string, Variable>();
  for (const id of col.variableIds) { const v = await figma.variables.getVariableByIdAsync(id); if (v) existing.set(v.name, v); }
  let created = 0, updated = 0, skipped = 0;
  const walk = async (node: any, path: string[]) => {
    if (!node || typeof node !== 'object') return;
    if ('$value' in node) {
      const name = path.join('/');
      const type = node.$type;
      if (type === 'color' && typeof node.$value === 'string' && /^#[0-9a-f]{6}/i.test(node.$value)) {
        const v = existing.get(name) ?? (created++, figma.variables.createVariable(name, col, 'COLOR'));
        if (existing.has(name)) updated++;
        v.setValueForMode(mode, hex(node.$value)); v.scopes = ['ALL_FILLS', 'STROKE_COLOR'];
      } else if (type === 'dimension' && /^-?\d+(\.\d+)?px$/.test(String(node.$value))) {
        const v = existing.get(name) ?? (created++, figma.variables.createVariable(name, col, 'FLOAT'));
        if (existing.has(name)) updated++;
        v.setValueForMode(mode, parseFloat(node.$value)); v.scopes = /radius/i.test(name) ? ['CORNER_RADIUS'] : /space|gap|padding/i.test(name) ? ['GAP'] : ['WIDTH_HEIGHT'];
      } else skipped++;
      return;
    }
    for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) await walk(v, [...path, k]);
  };
  await walk(data, []);
  return { created, updated, skipped };
}
