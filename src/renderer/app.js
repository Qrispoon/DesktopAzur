const state = {
  appState: null,
  activeSkinKey: '',
  displayMode: 'chibi',
  loadedModeKey: '',
  scale: 1,
  voiceVolume: 0.8,
  showHitZones: false,
  hitZoneTimer: null,
  ignoreMouse: null,
  dragging: false,
  nativeDragging: false,
  dragMode: 'window', // 'window' | 'offset' | 'interact' | 'click-or-window'
  dragMoved: false,
  dragStartScreenX: 0,
  dragStartScreenY: 0,
  lastScreenX: 0,
  lastScreenY: 0,
  lastClientX: 0,
  lastClientY: 0,
  hoverClientX: 0,
  hoverClientY: 0,
  bubbleTimer: null,
  bubbleToken: 0,
  currentAudio: null,
  voiceReqId: 0,
  chatHistory: [],
  patLastX: null,
  patDirection: 0,
  patChanges: 0,
  patLastTime: 0,
  patCooldownUntil: 0,
  capturedKeys: new Set(),
  pendingMouse: null,
  hitRafId: 0,
  cheatSheetFilter: 'active',
  l2dSaveTimer: null,
  interactionTimestamps: [],
  lastInteractAt: Date.now(),
  lastNightCareAt: 0,
  lastWelcomeBackAt: 0,
  lastLoginDateKey: (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })(),
  manualHiddenSinceAt: 0,
  gameStartedAt: 0,
  lastGameCheerAt: 0,
  lastGameReturnAt: 0,
  lowBatteryWarned: false,
  lastBatteryWarnAt: 0,
  specialStreak: 0,
  lastSpecialAt: 0,
  idleChatterTimer: null,
  sdRequestedKeys: new Set(),
  dragPanicTimer: null,
  lastDragPanicAt: 0,
  docked: false,
  mediaPlaying: false,
  autoDndByFullscreen: false,
  desktopCtx: null,
  lastNightIdeAt: 0,
  codingStartAt: 0,
  lastCodingBreakTipAt: 0,
  browseStartAt: 0,
  lastBrowseTipAt: 0,
  lastActivityCat: 'idle',
  musicNoteTimer: null,
  commissionToken: 0,
  commissionTimer: null,
  lastTogglePos: null,
  lastBubblePos: null,
  isHiddenByUser: false,
  scaleSaveTimer: null,
  lastToggleTickAt: 0,
  contextMenuLeaveTimer: null,
  voiceCatalogData: null,
  dormTimerId: null,
  dormBaseRemainingSec: 0,
  dormBaseFetchedAt: 0,
};

const focusState = {
  active: false,
  phase: 'focus', // 'focus' | 'break'
  paused: false,
  totalSec: 0,
  remainingSec: 0,
  endAt: 0,
  lastMinutes: 30,
  timerId: null,
};

const els = {
  canvasMount: document.getElementById('canvas-mount'),
  bubble: document.getElementById('bubble'),
  bubbleShipName: document.getElementById('bubble-ship-name'),
  bubbleText: document.getElementById('bubble-text'),
  bubbleActions: document.getElementById('bubble-actions'),
  focusPill: document.getElementById('focus-pill'),
  focusPillIcon: document.getElementById('focus-pill-icon'),
  focusPillTime: document.getElementById('focus-pill-time'),
  focusBtnPause: document.getElementById('focus-btn-pause'),
  focusBtnStop: document.getElementById('focus-btn-stop'),
  focusProgressBar: document.getElementById('focus-progress-bar'),
  focusCustomPanel: document.getElementById('focus-custom-panel'),
  focusCustomForm: document.getElementById('focus-custom-form'),
  focusCustomMinutes: document.getElementById('focus-custom-minutes'),
  focusCustomCancel: document.getElementById('focus-custom-cancel'),
  snapHint: document.getElementById('snap-hint'),
  commissionBanner: document.getElementById('commission-banner'),
  cbMainTitle: document.getElementById('cb-main-title'),
  cbSubTitle: document.getElementById('cb-sub-title'),
  cbShipName: document.getElementById('cb-ship-name'),
  cbQuote: document.getElementById('cb-quote'),
  cbActions: document.getElementById('cb-actions'),
  cbClose: document.getElementById('cb-close'),
  fxLayer: document.getElementById('fx-layer'),
  hitZoneOverlay: document.getElementById('hit-zone-overlay'),
  modeToggleBtn: document.getElementById('mode-toggle-btn'),
  menuToggleHitZones: document.getElementById('menu-toggle-hitzones'),
  menuToggleCheatSheet: document.getElementById('menu-toggle-cheatsheet'),
  menuToggleVoicePool: document.getElementById('menu-toggle-voicepool'),
  menuToggleBg: document.getElementById('menu-toggle-bg'),
  menuResetPose: document.getElementById('menu-reset-pose'),
  menuFeedWrap: document.getElementById('menu-feed-wrap'),
  menuFeedTrigger: document.getElementById('menu-feed-trigger'),
  menuFeedSub: document.getElementById('menu-feed-sub'),
  msAffection: document.getElementById('ms-affection'),
  msMood: document.getElementById('ms-mood'),
  mfSupplyVal: document.getElementById('mf-supply-val'),
  mfSupplyTimer: document.getElementById('mf-supply-timer'),
  mfSupplyFill: document.getElementById('mf-supply-fill'),
  mfFoodGrid: document.getElementById('mf-food-grid'),
  menuFocusWrap: document.getElementById('menu-focus-wrap'),
  menuFocusTrigger: document.getElementById('menu-focus-trigger'),
  menuFocusSep: document.getElementById('menu-focus-sep'),
  menuFocusPause: document.getElementById('menu-focus-pause'),
  menuFocusStop: document.getElementById('menu-focus-stop'),
  menuDevToolsWrap: document.getElementById('menu-devtools-wrap'),
  menuDevToolsTrigger: document.getElementById('menu-devtools-trigger'),
  contextMenu: document.getElementById('context-menu'),
  voicePoolPanel: document.getElementById('voicepool-panel'),
  voicePoolTitle: document.getElementById('voicepool-title'),
  voicePoolMeta: document.getElementById('voicepool-meta'),
  voicePoolBody: document.getElementById('voicepool-body'),
  voicePoolClose: document.getElementById('voicepool-close'),
  vpResetDefault: document.getElementById('vp-reset-default'),
  vpDbgAff20: document.getElementById('vp-dbg-aff20'),
  vpDbgAff100: document.getElementById('vp-dbg-aff100'),
  vpDbgCoin1000: document.getElementById('vp-dbg-coin1000'),
  cheatSheetPanel: document.getElementById('cheatsheet-panel'),
  cheatSheetTitle: document.getElementById('cheatsheet-title'),
  cheatSheetMeta: document.getElementById('cheatsheet-meta'),
  cheatSheetBody: document.getElementById('cheatsheet-body'),
  cheatSheetClose: document.getElementById('cheatsheet-close'),
  csToggleHitZones: document.getElementById('cs-toggle-hitzones'),
  csResetPose: document.getElementById('cs-reset-pose'),
  chatPanel: document.getElementById('chat-panel'),
  chatShipName: document.getElementById('chat-ship-name'),
  chatLog: document.getElementById('chat-log'),
  chatForm: document.getElementById('chat-form'),
  chatInput: document.getElementById('chat-input'),
  chatClose: document.getElementById('chat-close'),
};

const renderer = new window.RendererManager(els.canvasMount);
window.__debugRenderer = renderer;
renderer.onContextRestored = () => {
  state.loadedModeKey = '';
  state.ignoreMouse = null;
  if (state.appState) {
    syncState(state.appState, false);
  }
};
renderer.onTick = () => {
  const now = performance.now();
  const bubbleVisible = !!(els.bubble && !els.bubble.classList.contains('hidden'));
  const minInterval = bubbleVisible ? 80 : 160;
  if (now - state.lastToggleTickAt < minInterval) return;
  state.lastToggleTickAt = now;
  positionModeToggleNearCharacter();
  if (bubbleVisible) {
    positionBubbleNearCharacter(true);
  }
  if (!state.isHiddenByUser) {
    syncCharRectToMain(false);
  }
};

function syncRenderSuspension() {
  // 仅当窗口真正隐藏时才暂停 PIXI 渲染循环；
  // 绝不可在窗口仍可见时仅因全屏勿扰就停帧，否则全屏游戏时角色会冻在屏幕最上层一动不动！
  renderer.setSuspended(!!state.isHiddenByUser);
}

function isPointOverInteractiveUI(clientX, clientY) {
  const interactiveEls = document.querySelectorAll('.ui-interactive:not(.hidden)');
  for (const el of interactiveEls) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      return true;
    }
  }
  return false;
}

function setMouseIgnore(ignore, force = false) {
  if (!force && state.ignoreMouse === ignore) return;
  state.ignoreMouse = ignore;
  window.desktopAzur.setIgnoreMouse(ignore);
}

function isEffectiveDnd() {
  return !!state.autoDndByFullscreen;
}

