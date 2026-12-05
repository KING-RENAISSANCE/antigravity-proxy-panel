#!/usr/bin/env node
/**
 * Safe, idempotent, append-only app.asar patcher for Antigravity Built-in Compliance Proxy.
 *
 * Usage:
 *   node patch-asar.mjs --patch   --asar "<path/to/app.asar>" --backup "<path/to/backup>" [--exe "<path/to/Antigravity.exe>"]
 *   node patch-asar.mjs --restore --asar "<path/to/app.asar>" --backup "<path/to/backup>"
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MARKER = '// [AGY_BUILTIN_COMPLIANCE_PROXY_V2]';

function parseArgs(argv) {
  const opts = { mode: '', asar: '', backup: '', exe: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--patch') opts.mode = 'patch';
    else if (a === '--restore') opts.mode = 'restore';
    else if (a === '--asar' && argv[i + 1]) opts.asar = argv[++i];
    else if (a === '--backup' && argv[i + 1]) opts.backup = argv[++i];
    else if (a === '--exe' && argv[i + 1]) opts.exe = argv[++i];
  }
  return opts;
}

function isAsarIntegrityFuseEnabled(exePath) {
  if (!exePath || !fs.existsSync(exePath)) return false;
  try {
    const exe = fs.readFileSync(exePath);
    const sentinel = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
    const idx = exe.indexOf(sentinel);
    if (idx === -1) return false;
    const fuseChar = String.fromCharCode(exe[idx + sentinel.length + 2 + 4]);
    return fuseChar === '1';
  } catch {
    return false;
  }
}

function patchAsar(asarPath, backupPath, exePath) {
  if (!fs.existsSync(asarPath)) {
    throw new Error(`app.asar not found: ${asarPath}`);
  }
  if (isAsarIntegrityFuseEnabled(exePath)) {
    console.warn('[WARN] This Antigravity build has Electron ASAR integrity fuse enabled. Skipping app.asar patch (shortcuts will still work).');
    process.exit(0);
  }

  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  if (!fs.existsSync(backupPath)) {
    fs.copyFileSync(asarPath, backupPath);
    console.log(`[OK] Backed up original app.asar -> ${backupPath}`);
  }

  const rawBuf = fs.readFileSync(asarPath);
  const u1 = rawBuf.readUInt32LE(4);
  const jsonLen = rawBuf.readUInt32LE(12);
  const oldDataOffset = 8 + u1;

  const tree = JSON.parse(rawBuf.subarray(16, 16 + jsonLen).toString('utf8'));
  const oldPayload = rawBuf.subarray(oldDataOffset);

  const mainEntry = tree?.files?.dist?.files?.['main.js'];
  if (!mainEntry) {
    throw new Error('Could not find dist/main.js inside app.asar');
  }

  const origMain = oldPayload
    .subarray(Number(mainEntry.offset), Number(mainEntry.offset) + mainEntry.size)
    .toString('utf8');

  if (origMain.includes(MARKER)) {
    console.log('[OK] app.asar already contains built-in compliance proxy bootstrap.');
    return;
  }

  const anchor = 'const electron_1 = require("electron");';
  const anchorIdx = origMain.indexOf(anchor);
  if (anchorIdx === -1) {
    throw new Error('Anchor statement not found in dist/main.js');
  }

  const bootstrapCode = `
${MARKER}
(function () {
    try {
        if (process.platform === "win32") {
            const _os = require("os");
            const _path = require("path");
            const _fs = require("fs");
            const _cp = require("child_process");
            const _proxyExe = _path.join(_os.homedir(), ".gemini", "antigravity", "proxy", "AntigravityProxyLauncher.exe");
            if (_fs.existsSync(_proxyExe)) {
                const _proxyUrl = "http://127.0.0.1:17897";
                const _noProxy = "localhost,127.0.0.1,::1";
                const _bypass = "<-loopback>;localhost;127.0.0.1;::1";
                process.env.HTTP_PROXY = _proxyUrl;
                process.env.HTTPS_PROXY = _proxyUrl;
                process.env.ALL_PROXY = _proxyUrl;
                process.env.NO_PROXY = _noProxy;
                process.env.http_proxy = _proxyUrl;
                process.env.https_proxy = _proxyUrl;
                process.env.all_proxy = _proxyUrl;
                process.env.no_proxy = _noProxy;
                process.env.NODE_USE_ENV_PROXY = "1";
                electron_1.app.commandLine.appendSwitch("proxy-server", _proxyUrl);
                electron_1.app.commandLine.appendSwitch("proxy-bypass-list", _bypass);
                electron_1.app.commandLine.appendSwitch("disable-quic");
                electron_1.app.commandLine.appendSwitch("force-webrtc-ip-handling-policy", "disable_non_proxied_udp");
                _cp.spawn(_proxyExe, ["--agy-attach"], {
                    detached: true,
                    stdio: "ignore",
                    windowsHide: true,
                }).unref();
            }
        }
    } catch (_e) {
        console.error("[BuiltinComplianceProxy] bootstrap error:", _e);
    }
})();
`;

  const newMainStr =
    origMain.slice(0, anchorIdx + anchor.length) +
    bootstrapCode +
    origMain.slice(anchorIdx + anchor.length);
  const newMainBuf = Buffer.from(newMainStr, 'utf8');
  const newMainHash = crypto.createHash('sha256').update(newMainBuf).digest('hex');

  mainEntry.offset = String(oldPayload.length);
  mainEntry.size = newMainBuf.length;
  if (mainEntry.integrity) {
    mainEntry.integrity.hash = newMainHash;
    mainEntry.integrity.blocks = [newMainHash];
  }

  const newJsonBuf = Buffer.from(JSON.stringify(tree), 'utf8');
  const newJsonLen = newJsonBuf.length;
  const alignedJsonLen = Math.ceil(newJsonLen / 4) * 4;
  const padLen = alignedJsonLen - newJsonLen;
  const newU2 = 4 + alignedJsonLen;
  const newU1 = 4 + newU2;

  const newHdr = Buffer.alloc(16);
  newHdr.writeUInt32LE(4, 0);
  newHdr.writeUInt32LE(newU1, 4);
  newHdr.writeUInt32LE(newU2, 8);
  newHdr.writeUInt32LE(newJsonLen, 12);

  const finalBuf = Buffer.concat([newHdr, newJsonBuf, Buffer.alloc(padLen, 0), oldPayload, newMainBuf]);

  // Round-trip self-check before writing
  const vU1 = finalBuf.readUInt32LE(4);
  const vJsonLen = finalBuf.readUInt32LE(12);
  const vDataOff = 8 + vU1;
  const vTree = JSON.parse(finalBuf.subarray(16, 16 + vJsonLen).toString('utf8'));
  const vMain = vTree.files.dist.files['main.js'];
  const vMainText = finalBuf
    .subarray(vDataOff + Number(vMain.offset), vDataOff + Number(vMain.offset) + vMain.size)
    .toString('utf8');
  if (!vMainText.includes(MARKER)) {
    throw new Error('Round-trip ASAR verification failed!');
  }

  fs.writeFileSync(asarPath, finalBuf);
  console.log(`[OK] Patched app.asar successfully (${finalBuf.length} bytes).`);
}

function restoreAsar(asarPath, backupPath) {
  if (!fs.existsSync(backupPath)) {
    console.log('[INFO] No app.asar backup found; skipping restore.');
    return;
  }
  fs.copyFileSync(backupPath, asarPath);
  console.log(`[OK] Restored original app.asar from ${backupPath}`);
}

const opts = parseArgs(process.argv.slice(2));
if (opts.mode === 'patch') {
  patchAsar(opts.asar, opts.backup, opts.exe);
} else if (opts.mode === 'restore') {
  restoreAsar(opts.asar, opts.backup);
} else {
  console.error('Usage: node patch-asar.mjs --patch|--restore --asar <path> --backup <path> [--exe <path>]');
  process.exit(1);
}
