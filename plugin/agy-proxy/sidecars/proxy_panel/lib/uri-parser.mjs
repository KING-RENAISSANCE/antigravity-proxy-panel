/**
 * Multi-protocol proxy share-link / Base64 / Clash YAML / Sing-box JSON parser
 * converting inputs directly into Mihomo-compatible proxy objects.
 *
 * Supported URI schemes:
 *   vless://, vmess://, trojan://, ss://, hysteria2://, hy2://, tuic://,
 *   socks5://, socks://, socks5h://, http://, https://
 */

import { extractClashYamlSections, parseYaml } from './yaml-mini.mjs';

export function safeDecodeURIComponent(str) {
  if (!str) return '';
  try {
    return decodeURIComponent(str.replace(/\+/g, '%20'));
  } catch {
    try {
      return decodeURIComponent(str);
    } catch {
      return str;
    }
  }
}

export function tryDecodeBase64(str) {
  const clean = String(str || '').trim().replace(/\s+/g, '');
  if (!clean || clean.length < 4) return null;
  if (!/^[A-Za-z0-9+/_=-]+$/.test(clean)) return null;
  try {
    let std = clean.replace(/-/g, '+').replace(/_/g, '/');
    while (std.length % 4 !== 0) std += '=';
    const buf = Buffer.from(std, 'base64');
    const text = buf.toString('utf-8');
    // Reject binary garbage
    if (/[\x00-\x08\x0E-\x1F]/.test(text)) return null;
    return text;
  } catch {
    return null;
  }
}

function parseBoolParam(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  const s = String(v || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
}

function cleanName(name, fallback) {
  const s = String(name || '').replace(/[\r\n\t]+/g, ' ').trim();
  return s || fallback;
}

function parsePort(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : 0;
}

function splitHostPort(hostPort) {
  const s = String(hostPort || '').trim();
  if (!s) return { host: '', port: 0 };
  if (s.startsWith('[')) {
    const close = s.indexOf(']');
    if (close > 0) {
      const host = s.slice(1, close);
      const rest = s.slice(close + 1);
      const port = rest.startsWith(':') ? parsePort(rest.slice(1)) : 0;
      return { host, port };
    }
  }
  const lastColon = s.lastIndexOf(':');
  if (lastColon > 0) {
    return {
      host: s.slice(0, lastColon),
      port: parsePort(s.slice(lastColon + 1)),
    };
  }
  return { host: s, port: 0 };
}

function parseQueryMap(queryStr) {
  const map = {};
  if (!queryStr) return map;
  const q = queryStr.startsWith('?') ? queryStr.slice(1) : queryStr;
  for (const part of q.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq < 0) {
      map[safeDecodeURIComponent(part).toLowerCase()] = '';
    } else {
      const k = safeDecodeURIComponent(part.slice(0, eq));
      const v = safeDecodeURIComponent(part.slice(eq + 1));
      map[k] = v;
      map[k.toLowerCase()] = v;
    }
  }
  return map;
}

function splitUriParts(uri) {
  let rest = uri.trim();
  const schemeEnd = rest.indexOf('://');
  const scheme = rest.slice(0, schemeEnd).toLowerCase();
  rest = rest.slice(schemeEnd + 3);

  let fragment = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx >= 0) {
    fragment = safeDecodeURIComponent(rest.slice(hashIdx + 1));
    rest = rest.slice(0, hashIdx);
  }

  let query = '';
  const qIdx = rest.indexOf('?');
  if (qIdx >= 0) {
    query = rest.slice(qIdx + 1);
    rest = rest.slice(0, qIdx);
  }

  let path = '';
  const slashIdx = rest.indexOf('/');
  if (slashIdx >= 0) {
    path = rest.slice(slashIdx);
    rest = rest.slice(0, slashIdx);
  }

  let userinfo = '';
  let authority = rest;
  const atIdx = rest.lastIndexOf('@');
  if (atIdx >= 0) {
    userinfo = rest.slice(0, atIdx);
    authority = rest.slice(atIdx + 1);
  }

  const { host, port } = splitHostPort(authority);
  return { scheme, userinfo, host, port, path, query, params: parseQueryMap(query), fragment };
}