function formatHms(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function getLiveDormRemainingSec() {
  if (!state.dormBaseRemainingSec) return 0;
  const elapsed = Math.floor((Date.now() - state.dormBaseFetchedAt) / 1000);
  return Math.max(0, state.dormBaseRemainingSec - elapsed);
}

function renderFeedMenu() {
  const activeShip = state.appState?.active?.ship;
  if (els.msAffection) {
    els.msAffection.textContent = String(Math.floor(Number(activeShip?.affection ?? 50)));
  }
  if (els.msMood) {
    els.msMood.textContent = String(Math.floor(Number(activeShip?.mood ?? 100)));
  }
  const game = state.appState?.game;
  if (!game || !els.mfFoodGrid) return;
  const supply = Math.round(game.dorm?.supply || 0);
  const max = game.dorm?.max || 40000;
  const pct = Math.max(0, Math.min(100, (supply / max) * 100));
  if (els.mfSupplyVal) {
    els.mfSupplyVal.textContent = `${supply.toLocaleString()} / ${max.toLocaleString()}`;
  }
  if (els.mfSupplyTimer) {
    els.mfSupplyTimer.textContent = formatHms(getLiveDormRemainingSec());
  }
  if (els.mfSupplyFill) {
    els.mfSupplyFill.style.width = `${pct.toFixed(1)}%`;
  }
  const inv = game.foodInventory || {};
  els.mfFoodGrid.innerHTML = '';
  for (const food of game.catalog || []) {
    const qty = Math.max(0, Math.floor(Number(inv[food.id]) || 0));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mf-food-btn rar-${food.rarity} ${qty <= 0 ? 'empty' : ''}`;
    btn.dataset.feedId = food.id;
    btn.title = `${food.name} (+${food.supply} 存粮 · ${food.durationText})`;
    btn.innerHTML = `
      <img src="../assets/food/${escapeHtml(food.icon)}" alt="${escapeHtml(food.name)}" />
      <span class="mf-qty-badge">${qty}</span>
    `;
    els.mfFoodGrid.appendChild(btn);
  }
}

function startDormTimerLoop() {
  if (state.dormTimerId) return;
  state.dormTimerId = setInterval(() => {
    if (els.mfSupplyTimer && !els.contextMenu.classList.contains('hidden')) {
      els.mfSupplyTimer.textContent = formatHms(getLiveDormRemainingSec());
    }
  }, 1000);
}

function getCharDragRect() {
  const b = renderer.getBounds();
  if (!b || b.width <= 10 || b.height <= 10) return null;
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height),
  };
}

let lastReportedCharState = null;

function syncCharRectToMain(force = false) {
  const charRect = getCharDragRect();
  const uiRects = [];
  const interactiveEls = document.querySelectorAll('.ui-interactive:not(.hidden)');
  for (const el of interactiveEls) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    uiRects.push({
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
    });
  }
  const hasOpenPanel =
    !!(els.contextMenu && !els.contextMenu.classList.contains('hidden')) ||
    !!(els.chatPanel && !els.chatPanel.classList.contains('hidden')) ||
    !!(els.voicePoolPanel && !els.voicePoolPanel.classList.contains('hidden')) ||
    !!(els.cheatSheetPanel && !els.cheatSheetPanel.classList.contains('hidden'));

  const prev = lastReportedCharState;
  const charMoved =
    !prev?.charRect !== !charRect ||
    (charRect &&
      prev?.charRect &&
      (Math.abs(charRect.x - prev.charRect.x) >= 4 ||
        Math.abs(charRect.y - prev.charRect.y) >= 4 ||
        Math.abs(charRect.width - prev.charRect.width) >= 4 ||
        Math.abs(charRect.height - prev.charRect.height) >= 4));
  const changed =
    force ||
    !prev ||
    prev.hasOpenPanel !== hasOpenPanel ||
    prev.uiCount !== uiRects.length ||
    charMoved;
  if (!changed) return;

  lastReportedCharState = { charRect, uiCount: uiRects.length, hasOpenPanel };
  window.desktopAzur.reportCharRect?.({ charRect, uiRects, hasOpenPanel });
}

function resetInteractionState() {
  clearTimeout(state.dragPanicTimer);
  state.dragPanicTimer = null;
  els.snapHint?.classList.add('hidden');
  if (state.dragging) {
    if (state.dragMode === 'interact') {
      renderer.adapter?.onInteractUp?.(false);
    } else if (renderer.adapter) {
      renderer.adapter.activeDrags = [];
    }
  }
  if (state.nativeDragging) {
    state.nativeDragging = false;
    renderer.setDragging(false);
    window.desktopAzur.endDrag?.(getCharDragRect());
  }
  state.dragging = false;
  state.dragMoved = false;
  state.dragMode = 'window';
  state.ignoreMouse = null;
  els.canvasMount.classList.remove('dragging');
  const hadContextMenu = !els.contextMenu.classList.contains('hidden');
  els.contextMenu.classList.add('hidden');
  if (hadContextMenu) {
    syncCharRectToMain(true);
  }
}

function positionFocusPill() {
  if (!els.focusPill || els.focusPill.classList.contains('hidden')) return;
  const bounds = renderer.getBounds();
  const pillW = els.focusPill.offsetWidth || 100;
  const pillH = els.focusPill.offsetHeight || 30;
  const centerX = bounds ? bounds.x + bounds.width / 2 : window.innerWidth / 2;
  const left = Math.max(pillW / 2 + 12, Math.min(centerX, window.innerWidth - pillW / 2 - 12));
  const top = bounds
    ? Math.max(8, Math.min(bounds.y - pillH - 10, window.innerHeight - pillH - 16))
    : 12;
  els.focusPill.style.left = `${Math.round(left)}px`;
  els.focusPill.style.top = `${Math.round(top)}px`;
}

function positionModeToggleNearCharacter() {
  if (!els.modeToggleBtn) return;
  const anchor = renderer.getAnchorFootPoint();
  const bounds = anchor ? null : renderer.getBounds();
  const btnW = els.modeToggleBtn.offsetWidth || 68;
  const btnH = els.modeToggleBtn.offsetHeight || 26;
  let left;
  let top;
  if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
    left = Math.round(Math.max(btnW / 2 + 10, Math.min(anchor.x, window.innerWidth - btnW / 2 - 10)));
    top = Math.round(Math.max(8, Math.min(anchor.y + 8, window.innerHeight - btnH - 8)));
  } else if (bounds && bounds.width > 10 && bounds.height > 10) {
    const centerX = bounds.x + bounds.width / 2;
    left = Math.round(Math.max(btnW / 2 + 10, Math.min(centerX, window.innerWidth - btnW / 2 - 10)));
    top = Math.round(Math.max(8, Math.min(bounds.y + bounds.height + 6, window.innerHeight - btnH - 8)));
  } else {
    left = Math.round(window.innerWidth / 2);
    top = Math.round(Math.max(8, window.innerHeight - btnH - 8));
  }
  if (state.lastTogglePos && state.lastTogglePos.left === left && state.lastTogglePos.top === top) {
    return;
  }
  state.lastTogglePos = { left, top };
  els.modeToggleBtn.style.left = `${left}px`;
  els.modeToggleBtn.style.top = `${top}px`;
}

function positionBubbleNearCharacter(throttleSmallMove = false) {
  positionFocusPill();
  const anchor = renderer.getBubbleAnchorPoint?.() || null;
  const bounds = anchor ? null : renderer.getBounds();
  const bubbleW = els.bubble.offsetWidth || 220;
  const bubbleH = els.bubble.offsetHeight || 56;
  const targetX = anchor ? anchor.x : bounds ? bounds.x + bounds.width / 2 : window.innerWidth / 2;
  const targetY = anchor ? anchor.y : bounds ? bounds.y : 80;
  const left = Math.round(Math.max(bubbleW / 2 + 12, Math.min(targetX, window.innerWidth - bubbleW / 2 - 12)));
  const focusVisible = els.focusPill && !els.focusPill.classList.contains('hidden');
  const focusTop = focusVisible ? (parseFloat(els.focusPill.style.top) || 12) : 0;
  const baseTop = focusVisible
    ? focusTop - bubbleH - 12
    : targetY - bubbleH - 14;
  const top = Math.round(Math.max(10, Math.min(baseTop, window.innerHeight - bubbleH - 20)));
  const bubbleLeftEdge = left - bubbleW / 2;
  const rawArrowPx = targetX - bubbleLeftEdge;
  const clampedArrowPx = Math.round(Math.max(16, Math.min(bubbleW - 16, rawArrowPx)));

  if (
    throttleSmallMove &&
    state.lastBubblePos &&
    Math.abs(state.lastBubblePos.left - left) < 2 &&
    Math.abs(state.lastBubblePos.top - top) < 2 &&
    Math.abs(state.lastBubblePos.arrow - clampedArrowPx) < 2
  ) {
    return;
  }
  state.lastBubblePos = { left, top, arrow: clampedArrowPx };
  els.bubble.style.left = `${left}px`;
  els.bubble.style.top = `${top}px`;
  els.bubble.style.setProperty('--arrow-x', `${clampedArrowPx}px`);
  positionModeToggleNearCharacter();
}

function clearBubbleActions() {
  if (!els.bubbleActions) return;
  els.bubbleActions.innerHTML = '';
  els.bubbleActions.classList.add('hidden');
}

function estimateReadMs(text, minMs = 5200) {
  return Math.max(minMs, Math.min(15000, String(text || '').length * 160 + 2200));
}

function scheduleBubbleHideAfter(token, delayMs = 1200) {
  clearTimeout(state.bubbleTimer);
  if (delayMs > 0) {
    state.bubbleTimer = setTimeout(() => {
      if (state.bubbleToken === token) {
        els.bubble.classList.add('hidden');
        clearBubbleActions();
      }
    }, delayMs);
  }
}

function showBubble(text, durationMs = 5200, actions = null) {
  if (!text) return 0;
  hideCommissionBanner();
  const token = ++state.bubbleToken;
  els.bubbleText.textContent = text;
  if (Array.isArray(actions) && actions.length && els.bubbleActions) {
    els.bubbleActions.innerHTML = '';
    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act.primary ? 'primary-btn' : 'secondary-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        clearBubbleActions();
        act.onClick?.();
      });
      els.bubbleActions.appendChild(btn);
    }
    els.bubbleActions.classList.remove('hidden');
  } else {
    clearBubbleActions();
  }
  els.bubble.classList.remove('hidden');
  positionBubbleNearCharacter();
  requestAnimationFrame(positionBubbleNearCharacter);
  clearTimeout(state.bubbleTimer);
  if (durationMs > 0) {
    scheduleBubbleHideAfter(token, durationMs);
  }
  return token;
}

function formatTimer(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function playChime() {
  if (state.appState?.window?.muteVoice) return;
  const vol = Math.max(0, Math.min(1, state.voiceVolume)) * 0.25;
  if (vol <= 0) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [659.25, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(vol, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
    setTimeout(() => ctx.close().catch(() => {}), 900);
  } catch {}
}

function renderFocusUi() {
  if (!els.focusPill) return;
  const active = focusState.active;
  els.focusPill.classList.toggle('hidden', !active);
  els.focusPill.classList.toggle('is-break', focusState.phase === 'break');
  els.focusPill.classList.toggle('is-paused', focusState.paused);
  els.menuFocusSep?.classList.toggle('hidden', !active);
  els.menuFocusPause?.classList.toggle('hidden', !active);
  els.menuFocusStop?.classList.toggle('hidden', !active);

  if (!active) {
    if (!els.bubble.classList.contains('hidden')) positionBubbleNearCharacter();
    return;
  }

  els.focusPillIcon.textContent = focusState.phase === 'break' ? '☕' : '🍅';
  els.focusPillTime.textContent = formatTimer(focusState.remainingSec);
  const pct = focusState.totalSec > 0 ? Math.max(0, Math.min(100, (focusState.remainingSec / focusState.totalSec) * 100)) : 0;
  if (els.focusProgressBar) els.focusProgressBar.style.width = `${pct.toFixed(1)}%`;
  const pauseLabel = focusState.paused ? '▶' : '⏸';
  if (els.focusBtnPause) els.focusBtnPause.textContent = pauseLabel;
  if (els.menuFocusPause) els.menuFocusPause.textContent = focusState.paused ? '▶ 继续计时' : '⏸ 暂停计时';
  positionFocusPill();
  if (!els.bubble.classList.contains('hidden')) positionBubbleNearCharacter();
}

function startFocus(minutes) {
  hideCommissionBanner();
  const mins = Math.max(1, Math.min(180, Math.round(Number(minutes) || 30)));
  clearInterval(focusState.timerId);
  focusState.active = true;
  focusState.phase = 'focus';
  focusState.paused = false;
  focusState.lastMinutes = mins;
  focusState.totalSec = mins * 60;
  focusState.remainingSec = mins * 60;
  focusState.endAt = Date.now() + focusState.remainingSec * 1000;
  renderer.setFocusMode(true);
  renderFocusUi();
  focusState.timerId = setInterval(tickFocus, 500);
  triggerZoneInteraction('focus_start', { skipParticles: true, skipMotion: true });
}

function startBreak(minutes = 5) {
  hideCommissionBanner();
  const mins = Math.max(1, Math.min(60, Math.round(Number(minutes) || 5)));
  clearInterval(focusState.timerId);
  focusState.active = true;
  focusState.phase = 'break';
  focusState.paused = false;
  focusState.totalSec = mins * 60;
  focusState.remainingSec = mins * 60;
  focusState.endAt = Date.now() + focusState.remainingSec * 1000;
  renderer.setFocusMode(false);
  renderFocusUi();
  focusState.timerId = setInterval(tickFocus, 500);
  showBubble(`休息 ${mins} 分钟，顺便喝口水活动下肩颈吧~`, 4500);
}

function togglePauseFocus() {
  if (!focusState.active) return;
  focusState.paused = !focusState.paused;
  if (focusState.paused) {
    focusState.remainingSec = Math.max(0, Math.ceil((focusState.endAt - Date.now()) / 1000));
  } else {
    focusState.endAt = Date.now() + focusState.remainingSec * 1000;
  }
  renderFocusUi();
  showBubble(focusState.paused ? '已暂停计时，随时点继续哦~' : '继续专注吧！', 2200);
}

function stopFocus(aborted = true) {
  const wasFocus = focusState.active && focusState.phase === 'focus';
  clearInterval(focusState.timerId);
  focusState.timerId = null;
  focusState.active = false;
  focusState.paused = false;
  focusState.remainingSec = 0;
  focusState.endAt = 0;
  renderer.setFocusMode(false);
  renderFocusUi();
  if (aborted && wasFocus) {
    triggerZoneInteraction('focus_abort', { skipParticles: true, skipMotion: true });
  }
}

function playVictoryChord() {
  if (state.appState?.window?.muteVoice) return;
  const vol = Math.max(0, Math.min(1, state.voiceVolume)) * 0.22;
  if (vol <= 0) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    // 碧蓝委托完成仪式感上行琶音 + 明亮大三和弦 (E5 -> G#5 -> B5 -> E6)
    const seq = [
      { freq: 659.25, delay: 0.0, dur: 0.35, type: 'triangle', gain: 0.85 },
      { freq: 830.61, delay: 0.09, dur: 0.38, type: 'triangle', gain: 0.85 },
      { freq: 987.77, delay: 0.18, dur: 0.45, type: 'triangle', gain: 0.9 },
      { freq: 1318.51, delay: 0.28, dur: 0.75, type: 'sine', gain: 1.0 },
      { freq: 659.25, delay: 0.28, dur: 0.72, type: 'sine', gain: 0.45 },
      { freq: 987.77, delay: 0.28, dur: 0.72, type: 'sine', gain: 0.45 },
    ];
    for (const n of seq) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = n.type;
      osc.frequency.value = n.freq;
      const t0 = ctx.currentTime + n.delay;
      g.gain.setValueAtTime(0.001, t0);
      g.gain.exponentialRampToValueAtTime(vol * n.gain, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + n.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + n.dur + 0.03);
    }
    setTimeout(() => ctx.close().catch(() => {}), 1400);
  } catch {}
}

function positionCommissionBanner() {
  if (!els.commissionBanner || els.commissionBanner.classList.contains('hidden')) return;
  const bounds = renderer.getBounds();
  const w = els.commissionBanner.offsetWidth || 372;
  const h = els.commissionBanner.offsetHeight || 152;
  const centerX = bounds ? bounds.x + bounds.width / 2 : window.innerWidth / 2;
  const left = Math.max(w / 2 + 12, Math.min(centerX, window.innerWidth - w / 2 - 12));
  const baseTop = bounds ? bounds.y - h - 14 : 18;
  const top = Math.max(10, Math.min(baseTop, window.innerHeight - h - 20));
  els.commissionBanner.style.left = `${Math.round(left)}px`;
  els.commissionBanner.style.top = `${Math.round(top)}px`;
}

function hideCommissionBanner() {
  clearTimeout(state.commissionTimer);
  state.commissionTimer = null;
  state.commissionToken += 1;
  els.commissionBanner?.classList.add('hidden');
}

function scheduleCommissionHideAfter(token, delayMs = 12000) {
  clearTimeout(state.commissionTimer);
  if (delayMs > 0) {
    state.commissionTimer = setTimeout(() => {
      if (state.commissionToken === token) {
        els.commissionBanner?.classList.add('hidden');
      }
    }, delayMs);
  }
}

function showCommissionBanner({ mainTitle, subTitle, quote, actions = [], reward = null, autoHideMs = 14000 }) {
  if (!els.commissionBanner) return 0;
  clearTimeout(state.bubbleTimer);
  els.bubble.classList.add('hidden');
  clearBubbleActions();

  const token = ++state.commissionToken;
  const active = state.appState?.active;
  const shipName = active?.ship?.name || '舰娘';
  const isOathed = !!active?.ship?.oath;

  els.cbMainTitle.textContent = mainTitle || '委托完成！';
  els.cbSubTitle.textContent = subTitle || 'COMMISSION COMPLETE';
  els.cbShipName.textContent = shipName;
  els.cbShipName.classList.toggle('oath-name', isOathed);
  els.cbQuote.textContent = quote || '任务圆满完成！';

  let rewardRow = els.commissionBanner.querySelector('.cb-reward-row');
  if (reward && (reward.coins > 0 || (reward.foods && reward.foods.length))) {
    if (!rewardRow) {
      rewardRow = document.createElement('div');
      rewardRow.className = 'cb-reward-row';
      els.cbQuote.insertAdjacentElement('afterend', rewardRow);
    }
    const chips = [];
    if (reward.coins > 0) {
      chips.push(`<span class="cb-reward-chip"><img src="../assets/food/coin.png" alt="物资" />+${reward.coins}</span>`);
    }
    for (const f of reward.foods || []) {
      chips.push(`<span class="cb-reward-chip">${f.icon ? `<img src="../assets/food/${escapeHtml(f.icon)}" alt="${escapeHtml(f.name)}" />` : ''}${escapeHtml(f.name)} ×${f.qty}</span>`);
    }
    rewardRow.innerHTML = chips.join('');
    rewardRow.classList.remove('hidden');
  } else if (rewardRow) {
    rewardRow.classList.add('hidden');
    rewardRow.innerHTML = '';
  }

  els.cbActions.innerHTML = '';
  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = act.primary ? 'cb-btn-gold' : 'cb-btn-navy';
    btn.textContent = act.label;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideCommissionBanner();
      act.onClick?.();
    });
    els.cbActions.appendChild(btn);
  }

  els.commissionBanner.classList.remove('hidden');
  positionCommissionBanner();
  requestAnimationFrame(positionCommissionBanner);
  scheduleCommissionHideAfter(token, autoHideMs);
  return token;
}

async function onFocusComplete() {
  const finishedPhase = focusState.phase;
  clearInterval(focusState.timerId);
  focusState.timerId = null;
  focusState.active = false;
  focusState.paused = false;
  focusState.remainingSec = 0;
  renderer.setFocusMode(false);
  renderFocusUi();
  playVictoryChord();
  renderer.playCelebration();

  const active = state.appState?.active;
  const isFocus = finishedPhase === 'focus';
  const focusMinutes = focusState.lastMinutes || 30;
  const zone = isFocus ? (focusMinutes >= 45 ? 'focus_complete_mvp' : 'focus_complete') : 'break_end';
  const defaultQuote = isFocus
    ? '辛苦啦，委托圆满完成！快起来活动一下吧！'
    : '休息时间到啦，准备好继续出发了吗？';
  const actions = isFocus
    ? [
        { label: '☕ 休息 5 分钟', primary: true, onClick: () => startBreak(5) },
        { label: '🍅 再来一轮', onClick: () => startFocus(focusState.lastMinutes || 30) },
      ]
    : [
        { label: `🍅 开始 ${focusState.lastMinutes || 30} 分钟专注`, primary: true, onClick: () => startFocus(focusState.lastMinutes || 30) },
      ];

  let focusReward = null;
  if (isFocus && active?.ship) {
    try {
      focusReward = await window.desktopAzur.gameCompleteFocus?.({
        shipId: active.ship.id,
        minutes: focusState.lastMinutes || 30,
      });
    } catch {}
  }

  const token = showCommissionBanner({
    mainTitle: isFocus ? '委托完成！' : '休整完毕！',
    subTitle: isFocus
      ? `COMMISSION COMPLETE · 专注 ${focusState.lastMinutes || 30} 分钟`
      : 'BREAK COMPLETE · 准备出击',
    quote: defaultQuote,
    actions,
    reward: focusReward,
    autoHideMs: 0,
  });

  if (!active?.ship || !active?.skin) {
    scheduleCommissionHideAfter(token, 12000);
    return;
  }

  try {
    const res = await window.desktopAzur.getInteractionVoice({
      shipId: active.ship.id,
      shipName: active.ship.name,
      enName: active.ship.enName,
      skinId: active.skin.id,
      skinName: active.skin.name,
      voiceSkinId: active.skin.voiceSkinId || '',
      isOath: !!active.ship?.oath,
      zone,
    });
    if (state.commissionToken !== token) return;
    const text = res?.text || defaultQuote;
    els.cbQuote.textContent = text;
    positionCommissionBanner();
    if (res?.audioUrl) {
      const started = playVoiceUrl(res.audioUrl, (reason) => {
        if (state.commissionToken !== token) return;
        scheduleCommissionHideAfter(token, reason !== 'error' ? 12000 : estimateReadMs(text, 10000));
      });
      if (!started) {
        scheduleCommissionHideAfter(token, estimateReadMs(text, 10000));
      }
    } else {
      scheduleCommissionHideAfter(token, estimateReadMs(text, 10000));
    }
  } catch {
    if (state.commissionToken === token) {
      scheduleCommissionHideAfter(token, 12000);
    }
  }
}

function tickFocus() {
  if (!focusState.active || focusState.paused) return;
  const nextRem = Math.max(0, Math.ceil((focusState.endAt - Date.now()) / 1000));
  if (nextRem === focusState.remainingSec) return;
  focusState.remainingSec = nextRem;
  if (focusState.remainingSec <= 0) {
    onFocusComplete();
    return;
  }
  renderFocusUi();
}

function recordInteractionPulse() {
  const now = Date.now();
  state.lastInteractAt = now;
  state.interactionTimestamps.push(now);
  const cutoff = now - 30 * 60 * 1000;
  while (state.interactionTimestamps.length && state.interactionTimestamps[0] < cutoff) {
    state.interactionTimestamps.shift();
  }
}

function scheduleIdleChatter(customDelayMs = 0) {
  clearTimeout(state.idleChatterTimer);
  const delay = customDelayMs > 0 ? customDelayMs : (4 + Math.random() * 2) * 60 * 1000;
  state.idleChatterTimer = setTimeout(() => {
    if (
      isEffectiveDnd() ||
      focusState.active ||
      !state.appState?.active?.skin ||
      !els.chatPanel.classList.contains('hidden') ||
      state.dragging ||
      !renderer.isIdle()
    ) {
      // 非待机状态下不抢动作，顺延 12 秒重试
      scheduleIdleChatter(12000);
      return;
    }
    scheduleIdleChatter();
    if (checkLateNightIdeEasterEgg(state.desktopCtx)) {
      return;
    }
    const now = new Date();
    const hour = now.getHours();
    const isNight = hour >= 23 || hour < 5;
    if (isNight && Date.now() - state.lastNightCareAt > 45 * 60 * 1000) {
      state.lastNightCareAt = Date.now();
      showBubble('已经很晚啦，早点休息好不好？', 5200);
      return;
    }
    const nowMs = Date.now();
    const recentCount = state.interactionTimestamps.filter((t) => nowMs - t < 20 * 60 * 1000).length;
    if (recentCount >= 6 && Math.random() < 0.45) {
      triggerZoneInteraction('idle_high', { skipParticles: true, skipMotion: true, silentFallback: true, requireIdle: true });
    } else {
      triggerZoneInteraction('idle', { skipParticles: true, skipMotion: true, silentFallback: true, requireIdle: true });
    }
  }, delay);
}

function stopCurrentAudio() {
  if (state.currentAudio) {
    try {
      state.currentAudio.pause();
      state.currentAudio.src = '';
    } catch {}
    state.currentAudio = null;
  }
}

function playVoiceUrl(url, onFinish = null) {
  if (!url || state.appState?.window?.muteVoice) return false;
  const vol = Math.max(0, Math.min(1, state.voiceVolume));
  if (vol <= 0) return false;
  stopCurrentAudio();
  try {
    const audio = new Audio(url);
    audio.volume = vol;
    state.currentAudio = audio;
    let done = false;
    let watchdog = null;
    const finish = (reason) => {
      if (done) return;
      done = true;
      clearTimeout(watchdog);
      const isCurrent = state.currentAudio === audio;
      if (isCurrent) state.currentAudio = null;
      if (isCurrent && typeof onFinish === 'function') {
        onFinish(reason);
      }
    };
    // 防止异常音频流挂起导致气泡永远悬停不消失
    watchdog = setTimeout(() => finish('error'), 28000);
    audio.addEventListener('ended', () => finish('ended'));
    audio.addEventListener('error', () => finish('error'));
    audio.play().catch(() => finish('error'));
    return true;
  } catch {
    return false;
  }
}

function spawnParticles(symbol, count = 4) {
  const bounds = renderer.getBounds() || { x: 140, y: 140, width: 320, height: 420 };
  for (let i = 0; i < count; i++) {
    const span = document.createElement('span');
    span.className = 'fx-particle';
    span.textContent = symbol;
    span.style.left = `${bounds.x + bounds.width * (0.28 + Math.random() * 0.44)}px`;
    span.style.top = `${bounds.y + bounds.height * (0.12 + Math.random() * 0.25)}px`;
    els.fxLayer.appendChild(span);
    setTimeout(() => span.remove(), 1150);
  }
}

function renderHitZoneOverlay() {
  if (!state.showHitZones) {
    els.hitZoneOverlay.classList.add('hidden');
    els.hitZoneOverlay.innerHTML = '';
    return;
  }
  const zones = renderer.getHitZonesOverlay() || [];
  els.hitZoneOverlay.classList.remove('hidden');
  els.hitZoneOverlay.innerHTML = '';

  const isPlaying = renderer.mode === 'live2d' && !!renderer.adapter?.isActionPlaying?.();
  if (renderer.mode === 'live2d' && renderer.adapter?.interactRules?.length) {
    const l2dCount = zones.filter((z) => String(z.kind || '').startsWith('l2d-')).length;
    const locked = isPlaying ? ' · 🔒 动作播放中（等待结束）' : '';
    const pill = document.createElement('div');
    pill.className = 'hz-status-pill';
    pill.textContent = `L2D+ 待机 #${renderer.adapter.currentIdleIndex || 0} · 激活热区 ${l2dCount} 处${locked}`;
    els.hitZoneOverlay.appendChild(pill);
  } else if (isPlaying) {
    const pill = document.createElement('div');
    pill.className = 'hz-status-pill';
    pill.textContent = '🔒 动作播放中（等待结束）';
    els.hitZoneOverlay.appendChild(pill);
  }

  for (const z of zones) {
    const box = document.createElement('div');
    box.className = `hz-box hz-${z.kind || 'body'}`;
    box.style.left = `${Math.round(z.x)}px`;
    box.style.top = `${Math.round(z.y)}px`;
    box.style.width = `${Math.max(12, Math.round(z.width))}px`;
    box.style.height = `${Math.max(12, Math.round(z.height))}px`;
    const lbl = document.createElement('span');
    lbl.className = 'hz-label';
    lbl.textContent = z.detail ? `${z.label} (${z.detail})` : z.label;
    box.appendChild(lbl);
    els.hitZoneOverlay.appendChild(box);
  }
}

function getCurrentL2dStateKey() {
  const active = state.appState?.active;
  if (!active?.skin) return '';
  return String(active.skin.voiceSkinId || active.skin.id || '');
}

function scheduleSaveL2dState() {
  if (renderer.mode !== 'live2d' || !renderer.adapter?.exportL2dState) return;
  const key = getCurrentL2dStateKey();
  if (!key) return;
  clearTimeout(state.l2dSaveTimer);
  state.l2dSaveTimer = setTimeout(() => {
    try {
      const l2dState = renderer.adapter?.exportL2dState?.();
      if (l2dState) window.desktopAzur.saveL2dState?.(key, l2dState);
    } catch {}
  }, 300);
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
  );
}

