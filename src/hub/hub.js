let appState = null;
let selectedShipId = null;
let dockFilter = 'all';
let dockSearch = '';
let dockFaction = 'all';
let dockShipType = 'all';
let dockRarity = 'all';
let dockSort = 'rarity';
let dockPage = 1;
const DOCK_PAGE_SIZE = 60;

let supplyType = 'all';
let supplyLoadedOnce = false;
let supplyPage = 1;
let supplyTotal = 0;
let supplyLoading = false;
const SUPPLY_PAGE_SIZE = 60;
let activeShopTab = 'dorm'; // 'dorm' | 'skins'
let dormCountdownTimer = null;
let dormBaseSec = 0;
let dormBaseAt = 0;
let toastTimer = null;
let settingsDirty = false;

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
  );
}

const HULL_CODE = {
  驱逐: 'DD',
  导驱: 'DDG',
  轻巡: 'CL',
  重巡: 'CA',
  超巡: 'CB',
  战巡: 'BC',
  战列: 'BB',
  航战: 'BBV',
  轻航: 'CVL',
  航母: 'CV',
  潜艇: 'SS',
  潜母: 'SSV',
  维修: 'AR',
  重炮: 'BM',
  运输: 'AE',
  风帆: 'IX',
};

const HULL_CATEGORY = {
  驱逐: '驱逐',
  导驱: '驱逐',
  轻巡: '轻巡',
  重巡: '重巡',
  超巡: '重巡',
  战巡: '战列',
  战列: '战列',
  航战: '战列',
  轻航: '航母',
  航母: '航母',
  潜艇: '潜艇',
  潜母: '潜艇',
};

function showToast(msg, ms = 3200) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function switchShopSubTab(sub) {
  activeShopTab = sub === 'skins' ? 'skins' : 'dorm';
  document.querySelectorAll('#shop-subtabs .filter-chip').forEach((b) => {
    b.classList.toggle('active', b.dataset.shopTab === activeShopTab);
  });
  document.getElementById('shop-pane-dorm')?.classList.toggle('hidden', activeShopTab !== 'dorm');
  document.getElementById('shop-pane-skins')?.classList.toggle('hidden', activeShopTab !== 'skins');
  document.getElementById('skin-shop-header-actions')?.classList.toggle('hidden', activeShopTab !== 'skins');
  document.getElementById('supply-count')?.classList.toggle('hidden', activeShopTab !== 'skins');
  if (activeShopTab === 'skins' && !supplyLoadedOnce) {
    supplyLoadedOnce = true;
    doSupplySearch();
  }
}

document.getElementById('shop-subtabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-chip[data-shop-tab]');
  if (!btn) return;
  switchShopSubTab(btn.dataset.shopTab);
});

function switchTab(tab) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-view').forEach((v) => {
    v.classList.toggle('active', v.id === `tab-${tab}`);
  });
  if (tab === 'supply') {
    switchShopSubTab(activeShopTab);
    renderDormShop();
  } else if (tab === 'tasks') {
    renderTasks();
  }
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// 通用分页栏渲染（每页 60 项，支持首页/上下页/智能页码/末页/跳页）
function renderPagination(containerEl, { page, total, pageSize = 60, unit = '项', onPageChange }) {
  if (!containerEl) return;
  const totalPages = Math.max(1, Math.ceil((Number(total) || 0) / pageSize));
  const curPage = Math.max(1, Math.min(page, totalPages));

  if ((Number(total) || 0) <= 0) {
    containerEl.classList.add('hidden');
    containerEl.innerHTML = '';
    return;
  }

  containerEl.classList.remove('hidden');
  containerEl.innerHTML = '';

  const makeBtn = (label, target, disabled = false, active = false) => {
    const btn = document.createElement('button');
    btn.className = `page-btn${active ? ' active' : ''}`;
    btn.textContent = label;
    btn.disabled = disabled;
    if (!disabled && !active) {
      btn.onclick = () => onPageChange(target);
    }
    return btn;
  };

  containerEl.appendChild(makeBtn('首页', 1, curPage <= 1));
  containerEl.appendChild(makeBtn('上一页', curPage - 1, curPage <= 1));

  // 智能页码窗口：首尾页 + 当前页前后各 2 页
  const nums = new Set([1, totalPages]);
  for (let p = curPage - 2; p <= curPage + 2; p++) {
    if (p >= 1 && p <= totalPages) nums.add(p);
  }
  const sorted = [...nums].sort((a, b) => a - b);
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) {
      const ell = document.createElement('span');
      ell.className = 'page-ellipsis';
      ell.textContent = '…';
      containerEl.appendChild(ell);
    }
    containerEl.appendChild(makeBtn(String(p), p, false, p === curPage));
    prev = p;
  }

  containerEl.appendChild(makeBtn('下一页', curPage + 1, curPage >= totalPages));
  containerEl.appendChild(makeBtn('末页', totalPages, curPage >= totalPages));

  const info = document.createElement('span');
  info.className = 'page-info';
  info.textContent = `第 ${curPage} / ${totalPages} 页 · 共 ${total} ${unit}`;
  containerEl.appendChild(info);

  if (totalPages > 1) {
    const jump = document.createElement('span');
    jump.className = 'page-jump';
    jump.innerHTML = '跳至 ';
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = '1';
    inp.max = String(totalPages);
    inp.value = String(curPage);
    inp.title = '输入页码后按回车跳转';
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const next = Math.max(1, Math.min(totalPages, parseInt(inp.value, 10) || curPage));
        onPageChange(next);
      }
    });
    jump.appendChild(inp);
    const tail = document.createElement('span');
    tail.textContent = ' 页';
    jump.appendChild(tail);
    containerEl.appendChild(jump);
  }
}

// 船坞筛选绑定
document.getElementById('dock-filter-bar').addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-chip[data-filter]');
  if (!btn) return;
  dockFilter = btn.dataset.filter;
  dockPage = 1;
  document.querySelectorAll('#dock-filter-bar .filter-chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.filter === dockFilter);
  });
  renderDock();
});
document.getElementById('dock-search').addEventListener('input', (e) => {
  dockSearch = (e.target.value || '').trim().toLowerCase();
  dockPage = 1;
  renderDock();
});
document.getElementById('dock-faction').addEventListener('change', (e) => {
  dockFaction = e.target.value;
  dockPage = 1;
  renderDock();
});
document.getElementById('dock-shiptype').addEventListener('change', (e) => {
  dockShipType = e.target.value;
  dockPage = 1;
  renderDock();
});
document.getElementById('dock-rarity').addEventListener('change', (e) => {
  dockRarity = e.target.value;
  dockPage = 1;
  renderDock();
});
document.getElementById('dock-sort').addEventListener('change', (e) => {
  dockSort = e.target.value;
  dockPage = 1;
  renderDock();
});
document.getElementById('dock-reset-filter').addEventListener('click', () => {
  dockFilter = 'all';
  dockSearch = '';
  dockFaction = 'all';
  dockShipType = 'all';
  dockRarity = 'all';
  dockSort = 'rarity';
  dockPage = 1;
  document.getElementById('dock-search').value = '';
  document.getElementById('dock-faction').value = 'all';
  document.getElementById('dock-shiptype').value = 'all';
  document.getElementById('dock-rarity').value = 'all';
  document.getElementById('dock-sort').value = 'rarity';
  document.querySelectorAll('#dock-filter-bar .filter-chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.filter === 'all');
  });
  renderDock();
});

