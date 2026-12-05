/**
 * Zero-dependency Clash/Mihomo YAML parser & serializer for proxy configurations.
 * Handles inline flow objects ({ name: ..., type: ... }), nested block maps,
 * lists, quoted/escaped scalars, and comments cleanly without external npm packages.
 */

export function stripInlineComment(str) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inSingle) {
      if (ch === "'" && str[i + 1] === "'") {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '#' && (i === 0 || /\s/.test(str[i - 1]))) {
      return str.slice(0, i).trimEnd();
    }
  }
  return str.trimEnd();
}

function splitTopLevel(str, sep = ',') {
  const parts = [];
  let start = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inSingle) {
      if (ch === "'" && str[i + 1] === "'") i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === sep && depthBrace === 0 && depthBracket === 0) {
      parts.push(str.slice(start, i));
      start = i + 1;
    }
  }
  const tail = str.slice(start);
  if (tail.trim().length > 0 || parts.length > 0) parts.push(tail);
  return parts;
}

function findUnquotedColon(str) {
  let inSingle = false;
  let inDouble = false;
  let depthBrace = 0;
  let depthBracket = 0;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inSingle) {
      if (ch === "'" && str[i + 1] === "'") i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === ':' && depthBrace === 0 && depthBracket === 0) {
      const next = str[i + 1];
      if (next === undefined || next === ' ' || next === '\t') {
        return i;
      }
    }
  }
  return -1;
}