function renderCheatSheet() {
  if (!els.cheatSheetPanel || els.cheatSheetPanel.classList.contains('hidden')) return;
  const active = state.appState?.active;
  const shipName = active?.ship?.name || '舰娘';
  const skinName = active?.skin?.name || '';
  const data = renderer.mode === 'live2d' ? renderer.adapter?.getCheatSheetData?.() : null;

  els.csToggleHitZones.textContent = state.showHitZones ? '🎯 隐藏触摸区' : '🎯 显示触摸区';
  els.menuToggleCheatSheet.textContent = '📖 关闭秘籍';

  if (!data || !data.hasRules) {
    els.cheatSheetTitle.textContent = `📖 交互秘籍 · ${shipName}`;
    els.cheatSheetMeta.textContent = '基础模式';
    els.cheatSheetBody.innerHTML = `
      <div class="cs-empty">
        <div>当前「${escapeHtml(skinName || shipName)}」未包含官方 L2D+ 彩蛋规则，可用基础互动：</div>
        <ul>
          <li><strong>摸头 / 轻抚</strong>：点击头部或鼠标在头顶左右滑动</li>
          <li><strong>特殊 / 身体</strong>：点击胸部/身体区域触发对应动作与台词</li>
          <li><strong>双击角色</strong>：打开 AI 陪聊浮窗</li>
          <li><strong>Ctrl + 滚轮</strong>：无级缩放（窗口自动扩展防裁切）</li>
          <li><strong>Shift + 拖拽</strong>：微调角色在窗口内的位置</li>
          <li><strong>拖拽人物</strong>：移动桌宠窗口</li>
        </ul>
      </div>
    `;
    return;
  }

  const idleText = data.currentIdleIndex > 0 ? `idle${data.currentIdleIndex}` : '默认待机';
  const ringBadge = data.hasOathRing ? ` · 💍${data.oathRingOn ? '已戴' : '未戴'}` : '';
  els.cheatSheetTitle.textContent = `📖 彩蛋秘籍 · ${shipName}`;
  els.cheatSheetMeta.textContent = `${idleText} · 激活 ${data.activeCount}/${data.totalRules}${ringBadge}`;

  const list =
    state.cheatSheetFilter === 'active' ? data.items.filter((it) => it.activeNow) : data.items;

  if (!list.length) {
    els.cheatSheetBody.innerHTML = `<div class="cs-empty">当前待机态（${escapeHtml(idleText)}）下暂无可用彩蛋规则，可切换「全部规则」查看解锁条件。</div>`;
    return;
  }

  els.cheatSheetBody.innerHTML = list
    .map((it) => {
      const pct = it.progress && it.progress.max > 0 ? Math.min(100, Math.round((it.progress.current / it.progress.max) * 100)) : 0;
      const progressHtml = it.progress
        ? `<div class="cs-progress-wrap">
            <div class="cs-progress-bar"><div class="cs-progress-fill" style="width:${pct}%"></div></div>
            <span class="cs-progress-text">${it.progress.current}/${it.progress.max}</span>
          </div>`
        : '';
      return `<div class="cs-item cat-${it.category} ${it.activeNow ? '' : 'inactive'}">
        <div class="cs-item-head">
          <span class="cs-drawable">${escapeHtml(it.drawAbleName)}</span>
          <span class="cs-cond ${it.activeNow ? 'on' : ''}">${escapeHtml(it.idleCond)}</span>
        </div>
        <div class="cs-trigger">${escapeHtml(it.triggerLabel)}</div>
        <div class="cs-effect">${escapeHtml(it.effectLabel)}</div>
        ${progressHtml}
      </div>`;
    })
    .join('');
}

