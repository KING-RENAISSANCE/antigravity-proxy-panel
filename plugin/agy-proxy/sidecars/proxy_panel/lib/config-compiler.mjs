/**
 * Unified Multi-Source Store, Compliance Verifier & Fail-Closed Mihomo Config Compiler.
 *
 * Manages:
 *   - %USERPROFILE%\.gemini\antigravity\proxy\proxy-settings.ini
 *   - %USERPROFILE%\.gemini\antigravity\proxy\proxy-sources.json
 *   - %USERPROFILE%\.gemini\antigravity\proxy\external-clash-targets.json
 *   - %USERPROFILE%\.gemini\antigravity\proxy\mihomo-data\agy-mihomo.yaml
 */

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dumpProxiesArrayBlock } from './yaml-mini.mjs';
import { normalizeMihomoProxy, parseAnyNodeInput } from './uri-parser.mjs';
import {
  CLIENT_CATALOG,
  getSourceCurrentMtime,
  parseExternalClientSource,
} from './external-clients.mjs';

export const HOME = homedir();
export const PROXY_ROOT = join(HOME, '.gemini', 'antigravity', 'proxy');
export const SETTINGS_INI = join(PROXY_ROOT, 'proxy-settings.ini');
export const SOURCES_JSON = join(PROXY_ROOT, 'proxy-sources.json');
export const RUNTIME_JSON = join(PROXY_ROOT, 'runtime-status.json');
export const EXTERNAL_CLASH_TARGETS_JSON = join(PROXY_ROOT, 'external-clash-targets.json');
export const MIHOMO_DATA_DIR = join(PROXY_ROOT, 'mihomo-data');
export const INTERNAL_YAML = join(MIHOMO_DATA_DIR, 'agy-mihomo.yaml');
export const MIHOMO_EXE = join(PROXY_ROOT, 'agy-mihomo.exe');

export const BRIDGE_PORT = 17897;
export const INTERNAL_MIHOMO_PORT = 17898;
export const PROBE_LISTENER_PORT = 17899;
export const INTERNAL_CTRL_PORT = 19097;

export const OUTBOUND_GATE = '🛡️AGY合规出口';
export const AUTO_FAST_GROUP = '⚡AGY极速主力';
export const AUTO_FAILOVER_GROUP = '🛡️自动故障转移';
export const SAFE_FALLBACK_GROUP = '⚡AGY合规备用';
export const SINGLE_PROBE_GROUP = '🔍AGY单节点探测';
export const META_GROUPS = new Set([
  OUTBOUND_GATE,
  AUTO_FAST_GROUP,
  AUTO_FAILOVER_GROUP,
  SAFE_FALLBACK_GROUP,
  SINGLE_PROBE_GROUP,
  'GLOBAL',
  'DIRECT',
  'REJECT',
]);

export const DEFAULT_PREFERRED_FILTER =
  '(?i)(香港|HK|日本|JP|新加坡|SG|美国|US|台湾|TW|德国|DE|荷兰|NL|gemini|IEPL|IPLC|专线|主力)';
export const DEFAULT_BANNED_FILTER =
  '(?i)(官网|续费|到期|剩余|流量|套餐|重置|rst:|exp:|无法使用|最新软件|中国|大陆|\\bCN\\b|深圳|广州|上海|北京|澳门|\\bMO\\b|Macau|俄罗斯|\\bRU\\b|Moscow|乌克兰|\\bUA\\b|白俄|\\bBY\\b|伊朗|\\bIR\\b|朝鲜|\\bKP\\b|叙利亚|古巴)';

export const BANNED_COUNTRY_CODES = new Set(['CN', 'MO', 'RU', 'UA', 'BY', 'IR', 'KP', 'SY', 'CU']);

export function isBannedCountryCode(loc) {
  const code = String(loc || '').trim().toUpperCase();
  if (!code) return true;
  return BANNED_COUNTRY_CODES.has(code);
}

export function compileRegexFromIni(pattern, fallbackStr) {
  const raw = String(pattern || fallbackStr || '').trim();
  if (!raw) return null;
  try {
    const clean = raw.replace(/^\(\?i\)/i, '');
    return new RegExp(clean, 'i');
  } catch {
    try {
      const fb = String(fallbackStr || '').replace(/^\(\?i\)/i, '');
      return fb ? new RegExp(fb, 'i') : null;
    } catch {
      return null;
    }
  }
}