export function parseVmessUri(uri) {
  const body = uri.slice('vmess://'.length).trim();
  const decoded = tryDecodeBase64(body.split('#')[0]);
  if (decoded && decoded.trim().startsWith('{')) {
    let j;
    try {
      j = JSON.parse(decoded);
    } catch {
      return null;
    }
    const server = String(j.add || j.host || '').trim();
    const port = parsePort(j.port);
    const uuid = String(j.id || '').trim();
    if (!server || !port || !uuid) return null;

    const net = String(j.net || 'tcp').toLowerCase();
    const tlsOn = String(j.tls || '').toLowerCase() === 'tls' || j.tls === true;
    const proxy = {
      name: cleanName(j.ps, `VMess-${server}:${port}`),
      type: 'vmess',
      server,
      port,
      uuid,
      alterId: Number(j.aid) || 0,
      cipher: String(j.scy || j.security || 'auto'),
      udp: true,
      tls: tlsOn,
    };
    const sni = String(j.sni || (tlsOn && j.host && net === 'tcp' ? j.host : '') || '').trim();
    if (sni) proxy.servername = sni;
    if (parseBoolParam(j.allowInsecure) || parseBoolParam(j.skipCertVerify)) {
      proxy['skip-cert-verify'] = true;
    }
    if (j.fp) proxy['client-fingerprint'] = String(j.fp);
    if (j.alpn) {
      proxy.alpn = String(j.alpn).split(',').map((x) => x.trim()).filter(Boolean);
    }
    if (net === 'ws') {
      proxy.network = 'ws';
      const wsOpts = { path: String(j.path || '/') };
      if (j.host) wsOpts.headers = { Host: String(j.host) };
      proxy['ws-opts'] = wsOpts;
    } else if (net === 'grpc') {
      proxy.network = 'grpc';
      proxy['grpc-opts'] = { 'grpc-service-name': String(j.path || j.serviceName || '') };
    } else if (net === 'h2') {
      proxy.network = 'h2';
      const h2Opts = { path: String(j.path || '/') };
      if (j.host) h2Opts.host = String(j.host).split(',').map((x) => x.trim()).filter(Boolean);
      proxy['h2-opts'] = h2Opts;
    } else if (net === 'http' || (net === 'tcp' && String(j.type || '').toLowerCase() === 'http')) {
      proxy.network = 'http';
      const httpOpts = { path: [String(j.path || '/')] };
      if (j.host) httpOpts.headers = { Host: [String(j.host)] };
      proxy['http-opts'] = httpOpts;
    }
    return proxy;
  }

  // Fallback: URL-style vmess://uuid@host:port?params#name
  const p = splitUriParts(uri);
  const uuid = safeDecodeURIComponent(p.userinfo);
  if (!p.host || !p.port || !uuid) return null;
  const security = (p.params.security || '').toLowerCase();
  const proxy = {
    name: cleanName(p.fragment, `VMess-${p.host}:${p.port}`),
    type: 'vmess',
    server: p.host,
    port: p.port,
    uuid,
    alterId: Number(p.params.alterid || p.params.aid || 0) || 0,
    cipher: p.params.encryption || 'auto',
    udp: true,
    tls: security === 'tls',
  };
  if (p.params.sni) proxy.servername = p.params.sni;
  applyTransportParams(proxy, p.params);
  return proxy;
}

function applyTransportParams(proxy, params) {
  const net = String(params.type || params.net || 'tcp').toLowerCase();
  if (net === 'ws' || net === 'httpupgrade') {
    proxy.network = 'ws';
    const wsOpts = { path: params.path || '/' };
    if (params.host) wsOpts.headers = { Host: params.host };
    if (net === 'httpupgrade') wsOpts['v2ray-http-upgrade'] = true;
    proxy['ws-opts'] = wsOpts;
  } else if (net === 'grpc') {
    proxy.network = 'grpc';
    proxy['grpc-opts'] = { 'grpc-service-name': params.servicename || params.path || '' };
  } else if (net === 'h2') {
    proxy.network = 'h2';
    const h2Opts = { path: params.path || '/' };
    if (params.host) h2Opts.host = params.host.split(',').map((x) => x.trim()).filter(Boolean);
    proxy['h2-opts'] = h2Opts;
  } else if (net === 'http') {
    proxy.network = 'http';
    const httpOpts = { path: [params.path || '/'] };
    if (params.host) httpOpts.headers = { Host: [params.host] };
    proxy['http-opts'] = httpOpts;
  }
}

