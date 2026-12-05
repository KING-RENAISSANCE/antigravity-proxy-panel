/**
 * Auto-discovery & multi-format parser for common Windows proxy clients:
 *   - Clash family: Clash Verge Rev, Mihomo Party (Clash Party), FlClash, Clash Nyanpasu, Clash for Windows
 *   - Non-Clash:    v2rayN (SQLite guiNDB.db / guiNConfig.json / config.json),
 *                   NekoBox / NekoRay (config/profiles/*.json),
 *                   Hiddify (Sing-box JSON / Clash YAML)
 */

import { existsSync, readdirSync, readFileSync, statSync, copyFileSync, unlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, extname, basename, isAbsolute } from 'node:path';
import net from 'node:net';
import { extractClashYamlSections, parseYaml } from './yaml-mini.mjs';
import {
  convertSingboxOutboundToMihomo,
  normalizeMihomoProxy,
  parseAnyNodeInput,
  parseSingleShareUri,
} from './uri-parser.mjs';

const HOME = homedir();
const APPDATA = process.env.APPDATA || join(HOME, 'AppData', 'Roaming');
const LOCALAPPDATA = process.env.LOCALAPPDATA || join(HOME, 'AppData', 'Local');
const PROGRAM_FILES = process.env.ProgramFiles || 'C:\\Program Files';
const PROGRAM_FILES_X86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