export function isBannedNodeName(name, customBannedPattern = '') {
  if (!name || name === 'DIRECT' || name === 'REJECT') return true;
  const defRe = compileRegexFromIni(DEFAULT_BANNED_FILTER, DEFAULT_BANNED_FILTER);
  if (defRe && defRe.test(name)) return true;
  if (customBannedPattern) {
    const customRe = compileRegexFromIni(customBannedPattern, '');
    if (customRe && customRe.test(name)) return true;
  }
  return false;
}

export function readSettingsIni() {
  const out = {
    AntigravityExe: '',
    VergeDataDir: join(process.env.APPDATA || join(HOME, 'AppData', 'Roaming'), 'io.github.clash-verge-rev.clash-verge-rev'),
    VergeAppDir: '',
    MihomoExe: '',
    ChannelPolicy: 'internal',
    AutoBindPhysicalInterface: 'true',
    RoutingSelection: AUTO_FAST_GROUP,
    PreferredIncludeFilter: DEFAULT_PREFERRED_FILTER,
    StrictBannedFilter: DEFAULT_BANNED_FILTER,
  };
  try {
    if (!existsSync(SETTINGS_INI)) return out;
    const lines = readFileSync(SETTINGS_INI, 'utf-8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
  } catch {}
  return out;
}

export function updateSettingsIni(updates) {
  mkdirSync(PROXY_ROOT, { recursive: true });
  let lines = [];
  if (existsSync(SETTINGS_INI)) {
    lines = readFileSync(SETTINGS_INI, 'utf-8').split(/\r?\n/);
  }
  const remaining = { ...updates };
  const nextLines = lines.map((raw) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) return raw;
    const eq = raw.indexOf('=');
    if (eq <= 0) return raw;
    const key = raw.slice(0, eq).trim();
    for (const [uk, uv] of Object.entries(remaining)) {
      if (key.toLowerCase() === uk.toLowerCase()) {
        delete remaining[uk];
        return `${uk}=${uv}`;
      }
    }
    return raw;
  });
  for (const [uk, uv] of Object.entries(remaining)) {
    nextLines.push(`${uk}=${uv}`);
  }
  writeFileSync(SETTINGS_INI, nextLines.join('\r\n'), 'utf-8');
}