// 换装商城筛选绑定
document.getElementById('supply-type-bar').addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-chip[data-type]');
  if (!btn) return;
  supplyType = btn.dataset.type;
  document.querySelectorAll('#supply-type-bar .filter-chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.type === supplyType);
  });
  doSupplySearch(1);
});
['supply-faction', 'supply-shiptype', 'supply-rarity', 'supply-sort'].forEach((id) => {
  document.getElementById(id).addEventListener('change', () => doSupplySearch(1));
});
document.getElementById('supply-reset-filter').addEventListener('click', () => {
  supplyType = 'all';
  document.getElementById('supply-query').value = '';
  document.getElementById('supply-faction').value = 'all';
  document.getElementById('supply-shiptype').value = 'all';
  document.getElementById('supply-rarity').value = 'all';
  document.getElementById('supply-sort').value = 'rarity';
  document.querySelectorAll('#supply-type-bar .filter-chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.type === 'all');
  });
  doSupplySearch(1);
});

function isSafeCover(url) {
  return !!url && !url.includes('changmen_6.png') && !url.includes('texture_00.png');
}

function getSkinOrderKey(skin) {
  const sid = String(skin?.voiceSkinId || '').trim();
  if (/^\d+$/.test(sid)) return Number(sid);
  const id = String(skin?.id || '');
  const name = String(skin?.name || '');
  if (/default/i.test(id) || name.includes('默认')) return 0;
  const tailMatch = id.match(/(\d+)$/);
  if (tailMatch) return 1000000 + Number(tailMatch[1]);
  return 99999999;
}