export function parseYamlScalar(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;

  if (s.startsWith('{') && s.endsWith('}')) {
    return parseFlowObject(s);
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    return parseFlowArray(s);
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (s === 'true' || s === 'True' || s === 'TRUE') return true;
  if (s === 'false' || s === 'False' || s === 'FALSE') return false;
  if (/^-?\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^-?\d+\.\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

export function parseFlowArray(str) {
  const inner = str.slice(1, -1).trim();
  if (!inner) return [];
  const parts = splitTopLevel(inner, ',');
  const out = [];
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    out.push(parseYamlScalar(t));
  }
  return out;
}

export function parseFlowObject(str) {
  const inner = str.slice(1, -1).trim();
  if (!inner) return {};
  const parts = splitTopLevel(inner, ',');
  const obj = {};
  for (const part of parts) {
    const t = part.trim();
    if (!t) continue;
    const idx = findUnquotedColon(t);
    if (idx <= 0) {
      // Handle compact flow syntax like `{a:1,b:2}` where colon has no space after it
      let inS = false;
      let inD = false;
      let compactIdx = -1;
      for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (inS) { if (c === "'") inS = false; continue; }
        if (inD) { if (c === '\\') { i++; continue; } if (c === '"') inD = false; continue; }
        if (c === "'") inS = true;
        else if (c === '"') inD = true;
        else if (c === ':') { compactIdx = i; break; }
      }
      if (compactIdx > 0) {
        const k = String(parseYamlScalar(t.slice(0, compactIdx).trim()) ?? '');
        const v = parseYamlScalar(t.slice(compactIdx + 1).trim());
        if (k) obj[k] = v;
      }
      continue;
    }
    const key = String(parseYamlScalar(t.slice(0, idx).trim()) ?? '');
    const val = parseYamlScalar(t.slice(idx + 1).trim());
    if (key) obj[key] = val;
  }
  return obj;
}

function preprocessLines(text) {
  const rawLines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const lines = [];
  for (let i = 0; i < rawLines.length; i++) {
    const cleaned = stripInlineComment(rawLines[i]);
    if (!cleaned.trim()) continue;
    let indent = 0;
    while (indent < cleaned.length && cleaned[indent] === ' ') indent++;
    // Convert leading tabs if any
    if (cleaned[indent] === '\t') {
      const expanded = cleaned.replace(/^\t+/, (m) => '  '.repeat(m.length));
      let ind2 = 0;
      while (ind2 < expanded.length && expanded[ind2] === ' ') ind2++;
      lines.push({ indent: ind2, text: expanded.slice(ind2), raw: expanded });
    } else {
      lines.push({ indent, text: cleaned.slice(indent), raw: cleaned });
    }
  }
  return lines;
}

function parseBlock(lines, startIdx, minIndent) {
  if (startIdx >= lines.length) return { value: null, nextIdx: startIdx };
  const first = lines[startIdx];
  if (first.indent < minIndent) return { value: null, nextIdx: startIdx };

  if (first.text === '-' || first.text.startsWith('- ')) {
    return parseSequence(lines, startIdx, first.indent);
  }
  if (first.text.startsWith('{') && first.text.endsWith('}')) {
    return { value: parseFlowObject(first.text), nextIdx: startIdx + 1 };
  }
  if (first.text.startsWith('[') && first.text.endsWith(']')) {
    return { value: parseFlowArray(first.text), nextIdx: startIdx + 1 };
  }
  if (findUnquotedColon(first.text) > 0) {
    return parseMapping(lines, startIdx, first.indent);
  }
  return { value: parseYamlScalar(first.text), nextIdx: startIdx + 1 };
}

function parseSequence(lines, startIdx, seqIndent) {
  const arr = [];
  let i = startIdx;

  while (i < lines.length) {
    const line = lines[i];
    if (line.indent < seqIndent) break;
    if (line.indent > seqIndent) break;
    if (!(line.text === '-' || line.text.startsWith('- '))) break;

    const rest = line.text === '-' ? '' : line.text.slice(2).trim();
    if (!rest) {
      i++;
      if (i < lines.length && lines[i].indent > seqIndent) {
        const sub = parseBlock(lines, i, lines[i].indent);
        arr.push(sub.value);
        i = sub.nextIdx;
      } else {
        arr.push(null);
      }
      continue;
    }

    if (rest.startsWith('{') && rest.endsWith('}')) {
      arr.push(parseFlowObject(rest));
      i++;
      continue;
    }
    if (rest.startsWith('[') && rest.endsWith(']')) {
      arr.push(parseFlowArray(rest));
      i++;
      continue;
    }

    const colonIdx = findUnquotedColon(rest);
    if (colonIdx > 0) {
      // Inline mapping start on the same line as `- `
      const itemIndent = seqIndent + 2;
      const syntheticLines = [
        { indent: itemIndent, text: rest, raw: ' '.repeat(itemIndent) + rest },
      ];
      let j = i + 1;
      while (j < lines.length && lines[j].indent > seqIndent) {
        syntheticLines.push(lines[j]);
        j++;
      }
      const sub = parseMapping(syntheticLines, 0, itemIndent);
      arr.push(sub.value);
      i = j;
      continue;
    }

    arr.push(parseYamlScalar(rest));
    i++;
  }

  return { value: arr, nextIdx: i };
}

function parseMapping(lines, startIdx, mapIndent) {
  const obj = {};
  let i = startIdx;

  while (i < lines.length) {
    const line = lines[i];
    if (line.indent < mapIndent) break;
    if (line.indent > mapIndent) {
      // Skip stray over-indented lines
      i++;
      continue;
    }
    if (line.text === '-' || line.text.startsWith('- ')) break;

    const colonIdx = findUnquotedColon(line.text);
    if (colonIdx <= 0) {
      i++;
      continue;
    }

    const rawKey = line.text.slice(0, colonIdx).trim();
    const key = String(parseYamlScalar(rawKey) ?? rawKey);
    const valStr = line.text.slice(colonIdx + 1).trim();

    if (valStr.length > 0) {
      if (valStr === '|' || valStr === '>' || valStr === '|-' || valStr === '>-') {
        // Multiline block scalar
        i++;
        const chunks = [];
        const baseIndent = i < lines.length ? lines[i].indent : mapIndent + 2;
        while (i < lines.length && lines[i].indent > mapIndent) {
          chunks.push(lines[i].raw.slice(Math.min(baseIndent, lines[i].indent)));
          i++;
        }
        obj[key] = chunks.join(valStr.startsWith('>') ? ' ' : '\n');
      } else {
        obj[key] = parseYamlScalar(valStr);
        i++;
      }
    } else {
      i++;
      if (i < lines.length) {
        const nextLine = lines[i];
        // Note: YAML allows sequences at the SAME indent as their mapping key (`proxies:\n- name: ...`)
        if (nextLine.indent > mapIndent || (nextLine.indent === mapIndent && (nextLine.text === '-' || nextLine.text.startsWith('- ')))) {
          const sub = parseBlock(lines, i, nextLine.indent);
          obj[key] = sub.value;
          i = sub.nextIdx;
        } else {
          obj[key] = null;
        }
      } else {
        obj[key] = null;
      }
    }
  }

  return { value: obj, nextIdx: i };
}

export function parseYaml(text) {
  const lines = preprocessLines(text);
  if (lines.length === 0) return null;
  const { value } = parseBlock(lines, 0, lines[0].indent);
  return value;
}

/**
 * Extracts only top-level `proxies` (and optionally `proxy-providers` & controller metadata)
 * quickly from potentially large Clash YAML configs without choking on huge `rules:` lists.
 */
export function extractClashYamlSections(text) {
  const rawLines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const wantedTopKeys = new Set([
    'proxies',
    'proxy-providers',
    'mixed-port',
    'port',
    'socks-port',
    'external-controller',
    'secret',
    'mode',
  ]);

  const keptLines = [];
  let keeping = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const isTopLevel = line[0] !== ' ' && line[0] !== '\t' && line[0] !== '-';
    if (isTopLevel) {
      const colon = line.indexOf(':');
      if (colon > 0) {
        const key = line.slice(0, colon).trim().replace(/^['"]|['"]$/g, '').toLowerCase();
        keeping = wantedTopKeys.has(key);
        if (keeping) keptLines.push(line);
      } else {
        keeping = false;
      }
    } else if (keeping) {
      keptLines.push(line);
    }
  }

  if (keptLines.length === 0) return {};
  const parsed = parseYaml(keptLines.join('\n'));
  return parsed && typeof parsed === 'object' ? parsed : {};
}

/**
 * Safe YAML serializer for Mihomo proxy objects and config blocks.
 */
export function formatYamlScalar(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  const s = String(val);
  // Always double-quote strings via JSON.stringify for 100% YAML 1.2 safety (emojis, colons, #, leading zeros, quotes)
  return JSON.stringify(s);
}

export function dumpYamlValue(val, indent = 0) {
  const pad = ' '.repeat(indent);
  if (val === null || val === undefined || typeof val !== 'object') {
    return formatYamlScalar(val);
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    const allPrimitives = val.every((x) => x === null || typeof x !== 'object');
    if (allPrimitives && val.length <= 6) {
      return `[${val.map((x) => formatYamlScalar(x)).join(', ')}]`;
    }
    return '\n' + val.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const entries = Object.entries(item).filter(([, v]) => v !== undefined && v !== null);
        if (entries.length === 0) return `${pad}- {}`;
        const [firstKey, firstVal] = entries[0];
        const firstLine = `${pad}- ${formatYamlKey(firstKey)}: ${dumpNested(firstVal, indent + 4)}`;
        const restLines = entries.slice(1).map(([k, v]) => `${pad}  ${formatYamlKey(k)}: ${dumpNested(v, indent + 4)}`);
        return [firstLine, ...restLines].join('\n');
      }
      return `${pad}- ${dumpNested(item, indent + 2)}`;
    }).join('\n');
  }
  const entries = Object.entries(val).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return '{}';
  return '\n' + entries.map(([k, v]) => `${pad}${formatYamlKey(k)}: ${dumpNested(v, indent + 2)}`).join('\n');
}