export function readRuntimeStatusFile() {
  try {
    if (!existsSync(RUNTIME_JSON)) return null;
    const st = statSync(RUNTIME_JSON);
    const parsed = JSON.parse(readFileSync(RUNTIME_JSON, 'utf-8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...parsed,
      _isFresh: Date.now() - st.mtimeMs < 15000,
    };
  } catch {
    return null;
  }
}

export function readExistingInterfaceNameFromYaml() {
  try {
    if (!existsSync(INTERNAL_YAML)) return '';
    const text = readFileSync(INTERNAL_YAML, 'utf-8');
    const m = /^interface-name\s*:\s*['"]?([^'"\r\n#]+)['"]?/m.exec(text);
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

export function readSecretFromYaml(yamlPath) {
  try {
    if (!existsSync(yamlPath)) return '';
    const text = readFileSync(yamlPath, 'utf-8');
    const m = /^secret\s*:\s*([^\r\n#]+)/m.exec(text);
    return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
  } catch {
    return '';
  }
}

/**
 * Loads `proxy-sources.json`, auto-bootstrapping from legacy Clash Verge config
 * on first run so existing installations upgrade seamlessly with zero friction.
 */
export function loadSourcesStore() {
  mkdirSync(PROXY_ROOT, { recursive: true });
  if (existsSync(SOURCES_JSON)) {
    try {
      const parsed = JSON.parse(readFileSync(SOURCES_JSON, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        parsed.version = parsed.version || 1;
        parsed.sources = Array.isArray(parsed.sources) ? parsed.sources : [];
        parsed.manualNodes = Array.isArray(parsed.manualNodes) ? parsed.manualNodes : [];
        parsed.compiledMeta = parsed.compiledMeta || { updatedAt: 0, nodeMeta: {} };
        return parsed;
      }
    } catch {}
  }

  // Auto-bootstrap legacy Clash Verge Rev source if present
  const settings = readSettingsIni();
  const store = {
    version: 1,
    sources: [],
    manualNodes: [],
    compiledMeta: { updatedAt: 0, nodeMeta: {} },
  };

  if (settings.VergeDataDir && existsSync(settings.VergeDataDir)) {
    const vergeYaml = join(settings.VergeDataDir, 'clash-verge.yaml');
    const fallbackYaml = join(settings.VergeDataDir, 'config.yaml');
    const cfgFile = existsSync(vergeYaml) ? vergeYaml : existsSync(fallbackYaml) ? fallbackYaml : '';
    if (cfgFile) {
      store.sources.push({
        id: 'ext-clash-verge-default',
        category: 'external_app',
        clientType: 'clash_verge',
        name: 'Clash Verge Rev',
        enabled: true,
        configPath: cfgFile,
        appDir: settings.VergeAppDir || '',
        controllerHost: '127.0.0.1:9097',
        controllerSecret: '',
        mixedPort: 7897,
        lastSyncedAt: 0,
        lastSyncError: '',
        lastMtimeMs: 0,
        nodes: [],
      });
    }
  }

  saveSourcesStore(store);
  return store;
}

export function saveSourcesStore(store) {
  mkdirSync(PROXY_ROOT, { recursive: true });
  writeFileSync(SOURCES_JSON, JSON.stringify(store, null, 2), 'utf-8');
}

/**
 * Probes real exit country & IP through an arbitrary local/remote HTTP or SOCKS5 proxy
 * using `https://www.cloudflare.com/cdn-cgi/trace`.
 * Mandatory guardrail before enabling any local_port source!
 */
export function probeProxyExitTrace({
  protocol = 'http',
  host = '127.0.0.1',
  port,
  username = '',
  password = '',
  timeoutMs = 6000,
}) {
  return new Promise((resolve, reject) => {
    const p = Number(port);
    if (!p || p <= 0 || p > 65535) {
      return reject(new Error('无效的代理端口号'));
    }
    const scheme = String(protocol || 'http').toLowerCase().startsWith('socks') ? 'socks5h' : 'http';
    const proxyUrl = `${scheme}://${host}:${p}`;
    const args = ['-s', '-S', '--max-time', String(Math.max(2, Math.ceil(timeoutMs / 1000))), '-x', proxyUrl];
    if (username) {
      args.push('--proxy-user', `${username}:${password || ''}`);
    }
    args.push('https://www.cloudflare.com/cdn-cgi/trace');

    const startMs = Date.now();
    execFile('curl.exe', args, { windowsHide: true, timeout: timeoutMs + 1000 }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error((stderr || err.message || '代理连通性探测失败').trim()));
      }
      const kv = {};
      for (const line of String(stdout).split(/\r?\n/)) {
        const eq = line.indexOf('=');
        if (eq > 0) kv[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
      }
      if (!kv.loc) {
        return reject(new Error('未获取到有效出口国家信息，请检查该端口是否正在运行且能访问外网'));
      }
      const loc = String(kv.loc).toUpperCase();
      const banned = isBannedCountryCode(loc);
      resolve({
        ok: !banned,
        banned,
        loc,
        colo: kv.colo || '',
        tls: kv.tls || '',
        ipMasked: kv.ip ? kv.ip.replace(/^(\d+\.\d+)\.\d+\.\d+$/, '$1.*.*') : '',
        rttMs: Date.now() - startMs,
        checkedAt: Date.now(),
      });
    });
  });
}

/**
 * Fetches a remote subscription URL safely using curl.exe.
 * By default, ALWAYS routes through the active proxy (`http://127.0.0.1:17897` or fallback proxy).
 * Direct fetch is ONLY permitted when the caller explicitly passes `allowDirect: true` (cold-start consent).
 */
export function fetchSubscriptionUrl(url, { proxyUrl = `http://127.0.0.1:${BRIDGE_PORT}`, allowDirect = false, timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const cleanUrl = String(url || '').trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      return reject(new Error('订阅链接必须以 http:// 或 https:// 开头'));
    }
    const args = [
      '-s',
      '-S',
      '-L',
      '--fail-with-body',
      '--max-time',
      String(Math.max(5, Math.ceil(timeoutMs / 1000))),
      '-A',
      'clash-verge/v2.0.0 mihomo/1.19.0',
    ];
    if (!allowDirect) {
      if (!proxyUrl) {
        return reject(new Error('无可用代理通道，请先开启代理或勾选「允许本次直连拉取（冷启动用）」'));
      }
      args.push('-x', proxyUrl);
    }
    args.push(cleanUrl);

    execFile(
      'curl.exe',
      args,
      { windowsHide: true, timeout: timeoutMs + 2000, maxBuffer: 12 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || err.message || '订阅拉取失败').trim();
          return reject(new Error(allowDirect ? `直连拉取订阅失败: ${detail}` : `通过代理拉取订阅失败: ${detail}`));
        }
        const text = String(stdout || '');
        if (!text.trim()) return reject(new Error('订阅返回内容为空'));
        resolve(text);
      }
    );
  });
}