function sortShipSkins(ship) {
  const skins = Array.isArray(ship?.skins) ? ship.skins : [];
  if (!skins.length) return [];
  const preferredId = ship.preferredSkinId || '';
  const typeRank = { live2d: 0, spine: 1, static: 2 };
  return skins.slice().sort((a, b) => {
    const aPref = preferredId && a.id === preferredId ? 0 : 1;
    const bPref = preferredId && b.id === preferredId ? 0 : 1;
    if (aPref !== bPref) return aPref - bPref;
    const oa = getSkinOrderKey(a);
    const ob = getSkinOrderKey(b);
    if (oa !== ob) return oa - ob;
    const ta = typeRank[a.type] ?? 3;
    const tb = typeRank[b.type] ?? 3;
    if (ta !== tb) return ta - tb;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function pickShipCover(ship) {
  const ordered = sortShipSkins(ship);
  if (!ordered.length) return '';
  if (ship.preferredSkinId && ordered[0].id === ship.preferredSkinId) {
    const firstCover = isSafeCover(ordered[0].previewUrl)
      ? ordered[0].previewUrl
      : ordered[0].chibiUrl || '';
    if (firstCover) return firstCover;
  }
  const anyCover = ordered.find((sk) => isSafeCover(sk.previewUrl))?.previewUrl;
  if (anyCover) return anyCover;
  return ordered.find((sk) => sk.chibiUrl)?.chibiUrl || '';
}

function shortTypeBadge(type) {
  if (type === 'live2d') return 'L2D';
  if (type === 'spine') return 'SPINE';
  return '原画';
}

function rarityClass(rarity) {
  if (['UR', 'SSR', 'SR', 'R', 'N'].includes(rarity)) return `rarity-${rarity}`;
  return 'rarity-SR';
}

let hubOathAudio = null;
let hubOathTimer = null;

function showHubOathBanner(ship, voice) {
  if (!voice) return;
  const text = voice.text || '今后也要一直陪在我身边哦，指挥官。';
  const fallbackMs = Math.max(6500, Math.min(18000, text.length * 160 + 2200));

  let el = document.getElementById('hub-oath-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'hub-oath-banner';
    el.className = 'hub-oath-banner';
    document.body.appendChild(el);
  }
  const cover = pickShipCover(ship);
  const safeShipName = escapeHtml(ship?.name || '');
  el.innerHTML = `
    <div class="hub-oath-avatar">${cover ? `<img src="${escapeHtml(cover)}" alt="${safeShipName}" />` : '💍'}</div>
    <div class="hub-oath-content">
      <div class="hub-oath-name">💍 ${safeShipName} · 誓约</div>
      <div class="hub-oath-text">${escapeHtml(text)}</div>
    </div>
    <button type="button" class="hub-oath-close" title="关闭">✕</button>
  `;
  const closeBtn = el.querySelector('.hub-oath-close');
  const hide = () => el.classList.add('hidden');
  if (closeBtn) closeBtn.onclick = hide;
  el.classList.remove('hidden');
  clearTimeout(hubOathTimer);

  let audioStarted = false;
  if (voice.audioUrl && !appState?.window?.muteVoice) {
    try {
      if (hubOathAudio) {
        hubOathAudio.pause();
        hubOathAudio.src = '';
      }
      const vol = typeof appState?.window?.voiceVolume === 'number' ? appState.window.voiceVolume : 0.8;
      if (vol > 0) {
        const audio = new Audio(voice.audioUrl);
        audio.volume = Math.max(0, Math.min(1, vol));
        hubOathAudio = audio;
        let finished = false;
        const scheduleHide = (ms) => {
          if (finished || hubOathAudio !== audio) return;
          finished = true;
          clearTimeout(hubOathTimer);
          hubOathTimer = setTimeout(hide, ms);
        };
        audio.addEventListener('ended', () => scheduleHide(1500));
        audio.addEventListener('error', () => scheduleHide(fallbackMs));
        audio.play().catch(() => scheduleHide(fallbackMs));
        audioStarted = true;
      }
    } catch {}
  }

  if (!audioStarted) {
    hubOathTimer = setTimeout(hide, fallbackMs);
  }
}

function renderDock() {
  const grid = document.getElementById('dock-ship-grid');
  const drawer = document.getElementById('dock-skin-drawer');
  const countEl = document.getElementById('dock-count');
  const allShips = appState?.ships || [];

  const filtered = allShips.filter((ship) => {
    const matchType =
      dockFilter === 'all' || ship.skins.some((sk) => sk.type === dockFilter);
    const matchFaction = dockFaction === 'all' || (ship.faction || '其他') === dockFaction;
    const cat = HULL_CATEGORY[ship.shipType] || '其他';
    const matchHull =
      dockShipType === 'all' || ship.shipType === dockShipType || cat === dockShipType;
    const matchRarity = dockRarity === 'all' || (ship.rarity || 'SR') === dockRarity;
    const hay = `${ship.name || ''} ${ship.enName || ''} ${ship.faction || ''} ${ship.shipType || ''}`.toLowerCase();
    const matchQuery = !dockSearch || hay.includes(dockSearch);
    return matchType && matchFaction && matchHull && matchRarity && matchQuery;
  });

  const rarScore = { UR: 6, SSR: 5, SR: 4, R: 3, N: 2 };
  const shipTypeOrder = (s) => {
    const ts = s.skins.map((sk) => sk.type);
    if (ts.includes('live2d')) return 3;
    if (ts.includes('spine')) return 2;
    return 1;
  };
  filtered.sort((a, b) => {
    if (dockSort === 'type') {
      const td = shipTypeOrder(b) - shipTypeOrder(a);
      if (td !== 0) return td;
      const rd = (rarScore[b.rarity] || 0) - (rarScore[a.rarity] || 0);
      if (rd !== 0) return rd;
    } else if (dockSort === 'name') {
      return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    } else {
      const rd = (rarScore[b.rarity] || 0) - (rarScore[a.rarity] || 0);
      if (rd !== 0) return rd;
      const td = shipTypeOrder(b) - shipTypeOrder(a);
      if (td !== 0) return td;
    }
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
  });

  countEl.textContent = `${filtered.length} 舰`;
  grid.innerHTML = '';

  const pagerEl = document.getElementById('dock-pagination');
  if (!filtered.length) {
    grid.innerHTML = '<div class="drawer-empty">暂无匹配舰娘</div>';
    renderPagination(pagerEl, { page: 1, total: 0, pageSize: DOCK_PAGE_SIZE, unit: '舰', onPageChange: () => {} });
    if (!allShips.length) {
      drawer.innerHTML = '<div class="drawer-empty">暂无舰娘</div>';
    }
    return;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / DOCK_PAGE_SIZE));
  dockPage = Math.max(1, Math.min(dockPage, totalPages));
  const pageItems = filtered.slice((dockPage - 1) * DOCK_PAGE_SIZE, dockPage * DOCK_PAGE_SIZE);

  if (!selectedShipId || !filtered.some((s) => s.id === selectedShipId)) {
    selectedShipId = filtered.find((s) => s.id === appState.active?.ship?.id)?.id || filtered[0].id;
  }

  pageItems.forEach((ship, cardIdx) => {
    const card = document.createElement('div');
    const types = [...new Set(ship.skins.map((sk) => sk.type))];
    const rar = ship.rarity || (types.includes('live2d') || types.includes('spine') ? 'SSR' : 'SR');
    const hull = HULL_CODE[ship.shipType] || ship.shipType || 'SHIP';
    card.className = `ship-card ${rarityClass(rar)} ${ship.oath ? 'oath-card' : ''} ${ship.id === selectedShipId ? 'selected' : ''}`;
    card.dataset.shipId = ship.id;
    const preview = pickShipCover(ship);
    const safeName = escapeHtml(ship.name);
    const safeHull = escapeHtml(hull);
    const gradId = `oath-heart-g-${dockPage}-${cardIdx}`;
    card.innerHTML = `
      <div class="ship-thumb">
        ${preview ? `<img src="${escapeHtml(preview)}" alt="${safeName}" />` : `<div class="supply-placeholder">${safeName}</div>`}
      </div>
      <div class="card-corner-tl">
        <span class="hull-pill">${safeHull}</span>
      </div>
      ${ship.oath ? `
      <svg class="oath-frame-svg" viewBox="0 0 140 196" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffdce8"/>
            <stop offset="100%" stop-color="#ffa9c6"/>
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="140" height="5" fill="rgba(255,232,240,0.88)"/>
        <path d="M50 2 C58 2 62 11 70 13 C78 11 82 2 90 2 L82 10 L74 6 L70 15 L66 6 L58 10 Z" fill="#f7f9fc" stroke="#d4d9e2" stroke-width="0.9"/>
        <circle cx="70" cy="7" r="2.5" fill="#ffd9e8" stroke="#fff" stroke-width="0.8"/>
        <path d="M1 118 L5 128 L4 172 L1 180 L1 195 L26 195 L18 189 L6 189 L6 134 Z" fill="#f6f8fc" stroke="#cfd6e2" stroke-width="0.8"/>
        <path d="M139 118 L135 128 L136 172 L139 180 L139 195 L114 195 L122 189 L134 189 L134 134 Z" fill="#f6f8fc" stroke="#cfd6e2" stroke-width="0.8"/>
        <rect x="0" y="190" width="140" height="6" fill="rgba(248,244,248,0.92)"/>
        <path d="M23 190 Q35 181 45 190 L95 190 Q105 181 117 190 Z" fill="#f7f9fc" stroke="#d2d8e4" stroke-width="0.8"/>
        <path d="M11 188 C3 182 3 174 8 174 C10.4 174 11 176.2 11 177.2 C11 176.2 11.6 174 14 174 C19 174 19 182 11 188 Z" fill="url(#${gradId})" stroke="#ffffff" stroke-width="1.3"/>
        <path d="M129 188 C121 182 121 174 126 174 C128.4 174 129 176.2 129 177.2 C129 176.2 129.6 174 132 174 C137 174 137 182 129 188 Z" fill="url(#${gradId})" stroke="#ffffff" stroke-width="1.3"/>
      </svg>` : ''}
      <div class="ship-nameplate">
        <div class="ship-name">${safeName}</div>
      </div>
    `;
    card.onclick = () => {
      if (selectedShipId === ship.id) return;
      selectedShipId = ship.id;
      grid.querySelectorAll('.ship-card.selected').forEach((el) => el.classList.remove('selected'));
      card.classList.add('selected');
      renderDockDrawer();
    };
    grid.appendChild(card);
  });

  renderPagination(pagerEl, {
    page: dockPage,
    total: filtered.length,
    pageSize: DOCK_PAGE_SIZE,
    unit: '舰',
    onPageChange: (nextPage) => {
      dockPage = nextPage;
      renderDock();
      grid.scrollTop = 0;
    },
  });

  renderDockDrawer();
}

function renderDockDrawer() {
  const drawer = document.getElementById('dock-skin-drawer');
  const allShips = appState?.ships || [];
  const currentShip = allShips.find((s) => s.id === selectedShipId);
  if (!currentShip) return;

  const isOath = !!currentShip.oath;
  const affVal = Math.floor(Number(currentShip.affection ?? (isOath ? 100 : 50)));
  const affMax = isOath ? 200 : 100;
  const affTierLabel = currentShip.affectionTier?.label || (isOath ? '誓约' : '友好');
  const affPct = Math.max(0, Math.min(100, (affVal / affMax) * 100));
  const moodVal = Math.floor(Number(currentShip.mood ?? 100));
  const moodTierLabel = currentShip.moodTier?.label || '愉快惬意';
  const moodPct = Math.max(0, Math.min(100, (moodVal / 150) * 100));
  // 仅当亲密度满 100（或已誓约）才显示誓约按钮
  const canShowOathBtn = isOath || affVal >= 100;

  drawer.innerHTML = `
    <div class="drawer-header">
      <div>
        <div class="drawer-ship-title ${isOath ? 'oath-name' : ''}">${escapeHtml(currentShip.name)}</div>
        <div class="drawer-ship-sub">${escapeHtml(currentShip.faction || '未知')} · ${escapeHtml(currentShip.shipType || '其他')} · ${escapeHtml(currentShip.rarity || 'SR')}</div>
      </div>
      ${canShowOathBtn ? `<button type="button" class="btn-oath ${isOath ? 'active' : ''}" id="btn-toggle-oath">
        ${isOath ? '💍 已誓约' : '💍 誓约'}
      </button>` : ''}
    </div>
    <div class="drawer-stats-card">
      <div class="dstat-row">
        <div class="dstat-head">
          <span>亲密度 <span class="dstat-tier aff">${escapeHtml(affTierLabel)}</span></span>
          <span class="dstat-val">${affVal} / ${affMax}</span>
        </div>
        <div class="dstat-track"><div class="dstat-fill aff" style="width:${affPct.toFixed(1)}%"></div></div>
      </div>
      <div class="dstat-row">
        <div class="dstat-head">
          <span>心情值 <span class="dstat-tier mood">${escapeHtml(moodTierLabel)}</span></span>
          <span class="dstat-val">${moodVal} / 150</span>
        </div>
        <div class="dstat-track"><div class="dstat-fill mood" style="width:${moodPct.toFixed(1)}%"></div></div>
      </div>
    </div>
  `;
  const oathBtn = drawer.querySelector('#btn-toggle-oath');
  if (oathBtn) {
    oathBtn.onclick = async () => {
      const res = await window.desktopAzur.toggleShipOath({ shipId: currentShip.id });
      if (res && res.ok === false) {
        showToast(res.error || '当前暂不可誓约');
        return;
      }
      const nextOath = typeof res === 'object' ? !!res.oath : !!res;
      showToast(nextOath ? `💍 已与「${currentShip.name}」缔结誓约！` : `已解除「${currentShip.name}」的誓约标记`);
      if (nextOath && res && !res.playedOnPet && res.voice) {
        showHubOathBanner(currentShip, res.voice);
      }
    };
  }
  const activeKey = appState.active ? `${appState.active.ship.id}:${appState.active.skin.id}` : '';

  const orderedSkins = sortShipSkins(currentShip);
  const effectivePreferredId = currentShip.preferredSkinId || orderedSkins[0]?.id || '';

  for (const skin of orderedSkins) {
    const isActive = `${currentShip.id}:${skin.id}` === activeKey;
    const isEquipped = skin.id === effectivePreferredId;
    const thumbUrl = isSafeCover(skin.previewUrl) ? skin.previewUrl : skin.chibiUrl || '';
    const item = document.createElement('div');
    item.className = `skin-item ${isActive ? 'active' : ''} ${isEquipped ? 'equipped' : ''}`;
    const safeSkinName = escapeHtml(skin.name);
    item.innerHTML = `
      <div class="skin-mini-thumb">
        ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" alt="${safeSkinName}" />` : `<span>${shortTypeBadge(skin.type)}</span>`}
      </div>
      <div class="skin-item-body">
        <div class="skin-item-head">
          <span title="${safeSkinName}">${safeSkinName}</span>
          <span class="badge ${escapeHtml(skin.type)}">${shortTypeBadge(skin.type)}</span>
        </div>
        <div class="skin-item-actions"></div>
      </div>
    `;
    const actions = item.querySelector('.skin-item-actions');

    const btnUse = document.createElement('button');
    btnUse.className = 'btn-primary';
    btnUse.textContent = isActive ? '✅ 值班中' : '✨ 上桌';
    btnUse.onclick = async () => {
      await window.desktopAzur.activateSkin({ shipId: currentShip.id, skinId: skin.id });
      showToast(`已切换：${currentShip.name} · ${skin.name}`);
    };
    actions.appendChild(btnUse);

    const btnEquip = document.createElement('button');
    btnEquip.className = 'btn-secondary';
    btnEquip.textContent = isEquipped ? '👗 当前换装' : '👗 换装';
    btnEquip.disabled = isEquipped;
    btnEquip.onclick = async () => {
      await window.desktopAzur.setPreferredSkin({ shipId: currentShip.id, skinId: skin.id });
      showToast(`已换装为「${skin.name}」并置顶预览`);
    };
    actions.appendChild(btnEquip);

    const btnSec = document.createElement('button');
    btnSec.className = 'btn-secondary';
    btnSec.textContent = '🌟 入队';
    btnSec.onclick = async () => {
      const res = await window.desktopAzur.addSecretary({ shipId: currentShip.id, skinId: skin.id });
      if (res.ok) showToast('已加入秘书舰');
      else showToast(res.error || '添加失败');
    };
    actions.appendChild(btnSec);

    const btnDel = document.createElement('button');
    btnDel.className = 'btn-danger';
    btnDel.textContent = '删除';
    btnDel.onclick = async () => {
      await window.desktopAzur.deleteSkin({ shipId: currentShip.id, skinId: skin.id });
      showToast('已移除');
    };
    actions.appendChild(btnDel);

    const btnChibiSpine = document.createElement('button');
    btnChibiSpine.className = 'btn-secondary';
    btnChibiSpine.textContent = skin.chibiSpineEntryUrl ? '🐣 动态Q版' : '🐣 Q版Spine';
    btnChibiSpine.title = '导入本地高清 SD Spine 文件夹（含 .skel / .atlas / .png）';
    btnChibiSpine.onclick = async () => {
      const res = await window.desktopAzur.importChibiSpine({ shipId: currentShip.id, skinId: skin.id });
      if (res?.ok) showToast('已绑定高清动态 SD Spine！');
      else if (!res?.canceled) showToast(res?.error || '导入失败');
    };
    actions.appendChild(btnChibiSpine);

    drawer.appendChild(item);
  }
}

let dragSlotFromIndex = -1;

function renderSecretaries() {
  const container = document.getElementById('secretary-slots');
  const slots = appState?.secretaries || [];
  const pool = Array.isArray(appState?.secretaryPool) ? appState.secretaryPool : [];
  const ships = appState?.ships || [];
  const activeIdx = appState?.active?.slotIndex ?? 0;
  container.innerHTML = '';

  for (let i = 0; i < 5; i++) {
    const slot = slots[i];
    const card = document.createElement('div');
    card.className = `slot-card ${slot && i === activeIdx ? 'active' : ''} ${!slot ? 'empty' : ''}`;
    card.dataset.slotIndex = String(i);

    if (!slot) {
      card.innerHTML = `
        <div class="slot-num">槽位 #${i + 1}</div>
        <div class="slot-sub">空闲<br/>船坞点击「入队」</div>
      `;
      container.appendChild(card);
      continue;
    }

    card.draggable = true;
    card.addEventListener('dragstart', (e) => {
      dragSlotFromIndex = i;
      card.classList.add('dragging');
      try { e.dataTransfer.setData('text/plain', String(i)); } catch {}
    });
    card.addEventListener('dragend', () => {
      dragSlotFromIndex = -1;
      card.classList.remove('dragging');
      container.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
    });
    card.addEventListener('dragover', (e) => {
      if (dragSlotFromIndex < 0 || dragSlotFromIndex === i) return;
      e.preventDefault();
      card.classList.add('drag-over');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
    card.addEventListener('drop', async (e) => {
      e.preventDefault();
      card.classList.remove('drag-over');
      const fromIdx = dragSlotFromIndex >= 0 ? dragSlotFromIndex : Number(e.dataTransfer?.getData('text/plain'));
      dragSlotFromIndex = -1;
      if (Number.isInteger(fromIdx) && fromIdx !== i && fromIdx < slots.length) {
        await window.desktopAzur.reorderSecretaries({ fromIndex: fromIdx, toIndex: i });
      }
    });

    const ship = ships.find((s) => s.id === slot.shipId);
    const skin = ship?.skins.find((sk) => sk.id === slot.skinId);
    const hull = HULL_CODE[ship?.shipType] || ship?.shipType || '';
    if (ship?.oath) card.classList.add('oath-slot');
    const thumbUrl = skin && isSafeCover(skin.previewUrl) ? skin.previewUrl : skin?.chibiUrl || '';
    const safeSlotShip = escapeHtml(ship?.name || slot.shipId);
    const safeSlotSkin = escapeHtml(skin?.name || slot.skinId);
    card.innerHTML = `
      <div class="slot-thumb" title="${safeSlotSkin}">
        ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" alt="${safeSlotShip}" />` : `<span>${safeSlotShip}</span>`}
        ${hull ? `<div class="card-corner-tl"><span class="hull-pill">${escapeHtml(hull)}</span></div>` : ''}
        <div class="slot-nameplate">${safeSlotShip}</div>
      </div>
    `;

    const row = document.createElement('div');
    row.className = 'slot-actions';

    const btnSel = document.createElement('button');
    btnSel.className = 'btn-primary';
    btnSel.style.flex = '1';
    btnSel.textContent = i === activeIdx ? '值班中' : '上场';
    btnSel.onclick = () => window.desktopAzur.selectSecretarySlot(i);
    row.appendChild(btnSel);

    const btnRm = document.createElement('button');
    btnRm.className = 'btn-danger';
    btnRm.textContent = '移除';
    btnRm.onclick = () => window.desktopAzur.removeSecretarySlot(i);
    row.appendChild(btnRm);

    card.appendChild(row);
    container.appendChild(card);
  }

  // 渲染随机秘书舰候选池
  const groupByShip = !!appState?.rotation?.groupByShip;
  const randomSkinPerShip = !!appState?.rotation?.randomSkinPerShip;
  const groupByShipEl = document.getElementById('pool-group-by-ship');
  const randomSkinEl = document.getElementById('pool-random-skin');
  const randomSkinWrapEl = document.getElementById('pool-random-skin-wrap');
  if (groupByShipEl) groupByShipEl.checked = groupByShip;
  if (randomSkinEl) randomSkinEl.checked = randomSkinPerShip;
  if (randomSkinWrapEl) randomSkinWrapEl.classList.toggle('hidden', !groupByShip);

  const poolCountEl = document.getElementById('pool-count');
  const poolGrid = document.getElementById('secretary-pool-grid');
  if (poolGrid) {
    poolGrid.innerHTML = '';
    if (groupByShip) {
      const selectedShipIds = new Set(pool.map((p) => p.shipId));
      if (poolCountEl) poolCountEl.textContent = `${selectedShipIds.size} 舰已选`;
      for (const ship of ships) {
        const ordered = sortShipSkins(ship);
        const primarySkin = ordered[0];
        const selected = selectedShipIds.has(ship.id);
        const thumb = pickShipCover(ship);
        const subText = randomSkinPerShip
          ? `共 ${ordered.length} 套 · 随机皮肤`
          : `${primarySkin?.name || '默认'}（共 ${ordered.length} 套）`;
        const chip = document.createElement('div');
        chip.className = `pool-chip ${selected ? 'selected' : ''}`;
        const safeShip = escapeHtml(ship.name);
        const safeSub = escapeHtml(subText);
        chip.innerHTML = `
          <div class="pool-chip-thumb">${thumb ? `<img src="${escapeHtml(thumb)}" alt="${safeShip}" loading="lazy" />` : escapeHtml(ship.name.slice(0, 2))}</div>
          <div class="pool-chip-info">
            <div class="pool-chip-name ${ship.oath ? 'oath-name' : ''}">${ship.oath ? '💍 ' : ''}${safeShip}</div>
            <div class="pool-chip-skin" title="${safeSub}">${safeSub}</div>
          </div>
          <span class="pool-chip-check">${selected ? '☑️' : '⬜'}</span>
        `;
        chip.onclick = () =>
          window.desktopAzur.toggleSecretaryPool({
            shipId: ship.id,
            skinId: primarySkin?.id || '',
            byShip: true,
          });
        poolGrid.appendChild(chip);
      }
    } else {
      const poolSet = new Set(pool.map((p) => `${p.shipId}:${p.skinId}`));
      if (poolCountEl) poolCountEl.textContent = `${pool.length} 已选`;
      for (const ship of ships) {
        for (const skin of sortShipSkins(ship)) {
          const key = `${ship.id}:${skin.id}`;
          const selected = poolSet.has(key);
          const thumb = isSafeCover(skin.previewUrl) ? skin.previewUrl : skin.chibiUrl || '';
          const chip = document.createElement('div');
          chip.className = `pool-chip ${selected ? 'selected' : ''}`;
          const safeShip = escapeHtml(ship.name);
          const safeSkin = escapeHtml(skin.name);
          chip.innerHTML = `
            <div class="pool-chip-thumb">${thumb ? `<img src="${escapeHtml(thumb)}" alt="${safeShip}" loading="lazy" />` : escapeHtml(ship.name.slice(0, 2))}</div>
            <div class="pool-chip-info">
              <div class="pool-chip-name ${ship.oath ? 'oath-name' : ''}">${ship.oath ? '💍 ' : ''}${safeShip}</div>
              <div class="pool-chip-skin">${safeSkin}</div>
            </div>
            <span class="pool-chip-check">${selected ? '☑️' : '⬜'}</span>
          `;
          chip.onclick = () => window.desktopAzur.toggleSecretaryPool({ shipId: ship.id, skinId: skin.id });
          poolGrid.appendChild(chip);
        }
      }
    }
  }

  document.getElementById('rot-enabled').checked = !!appState?.rotation?.enabled;
  document.getElementById('rot-interval').value = appState?.rotation?.intervalMinutes || 60;
  const randPoolEl = document.getElementById('rot-random-pool');
  if (randPoolEl) randPoolEl.checked = !!appState?.rotation?.randomFromPool;
}

function renderSettings(force = false) {
  if (settingsDirty && !force) return;
  document.getElementById('ai-base-url').value = appState?.ai?.baseUrl || '';
  document.getElementById('ai-api-key').value = appState?.ai?.apiKey || '';
  document.getElementById('ai-model').value = appState?.ai?.model || '';
  document.getElementById('ai-prompt').value = appState?.ai?.customPrompt || '';

  document.getElementById('win-chibi').checked = (appState?.window?.displayMode || 'chibi') === 'chibi';
  const scalePct = Math.round(
    Math.min(3.5, Math.max(0.35, Number(appState?.window?.scale) || 1.0)) * 100
  );
  document.getElementById('win-scale').value = String(scalePct);
  document.getElementById('win-scale-val').textContent = `${scalePct}%`;
  const volPct = Math.round(
    (typeof appState?.window?.voiceVolume === 'number' ? appState.window.voiceVolume : 0.8) * 100
  );
  document.getElementById('win-volume').value = String(volPct);
  document.getElementById('win-volume-val').textContent = `${volPct}%`;
  document.getElementById('win-mute').checked = !!appState?.window?.muteVoice;
  document.getElementById('win-hitzones').checked = !!appState?.window?.showHitZones;
  document.getElementById('win-ontop').checked = appState?.window?.alwaysOnTop !== false;
  document.getElementById('win-locked').checked = !!appState?.window?.isLocked;
  const openAtLoginEl = document.getElementById('win-open-at-login');
  if (openAtLoginEl) openAtLoginEl.checked = !!appState?.window?.openAtLogin;
  const autoHideFsEl = document.getElementById('win-autohide-fs');
  if (autoHideFsEl) autoHideFsEl.checked = !!appState?.window?.autoHideFullscreen;
  const preferDgpuEl = document.getElementById('win-prefer-dgpu');
  if (preferDgpuEl) preferDgpuEl.checked = !!appState?.window?.preferDiscreteGpu;
  const actAwareEl = document.getElementById('win-activity-aware');
  if (actAwareEl) actAwareEl.checked = appState?.window?.activityAware !== false;
  const mailNotifyEl = document.getElementById('win-mail-notify');
  if (mailNotifyEl) mailNotifyEl.checked = appState?.window?.mailNotify !== false;
  const targetFpsEl = document.getElementById('win-target-fps');
  if (targetFpsEl) targetFpsEl.value = String(appState?.window?.targetFPS ?? 0);
  const bubbleThemeEl = document.getElementById('win-bubble-theme');
  if (bubbleThemeEl) bubbleThemeEl.value = appState?.window?.bubbleTheme === 'dark' ? 'dark' : 'light';
}

function formatHms(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function getLiveDormSec() {
  if (!dormBaseSec) return 0;
  return Math.max(0, dormBaseSec - Math.floor((Date.now() - dormBaseAt) / 1000));
}

function ensureDormCountdownTimer() {
  if (dormCountdownTimer) return;
  dormCountdownTimer = setInterval(() => {
    const el = document.getElementById('dorm-supply-timer');
    if (el) el.textContent = formatHms(getLiveDormSec());
  }, 1000);
}

function renderDormShop() {
  const game = appState?.game;
  if (!game) return;
  const coinsEl = document.getElementById('shop-coins-val');
  if (coinsEl) coinsEl.textContent = Number(game.coins || 0).toLocaleString();

  const supply = Math.round(game.dorm?.supply || 0);
  const max = game.dorm?.max || 40000;
  dormBaseSec = Number(game.dorm?.remainingSec) || 0;
  dormBaseAt = Date.now();
  ensureDormCountdownTimer();

  const numEl = document.getElementById('dorm-supply-num');
  if (numEl) numEl.textContent = `${supply.toLocaleString()} / ${max.toLocaleString()}`;
  const timerEl = document.getElementById('dorm-supply-timer');
  if (timerEl) timerEl.textContent = formatHms(dormBaseSec);
  const fillEl = document.getElementById('dorm-supply-fill');
  if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, (supply / max) * 100)).toFixed(1)}%`;

  const buffsWrap = document.getElementById('dorm-buffs-wrap');
  if (buffsWrap) {
    const buffs = game.dorm?.activeBuffs || [];
    buffsWrap.innerHTML = buffs.length
      ? buffs
          .map(
            (b) =>
              `<span class="dorm-buff-chip"><img src="../assets/food/${escapeHtml(b.icon)}" alt="${escapeHtml(b.name)}" />亲密 +${b.buffPct}% · ${formatHms(b.remainingMs / 1000)}</span>`
          )
          .join('')
      : '<span style="font-size:11.5px;color:#64748b;">当前无食物加成</span>';
  }

  const grid = document.getElementById('dorm-food-grid');
  if (!grid) return;
  const inv = game.foodInventory || {};
  grid.innerHTML = '';
  for (const food of game.catalog || []) {
    const qty = Math.max(0, Math.floor(Number(inv[food.id]) || 0));
    const card = document.createElement('div');
    card.className = 'dorm-food-card';
    card.innerHTML = `
      <div class="df-top">
        <div class="df-icon-box rar-${escapeHtml(food.rarity)}">
          <img src="../assets/food/${escapeHtml(food.icon)}" alt="${escapeHtml(food.name)}" />
          <span class="df-qty-badge">${qty}</span>
        </div>
        <div class="df-info">
          <div class="df-name">${escapeHtml(food.name)}</div>
          <div class="df-supply">+${food.supply.toLocaleString()} · ${escapeHtml(food.durationText)}</div>
          <div class="df-desc">${escapeHtml(food.desc)}</div>
        </div>
      </div>
      <div class="df-actions">
        <button type="button" class="btn-primary btn-buy-food"><img src="../assets/food/coin.png" alt="" />${food.price}</button>
        <button type="button" class="btn-secondary btn-feed-food" ${qty <= 0 ? 'disabled' : ''}>添粮</button>
      </div>
    `;
    card.querySelector('.btn-buy-food').onclick = async () => {
      const res = await window.desktopAzur.gameBuyFood?.({ foodId: food.id, qty: 1 });
      if (res?.ok) showToast(`已购买 ${food.name} ×1`);
      else showToast(res?.error || '购买失败');
    };
    card.querySelector('.btn-feed-food').onclick = async () => {
      const activeShipId = appState?.active?.ship?.id || '';
      const res = await window.desktopAzur.gameFeedFood?.({ shipId: activeShipId, foodId: food.id });
      if (res?.ok) showToast(`已添粮 ${food.name}（+${food.supply.toLocaleString()}）`);
      else showToast(res?.error || '添粮失败');
    };
    grid.appendChild(card);
  }
}

function renderTaskList(containerEl, list) {
  if (!containerEl) return;
  containerEl.innerHTML = '';
  for (const t of list || []) {
    const pct = t.target > 0 ? Math.max(0, Math.min(100, (t.progress / t.target) * 100)) : 0;
    const card = document.createElement('div');
    card.className = `task-card ${t.claimable ? 'claimable' : ''} ${t.claimed ? 'claimed' : ''}`;
    const rewardPills = [];
    if (t.rewards?.coins > 0) {
      rewardPills.push(`<span class="task-reward-pill"><img src="../assets/food/coin.png" alt="物资" />${t.rewards.coins}</span>`);
    }
    for (const f of t.rewards?.foods || []) {
      rewardPills.push(`<span class="task-reward-pill"><img src="../assets/food/${escapeHtml(f.icon)}" alt="${escapeHtml(f.name)}" />×${f.qty}</span>`);
    }
    card.innerHTML = `
      <div class="task-main">
        <div class="task-title">${escapeHtml(t.title)}</div>
        <div class="task-desc">${escapeHtml(t.desc)}</div>
        <div class="task-prog-wrap">
          <div class="task-prog-track"><div class="task-prog-fill" style="width:${pct.toFixed(1)}%"></div></div>
          <span class="task-prog-text">${t.progress} / ${t.target}</span>
        </div>
      </div>
      <div class="task-rewards">${rewardPills.join('')}</div>
      <button type="button" class="${t.claimable ? 'btn-primary' : 'btn-secondary'}" ${t.claimable ? '' : 'disabled'}>
        ${t.claimed ? '已领取' : t.claimable ? '领取' : '进行中'}
      </button>
    `;
    const btn = card.querySelector('button');
    if (t.claimable) {
      btn.onclick = async () => {
        const res = await window.desktopAzur.gameClaimTask?.({ taskId: t.id });
        if (res?.ok) showToast(`已领取「${res.title}」奖励！`);
        else showToast(res?.error || '领取失败');
      };
    }
    containerEl.appendChild(card);
  }
}

function renderTasks() {
  const tasks = appState?.game?.tasks;
  if (!tasks) return;
  const count = Number(tasks.claimableCount) || 0;
  const navBadge = document.getElementById('nav-tasks-badge');
  if (navBadge) {
    navBadge.textContent = String(count);
    navBadge.classList.toggle('hidden', count <= 0);
  }
  const topBadge = document.getElementById('tasks-claimable-badge');
  if (topBadge) topBadge.textContent = `${count} 可领`;
  const claimAllBtn = document.getElementById('btn-claim-all-tasks');
  if (claimAllBtn) claimAllBtn.disabled = count <= 0;

  const dailyDateEl = document.getElementById('tasks-daily-date');
  if (dailyDateEl) dailyDateEl.textContent = tasks.dailyDate || '';
  const weeklyKeyEl = document.getElementById('tasks-weekly-key');
  if (weeklyKeyEl) weeklyKeyEl.textContent = tasks.weeklyKey || '';

  renderTaskList(document.getElementById('tasks-daily-list'), tasks.daily);
  renderTaskList(document.getElementById('tasks-weekly-list'), tasks.weekly);
}

function renderAll() {
  renderDock();
  renderSecretaries();
  renderDormShop();
  renderTasks();
  renderSettings();
}

function appendSupplyCards(items, listEl) {
  const oathShipIds = new Set((appState?.ships || []).filter((s) => s.oath).map((s) => s.id));
  const oathShipNames = new Set((appState?.ships || []).filter((s) => s.oath).map((s) => s.name));
  for (const item of items) {
    const card = document.createElement('div');
    const rar = item.rarity || 'SR';
    const hull = HULL_CODE[item.shipType] || item.shipType || '';
    const isOathed = oathShipIds.has(item.shipId) || oathShipNames.has(item.shipName);
    card.className = `supply-card ${rarityClass(rar)}`;
    const cover = isSafeCover(item.previewUrl) ? item.previewUrl : '';
    const safeShip = escapeHtml(item.shipName);
    const safeSkin = escapeHtml(item.skinName);
    card.innerHTML = `
      <div class="supply-thumb">
        ${cover ? `<img src="${escapeHtml(cover)}" alt="${safeShip}" loading="lazy" />` : `<div class="supply-placeholder">${safeShip}</div>`}
        <div class="card-corner-tl">
          ${hull ? `<span class="hull-pill">${escapeHtml(hull)}</span>` : ''}
        </div>
      </div>
      <div class="supply-footer">
        <div class="supply-name ${isOathed ? 'oath-name' : ''}" title="${safeShip} · ${safeSkin}">${safeShip}</div>
        <div class="supply-skin" title="${safeSkin}">${safeSkin}</div>
        <button class="btn-primary">⬇️ 下载</button>
      </div>
    `;
    const thumbImg = card.querySelector('.supply-thumb img');
    if (thumbImg) {
      const fallbackUrl = isSafeCover(item.fallbackPreviewUrl) ? item.fallbackPreviewUrl : '';
      let triedFallback = false;
      thumbImg.addEventListener('error', () => {
        if (!triedFallback && fallbackUrl && thumbImg.getAttribute('src') !== fallbackUrl) {
          triedFallback = true;
          thumbImg.src = fallbackUrl;
          return;
        }
        const ph = document.createElement('div');
        ph.className = 'supply-placeholder';
        ph.textContent = item.shipName || '';
        thumbImg.replaceWith(ph);
      });
    }
    const btn = card.querySelector('button');
    btn.dataset.supplyId = item.supplyId;
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = '下载中...';
      try {
        await window.desktopAzur.downloadSupply(item);
        btn.textContent = '✅ 已入库';
        showToast(`已下载：${item.shipName} · ${item.skinName}`);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '⬇️ 重试';
        showToast(`下载失败：${err?.message || err}`, 4500);
      }
    };
    listEl.appendChild(card);
  }
}

// 换装商城多维搜索与分页 UI（每页 60 项）
async function doSupplySearch(targetPage = 1) {
  if (supplyLoading) return;
  const pageNum = Math.max(1, Number(targetPage) || 1);

  const query = document.getElementById('supply-query').value.trim();
  const faction = document.getElementById('supply-faction').value;
  const shipType = document.getElementById('supply-shiptype').value;
  const rarity = document.getElementById('supply-rarity').value;
  const sort = document.getElementById('supply-sort').value;
  const statusEl = document.getElementById('supply-status');
  const countEl = document.getElementById('supply-count');
  const listEl = document.getElementById('supply-results');
  const pagerEl = document.getElementById('supply-pagination');

  supplyLoading = true;
  supplyPage = pageNum;
  statusEl.textContent = '检索中...';
  countEl.textContent = '检索中';
  listEl.innerHTML = '';

  try {
    const res = await window.desktopAzur.searchSupply({
      query,
      type: supplyType,
      faction,
      shipType,
      rarity,
      sort,
      offset: (pageNum - 1) * SUPPLY_PAGE_SIZE,
      limit: SUPPLY_PAGE_SIZE,
    });
    const items = Array.isArray(res) ? res : res?.items || [];
    supplyTotal = Array.isArray(res) ? items.length : Number(res?.total) || 0;
    const totalPages = Math.max(1, Math.ceil(supplyTotal / SUPPLY_PAGE_SIZE));
    if (supplyPage > totalPages) supplyPage = totalPages;

    countEl.textContent = `${supplyTotal} 项`;
    statusEl.textContent = `共 ${supplyTotal} 项 · 第 ${supplyPage} / ${totalPages} 页`;

    if (!items.length) {
      listEl.innerHTML = '<div class="drawer-empty">无匹配结果</div>';
      renderPagination(pagerEl, { page: 1, total: 0, pageSize: SUPPLY_PAGE_SIZE, unit: '项', onPageChange: () => {} });
      return;
    }

    appendSupplyCards(items, listEl);
    listEl.scrollTop = 0;
    renderPagination(pagerEl, {
      page: supplyPage,
      total: supplyTotal,
      pageSize: SUPPLY_PAGE_SIZE,
      unit: '项',
      onPageChange: (nextPage) => doSupplySearch(nextPage),
    });
  } catch (err) {
    statusEl.textContent = `加载失败：${err?.message || err}`;
    countEl.textContent = '异常';
  } finally {
    supplyLoading = false;
  }
}

document.getElementById('btn-supply-search').addEventListener('click', () => doSupplySearch(1));
document.getElementById('supply-query').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doSupplySearch(1);
});