export function parseVlessUri(uri) {
  const p = splitUriParts(uri);
  const uuid = safeDecodeURIComponent(p.userinfo);
  if (!p.host || !p.port || !uuid) return null;

  const security = String(p.params.security || '').toLowerCase();
  const proxy = {
    name: cleanName(p.fragment, `VLESS-${p.host}:${p.port}`),
    type: 'vless',
    server: p.host,
    port: p.port,
    uuid,
    udp: true,
    tls: security === 'tls' || security === 'reality',
  };

  if (p.params.flow) proxy.flow = p.params.flow;
  if (p.params.sni || p.params.peer) proxy.servername = p.params.sni || p.params.peer;
  if (p.params.fp) proxy['client-fingerprint'] = p.params.fp;
  if (p.params.alpn) {
    proxy.alpn = p.params.alpn.split(',').map((x) => x.trim()).filter(Boolean);
  }
  if (parseBoolParam(p.params.allowinsecure) || parseBoolParam(p.params.insecure)) {
    proxy['skip-cert-verify'] = true;
  }
  if (security === 'reality' || p.params.pbk) {
    proxy.tls = true;
    proxy['reality-opts'] = {
      'public-key': p.params.pbk || '',
      ...(p.params.sid ? { 'short-id': p.params.sid } : {}),
    };
    if (!proxy['client-fingerprint']) proxy['client-fingerprint'] = 'chrome';
  }
  applyTransportParams(proxy, p.params);
  return proxy;
}

export function parseTrojanUri(uri) {
  const p = splitUriParts(uri);
  const password = safeDecodeURIComponent(p.userinfo);
  if (!p.host || !p.port || !password) return null;

  const proxy = {
    name: cleanName(p.fragment, `Trojan-${p.host}:${p.port}`),
    type: 'trojan',
    server: p.host,
    port: p.port,
    password,
    udp: true,
  };
  if (p.params.sni || p.params.peer) proxy.sni = p.params.sni || p.params.peer;
  if (parseBoolParam(p.params.allowinsecure) || parseBoolParam(p.params.insecure)) {
    proxy['skip-cert-verify'] = true;
  }
  if (p.params.fp) proxy['client-fingerprint'] = p.params.fp;
  if (p.params.alpn) {
    proxy.alpn = p.params.alpn.split(',').map((x) => x.trim()).filter(Boolean);
  }
  applyTransportParams(proxy, p.params);
  return proxy;
}