export const CLIENT_CATALOG = {
  clash_verge: {
    clientType: 'clash_verge',
    name: 'Clash Verge Rev',
    family: 'clash',
    defaultPort: 7897,
    defaultProtocol: 'http',
    defaultController: '127.0.0.1:9097',
    dataDirs: [
      join(APPDATA, 'io.github.clash-verge-rev.clash-verge-rev'),
      join(LOCALAPPDATA, 'io.github.clash-verge-rev.clash-verge-rev'),
    ],
    appDirs: [
      join(PROGRAM_FILES, 'Clash Verge'),
      join(LOCALAPPDATA, 'Programs', 'Clash Verge'),
      'D:\\Program Files\\Clash Verge',
      'C:\\Program Files\\Clash Verge',
      'D:\\Programs\\Clash Verge',
    ],
    configCandidates: ['clash-verge.yaml', 'config.yaml'],
    coreCandidates: ['verge-mihomo.exe', 'verge-mihomo-alpha.exe', 'mihomo.exe'],
  },
  mihomo_party: {
    clientType: 'mihomo_party',
    name: 'Mihomo Party / Clash Party',
    family: 'clash',
    defaultPort: 7890,
    defaultProtocol: 'http',
    defaultController: '127.0.0.1:9090',
    dataDirs: [
      join(APPDATA, 'mihomo-party'),
      join(APPDATA, 'clash-party'),
      join(LOCALAPPDATA, 'mihomo-party'),
      join(LOCALAPPDATA, 'clash-party'),
    ],
    appDirs: [
      join(PROGRAM_FILES, 'Mihomo Party'),
      join(PROGRAM_FILES, 'Clash Party'),
      join(LOCALAPPDATA, 'Programs', 'mihomo-party'),
      join(LOCALAPPDATA, 'Programs', 'clash-party'),
      'D:\\Program Files\\Mihomo Party',
      'D:\\Program Files\\Clash Party',
    ],
    configCandidates: [join('work', 'config.yaml'), 'config.yaml', 'clash.yaml'],
    coreCandidates: [
      join('resources', 'sidecar', 'mihomo.exe'),
      join('resources', 'sidecar', 'mihomo-alpha.exe'),
      'mihomo.exe',
    ],
  },
  flclash: {
    clientType: 'flclash',
    name: 'FlClash',
    family: 'clash',
    defaultPort: 7890,
    defaultProtocol: 'http',
    defaultController: '127.0.0.1:9090',
    dataDirs: [
      join(APPDATA, 'com.follow.clash'),
      join(APPDATA, 'FlClash'),
      join(HOME, 'Documents', 'FlClash'),
    ],
    appDirs: [
      join(PROGRAM_FILES, 'FlClash'),
      join(LOCALAPPDATA, 'Programs', 'FlClash'),
      'D:\\Program Files\\FlClash',
      'D:\\Programs\\FlClash',
    ],
    configCandidates: ['config.yaml', join('profiles', 'config.yaml')],
    coreCandidates: ['FlClashCore.exe', 'mihomo.exe'],
  },
  clash_nyanpasu: {
    clientType: 'clash_nyanpasu',
    name: 'Clash Nyanpasu',
    family: 'clash',
    defaultPort: 7890,
    defaultProtocol: 'http',
    defaultController: '127.0.0.1:9090',
    dataDirs: [
      join(APPDATA, 'clash-nyanpasu'),
      join(LOCALAPPDATA, 'clash-nyanpasu'),
    ],
    appDirs: [
      join(PROGRAM_FILES, 'Clash Nyanpasu'),
      join(LOCALAPPDATA, 'Programs', 'Clash Nyanpasu'),
      'D:\\Program Files\\Clash Nyanpasu',
    ],
    configCandidates: ['clash-config.yaml', 'config.yaml'],
    coreCandidates: ['mihomo.exe', 'mihomo-alpha.exe', 'clash-meta.exe'],
  },
  clash_cfw: {
    clientType: 'clash_cfw',
    name: 'Clash for Windows',
    family: 'clash',
    defaultPort: 7890,
    defaultProtocol: 'http',
    defaultController: '127.0.0.1:9090',
    dataDirs: [
      join(HOME, '.config', 'clash'),
    ],
    appDirs: [
      join(PROGRAM_FILES, 'Clash for Windows'),
      join(LOCALAPPDATA, 'Programs', 'Clash for Windows'),
      'D:\\Program Files\\Clash for Windows',
    ],
    configCandidates: ['config.yaml'],
    coreCandidates: ['resources\\static\\files\\win\\x64\\clash-win64.exe', 'mihomo.exe'],
  },
  v2rayn: {
    clientType: 'v2rayn',
    name: 'v2rayN',
    family: 'v2ray',
    defaultPort: 10808,
    defaultProtocol: 'socks5',
    defaultController: '',
    dataDirs: [
      join(APPDATA, 'v2rayN'),
      join(LOCALAPPDATA, 'v2rayN'),
      'C:\\v2rayN',
      'D:\\v2rayN',
      'D:\\Programs\\v2rayN',
      'D:\\Software\\v2rayN',
      'C:\\Program Files\\v2rayN',
      'D:\\Program Files\\v2rayN',
      join(HOME, 'Desktop', 'v2rayN'),
    ],
    appDirs: [],
    configCandidates: [
      join('guiConfigs', 'guiNDB.db'),
      join('guiConfigs', 'guiNConfig.json'),
      'guiNDB.db',
      'guiNConfig.json',
      join('binConfigs', 'config.json'),
    ],
    coreCandidates: [join('bin', 'mihomo', 'mihomo.exe'), join('bin', 'clash', 'mihomo.exe')],
  },
  nekobox: {
    clientType: 'nekobox',
    name: 'NekoBox / NekoRay',
    family: 'nekobox',
    defaultPort: 2080,
    defaultProtocol: 'socks5',
    defaultController: '',
    dataDirs: [
      join(APPDATA, 'nekoray'),
      join(APPDATA, 'nekobox'),
      join(LOCALAPPDATA, 'nekoray'),
      join(LOCALAPPDATA, 'nekobox'),
      'C:\\nekoray',
      'D:\\nekoray',
      'C:\\nekobox',
      'D:\\nekobox',
      'D:\\Programs\\nekoray',
      'D:\\Programs\\nekobox',
      join(PROGRAM_FILES, 'nekoray'),
      join(PROGRAM_FILES, 'nekobox'),
    ],
    appDirs: [],
    configCandidates: [join('config', 'profiles'), 'profiles'],
    coreCandidates: [],
  },
  hiddify: {
    clientType: 'hiddify',
    name: 'Hiddify',
    family: 'singbox',
    defaultPort: 12334,
    defaultProtocol: 'http',
    defaultController: '',
    dataDirs: [
      join(APPDATA, 'Hiddify'),
      join(APPDATA, 'app.hiddify.com'),
      join(APPDATA, 'hiddify', 'hiddify'),
      join(LOCALAPPDATA, 'Hiddify'),
    ],
    appDirs: [
      join(PROGRAM_FILES, 'Hiddify'),
      join(PROGRAM_FILES_X86, 'Hiddify'),
      join(LOCALAPPDATA, 'Programs', 'Hiddify'),
      'D:\\Program Files\\Hiddify',
    ],
    configCandidates: ['current-config.json', 'config.json', 'configs'],
    coreCandidates: [],
  },
};

export function probeTcpPort(host, port, timeoutMs = 220) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    try {
      socket.connect(port, host);
    } catch {
      done(false);
    }
  });
}

function findFirstExisting(paths) {
  for (const p of paths) {
    if (p && existsSync(p)) return p;
  }
  return '';
}

function findNewestYamlInDir(dirPath) {
  try {
    if (!existsSync(dirPath)) return '';
    const entries = readdirSync(dirPath, { withFileTypes: true });
    let best = '';
    let bestMtime = 0;
    for (const e of entries) {
      if (!e.isFile()) continue;
      const lower = e.name.toLowerCase();
      if (!lower.endsWith('.yaml') && !lower.endsWith('.yml')) continue;
      if (['verge.yaml', 'profiles.yaml', 'list.yml', 'settings.yaml', 'dns.yaml'].includes(lower)) continue;
      const full = join(dirPath, e.name);
      const st = statSync(full);
      if (st.size > 40 && st.mtimeMs > bestMtime) {
        best = full;
        bestMtime = st.mtimeMs;
      }
    }
    return best;
  } catch {
    return '';
  }
}