document.getElementById('btn-supply-refresh').addEventListener('click', async () => {
  const btn = document.getElementById('btn-supply-refresh');
  const statusEl = document.getElementById('supply-status');
  btn.disabled = true;
  btn.textContent = '更新中...';
  statusEl.textContent = '正在联网刷新本地索引...';
  try {
    const res = await window.desktopAzur.refreshSupplyIndex();
    showToast(`索引已更新：L2D ${res.stats.live2d} / Spine ${res.stats.spine} / 原画 ${res.stats.static}`);
    await doSupplySearch(1);
  } catch (err) {
    showToast(`更新失败：${err?.message || err}`, 4500);
    statusEl.textContent = '更新失败，继续使用本地索引';
  } finally {
    btn.disabled = false;
    btn.textContent = '🔄 更新索引';
  }
});

window.desktopAzur.onSupplyProgress(({ supplyId, message }) => {
  const btn = document.querySelector(`button[data-supply-id="${CSS.escape(supplyId)}"]`);
  if (btn) btn.textContent = message.slice(0, 26);
});

let dockSyncing = false;
window.desktopAzur.onDockSyncProgress?.((p) => {
  if (!dockSyncing) return;
  const btn = document.getElementById('btn-dock-refresh');
  if (btn && p?.total) {
    btn.textContent = `🔄 补全中 ${p.current}/${p.total}…`;
  }
});