export function parseSsUri(uri) {
  let rest = uri.slice('ss://'.length).trim();
  let fragment = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx >= 0) {
    fragment = safeDecodeURIComponent(rest.slice(hashIdx + 1));
    rest = rest.slice(0, hashIdx);
  }

  let query = '';
  const qIdx = rest.indexOf('?');
  if (qIdx >= 0) {
    query = rest.slice(qIdx + 1);
    rest = rest.slice(0, qIdx);
  }
  const params = parseQueryMap(query);

  let cipher = '';
  let password = '';
  let server = '';
  let port = 0;

  if (rest.includes('@')) {
    const atIdx = rest.lastIndexOf('@');
    const userPart = rest.slice(0, atIdx);
    const hostPart = rest.slice(atIdx + 1).replace(/\/$/, '');
    const hp = splitHostPort(hostPart);
    server = hp.host;
    port = hp.port;

    let decodedUser = safeDecodeURIComponent(userPart);
    if (!decodedUser.includes(':')) {
      const b64 = tryDecodeBase64(userPart);
      if (b64 && b64.includes(':')) decodedUser = b64;
    }
    const cIdx = decodedUser.indexOf(':');
    if (cIdx > 0) {
      cipher = decodedUser.slice(0, cIdx);
      password = decodedUser.slice(cIdx + 1);
    }
  } else {
    // Legacy ss://base64(method:password@host:port)
    const decoded = tryDecodeBase64(rest);
    if (!decoded || !decoded.includes('@')) return null;
    const atIdx = decoded.lastIndexOf('@');
    const creds = decoded.slice(0, atIdx);
    const hp = splitHostPort(decoded.slice(atIdx + 1));
    server = hp.host;
    port = hp.port;
    const cIdx = creds.indexOf(':');
    if (cIdx > 0) {
      cipher = creds.slice(0, cIdx);
      password = creds.slice(cIdx + 1);
    }
  }

  if (!server || !port || !cipher) return null;
  const proxy = {
    name: cleanName(fragment, `SS-${server}:${port}`),
    type: 'ss',
    server,
    port,
    cipher,
    password,
    udp: true,
  };

  if (params.plugin) {
    const pluginParts = params.plugin.split(';');
    const pluginName = pluginParts[0].trim();
    const opts = {};
    for (const kv of pluginParts.slice(1)) {
      const eq = kv.indexOf('=');
      if (eq > 0) opts[kv.slice(0, eq).trim()] = kv.slice(eq + 1).trim();
      else if (kv.trim()) opts[kv.trim()] = true;
    }
    if (pluginName === 'obfs-local' || pluginName === 'simple-obfs') {
      proxy.plugin = 'obfs';
      proxy['plugin-opts'] = {
        mode: opts.obfs || 'http',
        ...(opts['obfs-host'] ? { host: opts['obfs-host'] } : {}),
      };
    } else if (pluginName === 'v2ray-plugin') {
      proxy.plugin = 'v2ray-plugin';
      proxy['plugin-opts'] = {
        mode: opts.mode || 'websocket',
        ...(opts.tls ? { tls: true } : {}),
        ...(opts.host ? { host: opts.host } : {}),
        ...(opts.path ? { path: opts.path } : {}),
      };
    }
  }

  return proxy;
}

export function parseHysteria2Uri(uri) {
  const p = splitUriParts(uri);
  const password = safeDecodeURIComponent(p.userinfo);
  if (!p.host || !password) return null;
  const port = p.port || 443;

  const proxy = {
    name: cleanName(p.fragment, `Hy2-${p.host}:${port}`),
    type: 'hysteria2',
    server: p.host,
    port,
    password,
  };
  if (p.params.sni || p.params.peer) proxy.sni = p.params.sni || p.params.peer;
  if (parseBoolParam(p.params.insecure) || parseBoolParam(p.params.allowinsecure)) {
    proxy['skip-cert-verify'] = true;
  }
  if (p.params.obfs && p.params.obfs !== 'none') {
    proxy.obfs = p.params.obfs;
    if (p.params['obfs-password']) proxy['obfs-password'] = p.params['obfs-password'];
  }
  if (p.params.alpn) {
    proxy.alpn = p.params.alpn.split(',').map((x) => x.trim()).filter(Boolean);
  }
  if (p.params.mport || p.params.ports) {
    proxy.ports = p.params.mport || p.params.ports;
  }
  if (p.params.up) proxy.up = p.params.up;
  if (p.params.down) proxy.down = p.params.down;
  return proxy;
}

export function parseTuicUri(uri) {
  const p = splitUriParts(uri);
  const rawUser = safeDecodeURIComponent(p.userinfo);
  const colon = rawUser.indexOf(':');
  const uuid = colon > 0 ? rawUser.slice(0, colon) : rawUser;
  const password = colon > 0 ? rawUser.slice(colon + 1) : '';
  if (!p.host || !p.port || !uuid) return null;

  const proxy = {
    name: cleanName(p.fragment, `TUIC-${p.host}:${p.port}`),
    type: 'tuic',
    server: p.host,
    port: p.port,
    uuid,
    ...(password ? { password } : {}),
    'congestion-controller': p.params.congestion_control || p.params['congestion-controller'] || 'bbr',
    'udp-relay-mode': p.params.udp_relay_mode || p.params['udp-relay-mode'] || 'native',
  };
  if (p.params.sni) proxy.sni = p.params.sni;
  if (p.params.alpn) proxy.alpn = p.params.alpn.split(',').map((x) => x.trim()).filter(Boolean);
  if (parseBoolParam(p.params.allow_insecure) || parseBoolParam(p.params.insecure)) {
    proxy['skip-cert-verify'] = true;
  }
  if (parseBoolParam(p.params.disable_sni)) proxy['disable-sni'] = true;
  return proxy;
}