function toggleCheatSheet(forceShow) {
  const show =
    typeof forceShow === 'boolean' ? forceShow : els.cheatSheetPanel.classList.contains('hidden');
  if (show) {
    els.chatPanel.classList.add('hidden');
    els.voicePoolPanel?.classList.add('hidden');
    els.cheatSheetPanel.classList.remove('hidden');
    setMouseIgnore(false, true);
    renderCheatSheet();
  } else {
    els.cheatSheetPanel.classList.add('hidden');
    els.menuToggleCheatSheet.textContent = '📖 彩蛋秘籍';
  }
}

async function openVoicePoolPanel(forceShow) {
  if (!els.voicePoolPanel) return;
  const show =
    typeof forceShow === 'boolean' ? forceShow : els.voicePoolPanel.classList.contains('hidden');
  if (!show) {
    els.voicePoolPanel.classList.add('hidden');
    return;
  }
  els.chatPanel.classList.add('hidden');
  els.cheatSheetPanel?.classList.add('hidden');
  els.voicePoolPanel.classList.remove('hidden');
  setMouseIgnore(false, true);
  await loadAndRenderVoicePool();
}

async function loadAndRenderVoicePool() {
  if (!els.voicePoolBody) return;
  const active = state.appState?.active;
  if (!active?.ship || !active?.skin) {
    els.voicePoolMeta.textContent = '无当前秘书舰';
    els.voicePoolBody.innerHTML = '<div class="cs-empty">请先在船坞选择秘书舰。</div>';
    return;
  }
  els.voicePoolTitle.textContent = `🎙️ 随机语音列表 · ${active.ship.name}`;
  els.voicePoolMeta.textContent = '加载中...';
  const res = await window.desktopAzur.getVoiceCatalog?.({
    shipId: active.ship.id,
    skinId: active.skin.id,
    voiceSkinId: active.skin.voiceSkinId || '',
    isOath: !!active.ship?.oath,
  });
  state.voiceCatalogData = res;
  if (!res?.ok || !Array.isArray(res.items) || !res.items.length) {
    els.voicePoolMeta.textContent = '暂无语音数据';
    els.voicePoolBody.innerHTML = '<div class="cs-empty">当前皮肤未索引到可用台词。</div>';
    return;
  }
  const enabledCount = res.items.filter((it) => it.enabled).length;
  els.voicePoolMeta.textContent = `${res.hasCustom ? '自定义' : '默认'} · 已选 ${enabledCount}/${res.items.length}`;
  els.voicePoolBody.innerHTML = res.items
    .map((it) => {
      const srcTag = it.source === 'inherited' ? '<span class="vp-tag inh">继承原皮</span>' : it.source === 'builtin' ? '<span class="vp-tag">内置</span>' : '';
      const exTag = it.isEx ? '<span class="vp-tag ex">EX</span>' : '';
      return `<div class="vp-row">
        <input type="checkbox" data-vp-key="${escapeHtml(it.key)}" ${it.enabled ? 'checked' : ''} />
        <div class="vp-main">
          <div class="vp-head">
            <span class="vp-label">${escapeHtml(it.label)}</span>
            <span class="vp-key">${escapeHtml(it.key)}</span>
            ${srcTag}${exTag}
          </div>
          <div class="vp-text">${escapeHtml(it.text)}</div>
        </div>
        <button type="button" class="vp-play-btn" data-vp-preview="${escapeHtml(it.key)}">试听</button>
      </div>`;
    })
    .join('');
}

function resetCurrentL2dPose() {
  const key = getCurrentL2dStateKey();
  if (renderer.mode === 'live2d' && renderer.adapter?.resetL2dState) {
    renderer.adapter.resetL2dState();
    if (key) window.desktopAzur.resetL2dState?.(key);
    if (state.showHitZones) renderHitZoneOverlay();
    renderCheatSheet();
    showBubble('已重置模型姿势与彩蛋状态', 2200);
  } else {
    showBubble('当前模式无需重置 L2D 姿势', 2000);
  }
}

function syncHitZoneTimer() {
  els.menuToggleHitZones.textContent = state.showHitZones ? '🎯 隐藏触摸区' : '🎯 显示触摸区';
  if (els.csToggleHitZones) {
    els.csToggleHitZones.textContent = state.showHitZones ? '🎯 隐藏触摸区' : '🎯 显示触摸区';
  }
  if (state.showHitZones) {
    renderHitZoneOverlay();
    if (!state.hitZoneTimer) {
      state.hitZoneTimer = setInterval(renderHitZoneOverlay, 250);
    }
  } else {
    if (state.hitZoneTimer) {
      clearInterval(state.hitZoneTimer);
      state.hitZoneTimer = null;
    }
    els.hitZoneOverlay.classList.add('hidden');
    els.hitZoneOverlay.innerHTML = '';
  }
}

function updateModeUi(displayMode, skinType) {
  const isChibi = displayMode === 'chibi';
  els.modeToggleBtn.textContent = isChibi ? '✨ 立绘' : '🐣 Q版';
  const canToggleBg = !isChibi && (skinType === 'live2d' || skinType === 'spine');
  els.menuToggleBg.classList.toggle('hidden', !canToggleBg);
}

async function maybeCapturePreview(active) {
  if (!active?.ship || !active?.skin) return;
  if (state.displayMode !== 'full') return;
  if (active.skin.previewUrl) return;
  if (active.skin.type !== 'live2d' && active.skin.type !== 'spine') return;

  const key = `${active.ship.id}:${active.skin.id}`;
  if (state.capturedKeys.has(key)) return;
  state.capturedKeys.add(key);

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const dataUrl = renderer.capturePreviewDataUrl();
  if (dataUrl) {
    window.desktopAzur.saveSkinPreview({
      shipId: active.ship.id,
      skinId: active.skin.id,
      dataUrl,
    });
  }
}