function readVergeMixedPortFromDir(dataDir, fallbackPort = 7897) {
  try {
    const vergeYaml = join(dataDir, 'verge.yaml');
    if (existsSync(vergeYaml)) {
      const txt = readFileSync(vergeYaml, 'utf-8');
      const m = /^verge_mixed_port\s*:\s*(\d+)/m.exec(txt);
      if (m) {
        const p = Number(m[1]);
        if (p > 0 && p < 65536) return p;
      }
    }
  } catch {}
  return fallbackPort;
}

function readV2rayNLocalPort(baseDir, fallbackPort = 10808) {
  try {
    const cfgPath = findFirstExisting([
      join(baseDir, 'guiConfigs', 'guiNConfig.json'),
      join(baseDir, 'guiNConfig.json'),
    ]);
    if (cfgPath) {
      const parsed = JSON.parse(readFileSync(cfgPath, 'utf-8'));
      const inbounds = parsed?.inbound || parsed?.inbounds;
      if (Array.isArray(inbounds) && inbounds[0]?.localPort) {
        return Number(inbounds[0].localPort) || fallbackPort;
      }
    }
  } catch {}
  return fallbackPort;
}

function scanClientCandidateDirs(def) {
  // Also search common drive roots for portable folders like D:\v2rayN-windows-64 or D:\nekoray
  const extraDirs = [];
  if (def.clientType === 'v2rayn' || def.clientType === 'nekobox') {
    const keyword = def.clientType === 'v2rayn' ? 'v2rayn' : 'neko';
    for (const root of ['C:\\', 'D:\\', 'D:\\Programs', 'D:\\Software', join(HOME, 'Desktop')]) {
      try {
        if (!existsSync(root)) continue;
        for (const entry of readdirSync(root, { withFileTypes: true })) {
          if (entry.isDirectory() && entry.name.toLowerCase().includes(keyword)) {
            extraDirs.push(join(root, entry.name));
          }
        }
      } catch {}
    }
  }
  return [...new Set([...def.dataDirs, ...extraDirs])];
}

/**
 * Discovers installed Clash/Mihomo binaries anywhere across known client directories.
 */
export function discoverLocalMihomoBinaries(extraDirs = []) {
  const found = [];
  const seen = new Set();

  const tryAdd = (exePath, sourceLabel) => {
    if (!exePath || !existsSync(exePath)) return;
    const norm = exePath.toLowerCase();
    if (seen.has(norm)) return;
    seen.add(norm);
    found.push({ path: exePath, source: sourceLabel });
  };

  for (const dir of extraDirs) {
    if (!dir) continue;
    for (const name of ['verge-mihomo.exe', 'mihomo.exe', 'mihomo-alpha.exe', 'FlClashCore.exe']) {
      tryAdd(join(dir, name), '配置指定目录');
    }
  }

  for (const def of Object.values(CLIENT_CATALOG)) {
    const dirs = [...def.appDirs, ...scanClientCandidateDirs(def)];
    for (const d of dirs) {
      if (!existsSync(d)) continue;
      for (const rel of def.coreCandidates) {
        tryAdd(join(d, rel), def.name);
      }
    }
  }

  return found;
}

/**
 * Scans the local machine for common installed proxy software & open local proxy ports.
 */