export function parseHttpOrSocksUri(uri) {
  const p = splitUriParts(uri);
  if (!p.host || !p.port) return null;
  const isSocks = p.scheme.startsWith('socks');
  const isHttps = p.scheme === 'https';

  const proxy = {
    name: cleanName(p.fragment, `${isSocks ? 'SOCKS5' : 'HTTP'}-${p.host}:${p.port}`),
    type: isSocks ? 'socks5' : 'http',
    server: p.host,
    port: p.port,
    ...(isSocks ? { udp: true } : {}),
  };
  if (isHttps || parseBoolParam(p.params.tls)) {
    proxy.tls = true;
    if (parseBoolParam(p.params.insecure) || parseBoolParam(p.params.allowinsecure)) {
      proxy['skip-cert-verify'] = true;
    }
  }
  if (p.userinfo) {
    let decoded = safeDecodeURIComponent(p.userinfo);
    if (!decoded.includes(':')) {
      const b64 = tryDecodeBase64(p.userinfo);
      if (b64 && b64.includes(':')) decoded = b64;
    }
    const idx = decoded.indexOf(':');
    if (idx >= 0) {
      proxy.username = decoded.slice(0, idx);
      proxy.password = decoded.slice(idx + 1);
    } else {
      proxy.username = decoded;
    }
  }
  return proxy;
}

export function parseSingleShareUri(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || !trimmed.includes('://')) return null;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('vless://')) return parseVlessUri(trimmed);
  if (lower.startsWith('vmess://')) return parseVmessUri(trimmed);
  if (lower.startsWith('trojan://')) return parseTrojanUri(trimmed);
  if (lower.startsWith('ss://')) return parseSsUri(trimmed);
  if (lower.startsWith('hysteria2://') || lower.startsWith('hy2://')) return parseHysteria2Uri(trimmed);
  if (lower.startsWith('tuic://')) return parseTuicUri(trimmed);
  if (lower.startsWith('socks5://') || lower.startsWith('socks://') || lower.startsWith('socks5h://') || lower.startsWith('http://') || lower.startsWith('https://')) {
    return parseHttpOrSocksUri(trimmed);
  }
  return null;
}

export function isValidMihomoProxy(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const type = String(obj.type || '').trim().toLowerCase();
  const server = String(obj.server || '').trim();
  const port = parsePort(obj.port);
  if (!type || !server || !port) return false;
  if (['direct', 'reject', 'selector', 'url-test', 'fallback', 'load-balance'].includes(type)) return false;
  return true;
}

export function normalizeMihomoProxy(obj, fallbackPrefix = 'Node') {
  if (!isValidMihomoProxy(obj)) return null;
  const out = { ...obj };
  out.type = String(out.type).trim().toLowerCase();
  out.server = String(out.server).trim();
  out.port = parsePort(out.port);
  out.name = cleanName(out.name, `${fallbackPrefix}-${out.server}:${out.port}`);
  return out;
}

/**
 * Converts a Sing-box outbound object (used by Hiddify / Sing-box / v2rayN sing-box mode)
 * into a Mihomo-compatible proxy object.
 */
