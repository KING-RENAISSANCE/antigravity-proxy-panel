(function () {
  const apiFetch = async (path, bodyObj = {}) => {
    const res = window.sidecar && typeof window.sidecar.fetch === 'function'
      ? await window.sidecar.fetch(path, { method: 'POST', body: JSON.stringify(bodyObj) })
      : await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyObj),
        });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      throw new Error(data?.error || `请求失败 (${res.status})`);
    }
    return data;
  };

  // ==================== STATE ====================
  let latestState = null;
  let lastScanResult = null;
  let activeNav = 'dashboard'; // 'dashboard' | 'sources' | 'manual' | 'subs'
  let activeLayout = loadLayoutMode(); // 'tabs' | 'drawer' | 'rail'
  let drawerOpen = false;
  let activeSourceCat = 'ALL'; // 'ALL' | 'external_app' | 'subscription' | 'manual' | 'local_port'
  let activeRegionFilter = 'ALL';
  let sortMode = 'delay';
  let searchQuery = '';
  let toastTimer = null;
  let pollTimer = null;
  let pasteDebounceTimer = null;
  let pendingFileText = '';
  let editingManualItem = null;
  let editTabMode = 'yaml';

  const LAYOUT_ORDER = ['tabs', 'drawer', 'rail'];
  const LAYOUT_LABELS = {
    tabs: '◫ 顶栏',
    drawer: '◧ 抽屉',
    rail: '◨ 侧栏',
  };
  const LAYOUT_NAMES = {
    tabs: '顶部胶囊双视图',
    drawer: '毛玻璃滑入抽屉',
    rail: '左侧极客图标栏',
  };

  function loadLayoutMode() {
    try {
      const saved = localStorage.getItem('agy_proxy_layout');
      if (saved && ['tabs', 'drawer', 'rail'].includes(saved)) return saved;
    } catch {}
    return 'tabs';
  }

  // ==================== DOM REFS ====================
  const elShell = document.getElementById('app-shell');
  const elDrawerBackdrop = document.getElementById('drawer-backdrop');
  const elBtnSwitchLayout = document.getElementById('btn-switch-layout');
  const elBtnRailLayout = document.getElementById('btn-rail-layout');
  const elBtnQuickAdd = document.getElementById('btn-quick-add');
  const elBtnDrawerSources = document.getElementById('btn-drawer-sources');
  const elBtnCloseDrawer = document.getElementById('btn-close-drawer');

  const elChannelBadge = document.getElementById('channel-badge');
  const elModePill = document.getElementById('active-mode-pill');
  const elExitSourcePill = document.getElementById('exit-source-pill');
  const elExitRegion = document.getElementById('exit-region-tag');
  const elExitName = document.getElementById('exit-node-name');
  const elExitDelay = document.getElementById('exit-delay-badge');
  const elExternalLine = document.getElementById('external-status-line');
  const elTraceBanner = document.getElementById('trace-banner');
  const elAttachWarnBanner = document.getElementById('attach-warn-banner');
  const elCoreMissingBanner = document.getElementById('core-missing-banner');
  const elStatConns = document.getElementById('stat-conns');
  const elStatDown = document.getElementById('stat-down');
  const elStatUp = document.getElementById('stat-up');
  const elBtnTestAll = document.getElementById('btn-test-all');
  const elBtnVerifyExit = document.getElementById('btn-verify-exit');
  const elModeAutoFast = document.getElementById('mode-auto-fast');
  const elModeAutoFailover = document.getElementById('mode-auto-failover');
  const elManualIndicator = document.getElementById('manual-pin-indicator');
  const elChkForceInternal = document.getElementById('chk-force-internal');
  const elCountAll = document.getElementById('count-all');
  const elSearchInput = document.getElementById('search-input');
  const elBtnSortMode = document.getElementById('btn-sort-mode');
  const elNodeList = document.getElementById('node-list');
  const elToast = document.getElementById('toast');

  const elScanGrid = document.getElementById('scan-results-grid');
  const elExtSourcesList = document.getElementById('external-sources-list');
  const elSubsList = document.getElementById('subs-list');
  const elManualList = document.getElementById('manual-nodes-list');
  const elManualSavedCount = document.getElementById('manual-saved-count');

  // Edit drawer refs
  const elEditBackdrop = document.getElementById('edit-backdrop');
  const elEditDrawer = document.getElementById('edit-node-drawer');
  const elEditSubtitle = document.getElementById('edit-drawer-subtitle');
  const elEditYamlArea = document.getElementById('edit-yaml-textarea');
  const elEditBasicName = document.getElementById('edit-basic-name');
  const elEditBasicServer = document.getElementById('edit-basic-server');
  const elEditBasicPort = document.getElementById('edit-basic-port');
  const elEditBasicSecret = document.getElementById('edit-basic-secret');
  const elEditBasicSni = document.getElementById('edit-basic-sni');
  const elEditVerified = document.getElementById('edit-verified-compliant');
  const elEditProbeRes = document.getElementById('edit-probe-result');

  // ==================== HELPERS ====================
  function showToast(msg, isError = false) {
    elToast.textContent = msg;
    elToast.style.borderColor = isError ? 'rgba(239,68,68,0.65)' : 'rgba(16,185,129,0.55)';
    elToast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.add('hidden'), 3400);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function formatRelativeTime(ts) {
    if (!ts) return '未同步';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return '刚刚';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
    return `${Math.floor(diffSec / 86400)} 天前`;
  }

  function delayClass(ms) {
    if (!ms || ms <= 0) return 'delay-none';
    if (ms <= 1200) return 'delay-fast';
    if (ms <= 2400) return 'delay-mid';
    return 'delay-slow';
  }

  function delayText(ms) {
    if (!ms || ms <= 0) return '未测/超时';
    if (ms >= 1000) return (ms / 1000).toFixed(2) + ' s';
    return ms + ' ms';
  }

  function sourceChipClass(cat) {
    if (cat === 'manual') return 'tag-src-manual';
    if (cat === 'subscription') return 'tag-src-sub';
    if (cat === 'local_port') return 'tag-src-port';
    return 'tag-src-ext';
  }

  function copyToClipboard(text, okMsg = '已复制到剪贴板') {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(okMsg)).catch(() => fallbackCopy(text, okMsg));
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(okMsg); } catch {}
    document.body.removeChild(ta);
  }

  function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ==================== 3-LAYOUT & NAVIGATION ENGINE ====================
  function applyLayoutAndNav() {
    elShell.setAttribute('data-layout', activeLayout);
    elShell.classList.toggle('drawer-open', activeLayout === 'drawer' && drawerOpen);
    elDrawerBackdrop.classList.toggle('hidden', !(activeLayout === 'drawer' && drawerOpen));
    elBtnSwitchLayout.textContent = LAYOUT_LABELS[activeLayout] || '◫ 顶栏';

    const effectiveSubNav = activeNav === 'dashboard' && activeLayout === 'drawer' ? 'sources' : activeNav;

    for (const pane of document.querySelectorAll('.view-pane')) {
      if (activeLayout === 'drawer') {
        if (pane.id === 'view-dashboard') pane.classList.add('active');
        else pane.classList.toggle('active', pane.id === `view-${effectiveSubNav}`);
      } else {
        pane.classList.toggle('active', pane.id === `view-${activeNav}`);
      }
    }

    for (const btn of document.querySelectorAll('[data-nav]')) {
      const target = btn.dataset.nav;
      const isDrawerTab = btn.classList.contains('sheet-tab');
      btn.classList.toggle('active', isDrawerTab ? target === effectiveSubNav : target === activeNav);
    }
  }

  function navigateTo(nav) {
    activeNav = nav;
    if (activeLayout === 'drawer') {
      drawerOpen = nav !== 'dashboard';
    }
    applyLayoutAndNav();
    if (nav === 'sources' && !lastScanResult) {
      runClientScan(true);
    }
  }

  function cycleLayoutMode() {
    const idx = LAYOUT_ORDER.indexOf(activeLayout);
    activeLayout = LAYOUT_ORDER[(idx + 1) % LAYOUT_ORDER.length];
    try { localStorage.setItem('agy_proxy_layout', activeLayout); } catch {}
    if (activeLayout === 'drawer') {
      drawerOpen = activeNav !== 'dashboard';
    }
    applyLayoutAndNav();
    showToast(`已切换布局：${LAYOUT_NAMES[activeLayout]}`);
  }

  document.addEventListener('click', (ev) => {
    const navBtn = ev.target.closest('[data-nav]');
    if (navBtn) {
      navigateTo(navBtn.dataset.nav);
    }
  });

  elBtnSwitchLayout.addEventListener('click', cycleLayoutMode);
  elBtnRailLayout.addEventListener('click', cycleLayoutMode);
  elBtnQuickAdd.addEventListener('click', () => navigateTo('manual'));
  elBtnDrawerSources.addEventListener('click', () => navigateTo('sources'));
  elBtnCloseDrawer.addEventListener('click', () => {
    drawerOpen = false;
    activeNav = 'dashboard';
    applyLayoutAndNav();
  });
  elDrawerBackdrop.addEventListener('click', () => {
    drawerOpen = false;
    activeNav = 'dashboard';
    applyLayoutAndNav();
  });

  // ==================== RENDER DASHBOARD ====================
  function renderHeader(st) {
    if (elAttachWarnBanner) {
      if (st.proxyAttached === false) {
        elAttachWarnBanner.textContent = '⚠️ 当前 Antigravity 窗口未挂载内置代理 127.0.0.1:17897，请完全退出 Antigravity 后从桌面/开始菜单快捷方式重新打开！';
        elAttachWarnBanner.classList.remove('hidden');
      } else {
        elAttachWarnBanner.classList.add('hidden');
      }
    }

    if (elCoreMissingBanner) {
      if (st.internalCorePresent === false) {
        elCoreMissingBanner.innerHTML = '⚠️ 未检测到内置独立内核 <code>agy-mihomo.exe</code>：请切换到「外部软件与端口」底部指定本机任意 <code>mihomo.exe</code>，或重新运行 <code>一键安装.bat</code> 自动获取。';
        elCoreMissingBanner.classList.remove('hidden');
      } else {
        elCoreMissingBanner.classList.add('hidden');
      }
    }

    const isInternal = st.activeChannel === 'internal_mihomo';
    elChannelBadge.textContent = isInternal ? '内置独立多源内核' : `复用外部 ${st.externalStatus?.clientName || 'Clash'}`;
    elChannelBadge.classList.toggle('internal', isInternal);

    let modeLabel = '📌 手动锁定节点';
    if (st.routingModeType === 'auto_fastest') modeLabel = '⚡ 自动极速优选';
    else if (st.routingModeType === 'auto_failover') modeLabel = '🛡️ 自动故障转移';
    else if (st.routingModeType === 'external_global') modeLabel = '🔗 外部全局直通';
    elModePill.textContent = modeLabel;

    if (st.effectiveExitSource) {
      elExitSourcePill.textContent = `来源: ${st.effectiveExitSource}`;
      elExitSourcePill.classList.remove('hidden');
    } else {
      elExitSourcePill.classList.add('hidden');
    }

    elExitRegion.textContent = st.effectiveExitRegion || '海外';
    elExitName.textContent = st.effectiveExitNode || '--';
    elExitDelay.className = 'delay-badge ' + delayClass(st.effectiveExitDelay);
    elExitDelay.textContent = st.effectiveExitDelay > 0 ? ('真实耗时 ' + delayText(st.effectiveExitDelay)) : '待实测';

    const bm = st.benchmark || {};
    if (bm.running) {
      elBtnTestAll.disabled = true;
      elBtnTestAll.textContent = `实测中 (${bm.done}/${bm.total})…`;
    } else {
      elBtnTestAll.disabled = false;
      elBtnTestAll.innerHTML = '<span class="icon-bolt">⚡</span> 实测真实耗时';
    }

    const ext = st.externalStatus || {};
    const extName = ext.clientName || 'Clash';
    if (!ext.running) {
      elExternalLine.textContent = '外部 Clash 系客户端：未运行 · 当前由 Antigravity 内置多源内核独立代理（零系统代理污染）';
    } else if (isInternal) {
      elExternalLine.textContent = `外部 ${extName}：运行中 (${ext.mode}${ext.tunEnabled ? ' + TUN' : ''}) · Antigravity 独立多源池隔离运行中`;
    } else {
      elExternalLine.textContent = `外部 ${extName}：Global 全局模式合规直通复用中（点击下方任意节点可切回独立内核）`;
    }

    elStatConns.textContent = String(st.stats?.activeConnections ?? 0);
    elStatDown.textContent = formatBytes(st.stats?.downloadTotal ?? 0);
    elStatUp.textContent = formatBytes(st.stats?.uploadTotal ?? 0);

    elModeAutoFast.classList.toggle('active', st.routingModeType === 'auto_fastest');
    elModeAutoFailover.classList.toggle('active', st.routingModeType === 'auto_failover');
    elManualIndicator.textContent = st.routingModeType === 'manual'
      ? `已锁定：${st.selectedTarget}`
      : '支持多软件融合优选 · 测速标准：Gemini 391KB 完整耗时';

    elChkForceInternal.checked = st.channelPolicy === 'internal';

    const cc = st.categoryCounts || {};
    document.getElementById('cat-count-all').textContent = String(cc.all ?? (st.nodes || []).length);
    document.getElementById('cat-count-ext').textContent = String(cc.external_app ?? 0);
    document.getElementById('cat-count-sub').textContent = String(cc.subscription ?? 0);
    document.getElementById('cat-count-man').textContent = String(cc.manual ?? 0);
    document.getElementById('cat-count-port').textContent = String(cc.local_port ?? 0);
    elCountAll.textContent = String((st.nodes || []).length);

    // Update top nav badges
    const extCount = (st.sources || []).filter((s) => s.category === 'external_app' || s.category === 'local_port').length;
    const subCount = (st.sources || []).filter((s) => s.category === 'subscription').length;
    const manCount = (st.manualNodes || []).length;
    document.getElementById('nav-badge-nodes').textContent = String((st.nodes || []).length);
    document.getElementById('nav-badge-sources').textContent = String(extCount);
    document.getElementById('nav-badge-manual').textContent = String(manCount);
    document.getElementById('nav-badge-subs').textContent = String(subCount);
  }

  function matchesFilter(node) {
    if (activeSourceCat !== 'ALL' && node.sourceCategory !== activeSourceCat) {
      return false;
    }
    if (activeRegionFilter !== 'ALL') {
      if (activeRegionFilter === 'GEMINI') {
        if (!node.isGemini) return false;
      } else if (activeRegionFilter === 'OTHER') {
        if (['HK', 'JP', 'SG', 'US'].includes(node.regionCode)) return false;
      } else if (node.regionCode !== activeRegionFilter) {
        return false;
      }
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (
        !node.name.toLowerCase().includes(q) &&
        !node.regionLabel.toLowerCase().includes(q) &&
        !node.type.toLowerCase().includes(q) &&
        !(node.sourceName || '').toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  }

  function renderNodes(st) {
    const rawNodes = Array.isArray(st.nodes) ? st.nodes.slice() : [];
    const filtered = rawNodes.filter(matchesFilter);

    if (sortMode === 'delay') {
      filtered.sort((a, b) => {
        if (a.isActiveExit !== b.isActiveExit) return a.isActiveExit ? -1 : 1;
        const da = a.delay > 0 ? a.delay : 999999;
        const db = b.delay > 0 ? b.delay : 999999;
        if (da !== db) return da - db;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
    }

    elNodeList.innerHTML = '';
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = rawNodes.length === 0
        ? '暂无可用节点：请点击右上角「+ 添加」导入手动节点，或切到「外部软件与端口」一键扫描接入！'
        : '当前分栏或筛选条件下暂无匹配节点';
      elNodeList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const node of filtered) {
      const row = document.createElement('div');
      row.className = 'node-row' + (node.isActiveExit ? ' active-exit' : '') + (node.isPinnedTarget ? ' pinned-target' : '');
      row.setAttribute('role', 'listitem');

      const left = document.createElement('div');
      left.className = 'node-left';

      const reg = document.createElement('span');
      reg.className = 'region-tag';
      reg.textContent = node.exitCheck?.loc || node.regionBadge;

      const titleWrap = document.createElement('div');
      titleWrap.className = 'node-title-wrap';

      const nameLine = document.createElement('div');
      nameLine.className = 'node-name-line';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'node-name';
      nameSpan.textContent = node.name;
      nameLine.appendChild(nameSpan);

      const srcChip = document.createElement('span');
      srcChip.className = 'tag-chip ' + sourceChipClass(node.sourceCategory);
      srcChip.textContent = node.sourceName || '内置';
      nameLine.appendChild(srcChip);

      if (node.isActiveExit) {
        const chip = document.createElement('span');
        chip.className = 'tag-chip tag-active';
        chip.textContent = '当前出口';
        nameLine.appendChild(chip);
      }
      if (node.isPinnedTarget && st.routingModeType === 'manual') {
        const pChip = document.createElement('span');
        pChip.className = 'tag-chip tag-pinned';
        pChip.textContent = '已锁定';
        nameLine.appendChild(pChip);
      }
      if (node.exitCheck?.ok && node.exitCheck?.loc) {
        const vChip = document.createElement('span');
        vChip.className = 'tag-chip tag-verified';
        vChip.textContent = `实测 ${node.exitCheck.loc}${node.exitCheck.colo ? '·' + node.exitCheck.colo : ''}`;
        nameLine.appendChild(vChip);
      }

      const protoLine = document.createElement('span');
      protoLine.className = 'tag-proto';
      let detailText = `${node.regionLabel} · ${node.type.toUpperCase()}${node.udp ? ' · UDP' : ''}`;
      if (node.firstByteMs > 0 && node.delay > 0) {
        detailText += ` · 首包 ${node.firstByteMs}ms / 完整 ${node.delay}ms`;
      }
      protoLine.textContent = detailText;

      titleWrap.appendChild(nameLine);
      titleWrap.appendChild(protoLine);
      left.appendChild(reg);
      left.appendChild(titleWrap);

      const right = document.createElement('div');
      right.className = 'node-right';

      const dBadge = document.createElement('span');
      dBadge.className = 'delay-badge ' + delayClass(node.delay);
      dBadge.textContent = delayText(node.delay);
      right.appendChild(dBadge);

      // Single-node real latency test
      const pingBtn = document.createElement('button');
      pingBtn.type = 'button';
      pingBtn.className = 'row-act-btn bolt';
      pingBtn.title = '实测真实 Gemini 完整响应耗时';
      pingBtn.textContent = '⚡';
      pingBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        pingBtn.disabled = true;
        dBadge.textContent = '实测中…';
        try {
          const next = await apiFetch('/api/test-delays', { nodeName: node.name });
          applyFullState(next);
        } catch (err) {
          showToast('测速失败: ' + err.message, true);
        } finally {
          pingBtn.disabled = false;
        }
      });
      right.appendChild(pingBtn);

      // Single-node isolated exit country probe (works without changing active route!)
      const probeBtn = document.createElement('button');
      probeBtn.type = 'button';
      probeBtn.className = 'row-act-btn';
      probeBtn.title = '隔离探测此节点的真实出口国家与 IP（不影响当前连接）';
      probeBtn.textContent = '🌐';
      probeBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        probeBtn.disabled = true;
        showToast(`正在隔离探测「${node.name}」真实出口…`);
        try {
          const r = await apiFetch('/api/probe-node-exit', { nodeName: node.name, manualId: node.manualId });
          if (r.banned) {
            showToast(`⚠️ 警告：${node.name} 真实出口为受限地区 ${r.loc} (${r.ipMasked})！`, true);
          } else {
            showToast(`✅ ${node.name} 真实出口：${r.loc} (${r.colo}) · IP ${r.ipMasked} · ${r.rttMs}ms`);
          }
          refreshState();
        } catch (err) {
          showToast('出口探测失败: ' + err.message, true);
        } finally {
          probeBtn.disabled = false;
        }
      });
      right.appendChild(probeBtn);

      // Edit / Delete for manual nodes right from dashboard
      if (node.manualId) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'row-act-btn';
        editBtn.title = '编辑此手动节点';
        editBtn.textContent = '✏️';
        editBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openManualEditDrawer(node.manualId);
        });
        right.appendChild(editBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'row-act-btn danger';
        delBtn.title = '删除此手动节点';
        delBtn.textContent = '🗑️';
        delBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          deleteManualNode(node.manualId, node.name);
        });
        right.appendChild(delBtn);
      }

      row.appendChild(left);
      row.appendChild(right);
      row.addEventListener('click', () => selectTarget(node.name));
      frag.appendChild(row);
    }

    elNodeList.appendChild(frag);
  }

  // ==================== RENDER MANAGEMENT VIEWS ====================
  function renderSourcesAndSubs(st) {
    const extItems = (st.sources || []).filter((s) => s.category === 'external_app' || s.category === 'local_port');
    const subItems = (st.sources || []).filter((s) => s.category === 'subscription');

    // 1. External Apps & Local Ports
    elExtSourcesList.innerHTML = '';
    if (extItems.length === 0) {
      elExtSourcesList.innerHTML = '<div class="muted-hint">暂未接入外部软件或端口通道，点击上方「开始扫描」可一键接入。</div>';
    } else {
      for (const s of extItems) {
        elExtSourcesList.appendChild(buildSourceItemCard(s));
      }
    }

    // 2. Remote Subscriptions
    elSubsList.innerHTML = '';
    if (subItems.length === 0) {
      elSubsList.innerHTML = '<div class="muted-hint">暂未添加远程订阅链接。</div>';
    } else {
      for (const s of subItems) {
        elSubsList.appendChild(buildSourceItemCard(s));
      }
    }

    // 3. Manual Nodes
    const manualNodes = st.manualNodes || [];
    elManualSavedCount.textContent = String(manualNodes.length);
    elManualList.innerHTML = '';
    if (manualNodes.length === 0) {
      elManualList.innerHTML = '<div class="muted-hint">还没有手动添加的节点，可在上方粘贴分享链接、填写表单或导入文件。</div>';
    } else {
      for (const m of manualNodes) {
        elManualList.appendChild(buildManualItemCard(m));
      }
    }
  }

  function buildSourceItemCard(src) {
    const row = document.createElement('div');
    row.className = 'source-item' + (src.enabled ? '' : ' disabled-item');

    const main = document.createElement('div');
    main.className = 'source-item-main';

    const title = document.createElement('div');
    title.className = 'source-item-title';
    const typeLabel = src.category === 'local_port'
      ? `${(src.protocol || 'socks5').toUpperCase()} 端口通道`
      : src.category === 'subscription'
        ? '远程订阅'
        : '外部软件';

    title.innerHTML = `<span>${escapeHtml(src.name)}</span>
      <span class="tag-chip ${sourceChipClass(src.category)}">${escapeHtml(typeLabel)}</span>
      <span class="tag-chip tag-src-ext">${src.nodeCount} 节点</span>`;

    if (src.exitCheck?.ok) {
      const chip = document.createElement('span');
      chip.className = 'tag-chip tag-verified';
      chip.textContent = `出口 ${src.exitCheck.loc}${src.exitCheck.colo ? '·' + src.exitCheck.colo : ''}`;
      title.appendChild(chip);
    }

    const sub = document.createElement('div');
    sub.className = 'source-item-sub';
    if (src.category === 'local_port') {
      sub.textContent = `${src.host}:${src.port} · 最近校验: ${formatRelativeTime(src.lastSyncedAt)}`;
    } else if (src.category === 'subscription') {
      const refreshTxt = src.autoRefreshHours > 0 ? `每 ${src.autoRefreshHours}h 自动更新` : '手动更新';
      sub.textContent = `${src.url} · ${refreshTxt} · 更新于 ${formatRelativeTime(src.lastSyncedAt)}`;
    } else {
      sub.textContent = `${src.resolvedPath || src.configPath} · 同步于 ${formatRelativeTime(src.lastSyncedAt)}`;
    }

    main.appendChild(title);
    main.appendChild(sub);
    if (src.lastSyncError) {
      const errDiv = document.createElement('div');
      errDiv.className = 'source-item-err';
      errDiv.textContent = '⚠️ ' + src.lastSyncError;
      main.appendChild(errDiv);
    }

    const acts = document.createElement('div');
    acts.className = 'source-item-acts';

    const sw = document.createElement('label');
    sw.className = 'switch';
    sw.title = src.enabled ? '已启用（点击停用）' : '已停用（点击启用）';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = src.enabled;
    chk.addEventListener('change', async () => {
      chk.disabled = true;
      try {
        const r = await apiFetch('/api/sources/update', { id: src.id, enabled: chk.checked });
        applyFullState(r.state);
        showToast(`${src.name} 已${chk.checked ? '启用并热重载' : '停用'}`);
      } catch (err) {
        chk.checked = !chk.checked;
        showToast(err.message, true);
      } finally {
        chk.disabled = false;
      }
    });
    const sl = document.createElement('span');
    sl.className = 'slider';
    sw.appendChild(chk);
    sw.appendChild(sl);
    acts.appendChild(sw);

    const syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.className = 'btn btn-ghost btn-xs';
    syncBtn.textContent = src.category === 'local_port' ? '🌐 复验出口' : '🔄 同步';
    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      showToast(`正在同步 ${src.name}…`);
      try {
        const r = await apiFetch('/api/sources/sync', { id: src.id });
        applyFullState(r.state);
        showToast(`${src.name} 同步成功并已热重载`);
      } catch (err) {
        showToast(err.message, true);
        refreshState();
      } finally {
        syncBtn.disabled = false;
      }
    });
    acts.appendChild(syncBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-ghost btn-xs';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', async () => {
      delBtn.disabled = true;
      try {
        const r = await apiFetch('/api/sources/delete', { id: src.id });
        applyFullState(r.state);
        showToast(`已移除来源：${src.name}`);
      } catch (err) {
        showToast(err.message, true);
      } finally {
        delBtn.disabled = false;
      }
    });
    acts.appendChild(delBtn);

    row.appendChild(main);
    row.appendChild(acts);
    return row;
  }

  function buildManualItemCard(m) {
    const p = m.proxy || {};
    const row = document.createElement('div');
    row.className = 'source-item' + (m.enabled ? '' : ' disabled-item');

    const main = document.createElement('div');
    main.className = 'source-item-main';

    const title = document.createElement('div');
    title.className = 'source-item-title';
    title.innerHTML = `<span>${escapeHtml(p.name || '未命名节点')}</span>
      <span class="tag-chip tag-src-manual">${escapeHtml(String(p.type || '').toUpperCase())}</span>`;
    if (m.verifiedCompliant) {
      const vc = document.createElement('span');
      vc.className = 'tag-chip tag-verified';
      vc.textContent = m.exitCheck?.loc ? `已验 ${m.exitCheck.loc}` : '已确认合规';
      title.appendChild(vc);
    }

    const sub = document.createElement('div');
    sub.className = 'source-item-sub';
    sub.textContent = `${p.server || ''}:${p.port || ''}${p.network ? ' · ' + p.network.toUpperCase() : ''}${p.tls ? ' · TLS' : ''}`;

    main.appendChild(title);
    main.appendChild(sub);

    const acts = document.createElement('div');
    acts.className = 'source-item-acts';

    const sw = document.createElement('label');
    sw.className = 'switch';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = m.enabled;
    chk.addEventListener('change', async () => {
      chk.disabled = true;
      try {
        const r = await apiFetch('/api/manual/update', { id: m.id, enabled: chk.checked });
        applyFullState(r.state);
        showToast(`节点「${p.name}」已${chk.checked ? '启用' : '停用'}`);
      } catch (err) {
        chk.checked = !chk.checked;
        showToast(err.message, true);
      } finally {
        chk.disabled = false;
      }
    });
    const sl = document.createElement('span');
    sl.className = 'slider';
    sw.appendChild(chk);
    sw.appendChild(sl);
    acts.appendChild(sw);

    const probeBtn = document.createElement('button');
    probeBtn.type = 'button';
    probeBtn.className = 'btn btn-ghost btn-xs';
    probeBtn.textContent = '🌐 验出口';
    probeBtn.addEventListener('click', async () => {
      probeBtn.disabled = true;
      showToast(`正在隔离探测「${p.name}」真实出口…`);
      try {
        const r = await apiFetch('/api/probe-node-exit', { nodeName: p.name, manualId: m.id });
        if (r.banned) showToast(`⚠️ 出口为受限地区 ${r.loc} (${r.ipMasked})`, true);
        else showToast(`✅ 实测出口：${r.loc} (${r.colo}) · IP ${r.ipMasked} · ${r.rttMs}ms`);
        refreshState();
      } catch (err) {
        showToast('探测失败: ' + err.message, true);
      } finally {
        probeBtn.disabled = false;
      }
    });
    acts.appendChild(probeBtn);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-ghost btn-xs';
    copyBtn.textContent = '📋 YAML';
    copyBtn.addEventListener('click', () => copyToClipboard(m.yaml || '', '已复制节点 YAML'));
    acts.appendChild(copyBtn);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-ghost btn-xs';
    editBtn.textContent = '✏️ 编辑';
    editBtn.addEventListener('click', () => openManualEditDrawer(m.id));
    acts.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-ghost btn-xs';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', () => deleteManualNode(m.id, p.name));
    acts.appendChild(delBtn);

    row.appendChild(main);
    row.appendChild(acts);
    return row;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== CLIENT SCANNER ====================
  async function runClientScan(silent = false) {
    const btn = document.getElementById('btn-scan-clients');
    btn.disabled = true;
    btn.textContent = '扫描中…';
    try {
      const res = await apiFetch('/api/sources/scan', {});
      lastScanResult = res;
      renderScanResults(res);
      if (!silent) showToast('本机代理软件与端口扫描完成');
    } catch (err) {
      if (!silent) showToast('扫描失败: ' + err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '重新扫描';
    }
  }

  function renderScanResults(scan) {
    elScanGrid.innerHTML = '';
    const clients = (scan.clients || []).slice().sort((a, b) => Number(b.installed) - Number(a.installed));

    for (const c of clients) {
      const card = document.createElement('div');
      card.className = 'client-card' + (c.portOpen ? ' running' : c.installed ? ' detected' : '');

      const statusText = c.portOpen
        ? `运行中 · 端口 ${c.detectedPort}`
        : c.installed
          ? '已安装（未运行）'
          : '未检测到';
      const dotCls = c.portOpen ? 'on' : c.installed ? 'installed' : '';

      card.innerHTML = `
        <div class="client-card-top">
          <div class="client-name"><span class="status-dot ${dotCls}"></span>${escapeHtml(c.name)}</div>
          <span class="tag-chip ${c.portOpen ? 'tag-active' : 'tag-src-ext'}">${escapeHtml(statusText)}</span>
        </div>
        <div class="client-meta">${c.configPath ? escapeHtml(c.configPath) : (c.dataDir ? escapeHtml(c.dataDir) : '可在下方手动指定目录或端口接入')}</div>
      `;

      const acts = document.createElement('div');
      acts.className = 'client-actions';

      if (c.canExtractNodes) {
        const btnExtract = document.createElement('button');
        btnExtract.type = 'button';
        btnExtract.className = 'btn btn-primary btn-xs';
        btnExtract.textContent = c.alreadyAddedAsApp ? '🔄 重新同步节点' : '📥 抽离全部节点';
        btnExtract.addEventListener('click', async () => {
          btnExtract.disabled = true;
          showToast(`正在从 ${c.name} 解析节点…`);
          try {
            const r = await apiFetch('/api/sources/add', {
              category: 'external_app',
              clientType: c.clientType,
              name: c.name,
              configPath: c.configPath,
              appDir: c.appDir,
              controllerHost: c.detectedController,
              controllerSecret: c.detectedSecret,
              mixedPort: c.detectedPort,
            });
            applyFullState(r.state);
            showToast(`已从 ${c.name} 成功导入 ${r.syncedCount} 个节点并热重载！`);
            runClientScan(true);
          } catch (err) {
            showToast(err.message, true);
          } finally {
            btnExtract.disabled = false;
          }
        });
        acts.appendChild(btnExtract);
      }

      if (c.portOpen) {
        const btnPort = document.createElement('button');
        btnPort.type = 'button';
        btnPort.className = 'btn btn-accent-soft btn-xs';
        btnPort.textContent = c.alreadyAddedAsPort ? '已挂接端口' : `🔌 挂接端口 :${c.detectedPort}`;
        btnPort.disabled = c.alreadyAddedAsPort;
        btnPort.addEventListener('click', async () => {
          btnPort.disabled = true;
          showToast(`正在校验 ${c.name} (:${c.detectedPort}) 真实出口…`);
          try {
            const r = await apiFetch('/api/sources/add', {
              category: 'local_port',
              name: `${c.name} 本地端口`,
              protocol: c.defaultProtocol || 'http',
              host: '127.0.0.1',
              port: c.detectedPort,
            });
            applyFullState(r.state);
            showToast(`✅ 出口验证通过 (${r.exitCheck.loc})，已挂接 ${c.name} 端口通道！`);
            runClientScan(true);
          } catch (err) {
            showToast(err.message, true);
            btnPort.disabled = false;
          }
        });
        acts.appendChild(btnPort);
      }

      if (!c.canExtractNodes && !c.portOpen) {
        const btnManual = document.createElement('button');
        btnManual.type = 'button';
        btnManual.className = 'btn btn-ghost btn-xs';
        btnManual.textContent = '手动指定路径';
        btnManual.addEventListener('click', () => {
          switchExtAddTab('app');
          document.getElementById('ext-client-type').value = c.clientType;
          document.getElementById('ext-app-name').value = c.name;
          document.getElementById('ext-config-path').focus();
        });
        acts.appendChild(btnManual);
      }

      card.appendChild(acts);
      elScanGrid.appendChild(card);
    }

    // Discovered generic open local proxy ports
    for (const gp of scan.genericOpenPorts || []) {
      const card = document.createElement('div');
      card.className = 'client-card running';
      card.innerHTML = `
        <div class="client-card-top">
          <div class="client-name"><span class="status-dot on"></span>${escapeHtml(gp.label)}</div>
          <span class="tag-chip tag-src-port">${gp.protocol.toUpperCase()}</span>
        </div>
        <div class="client-meta">检测到本地监听 127.0.0.1:${gp.port}，可作为通用上游通道挂接</div>
      `;
      const acts = document.createElement('div');
      acts.className = 'client-actions';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-accent-soft btn-xs';
      btn.textContent = gp.alreadyAddedAsPort ? '已挂接' : '🛡️ 校验并挂接端口';
      btn.disabled = gp.alreadyAddedAsPort;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        showToast(`正在校验 127.0.0.1:${gp.port} 真实出口…`);
        try {
          const r = await apiFetch('/api/sources/add', {
            category: 'local_port',
            name: gp.label,
            protocol: gp.protocol,
            host: gp.host,
            port: gp.port,
          });
          applyFullState(r.state);
          showToast(`✅ 实测出口 ${r.exitCheck.loc}，已挂接端口 ${gp.port}`);
          runClientScan(true);
        } catch (err) {
          showToast(err.message, true);
          btn.disabled = false;
        }
      });
      acts.appendChild(btn);
      card.appendChild(acts);
      elScanGrid.appendChild(card);
    }

    // Render discovered Mihomo cores in settings details
    const coreWrap = document.getElementById('discovered-cores-list');
    coreWrap.innerHTML = '';
    for (const core of scan.mihomoCores || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-ghost btn-xs';
      b.textContent = `复用 ${core.source} 内核`;
      b.title = core.path;
      b.addEventListener('click', () => {
        document.getElementById('core-exe-input').value = core.path;
      });
      coreWrap.appendChild(b);
    }
  }

  // ==================== MANUAL NODE FORM & PASTE ====================
  function updateManualFormFieldVisibility() {
    const type = document.getElementById('mf-type').value;
    const lblAuth = document.getElementById('mf-label-auth-main');
    const wrapAuth = document.getElementById('mf-wrap-auth-main');
    const wrapCipherRow = document.getElementById('mf-wrap-cipher-user');
    const wrapCipher = document.getElementById('mf-wrap-cipher');
    const wrapUser = document.getElementById('mf-wrap-username');
    const wrapAid = document.getElementById('mf-wrap-alterid');
    const tlsChk = document.getElementById('mf-tls');

    wrapAuth.classList.remove('hidden');
    wrapCipherRow.classList.add('hidden');
    wrapCipher.classList.add('hidden');
    wrapUser.classList.add('hidden');
    wrapAid.classList.add('hidden');

    if (type === 'vless' || type === 'vmess') {
      lblAuth.textContent = 'UUID';
      if (type === 'vmess') {
        wrapCipherRow.classList.remove('hidden');
        wrapCipher.classList.remove('hidden');
        wrapAid.classList.remove('hidden');
      }
      tlsChk.checked = true;
    } else if (type === 'trojan' || type === 'hysteria2') {
      lblAuth.textContent = '密码 (Password)';
      tlsChk.checked = true;
    } else if (type === 'ss') {
      lblAuth.textContent = '密码 (Password)';
      wrapCipherRow.classList.remove('hidden');
      wrapCipher.classList.remove('hidden');
      if (document.getElementById('mf-cipher').value === 'auto') {
        document.getElementById('mf-cipher').value = 'aes-256-gcm';
      }
      tlsChk.checked = false;
    } else if (type === 'socks5' || type === 'http') {
      lblAuth.textContent = '密码（可选）';
      wrapCipherRow.classList.remove('hidden');
      wrapUser.classList.remove('hidden');
      tlsChk.checked = false;
    }
  }

  document.getElementById('mf-type').addEventListener('change', updateManualFormFieldVisibility);
  updateManualFormFieldVisibility();

  function buildProxyFromVisualForm() {
    const type = document.getElementById('mf-type').value;
    const name = document.getElementById('mf-name').value.trim();
    const server = document.getElementById('mf-server').value.trim();
    const port = Number(document.getElementById('mf-port').value);
    const authMain = document.getElementById('mf-auth-main').value.trim();
    const cipher = document.getElementById('mf-cipher').value;
    const username = document.getElementById('mf-username').value.trim();
    const alterId = Number(document.getElementById('mf-alterid').value) || 0;
    const network = document.getElementById('mf-network').value;
    const sni = document.getElementById('mf-sni').value.trim();
    const fp = document.getElementById('mf-fp').value.trim();
    const path = document.getElementById('mf-path').value.trim();
    const host = document.getElementById('mf-host').value.trim();
    const flow = document.getElementById('mf-flow').value.trim();
    const pbk = document.getElementById('mf-pbk').value.trim();
    const sid = document.getElementById('mf-sid').value.trim();
    const alpnRaw = document.getElementById('mf-alpn').value.trim();
    const obfs = document.getElementById('mf-obfs').value.trim();
    const obfsPass = document.getElementById('mf-obfs-pass').value.trim();
    const tls = document.getElementById('mf-tls').checked;
    const skipCert = document.getElementById('mf-skip-cert').checked;
    const udp = document.getElementById('mf-udp').checked;

    const proxy = { name, type, server, port };
    if (type !== 'http' && type !== 'hysteria2') proxy.udp = udp;

    if (type === 'vless') {
      proxy.uuid = authMain;
      if (flow) proxy.flow = flow;
      if (tls || pbk) proxy.tls = true;
      if (sni) proxy.servername = sni;
    } else if (type === 'vmess') {
      proxy.uuid = authMain;
      proxy.alterId = alterId;
      proxy.cipher = cipher || 'auto';
      if (tls) proxy.tls = true;
      if (sni) proxy.servername = sni;
    } else if (type === 'trojan') {
      proxy.password = authMain;
      if (sni) proxy.sni = sni;
    } else if (type === 'ss') {
      proxy.cipher = cipher || 'aes-256-gcm';
      proxy.password = authMain;
    } else if (type === 'hysteria2') {
      proxy.password = authMain;
      if (sni) proxy.sni = sni;
      if (obfs) {
        proxy.obfs = obfs;
        if (obfsPass) proxy['obfs-password'] = obfsPass;
      }
    } else if (type === 'socks5' || type === 'http') {
      if (username) proxy.username = username;
      if (authMain) proxy.password = authMain;
      if (tls) proxy.tls = true;
      if (sni) proxy.sni = sni;
    }

    if (skipCert) proxy['skip-cert-verify'] = true;
    if (fp) proxy['client-fingerprint'] = fp;
    if (alpnRaw) proxy.alpn = alpnRaw.split(',').map((x) => x.trim()).filter(Boolean);
    if (pbk && type === 'vless') {
      proxy.tls = true;
      proxy['reality-opts'] = { 'public-key': pbk, ...(sid ? { 'short-id': sid } : {}) };
      if (!proxy['client-fingerprint']) proxy['client-fingerprint'] = 'chrome';
    }
    if (['vless', 'vmess', 'trojan'].includes(type)) {
      if (network === 'ws') {
        proxy.network = 'ws';
        proxy['ws-opts'] = { path: path || '/', ...(host ? { headers: { Host: host } } : {}) };
      } else if (network === 'grpc') {
        proxy.network = 'grpc';
        proxy['grpc-opts'] = { 'grpc-service-name': path || '' };
      } else if (network === 'h2') {
        proxy.network = 'h2';
        proxy['h2-opts'] = { path: path || '/', ...(host ? { host: [host] } : {}) };
      }
    }
    return proxy;
  }

  function renderPreviewBox(boxEl, preview) {
    if (!preview || preview.count === 0) {
      boxEl.classList.add('hidden');
      return;
    }
    const protoCount = {};
    for (const n of preview.nodes || []) {
      const t = String(n.type || 'proxy').toUpperCase();
      protoCount[t] = (protoCount[t] || 0) + 1;
    }
    const summary = Object.entries(protoCount).map(([k, v]) => `${k}×${v}`).join(' · ');
    const chips = (preview.nodes || []).slice(0, 24).map(
      (n) => `<span class="preview-chip">${escapeHtml(n.type.toUpperCase())} · ${escapeHtml(n.name)}</span>`
    ).join('');
    boxEl.innerHTML = `
      <div><strong>✅ 自动识别格式 (${escapeHtml(preview.format)})：共解析出 ${preview.count} 个节点</strong>（${escapeHtml(summary)}）</div>
      <div class="preview-chips">${chips}${preview.count > 24 ? `<span class="preview-chip">+ 其余 ${preview.count - 24} 个…</span>` : ''}</div>
    `;
    boxEl.classList.remove('hidden');
  }

  // Live preview on paste/type
  const elPasteInput = document.getElementById('paste-nodes-input');
  const elPastePreview = document.getElementById('paste-preview-box');
  elPasteInput.addEventListener('input', () => {
    if (pasteDebounceTimer) clearTimeout(pasteDebounceTimer);
    const val = elPasteInput.value.trim();
    if (!val) {
      elPastePreview.classList.add('hidden');
      return;
    }
    pasteDebounceTimer = setTimeout(async () => {
      try {
        const res = await apiFetch('/api/manual/preview', { rawText: val });
        renderPreviewBox(elPastePreview, res);
      } catch {}
    }, 260);
  });

  document.getElementById('btn-paste-clear').addEventListener('click', () => {
    elPasteInput.value = '';
    elPastePreview.classList.add('hidden');
  });

  document.getElementById('btn-paste-import').addEventListener('click', async () => {
    const rawText = elPasteInput.value.trim();
    if (!rawText) return showToast('请先粘贴分享链接或 YAML 内容', true);
    const btn = document.getElementById('btn-paste-import');
    btn.disabled = true;
    try {
      const r = await apiFetch('/api/manual/add', {
        rawText,
        verifiedCompliant: document.getElementById('paste-verified-compliant').checked,
      });
      applyFullState(r.state);
      elPasteInput.value = '';
      elPastePreview.classList.add('hidden');
      showToast(`已导入 ${r.addedCount} 个手动节点并热重载${r.blockedCount ? `（拦截 ${r.blockedCount} 个受限词节点）` : ''}`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  // Visual form submit
  document.getElementById('man-tab-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const proxy = buildProxyFromVisualForm();
      const r = await apiFetch('/api/manual/add', {
        proxy,
        verifiedCompliant: document.getElementById('mf-verified-compliant').checked,
      });
      applyFullState(r.state);
      ev.target.reset();
      updateManualFormFieldVisibility();
      showToast(`已添加手动节点「${proxy.name}」并热重载生效！`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // File import
  const elFileInput = document.getElementById('file-import-input');
  const elFilePreview = document.getElementById('file-preview-box');
  const elBtnFileImport = document.getElementById('btn-file-import');
  elFileInput.addEventListener('change', () => {
    const file = elFileInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      pendingFileText = String(reader.result || '');
      try {
        const prev = await apiFetch('/api/manual/preview', { rawText: pendingFileText });
        renderPreviewBox(elFilePreview, prev);
        elBtnFileImport.disabled = prev.count === 0;
        if (prev.count === 0) showToast('该文件未能解析出有效代理节点', true);
      } catch (err) {
        showToast('解析文件失败: ' + err.message, true);
      }
    };
    reader.readAsText(file, 'utf-8');
  });

  elBtnFileImport.addEventListener('click', async () => {
    if (!pendingFileText) return;
    elBtnFileImport.disabled = true;
    try {
      const r = await apiFetch('/api/manual/add', {
        rawText: pendingFileText,
        verifiedCompliant: document.getElementById('file-verified-compliant').checked,
      });
      applyFullState(r.state);
      pendingFileText = '';
      elFileInput.value = '';
      elFilePreview.classList.add('hidden');
      showToast(`已从文件导入 ${r.addedCount} 个节点并热重载！`);
    } catch (err) {
      showToast(err.message, true);
      elBtnFileImport.disabled = false;
    }
  });

  // Export YAML / JSON
  document.getElementById('btn-export-yaml').addEventListener('click', async () => {
    try {
      const r = await apiFetch('/api/manual/export', { format: 'yaml' });
      if (!r.count) return showToast('当前没有可导出的手动节点', true);
      downloadTextFile('agy-manual-nodes.yaml', r.content);
      copyToClipboard(r.content, `已导出并复制 ${r.count} 个节点的 Clash YAML`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('btn-export-json').addEventListener('click', async () => {
    try {
      const r = await apiFetch('/api/manual/export', { format: 'json' });
      downloadTextFile('agy-proxy-backup.json', r.content);
      showToast('已下载 JSON 备份文件');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ==================== SLIDE-OVER MANUAL EDIT DRAWER ====================
  function openManualEditDrawer(manualId) {
    const item = (latestState?.manualNodes || []).find((m) => m.id === manualId);
    if (!item) return showToast('未找到该手动节点', true);
    editingManualItem = item;
    const p = item.proxy || {};

    elEditSubtitle.textContent = `${String(p.type || '').toUpperCase()} · ${p.server || ''}:${p.port || ''}`;
    elEditYamlArea.value = item.yaml || '';
    elEditBasicName.value = p.name || '';
    elEditBasicServer.value = p.server || '';
    elEditBasicPort.value = p.port || '';
    elEditBasicSecret.value = p.uuid || p.password || '';
    elEditBasicSni.value = p.servername || p.sni || '';
    elEditVerified.checked = Boolean(item.verifiedCompliant);
    elEditProbeRes.classList.add('hidden');

    switchEditTab('yaml');
    elEditBackdrop.classList.remove('hidden');
    elEditDrawer.classList.remove('hidden');
  }

  function closeManualEditDrawer() {
    editingManualItem = null;
    elEditBackdrop.classList.add('hidden');
    elEditDrawer.classList.add('hidden');
  }

  function switchEditTab(tab) {
    editTabMode = tab;
    document.getElementById('edit-tab-yaml').classList.toggle('hidden', tab !== 'yaml');
    document.getElementById('edit-tab-basic').classList.toggle('hidden', tab !== 'basic');
    for (const b of document.querySelectorAll('#edit-mode-tabs .mini-seg-btn')) {
      b.classList.toggle('active', b.dataset.editTab === tab);
    }
  }

  document.getElementById('edit-mode-tabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('.mini-seg-btn');
    if (b) switchEditTab(b.dataset.editTab);
  });
  document.getElementById('btn-close-edit').addEventListener('click', closeManualEditDrawer);
  document.getElementById('btn-edit-cancel').addEventListener('click', closeManualEditDrawer);
  elEditBackdrop.addEventListener('click', closeManualEditDrawer);

  document.getElementById('btn-edit-save').addEventListener('click', async () => {
    if (!editingManualItem) return;
    const btn = document.getElementById('btn-edit-save');
    btn.disabled = true;
    try {
      const payload = {
        id: editingManualItem.id,
        verifiedCompliant: elEditVerified.checked,
      };
      if (editTabMode === 'yaml') {
        payload.yamlText = elEditYamlArea.value;
      } else {
        const nextProxy = { ...(editingManualItem.proxy || {}) };
        nextProxy.name = elEditBasicName.value.trim();
        nextProxy.server = elEditBasicServer.value.trim();
        nextProxy.port = Number(elEditBasicPort.value);
        if (nextProxy.uuid !== undefined || ['vless', 'vmess', 'tuic'].includes(nextProxy.type)) {
          nextProxy.uuid = elEditBasicSecret.value.trim();
        } else {
          nextProxy.password = elEditBasicSecret.value.trim();
        }
        const sniVal = elEditBasicSni.value.trim();
        if (sniVal) {
          if (['vless', 'vmess'].includes(nextProxy.type)) nextProxy.servername = sniVal;
          else nextProxy.sni = sniVal;
        }
        payload.proxy = nextProxy;
      }
      const r = await apiFetch('/api/manual/update', payload);
      applyFullState(r.state);
      closeManualEditDrawer();
      showToast('节点修改已保存并热重载生效！');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btn-edit-probe').addEventListener('click', async () => {
    if (!editingManualItem) return;
    const btn = document.getElementById('btn-edit-probe');
    btn.disabled = true;
    elEditProbeRes.className = 'probe-result';
    elEditProbeRes.textContent = '正在通过隔离探测通道校验该节点真实出口…';
    elEditProbeRes.classList.remove('hidden');
    try {
      const r = await apiFetch('/api/probe-node-exit', {
        nodeName: editingManualItem.proxy?.name,
        manualId: editingManualItem.id,
      });
      elEditProbeRes.className = 'probe-result ' + (r.banned ? 'err' : 'ok');
      elEditProbeRes.textContent = r.banned
        ? `❌ 检测到受限地区出口：${r.loc} (${r.colo}) · IP ${r.ipMasked}`
        : `✅ 合规海外出口：${r.loc} (${r.colo}) · IP ${r.ipMasked} · ${r.rttMs}ms`;
      if (!r.banned) elEditVerified.checked = true;
    } catch (err) {
      elEditProbeRes.className = 'probe-result err';
      elEditProbeRes.textContent = '❌ 探测失败：' + err.message;
    } finally {
      btn.disabled = false;
    }
  });

  async function deleteManualNode(id, name) {
    try {
      const r = await apiFetch('/api/manual/delete', { id });
      applyFullState(r.state);
      showToast(`已删除手动节点「${name}」`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // ==================== EXTERNAL SOURCES & SUBSCRIPTIONS HANDLERS ====================
  function switchExtAddTab(tab) {
    document.getElementById('form-add-port').classList.toggle('hidden', tab !== 'port');
    document.getElementById('form-add-ext-app').classList.toggle('hidden', tab !== 'app');
    for (const b of document.querySelectorAll('#ext-add-mode-tabs .mini-seg-btn')) {
      b.classList.toggle('active', b.dataset.extTab === tab);
    }
  }

  document.getElementById('ext-add-mode-tabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('.mini-seg-btn');
    if (b) switchExtAddTab(b.dataset.extTab);
  });

  document.getElementById('manual-input-tabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('.mini-seg-btn');
    if (!b) return;
    const tab = b.dataset.manTab;
    for (const t of ['paste', 'form', 'file']) {
      document.getElementById(`man-tab-${t}`).classList.toggle('hidden', t !== tab);
    }
    for (const btn of document.querySelectorAll('#manual-input-tabs .mini-seg-btn')) {
      btn.classList.toggle('active', btn.dataset.manTab === tab);
    }
  });

  document.getElementById('btn-scan-clients').addEventListener('click', () => runClientScan(false));

  document.getElementById('btn-sync-all-sources').addEventListener('click', async () => {
    const btn = document.getElementById('btn-sync-all-sources');
    btn.disabled = true;
    showToast('正在同步所有已启用的外部软件与订阅…');
    try {
      const r = await apiFetch('/api/sources/sync', { id: 'ALL' });
      applyFullState(r.state);
      showToast('全部来源同步完成并已热重载！');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btn-test-port-only').addEventListener('click', async () => {
    const resBox = document.getElementById('port-probe-result');
    const port = Number(document.getElementById('port-num').value);
    if (!port) return showToast('请先填写端口号', true);
    resBox.className = 'probe-result';
    resBox.textContent = `正在探测 ${document.getElementById('port-host').value}:${port} 的真实出口…`;
    resBox.classList.remove('hidden');
    try {
      const r = await apiFetch('/api/probe-node-exit', {
        protocol: document.getElementById('port-protocol').value,
        host: document.getElementById('port-host').value.trim() || '127.0.0.1',
        port,
        username: document.getElementById('port-user').value.trim(),
        password: document.getElementById('port-pass').value,
      });
      resBox.className = 'probe-result ' + (r.banned ? 'err' : 'ok');
      resBox.textContent = r.banned
        ? `❌ 拦截警告：该端口当前出口为受限地区 ${r.loc} (${r.ipMasked})，请先在外部软件切换至海外全局节点！`
        : `✅ 合规海外出口通过：${r.loc} (${r.colo}) · IP ${r.ipMasked} · 往返 ${r.rttMs}ms`;
    } catch (err) {
      resBox.className = 'probe-result err';
      resBox.textContent = '❌ 探测失败：' + err.message;
    }
  });

  document.getElementById('form-add-port').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = document.getElementById('btn-submit-port');
    const resBox = document.getElementById('port-probe-result');
    btn.disabled = true;
    resBox.className = 'probe-result';
    resBox.textContent = '正在执行防泄漏真实出口校验并接入…';
    resBox.classList.remove('hidden');
    try {
      const r = await apiFetch('/api/sources/add', {
        category: 'local_port',
        name: document.getElementById('port-name').value.trim(),
        protocol: document.getElementById('port-protocol').value,
        host: document.getElementById('port-host').value.trim() || '127.0.0.1',
        port: Number(document.getElementById('port-num').value),
        username: document.getElementById('port-user').value.trim(),
        password: document.getElementById('port-pass').value,
      });
      applyFullState(r.state);
      resBox.className = 'probe-result ok';
      resBox.textContent = `✅ 出口 ${r.exitCheck.loc} (${r.exitCheck.colo}) 合规通过，已作为端口通道接入！`;
      ev.target.reset();
      document.getElementById('port-host').value = '127.0.0.1';
      showToast('本地端口通道已接入并热重载');
    } catch (err) {
      resBox.className = 'probe-result err';
      resBox.textContent = '❌ ' + err.message;
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('form-add-ext-app').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = document.getElementById('btn-submit-ext-app');
    btn.disabled = true;
    try {
      const r = await apiFetch('/api/sources/add', {
        category: 'external_app',
        clientType: document.getElementById('ext-client-type').value,
        name: document.getElementById('ext-app-name').value.trim(),
        configPath: document.getElementById('ext-config-path').value.trim(),
      });
      applyFullState(r.state);
      ev.target.reset();
      showToast(`已成功解析并接入 ${r.syncedCount} 个节点！`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('form-add-sub').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = document.getElementById('btn-submit-sub');
    btn.disabled = true;
    showToast('正在拉取并解析远程订阅…');
    try {
      const r = await apiFetch('/api/sources/add', {
        category: 'subscription',
        name: document.getElementById('sub-name').value.trim(),
        url: document.getElementById('sub-url').value.trim(),
        autoRefreshHours: Number(document.getElementById('sub-refresh-hours').value) || 0,
        allowDirect: document.getElementById('sub-allow-direct').checked,
      });
      applyFullState(r.state);
      ev.target.reset();
      showToast(`订阅添加成功：解析出 ${r.syncedCount} 个节点并已热重载！`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btn-set-core-path').addEventListener('click', async () => {
    const exePath = document.getElementById('core-exe-input').value.trim();
    if (!exePath) return showToast('请输入 mihomo.exe 完整路径', true);
    try {
      const r = await apiFetch('/api/core/set-path', { exePath });
      applyFullState(r.state);
      showToast('已更新内置 Mihomo 内核！');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ==================== DASHBOARD INTERACTIONS ====================
  function applyFullState(data) {
    if (!data || !data.ok) return;
    const wasRunning = latestState?.benchmark?.running;
    latestState = data;
    renderHeader(data);
    renderNodes(data);
    renderSourcesAndSubs(data);
    if (wasRunning && !data.benchmark?.running) {
      showToast('全部节点真实响应耗时实测完成！');
    }
  }

  function schedulePoll(fast) {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(refreshState, fast ? 1100 : 3500);
  }

  async function refreshState() {
    try {
      const data = await apiFetch('/api/state');
      applyFullState(data);
      schedulePoll(Boolean(data.benchmark?.running));
      return;
    } catch (err) {
      console.error('Failed to load state:', err);
    }
    schedulePoll(false);
  }

  async function selectTarget(target) {
    try {
      showToast('正在切换至: ' + target + ' …');
      const data = await apiFetch('/api/select', { target });
      applyFullState(data);
      showToast('已切换生效 → ' + (data.effectiveExitNode || target));
    } catch (err) {
      showToast(err.message, true);
    }
  }

  elModeAutoFast.addEventListener('click', () => {
    const tested = (latestState?.nodes || []).filter((n) => n.delay > 0).sort((a, b) => a.delay - b.delay);
    if (tested.length >= 2) {
      const bestAny = tested[0];
      const bestTcp = tested.find((n) => !/hy2/i.test(n.name) && n.type.toLowerCase() !== 'hysteria2');
      const pick = bestTcp && bestTcp.delay <= bestAny.delay + 450 ? bestTcp : bestAny;
      selectTarget(pick.name);
    } else {
      selectTarget(latestState?.groups?.autoFast || '⚡AGY极速主力');
    }
  });

  elModeAutoFailover.addEventListener('click', () => {
    selectTarget(latestState?.groups?.autoFailover || '🛡️自动故障转移');
  });

  elChkForceInternal.addEventListener('change', async () => {
    const policy = elChkForceInternal.checked ? 'internal' : 'auto';
    elChkForceInternal.disabled = true;
    showToast(policy === 'internal' ? '正在切换为强制独立多源内核…' : '已开启外部 Clash 系全局协同…');
    try {
      const data = await apiFetch('/api/channel-policy', { policy });
      applyFullState(data);
      showToast('通道策略已生效');
    } catch (err) {
      showToast('切换策略失败: ' + err.message, true);
    } finally {
      elChkForceInternal.disabled = false;
    }
  });

  elBtnTestAll.addEventListener('click', async () => {
    elBtnTestAll.disabled = true;
    elBtnTestAll.textContent = '启动实测…';
    try {
      const data = await apiFetch('/api/test-delays', {});
      applyFullState(data);
      schedulePoll(true);
    } catch (err) {
      showToast('启动测速失败: ' + err.message, true);
      elBtnTestAll.disabled = false;
    }
  });

  elBtnVerifyExit.addEventListener('click', async () => {
    elBtnVerifyExit.disabled = true;
    elBtnVerifyExit.textContent = '校验中…';
    try {
      const data = await apiFetch('/api/check-exit', {});
      elTraceBanner.textContent = `真实出口校验通过：地区 ${data.loc} (${data.colo} 机房) · IP ${data.ipMasked || '已隐藏'} · ${data.tls} · 往返 ${data.rttMs} ms`;
      elTraceBanner.classList.remove('hidden');
    } catch (err) {
      showToast('出口校验失败: ' + err.message, true);
    } finally {
      elBtnVerifyExit.disabled = false;
      elBtnVerifyExit.textContent = '校验出口';
    }
  });

  document.getElementById('source-cat-filters').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.cat-tab');
    if (!btn) return;
    activeSourceCat = btn.dataset.cat || 'ALL';
    for (const b of document.querySelectorAll('#source-cat-filters .cat-tab')) {
      b.classList.toggle('active', b === btn);
    }
    if (latestState) renderNodes(latestState);
  });

  document.getElementById('region-filters').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.pill');
    if (!btn) return;
    activeRegionFilter = btn.dataset.region || 'ALL';
    for (const p of document.querySelectorAll('#region-filters .pill')) {
      p.classList.toggle('active', p === btn);
    }
    if (latestState) renderNodes(latestState);
  });

  elSearchInput.addEventListener('input', () => {
    searchQuery = elSearchInput.value.trim();
    if (latestState) renderNodes(latestState);
  });

  elBtnSortMode.addEventListener('click', () => {
    sortMode = sortMode === 'delay' ? 'default' : 'delay';
    elBtnSortMode.textContent = sortMode === 'delay' ? '排序: 真实耗时 ↑' : '排序: 默认顺序';
    if (latestState) renderNodes(latestState);
  });

  // ==================== INIT ====================
  applyLayoutAndNav();
  refreshState().then(() => {
    if (latestState && Array.isArray(latestState.nodes)) {
      const testedCount = latestState.nodes.filter((n) => n.delay > 0).length;
      if (latestState.nodes.length > 0 && testedCount < 3 && !latestState.benchmark?.running) {
        elBtnTestAll.click();
      }
    }
  });
})();