async function syncState(nextState, isFirstLoad = false) {
  state.appState = nextState;
  state.scale = nextState?.window?.scale || 1;
  state.showHitZones = !!nextState?.window?.showHitZones;
  renderer.setTargetFPS(nextState?.window?.targetFPS ?? 0);
  const bubbleTheme = nextState?.window?.bubbleTheme === 'dark' ? 'dark' : 'light';
  document.body.classList.toggle('bubble-theme-dark', bubbleTheme === 'dark');
  document.body.classList.toggle('bubble-theme-light', bubbleTheme === 'light');
  if (nextState?.game?.dorm) {
    state.dormBaseRemainingSec = Number(nextState.game.dorm.remainingSec) || 0;
    state.dormBaseFetchedAt = Date.now();
  }
  renderFeedMenu();
  startDormTimerLoop();
  const activeMoodKey = nextState?.active?.ship?.moodTier?.key || 'happy';
  renderer.setMoodState?.(activeMoodKey);
  syncHitZoneTimer();
  state.voiceVolume =
    typeof nextState?.window?.voiceVolume === 'number'
      ? Math.max(0, Math.min(1, nextState.window.voiceVolume))
      : 0.8;

  if (state.currentAudio) {
    if (nextState?.window?.muteVoice) {
      stopCurrentAudio();
    } else {
      state.currentAudio.volume = state.voiceVolume;
    }
  }

  const displayMode = nextState?.window?.displayMode === 'full' ? 'full' : 'chibi';
  state.displayMode = displayMode;
  renderer.setScale(state.scale);

  const active = nextState?.active;
  if (!active || !active.skin) {
    els.bubbleShipName.textContent = '港区待命';
    els.bubbleShipName.classList.remove('oath-name');
    els.chatShipName.classList.remove('oath-name');
    showBubble('船坞为空，右键打开「船坞」前往换装商城。', 6000);
    return;
  }

  const shipName = active.ship.name;
  const isOathed = !!active.ship?.oath;
  const skinKey = `${active.ship.id}:${active.skin.id}`;
  const modeKey = `${skinKey}:${displayMode}:${active.skin.chibiSpineEntryUrl || ''}`;
  els.bubbleShipName.textContent = shipName;
  els.chatShipName.textContent = shipName;
  els.bubbleShipName.classList.toggle('oath-name', isOathed);
  els.chatShipName.classList.toggle('oath-name', isOathed);
  updateModeUi(displayMode, active.skin.type);

  const skinChanged = skinKey !== state.activeSkinKey;
  const needsReload = modeKey !== state.loadedModeKey;

  if (skinChanged) {
    state.activeSkinKey = skinKey;
    state.chatHistory = [];
    els.chatLog.innerHTML = '';
    stopCurrentAudio();
  }

  if (needsReload) {
    state.loadedModeKey = modeKey;
    try {
      const loaded = await renderer.loadModel(active.skin, { displayMode });
      if (!loaded || state.loadedModeKey !== modeKey) return;
      renderer.setDocked(state.docked);
      renderer.setMusicMode(state.mediaPlaying);
      renderer.setFocusMode(focusState.active);
      positionBubbleNearCharacter();
      positionCommissionBanner();
      positionModeToggleNearCharacter();
      syncCharRectToMain(true);
      requestAnimationFrame(() => {
        positionModeToggleNearCharacter();
        syncCharRectToMain(true);
      });
      if (state.showHitZones) renderHitZoneOverlay();
      state.ignoreMouse = null;

      if (displayMode === 'full' && active.skin.type === 'live2d') {
        renderer.adapter.setOathRing?.(!!active.ship?.oath);
        renderer.adapter.onStateChange = () => {
          if (state.showHitZones) renderHitZoneOverlay();
          renderCheatSheet();
          scheduleSaveL2dState();
        };
        renderer.adapter.onLimitTriggered = () => {
          spawnParticles('✨', 6);
          renderCheatSheet();
          scheduleSaveL2dState();
        };
        if (active.skin.voiceSkinId) {
          const expectedModeKey = modeKey;
          window.desktopAzur
            .getL2dRules(active.skin.voiceSkinId)
            .then((rules) => {
              if (state.loadedModeKey !== expectedModeKey) return;
              if (Array.isArray(rules) && renderer.mode === 'live2d') {
                renderer.adapter?.setInteractRules?.(rules);
                const stateKey = getCurrentL2dStateKey();
                const saved = stateKey ? state.appState?.l2dStates?.[stateKey] : null;
                if (saved) renderer.adapter?.importL2dState?.(saved);
                if (state.showHitZones) renderHitZoneOverlay();
                renderCheatSheet();
              }
            })
            .catch(() => {});
        }
      }

      if (isFirstLoad || skinChanged) {
        if (active.ship?.introduced === false) {
          triggerZoneInteraction('profile', true);
          window.desktopAzur.markShipIntroduced?.(active.ship.id).catch(() => {});
        } else {
          triggerZoneInteraction(isFirstLoad ? 'login' : 'switch', true);
        }
      } else {
        showBubble(
          displayMode === 'chibi'
            ? `${shipName} · Q版待机`
            : `${shipName} · ${active.skin.name}`,
          2400
        );
      }
      if (displayMode === 'full') {
        setTimeout(() => maybeCapturePreview(active), 350);
      } else if (displayMode === 'chibi' && !active.skin.chibiSpineEntryUrl && !state.sdRequestedKeys.has(skinKey)) {
        state.sdRequestedKeys.add(skinKey);
        window.desktopAzur
          .ensureChibiSpine?.({
            shipId: active.ship.id,
            skinId: active.skin.id,
            voiceSkinId: active.skin.voiceSkinId || '',
          })
          .catch(() => {});
      }
      renderCheatSheet();
    } catch (err) {
      if (state.loadedModeKey === modeKey) {
        state.loadedModeKey = '';
      }
      showBubble(`加载失败：${err?.message || err}`, 6500);
    }
  } else if (renderer.mode === 'live2d') {
    renderer.adapter?.setOathRing?.(!!active.ship?.oath);
    renderCheatSheet();
  }
}

function mapMotionToVoiceKey(motionName) {
  const m = String(motionName || '').toLowerCase();
  if (!m) return '';
  if (m.includes('main_1') || m.includes('main1')) return 'main1';
  if (m.includes('main_2') || m.includes('main2')) return 'main2';
  if (m.includes('main_3') || m.includes('main3')) return 'main3';
  if (m.includes('touch_special') || m === 'special') return 'touch2';
  if (m.includes('touch_head') || m === 'head') return 'headtouch';
  if (m.includes('touch_body')) return 'touch';
  return '';
}

async function triggerZoneInteraction(zone, skipParticlesOrOpts = false) {
  const active = state.appState?.active;
  if (!active?.ship || !active?.skin) return;

  const opts =
    typeof skipParticlesOrOpts === 'object' && skipParticlesOrOpts !== null
      ? skipParticlesOrOpts
      : { skipParticles: !!skipParticlesOrOpts, skipMotion: false };

  let effectiveZone = zone;
  const isUserTap = ['head', 'pat', 'special', 'body', 'drag'].includes(zone);
  if (isUserTap) {
    recordInteractionPulse();
    if (checkCrossDayLogin()) {
      effectiveZone = 'login';
    }
    if (zone === 'head' || zone === 'pat' || zone === 'body') {
      window.desktopAzur.gameInteract?.({ shipId: active.ship.id, zone }).catch(() => {});
    }
    if (zone === 'special') {
      const now = Date.now();
      state.specialStreak = now - state.lastSpecialAt < 5000 ? state.specialStreak + 1 : 1;
      state.lastSpecialAt = now;
    }
    if (focusState.active && focusState.phase === 'focus' && (zone === 'body' || zone === 'drag')) {
      effectiveZone = 'focus_poke';
    }
  }

  if (opts.requireIdle && !renderer.isIdle()) {
    return;
  }

  let playedMotion = '';
  const skipAutoMotion = ['login', 'home', 'idle', 'idle_low', 'idle_high', 'night', 'night_ide', 'propose', 'focus_start', 'focus_complete', 'focus_abort', 'break_end', 'switch'].includes(effectiveZone);
  if (!skipAutoMotion && !opts.skipMotion) {
    playedMotion = renderer.playInteraction(effectiveZone) || '';
  }
  const preferredKey = opts.preferredKey || mapMotionToVoiceKey(playedMotion);
  if (!skipAutoMotion && !opts.skipParticles) {
    const pSym = opts.particleSymbol || (effectiveZone === 'head' ? '💕' : effectiveZone === 'special' ? '💢' : '✨');
    const pCnt = opts.particleCount || 4;
    spawnParticles(pSym, pCnt);
  }

  const reqId = ++state.voiceReqId;
  try {
    const res = await window.desktopAzur.getInteractionVoice({
      shipId: active.ship.id,
      shipName: active.ship.name,
      enName: active.ship.enName,
      skinId: active.skin.id,
      skinName: active.skin.name,
      voiceSkinId: active.skin.voiceSkinId || '',
      isOath: !!active.ship?.oath,
      preferredKey,
      zone: effectiveZone,
    });
    if (reqId !== state.voiceReqId) return;
    // 异步语音返回后二次校验待机态：防止下载耗时期间角色已经切去走路/播动作
    if (opts.requireIdle && !renderer.isIdle()) {
      return;
    }
    let text = res?.text || '';
    if (opts.textSuffix && text) {
      text = `${text}${opts.textSuffix}`;
    } else if (opts.textOverride) {
      text = opts.textOverride;
    }
    if (effectiveZone === 'special' && state.specialStreak >= 3) {
      text = `${text}（连戳 ${state.specialStreak} 下了，脸都红透了…）`;
    }
    const muteForDnd =
      isEffectiveDnd() &&
      ['idle', 'idle_low', 'idle_high', 'night', 'night_ide', 'home'].includes(effectiveZone);
    if (muteForDnd) return;
    if (text) {
      if (res?.audioUrl) {
        const token = showBubble(text, 0, opts.actions || null);
        const started = playVoiceUrl(res.audioUrl, (reason) => {
          if (reason !== 'error') {
            scheduleBubbleHideAfter(token, opts.actions?.length ? 10000 : 1200);
          } else {
            scheduleBubbleHideAfter(token, opts.durationMs || estimateReadMs(text));
          }
        });
        if (!started) {
          scheduleBubbleHideAfter(token, opts.durationMs || estimateReadMs(text));
        }
      } else {
        showBubble(text, opts.durationMs || estimateReadMs(text), opts.actions || null);
      }
    } else if (res?.audioUrl) {
      playVoiceUrl(res.audioUrl);
    }
  } catch {}
}

function toggleDisplayMode() {
  const next = state.displayMode === 'chibi' ? 'full' : 'chibi';
  window.desktopAzur.setDisplayMode(next);
}

function syncWindowFocusable() {
  const needsKeyboard =
    !els.chatPanel.classList.contains('hidden') ||
    (els.focusCustomPanel && !els.focusCustomPanel.classList.contains('hidden'));
  window.desktopAzur.setFocusable?.(needsKeyboard);
}

function closePanels() {
  els.contextMenu.classList.add('hidden');
  els.menuFeedWrap?.classList.remove('open');
  syncCharRectToMain(true);
  els.menuDevToolsWrap?.classList.remove('open');
  els.menuFocusWrap?.classList.remove('open');
  els.chatPanel.classList.add('hidden');
  els.cheatSheetPanel?.classList.add('hidden');
  els.voicePoolPanel?.classList.add('hidden');
  els.focusCustomPanel?.classList.add('hidden');
  if (els.menuToggleCheatSheet) els.menuToggleCheatSheet.textContent = '📖 彩蛋秘籍';
  syncWindowFocusable();
}