export function convertSingboxOutboundToMihomo(ob) {
  if (!ob || typeof ob !== 'object') return null;
  const type = String(ob.type || '').toLowerCase();
  const server = String(ob.server || '').trim();
  const port = parsePort(ob.server_port || ob.port);
  const tag = cleanName(ob.tag || ob.name, `${type.toUpperCase()}-${server}:${port}`);
  if (!server || !port) return null;

  const tls = ob.tls && typeof ob.tls === 'object' ? ob.tls : null;
  const transport = ob.transport && typeof ob.transport === 'object' ? ob.transport : null;

  const applyTlsAndTransport = (proxy, sniKey = 'servername') => {
    if (tls && tls.enabled) {
      if (proxy.type !== 'trojan' && proxy.type !== 'hysteria2' && proxy.type !== 'tuic') {
        proxy.tls = true;
      }
      if (tls.server_name) proxy[sniKey] = tls.server_name;
      if (tls.insecure) proxy['skip-cert-verify'] = true;
      if (Array.isArray(tls.alpn) && tls.alpn.length > 0) proxy.alpn = tls.alpn;
      if (tls.utls?.fingerprint) proxy['client-fingerprint'] = tls.utls.fingerprint;
      if (tls.reality?.enabled) {
        proxy.tls = true;
        proxy['reality-opts'] = {
          'public-key': tls.reality.public_key || '',
          ...(tls.reality.short_id ? { 'short-id': tls.reality.short_id } : {}),
        };
      }
    }
    if (transport) {
      const tType = String(transport.type || '').toLowerCase();
      if (tType === 'ws' || tType === 'httpupgrade') {
        proxy.network = 'ws';
        proxy['ws-opts'] = {
          path: transport.path || '/',
          ...(transport.headers ? { headers: transport.headers } : {}),
          ...(tType === 'httpupgrade' ? { 'v2ray-http-upgrade': true } : {}),
        };
      } else if (tType === 'grpc') {
        proxy.network = 'grpc';
        proxy['grpc-opts'] = { 'grpc-service-name': transport.service_name || '' };
      } else if (tType === 'http') {
        proxy.network = 'h2';
        proxy['h2-opts'] = {
          path: transport.path || '/',
          ...(Array.isArray(transport.host) ? { host: transport.host } : {}),
        };
      }
    }
  };

  if (type === 'vless') {
    const proxy = { name: tag, type: 'vless', server, port, uuid: ob.uuid || '', udp: true };
    if (ob.flow) proxy.flow = ob.flow;
    applyTlsAndTransport(proxy, 'servername');
    return proxy.uuid ? proxy : null;
  }
  if (type === 'vmess') {
    const proxy = {
      name: tag,
      type: 'vmess',
      server,
      port,
      uuid: ob.uuid || '',
      alterId: Number(ob.alter_id) || 0,
      cipher: ob.security || 'auto',
      udp: true,
    };
    applyTlsAndTransport(proxy, 'servername');
    return proxy.uuid ? proxy : null;
  }
  if (type === 'trojan') {
    const proxy = { name: tag, type: 'trojan', server, port, password: ob.password || '', udp: true };
    applyTlsAndTransport(proxy, 'sni');
    return proxy.password ? proxy : null;
  }
  if (type === 'shadowsocks') {
    const proxy = {
      name: tag,
      type: 'ss',
      server,
      port,
      cipher: ob.method || 'aes-256-gcm',
      password: ob.password || '',
      udp: true,
    };
    return proxy.cipher ? proxy : null;
  }
  if (type === 'hysteria2') {
    const proxy = { name: tag, type: 'hysteria2', server, port, password: ob.password || '' };
    if (ob.obfs?.type) {
      proxy.obfs = ob.obfs.type;
      if (ob.obfs.password) proxy['obfs-password'] = ob.obfs.password;
    }
    applyTlsAndTransport(proxy, 'sni');
    return proxy.password ? proxy : null;
  }
  if (type === 'tuic') {
    const proxy = {
      name: tag,
      type: 'tuic',
      server,
      port,
      uuid: ob.uuid || '',
      ...(ob.password ? { password: ob.password } : {}),
      'congestion-controller': ob.congestion_control || 'bbr',
      'udp-relay-mode': ob.udp_relay_mode || 'native',
    };
    applyTlsAndTransport(proxy, 'sni');
    return proxy.uuid ? proxy : null;
  }
  if (type === 'socks' || type === 'socks5') {
    return {
      name: tag,
      type: 'socks5',
      server,
      port,
      udp: true,
      ...(ob.username ? { username: ob.username } : {}),
      ...(ob.password ? { password: ob.password } : {}),
    };
  }
  if (type === 'http') {
    const proxy = {
      name: tag,
      type: 'http',
      server,
      port,
      ...(ob.username ? { username: ob.username } : {}),
      ...(ob.password ? { password: ob.password } : {}),
    };
    applyTlsAndTransport(proxy, 'sni');
    return proxy;
  }
  return null;
}

