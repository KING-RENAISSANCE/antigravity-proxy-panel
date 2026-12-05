#!/usr/bin/env node
/**
 * Lightweight CLI invoked by AntigravityProxyLauncher.exe on startup (and install.ps1)
 * to sync changed external software configs (Clash family / v2rayN / NekoBox / Hiddify)
 * and compile the unified Fail-Closed `mihomo-data/agy-mihomo.yaml`.
 *
 * Usage:
 *   node sync-cli.mjs --sync-startup [--iface "Ethernet"] [--force]
 */

import {
  compileAndWriteMihomoConfig,
  loadSourcesStore,
  syncChangedExternalSources,
} from './config-compiler.mjs';

function parseArgs(argv) {
  const opts = { force: false, iface: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') opts.force = true;
    else if (a === '--iface' && argv[i + 1]) opts.iface = argv[++i];
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const store = loadSourcesStore();
  await syncChangedExternalSources(store, { force: opts.force });
  const result = compileAndWriteMihomoConfig(store, { interfaceName: opts.iface });
  console.log(
    JSON.stringify({
      ok: true,
      nodeCount: result.nodeCount,
      yamlPath: result.yamlPath,
      clashExternalTargets: result.clashExternalTargets.length,
    })
  );
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