export async function scanInstalledClients(existingSettings = {}) {
  const results = [];

  for (const def of Object.values(CLIENT_CATALOG)) {
    const candidateDataDirs = scanClientCandidateDirs(def);
    if (def.clientType === 'clash_verge' && existingSettings.VergeDataDir) {
      candidateDataDirs.unshift(existingSettings.VergeDataDir);
    }
    const candidateAppDirs = [...def.appDirs];
    if (def.clientType === 'clash_verge' && existingSettings.VergeAppDir) {
      candidateAppDirs.unshift(existingSettings.VergeAppDir);
    }

    let dataDir = '';
    let configPath = '';
    for (const d of candidateDataDirs) {
      if (!d || !existsSync(d)) continue;
      for (const rel of def.configCandidates) {
        const candidate = join(d, rel);
        if (existsSync(candidate)) {
          dataDir = d;
          configPath = candidate;
          break;
        }
      }
      if (!configPath && def.family === 'clash') {
        const profYaml = findNewestYamlInDir(join(d, 'profiles')) || findNewestYamlInDir(d);
        if (profYaml) {
          dataDir = d;
          configPath = profYaml;
        }
      }
      if (configPath) break;
      if (!dataDir) dataDir = d;
    }

    const appDir = findFirstExisting(candidateAppDirs);
    let corePath = '';
    for (const d of [appDir, dataDir].filter(Boolean)) {
      for (const rel of def.coreCandidates) {
        const c = join(d, rel);
        if (existsSync(c)) {
          corePath = c;
          break;
        }
      }
      if (corePath) break;
    }

    let detectedPort = def.defaultPort;
    let detectedController = def.defaultController;
    let detectedSecret = '';

    if (def.clientType === 'clash_verge' && dataDir) {
      detectedPort = readVergeMixedPortFromDir(dataDir, def.defaultPort);
    } else if (def.clientType === 'v2rayn' && dataDir) {
      detectedPort = readV2rayNLocalPort(dataDir, def.defaultPort);
    }

    if (def.family === 'clash' && configPath && existsSync(configPath) && statSync(configPath).isFile()) {
      try {
        const raw = readFileSync(configPath, 'utf-8');
        const sec = extractClashYamlSections(raw);
        if (sec['mixed-port']) detectedPort = Number(sec['mixed-port']) || detectedPort;
        else if (sec.port) detectedPort = Number(sec.port) || detectedPort;
        if (sec['external-controller']) {
          const ctrl = String(sec['external-controller']).trim();
          detectedController = ctrl.startsWith(':') ? `127.0.0.1${ctrl}` : ctrl;
        }
        if (sec.secret) detectedSecret = String(sec.secret);
      } catch {}
    }

    const portOpen = detectedPort ? await probeTcpPort('127.0.0.1', detectedPort, 180) : false;
    const installed = Boolean(configPath || appDir || dataDir || portOpen);

    results.push({
      clientType: def.clientType,
      name: def.name,
      family: def.family,
      installed,
      portOpen,
      detectedPort,
      defaultProtocol: def.defaultProtocol,
      detectedController,
      detectedSecret,
      dataDir,
      appDir,
      configPath,
      corePath,
      canExtractNodes: Boolean(configPath),
    });
  }

  // Also probe extra common generic proxy ports not already matched by an open detected client
  const knownOpenPorts = new Set(results.filter((r) => r.portOpen).map((r) => r.detectedPort));
  const extraCommonPorts = [
    { port: 7890, label: '常见代理端口 (7890)', protocol: 'http' },
    { port: 7897, label: '常见代理端口 (7897)', protocol: 'http' },
    { port: 10808, label: 'SOCKS5 代理端口 (10808)', protocol: 'socks5' },
    { port: 10809, label: 'HTTP 代理端口 (10809)', protocol: 'http' },
    { port: 1080, label: 'SOCKS5 代理端口 (1080)', protocol: 'socks5' },
    { port: 2080, label: 'NekoBox 代理端口 (2080)', protocol: 'socks5' },
    { port: 12334, label: 'Hiddify 代理端口 (12334)', protocol: 'http' },
    { port: 8888, label: '本地 HTTP 代理端口 (8888)', protocol: 'http' },
  ];

  const genericOpenPorts = [];
  for (const item of extraCommonPorts) {
    if (knownOpenPorts.has(item.port)) continue;
    const open = await probeTcpPort('127.0.0.1', item.port, 140);
    if (open) {
      genericOpenPorts.push({ ...item, host: '127.0.0.1', portOpen: true });
    }
  }

  return {
    clients: results,
    genericOpenPorts,
    mihomoCores: discoverLocalMihomoBinaries(existingSettings.VergeAppDir ? [existingSettings.VergeAppDir] : []),
  };
}

/**
 * Parses a Clash YAML config (including resolving local cached `proxy-providers` files).
 */
export function parseClashConfigFile(filePath) {
  if (!filePath || !existsSync(filePath)) {
    throw new Error(`找不到 Clash 配置文件: ${filePath}`);
  }
  const st = statSync(filePath);
  const actualFile = st.isDirectory()
    ? findFirstExisting([
        join(filePath, 'clash-verge.yaml'),
        join(filePath, 'work', 'config.yaml'),
        join(filePath, 'clash-config.yaml'),
        join(filePath, 'config.yaml'),
      ]) || findNewestYamlInDir(join(filePath, 'profiles')) || findNewestYamlInDir(filePath)
    : filePath;

  if (!actualFile || !existsSync(actualFile)) {
    throw new Error(`目录中未找到有效的 Clash YAML 配置文件: ${filePath}`);
  }

  const raw = readFileSync(actualFile, 'utf-8');
  const sec = extractClashYamlSections(raw);
  const nodes = [];

  if (Array.isArray(sec.proxies)) {
    for (const p of sec.proxies) {
      const norm = normalizeMihomoProxy(p);
      if (norm) nodes.push(norm);
    }
  }

  // Also load local cached proxy-provider files if referenced
  if (sec['proxy-providers'] && typeof sec['proxy-providers'] === 'object') {
    const baseDir = dirname(actualFile);
    for (const [, prov] of Object.entries(sec['proxy-providers'])) {
      if (!prov || typeof prov !== 'object' || !prov.path) continue;
      const provPath = isAbsolute(prov.path)
        ? prov.path
        : findFirstExisting([
            join(baseDir, prov.path),
            join(baseDir, 'proxy-providers', basename(prov.path)),
          ]);
      if (provPath && existsSync(provPath)) {
        try {
          const pText = readFileSync(provPath, 'utf-8');
          const parsed = parseAnyNodeInput(pText);
          for (const n of parsed.nodes) nodes.push(n);
        } catch {}
      }
    }
  }

  const ctrlRaw = sec['external-controller'] ? String(sec['external-controller']).trim() : '';
  const controllerHost = ctrlRaw ? (ctrlRaw.startsWith(':') ? `127.0.0.1${ctrlRaw}` : ctrlRaw) : '';
  const mixedPort = Number(sec['mixed-port'] || sec.port) || 0;
  const controllerSecret = sec.secret ? String(sec.secret) : '';

  return {
    resolvedPath: actualFile,
    mtimeMs: statSync(actualFile).mtimeMs,
    nodes,
    meta: {
      controllerHost,
      controllerSecret,
      mixedPort,
    },
  };
}