document.getElementById('btn-dock-refresh')?.addEventListener('click', async () => {
  if (dockSyncing) return;
  const btn = document.getElementById('btn-dock-refresh');
  dockSyncing = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = '🔄 扫描中…';
  }
  try {
    const res = await window.desktopAzur.syncDockMissingAssets();
    if (!res?.ok) {
      showToast(`❌ 刷新失败：${res?.error || '未知错误'}`, 4500);
    } else {
      const parts = [];
      if (res.updatedSd > 0) parts.push(`${res.updatedSd} 套 Q 版骨骼`);
      if (res.updatedCover > 0) parts.push(`${res.updatedCover} 张封面`);
      if (res.updatedChibi > 0) parts.push(`${res.updatedChibi} 张静态 Q 版`);
      if (res.updatedMeta > 0) parts.push(`${res.updatedMeta} 项元数据`);
      if (parts.length) {
        const failTip = res.failedSd > 0 ? `（${res.failedSd} 套暂未拉取成功）` : '';
        showToast(`✅ 船坞刷新完成：补全 ${parts.join('、')}${failTip}`, 4500);
      } else {
        const failTip = res.failedSd > 0 ? `，另有 ${res.failedSd} 套 Q 版骨骼暂未拉取成功` : '';
        showToast(`✅ 船坞共 ${res.total} 套皮肤，资源已全部齐全${failTip}！`, 3800);
      }
    }
  } catch (err) {
    showToast(`❌ 刷新失败：${err?.message || err}`, 4500);
  } finally {
    dockSyncing = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔄 刷新资源';
    }
  }
});