/**
 * Smart all-in-one parser: auto-detects Clash YAML, Sing-box JSON, Base64 subscriptions,
 * or raw multi-line share URIs.
 */
export function parseAnyNodeInput(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!text) return { format: 'empty', nodes: [], warnings: [] };

  const warnings = [];
  const nodes = [];

  // 1. Try JSON (Sing-box / Xray / exported node array / single proxy object)
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const m = normalizeMihomoProxy(item) || convertSingboxOutboundToMihomo(item);
          if (m) nodes.push(m);
        }
        if (nodes.length > 0) return { format: 'json', nodes, warnings };
      } else if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.outbounds)) {
          for (const ob of parsed.outbounds) {
            const m = convertSingboxOutboundToMihomo(ob);
            if (m) nodes.push(m);
          }
          if (nodes.length > 0) return { format: 'singbox_json', nodes, warnings };
        }
        if (Array.isArray(parsed.proxies)) {
          for (const p of parsed.proxies) {
            const m = normalizeMihomoProxy(p);
            if (m) nodes.push(m);
          }
          if (nodes.length > 0) return { format: 'clash_json', nodes, warnings };
        }
        const single = normalizeMihomoProxy(parsed) || convertSingboxOutboundToMihomo(parsed);
        if (single) return { format: 'json_single', nodes: [single], warnings };
      }
    } catch {
      // Not valid JSON, continue
    }
  }

  // 2. Check if text looks like Clash YAML (has `proxies:` or `- name:` or `type:` + `server:`)
  const looksLikeYaml =
    /(?:^|\n)proxies\s*:/i.test(text) ||
    /(?:^|\n)\s*-\s*(?:\{[^}\n]*server\s*:|name\s*:)/i.test(text) ||
    (/(?:^|\n)\s*type\s*:/i.test(text) && /(?:^|\n)\s*server\s*:/i.test(text));

  if (looksLikeYaml) {
    try {
      let candidates = [];
      if (/(?:^|\n)proxies\s*:/i.test(text)) {
        const sec = extractClashYamlSections(text);
        if (Array.isArray(sec.proxies)) candidates = sec.proxies;
      } else {
        const parsed = parseYaml(text);
        if (Array.isArray(parsed)) candidates = parsed;
        else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.proxies)) candidates = parsed.proxies;
          else candidates = [parsed];
        }
      }
      for (const item of candidates) {
        const m = normalizeMihomoProxy(item);
        if (m) nodes.push(m);
      }
      if (nodes.length > 0) {
        return { format: 'clash_yaml', nodes, warnings };
      }
    } catch (e) {
      warnings.push('YAML 解析提示: ' + e.message);
    }
  }

  // 3. Direct URI lines
  const uriRe = /(?:vless|vmess|trojan|ss|hysteria2|hy2|tuic|socks5h?|socks|https?):\/\/[^\s"'<>]+/gi;
  const directMatches = text.match(uriRe) || [];
  if (directMatches.length > 0) {
    for (const u of directMatches) {
      const parsed = parseSingleShareUri(u);
      if (parsed) nodes.push(parsed);
      else warnings.push(`未能解析链接: ${u.slice(0, 48)}...`);
    }
    if (nodes.length > 0) {
      return { format: 'share_uri', nodes, warnings };
    }
  }

  // 4. Base64-encoded subscription payload
  const decoded = tryDecodeBase64(text);
  if (decoded && decoded !== text) {
    const sub = parseAnyNodeInput(decoded);
    if (sub.nodes.length > 0) {
      return {
        format: sub.format === 'share_uri' ? 'base64_uri' : `base64_${sub.format}`,
        nodes: sub.nodes,
        warnings: [...warnings, ...sub.warnings],
      };
    }
  }

  return { format: 'unknown', nodes, warnings };
}