/**
 * Converts a single v2rayN ProfileItem row (from SQLite `guiNDB.db` or `guiNConfig.json`)
 * into a Mihomo proxy object.
 */
function convertV2rayNProfileItem(row) {
  if (!row || typeof row !== 'object') return null;
  // v2rayN EConfigType: 1=VMess, 2=Custom, 3=Shadowsocks, 4=SOCKS, 5=VLESS, 6=Trojan, 7=Hysteria2, 8=TUIC, 10=HTTP
  const ct = Number(row.configType ?? row.ConfigType ?? 0);
  const server = String(row.address ?? row.Address ?? '').trim();
  const port = Number(row.port ?? row.Port ?? 0);
  const name = String(row.remarks ?? row.Remarks ?? '').trim() || `v2rayN-${server}:${port}`;
  const id = String(row.id ?? row.Id ?? '').trim();
  const security = String(row.security ?? row.Security ?? '').trim();
  const network = String(row.network ?? row.Network ?? 'tcp').trim().toLowerCase();
  const streamSecurity = String(row.streamSecurity ?? row.StreamSecurity ?? '').trim().toLowerCase();
  const sni = String(row.sni ?? row.Sni ?? '').trim();
  const host = String(row.requestHost ?? row.RequestHost ?? '').trim();
  const path = String(row.path ?? row.Path ?? '').trim();
  const flow = String(row.flow ?? row.Flow ?? '').trim();
  const alpn = String(row.alpn ?? row.Alpn ?? '').trim();
  const fp = String(row.fingerprint ?? row.Fingerprint ?? '').trim();
  const pbk = String(row.publicKey ?? row.PublicKey ?? '').trim();
  const sid = String(row.shortId ?? row.ShortId ?? '').trim();
  const allowInsecure = String(row.allowInsecure ?? row.AllowInsecure ?? '').toLowerCase() === 'true' || row.allowInsecure === 1;

  if (!server || !port || port <= 0 || port > 65535) return null;

  const applyNetAndTls = (proxy, sniKey = 'servername') => {
    const isTls = streamSecurity === 'tls' || streamSecurity === 'reality';
    if (isTls && proxy.type !== 'trojan' && proxy.type !== 'hysteria2' && proxy.type !== 'tuic') {
      proxy.tls = true;
    }
    if (sni) proxy[sniKey] = sni;
    if (allowInsecure) proxy['skip-cert-verify'] = true;
    if (fp) proxy['client-fingerprint'] = fp;
    if (alpn) proxy.alpn = alpn.split(',').map((x) => x.trim()).filter(Boolean);
    if (streamSecurity === 'reality' || pbk) {
      proxy.tls = true;
      proxy['reality-opts'] = {
        'public-key': pbk,
        ...(sid ? { 'short-id': sid } : {}),
      };
      if (!proxy['client-fingerprint']) proxy['client-fingerprint'] = 'chrome';
    }
    if (network === 'ws' || network === 'httpupgrade') {
      proxy.network = 'ws';
      proxy['ws-opts'] = {
        path: path || '/',
        ...(host ? { headers: { Host: host } } : {}),
        ...(network === 'httpupgrade' ? { 'v2ray-http-upgrade': true } : {}),
      };
    } else if (network === 'grpc') {
      proxy.network = 'grpc';
      proxy['grpc-opts'] = { 'grpc-service-name': path || '' };
    } else if (network === 'h2') {
      proxy.network = 'h2';
      proxy['h2-opts'] = {
        path: path || '/',
        ...(host ? { host: host.split(',').map((x) => x.trim()).filter(Boolean) } : {}),
      };
    }
  };

  if (ct === 1) {
    // VMess
    if (!id) return null;
    const proxy = {
      name,
      type: 'vmess',
      server,
      port,
      uuid: id,
      alterId: Number(row.alterId ?? row.AlterId ?? 0) || 0,
      cipher: security || 'auto',
      udp: true,
    };
    applyNetAndTls(proxy, 'servername');
    return proxy;
  }
  if (ct === 5) {
    // VLESS
    if (!id) return null;
    const proxy = { name, type: 'vless', server, port, uuid: id, udp: true };
    if (flow) proxy.flow = flow;
    applyNetAndTls(proxy, 'servername');
    return proxy;
  }
  if (ct === 6) {
    // Trojan
    if (!id) return null;
    const proxy = { name, type: 'trojan', server, port, password: id, udp: true };
    applyNetAndTls(proxy, 'sni');
    return proxy;
  }
  if (ct === 3) {
    // Shadowsocks
    const proxy = {
      name,
      type: 'ss',
      server,
      port,
      cipher: security || 'aes-256-gcm',
      password: id,
      udp: true,
    };
    return proxy;
  }
  if (ct === 7) {
    // Hysteria2
    if (!id) return null;
    const proxy = { name, type: 'hysteria2', server, port, password: id };
    if (sni) proxy.sni = sni;
    if (allowInsecure) proxy['skip-cert-verify'] = true;
    if (alpn) proxy.alpn = alpn.split(',').map((x) => x.trim()).filter(Boolean);
    if (path) {
      proxy.obfs = 'salamander';
      proxy['obfs-password'] = path;
    }
    return proxy;
  }
  if (ct === 8) {
    // TUIC
    if (!id) return null;
    const proxy = {
      name,
      type: 'tuic',
      server,
      port,
      uuid: id,
      ...(security ? { password: security } : {}),
      'congestion-controller': row.headerType || 'bbr',
      'udp-relay-mode': 'native',
    };
    if (sni) proxy.sni = sni;
    if (allowInsecure) proxy['skip-cert-verify'] = true;
    return proxy;
  }
  if (ct === 4) {
    // SOCKS5
    return {
      name,
      type: 'socks5',
      server,
      port,
      udp: true,
      ...(security ? { username: security } : {}),
      ...(id ? { password: id } : {}),
    };
  }
  if (ct === 10) {
    // HTTP
    return {
      name,
      type: 'http',
      server,
      port,
      ...(security ? { username: security } : {}),
      ...(id ? { password: id } : {}),
    };
  }
  return null;
}