function openChat() {
  closePanels();
  els.chatPanel.classList.remove('hidden');
  setMouseIgnore(false, true);
  syncWindowFocusable();
  els.chatInput.focus();
}

function appendChatMessage(role, text) {
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.textContent = text;
  els.chatLog.appendChild(div);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function updateHitAndHover(clientX, clientY) {
  // 右键菜单展开期间锁定不穿透，防止移入子菜单时被透明窗口吃掉事件
  if (!els.contextMenu.classList.contains('hidden')) {
    setMouseIgnore(false);
    return;
  }
  const overUI = isPointOverInteractiveUI(clientX, clientY);
  const overChar = !overUI && renderer.hitTest(clientX, clientY);
  setMouseIgnore(!(overUI || overChar));
  els.modeToggleBtn.classList.toggle('visible', overChar || overUI);
  if (overChar || overUI) {
    positionModeToggleNearCharacter();
  }

  if (
    overChar &&
    !state.dragging &&
    Date.now() > state.patCooldownUntil &&
    !(renderer.mode === 'live2d' && renderer.adapter?.isActionPlaying?.()) &&
    !(renderer.mode === 'live2d' && renderer.adapter?.findMatchingRule?.(clientX, clientY)) &&
    renderer.detectBodyZone(clientX, clientY) === 'head'
  ) {
    if (state.patLastX !== null && Date.now() - state.patLastTime < 500) {
      const dx = clientX - state.patLastX;
      if (Math.abs(dx) > 9) {
        const dir = dx > 0 ? 1 : -1;
        if (state.patDirection !== 0 && dir !== state.patDirection) {
          state.patChanges += 1;
          renderer.setPatEnjoy(true);
          if (state.patChanges >= 3) {
            state.patChanges = 0;
            state.patCooldownUntil = Date.now() + 2600;
            triggerZoneInteraction('head', { particleSymbol: '💕', particleCount: 5 });
          }
        }
        state.patDirection = dir;
        state.patLastX = clientX;
        state.patLastTime = Date.now();
      }
    } else {
      state.patLastX = clientX;
      state.patLastTime = Date.now();
      state.patChanges = 0;
    }
  }
}

els.modeToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleDisplayMode();
});

window.addEventListener('resize', () => {
  renderer.resize(window.innerWidth, window.innerHeight);
  if (!els.bubble.classList.contains('hidden')) positionBubbleNearCharacter();
  if (!els.commissionBanner?.classList.contains('hidden')) positionCommissionBanner();
  positionModeToggleNearCharacter();
  syncCharRectToMain(true);
  if (state.showHitZones) renderHitZoneOverlay();
});

// 监听跨不同 DPI 屏幕拖动导致的 devicePixelRatio 动态变化
(function watchDevicePixelRatio() {
  if (typeof window.matchMedia !== 'function') return;
  let mq = null;
  const bind = () => {
    mq?.removeEventListener?.('change', onChange);
    mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener?.('change', onChange);
  };
  const onChange = () => {
    renderer.resize(window.innerWidth, window.innerHeight);
    positionModeToggleNearCharacter();
    syncCharRectToMain(true);
    bind();
  };
  bind();
})();

window.addEventListener('blur', resetInteractionState);
window.desktopAzur.onResetInteraction?.(resetInteractionState);

window.addEventListener('mousemove', (e) => {
  state.hoverClientX = e.clientX;
  state.hoverClientY = e.clientY;
  renderer.onPointerMove(e.clientX, e.clientY);

  if (state.dragging) {
    // 关键防死锁：若左键已松开但 mouseup 在窗外丢失，立即重置拖拽状态！
    if ((e.buttons & 1) === 0) {
      resetInteractionState();
    } else {
      const dx = e.clientX - state.lastClientX;
      const dy = e.clientY - state.lastClientY;
      if (
        Math.abs(e.screenX - state.dragStartScreenX) > 14 ||
        Math.abs(e.screenY - state.dragStartScreenY) > 14
      ) {
        state.dragMoved = true;
      }
      state.lastScreenX = e.screenX;
      state.lastScreenY = e.screenY;
      state.lastClientX = e.clientX;
      state.lastClientY = e.clientY;

      if (state.dragMode === 'click-or-window' && state.dragMoved) {
        renderer.adapter?.onInteractUp?.(true);
        state.dragMode = 'window';
      }

      if (state.dragMode === 'offset') {
        renderer.addOffset(dx, dy);
        if (!els.bubble.classList.contains('hidden')) positionBubbleNearCharacter();
        positionModeToggleNearCharacter();
      } else if (state.dragMode === 'interact') {
        renderer.adapter?.onInteractMove?.(e.clientX, e.clientY);
      } else if (state.dragMode === 'window' && state.dragMoved && !state.nativeDragging) {
        // 移动超过阈值后再切换主进程 60fps 原生屏幕坐标拖动
        state.nativeDragging = true;
        renderer.setDragging(true);
        window.desktopAzur.startDrag?.(getCharDragRect());
        clearTimeout(state.dragPanicTimer);
        state.dragPanicTimer = setTimeout(() => {
          state.dragPanicTimer = null;
          if (!state.nativeDragging) return;
          if (Date.now() - state.lastDragPanicAt < 6000 || isEffectiveDnd()) return;
          state.lastDragPanicAt = Date.now();
          spawnParticles('💦', 3);
          triggerZoneInteraction('drag', { skipParticles: true, skipMotion: true });
        }, 520);
      }
      return;
    }
  }

  state.pendingMouse = { clientX: e.clientX, clientY: e.clientY };
  if (!state.hitRafId) {
    state.hitRafId = requestAnimationFrame(() => {
      state.hitRafId = 0;
      if (state.pendingMouse) {
        updateHitAndHover(state.pendingMouse.clientX, state.pendingMouse.clientY);
      }
    });
  }
});

// 改绑到 window：排除交互控件后，只要命中人物（含 Q 版）即可点击或拖动
window.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (e.target.closest?.('.ui-interactive')) return;
  if (!renderer.hitTest(e.clientX, e.clientY)) return;
  setMouseIgnore(false, true);
  if (!els.contextMenu.classList.contains('hidden')) {
    els.contextMenu.classList.add('hidden');
    syncCharRectToMain(true);
  }

  state.dragging = true;
  state.nativeDragging = false;
  state.dragMoved = false;

  const matchedDrags =
    renderer.mode === 'live2d' ? renderer.adapter?.findMatchingDrags?.(e.clientX, e.clientY) || [] : [];
  const activeDrags =
    renderer.mode === 'live2d' && (e.altKey || matchedDrags.length)
      ? renderer.adapter?.onInteractDown?.(e.clientX, e.clientY) || []
      : [];
  const hasDraggable = activeDrags.some((d) => renderer.adapter?.isDraggableRule?.(d));

  if (e.shiftKey) {
    state.dragMode = 'offset';
  } else if (e.altKey || hasDraggable) {
    state.dragMode = 'interact';
  } else if (activeDrags.length) {
    state.dragMode = 'click-or-window';
  } else {
    state.dragMode = 'window';
  }

  state.dragStartScreenX = e.screenX;
  state.dragStartScreenY = e.screenY;
  state.lastScreenX = e.screenX;
  state.lastScreenY = e.screenY;
  state.lastClientX = e.clientX;
  state.lastClientY = e.clientY;
  els.canvasMount.classList.add('dragging');
});

window.addEventListener('mouseup', (e) => {
  if (!state.dragging) return;
  clearTimeout(state.dragPanicTimer);
  state.dragPanicTimer = null;
  els.snapHint?.classList.add('hidden');
  const mode = state.dragMode;
  const moved = state.dragMoved;
  if (state.nativeDragging) {
    state.nativeDragging = false;
    renderer.setDragging(false);
    window.desktopAzur.endDrag?.(getCharDragRect());
  }
  state.dragging = false;
  els.canvasMount.classList.remove('dragging');
  if (mode === 'offset') {
    syncCharRectToMain(true);
  }

  if (mode === 'interact' || (mode === 'click-or-window' && !moved)) {
    const res = renderer.adapter?.onInteractUp?.(moved);
    if (state.showHitZones) renderHitZoneOverlay();

    if (res?.action) {
      // 对齐官方 live2d.lua：仅标准 head/special/body 动作播放对应语音；
      // touch_idle / touch_drag 等 L2D+ 彩蛋机关只播动画与粒子，不强行抢播随机语音！
      spawnParticles('✨', 4);
      const actLower = String(res.action).toLowerCase();
      if (actLower.includes('head')) {
        triggerZoneInteraction('head', { skipParticles: true, skipMotion: true });
      } else if (actLower.includes('special')) {
        triggerZoneInteraction('special', { skipParticles: true, skipMotion: true });
      } else if (actLower.includes('body')) {
        triggerZoneInteraction('body', { skipParticles: true, skipMotion: true });
      }
      renderCheatSheet();
      scheduleSaveL2dState();
    } else if (res?.paramChanged) {
      // circle: true / type: 7 / 纯拖拽参数变化：只给轻粒子反馈，不抢播语音也不打断动画
      spawnParticles('✨', 3);
      renderCheatSheet();
      scheduleSaveL2dState();
    } else if (moved) {
      if (renderer.mode === 'live2d' && renderer.adapter?.isActionPlaying?.()) return;
      triggerZoneInteraction('drag');
    } else {
      if (renderer.mode === 'live2d' && renderer.adapter?.isActionPlaying?.()) return;
      const zone = renderer.detectBodyZone(e.clientX, e.clientY);
      triggerZoneInteraction(zone);
    }
  } else if (!moved) {
    if (renderer.mode === 'live2d' && renderer.adapter?.isActionPlaying?.()) return;
    const zone = renderer.detectBodyZone(e.clientX, e.clientY);
    triggerZoneInteraction(zone);
  }
});

els.canvasMount.addEventListener('dblclick', (e) => {
  if (!renderer.hitTest(e.clientX, e.clientY)) return;
  openChat();
});

window.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey) e.preventDefault();
  },
  { passive: false }
);

els.canvasMount.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    if (!renderer.hitTest(e.clientX, e.clientY)) return;
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    state.scale = Math.min(3.5, Math.max(0.35, +(state.scale + delta).toFixed(2)));
    renderer.setScale(state.scale);
    if (!els.bubble.classList.contains('hidden')) positionBubbleNearCharacter();
    positionModeToggleNearCharacter();
    if (state.showHitZones) renderHitZoneOverlay();
    clearTimeout(state.scaleSaveTimer);
    const nextScale = state.scale;
    state.scaleSaveTimer = setTimeout(() => {
      window.desktopAzur.saveScale(nextScale);
    }, 160);
  },
  { passive: false }
);

window.addEventListener('contextmenu', (e) => {
  const hitChar = renderer.hitTest(e.clientX, e.clientY);
  const hitToggle = e.target === els.modeToggleBtn || els.modeToggleBtn.contains(e.target);
  if (!hitChar && !hitToggle) return;
  e.preventDefault();
  setMouseIgnore(false, true);
  renderFeedMenu();
  const menu = els.contextMenu;
  els.menuFeedWrap?.classList.remove('open', 'flip-left', 'flip-up');
  els.menuDevToolsWrap?.classList.remove('open', 'flip-left', 'flip-up');
  els.menuFocusWrap?.classList.remove('open', 'flip-left', 'flip-up');
  menu.classList.remove('hidden');
  setMouseIgnore(false, true);
  syncCharRectToMain(true);
  const maxLeft = window.innerWidth - menu.offsetWidth - 10;
  const maxTop = window.innerHeight - menu.offsetHeight - 10;
  const left = Math.max(10, Math.min(e.clientX, maxLeft));
  const top = Math.max(10, Math.min(e.clientY, maxTop));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  if (left + menu.offsetWidth + 220 > window.innerWidth) {
    els.menuFeedWrap?.classList.add('flip-left');
    els.menuDevToolsWrap?.classList.add('flip-left');
    els.menuFocusWrap?.classList.add('flip-left');
  }
  if (top + menu.offsetHeight + 170 > window.innerHeight) {
    els.menuFeedWrap?.classList.add('flip-up');
    els.menuDevToolsWrap?.classList.add('flip-up');
    els.menuFocusWrap?.classList.add('flip-up');
  }
});