function formatYamlKey(k) {
  return /^[a-zA-Z0-9_.-]+$/.test(k) ? k : JSON.stringify(k);
}

function dumpNested(v, nextIndent) {
  if (v === null || v === undefined || typeof v !== 'object') {
    return formatYamlScalar(v);
  }
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    const allPrim = v.every((x) => x === null || typeof x !== 'object');
    if (allPrim && v.length <= 6) {
      return `[${v.map((x) => formatYamlScalar(x)).join(', ')}]`;
    }
    return dumpYamlValue(v, nextIndent);
  }
  const entries = Object.entries(v).filter(([, val]) => val !== undefined && val !== null);
  if (entries.length === 0) return '{}';
  return dumpYamlValue(v, nextIndent);
}

export function dumpProxyToYaml(proxyObj) {
  const entries = Object.entries(proxyObj).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (entries.length === 0) return '{}';
  return entries.map(([k, v]) => `${formatYamlKey(k)}: ${dumpNested(v, 2)}`).join('\n');
}

export function dumpProxiesArrayBlock(proxies) {
  if (!Array.isArray(proxies) || proxies.length === 0) {
    return 'proxies: []\n';
  }
  const lines = ['proxies:'];
  for (const p of proxies) {
    const entries = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
    if (entries.length === 0) continue;
    const [fk, fv] = entries[0];
    lines.push(`  - ${formatYamlKey(fk)}: ${dumpNested(fv, 6)}`);
    for (let i = 1; i < entries.length; i++) {
      const [k, v] = entries[i];
      lines.push(`    ${formatYamlKey(k)}: ${dumpNested(v, 6)}`);
    }
  }
  return lines.join('\n') + '\n';
}