/**
 * Parses v2rayN configs (supports modern SQLite `guiNDB.db`, legacy `guiNConfig.json`,
 * or Sing-box/Xray `config.json`).
 */
export async function parseV2rayNSource(targetPath) {
  if (!targetPath || !existsSync(targetPath)) {
    throw new Error(`找不到 v2rayN 路径: ${targetPath}`);
  }
  const st = statSync(targetPath);
  const actualFile = st.isDirectory()
    ? findFirstExisting([
        join(targetPath, 'guiConfigs', 'guiNDB.db'),
        join(targetPath, 'guiNDB.db'),
        join(targetPath, 'guiConfigs', 'guiNConfig.json'),
        join(targetPath, 'guiNConfig.json'),
        join(targetPath, 'binConfigs', 'config.json'),
      ])
    : targetPath;

  if (!actualFile || !existsSync(actualFile)) {
    throw new Error(`目录中未找到 v2rayN 数据库或配置文件 (guiNDB.db / guiNConfig.json): ${targetPath}`);
  }

  const ext = extname(actualFile).toLowerCase();
  const nodes = [];

  if (ext === '.db' || ext === '.sqlite') {
    let sqliteMod = null;
    try {
      sqliteMod = await import('node:sqlite');
    } catch {
      throw new Error('当前 Node.js 版本不支持内置 node:sqlite，请改选 guiNConfig.json 或使用 v2rayN 本地端口通道');
    }

    // Copy DB to temp path so we NEVER conflict with a running v2rayN lock
    const tmpDb = join(tmpdir(), `agy-v2rayn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`);
    copyFileSync(actualFile, tmpDb);
    try {
      const db = new sqliteMod.DatabaseSync(tmpDb, { readOnly: true });
      try {
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
        const tableName = tables.find((t) => /^profileitem$/i.test(t));
        if (!tableName) {
          throw new Error('v2rayN 数据库中未找到 ProfileItem 表');
        }
        const rows = db.prepare(`SELECT * FROM "${tableName}"`).all();
        for (const row of rows) {
          const proxy = convertV2rayNProfileItem(row);
          if (proxy) nodes.push(proxy);
        }
      } finally {
        db.close();
      }
    } finally {
      try { unlinkSync(tmpDb); } catch {}
    }

    return {
      resolvedPath: actualFile,
      mtimeMs: statSync(actualFile).mtimeMs,
      nodes,
      meta: {
        mixedPort: readV2rayNLocalPort(dirname(dirname(actualFile)), 10808),
      },
    };
  }

  // JSON format (`guiNConfig.json` or `config.json`)
  const raw = readFileSync(actualFile, 'utf-8');
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed.vmess)) {
    for (const row of parsed.vmess) {
      const proxy = convertV2rayNProfileItem(row);
      if (proxy) nodes.push(proxy);
    }
  } else if (Array.isArray(parsed.outbounds)) {
    for (const ob of parsed.outbounds) {
      const proxy = convertSingboxOutboundToMihomo(ob);
      if (proxy) nodes.push(proxy);
    }
  }

  return {
    resolvedPath: actualFile,
    mtimeMs: statSync(actualFile).mtimeMs,
    nodes,
    meta: {
      mixedPort: Number(parsed?.inbound?.[0]?.localPort) || 10808,
    },
  };
}

/**
 * Parses NekoBox / NekoRay `config/profiles/*.json` directory or single profile JSON.
 */