document.getElementById('btn-import-local').addEventListener('click', async () => {
  const name = document.getElementById('local-ship-name').value.trim();
  const res = await window.desktopAzur.importLocalFolder(name);
  if (res) {
    document.getElementById('local-ship-name').value = '';
    showToast(`已导入：${res.name}`);
  }
});

document.getElementById('btn-next-sec').addEventListener('click', async () => {
  const ok = await window.desktopAzur.nextSecretary();
  if (!ok) showToast('至少需要 2 位秘书舰');
});

document.getElementById('btn-roll-pool')?.addEventListener('click', async () => {
  const res = await window.desktopAzur.rollSecretariesFromPool();
  if (res?.ok) showToast(`已从候选池随机抽取 ${res.count} 位秘书舰上岗！`);
  else showToast(res?.error || '候选池为空');
});

document.getElementById('pool-group-by-ship')?.addEventListener('change', async (e) => {
  await window.desktopAzur.saveSettings({
    rotation: {
      groupByShip: !!e.target.checked,
    },
  });
});

document.getElementById('pool-random-skin')?.addEventListener('change', async (e) => {
  await window.desktopAzur.saveSettings({
    rotation: {
      randomSkinPerShip: !!e.target.checked,
    },
  });
});

document.getElementById('btn-pool-all')?.addEventListener('click', async () => {
  const list = [];
  const groupByShip = !!appState?.rotation?.groupByShip;
  if (groupByShip) {
    for (const sh of appState?.ships || []) {
      const ordered = sortShipSkins(sh);
      if (ordered[0]) list.push({ shipId: sh.id, skinId: ordered[0].id });
    }
    await window.desktopAzur.setSecretaryPool(list);
    showToast(`已全选 ${list.length} 位舰娘入池`);
  } else {
    for (const sh of appState?.ships || []) {
      for (const sk of sortShipSkins(sh)) {
        list.push({ shipId: sh.id, skinId: sk.id });
      }
    }
    await window.desktopAzur.setSecretaryPool(list);
    showToast(`已全选 ${list.length} 套舰娘皮肤入池`);
  }
});