/**
 * Syncs a single external_app source from disk.
 */
export async function syncExternalAppSource(source) {
  try {
    const parsed = await parseExternalClientSource(source);
    source.nodes = parsed.nodes;
    source.resolvedPath = parsed.resolvedPath;
    source.lastMtimeMs = parsed.mtimeMs;
    source.lastSyncedAt = Date.now();
    source.lastSyncError = '';
    if (parsed.meta) {
      if (parsed.meta.controllerHost) source.controllerHost = parsed.meta.controllerHost;
      if (parsed.meta.controllerSecret !== undefined) source.controllerSecret = parsed.meta.controllerSecret;
      if (parsed.meta.mixedPort) source.mixedPort = parsed.meta.mixedPort;
    }
    return { ok: true, count: parsed.nodes.length };
  } catch (err) {
    source.lastSyncError = err.message || String(err);
    return { ok: false, error: source.lastSyncError };
  }
}

/**
 * Syncs a single subscription source from its remote URL.
 */
export async function syncSubscriptionSource(source, opts = {}) {
  try {
    const raw = await fetchSubscriptionUrl(source.url, {
      proxyUrl: opts.proxyUrl || `http://127.0.0.1:${BRIDGE_PORT}`,
      allowDirect: Boolean(opts.allowDirect),
    });
    const parsed = parseAnyNodeInput(raw);
    if (parsed.nodes.length === 0) {
      throw new Error('订阅内容未解析出有效节点（支持 Clash YAML / Base64 / 分享链接 / Sing-box JSON）');
    }
    source.nodes = parsed.nodes;
    source.lastSyncedAt = Date.now();
    source.lastSyncError = '';
    return { ok: true, count: parsed.nodes.length, format: parsed.format };
  } catch (err) {
    source.lastSyncError = err.message || String(err);
    return { ok: false, error: source.lastSyncError };
  }
}

/**
 * Synchronizes all enabled external_app sources whose disk files changed (or force=true).
 */
export async function syncChangedExternalSources(store, { force = false } = {}) {
  let changed = false;
  for (const src of store.sources) {
    if (src.category !== 'external_app' || !src.enabled) continue;
    const curMtime = getSourceCurrentMtime(src);
    if (force || !src.lastSyncedAt || (curMtime > 0 && curMtime !== src.lastMtimeMs)) {
      const res = await syncExternalAppSource(src);
      if (res.ok) changed = true;
    }
  }
  return changed;
}

/**
 * Builds synthesized Mihomo proxy object for a local_port source.
 */
export function buildLocalPortProxyObject(src) {
  const proto = String(src.protocol || 'socks5').toLowerCase().startsWith('socks') ? 'socks5' : 'http';
  const proxy = {
    name: src.name || `本地通道-${src.host || '127.0.0.1'}:${src.port}`,
    type: proto,
    server: src.host || '127.0.0.1',
    port: Number(src.port),
    ...(proto === 'socks5' ? { udp: true } : {}),
  };
  if (src.username) proxy.username = src.username;
  if (src.password) proxy.password = src.password;
  return proxy;
}