export function parseNekoBoxSource(targetPath) {
  if (!targetPath || !existsSync(targetPath)) {
    throw new Error(`找不到 NekoBox/NekoRay 路径: ${targetPath}`);
  }
  const st = statSync(targetPath);
  const files = [];
  let maxMtime = st.mtimeMs;

  if (st.isDirectory()) {
    const profDir = existsSync(join(targetPath, 'config', 'profiles'))
      ? join(targetPath, 'config', 'profiles')
      : existsSync(join(targetPath, 'profiles'))
        ? join(targetPath, 'profiles')
        : targetPath;
    for (const entry of readdirSync(profDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
        const full = join(profDir, entry.name);
        files.push(full);
        const m = statSync(full).mtimeMs;
        if (m > maxMtime) maxMtime = m;
      }
    }
  } else {
    files.push(targetPath);
  }

  const nodes = [];
  for (const f of files) {
    try {
      const j = JSON.parse(readFileSync(f, 'utf-8'));
      const bean = j.bean && typeof j.bean === 'object' ? j.bean : j;
      const type = String(j.type || bean.type || '').toLowerCase();
      const server = String(bean.addr || bean.server || '').trim();
      const port = Number(bean.port || bean.server_port || 0);
      const name = String(bean.name || j.name || '').trim() || `Neko-${server}:${port}`;

      // If NekoBox saved raw custom sing-box/share config
      if (typeof bean.cs === 'string' && bean.cs.trim()) {
        const sub = parseAnyNodeInput(bean.cs);
        for (const n of sub.nodes) nodes.push(n);
        continue;
      }
      if (typeof bean.c_out === 'string' && bean.c_out.trim()) {
        try {
          const ob = JSON.parse(bean.c_out);
          const m = convertSingboxOutboundToMihomo(ob);
          if (m) {
            if (name) m.name = name;
            nodes.push(m);
          }
          continue;
        } catch {}
      }

      if (!server || !port) {
        if (Array.isArray(j.outbounds)) {
          for (const ob of j.outbounds) {
            const m = convertSingboxOutboundToMihomo(ob);
            if (m) nodes.push(m);
          }
        }
        continue;
      }

      const stream = bean.stream && typeof bean.stream === 'object' ? bean.stream : {};
      const applyStream = (proxy, sniKey = 'servername') => {
        const sec = String(stream.sec || '').toLowerCase();
        if (sec === 'tls' || sec === 'reality') {
          if (proxy.type !== 'trojan' && proxy.type !== 'hysteria2' && proxy.type !== 'tuic') proxy.tls = true;
          if (stream.sni) proxy[sniKey] = stream.sni;
          if (stream.insecure) proxy['skip-cert-verify'] = true;
          if (stream.utls) proxy['client-fingerprint'] = stream.utls;
          if (stream.alpn) proxy.alpn = String(stream.alpn).split(',').map((x) => x.trim()).filter(Boolean);
          if (stream.pbk) {
            proxy.tls = true;
            proxy['reality-opts'] = {
              'public-key': stream.pbk,
              ...(stream.sid ? { 'short-id': stream.sid } : {}),
            };
          }
        }
        const netType = String(stream.net || '').toLowerCase();
        if (netType === 'ws' || netType === 'httpupgrade') {
          proxy.network = 'ws';
          proxy['ws-opts'] = {
            path: stream.path || '/',
            ...(stream.host ? { headers: { Host: stream.host } } : {}),
            ...(netType === 'httpupgrade' ? { 'v2ray-http-upgrade': true } : {}),
          };
        } else if (netType === 'grpc') {
          proxy.network = 'grpc';
          proxy['grpc-opts'] = { 'grpc-service-name': stream.path || '' };
        }
      };

      if (type === 'vless') {
        const p = { name, type: 'vless', server, port, uuid: bean.pass || bean.uuid || '', udp: true };
        if (bean.flow) p.flow = bean.flow;
        applyStream(p, 'servername');
        if (p.uuid) nodes.push(p);
      } else if (type === 'vmess') {
        const p = {
          name,
          type: 'vmess',
          server,
          port,
          uuid: bean.pass || bean.uuid || '',
          alterId: Number(bean.aid) || 0,
          cipher: bean.sec || 'auto',
          udp: true,
        };
        applyStream(p, 'servername');
        if (p.uuid) nodes.push(p);
      } else if (type === 'trojan') {
        const p = { name, type: 'trojan', server, port, password: bean.pass || '', udp: true };
        applyStream(p, 'sni');
        if (p.password) nodes.push(p);
      } else if (type === 'shadowsocks' || type === 'ss') {
        nodes.push({
          name,
          type: 'ss',
          server,
          port,
          cipher: bean.method || 'aes-256-gcm',
          password: bean.pass || '',
          udp: true,
        });
      } else if (type === 'hysteria2' || type === 'hy2') {
        const p = { name, type: 'hysteria2', server, port, password: bean.pass || bean.password || '' };
        if (bean.sni || stream.sni) p.sni = bean.sni || stream.sni;
        if (bean.allow_insecure || stream.insecure) p['skip-cert-verify'] = true;
        if (p.password) nodes.push(p);
      } else if (type === 'socks' || type === 'socks5') {
        nodes.push({
          name,
          type: 'socks5',
          server,
          port,
          udp: true,
          ...(bean.user ? { username: bean.user } : {}),
          ...(bean.pass ? { password: bean.pass } : {}),
        });
      } else if (type === 'http') {
        nodes.push({
          name,
          type: 'http',
          server,
          port,
          ...(bean.user ? { username: bean.user } : {}),
          ...(bean.pass ? { password: bean.pass } : {}),
        });
      }
    } catch {}
  }

  return {
    resolvedPath: targetPath,
    mtimeMs: maxMtime,
    nodes,
    meta: { mixedPort: 2080 },
  };
}

