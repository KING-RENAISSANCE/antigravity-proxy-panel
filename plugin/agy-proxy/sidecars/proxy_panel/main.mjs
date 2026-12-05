import http from 'node:http';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';
import {
  AUTO_FAILOVER_GROUP,
  AUTO_FAST_GROUP,
  BRIDGE_PORT,
  INTERNAL_CTRL_PORT,
  INTERNAL_YAML,
  META_GROUPS,
  MIHOMO_EXE,
  OUTBOUND_GATE,
  PROBE_LISTENER_PORT,
  PROXY_ROOT,
  SINGLE_PROBE_GROUP,
  buildLocalPortProxyObject,
  compileAndWriteMihomoConfig,
  isBannedCountryCode,
  isBannedNodeName,
  loadSourcesStore,
  probeProxyExitTrace,
  readRuntimeStatusFile,
  readSecretFromYaml,
  readSettingsIni,
  saveSourcesStore,
  syncChangedExternalSources,
  syncExternalAppSource,
  syncSubscriptionSource,
  updateSettingsIni,
} from './lib/config-compiler.mjs';
import { CLIENT_CATALOG, scanInstalledClients } from './lib/external-clients.mjs';
import { normalizeMihomoProxy, parseAnyNodeInput } from './lib/uri-parser.mjs';
import { dumpProxiesArrayBlock, dumpProxyToYaml, parseYaml } from './lib/yaml-mini.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REAL_DELAYS_JSON = join(PROXY_ROOT, 'real-delays.json');
const REAL_BENCH_URL = 'https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta';

let realDelaysMap = loadRealDelays();
let benchmarkState = {
  running: false,
  done: 0,
  total: 0,
};

function loadRealDelays() {
  try {
    if (!existsSync(REAL_DELAYS_JSON)) return {};
    return JSON.parse(readFileSync(REAL_DELAYS_JSON, 'utf-8')) || {};
  } catch {
    return {};
  }
}