let subMenuHideTimer = null;
function bindSubMenu(wrap, trigger, otherWraps = []) {
  if (!wrap) return;
  const closeOthers = () => otherWraps.forEach((w) => w?.classList.remove('open'));
  wrap.addEventListener('mouseenter', () => {
    clearTimeout(subMenuHideTimer);
    closeOthers();
    wrap.classList.add('open');
  });
  wrap.addEventListener('mouseleave', () => {
    clearTimeout(subMenuHideTimer);
    subMenuHideTimer = setTimeout(() => {
      wrap.classList.remove('open');
    }, 180);
  });
  trigger?.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(subMenuHideTimer);
    closeOthers();
    wrap.classList.toggle('open');
  });
}
bindSubMenu(els.menuFeedWrap, els.menuFeedTrigger, [els.menuDevToolsWrap, els.menuFocusWrap]);
bindSubMenu(els.menuDevToolsWrap, els.menuDevToolsTrigger, [els.menuFeedWrap, els.menuFocusWrap]);
bindSubMenu(els.menuFocusWrap, els.menuFocusTrigger, [els.menuFeedWrap, els.menuDevToolsWrap]);

// 防止 focusable:false 透明窗右键菜单展开后，用户移到窗外切别的应用导致菜单卡死锁穿透
els.contextMenu.addEventListener('mouseenter', () => {
  clearTimeout(state.contextMenuLeaveTimer);
});
els.contextMenu.addEventListener('mouseleave', () => {
  clearTimeout(state.contextMenuLeaveTimer);
  state.contextMenuLeaveTimer = setTimeout(() => {
    if (!els.contextMenu.classList.contains('hidden')) {
      els.contextMenu.classList.add('hidden');
      els.menuFeedWrap?.classList.remove('open');
      els.menuDevToolsWrap?.classList.remove('open');
      els.menuFocusWrap?.classList.remove('open');
      syncCharRectToMain(true);
      updateHitAndHover(state.hoverClientX, state.hoverClientY);
    }
  }, 600);
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePanels();
});

window.addEventListener('mousedown', (e) => {
  if (!els.contextMenu.classList.contains('hidden') && !els.contextMenu.contains(e.target)) {
    clearTimeout(subMenuHideTimer);
    els.contextMenu.classList.add('hidden');
    els.menuFeedWrap?.classList.remove('open');
    els.menuDevToolsWrap?.classList.remove('open');
    els.menuFocusWrap?.classList.remove('open');
    updateHitAndHover(e.clientX, e.clientY);
  }
});

// 右键菜单 → 投喂图标直接点击投喂（不关闭右键菜单，方便连点）
els.mfFoodGrid?.addEventListener('mousedown', async (e) => {
  if (e.button !== 0) return;
  const btn = e.target.closest('button[data-feed-id]');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  const foodId = btn.dataset.feedId;
  const activeShipId = state.appState?.active?.ship?.id || '';
  const res = await window.desktopAzur.gameFeedFood?.({ shipId: activeShipId, foodId });
  if (res?.ok) {
    spawnParticles('✨', 4);
    showBubble(`吃到了${res.food.name}，后宅存粮 +${res.food.supply.toLocaleString()}~`, 3200);
  } else if (res?.reason === 'full') {
    showBubble('存粮已满，等消化一会儿再喂嘛。', 2800);
  } else if (res?.reason === 'empty') {
    showBubble(res.error || '库存不足啦。', 2400);
  }
});

// 改用 mousedown 响应菜单点击，避免透明非聚焦窗口上首次点击吞掉 click 事件
els.contextMenu.addEventListener('mousedown', async (e) => {
  if (e.button !== 0) return;
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  const action = btn.dataset.action;
  clearTimeout(subMenuHideTimer);
  els.contextMenu.classList.add('hidden');
  els.menuFeedWrap?.classList.remove('open');
  syncCharRectToMain(true);
  els.menuDevToolsWrap?.classList.remove('open');
  els.menuFocusWrap?.classList.remove('open');

  if (action === 'open-hub') {
    window.desktopAzur.openHub('dock');
  } else if (action === 'next-secretary') {
    const ok = await window.desktopAzur.nextSecretary();
    if (!ok) showBubble('目前只有 1 位秘书舰', 3000);
  } else if (action === 'focus-15') {
    startFocus(15);
  } else if (action === 'focus-30') {
    startFocus(30);
  } else if (action === 'focus-60') {
    startFocus(60);
  } else if (action === 'focus-custom') {
    els.focusCustomMinutes.value = String(focusState.lastMinutes || 30);
    els.focusCustomPanel?.classList.remove('hidden');
    setMouseIgnore(false, true);
    syncWindowFocusable();
    els.focusCustomMinutes?.focus();
    els.focusCustomMinutes?.select();
  } else if (action === 'focus-pause') {
    togglePauseFocus();
  } else if (action === 'focus-stop') {
    stopFocus(true);
  } else if (action === 'toggle-hitzones') {
    await window.desktopAzur.toggleHitZones();
  } else if (action === 'toggle-cheatsheet') {
    toggleCheatSheet();
  } else if (action === 'toggle-voicepool') {
    openVoicePoolPanel();
  } else if (action === 'toggle-bg') {
    const res = renderer.adapter?.toggleAutoHideBackground?.();
    if (res?.matched) {
      els.menuToggleBg.textContent = res.hidden ? '✨ 显示背景' : '✨ 隐藏背景';
      showBubble(`已${res.hidden ? '隐藏' : '恢复'} ${res.matched} 个背景层`, 2800);
    } else {
      showBubble('当前模型未匹配到背景层', 2800);
    }
  } else if (action === 'reset-all') {
    renderer.resetView();
    state.scale = 1;
    window.desktopAzur.saveScale(1);
    const key = getCurrentL2dStateKey();
    if (renderer.mode === 'live2d' && renderer.adapter?.resetL2dState) {
      renderer.adapter.resetL2dState();
      if (key) window.desktopAzur.resetL2dState?.(key);
    }
    if (!els.bubble.classList.contains('hidden')) positionBubbleNearCharacter();
    if (state.showHitZones) renderHitZoneOverlay();
    renderCheatSheet();
    showBubble('已重置视图与模型姿势', 2200);
  } else if (action === 'hide') {
    window.desktopAzur.hideWindow();
  }

  requestAnimationFrame(() => updateHitAndHover(e.clientX, e.clientY));
});

els.chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = els.chatInput.value.trim();
  if (!text) return;
  els.chatInput.value = '';
  appendChatMessage('user', text);
  state.chatHistory.push({ role: 'user', content: text });

  showBubble('……', 0);
  const res = await window.desktopAzur.chatWithAI({
    message: text,
    history: state.chatHistory.slice(0, -1),
  });

  if (res.ok) {
    appendChatMessage('assistant', res.reply);
    state.chatHistory.push({ role: 'assistant', content: res.reply });
    renderer.playInteraction('body');
    showBubble(res.reply, 6500);
  } else {
    showBubble(`通讯受阻：${res.error}`, 5500);
  }
});

els.chatClose.addEventListener('click', () => {
  els.chatPanel.classList.add('hidden');
  syncWindowFocusable();
});
els.cheatSheetClose?.addEventListener('click', () => toggleCheatSheet(false));
els.voicePoolClose?.addEventListener('click', () => openVoicePoolPanel(false));
els.vpResetDefault?.addEventListener('click', async () => {
  const key = state.voiceCatalogData?.skinPoolKey;
  if (!key) return;
  await window.desktopAzur.saveVoicePool?.({ skinPoolKey: key, enabledKeys: null });
  await loadAndRenderVoicePool();
  showBubble('已恢复默认随机语音池', 2000);
});
els.voicePoolBody?.addEventListener('change', async (e) => {
  const cb = e.target.closest('input[data-vp-key]');
  if (!cb || !state.voiceCatalogData?.skinPoolKey) return;
  const checked = [...els.voicePoolBody.querySelectorAll('input[data-vp-key]:checked')].map(
    (el) => el.dataset.vpKey
  );
  await window.desktopAzur.saveVoicePool?.({
    skinPoolKey: state.voiceCatalogData.skinPoolKey,
    enabledKeys: checked,
  });
  els.voicePoolMeta.textContent = `自定义 · 已选 ${checked.length}/${state.voiceCatalogData.items.length}`;
});
els.voicePoolBody?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-vp-preview]');
  if (!btn) return;
  const voiceKey = btn.dataset.vpPreview;
  const active = state.appState?.active;
  if (!active?.ship || !active?.skin) return;
  const res = await window.desktopAzur.previewVoice?.({
    shipId: active.ship.id,
    skinId: active.skin.id,
    voiceSkinId: active.skin.voiceSkinId || '',
    voiceKey,
    isOath: !!active.ship?.oath,
  });
  if (res?.text) {
    const token = showBubble(res.text, 0);
    if (res.audioUrl) {
      const ok = playVoiceUrl(res.audioUrl, (reason) => {
        scheduleBubbleHideAfter(token, reason !== 'error' ? 1200 : estimateReadMs(res.text));
      });
      if (!ok) scheduleBubbleHideAfter(token, estimateReadMs(res.text));
    } else {
      scheduleBubbleHideAfter(token, estimateReadMs(res.text));
    }
  }
});
els.vpDbgAff20?.addEventListener('click', async () => {
  const id = state.appState?.active?.ship?.id;
  if (!id) return;
  const res = await window.desktopAzur.gameDebugAdjust?.({ shipId: id, patch: { addAffection: 20 } });
  showBubble(`[调试] 亲密度 -> ${res?.affection}`, 2000);
});
els.vpDbgAff100?.addEventListener('click', async () => {
  const id = state.appState?.active?.ship?.id;
  if (!id) return;
  const res = await window.desktopAzur.gameDebugAdjust?.({ shipId: id, patch: { setAffection: 100 } });
  showBubble(`[调试] 亲密度已设为 ${res?.affection}`, 2000);
});
els.vpDbgCoin1000?.addEventListener('click', async () => {
  const id = state.appState?.active?.ship?.id;
  const res = await window.desktopAzur.gameDebugAdjust?.({ shipId: id, patch: { addCoins: 1000 } });
  showBubble(`[调试] 物资 -> ${res?.coins}`, 2000);
});
els.csToggleHitZones?.addEventListener('click', () => window.desktopAzur.toggleHitZones());
els.csResetPose?.addEventListener('click', () => resetCurrentL2dPose());
els.cheatSheetPanel?.querySelectorAll('[data-cs-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.cheatSheetFilter = btn.dataset.csFilter || 'active';
    els.cheatSheetPanel.querySelectorAll('[data-cs-filter]').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    renderCheatSheet();
  });
});

els.focusBtnPause?.addEventListener('click', (e) => {
  e.stopPropagation();
  togglePauseFocus();
});
els.focusBtnStop?.addEventListener('click', (e) => {
  e.stopPropagation();
  stopFocus(true);
});
els.focusCustomForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const mins = Number(els.focusCustomMinutes?.value) || 30;
  els.focusCustomPanel?.classList.add('hidden');
  syncWindowFocusable();
  startFocus(mins);
});
els.focusCustomCancel?.addEventListener('click', () => {
  els.focusCustomPanel?.classList.add('hidden');
  syncWindowFocusable();
});
els.cbClose?.addEventListener('click', (e) => {
  e.stopPropagation();
  hideCommissionBanner();
});