function makeUniqueName(desiredName, sourceLabel, usedNames) {
  const cleanBase = String(desiredName || 'Node').replace(/[\r\n\t]+/g, ' ').trim() || 'Node';
  if (!usedNames.has(cleanBase)) {
    usedNames.add(cleanBase);
    return cleanBase;
  }
  if (sourceLabel) {
    const withSrc = `${cleanBase} [${sourceLabel}]`;
    if (!usedNames.has(withSrc)) {
      usedNames.add(withSrc);
      return withSrc;
    }
  }
  let idx = 2;
  while (usedNames.has(`${cleanBase} #${idx}`)) idx++;
  const finalName = `${cleanBase} #${idx}`;
  usedNames.add(finalName);
  return finalName;
}

/**
 * Compiles ALL enabled sources + manual nodes into a single strict Fail-Closed
 * Mihomo YAML (`mihomo-data/agy-mihomo.yaml`) and writes `external-clash-targets.json`.
 */
export function compileAndWriteMihomoConfig(store, options = {}) {
  mkdirSync(MIHOMO_DATA_DIR, { recursive: true });
  const settings = readSettingsIni();
  const runtime = readRuntimeStatusFile();

  const usedNames = new Set(META_GROUPS);
  const compiledProxies = [];
  const nodeMeta = {};
  const clashExternalTargets = [];

  const pushNode = (rawProxy, meta) => {
    const norm = normalizeMihomoProxy(rawProxy);
    if (!norm) return;

    // Compliance filter:
    // - local_port: must already have passed real exit IP probe (handled by caller)
    // - manual: allowed if verifiedCompliant === true, otherwise checked against StrictBannedFilter
    // - external_app / subscription: always checked against StrictBannedFilter
    if (meta.category === 'manual') {
      if (!meta.verifiedCompliant && isBannedNodeName(norm.name, settings.StrictBannedFilter)) {
        return;
      }
      if (meta.exitCheck && meta.exitCheck.banned) {
        return;
      }
    } else if (meta.category === 'local_port') {
      if (!meta.exitCheck || !meta.exitCheck.ok || meta.exitCheck.banned) {
        return;
      }
    } else {
      if (isBannedNodeName(norm.name, settings.StrictBannedFilter)) {
        return;
      }
    }

    const uniqueName = makeUniqueName(norm.name, meta.sourceShortName || meta.sourceName, usedNames);
    const finalProxy = { ...norm, name: uniqueName };
    compiledProxies.push(finalProxy);
    nodeMeta[uniqueName] = {
      sourceId: meta.sourceId,
      sourceName: meta.sourceName,
      category: meta.category,
      clientType: meta.clientType || '',
      manualId: meta.manualId || null,
      verifiedCompliant: Boolean(meta.verifiedCompliant),
      exitCheck: meta.exitCheck || null,
    };
  };

  // 1. Enabled manual nodes (placed first so user's custom names take naming priority)
  for (const m of store.manualNodes || []) {
    if (m.enabled === false || !m.proxy) continue;
    pushNode(m.proxy, {
      sourceId: 'manual',
      sourceName: '手动节点',
      sourceShortName: '手动',
      category: 'manual',
      manualId: m.id,
      verifiedCompliant: Boolean(m.verifiedCompliant),
      exitCheck: m.exitCheck || null,
    });
  }

  // 2. Enabled local_port sources (strictly verified non-CN/non-banned exit IP)
  for (const src of store.sources || []) {
    if (src.category !== 'local_port' || !src.enabled) continue;
    if (!src.exitCheck || !src.exitCheck.ok || src.exitCheck.banned) continue;
    const proxyObj = buildLocalPortProxyObject(src);
    pushNode(proxyObj, {
      sourceId: src.id,
      sourceName: src.name,
      sourceShortName: '端口',
      category: 'local_port',
      exitCheck: src.exitCheck,
    });
  }

  // 3. Enabled external_app & subscription sources
  for (const src of store.sources || []) {
    if (!src.enabled) continue;
    if (src.category === 'external_app') {
      const def = CLIENT_CATALOG[src.clientType];
      if (def?.family === 'clash') {
        clashExternalTargets.push({
          id: src.id,
          name: src.name,
          clientType: src.clientType,
          configPath: src.resolvedPath || src.configPath || '',
          mixedPort: Number(src.mixedPort) || def.defaultPort || 7890,
          controller: src.controllerHost || def.defaultController || '127.0.0.1:9090',
          secret: src.controllerSecret || '',
        });
      }
      for (const p of src.nodes || []) {
        pushNode(p, {
          sourceId: src.id,
          sourceName: src.name,
          sourceShortName: src.name,
          category: 'external_app',
          clientType: src.clientType || '',
        });
      }
    } else if (src.category === 'subscription') {
      for (const p of src.nodes || []) {
        pushNode(p, {
          sourceId: src.id,
          sourceName: src.name,
          sourceShortName: src.name,
          category: 'subscription',
        });
      }
    }
  }

  // Physical NIC binding (prevent hairpin loop if external Clash TUN is enabled)
  const autoBind = !['false', '0'].includes(String(settings.AutoBindPhysicalInterface || 'true').toLowerCase());
  const physIface =
    options.interfaceName ||
    runtime?.physicalInterface ||
    readExistingInterfaceNameFromYaml() ||
    '';

  const allProxyNames = compiledProxies.map((p) => p.name);
  const preferredRe = compileRegexFromIni(settings.PreferredIncludeFilter, DEFAULT_PREFERRED_FILTER);
  const primaryNames = allProxyNames.filter((name) => {
    if (/移动|hy2/i.test(name)) return false;
    return preferredRe ? preferredRe.test(name) : true;
  });
  const effectiveFastList = primaryNames.length > 0 ? primaryNames : allProxyNames;

  const existingSecret = readSecretFromYaml(INTERNAL_YAML);

  const lines = [];
  lines.push('# Auto-generated by AGY Multi-Source Compliance Proxy Compiler');
  lines.push(`mixed-port: ${INTERNAL_MIHOMO_PORT}`);
  lines.push('allow-lan: false');
  lines.push("bind-address: '127.0.0.1'");
  if (autoBind && physIface) {
    lines.push(`interface-name: '${physIface.replace(/'/g, "''")}'`);
  }
  lines.push(`external-controller: '127.0.0.1:${INTERNAL_CTRL_PORT}'`);
  if (existingSecret) {
    lines.push(`secret: ${JSON.stringify(existingSecret)}`);
  }
  lines.push('mode: rule');
  lines.push('unified-delay: false');
  lines.push('ipv6: false');
  lines.push('tcp-concurrent: true');
  lines.push('disable-keep-alive: false');
  lines.push('keep-alive-idle: 15');
  lines.push('keep-alive-interval: 10');
  lines.push('tun:');
  lines.push('  enable: false');
  lines.push('listeners:');
  lines.push('  - name: agy-probe-in');
  lines.push('    type: mixed');
  lines.push(`    port: ${PROBE_LISTENER_PORT}`);
  lines.push('    listen: 127.0.0.1');
  lines.push(`    proxy: ${JSON.stringify(SINGLE_PROBE_GROUP)}`);
  lines.push('dns:');
  lines.push('  enable: true');
  lines.push('  ipv6: false');
  lines.push('  enhanced-mode: normal');
  lines.push('  default-nameserver:');
  lines.push('    - 223.5.5.5');
  lines.push('    - 119.29.29.29');
  lines.push('  proxy-server-nameserver:');
  lines.push('    - https://223.5.5.5/dns-query');
  lines.push('    - https://120.53.53.53/dns-query');
  lines.push('    - 223.5.5.5');
  lines.push('  nameserver:');
  lines.push('    - https://223.5.5.5/dns-query');
  lines.push('    - 223.5.5.5');
  lines.push('');

  lines.push(dumpProxiesArrayBlock(compiledProxies).trimEnd());
  lines.push('');
  lines.push('proxy-groups:');

  // 1. Outbound Gate Group
  lines.push(`  - name: ${JSON.stringify(OUTBOUND_GATE)}`);
  lines.push('    type: select');
  lines.push('    proxies:');
  if (allProxyNames.length > 0) {
    lines.push(`      - ${JSON.stringify(AUTO_FAST_GROUP)}`);
    lines.push(`      - ${JSON.stringify(AUTO_FAILOVER_GROUP)}`);
    for (const n of allProxyNames) {
      lines.push(`      - ${JSON.stringify(n)}`);
    }
  } else {
    // Cold-start fail-closed placeholder (NEVER DIRECT!)
    lines.push('      - REJECT');
  }

  // 2. Auto Failover Group
  lines.push(`  - name: ${JSON.stringify(AUTO_FAILOVER_GROUP)}`);
  lines.push('    type: fallback');
  lines.push("    url: 'https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta'");
  lines.push('    expected-status: 200');
  lines.push('    interval: 240');
  lines.push('    lazy: false');
  lines.push('    proxies:');
  if (allProxyNames.length > 0) {
    lines.push(`      - ${JSON.stringify(AUTO_FAST_GROUP)}`);
    lines.push(`      - ${JSON.stringify(SAFE_FALLBACK_GROUP)}`);
  } else {
    lines.push('      - REJECT');
  }

  // 3. Fast Primary Group (guaranteed non-empty!)
  lines.push(`  - name: ${JSON.stringify(AUTO_FAST_GROUP)}`);
  lines.push('    type: url-test');
  lines.push("    url: 'https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta'");
  lines.push('    expected-status: 200');
  lines.push('    interval: 240');
  lines.push('    tolerance: 60');
  lines.push('    lazy: false');
  lines.push('    proxies:');
  if (effectiveFastList.length > 0) {
    for (const n of effectiveFastList) {
      lines.push(`      - ${JSON.stringify(n)}`);
    }
  } else {
    lines.push('      - REJECT');
  }

  // 4. Safe Fallback Group
  lines.push(`  - name: ${JSON.stringify(SAFE_FALLBACK_GROUP)}`);
  lines.push('    type: url-test');
  lines.push("    url: 'https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta'");
  lines.push('    expected-status: 200');
  lines.push('    interval: 300');
  lines.push('    tolerance: 80');
  lines.push('    lazy: true');
  lines.push('    proxies:');
  if (allProxyNames.length > 0) {
    for (const n of allProxyNames) {
      lines.push(`      - ${JSON.stringify(n)}`);
    }
  } else {
    lines.push('      - REJECT');
  }

  // 5. Dedicated Single-Node Probe Selector (bound to loopback port 17899 for isolated exit checks)
  lines.push(`  - name: ${JSON.stringify(SINGLE_PROBE_GROUP)}`);
  lines.push('    type: select');
  lines.push('    proxies:');
  lines.push('      - REJECT');
  for (const n of allProxyNames) {
    lines.push(`      - ${JSON.stringify(n)}`);
  }

  lines.push('');
  lines.push('rules:');
  lines.push('  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve');
  lines.push('  - IP-CIDR6,::1/128,DIRECT,no-resolve');
  lines.push('  - DOMAIN-SUFFIX,localhost,DIRECT');
  lines.push(`  - MATCH,${OUTBOUND_GATE}`);
  lines.push('');

  const yamlText = lines.join('\n');

  // Atomic pre-validation with `agy-mihomo.exe -t` before replacing live config (never corrupt running proxy!)
  if (options.validate !== false && existsSync(MIHOMO_EXE)) {
    const candidatePath = join(MIHOMO_DATA_DIR, 'agy-mihomo.candidate.yaml');
    writeFileSync(candidatePath, yamlText, 'utf-8');
    try {
      execFileSync(MIHOMO_EXE, ['-t', '-d', MIHOMO_DATA_DIR, '-f', candidatePath], {
        windowsHide: true,
        timeout: 10000,
        encoding: 'utf-8',
      });
    } catch (err) {
      const msg = String(err?.stdout || err?.stderr || err?.message || '配置校验失败');
      const errLine = msg.split(/\r?\n/).find((l) => /level=error|failed|invalid|error/i.test(l)) || msg.slice(0, 220);
      throw new Error(`Mihomo 配置预检未通过（已自动拦截，原正常配置未受影响）：${errLine.trim()}`);
    } finally {
      try { unlinkSync(candidatePath); } catch {}
    }
  }

  writeFileSync(INTERNAL_YAML, yamlText, 'utf-8');

  store.compiledMeta = {
    updatedAt: Date.now(),
    nodeCount: compiledProxies.length,
    nodeMeta,
  };
  saveSourcesStore(store);

  // Write lightweight external Clash targets list for C# launcher auto-cooperation
  writeFileSync(EXTERNAL_CLASH_TARGETS_JSON, JSON.stringify({ targets: clashExternalTargets }, null, 2), 'utf-8');

  return {
    nodeCount: compiledProxies.length,
    yamlPath: INTERNAL_YAML,
    nodeMeta,
    clashExternalTargets,
  };
}