function saveRealDelays() {
  try {
    writeFileSync(REAL_DELAYS_JSON, JSON.stringify(realDelaysMap, null, 2), 'utf-8');
  } catch {}
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function genId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function detectRegion(name) {
  if (/香港|\bHK\b|HKT|hytron/i.test(name)) return { code: 'HK', label: '香港', badge: 'HK' };
  if (/日本|\bJP\b|东京|大阪|软银/i.test(name)) return { code: 'JP', label: '日本', badge: 'JP' };
  if (/新加坡|\bSG\b|狮城/i.test(name)) return { code: 'SG', label: '新加坡', badge: 'SG' };
  if (/台湾|\bTW\b|台北|大安|新北/i.test(name)) return { code: 'TW', label: '台湾', badge: 'TW' };
  if (/美国|\bUS\b|\bLA\b|LAX|SFO|DAL|美西|洛杉矶|芝加哥|休斯顿/i.test(name)) return { code: 'US', label: '美国', badge: 'US' };
  if (/德国|法兰克福|\bDE\b/i.test(name)) return { code: 'DE', label: '德国', badge: 'DE' };
  if (/荷兰|\bNL\b|阿姆斯特丹/i.test(name)) return { code: 'NL', label: '荷兰', badge: 'NL' };
  if (/加拿大|\bCA\b/i.test(name)) return { code: 'CA', label: '加拿大', badge: 'CA' };
  if (/英国|\bUK\b|\bGB\b|伦敦/i.test(name)) return { code: 'EU', label: '英国', badge: 'UK' };
  if (/韩国|\bKR\b|首尔/i.test(name)) return { code: 'OTHER', label: '韩国', badge: 'KR' };
  if (/瑞士|爱尔兰|法国|欧洲/i.test(name)) return { code: 'EU', label: '欧洲', badge: 'EU' };
  return { code: 'OTHER', label: '海外', badge: 'GL' };
}

function parseControllerHostPort(ctrlStr, fallbackPort = 9097) {
  const s = String(ctrlStr || '').trim();
  if (!s) return { host: '127.0.0.1', port: fallbackPort };
  if (s.startsWith(':')) return { host: '127.0.0.1', port: Number(s.slice(1)) || fallbackPort };
  const idx = s.lastIndexOf(':');
  if (idx > 0) {
    return {
      host: s.slice(0, idx) || '127.0.0.1',
      port: Number(s.slice(idx + 1)) || fallbackPort,
    };
  }
  return { host: '127.0.0.1', port: fallbackPort };
}

function mihomoRequest(port, method, path, secret, bodyObj = null, timeoutMs = 2500, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : null;
    const headers = { Accept: 'application/json' };
    if (secret) headers['Authorization'] = `Bearer ${secret}`;
    if (bodyStr !== null) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = Buffer.byteLength(bodyStr);
    }

    const req = http.request(
      {
        hostname: host,
        port,
        path,
        method,
        headers,
        agent: false,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(text ? JSON.parse(text) : {});
            } catch {
              resolve({});
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 200)}`));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (bodyStr !== null) req.write(bodyStr);
    req.end();
  });
}

function resolveLeafNode(proxiesMap, startName) {
  let cur = startName;
  const visited = new Set();
  while (cur && proxiesMap[cur] && !visited.has(cur)) {
    visited.add(cur);
    const item = proxiesMap[cur];
    if (item.now && item.now !== cur) cur = item.now;
    else break;
  }
  return cur || '';
}

/**
 * Compiles proxy-sources.json -> agy-mihomo.yaml and performs a zero-downtime
 * hot-reload on the running internal Mihomo core while preserving current RoutingSelection.
 */
async function compileAndHotReload(store) {
  const prevSecret = readSecretFromYaml(INTERNAL_YAML);
  const compileResult = compileAndWriteMihomoConfig(store, { validate: true });
  const settings = readSettingsIni();
  const nextSecret = readSecretFromYaml(INTERNAL_YAML);

  let reloaded = false;
  try {
    await mihomoRequest(
      INTERNAL_CTRL_PORT,
      'PUT',
      '/configs?force=true',
      prevSecret,
      { path: INTERNAL_YAML },
      3500
    );
    reloaded = true;

    // Preserve user's active routing selection across hot-reload
    await sleep(120);
    const pRes = await mihomoRequest(INTERNAL_CTRL_PORT, 'GET', '/proxies', nextSecret, null, 1200).catch(() => null);
    const gateAll = pRes?.proxies?.[OUTBOUND_GATE]?.all || [];
    const desired = settings.RoutingSelection || AUTO_FAST_GROUP;
    const targetToRestore = gateAll.includes(desired)
      ? desired
      : gateAll.includes(AUTO_FAST_GROUP)
        ? AUTO_FAST_GROUP
        : gateAll[0] || '';

    if (targetToRestore) {
      await mihomoRequest(
        INTERNAL_CTRL_PORT,
        'PUT',
        `/proxies/${encodeURIComponent(OUTBOUND_GATE)}`,
        nextSecret,
        { name: targetToRestore },
        1200
      ).catch(() => {});
      if (targetToRestore !== desired) {
        updateSettingsIni({ RoutingSelection: targetToRestore });
      }
    }
  } catch {
    reloaded = false;
  }

  return { ...compileResult, reloaded };
}

async function measureNodeRealDelay(port, secret, nodeName, timeoutMs = 5500, host = '127.0.0.1') {
  const testUrl = encodeURIComponent(REAL_BENCH_URL);
  const t0 = Date.now();
  try {
    const res = await mihomoRequest(
      port,
      'GET',
      `/proxies/${encodeURIComponent(nodeName)}/delay?url=${testUrl}&timeout=${timeoutMs}&expected=200`,
      secret,
      null,
      timeoutMs + 800,
      host
    );
    const wallClockMs = Math.max(1, Date.now() - t0);
    const firstByteMs = typeof res?.delay === 'number' ? res.delay : 0;
    realDelaysMap[nodeName] = {
      realMs: wallClockMs,
      firstByteMs,
      updatedAt: Date.now(),
    };
    return wallClockMs;
  } catch {
    realDelaysMap[nodeName] = {
      realMs: 0,
      firstByteMs: 0,
      updatedAt: Date.now(),
    };
    return 0;
  }
}

async function runBatchRealBenchmark(port, secret, nodeNames, host = '127.0.0.1') {
  if (benchmarkState.running) return;
  benchmarkState = { running: true, done: 0, total: nodeNames.length };
  try {
    if (port === INTERNAL_CTRL_PORT) {
      await mihomoRequest(port, 'PATCH', '/configs', secret, { 'unified-delay': false }, 800, host).catch(() => {});
    }
    const concurrency = 6;
    let cursor = 0;
    const worker = async () => {
      while (cursor < nodeNames.length) {
        const idx = cursor++;
        const name = nodeNames[idx];
        await measureNodeRealDelay(port, secret, name, 5200, host);
        benchmarkState.done++;
        if (benchmarkState.done % 6 === 0) saveRealDelays();
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(concurrency, nodeNames.length); i++) workers.push(worker());
    await Promise.all(workers);
    saveRealDelays();
  } finally {
    benchmarkState.running = false;
  }
}

async function probeExternalClashStatus(store, runtime, settings) {
  const candidates = [];
  if (runtime?.externalController) {
    const { host, port } = parseControllerHostPort(runtime.externalController, 9097);
    candidates.push({
      name: runtime.externalClientName || 'Clash',
      host,
      port,
      secret: '',
      configPath: '',
    });
  }
  for (const src of store.sources || []) {
    if (src.category !== 'external_app' || !src.enabled) continue;
    const def = CLIENT_CATALOG[src.clientType];
    if (def?.family !== 'clash') continue;
    const { host, port } = parseControllerHostPort(src.controllerHost || def.defaultController, 9097);
    if (!candidates.some((c) => c.host === host && c.port === port)) {
      candidates.push({
        name: src.name,
        host,
        port,
        secret: src.controllerSecret || (src.resolvedPath ? readSecretFromYaml(src.resolvedPath) : ''),
        configPath: src.resolvedPath || src.configPath || '',
      });
    }
  }
  if (candidates.length === 0) {
    const vergeYaml = join(settings.VergeDataDir || '', 'clash-verge.yaml');
    candidates.push({
      name: 'Clash Verge Rev',
      host: '127.0.0.1',
      port: 9097,
      secret: readSecretFromYaml(vergeYaml),
      configPath: vergeYaml,
    });
  }

  for (const c of candidates) {
    const sec = c.secret || (c.configPath ? readSecretFromYaml(c.configPath) : '');
    try {
      const [cfgRes, pRes, cRes] = await Promise.all([
        mihomoRequest(c.port, 'GET', '/configs', sec, null, 600, c.host),
        mihomoRequest(c.port, 'GET', '/proxies', sec, null, 600, c.host),
        mihomoRequest(c.port, 'GET', '/connections', sec, null, 600, c.host).catch(() => null),
      ]);
      if (cfgRes && pRes?.proxies) {
        return {
          alive: true,
          clientName: c.name,
          host: c.host,
          port: c.port,
          secret: sec,
          cfg: cfgRes,
          proxies: pRes.proxies,
          conns: cRes,
        };
      }
    } catch {}
  }

  return {
    alive: false,
    clientName: candidates[0]?.name || 'Clash',
    host: '127.0.0.1',
    port: 9097,
    secret: '',
    cfg: null,
    proxies: null,
    conns: null,
  };
}

function summarizeStoreForUi(store) {
  const sources = (store.sources || []).map((s) => ({
    id: s.id,
    category: s.category,
    clientType: s.clientType || '',
    name: s.name,
    enabled: s.enabled !== false,
    configPath: s.configPath || '',
    resolvedPath: s.resolvedPath || '',
    url: s.url || '',
    autoRefreshHours: Number(s.autoRefreshHours) || 0,
    protocol: s.protocol || '',
    host: s.host || '',
    port: Number(s.port) || 0,
    username: s.username || '',
    hasPassword: Boolean(s.password),
    exitCheck: s.exitCheck || null,
    nodeCount: s.category === 'local_port' ? (s.exitCheck?.ok ? 1 : 0) : (s.nodes || []).length,
    lastSyncedAt: s.lastSyncedAt || 0,
    lastSyncError: s.lastSyncError || '',
  }));

  const manualNodes = (store.manualNodes || []).map((m) => ({
    id: m.id,
    enabled: m.enabled !== false,
    verifiedCompliant: Boolean(m.verifiedCompliant),
    note: m.note || '',
    exitCheck: m.exitCheck || null,
    createdAt: m.createdAt || 0,
    updatedAt: m.updatedAt || 0,
    proxy: m.proxy,
    yaml: dumpProxyToYaml(m.proxy || {}),
  }));

  return { sources, manualNodes };
}

async function collectFullState() {
  const settings = readSettingsIni();
  const runtime = readRuntimeStatusFile();
  const store = loadSourcesStore();
  const internalSecret = readSecretFromYaml(INTERNAL_YAML);

  let internalAlive = false;
  let internalProxies = null;
  let internalConns = null;

  try {
    const [pRes, cRes] = await Promise.all([
      mihomoRequest(INTERNAL_CTRL_PORT, 'GET', '/proxies', internalSecret, null, 900),
      mihomoRequest(INTERNAL_CTRL_PORT, 'GET', '/connections', internalSecret, null, 900).catch(() => null),
    ]);
    internalProxies = pRes?.proxies || null;
    internalConns = cRes;
    internalAlive = Boolean(internalProxies);
  } catch {
    internalAlive = false;
  }

  const ext = await probeExternalClashStatus(store, runtime, settings);
  const runtimePrefersExternal = Boolean(
    runtime && runtime._isFresh && runtime.activeChannel === 'external_clash' && ext.alive
  );
  const usingExternal = runtimePrefersExternal || (!internalAlive && ext.alive && settings.ChannelPolicy !== 'internal');
  const activeChannel = usingExternal ? 'external_clash' : 'internal_mihomo';
  const proxyAttached = /127\.0\.0\.1:17897/.test(process.env.HTTP_PROXY || process.env.HTTPS_PROXY || '');
  const sourceProxies = usingExternal ? ext.proxies : internalProxies;
  const sourceConns = usingExternal ? ext.conns : internalConns;
  const nodeMetaMap = store.compiledMeta?.nodeMeta || {};

  let selectedModeOrNode = settings.RoutingSelection || AUTO_FAST_GROUP;
  let effectiveExitNode = '';
  let autoFastCurrent = '';
  let failoverCurrent = '';
  const nodes = [];

  if (sourceProxies) {
    if (!usingExternal && sourceProxies[OUTBOUND_GATE]) {
      const gate = sourceProxies[OUTBOUND_GATE];
      selectedModeOrNode = gate.now || selectedModeOrNode;
      effectiveExitNode = resolveLeafNode(sourceProxies, selectedModeOrNode);
      autoFastCurrent = sourceProxies[AUTO_FAST_GROUP]?.now || '';
      failoverCurrent = resolveLeafNode(sourceProxies, AUTO_FAILOVER_GROUP);

      const candidateNames = Array.isArray(gate.all) ? gate.all : [];
      for (const name of candidateNames) {
        if (META_GROUPS.has(name)) continue;
        const meta = nodeMetaMap[name] || null;
        const verifiedCompliant = Boolean(meta?.verifiedCompliant);
        if (!verifiedCompliant && meta?.category !== 'local_port' && isBannedNodeName(name, settings.StrictBannedFilter)) {
          continue;
        }
        const pObj = sourceProxies[name];
        if (!pObj) continue;
        const region = detectRegion(name);
        const cached = realDelaysMap[name];
        nodes.push({
          name,
          type: String(pObj.type || 'Proxy'),
          udp: Boolean(pObj.udp),
          delay: cached?.realMs || 0,
          firstByteMs: cached?.firstByteMs || 0,
          testedAt: cached?.updatedAt || 0,
          regionCode: region.code,
          regionLabel: region.label,
          regionBadge: region.badge,
          isGemini: /gemini/i.test(name),
          isActiveExit: name === effectiveExitNode,
          isPinnedTarget: name === selectedModeOrNode,
          sourceId: meta?.sourceId || 'external-default',
          sourceName: meta?.sourceName || '内置配置',
          sourceCategory: meta?.category || 'external_app',
          clientType: meta?.clientType || '',
          manualId: meta?.manualId || null,
          verifiedCompliant,
          exitCheck: meta?.exitCheck || null,
        });
      }
    } else if (usingExternal && sourceProxies['GLOBAL']) {
      const g = sourceProxies['GLOBAL'];
      selectedModeOrNode = g.now || 'GLOBAL';
      effectiveExitNode = resolveLeafNode(sourceProxies, selectedModeOrNode);
      const candidateNames = Array.isArray(g.all) ? g.all : [];
      for (const name of candidateNames) {
        const pObj = sourceProxies[name];
        if (!pObj || ['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject'].includes(pObj.type)) continue;
        if (isBannedNodeName(name, settings.StrictBannedFilter)) continue;
        const region = detectRegion(name);
        const cached = realDelaysMap[name];
        nodes.push({
          name,
          type: String(pObj.type || 'Proxy'),
          udp: Boolean(pObj.udp),
          delay: cached?.realMs || 0,
          firstByteMs: cached?.firstByteMs || 0,
          testedAt: cached?.updatedAt || 0,
          regionCode: region.code,
          regionLabel: region.label,
          regionBadge: region.badge,
          isGemini: /gemini/i.test(name),
          isActiveExit: name === effectiveExitNode,
          isPinnedTarget: name === selectedModeOrNode,
          sourceId: 'external-live',
          sourceName: ext.clientName || '外部 Clash',
          sourceCategory: 'external_app',
          clientType: 'clash_external',
          manualId: null,
          verifiedCompliant: false,
          exitCheck: null,
        });
      }
    }
  }

  let routingModeType = 'manual';
  if (usingExternal) routingModeType = 'external_global';
  else if (selectedModeOrNode === AUTO_FAST_GROUP) routingModeType = 'auto_fastest';
  else if (selectedModeOrNode === AUTO_FAILOVER_GROUP) routingModeType = 'auto_failover';

  const exitNodeObj = nodes.find((n) => n.name === effectiveExitNode) || null;
  const uiStore = summarizeStoreForUi(store);

  const categoryCounts = {
    all: nodes.length,
    external_app: 0,
    subscription: 0,
    manual: 0,
    local_port: 0,
  };
  for (const n of nodes) {
    if (categoryCounts[n.sourceCategory] !== undefined) {
      categoryCounts[n.sourceCategory]++;
    }
  }

  return {
    ok: true,
    timestamp: Date.now(),
    proxyAttached,
    internalCorePresent: existsSync(MIHOMO_EXE),
    benchmark: { ...benchmarkState },
    activeChannel,
    channelPolicy: settings.ChannelPolicy || 'internal',
    routingModeType,
    selectedTarget: selectedModeOrNode,
    effectiveExitNode: effectiveExitNode && effectiveExitNode !== 'REJECT'
      ? effectiveExitNode
      : (nodes.length === 0 ? '尚未添加可用节点' : '正在连接...'),
    effectiveExitDelay: exitNodeObj ? exitNodeObj.delay : 0,
    effectiveExitFirstByte: exitNodeObj ? exitNodeObj.firstByteMs : 0,
    effectiveExitRegion: exitNodeObj ? exitNodeObj.regionLabel : detectRegion(effectiveExitNode).label,
    effectiveExitSource: exitNodeObj ? exitNodeObj.sourceName : '',
    autoFastCurrent,
    failoverCurrent,
    internalAlive,
    externalStatus: {
      running: ext.alive,
      clientName: ext.clientName || 'Clash',
      mode: ext.cfg?.mode || 'closed',
      tunEnabled: Boolean(ext.cfg?.tun?.enable),
      globalNow: ext.proxies?.GLOBAL ? resolveLeafNode(ext.proxies, ext.proxies.GLOBAL.now) : '',
      note: runtime?.externalNote || '',
    },
    stats: {
      activeConnections: Array.isArray(sourceConns?.connections) ? sourceConns.connections.length : 0,
      uploadTotal: sourceConns?.uploadTotal || 0,
      downloadTotal: sourceConns?.downloadTotal || 0,
    },
    groups: {
      outboundGate: OUTBOUND_GATE,
      autoFast: AUTO_FAST_GROUP,
      autoFailover: AUTO_FAILOVER_GROUP,
    },
    categoryCounts,
    nodes,
    sources: uiStore.sources,
    manualNodes: uiStore.manualNodes,
  };
}

async function ensureInternalCoreForControl() {
  const secret = readSecretFromYaml(INTERNAL_YAML);
  try {
    await mihomoRequest(INTERNAL_CTRL_PORT, 'GET', '/version', secret, null, 500);
    return true;
  } catch {}

  updateSettingsIni({ ChannelPolicy: 'internal' });
  for (let i = 0; i < 16; i++) {
    await sleep(250);
    try {
      const s = readSecretFromYaml(INTERNAL_YAML);
      await mihomoRequest(INTERNAL_CTRL_PORT, 'GET', '/version', s, null, 400);
      return true;
    } catch {}
  }
  return false;
}

async function evictIdleStaleNodeConnections(port, secret, newLeafNode) {
  try {
    const snap1 = await mihomoRequest(port, 'GET', '/connections', secret, null, 600);
    const conns1 = Array.isArray(snap1?.connections) ? snap1.connections : [];
    const staleCandidates = new Map();
    for (const c of conns1) {
      const chains = Array.isArray(c.chains) ? c.chains : [];
      if (!c.id || chains.includes(newLeafNode)) continue;
      staleCandidates.set(c.id, (Number(c.upload) || 0) + (Number(c.download) || 0));
    }
    if (staleCandidates.size === 0) return;
    await sleep(160);
    const snap2 = await mihomoRequest(port, 'GET', '/connections', secret, null, 600);
    const conns2 = Array.isArray(snap2?.connections) ? snap2.connections : [];
    for (const c of conns2) {
      if (!staleCandidates.has(c.id)) continue;
      const prevBytes = staleCandidates.get(c.id);
      const nowBytes = (Number(c.upload) || 0) + (Number(c.download) || 0);
      if (nowBytes === prevBytes) {
        await mihomoRequest(port, 'DELETE', `/connections/${encodeURIComponent(c.id)}`, secret, null, 400).catch(() => {});
      }
    }
  } catch {}
}

/**
 * Probes real exit country/IP for ANY specific Mihomo node using the isolated
 * loopback probe listener (127.0.0.1:17899 -> 🔍AGY单节点探测), without disturbing
 * Antigravity's active traffic on 17897/17898.
 */
async function probeSingleMihomoNodeExit(nodeName) {
  const ready = await ensureInternalCoreForControl();
  if (!ready) throw new Error('内置内核未运行，无法进行单节点隔离探测');

  const secret = readSecretFromYaml(INTERNAL_YAML);
  await mihomoRequest(
    INTERNAL_CTRL_PORT,
    'PUT',
    `/proxies/${encodeURIComponent(SINGLE_PROBE_GROUP)}`,
    secret,
    { name: nodeName },
    1200
  );

  try {
    return await probeProxyExitTrace({
      protocol: 'http',
      host: '127.0.0.1',
      port: PROBE_LISTENER_PORT,
      timeoutMs: 6500,
    });
  } finally {
    await mihomoRequest(
      INTERNAL_CTRL_PORT,
      'PUT',
      `/proxies/${encodeURIComponent(SINGLE_PROBE_GROUP)}`,
      secret,
      { name: 'REJECT' },
      600
    ).catch(() => {});
  }
}

// Background optional subscription scheduler (strictly proxy-only, never silent direct!)
setInterval(async () => {
  try {
    const store = loadSourcesStore();
    let updated = false;
    const now = Date.now();
    for (const src of store.sources || []) {
      if (src.category !== 'subscription' || !src.enabled) continue;
      const hours = Number(src.autoRefreshHours) || 0;
      if (hours <= 0) continue;
      if (now - (src.lastSyncedAt || 0) >= hours * 3600 * 1000) {
        const res = await syncSubscriptionSource(src, { allowDirect: false });
        if (res.ok) updated = true;
      }
    }
    if (updated) {
      await compileAndHotReload(store);
    }
  } catch {}
}, 5 * 60 * 1000).unref();

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
  Expires: '0',
};

const app = new SidecarApp();

app.page('/', () => new Response(readFileSync(join(__dirname, 'index.html'), 'utf-8'), { contentType: 'text/html; charset=utf-8', headers: NO_CACHE_HEADERS }));
app.page('/styles.css', () => new Response(readFileSync(join(__dirname, 'styles.css'), 'utf-8'), { contentType: 'text/css; charset=utf-8', headers: NO_CACHE_HEADERS }));
app.page('/app.js', () => new Response(readFileSync(join(__dirname, 'app.js'), 'utf-8'), { contentType: 'application/javascript; charset=utf-8', headers: NO_CACHE_HEADERS }));

app.api('/api/state', async () => {
  return await collectFullState();
});

app.api('/api/select', async (data) => {
  const target = String(data?.target || '').trim();
  if (!target) throw new Error('Missing target');

  const settings = readSettingsIni();
  const store = loadSourcesStore();
  const meta = store.compiledMeta?.nodeMeta?.[target];

  if (target !== AUTO_FAST_GROUP && target !== AUTO_FAILOVER_GROUP) {
    if (meta?.category === 'local_port') {
      // Mandatory live exit verification before routing through an external local port channel!
      const src = (store.sources || []).find((s) => s.id === meta.sourceId);
      if (!src) throw new Error('找不到对应的本地端口通道配置');
      const probe = await probeProxyExitTrace({
        protocol: src.protocol,
        host: src.host,
        port: src.port,
        username: src.username,
        password: src.password,
      });
      src.exitCheck = probe;
      saveSourcesStore(store);
      if (!probe.ok || probe.banned) {
        throw new Error(`安全拦截：本地端口 ${src.host}:${src.port} 真实出口为受限地区 (${probe.loc})，已拒绝切换！`);
      }
    } else if (!meta?.verifiedCompliant && isBannedNodeName(target, settings.StrictBannedFilter)) {
      throw new Error('该节点属于禁止或不支持的出站地区，已被安全策略拦截');
    }
  }

  updateSettingsIni({ RoutingSelection: target });
  const ready = await ensureInternalCoreForControl();
  if (!ready) {
    throw new Error('内置代理核心正在启动中，请稍后重试（若缺少 agy-mihomo.exe，请先在「来源管理」指定内核）');
  }

  const secret = readSecretFromYaml(INTERNAL_YAML);
  await mihomoRequest(
    INTERNAL_CTRL_PORT,
    'PUT',
    `/proxies/${encodeURIComponent(OUTBOUND_GATE)}`,
    secret,
    { name: target },
    1500
  );

  const st = await collectFullState();
  if (st.effectiveExitNode && st.effectiveExitNode !== '尚未添加可用节点') {
    evictIdleStaleNodeConnections(INTERNAL_CTRL_PORT, secret, st.effectiveExitNode).catch(() => {});
    if (!realDelaysMap[st.effectiveExitNode]?.realMs) {
      measureNodeRealDelay(INTERNAL_CTRL_PORT, secret, st.effectiveExitNode, 5000)
        .then(() => saveRealDelays())
        .catch(() => {});
    }
  }
  return st;
});

app.api('/api/channel-policy', async (data) => {
  const policy = data?.policy === 'auto' ? 'auto' : 'internal';
  updateSettingsIni({ ChannelPolicy: policy });
  await sleep(2100);
  return await collectFullState();
});

app.api('/api/test-delays', async (data) => {
  const singleNode = typeof data?.nodeName === 'string' ? data.nodeName.trim() : '';
  const stateBefore = await collectFullState();
  const usingExt = stateBefore.activeChannel === 'external_clash' && !stateBefore.internalAlive;
  let port = INTERNAL_CTRL_PORT;
  let host = '127.0.0.1';
  let secret = readSecretFromYaml(INTERNAL_YAML);

  if (usingExt) {
    const ext = await probeExternalClashStatus(loadSourcesStore(), readRuntimeStatusFile(), readSettingsIni());
    port = ext.port;
    host = ext.host;
    secret = ext.secret;
  }

  if (singleNode) {
    await measureNodeRealDelay(port, secret, singleNode, 5500, host);
    saveRealDelays();
    return await collectFullState();
  }

  const allNames = (stateBefore.nodes || []).map((n) => n.name);
  if (!benchmarkState.running && allNames.length > 0) {
    runBatchRealBenchmark(port, secret, allNames, host).catch((e) => console.error('Batch benchmark error:', e));
    await sleep(120);
  }
  return await collectFullState();
});

app.api('/api/check-exit', async () => {
  return await probeProxyExitTrace({
    protocol: 'http',
    host: '127.0.0.1',
    port: BRIDGE_PORT,
    timeoutMs: 5500,
  });
});

app.api('/api/probe-node-exit', async (data) => {
  // Mode 1: Direct local/remote HTTP or SOCKS5 port check
  if (data?.port) {
    return await probeProxyExitTrace({
      protocol: data.protocol || 'socks5',
      host: data.host || '127.0.0.1',
      port: Number(data.port),
      username: data.username || '',
      password: data.password || '',
      timeoutMs: 6500,
    });
  }

  // Mode 2: Isolated single Mihomo node exit check via port 17899
  const manualId = data?.manualId ? String(data.manualId) : '';
  let nodeName = String(data?.nodeName || '').trim();
  if (manualId) {
    const store = loadSourcesStore();
    const metaEntries = Object.entries(store.compiledMeta?.nodeMeta || {});
    const matched = metaEntries.find(([, meta]) => meta?.manualId === manualId);
    if (matched) nodeName = matched[0];
  }
  if (!nodeName) throw new Error('缺少待探测的节点名称或端口（若节点已停用，请先启用后再探测）');
  const res = await probeSingleMihomoNodeExit(nodeName);

  if (manualId) {
    const store = loadSourcesStore();
    const item = (store.manualNodes || []).find((m) => m.id === manualId);
    if (item) {
      item.exitCheck = res;
      if (res.ok && !res.banned) {
        item.verifiedCompliant = true;
      }
      saveSourcesStore(store);
    }
  }
  return res;
});

app.api('/api/sources/scan', async () => {
  const settings = readSettingsIni();
  const store = loadSourcesStore();
  const scan = await scanInstalledClients(settings);
  const existingTypes = new Set(store.sources.filter((s) => s.category === 'external_app').map((s) => s.clientType));
  const existingPorts = new Set(store.sources.filter((s) => s.category === 'local_port').map((s) => `${s.host}:${s.port}`));

  return {
    ok: true,
    clients: scan.clients.map((c) => ({
      ...c,
      alreadyAddedAsApp: existingTypes.has(c.clientType),
      alreadyAddedAsPort: existingPorts.has(`127.0.0.1:${c.detectedPort}`),
    })),
    genericOpenPorts: scan.genericOpenPorts.map((p) => ({
      ...p,
      alreadyAddedAsPort: existingPorts.has(`${p.host}:${p.port}`),
    })),
    mihomoCores: scan.mihomoCores,
    internalCorePresent: existsSync(MIHOMO_EXE),
  };
});

app.api('/api/sources/add', async (data) => {
  const category = String(data?.category || '').trim();
  const store = loadSourcesStore();

  if (category === 'external_app') {
    const clientType = String(data.clientType || 'custom_yaml').trim();
    const configPath = String(data.configPath || '').trim();
    const name = String(data.name || CLIENT_CATALOG[clientType]?.name || '外部代理软件').trim();
    if (!configPath) throw new Error('请填写外部代理软件的配置文件或数据目录路径');

    const src = {
      id: genId('ext'),
      category: 'external_app',
      clientType,
      name,
      enabled: true,
      configPath,
      appDir: String(data.appDir || '').trim(),
      controllerHost: String(data.controllerHost || CLIENT_CATALOG[clientType]?.defaultController || '').trim(),
      controllerSecret: String(data.controllerSecret || '').trim(),
      mixedPort: Number(data.mixedPort) || CLIENT_CATALOG[clientType]?.defaultPort || 0,
      lastSyncedAt: 0,
      lastSyncError: '',
      lastMtimeMs: 0,
      nodes: [],
    };

    const syncRes = await syncExternalAppSource(src);
    if (!syncRes.ok) {
      throw new Error(`读取外部软件节点失败: ${syncRes.error}`);
    }
    if (syncRes.count === 0) {
      throw new Error('已读取配置，但未解析到可用代理节点，请确认该软件已导入并更新订阅');
    }

    // Replace existing source with same clientType + same resolvedPath if duplicate
    const existingIdx = store.sources.findIndex(
      (s) => s.category === 'external_app' && s.clientType === src.clientType && (s.resolvedPath || s.configPath) === (src.resolvedPath || src.configPath)
    );
    if (existingIdx >= 0) {
      src.id = store.sources[existingIdx].id;
      store.sources[existingIdx] = src;
    } else {
      store.sources.push(src);
    }

    const compiled = await compileAndHotReload(store);
    return {
      ok: true,
      addedSource: src,
      syncedCount: syncRes.count,
      reloaded: compiled.reloaded,
      state: await collectFullState(),
    };
  }

  if (category === 'subscription') {
    const url = String(data.url || '').trim();
    const name = String(data.name || '远程订阅').trim();
    const autoRefreshHours = Math.max(0, Number(data.autoRefreshHours) || 0);
    const allowDirect = Boolean(data.allowDirect);
    if (!url) throw new Error('请输入远程订阅链接');

    const src = {
      id: genId('sub'),
      category: 'subscription',
      name,
      url,
      enabled: true,
      autoRefreshHours,
      lastSyncedAt: 0,
      lastSyncError: '',
      nodes: [],
    };

    const syncRes = await syncSubscriptionSource(src, { allowDirect });
    if (!syncRes.ok) {
      throw new Error(syncRes.error);
    }

    store.sources.push(src);
    const compiled = await compileAndHotReload(store);
    return {
      ok: true,
      addedSource: src,
      syncedCount: syncRes.count,
      reloaded: compiled.reloaded,
      state: await collectFullState(),
    };
  }

  if (category === 'local_port') {
    const protocol = String(data.protocol || 'socks5').toLowerCase().startsWith('socks') ? 'socks5' : 'http';
    const host = String(data.host || '127.0.0.1').trim() || '127.0.0.1';
    const port = Number(data.port);
    const username = String(data.username || '').trim();
    const password = String(data.password || '').trim();
    const name = String(data.name || `外部通道 (${host}:${port})`).trim();
    if (!port || port <= 0 || port > 65535) throw new Error('请输入有效端口号 (1~65535)');
    if (host === '127.0.0.1' && [BRIDGE_PORT, 17898, PROBE_LISTENER_PORT, INTERNAL_CTRL_PORT].includes(port)) {
      throw new Error(`端口 ${port} 为 Antigravity 内置代理保留端口，禁止回环接入`);
    }

    // Mandatory real exit IP compliance verification before adding!
    const probe = await probeProxyExitTrace({ protocol, host, port, username, password, timeoutMs: 6500 });
    if (!probe.ok || probe.banned || isBannedCountryCode(probe.loc)) {
      throw new Error(`安全拦截：该端口真实出口为受限地区 (${probe.loc || '未知'})，严禁接入中国大陆/受限地区出口！请确认外部软件已开启海外全局节点后重试。`);
    }

    const src = {
      id: genId('port'),
      category: 'local_port',
      name,
      enabled: true,
      protocol,
      host,
      port,
      username,
      password,
      exitCheck: probe,
      lastSyncedAt: Date.now(),
      lastSyncError: '',
      nodes: [],
    };
    src.nodes = [buildLocalPortProxyObject(src)];

    store.sources.push(src);
    const compiled = await compileAndHotReload(store);
    return {
      ok: true,
      addedSource: src,
      exitCheck: probe,
      reloaded: compiled.reloaded,
      state: await collectFullState(),
    };
  }

  throw new Error(`不支持的来源类型: ${category}`);
});

app.api('/api/sources/update', async (data) => {
  const id = String(data?.id || '').trim();
  const store = loadSourcesStore();
  const src = store.sources.find((s) => s.id === id);
  if (!src) throw new Error('找不到对应的来源');

  if (typeof data.enabled === 'boolean') {
    if (data.enabled && src.category === 'local_port') {
      const probe = await probeProxyExitTrace({
        protocol: src.protocol,
        host: src.host,
        port: src.port,
        username: src.username,
        password: src.password,
      });
      src.exitCheck = probe;
      if (!probe.ok || probe.banned) {
        throw new Error(`安全拦截：本地端口 ${src.host}:${src.port} 当前出口为受限地区 (${probe.loc})，无法启用`);
      }
    }
    src.enabled = data.enabled;
  }
  if (typeof data.name === 'string' && data.name.trim()) src.name = data.name.trim();
  if (typeof data.autoRefreshHours === 'number') src.autoRefreshHours = Math.max(0, data.autoRefreshHours);
  if (typeof data.url === 'string' && data.url.trim()) src.url = data.url.trim();
  if (typeof data.configPath === 'string' && data.configPath.trim()) src.configPath = data.configPath.trim();

  const compiled = await compileAndHotReload(store);
  return { ok: true, reloaded: compiled.reloaded, state: await collectFullState() };
});

app.api('/api/sources/sync', async (data) => {
  const id = String(data?.id || '').trim();
  const allowDirect = Boolean(data?.allowDirect);
  const store = loadSourcesStore();

  if (id === 'ALL') {
    await syncChangedExternalSources(store, { force: true });
    for (const src of store.sources) {
      if (src.category === 'subscription' && src.enabled) {
        await syncSubscriptionSource(src, { allowDirect });
      }
    }
    const compiled = await compileAndHotReload(store);
    return { ok: true, reloaded: compiled.reloaded, state: await collectFullState() };
  }

  const src = store.sources.find((s) => s.id === id);
  if (!src) throw new Error('找不到对应的来源');

  let res;
  if (src.category === 'external_app') {
    res = await syncExternalAppSource(src);
    if (!res.ok) throw new Error(res.error);
  } else if (src.category === 'subscription') {
    res = await syncSubscriptionSource(src, { allowDirect });
    if (!res.ok) throw new Error(res.error);
  } else if (src.category === 'local_port') {
    const probe = await probeProxyExitTrace({
      protocol: src.protocol,
      host: src.host,
      port: src.port,
      username: src.username,
      password: src.password,
    });
    src.exitCheck = probe;
    src.lastSyncedAt = Date.now();
    if (!probe.ok || probe.banned) {
      src.enabled = false;
      await compileAndHotReload(store);
      throw new Error(`安全拦截：检测到端口出口变为受限地区 (${probe.loc})，已自动禁用该通道！`);
    }
    res = { ok: true, count: 1, exitCheck: probe };
  }

  const compiled = await compileAndHotReload(store);
  return { ok: true, syncResult: res, reloaded: compiled.reloaded, state: await collectFullState() };
});

app.api('/api/sources/delete', async (data) => {
  const id = String(data?.id || '').trim();
  const store = loadSourcesStore();
  const before = store.sources.length;
  store.sources = store.sources.filter((s) => s.id !== id);
  if (store.sources.length === before) throw new Error('找不到待删除的来源');

  const compiled = await compileAndHotReload(store);
  return { ok: true, reloaded: compiled.reloaded, state: await collectFullState() };
});

app.api('/api/manual/preview', async (data) => {
  const rawText = String(data?.rawText || '');
  const parsed = parseAnyNodeInput(rawText);
  return {
    ok: true,
    format: parsed.format,
    count: parsed.nodes.length,
    nodes: parsed.nodes.slice(0, 120),
    warnings: parsed.warnings.slice(0, 20),
  };
});

app.api('/api/manual/add', async (data) => {
  const store = loadSourcesStore();
  const verifiedCompliant = Boolean(data?.verifiedCompliant);
  const toAdd = [];

  if (typeof data?.rawText === 'string' && data.rawText.trim()) {
    const parsed = parseAnyNodeInput(data.rawText);
    if (parsed.nodes.length === 0) {
      throw new Error('未能解析出有效代理节点，请检查分享链接、Base64 或 Clash YAML 格式');
    }
    for (const p of parsed.nodes) toAdd.push(p);
  } else if (data?.proxy && typeof data.proxy === 'object') {
    const norm = normalizeMihomoProxy(data.proxy);
    if (!norm) throw new Error('节点参数不完整：必须包含有效的协议类型、服务器地址和端口');
    toAdd.push(norm);
  } else if (Array.isArray(data?.proxies)) {
    for (const item of data.proxies) {
      const norm = normalizeMihomoProxy(item);
      if (norm) toAdd.push(norm);
    }
  }

  if (toAdd.length === 0) {
    throw new Error('没有可添加的有效节点');
  }

  const settings = readSettingsIni();
  const now = Date.now();
  let blockedCount = 0;
  let addedCount = 0;

  for (const proxy of toAdd) {
    if (!verifiedCompliant && isBannedNodeName(proxy.name, settings.StrictBannedFilter)) {
      blockedCount++;
      continue;
    }
    store.manualNodes.push({
      id: genId('man'),
      enabled: true,
      verifiedCompliant,
      note: String(data?.note || '').trim(),
      createdAt: now,
      updatedAt: now,
      exitCheck: null,
      proxy,
    });
    addedCount++;
  }

  if (addedCount === 0 && blockedCount > 0) {
    throw new Error('所有节点名称均命中受限地区/敏感词黑名单；若确认该节点为合规海外出口（如国内入口中转至海外），请勾选「已确认合规海外出口」后重试');
  }

  const compiled = await compileAndHotReload(store);
  return {
    ok: true,
    addedCount,
    blockedCount,
    reloaded: compiled.reloaded,
    state: await collectFullState(),
  };
});

app.api('/api/manual/update', async (data) => {
  const id = String(data?.id || '').trim();
  const store = loadSourcesStore();
  const item = store.manualNodes.find((m) => m.id === id);
  if (!item) throw new Error('找不到对应的手动节点');

  if (typeof data.enabled === 'boolean') item.enabled = data.enabled;
  if (typeof data.verifiedCompliant === 'boolean') item.verifiedCompliant = data.verifiedCompliant;
  if (typeof data.note === 'string') item.note = data.note.trim();

  if (typeof data.yamlText === 'string' && data.yamlText.trim()) {
    const parsed = parseYaml(data.yamlText);
    const obj = Array.isArray(parsed) ? parsed[0] : parsed;
    const norm = normalizeMihomoProxy(obj);
    if (!norm) throw new Error('YAML 节点配置无效，请确保包含 name、type、server 和 port');
    item.proxy = norm;
  } else if (data.proxy && typeof data.proxy === 'object') {
    const norm = normalizeMihomoProxy(data.proxy);
    if (!norm) throw new Error('节点参数无效，请确保包含有效的协议、服务器地址和端口');
    item.proxy = norm;
  }

  item.updatedAt = Date.now();
  const compiled = await compileAndHotReload(store);
  return { ok: true, reloaded: compiled.reloaded, state: await collectFullState() };
});

app.api('/api/manual/delete', async (data) => {
  const id = String(data?.id || '').trim();
  const store = loadSourcesStore();
  if (id === 'ALL') {
    store.manualNodes = [];
  } else {
    const before = store.manualNodes.length;
    store.manualNodes = store.manualNodes.filter((m) => m.id !== id);
    if (store.manualNodes.length === before) throw new Error('找不到待删除的手动节点');
  }
  const compiled = await compileAndHotReload(store);
  return { ok: true, reloaded: compiled.reloaded, state: await collectFullState() };
});

app.api('/api/manual/export', async (data) => {
  const fmt = String(data?.format || 'yaml').toLowerCase();
  const store = loadSourcesStore();
  const proxies = (store.manualNodes || []).map((m) => m.proxy).filter(Boolean);
  if (fmt === 'json') {
    return {
      ok: true,
      format: 'json',
      count: proxies.length,
      content: JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          manualNodes: store.manualNodes,
          sources: (store.sources || []).map(({ nodes, ...rest }) => rest),
        },
        null,
        2
      ),
    };
  }
  return {
    ok: true,
    format: 'yaml',
    count: proxies.length,
    content: dumpProxiesArrayBlock(proxies),
  };
});

app.api('/api/core/set-path', async (data) => {
  const exePath = String(data?.exePath || '').trim().replace(/^['"]|['"]$/g, '');
  if (!exePath || !existsSync(exePath)) {
    throw new Error(`找不到内核文件: ${exePath}`);
  }
  copyFileSync(exePath, MIHOMO_EXE);
  updateSettingsIni({ MihomoExe: exePath });
  const store = loadSourcesStore();
  await compileAndHotReload(store);
  return { ok: true, state: await collectFullState() };
});

await app.run();