function formatIdeName(proc, title) {
  const p = String(proc || '').toLowerCase();
  if (p === 'code' || p === 'code - insiders' || /visual studio code/i.test(title || '')) return 'VS Code';
  if (p === 'cursor' || /cursor/i.test(title || '')) return 'Cursor';
  if (p === 'windsurf') return 'Windsurf';
  if (p === 'antigravity') return 'Antigravity';
  if (p.startsWith('idea')) return 'IntelliJ IDEA';
  if (p.startsWith('pycharm')) return 'PyCharm';
  if (p.startsWith('webstorm')) return 'WebStorm';
  if (p.startsWith('goland')) return 'GoLand';
  if (p.startsWith('clion')) return 'CLion';
  if (p.startsWith('rider')) return 'Rider';
  if (p === 'devenv') return 'Visual Studio';
  if (p === 'sublime_text') return 'Sublime Text';
  if (p === 'zed') return 'Zed';
  return proc || '代码编辑器';
}

function checkLateNightIdeEasterEgg(ctx) {
  if (!ctx?.isIde) return false;
  if (state.appState?.window?.activityAware === false) return false;
  const hour = new Date().getHours();
  if (hour < 23 && hour >= 5) return false;
  if (isEffectiveDnd() || focusState.active || state.dragging) return false;
  if (!state.appState?.active?.skin || !els.chatPanel.classList.contains('hidden')) return false;
  if (Date.now() - state.lastNightIdeAt < 45 * 60 * 1000) return false;

  state.lastNightIdeAt = Date.now();
  state.lastNightCareAt = Date.now();
  const ideLabel = formatIdeName(ctx.fgProc, ctx.fgTitle);
  const hh = String(hour).padStart(2, '0');
  const mm = String(new Date().getMinutes()).padStart(2, '0');
  // 严格静音纯文字气泡，不再硬拼不匹配的战斗受损原声
  showBubble(`都 ${hh}:${mm} 了还在盯 ${ideLabel} 写代码呀，快去睡觉啦~`, 5800);
  return true;
}

function getTodayDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function checkCrossDayLogin() {
  const today = getTodayDateKey();
  if (state.lastLoginDateKey && state.lastLoginDateKey !== today) {
    state.lastLoginDateKey = today;
    return true;
  }
  state.lastLoginDateKey = today;
  return false;
}

function handleActivityReaction(ctx) {
  const enabled = state.appState?.window?.activityAware !== false;
  const cat = enabled ? (ctx?.activity || 'idle') : 'idle';
  const prevCat = state.lastActivityCat;
  state.lastActivityCat = cat;

  // 写代码或看视频时 Q版安静坐下陪班
  renderer.setActivityPosture?.(cat === 'coding' || cat === 'video' ? 'sit' : 'normal');

  const now = Date.now();
  if (!enabled || focusState.active || state.dragging) return;
  if (!state.appState?.active?.skin || !els.chatPanel.classList.contains('hidden')) return;

  // 进入游戏：助威喊话（允许在全屏切入瞬间播放，冷却 10 分钟）
  if (prevCat !== 'game' && cat === 'game') {
    state.gameStartedAt = now;
    if (now - state.lastGameCheerAt >= 10 * 60 * 1000) {
      state.lastGameCheerAt = now;
      triggerZoneInteraction('battle_cheer', { skipParticles: true, skipMotion: true });
    }
    return;
  }

  // 退出游戏回到桌面：延迟 1.2s 在 mvp 与 home 间 50/50 轮换（游玩 >= 30s，冷却 3 分钟）
  if (prevCat === 'game' && cat !== 'game') {
    const playedMs = state.gameStartedAt ? now - state.gameStartedAt : 0;
    state.gameStartedAt = 0;
    if (playedMs >= 30 * 1000 && now - state.lastGameReturnAt >= 3 * 60 * 1000) {
      state.lastGameReturnAt = now;
      setTimeout(() => {
        if (isEffectiveDnd() || focusState.active || state.dragging) return;
        const zone = Math.random() < 0.5 ? 'mvp' : 'home';
        triggerZoneInteraction(zone, { skipParticles: true, skipMotion: true, requireIdle: true });
      }, 1200);
    }
    return;
  }

  if (isEffectiveDnd()) return;

  if (cat === 'coding') {
    if (!state.codingStartAt || prevCat !== 'coding') state.codingStartAt = now;
    if (now - state.codingStartAt > 90 * 60 * 1000 && now - state.lastCodingBreakTipAt > 60 * 60 * 1000) {
      state.lastCodingBreakTipAt = now;
      showBubble('连着写好久代码啦，起身活动一下肩膀喝口水吧。', 5500);
    }
  } else {
    state.codingStartAt = 0;
  }

  if (cat === 'browse') {
    if (!state.browseStartAt || prevCat !== 'browse') state.browseStartAt = now;
    if (now - state.browseStartAt > 25 * 60 * 1000 && now - state.lastBrowseTipAt > 45 * 60 * 1000) {
      state.lastBrowseTipAt = now;
      showBubble('逛了好一会儿啦，是不是在偷偷摸鱼呀？', 4800);
    }
  } else {
    state.browseStartAt = 0;
  }
}

function syncMusicNotesLoop() {
  clearTimeout(state.musicNoteTimer);
  state.musicNoteTimer = null;
  if (!state.mediaPlaying) return;
  const nextDelay = 2800 + Math.random() * 1400;
  state.musicNoteTimer = setTimeout(() => {
    if (
      state.mediaPlaying &&
      !isEffectiveDnd() &&
      !state.dragging &&
      !focusState.active &&
      state.appState?.active?.skin
    ) {
      spawnParticles(Math.random() < 0.5 ? '🎵' : '🎶', 1);
    }
    syncMusicNotesLoop();
  }, nextDelay);
}

window.desktopAzur.onStateUpdated((nextState) => syncState(nextState, false));
window.desktopAzur.onRemind((msg) => {
  renderer.playInteraction('body');
  showBubble(msg, 8500);
});
window.desktopAzur.onOathVoice?.((payload) => {
  if (!payload) return;
  if (payload.text) {
    if (payload.audioUrl) {
      const token = showBubble(payload.text, 0);
      const started = playVoiceUrl(payload.audioUrl, (reason) => {
        if (reason !== 'error') {
          scheduleBubbleHideAfter(token, 1200);
        } else {
          scheduleBubbleHideAfter(token, estimateReadMs(payload.text, 6500));
        }
      });
      if (!started) {
        scheduleBubbleHideAfter(token, estimateReadMs(payload.text, 6500));
      }
    } else {
      showBubble(payload.text, estimateReadMs(payload.text, 6500));
    }
  } else if (payload.audioUrl) {
    playVoiceUrl(payload.audioUrl);
  }
});
window.desktopAzur.onWelcomeBack?.(() => {
  if (isEffectiveDnd() || focusState.active) return;
  if (Date.now() - state.lastWelcomeBackAt < 10000) return;
  state.lastWelcomeBackAt = Date.now();
  const zone = checkCrossDayLogin() ? 'login' : 'home';
  triggerZoneInteraction(zone, { skipParticles: true, skipMotion: true, requireIdle: true });
});
window.desktopAzur.onVoiceEvent?.((payload) => {
  if (!payload?.zone) return;
  if (isEffectiveDnd() || state.isHiddenByUser) return;
  if (focusState.active && payload.zone !== 'hp_warning') return;
  triggerZoneInteraction(payload.zone, {
    skipParticles: true,
    skipMotion: true,
    requireIdle: payload.zone === 'mail' || payload.zone === 'hp_warning',
  });
});
window.desktopAzur.onDesktopContext?.((ctx) => {
  if (!ctx) return;
  state.desktopCtx = ctx;
  state.autoDndByFullscreen = !!ctx.sameDisplayFullscreen;
  syncRenderSuspension();
  const nextMedia = !!ctx.mediaPlaying;
  if (state.mediaPlaying !== nextMedia) {
    state.mediaPlaying = nextMedia;
    renderer.setMusicMode(nextMedia);
    syncMusicNotesLoop();
  }
  handleActivityReaction(ctx);
  checkLateNightIdeEasterEgg(ctx);
});
window.desktopAzur.onVisibilityChange?.((info) => {
  const nextHidden = info?.visible === false;
  state.isHiddenByUser = nextHidden;
  if (nextHidden) {
    document.body.style.visibility = 'hidden';
    document.body.style.opacity = '0';
  } else {
    document.body.style.visibility = '';
    document.body.style.opacity = '';
  }
  syncRenderSuspension();
  if (nextHidden && info?.reason === 'manual-hide') {
    state.manualHiddenSinceAt = Date.now();
  } else if (!nextHidden) {
    state.ignoreMouse = null;
    syncCharRectToMain(true);
    if (
      state.manualHiddenSinceAt > 0 &&
      Date.now() - state.manualHiddenSinceAt >= 2 * 60 * 60 * 1000
    ) {
      state.manualHiddenSinceAt = 0;
      state.lastLoginDateKey = getTodayDateKey();
      setTimeout(() => {
        if (!isEffectiveDnd() && !focusState.active) {
          triggerZoneInteraction('login', { skipParticles: true, skipMotion: true });
        }
      }, 450);
    } else if (info?.reason === 'manual-show') {
      state.manualHiddenSinceAt = 0;
    }
  }
});
window.desktopAzur.onSnapPreview?.((info) => {
  if (!els.snapHint) return;
  if (info?.active && state.nativeDragging) {
    const shortTitle = String(info.title || '').trim().slice(0, 14);
    els.snapHint.textContent = shortTitle
      ? `🧲 松手趴在「${shortTitle}」顶边`
      : '🧲 松手即可趴在窗口顶边';
    const b = renderer.getBounds();
    if (b) {
      const cx = Math.max(100, Math.min(b.x + b.width / 2, window.innerWidth - 100));
      const top = Math.max(8, Math.min(b.y - 34, window.innerHeight - 34));
      els.snapHint.style.left = `${Math.round(cx)}px`;
      els.snapHint.style.top = `${Math.round(top)}px`;
    }
    els.snapHint.classList.remove('hidden');
  } else {
    els.snapHint.classList.add('hidden');
  }
});
window.desktopAzur.onDockState?.((info) => {
  state.docked = !!info?.docked;
  renderer.setDocked(state.docked);
  els.snapHint?.classList.add('hidden');
  if (!els.bubble.classList.contains('hidden')) positionBubbleNearCharacter();
  if (!els.commissionBanner?.classList.contains('hidden')) positionCommissionBanner();
  positionModeToggleNearCharacter();
  if (state.docked && !isEffectiveDnd() && !focusState.active && els.bubble.classList.contains('hidden')) {
    showBubble('趴好啦，让我悄悄看看你在忙什么~', 2600);
  }
});

window.addEventListener('error', (e) => {
  window.desktopAzur?.logEvent?.('ERROR', 'RENDER', '渲染进程未捕获错误', {
    message: e?.message || String(e),
    source: e?.filename || '',
    line: e?.lineno || 0,
    col: e?.colno || 0,
  });
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e?.reason;
  window.desktopAzur?.logEvent?.('ERROR', 'RENDER', '渲染进程未处理 Promise 拒绝', {
    message: r?.message || String(r),
    stack: r?.stack || '',
  });
});

scheduleIdleChatter();

if (typeof navigator?.getBattery === 'function') {
  navigator
    .getBattery()
    .then((bat) => {
      const checkBattery = () => {
        if (bat.charging || bat.level > 0.25) {
          state.lowBatteryWarned = false;
          return;
        }
        if (
          !bat.charging &&
          bat.level > 0 &&
          bat.level <= 0.2 &&
          !state.lowBatteryWarned &&
          Date.now() - state.lastBatteryWarnAt >= 30 * 60 * 1000
        ) {
          state.lowBatteryWarned = true;
          state.lastBatteryWarnAt = Date.now();
          if (!isEffectiveDnd() && !state.isHiddenByUser && !focusState.active) {
            triggerZoneInteraction('hp_warning', {
              skipParticles: true,
              skipMotion: true,
              requireIdle: true,
            });
          }
        }
      };
      bat.addEventListener('levelchange', checkBattery);
      bat.addEventListener('chargingchange', checkBattery);
      checkBattery();
    })
    .catch(() => {});
}

(async () => {
  const initial = await window.desktopAzur.getState();
  await syncState(initial, true);
})();