document.getElementById('btn-pool-clear')?.addEventListener('click', async () => {
  await window.desktopAzur.setSecretaryPool([]);
  showToast('已清空候选池');
});

document.getElementById('btn-save-rotation').addEventListener('click', async () => {
  await window.desktopAzur.saveSettings({
    rotation: {
      enabled: document.getElementById('rot-enabled').checked,
      intervalMinutes: Number(document.getElementById('rot-interval').value) || 60,
      randomFromPool: !!document.getElementById('rot-random-pool')?.checked,
    },
  });
  showToast('已保存');
});

let scalePreviewTimer = null;
document.getElementById('win-scale').addEventListener('input', (e) => {
  const pct = Number(e.target.value) || 100;
  document.getElementById('win-scale-val').textContent = `${pct}%`;
  clearTimeout(scalePreviewTimer);
  scalePreviewTimer = setTimeout(() => {
    window.desktopAzur.saveScale(+(pct / 100).toFixed(2));
  }, 40);
});

document.getElementById('win-volume').addEventListener('input', (e) => {
  document.getElementById('win-volume-val').textContent = `${e.target.value}%`;
});

['ai-base-url', 'ai-api-key', 'ai-model', 'ai-prompt'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', () => {
    settingsDirty = true;
  });
});

document.getElementById('btn-save-settings').addEventListener('click', async () => {
  settingsDirty = false;
  await window.desktopAzur.saveSettings({
    ai: {
      baseUrl: document.getElementById('ai-base-url').value.trim(),
      apiKey: document.getElementById('ai-api-key').value.trim(),
      model: document.getElementById('ai-model').value.trim(),
      customPrompt: document.getElementById('ai-prompt').value.trim(),
    },
    window: {
      displayMode: document.getElementById('win-chibi').checked ? 'chibi' : 'full',
      scale: Math.min(3.5, Math.max(0.35, +(Number(document.getElementById('win-scale').value) / 100).toFixed(2))),
      voiceVolume: Number(document.getElementById('win-volume').value) / 100,
      muteVoice: document.getElementById('win-mute').checked,
      showHitZones: document.getElementById('win-hitzones').checked,
      alwaysOnTop: document.getElementById('win-ontop').checked,
      isLocked: document.getElementById('win-locked').checked,
      openAtLogin: !!document.getElementById('win-open-at-login')?.checked,
      autoHideFullscreen: !!document.getElementById('win-autohide-fs')?.checked,
      preferDiscreteGpu: !!document.getElementById('win-prefer-dgpu')?.checked,
      activityAware: document.getElementById('win-activity-aware')?.checked !== false,
      mailNotify: document.getElementById('win-mail-notify')?.checked !== false,
      targetFPS: Number(document.getElementById('win-target-fps')?.value) || 0,
      bubbleTheme: document.getElementById('win-bubble-theme')?.value === 'dark' ? 'dark' : 'light',
    },
  });
  showToast('已保存');
});

document.getElementById('btn-claim-all-tasks')?.addEventListener('click', async () => {
  const res = await window.desktopAzur.gameClaimAllTasks?.();
  if (res?.claimedCount > 0) {
    showToast(`已领取 ${res.claimedCount} 个任务（+${res.coins} 物资）！`);
  } else {
    showToast('当前没有可领取的任务');
  }
});

document.getElementById('btn-open-logs')?.addEventListener('click', async () => {
  const res = await window.desktopAzur.openLogsDir?.();
  if (res?.ok) showToast(`已打开日志目录：${res.path}`);
  else showToast(`打开失败：${res?.error || '日志目录未初始化'}`);
});

window.desktopAzur.onStateUpdated((next) => {
  appState = next;
  renderAll();
});

window.desktopAzur.onHubSwitchTab((tab) => switchTab(tab || 'dock'));

(async () => {
  appState = await window.desktopAzur.getState();
  renderAll();
})();