/**
 * Parses Hiddify or generic Sing-box JSON (or Clash YAML / share URI list inside Hiddify folder).
 */
export function parseHiddifyOrSingboxSource(targetPath) {
  if (!targetPath || !existsSync(targetPath)) {
    throw new Error(`找不到 Hiddify / Sing-box 配置路径: ${targetPath}`);
  }
  const st = statSync(targetPath);
  const files = [];
  let maxMtime = st.mtimeMs;

  if (st.isDirectory()) {
    const directFile = findFirstExisting([
      join(targetPath, 'current-config.json'),
      join(targetPath, 'config.json'),
    ]);
    if (directFile) {
      files.push(directFile);
      maxMtime = Math.max(maxMtime, statSync(directFile).mtimeMs);
    }
    const cfgDir = existsSync(join(targetPath, 'configs')) ? join(targetPath, 'configs') : targetPath;
    try {
      for (const entry of readdirSync(cfgDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const lower = entry.name.toLowerCase();
        if (lower.endsWith('.json') || lower.endsWith('.yaml') || lower.endsWith('.yml') || lower.endsWith('.txt')) {
          const full = join(cfgDir, entry.name);
          if (!files.includes(full)) {
            files.push(full);
            maxMtime = Math.max(maxMtime, statSync(full).mtimeMs);
          }
        }
      }
    } catch {}
  } else {
    files.push(targetPath);
  }

  const nodes = [];
  for (const f of files) {
    try {
      const txt = readFileSync(f, 'utf-8');
      const parsed = parseAnyNodeInput(txt);
      for (const n of parsed.nodes) nodes.push(n);
    } catch {}
  }

  return {
    resolvedPath: files[0] || targetPath,
    mtimeMs: maxMtime,
    nodes,
    meta: { mixedPort: 12334 },
  };
}

/**
 * Universal dispatcher to parse nodes from any configured external proxy client.
 */
export async function parseExternalClientSource(source) {
  const ct = String(source.clientType || '').toLowerCase();
  const cfgPath = String(source.configPath || '').trim();
  if (!cfgPath) throw new Error('未指定配置文件或目录路径');

  const ext = existsSync(cfgPath) && statSync(cfgPath).isFile() ? extname(cfgPath).toLowerCase() : '';

  if (['clash_verge', 'mihomo_party', 'flclash', 'clash_nyanpasu', 'clash_cfw', 'custom_yaml'].includes(ct) || ext === '.yaml' || ext === '.yml') {
    return parseClashConfigFile(cfgPath);
  }
  if (ct === 'v2rayn' || ext === '.db' || ext === '.sqlite') {
    return await parseV2rayNSource(cfgPath);
  }
  if (ct === 'nekobox') {
    return parseNekoBoxSource(cfgPath);
  }
  if (ct === 'hiddify' || ct === 'custom_singbox' || ext === '.json') {
    return parseHiddifyOrSingboxSource(cfgPath);
  }

  // Fallback universal text/YAML/URI parser for arbitrary file
  if (existsSync(cfgPath) && statSync(cfgPath).isFile()) {
    const raw = readFileSync(cfgPath, 'utf-8');
    const parsed = parseAnyNodeInput(raw);
    return {
      resolvedPath: cfgPath,
      mtimeMs: statSync(cfgPath).mtimeMs,
      nodes: parsed.nodes,
      meta: {},
    };
  }
  throw new Error(`无法识别的外部代理软件类型或路径: ${ct} (${cfgPath})`);
}

/**
 * Quick stat check to decide if an external software's config file has changed on disk.
 */
export function getSourceCurrentMtime(source) {
  try {
    const p = String(source.resolvedPath || source.configPath || '').trim();
    if (!p || !existsSync(p)) return 0;
    const st = statSync(p);
    if (st.isFile()) return st.mtimeMs;
    // For directories (like NekoBox profiles), check newest file mtime
    let maxM = st.mtimeMs;
    for (const entry of readdirSync(p, { withFileTypes: true })) {
      const full = join(p, entry.name);
      try {
        const m = statSync(full).mtimeMs;
        if (m > maxM) maxM = m;
      } catch {}
    }
    return maxM;
  } catch {
    return 0;
  }
}
