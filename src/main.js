const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  globalShortcut,
  nativeImage,
  dialog,
  screen,
  powerMonitor,
  shell,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { createDockStore } = require('./core/dockStore');
const { SupplyService } = require('./core/supplyService');
const { VoiceService } = require('./core/voiceService');
const gameService = require('./core/gameService');
const { DesktopSensor } = require('./core/desktopSensor');
const { startLocalAssetServer } = require('./core/assetServer');
const { createLogger } = require('./core/logger');
const { attachSelfCheck } = require('./selfCheck');
const {
  PET_BASE_W,
  PET_BASE_H,
  copyDirRecursive,
  walkFiles,
  isBadPreviewRel,
  pickShipPrimarySkin,
  isPathInsideRoot,
  fetchBufferWithTimeout,
} = require('./core/sharedUtils');

let logger = null;

// 全局未捕获异常兜底，防止偶发 I/O 或管道异常直接炸崩桌宠
process.on('uncaughtException', (err) => {
  console.error('[DesktopAzur] uncaughtException:', err?.stack || err);
  logger?.error('MAIN', 'uncaughtException', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[DesktopAzur] unhandledRejection:', reason?.stack || reason);
  logger?.error('MAIN', 'unhandledRejection', reason instanceof Error ? reason : { reason: String(reason) });
});

// 单实例锁：防止重复双击开出多个桌宠并发写 dock.json
const isSelfCheck = process.env.DESKTOP_AZUR_SELF_CHECK === '1';
const gotSingleInstanceLock = isSelfCheck ? true : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

// 启动前读取独显偏好开关，必须在 app.whenReady() 前注入 Chromium 启动参数
let preferDiscreteGpu = false;
try {
  const earlyDockPath = path.join(app.getPath('userData'), 'dock.json');
  if (fs.existsSync(earlyDockPath)) {
    const earlyDock = JSON.parse(fs.readFileSync(earlyDockPath, 'utf-8'));
    preferDiscreteGpu = !!earlyDock?.window?.preferDiscreteGpu;
  }
} catch {}
if (preferDiscreteGpu) {
  app.commandLine.appendSwitch('force_high_performance_gpu');
}

let petWindow = null;
let hubWindow = null;
let tray = null;
let assetServer = null;
let assetPort = 0;
let store = null;
let voiceService = null;
let supplyService = null;
let rotationTimer = null;
let gameTickTimer = null;
let afkCheckTimer = null;
let wasLongAfk = false;
let lastHpWarningAt = 0;
let lastMailVoiceAt = 0;
let unreadBaselineReady = false;
const lastUnreadCounts = new Map();
let isWindowLocked = false;
let isPetHiddenByUser = false;
let isPetHiddenByFullscreen = false;
let isPetHidden = false;
let lastMouseIgnore = true;
let lastRendererMouseIpcAt = 0;
let cursorGuardTimer = null;
let lastCursorGuardLogAt = 0;
let resumeReinforceTimer = null;
let latestUiRects = [];
let latestHasOpenPanel = false;
let mediaFalseStreak = 0;
let lastSmoothedMedia = false;
let lastMediaSource = '';
let latestActivityContext = { category: 'idle', proc: '', title: '' };
let desktopSensor = null;
let lastSensorDpiAware = true;
const ALGWIKI_CHAR_BASE = 'https://algwiki.moe/assets/char';
const sdFetchInFlight = new Map();
const sdFetchFailed = new Set();

function parseAtlasPngNames(atlasText) {
  const pngNames = [];
  const seen = new Set();
  for (const line of String(atlasText || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^[a-zA-Z0-9._-]+\.png$/i.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      pngNames.push(trimmed);
    }
  }
  return pngNames;
}

function isSdSkelComplete(absSkel) {
  try {
    if (!absSkel || !fs.existsSync(absSkel) || fs.statSync(absSkel).size <= 256) return false;
    const absDir = path.dirname(absSkel);
    const base = path.basename(absSkel, '.skel');
    const absAtlas = path.join(absDir, `${base}.atlas`);
    if (!fs.existsSync(absAtlas) || fs.statSync(absAtlas).size <= 32) return false;
    const atlasText = fs.readFileSync(absAtlas, 'utf-8');
    const pngNames = parseAtlasPngNames(atlasText);
    if (!pngNames.length) pngNames.push(`${base}.png`);
    return pngNames.every((name) => {
      const p = path.join(absDir, name);
      return fs.existsSync(p) && fs.statSync(p).size > 256;
    });
  } catch {
    return false;
  }
}

async function downloadSdPrefabToCache(prefab) {
  const safeName = String(prefab || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!safeName) return '';
  const relDir = path.posix.join('sd_cache', safeName);
  const absDir = path.join(store.modelsRoot, 'sd_cache', safeName);
  const relSkel = path.posix.join(relDir, `${safeName}.skel`);
  const absSkel = path.join(absDir, `${safeName}.skel`);
  const absAtlas = path.join(absDir, `${safeName}.atlas`);

  if (isSdSkelComplete(absSkel)) {
    return relSkel;
  }

  try {
    const atlasBuf = await fetchBufferWithTimeout(`${ALGWIKI_CHAR_BASE}/${safeName}.atlas`, 10000);
    const atlasText = atlasBuf.toString('utf-8');
    if (atlasBuf.length <= 32 || !atlasText.includes('.png')) return '';

    const pngNames = parseAtlasPngNames(atlasText);
    if (!pngNames.length) pngNames.push(`${safeName}.png`);

    const skelBuf = await fetchBufferWithTimeout(`${ALGWIKI_CHAR_BASE}/${safeName}.skel`, 12000);
    if (skelBuf.length <= 256) return '';

    const pngBuffers = await Promise.all(
      pngNames.map(async (pngName) => ({
        pngName,
        buf: await fetchBufferWithTimeout(`${ALGWIKI_CHAR_BASE}/${encodeURIComponent(pngName)}`, 12000),
      }))
    );
    if (pngBuffers.some((p) => p.buf.length <= 256)) return '';

    fs.mkdirSync(absDir, { recursive: true });
    fs.writeFileSync(absAtlas, atlasBuf);
    fs.writeFileSync(absSkel, skelBuf);
    for (const { pngName, buf } of pngBuffers) {
      fs.writeFileSync(path.join(absDir, pngName), buf);
    }
    return relSkel;
  } catch {
    return '';
  }
}
let dragTimer = null;
let dragStartCursor = null;
let dragStartBounds = null;
let dragCharRect = null;
let lastKnownCharRect = null;
let movedSaveTimer = null;
let dockedTarget = null;
let dropFallTimer = null;
let lastSnapPreviewKey = '';
let lastDesktopCtxKey = '';
let latestDipWindows = [];

const IDE_PROC_RE = /^(code|code - insiders|cursor|windsurf|antigravity|idea64|idea|pycharm64|pycharm|webstorm64|webstorm|goland64|goland|clion64|clion|rider64|rider|devenv|sublime_text|zed|eclipse|androidstudio64|studio64|fleet|windowsterminal|powershell|pwsh|cmd|wt)$/i;
const VIDEO_PROC_RE = /^(potplayermini64|potplayermini|mpv|vlc|mpc-hc64|mpc-hc|bilibili|qqtv|iqiyi|youku|netflix|emby|jellyfin)$/i;
const VIDEO_TITLE_RE = /(bilibili|哔哩哔哩|youtube|netflix|twitch|爱奇艺|腾讯视频|优酷|芒果tv|斗鱼|虎牙|番剧)/i;
const OFFICE_PROC_RE = /^(winword|excel|powerpnt|wps|wpp|et|obsidian|notion|typora|logseq|acrobat|acroread|foxitpdfreader|sumatrapdf|onenote)$/i;
const BROWSE_TITLE_RE = /(贴吧|微博|知乎|小红书|豆瓣|nga|v2ex|reddit|twitter|x\.com|tieba|weibo|zhihu)/i;
const GAME_PROC_RE = /^(genshinimpact|yuanshen|starrail|zenlesszonezero|azurlane|arknights|bluearchive|wutheringwaves|cs2|dota2|leagueclient|valorant|overwatch|eldenring|cyberpunk2077|steam|epicgameslauncher)$/i;
const MUSIC_PLAYER_PROC_RE = /^(cloudmusic|neteasemusic|qqmusic|kugou|kwmusic|kuwo|qishuimusic|sodamusic|douyinmusic|spotify|applemusic|itunes|foobar2000|musicbee|aimp|winamp|yesplaymusic|lx-music-desktop|lxmusic|musicfree|splayer|hyplayer|cider|tidal|deezer|youtubemusic|youtube music|pear-desktop|dopamine|clementine|strawberry|audacious|feishin|music\.ui|microsoft\.media\.player)$/i;
const MAIL_CHAT_PROC_RE = /^(outlook|olk|thunderbird|foxmail|mailmaster|weixin|wechat|qq|tim|dingtalk|feishu|lark|slack|discord|telegram|ms-teams|teams)$/i;
const MAIL_WEB_TITLE_RE = /(gmail|qq邮箱|网易邮箱|outlook|163邮箱)/i;
const UNREAD_COUNT_RE = /(?:^\s*|\s)[(\[（【](\d{1,3})\+?条?[)\]）】]|(\d{1,3})\s*条?未读/;

function detectUnreadIncrease(windows) {
  const seenKeys = new Set();
  let increased = false;
  for (const w of windows || []) {
    const proc = String(w.proc || '').trim();
    const title = String(w.title || '').trim();
    if (!title) continue;
    if (!MAIL_CHAT_PROC_RE.test(proc) && !MAIL_WEB_TITLE_RE.test(title)) continue;
    const key = `${proc.toLowerCase()}:${w.hwnd}`;
    seenKeys.add(key);
    const m = title.match(UNREAD_COUNT_RE);
    const count = m ? Math.max(0, Number(m[1] || m[2]) || 0) : 0;
    const prev = lastUnreadCounts.get(key) || 0;
    if (unreadBaselineReady && count > prev) {
      increased = true;
    }
    lastUnreadCounts.set(key, count);
  }
  for (const k of [...lastUnreadCounts.keys()]) {
    if (!seenKeys.has(k)) lastUnreadCounts.delete(k);
  }
  if (!unreadBaselineReady) {
    unreadBaselineReady = true;
    return false;
  }
  return increased;
}

function isIdeApp(proc, title) {
  const p = String(proc || '').trim();
  if (IDE_PROC_RE.test(p)) return true;
  if (/^electron$/i.test(p)) {
    return /(visual studio code|cursor|windsurf|antigravity)/i.test(String(title || ''));
  }
  return false;
}

function classifyDesktopActivity(fgProc, fgTitle, isFullscreenGame) {
  const p = String(fgProc || '').trim();
  const t = String(fgTitle || '').trim();
  if (!p && !t) return 'idle';
  if (isIdeApp(p, t)) return 'coding';
  if (VIDEO_PROC_RE.test(p) || VIDEO_TITLE_RE.test(t)) return 'video';
  if (isFullscreenGame || GAME_PROC_RE.test(p)) return 'game';
  if (OFFICE_PROC_RE.test(p)) return 'office';
  if (BROWSE_TITLE_RE.test(t)) return 'browse';
  return 'idle';
}

function isFullscreenOnPetDisplay(fgDip) {
  if (!fgDip || !fgDip.isFullscreen || !petWindow || petWindow.isDestroyed()) return false;
  try {
    const petDisp = screen.getDisplayMatching(petWindow.getBounds());
    const fgDisp = screen.getDisplayMatching({
      x: fgDip.x,
      y: fgDip.y,
      width: fgDip.width,
      height: fgDip.height,
    });
    return petDisp.id === fgDisp.id;
  } catch {
    return true;
  }
}

function toDipRect(phys, dpiAware = lastSensorDpiAware) {
  if (!phys) return null;
  if (!dpiAware) {
    // 若旧版系统传感器未能开启 DPI 感知，返回的已是逻辑坐标，不再二次除以缩放比
    return {
      ...phys,
      x: Math.round(phys.x || 0),
      y: Math.round(phys.y || 0),
      width: Math.max(1, Math.round(phys.w || phys.width || 1)),
      height: Math.max(1, Math.round(phys.h || phys.height || 1)),
    };
  }
  try {
    const r = screen.screenToDipRect(null, {
      x: Math.round(phys.x || 0),
      y: Math.round(phys.y || 0),
      width: Math.max(1, Math.round(phys.w || phys.width || 1)),
      height: Math.max(1, Math.round(phys.h || phys.height || 1)),
    });
    return { ...phys, x: r.x, y: r.y, width: r.width, height: r.height };
  } catch {
    return { ...phys, x: phys.x || 0, y: phys.y || 0, width: phys.w || 1, height: phys.h || 1 };
  }
}

function isOwnDesktopAzurWindow(win) {
  const t = String(win?.title || '');
  if (t === 'DesktopAzur' || t === 'DesktopAzur · 港区中心') return true;
  return false;
}

function normalizeCharRect(charRect, winBounds, displayMode = '') {
  const w = winBounds?.width || PET_BASE_W;
  const h = winBounds?.height || PET_BASE_H;
  if (
    charRect &&
    typeof charRect.x === 'number' &&
    typeof charRect.y === 'number' &&
    charRect.width > 10 &&
    charRect.height > 10
  ) {
    return charRect;
  }
  const mode = displayMode || store?.load()?.window?.displayMode || 'chibi';
  if (mode === 'full') {
    return {
      x: Math.round(w * 0.12),
      y: Math.round(h * 0.08),
      width: Math.round(w * 0.76),
      height: Math.round(h * 0.88),
    };
  }
  return {
    x: Math.round(w * 0.36),
    y: Math.round(h * 0.66),
    width: Math.round(w * 0.28),
    height: Math.round(h * 0.26),
  };
}

function isPointCoveredAbove(x, y, beforeIdx) {
  for (let i = 0; i < beforeIdx; i++) {
    const up = latestDipWindows[i];
    if (!up) continue;
    if (x >= up.x && x <= up.x + up.width && y >= up.y && y <= up.y + up.height) {
      return true;
    }
  }
  return false;
}

function findDockCandidate(winBounds, rawCharRect) {
  if (!winBounds || !latestDipWindows.length) return null;
  const cr = normalizeCharRect(rawCharRect, winBounds);
  const charCenterX = winBounds.x + cr.x + cr.width / 2;
  const charTopY = winBounds.y + cr.y;
  const charFootY = winBounds.y + cr.y + cr.height;

  let best = null;
  for (let i = 0; i < latestDipWindows.length; i++) {
    const w = latestDipWindows[i];
    if (!w || w.isFullscreen || w.width < 200 || w.height < 100) continue;
    let work = null;
    try {
      work = screen.getDisplayMatching({ x: w.x, y: w.y, width: w.width, height: w.height }).workArea;
    } catch {
      work = screen.getPrimaryDisplay().workArea;
    }
    if (charCenterX < w.x + 16 || charCenterX > w.x + w.width - 16) continue;
    if (isPointCoveredAbove(charCenterX, w.y + 8, i)) continue;

    if (w.y >= work.y + 42) {
      const footDiff = charFootY - w.y;
      const hitTopEdge =
        Math.abs(footDiff) <= 72 ||
        (charTopY <= w.y + 18 && footDiff >= -48 && footDiff <= 115);
      if (hitTopEdge) {
        const dist = Math.abs(footDiff);
        if (!best || dist < best.dist) {
          best = { win: w, mode: 'top-edge', work, dist };
        }
      }
    } else if (charTopY <= work.y + 52) {
      const dist = Math.abs(charTopY - (work.y + 8));
      if (!best || dist < best.dist) {
        best = { win: w, mode: 'top-inner', work, dist };
      }
    }
  }

  if (!best) return null;
  return { win: best.win, charRect: cr, mode: best.mode, work: best.work };
}

function sendSnapPreview(active, title = '') {
  const key = active ? `1:${title}` : '0';
  if (key === lastSnapPreviewKey) return;
  lastSnapPreviewKey = key;
  petWindow?.webContents.send('pet:snap-preview', { active: !!active, title });
}

function getDisplayFrameIntervalMs(bounds) {
  try {
    const disp = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
    const hz = Math.max(60, Math.min(240, Number(disp?.displayFrequency) || 60));
    return Math.max(4, Math.floor(1000 / hz));
  } catch {
    return 16;
  }
}

function getAllDisplaysUnionWorkArea() {
  const displays = screen.getAllDisplays();
  if (!displays || !displays.length) {
    const w = screen.getPrimaryDisplay().workArea;
    return { minX: w.x, minY: w.y, maxX: w.x + w.width, maxY: w.y + w.height };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const d of displays) {
    const w = d.workArea;
    if (w.x < minX) minX = w.x;
    if (w.y < minY) minY = w.y;
    if (w.x + w.width > maxX) maxX = w.x + w.width;
    if (w.y + w.height > maxY) maxY = w.y + w.height;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * 全边界安全约束（按角色实体包围盒 charRect 而非透明外框）：
 * 允许透明留白伸出屏幕边缘以实现全屏自由拖动与窗口顶边吸附，
 * 同时确保角色实体留在多屏联合工作区内且不压住任务栏。
 */
function clampPetBoundsToDisplays(bounds, rawCharRect = null) {
  if (!bounds) return bounds;
  const w = Math.max(1, Math.round(bounds.width));
  const h = Math.max(1, Math.round(bounds.height));
  const cr = normalizeCharRect(rawCharRect || dragCharRect || lastKnownCharRect, { width: w, height: h });
  const union = getAllDisplaysUnionWorkArea();
  const displays = screen.getAllDisplays() || [];

  const charCenterX = bounds.x + cr.x + cr.width / 2;
  const charCenterY = bounds.y + cr.y + cr.height / 2;
  let targetDisp = null;
  try {
    targetDisp = screen.getDisplayNearestPoint({
      x: Math.round(charCenterX),
      y: Math.round(charCenterY),
    });
  } catch {
    targetDisp = screen.getPrimaryDisplay();
  }
  const targetWork = targetDisp?.workArea || screen.getPrimaryDisplay().workArea;

  let minX = union.minX - cr.x;
  let maxX = union.maxX - (cr.x + cr.width);
  if (maxX < minX) {
    minX = union.minX + 120 - (cr.x + cr.width);
    maxX = union.maxX - 120 - cr.x;
  }
  const clampedX = Math.round(Math.max(minX, Math.min(Math.round(bounds.x), maxX)));

  const hasDisplayBelow = displays.some((d) => {
    const dw = d.workArea;
    return dw && dw.y >= targetWork.y + targetWork.height - 20;
  });
  let minY = union.minY - cr.y;
  const maxBottom = hasDisplayBelow ? union.maxY : targetWork.y + targetWork.height;
  let maxY = maxBottom - (cr.y + cr.height);
  if (maxY < minY) {
    minY = targetWork.y + 120 - (cr.y + cr.height);
    maxY = maxBottom - 120 - cr.y;
  }
  const clampedY = Math.round(Math.max(minY, Math.min(Math.round(bounds.y), maxY)));

  return { x: clampedX, y: clampedY, width: w, height: h };
}

function isRectVisibleOnAnyDisplay(bounds, rawCharRect = null) {
  if (!bounds) return false;
  const cr = normalizeCharRect(rawCharRect || dragCharRect || lastKnownCharRect, {
    width: bounds.width,
    height: bounds.height,
  });
  const charLeft = bounds.x + cr.x;
  const charTop = bounds.y + cr.y;
  const charRight = charLeft + cr.width;
  const charBottom = charTop + cr.height;
  const displays = screen.getAllDisplays();
  for (const d of displays) {
    const w = d.workArea;
    const overlapW = Math.min(charRight, w.x + w.width) - Math.max(charLeft, w.x);
    const overlapH = Math.min(charBottom, w.y + w.height) - Math.max(charTop, w.y);
    if (overlapW >= 60 && overlapH >= 60) return true;
  }
  return false;
}

function clampPetBoundsAboveTaskbar(bounds, rawCharRect = null) {
  return clampPetBoundsToDisplays(bounds, rawCharRect);
}

function applySnapToWindow(cand, winBounds) {
  if (!petWindow || petWindow.isDestroyed() || !cand?.win) return false;
  const { win, mode = 'top-edge', work = null } = cand;
  const canonical = getCanonicalPetSize(winBounds);
  const stableBounds = {
    x: winBounds.x,
    y: winBounds.y,
    width: canonical.width,
    height: canonical.height,
  };
  const cr = normalizeCharRect(cand.charRect, stableBounds);
  const charCenterOffsetX = cr.x + cr.width / 2;
  const charTopOffsetY = cr.y;
  const charFootOffsetY = cr.y + cr.height;
  const minX = Math.round(win.x + 16 - charCenterOffsetX);
  const maxX = Math.round(win.x + win.width - 16 - charCenterOffsetX);
  const targetX = maxX >= minX ? Math.max(minX, Math.min(stableBounds.x, maxX)) : Math.round(win.x + win.width / 2 - charCenterOffsetX);
  const targetY =
    mode === 'top-inner'
      ? Math.round((work?.y ?? 0) + 8 - charTopOffsetY)
      : Math.round(win.y - charFootOffsetY + 6);

  const clampedBounds = clampPetBoundsAboveTaskbar(
    {
      x: targetX,
      y: targetY,
      width: stableBounds.width,
      height: stableBounds.height,
    },
    cr
  );
  petWindow.setBounds(clampedBounds);

  dockedTarget = {
    hwnd: win.hwnd,
    mode,
    offsetFromWinLeft: clampedBounds.x - win.x,
    charCenterOffsetX,
    charTopOffsetY,
    charFootOffsetY,
    charRect: cr,
    title: win.title,
    proc: win.proc,
  };
  desktopSensor?.setFastMode(true);
  petWindow.webContents.send('pet:dock-state', {
    docked: true,
    mode,
    title: win.title,
    proc: win.proc,
  });

  const cur = store.load();
  cur.window.x = clampedBounds.x;
  cur.window.y = clampedBounds.y;
  store.save(cur);
  return true;
}

function clearDockedTarget(animateFall = false) {
  if (!dockedTarget) return;
  dockedTarget = null;
  if (!dragTimer) {
    desktopSensor?.setFastMode(false);
  }
  petWindow?.webContents.send('pet:dock-state', {
    docked: false,
    reason: animateFall ? 'window-closed' : 'drag-away',
  });

  if (animateFall && petWindow && !petWindow.isDestroyed()) {
    clearInterval(dropFallTimer);
    const rawBounds = petWindow.getBounds();
    const canonical = getCanonicalPetSize(rawBounds);
    const startBounds = { x: rawBounds.x, y: rawBounds.y, width: canonical.width, height: canonical.height };
    const disp = screen.getDisplayMatching(startBounds);
    const work = disp.workArea;
    const destY = Math.round(work.y + work.height - startBounds.height);
    if (startBounds.y < destY - 8) {
      const startY = startBounds.y;
      const startX = Math.max(work.x, Math.min(startBounds.x, work.x + work.width - startBounds.width));
      const startTime = Date.now();
      const dur = 320;
      dropFallTimer = setInterval(() => {
        if (!petWindow || petWindow.isDestroyed() || dragTimer || dockedTarget) {
          clearInterval(dropFallTimer);
          dropFallTimer = null;
          return;
        }
        const t = Math.min(1, (Date.now() - startTime) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        const curY = Math.round(startY + (destY - startY) * eased);
        petWindow.setBounds({
          x: startX,
          y: curY,
          width: startBounds.width,
          height: startBounds.height,
        });
        if (t >= 1) {
          clearInterval(dropFallTimer);
          dropFallTimer = null;
          const cur = store.load();
          cur.window.x = startX;
          cur.window.y = destY;
          store.save(cur);
        }
      }, getDisplayFrameIntervalMs(startBounds));
    }
  }
}

function handleDesktopSample(raw) {
  if (!raw) return;
  lastSensorDpiAware = raw.dpiAware !== false;
  const rawWins = Array.isArray(raw.windows) ? raw.windows : [];
  latestDipWindows = rawWins.map((w) => toDipRect(w, lastSensorDpiAware)).filter((w) => w && !isOwnDesktopAzurWindow(w));

  const fgDip = raw.fg ? toDipRect(raw.fg, lastSensorDpiAware) : null;
  const fgProc = fgDip?.proc || '';
  const fgTitle = fgDip?.title || '';
  const isFullscreenGame = !!(fgDip && fgDip.isFullscreen && !isOwnDesktopAzurWindow(fgDip));
  const sameDisplayFullscreen = isFullscreenGame ? isFullscreenOnPetDisplay(fgDip) : false;
  const isIde = !!(fgDip && isIdeApp(fgProc, fgTitle));
  const activity = classifyDesktopActivity(fgProc, fgTitle, isFullscreenGame);
  latestActivityContext = { category: activity, proc: fgProc, title: fgTitle };

  // 音乐软件白名单过滤 + 2 拍防抖：仅响应特定音乐播放器，避免网页视频或动态壁纸触发摇摆
  const mediaSources = Array.isArray(raw.media?.sources)
    ? raw.media.sources
    : raw.media?.source
      ? [raw.media.source]
      : [];
  const matchedMusicProc = mediaSources.find((p) => MUSIC_PLAYER_PROC_RE.test(String(p || '').trim())) || '';
  const rawPlaying = !!matchedMusicProc;
  const rawSource = matchedMusicProc;
  if (rawPlaying) {
    mediaFalseStreak = 0;
    if (!lastSmoothedMedia || lastMediaSource !== rawSource) {
      logger?.info('SENSOR', '检测到音乐软件播放', { source: rawSource });
    }
    lastSmoothedMedia = true;
    lastMediaSource = rawSource;
  } else {
    mediaFalseStreak += 1;
    if (mediaFalseStreak >= 2 && lastSmoothedMedia) {
      logger?.info('SENSOR', '音乐软件播放结束', { prevSource: lastMediaSource });
      lastSmoothedMedia = false;
      lastMediaSource = '';
    }
  }
  const mediaPlaying = lastSmoothedMedia;
  const mediaSource = lastMediaSource;

  // 同步全屏自动隐藏（仅同屏生效）
  const winCfg = store?.load()?.window || {};
  const autoHideEnabled = !!winCfg.autoHideFullscreen;
  const nextFsHide = !!(autoHideEnabled && sameDisplayFullscreen);
  if (nextFsHide !== isPetHiddenByFullscreen) {
    isPetHiddenByFullscreen = nextFsHide;
    syncEffectivePetVisibility(nextFsHide ? 'fullscreen-hide' : 'fullscreen-restore');
  }

  // 可选：邮件/聊天软件未读数增加时轻声播报（5 分钟冷却）
  if (winCfg.mailNotify !== false && !isPetHiddenByFullscreen) {
    if (detectUnreadIncrease(latestDipWindows) && Date.now() - lastMailVoiceAt >= 5 * 60 * 1000) {
      lastMailVoiceAt = Date.now();
      petWindow?.webContents.send('pet:voice-event', {
        zone: 'mail',
        reason: 'unread-message',
      });
    }
  } else {
    unreadBaselineReady = false;
    lastUnreadCounts.clear();
  }

  const ctxKey = `${mediaPlaying ? 1 : 0}|${mediaSource}|${fgProc}|${isFullscreenGame ? 1 : 0}|${sameDisplayFullscreen ? 1 : 0}|${isIde ? 1 : 0}|${activity}`;
  if (ctxKey !== lastDesktopCtxKey) {
    lastDesktopCtxKey = ctxKey;
    petWindow?.webContents.send('pet:desktop-context', {
      mediaPlaying,
      mediaSource,
      fgProc,
      fgTitle,
      isFullscreenGame,
      sameDisplayFullscreen,
      isIde,
      activity,
    });
  }

  if (dockedTarget && !dragTimer && petWindow && !petWindow.isDestroyed()) {
    const targetWin = latestDipWindows.find((w) => w.hwnd === dockedTarget.hwnd);
    if (!targetWin || targetWin.isFullscreen || targetWin.width < 160 || targetWin.height < 100) {
      clearDockedTarget(true);
      return;
    }
    let work = null;
    try {
      work = screen.getDisplayMatching({ x: targetWin.x, y: targetWin.y, width: targetWin.width, height: targetWin.height }).workArea;
    } catch {
      work = screen.getPrimaryDisplay().workArea;
    }
    if (dockedTarget.mode === 'top-edge' && targetWin.y < work.y + 42) {
      dockedTarget.mode = 'top-inner';
    } else if (dockedTarget.mode === 'top-inner' && targetWin.y >= work.y + 56) {
      dockedTarget.mode = 'top-edge';
    }
    const curBounds = petWindow.getBounds();
    const canonical = getCanonicalPetSize(curBounds);
    const minX = Math.round(targetWin.x + 16 - dockedTarget.charCenterOffsetX);
    const maxX = Math.round(targetWin.x + targetWin.width - 16 - dockedTarget.charCenterOffsetX);
    const rawX = Math.round(targetWin.x + dockedTarget.offsetFromWinLeft);
    const nextX = maxX >= minX ? Math.max(minX, Math.min(rawX, maxX)) : Math.round(targetWin.x + targetWin.width / 2 - dockedTarget.charCenterOffsetX);
    const nextY =
      dockedTarget.mode === 'top-inner'
        ? Math.round(work.y + 8 - (dockedTarget.charTopOffsetY ?? 0))
        : Math.round(targetWin.y - dockedTarget.charFootOffsetY + 6);
    if (Math.abs(nextX - curBounds.x) > 1 || Math.abs(nextY - curBounds.y) > 1) {
      const clampedBounds = clampPetBoundsAboveTaskbar(
        {
          x: nextX,
          y: nextY,
          width: canonical.width,
          height: canonical.height,
        },
        dockedTarget.charRect || null
      );
      if (Math.abs(clampedBounds.x - curBounds.x) > 1 || Math.abs(clampedBounds.y - curBounds.y) > 1) {
        petWindow.setBounds(clampedBounds);
      }
    }
  }
}

function clampScale(scale) {
  return Math.min(3.5, Math.max(0.35, +(Number(scale) || 1).toFixed(2)));
}

function computePetWindowBoundsForScale(scale, curBounds = null, display = null) {
  const safeScale = clampScale(scale);
  const targetDisplay = display || (curBounds ? screen.getDisplayMatching(curBounds) : screen.getPrimaryDisplay());
  const work = targetDisplay.workArea;
  const baseW = Math.min(PET_BASE_W, work.width);
  const baseH = Math.min(PET_BASE_H, work.height);
  const targetW = Math.min(work.width, Math.max(baseW, Math.round(PET_BASE_W * Math.max(1, safeScale))));
  const targetH = Math.min(work.height, Math.max(baseH, Math.round(PET_BASE_H * Math.max(1, safeScale))));

  const oldW = curBounds?.width || targetW;
  const oldH = curBounds?.height || targetH;
  const oldX = curBounds?.x ?? (work.x + work.width - targetW - 12);
  const oldY = curBounds?.y ?? (work.y + work.height - targetH - 6);

  const nx = oldX - Math.round((targetW - oldW) / 2);
  const ny = oldY - (targetH - oldH);
  return clampPetBoundsToDisplays({ x: nx, y: ny, width: targetW, height: targetH });
}

function getCanonicalPetSize(refBounds = null) {
  const scale = clampScale(store?.load()?.window?.scale || 1);
  const b = computePetWindowBoundsForScale(scale, refBounds);
  return { width: b.width, height: b.height };
}

function applyPetWindowScale(scale) {
  if (!petWindow || petWindow.isDestroyed()) return null;
  const curBounds = petWindow.getBounds();
  const nextBounds = computePetWindowBoundsForScale(scale, curBounds);
  if (
    curBounds.width !== nextBounds.width ||
    curBounds.height !== nextBounds.height
  ) {
    const work = screen.getDisplayMatching(nextBounds).workArea;
    petWindow.setMinimumSize(Math.min(PET_BASE_W, work.width), Math.min(PET_BASE_H, work.height));
    petWindow.setBounds(nextBounds);
    logger?.info('WINDOW', '缩放调整窗口尺寸', { scale, from: curBounds, to: nextBounds, workArea: work });
    return nextBounds;
  }
  return curBounds;
}

function stopWindowDrag(savePos = true) {
  if (dragTimer) {
    clearInterval(dragTimer);
    dragTimer = null;
  }
  dragStartCursor = null;
  dragStartBounds = null;
  sendSnapPreview(false);
  if (!dockedTarget) {
    desktopSensor?.setFastMode(false);
  }
  if (savePos && petWindow && !petWindow.isDestroyed()) {
    const [x, y] = petWindow.getPosition();
    const cur = store.load();
    cur.window.x = x;
    cur.window.y = y;
    store.save(cur);
  }
}

const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWElEQVR4nGNgoBAwMjAw/GfAwwYwMjAw/IdhYsGogYGBgRGH4f8JGM4I1UyKAf8ZGBgY/xMw/D8Dw39SBjAwMDD8J2I4AwMDAwMjI5g9GgYGBkbG/4QNAAC+2xL5yY9V2QAAAABJRU5ErkJggg==';

function loadAppIcon() {
  const candidates = [
    path.join(__dirname, 'assets', 'icon.png'),
    path.join(process.resourcesPath || '', 'app', 'src', 'assets', 'icon.png'),
    path.join(process.cwd(), 'src', 'assets', 'icon.png'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img;
    }
  }
  return nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
}

function applyOpenAtLogin(enabled) {
  try {
    if (process.platform === 'win32') {
      const openAtLogin = !!enabled;
      if (app.isPackaged) {
        app.setLoginItemSettings({ openAtLogin, path: process.execPath });
        return;
      }

      // 开发态 / 通过启动器运行时，避免把裸 electron.exe 写进开机启动项导致开机弹出 Electron 默认欢迎页
      const appRoot = path.resolve(app.getAppPath());
      const launcherExe = path.join(appRoot, 'DesktopAzur.exe');
      const useLauncher = fs.existsSync(launcherExe);

      // 清理历史可能残留的裸 electron.exe 自启项
      try {
        app.setLoginItemSettings({ openAtLogin: false, path: process.execPath });
      } catch {}

      if (!openAtLogin) {
        try {
          app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: [appRoot] });
        } catch {}
        if (useLauncher) {
          try {
            app.setLoginItemSettings({ openAtLogin: false, path: launcherExe });
          } catch {}
        }
        return;
      }

      if (useLauncher) {
        app.setLoginItemSettings({ openAtLogin: true, path: launcherExe });
      } else {
        app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: [appRoot] });
      }
    } else if (process.platform === 'darwin') {
      if (app.isPackaged) {
        app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath });
      } else {
        app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath, args: [path.resolve(app.getAppPath())] });
      }
    }
  } catch (err) {
    console.warn('setLoginItemSettings failed:', err?.message || err);
  }
}

function rollPoolIntoSecretaries(data) {
  const pool = Array.isArray(data.secretaryPool) ? data.secretaryPool : [];
  if (data.rotation?.groupByShip) {
    const seenShipIds = new Set();
    const validShips = [];
    for (const item of pool) {
      if (!item?.shipId || seenShipIds.has(item.shipId)) continue;
      const sh = data.ships.find((s) => s.id === item.shipId && Array.isArray(s.skins) && s.skins.length > 0);
      if (sh) {
        seenShipIds.add(sh.id);
        validShips.push(sh);
      }
    }
    if (!validShips.length) return false;
    for (let i = validShips.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [validShips[i], validShips[j]] = [validShips[j], validShips[i]];
    }
    const randomSkin = !!data.rotation?.randomSkinPerShip;
    data.secretaries = validShips.slice(0, 5).map((sh) => {
      const picked = randomSkin
        ? sh.skins[Math.floor(Math.random() * sh.skins.length)]
        : pickShipPrimarySkin(sh);
      return { shipId: sh.id, skinId: picked.id };
    });
    data.activeSecretaryIndex = 0;
    return true;
  }

  const valid = pool.filter((item) => {
    const sh = data.ships.find((s) => s.id === item.shipId);
    return sh && sh.skins.some((sk) => sk.id === item.skinId);
  });
  if (!valid.length) return false;
  const shuffled = valid.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  data.secretaries = shuffled.slice(0, 5).map((x) => ({ shipId: x.shipId, skinId: x.skinId }));
  data.activeSecretaryIndex = 0;
  return true;
}

function toModelUrl(relativePath) {
  if (!relativePath) return '';
  const normalized = relativePath
    .split(/[\\/]+/)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `http://127.0.0.1:${assetPort}/models/${normalized}`;
}

function toVoiceUrl(relativePath) {
  if (!relativePath) return '';
  const normalized = relativePath
    .split(/[\\/]+/)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `http://127.0.0.1:${assetPort}/voices/${normalized}`;
}

function hydrateSkin(skin) {
  if (!skin) return null;
  const extra = {
    previewUrl: skin.previewRel ? toModelUrl(skin.previewRel) : '',
    chibiUrl: skin.chibiRel ? toModelUrl(skin.chibiRel) : '',
    chibiSpineEntryUrl: skin.chibiSpineEntryRel ? toModelUrl(skin.chibiSpineEntryRel) : '',
  };
  if (skin.type === 'live2d' || skin.type === 'spine') {
    return {
      ...skin,
      entryUrl: toModelUrl(skin.relativeEntry),
      ...extra,
    };
  }
  return {
    ...skin,
    urls: (skin.relativePaths || []).map(toModelUrl),
    ...extra,
  };
}

function getHydratedState() {
  const data = store.load();
  const gameChanged = gameService.ensureGameState(data);
  if (gameChanged) {
    store.save(data);
  }
  const ships = data.ships.map((ship) => {
    const isOath = !!ship.oath;
    const affection = typeof ship.affection === 'number' ? ship.affection : isOath ? 100 : 50;
    const mood = typeof ship.mood === 'number' ? ship.mood : 100;
    return {
      ...ship,
      affection,
      mood,
      affectionTier: gameService.getAffectionTier(affection, isOath),
      moodTier: gameService.getMoodTier(mood),
      skins: ship.skins.map(hydrateSkin),
    };
  });
  const active = store.getActiveSelection(data);
  const activeShipHydrated = active
    ? ships.find((s) => s.id === active.ship.id) || active.ship
    : null;
  const activeHydrated = active
    ? {
        slotIndex: active.slotIndex,
        ship: {
          id: active.ship.id,
          name: active.ship.name,
          enName: active.ship.enName,
          persona: active.ship.persona,
          oath: !!active.ship.oath,
          introduced: active.ship.introduced !== false,
          affection: activeShipHydrated.affection,
          mood: activeShipHydrated.mood,
          affectionTier: activeShipHydrated.affectionTier,
          moodTier: activeShipHydrated.moodTier,
        },
        skin: hydrateSkin(active.skin),
      }
    : null;

  return {
    ...data,
    ships,
    active: activeHydrated,
    game: gameService.buildPublicGameSummary(data),
  };
}

function broadcastState() {
  const state = getHydratedState();
  petWindow?.webContents.send('state:updated', state);
  hubWindow?.webContents.send('state:updated', state);
  updateTrayMenu();
}

function restartBackgroundTimers() {
  clearInterval(rotationTimer);
  rotationTimer = null;

  const data = store.load();

  if (data.rotation?.enabled && (data.secretaries.length > 1 || (data.rotation.randomFromPool && (data.secretaryPool || []).length > 0))) {
    const ms = Math.max(5, Number(data.rotation.intervalMinutes) || 60) * 60 * 1000;
    rotationTimer = setInterval(() => {
      const cur = store.load();
      if (cur.rotation?.randomFromPool && (cur.secretaryPool || []).length > 0) {
        if (cur.activeSecretaryIndex + 1 >= cur.secretaries.length) {
          rollPoolIntoSecretaries(cur);
        } else {
          cur.activeSecretaryIndex += 1;
        }
        store.save(cur);
        broadcastState();
      } else if (cur.secretaries.length > 1) {
        cur.activeSecretaryIndex = (cur.activeSecretaryIndex + 1) % cur.secretaries.length;
        store.save(cur);
        broadcastState();
      }
    }, ms);
  }
}

function createPetWindow() {
  const data = store.load();
  const initScale = clampScale(data.window.scale || 1);
  const primaryWork = screen.getPrimaryDisplay().workArea;
  const initSize = computePetWindowBoundsForScale(initScale);
  const winW = initSize.width;
  const winH = initSize.height;
  const rawX = typeof data.window.x === 'number' ? data.window.x : primaryWork.x + primaryWork.width - winW - 12;
  const rawY = typeof data.window.y === 'number' ? data.window.y : primaryWork.y + primaryWork.height - winH;
  const rawBounds = { x: rawX, y: rawY, width: winW, height: winH };
  const wasOffscreen = !isRectVisibleOnAnyDisplay(rawBounds);
  const safeBounds = !wasOffscreen
    ? clampPetBoundsToDisplays(rawBounds)
    : clampPetBoundsToDisplays({
        x: primaryWork.x + primaryWork.width - winW - 12,
        y: primaryWork.y + primaryWork.height - winH,
        width: winW,
        height: winH,
      });

  logger?.info('WINDOW', '创建桌宠窗口', {
    initScale,
    rawBounds,
    safeBounds,
    wasOffscreen,
    primaryWork,
    alwaysOnTop: data.window.alwaysOnTop !== false,
  });

  petWindow = new BrowserWindow({
    width: safeBounds.width,
    height: safeBounds.height,
    minWidth: Math.min(PET_BASE_W, primaryWork.width),
    minHeight: Math.min(PET_BASE_H, primaryWork.height),
    x: safeBounds.x,
    y: safeBounds.y,
    transparent: true,
    frame: false,
    thickFrame: false,
    focusable: true,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    skipTaskbar: true,
    hasShadow: false,
    icon: loadAppIcon(),
    alwaysOnTop: data.window.alwaysOnTop !== false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  isPetHidden = false;
  lastMouseIgnore = true;
  if (data.window.alwaysOnTop !== false) {
    petWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  petWindow.setIgnoreMouseEvents(true, { forward: true });
  petWindow.once('ready-to-show', () => {
    if (petWindow && !petWindow.isDestroyed() && !isPetHidden) {
      petWindow.showInactive();
    }
  });
  petWindow.webContents.on('did-finish-load', () => {
    petWindow?.webContents.setZoomFactor(1);
    petWindow?.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
    if (petWindow && !petWindow.isDestroyed() && !isPetHidden) {
      petWindow.setIgnoreMouseEvents(true, { forward: true });
      lastMouseIgnore = true;
    }
  });
  petWindow.webContents.on('console-message', (_e, level, msg, line, sourceId) => {
    if (level >= 1 && !String(msg || '').includes('Insecure Content-Security-Policy')) {
      const lvl = level >= 2 ? 'ERROR' : 'WARN';
      logger?.[lvl === 'ERROR' ? 'error' : 'warn']('CONSOLE', msg, { line, sourceId });
    }
  });
  const rendererLoadOpts = preferDiscreteGpu ? { query: { preferDiscreteGpu: '1' } } : undefined;
  petWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error('[DesktopAzur] petWindow render-process-gone:', details);
    logger?.error('RENDER', 'petWindow 渲染进程崩溃 (render-process-gone)', details);
    stopWindowDrag(false);
    clearDockedTarget(false);
    isPetHidden = false;
    isPetHiddenByFullscreen = false;
    lastMouseIgnore = true;
    if (!app.isQuitting && petWindow && !petWindow.isDestroyed()) {
      petWindow.setIgnoreMouseEvents(true, { forward: true });
      setTimeout(() => {
        if (petWindow && !petWindow.isDestroyed()) {
          petWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), rendererLoadOpts);
        }
      }, 600);
    }
  });
  petWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), rendererLoadOpts);

  petWindow.on('moved', () => {
    if (!petWindow || dragTimer) return;
    clearTimeout(movedSaveTimer);
    movedSaveTimer = setTimeout(() => {
      if (!petWindow || petWindow.isDestroyed()) return;
      const [x, y] = petWindow.getPosition();
      const cur = store.load();
      cur.window.x = x;
      cur.window.y = y;
      store.save(cur);
    }, 500);
  });

  petWindow.on('blur', () => {
    stopWindowDrag(false);
    petWindow?.webContents.send('window:reset-interaction');
  });

  petWindow.on('closed', () => {
    petWindow = null;
  });

  if (isSelfCheck) {
    attachSelfCheck({
      app,
      petWindow,
      store,
      voiceService,
      supplyService,
      broadcastState,
      applyPetWindowScale,
      getHydratedState,
      clampPetBoundsToDisplays,
      isRectVisibleOnAnyDisplay,
    });
  }
}

function openHubWindow(tab = 'dock') {
  const bringToFront = (win) => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.setAlwaysOnTop(true);
    win.moveTop();
    win.focus();
    win.setAlwaysOnTop(false);
  };

  if (hubWindow && !hubWindow.isDestroyed()) {
    bringToFront(hubWindow);
    hubWindow.webContents.send('hub:switch-tab', tab);
    return;
  }

  hubWindow = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 820,
    minHeight: 560,
    show: false,
    title: 'DesktopAzur · 港区中心',
    icon: loadAppIcon(),
    backgroundColor: '#0e1525',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  hubWindow.once('ready-to-show', () => {
    bringToFront(hubWindow);
  });
  hubWindow.loadFile(path.join(__dirname, 'hub', 'index.html'));
  hubWindow.webContents.once('did-finish-load', () => {
    bringToFront(hubWindow);
    hubWindow?.webContents.send('hub:switch-tab', tab);
  });

  hubWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      hubWindow.hide();
    }
  });
}

function isCursorOverInteractiveArea(cur, bounds) {
  const inWindow =
    cur.x >= bounds.x &&
    cur.x <= bounds.x + bounds.width &&
    cur.y >= bounds.y &&
    cur.y <= bounds.y + bounds.height;
  if (!inWindow) return { inWindow: false, shouldCapture: false, rx: 0, ry: 0, charRect: null };
  if (latestHasOpenPanel) {
    return { inWindow: true, shouldCapture: true, rx: cur.x - bounds.x, ry: cur.y - bounds.y, charRect: lastKnownCharRect };
  }
  const rx = cur.x - bounds.x;
  const ry = cur.y - bounds.y;
  const cr = normalizeCharRect(lastKnownCharRect, bounds);
  const charPad = 18;
  const inChar =
    rx >= cr.x - charPad &&
    rx <= cr.x + cr.width + charPad &&
    ry >= cr.y - charPad &&
    ry <= cr.y + cr.height + charPad;
  if (inChar) {
    return { inWindow: true, shouldCapture: true, rx, ry, charRect: cr };
  }
  const uiPad = 8;
  for (let i = 0; i < latestUiRects.length; i++) {
    const r = latestUiRects[i];
    if (!r) continue;
    if (
      rx >= r.x - uiPad &&
      rx <= r.x + r.width + uiPad &&
      ry >= r.y - uiPad &&
      ry <= r.y + r.height + uiPad
    ) {
      return { inWindow: true, shouldCapture: true, rx, ry, charRect: cr };
    }
  }
  return { inWindow: true, shouldCapture: false, rx, ry, charRect: cr };
}

function reinforcePetWindowAfterResume(reason = 'resume', scheduleDelayed = true) {
  if (!petWindow || petWindow.isDestroyed() || isPetHidden) return;
  const curBounds = petWindow.getBounds();
  const safeBounds = isRectVisibleOnAnyDisplay(curBounds)
    ? clampPetBoundsToDisplays(curBounds)
    : computePetWindowBoundsForScale(store?.load()?.window?.scale || 1);
  if (
    safeBounds.x !== curBounds.x ||
    safeBounds.y !== curBounds.y ||
    safeBounds.width !== curBounds.width ||
    safeBounds.height !== curBounds.height
  ) {
    petWindow.setBounds(safeBounds);
  }
  const shouldStayOnTop = store?.load()?.window?.alwaysOnTop !== false;
  if (shouldStayOnTop) {
    petWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  if (!dragTimer) {
    const hit = isCursorOverInteractiveArea(screen.getCursorScreenPoint(), petWindow.getBounds());
    if (hit.shouldCapture) {
      petWindow.setIgnoreMouseEvents(false);
      lastMouseIgnore = false;
    } else {
      // 切换一次穿透状态以重挂 Windows WH_MOUSE_LL 转发钩子，防止全屏/休眠/热切换后静默失灵
      petWindow.setIgnoreMouseEvents(false);
      petWindow.setIgnoreMouseEvents(true, { forward: true });
      lastMouseIgnore = true;
    }
    if (scheduleDelayed) {
      petWindow.webContents.send('window:reset-interaction');
    }
  }
  if (scheduleDelayed) {
    clearTimeout(resumeReinforceTimer);
    resumeReinforceTimer = setTimeout(() => {
      resumeReinforceTimer = null;
      reinforcePetWindowAfterResume(`${reason}-delayed`, false);
    }, 180);
  }
}

function startCursorGuard() {
  if (cursorGuardTimer) clearInterval(cursorGuardTimer);
  cursorGuardTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed() || isPetHidden || dragTimer) return;
    try {
      const cur = screen.getCursorScreenPoint();
      const bounds = petWindow.getBounds();
      const hit = isCursorOverInteractiveArea(cur, bounds);
      const now = Date.now();
      if (hit.shouldCapture) {
        if (lastMouseIgnore) {
          petWindow.setIgnoreMouseEvents(false);
          lastMouseIgnore = false;
          if (now - lastRendererMouseIpcAt > 250 && now - lastCursorGuardLogAt > 10000) {
            lastCursorGuardLogAt = now;
            logger?.warn('WINDOW', '主进程光标命中驱动：解除鼠标穿透', {
              rx: hit.rx,
              ry: hit.ry,
              charRect: hit.charRect,
              hasOpenPanel: latestHasOpenPanel,
              uiCount: latestUiRects.length,
            });
          }
        }
      } else if (!lastMouseIgnore && now - lastRendererMouseIpcAt > 220) {
        petWindow.setIgnoreMouseEvents(true, { forward: true });
        lastMouseIgnore = true;
      }
    } catch {}
  }, 60);
}

/**
 * 无 DWM 销毁式隐藏/显示：通过渲染层隐身 + 清空画布 + 暂停渲染循环 + 锁定穿透实现，
 * 既避免 Windows 下 SW_HIDE -> SW_SHOWNOACTIVATE 重建透明窗口引发的顶部系统框与屏外黑块，
 * 也避免 setOpacity(0) 污染 Win32 WS_EX_LAYERED 样式导致恢复后鼠标穿透失灵。
 */
function syncEffectivePetVisibility(reason = 'manual') {
  if (!petWindow || petWindow.isDestroyed()) return;
  const nextHidden = !!(isPetHiddenByUser || isPetHiddenByFullscreen);
  if (nextHidden === isPetHidden) return;
  isPetHidden = nextHidden;
  const curBounds = petWindow.getBounds();
  if (nextHidden) {
    clearTimeout(resumeReinforceTimer);
    resumeReinforceTimer = null;
    stopWindowDrag(false);
    if (petWindow.isFocused()) {
      petWindow.blur();
    }
    petWindow.setAlwaysOnTop(false);
    petWindow.setIgnoreMouseEvents(true);
    lastMouseIgnore = true;
    petWindow.webContents.send('window:reset-interaction');
    petWindow.webContents.send('pet:visibility-change', { visible: false, reason });
    logger?.info('WINDOW', `隐藏桌宠窗口 (${reason})`, { bounds: curBounds });
  } else {
    const canonical = getCanonicalPetSize(curBounds);
    const safeBounds = clampPetBoundsToDisplays({
      x: curBounds.x,
      y: curBounds.y,
      width: canonical.width,
      height: canonical.height,
    });
    const shouldStayOnTop = store?.load()?.window?.alwaysOnTop !== false;
    if (
      safeBounds.x !== curBounds.x ||
      safeBounds.y !== curBounds.y ||
      safeBounds.width !== curBounds.width ||
      safeBounds.height !== curBounds.height
    ) {
      petWindow.setBounds(safeBounds);
    }
    if (!petWindow.isVisible()) petWindow.showInactive();
    reinforcePetWindowAfterResume(reason, true);
    petWindow.webContents.send('pet:visibility-change', { visible: true, reason });
    logger?.info('WINDOW', `显示桌宠窗口 (${reason})`, { from: curBounds, to: safeBounds, shouldStayOnTop });
  }
  updateTrayMenu();
}

function setPetVisible(visible) {
  isPetHiddenByUser = !visible;
  syncEffectivePetVisibility(visible ? 'manual-show' : 'manual-hide');
}

function togglePetVisibility() {
  if (!petWindow || petWindow.isDestroyed()) return;
  setPetVisible(isPetHiddenByUser || !petWindow.isVisible());
}

function switchNextSecretary() {
  const data = store.load();
  if (data.secretaries.length < 2) return false;
  data.activeSecretaryIndex = (data.activeSecretaryIndex + 1) % data.secretaries.length;
  store.save(data);
  broadcastState();
  return true;
}

function toggleDisplayMode() {
  const cur = store.load();
  cur.window.displayMode = cur.window.displayMode === 'chibi' ? 'full' : 'chibi';
  lastKnownCharRect = null;
  store.save(cur);
  broadcastState();
  return cur.window.displayMode;
}

function updateTrayMenu() {
  if (!tray) return;
  const data = store.load();
  const isChibi = (data.window.displayMode || 'chibi') === 'chibi';
  const isTop = data.window.alwaysOnTop !== false;
  const isLocked = !!data.window.isLocked;
  const autoHideFs = !!data.window.autoHideFullscreen;
  const menu = Menu.buildFromTemplate([
    { label: '⚓ 船坞', click: () => openHubWindow('dock') },
    { label: isChibi ? '✨ 展开立绘' : '🐣 Q版待机', click: () => toggleDisplayMode() },
    { label: '🔄 切换秘书舰', click: () => switchNextSecretary() },
    { label: '👁️ 显示 / 隐藏', click: togglePetVisibility },
    { type: 'separator' },
    {
      label: `${isTop ? '✅' : '⬜'} 窗口置顶`,
      click: () => {
        const cur = store.load();
        const next = !(cur.window.alwaysOnTop !== false);
        cur.window.alwaysOnTop = next;
        store.save(cur);
        petWindow?.setAlwaysOnTop(next, 'screen-saver');
        broadcastState();
      },
    },
    {
      label: `${isLocked ? '✅' : '⬜'} 锁定位置`,
      click: () => {
        const cur = store.load();
        const next = !cur.window.isLocked;
        isWindowLocked = next;
        cur.window.isLocked = next;
        store.save(cur);
        if (isWindowLocked) stopWindowDrag(false);
        broadcastState();
      },
    },
    {
      label: `${autoHideFs ? '✅' : '⬜'} 全屏自动隐藏`,
      click: () => {
        const cur = store.load();
        const next = !cur.window.autoHideFullscreen;
        cur.window.autoHideFullscreen = next;
        store.save(cur);
        if (!next && isPetHiddenByFullscreen) {
          isPetHiddenByFullscreen = false;
          syncEffectivePetVisibility('fullscreen-disabled');
        }
        broadcastState();
      },
    },
    { type: 'separator' },
    {
      label: '📄 打开日志目录',
      click: () => {
        if (logger?.logsDir) {
          logger.flushSync();
          shell.openPath(logger.logsDir);
        }
      },
    },
    {
      label: '🚪 退出',
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  const icon = loadAppIcon().resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('DesktopAzur · 碧蓝航线桌面伙伴');
  tray.on('click', () => openHubWindow('dock'));
  updateTrayMenu();
}

// 本地手动导入文件夹或图片到指定舰娘
async function importLocalFolderToDock(shipNameInput) {
  const parentWin = hubWindow && !hubWindow.isDestroyed() ? hubWindow : petWindow;
  const picked = await dialog.showOpenDialog(parentWin, {
    title: '选择 Live2D / Spine / 静态立绘文件夹',
    properties: ['openDirectory'],
  });
  if (picked.canceled || !picked.filePaths.length) return null;

  const srcDir = picked.filePaths[0];
  const baseName = path.basename(srcDir);
  const shipName = (shipNameInput || '').trim() || baseName;
  const shipId = shipName.toLowerCase().replace(/\s+/g, '_');
  const allFiles = walkFiles(srcDir);
  const stamp = Date.now();
  const modelsRoot = store.modelsRoot;

  const l2dEntry =
    allFiles.find((f) => f.toLowerCase().endsWith('.model3.json')) ||
    allFiles.find((f) => f.toLowerCase().endsWith('.model.json'));
  const spineEntry = allFiles.find((f) => f.toLowerCase().endsWith('.skel'));
  const imgFiles = allFiles.filter((f) => /\.(png|webp|jpg|jpeg)$/i.test(f));

  const coverCandidate = imgFiles.find((f) =>
    /(cover|preview|icon|thumb)/i.test(path.basename(f))
  );

  let skinMeta = null;
  if (l2dEntry) {
    const folder = `local_l2d_${stamp}_${baseName}`;
    copyDirRecursive(srcDir, path.join(modelsRoot, folder));
    const coverRel = coverCandidate
      ? path.join(folder, path.relative(srcDir, coverCandidate))
      : '';
    skinMeta = {
      id: `local_l2d_${stamp}`,
      name: baseName,
      type: 'live2d',
      relativeEntry: path.join(folder, path.relative(srcDir, l2dEntry)),
      previewRel: coverRel,
    };
  } else if (spineEntry) {
    const folder = `local_spine_${stamp}_${baseName}`;
    copyDirRecursive(srcDir, path.join(modelsRoot, folder));
    const coverRel = coverCandidate
      ? path.join(folder, path.relative(srcDir, coverCandidate))
      : '';
    skinMeta = {
      id: `local_spine_${stamp}`,
      name: baseName,
      type: 'spine',
      relativeEntry: path.join(folder, path.relative(srcDir, spineEntry)),
      previewRel: coverRel,
    };
  } else if (imgFiles.length) {
    const folder = `local_static_${stamp}_${baseName}`;
    fs.mkdirSync(path.join(modelsRoot, folder), { recursive: true });
    const relPaths = imgFiles.map((f, i) => {
      const fn = `${String(i).padStart(2, '0')}_${path.basename(f)}`;
      fs.copyFileSync(f, path.join(modelsRoot, folder, fn));
      return path.join(folder, fn);
    });
    skinMeta = {
      id: `local_static_${stamp}`,
      name: baseName,
      type: 'static',
      relativePaths: relPaths,
      previewRel: relPaths[0],
    };
  }

  if (!skinMeta) return null;
  const data = store.load();
  store.upsertShipAndSkin(data, { id: shipId, name: shipName }, skinMeta);
  store.save(data);
  broadcastState();
  return skinMeta;
}

function setupIpc() {
  ipcMain.handle('state:get', () => getHydratedState());

  ipcMain.on('log:write', (_e, payload) => {
    if (!logger || !payload) return;
    const lvl = String(payload.level || 'INFO').toUpperCase();
    const tag = String(payload.tag || 'RENDER').toUpperCase();
    const msg = String(payload.message || '');
    if (lvl === 'ERROR') logger.error(tag, msg, payload.data);
    else if (lvl === 'WARN') logger.warn(tag, msg, payload.data);
    else logger.info(tag, msg, payload.data);
  });

  ipcMain.handle('log:open-dir', async () => {
    if (!logger?.logsDir) return { ok: false };
    logger.flushSync();
    const errStr = await shell.openPath(logger.logsDir);
    return { ok: !errStr, path: logger.logsDir, error: errStr || '' };
  });

  ipcMain.on('window:set-ignore-mouse', (_e, ignore) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    if (isPetHidden) {
      petWindow.setIgnoreMouseEvents(true);
      lastMouseIgnore = true;
      return;
    }
    lastMouseIgnore = !!ignore;
    lastRendererMouseIpcAt = Date.now();
    if (ignore) petWindow.setIgnoreMouseEvents(true, { forward: true });
    else petWindow.setIgnoreMouseEvents(false);
  });

  ipcMain.on('window:char-rect', (_e, payload) => {
    if (!payload || typeof payload !== 'object') return;
    if (typeof payload.x === 'number' && typeof payload.y === 'number' && payload.width > 10 && payload.height > 10) {
      lastKnownCharRect = payload;
      return;
    }
    const rect = payload.charRect;
    if (rect && typeof rect.x === 'number' && typeof rect.y === 'number' && rect.width > 10 && rect.height > 10) {
      lastKnownCharRect = rect;
    }
    if (Array.isArray(payload.uiRects)) {
      latestUiRects = payload.uiRects.filter(
        (r) => r && typeof r.x === 'number' && typeof r.y === 'number' && r.width > 0 && r.height > 0
      );
    }
    if (typeof payload.hasOpenPanel === 'boolean') {
      latestHasOpenPanel = payload.hasOpenPanel;
    }
  });

  ipcMain.on('window:set-focusable', (_e, focusable) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    // 保持窗口始终 focusable: true，避免切回 WS_EX_NOACTIVATE 后 Win32 返回 MA_NOACTIVATEANDEAT 吞掉 mousedown
    const shouldFocus = !!focusable && !isPetHidden;
    if (shouldFocus) {
      petWindow.focus();
    }
  });

  ipcMain.on('window:move-by', (_e, dx, dy) => {
    if (!petWindow || isWindowLocked) return;
    const b = petWindow.getBounds();
    const canonical = getCanonicalPetSize(b);
    const clamped = clampPetBoundsAboveTaskbar({
      x: Math.round(b.x + dx),
      y: Math.round(b.y + dy),
      width: canonical.width,
      height: canonical.height,
    });
    petWindow.setBounds({
      x: clamped.x,
      y: clamped.y,
      width: canonical.width,
      height: canonical.height,
    });
  });

  ipcMain.on('window:drag-start', (_e, charRect) => {
    if (!petWindow || petWindow.isDestroyed() || isWindowLocked) return;
    clearInterval(dropFallTimer);
    dropFallTimer = null;
    clearDockedTarget(false);
    stopWindowDrag(false);
    dragCharRect = charRect || null;
    if (charRect && charRect.width > 10 && charRect.height > 10) {
      lastKnownCharRect = charRect;
    }
    dragStartCursor = screen.getCursorScreenPoint();
    const rawBounds = petWindow.getBounds();
    const canonical = getCanonicalPetSize(rawBounds);
    dragStartBounds = {
      x: rawBounds.x,
      y: rawBounds.y,
      width: canonical.width,
      height: canonical.height,
    };
    desktopSensor?.setFastMode(true);
    desktopSensor?.pollNow(false);
    dragTimer = setInterval(() => {
      if (!petWindow || petWindow.isDestroyed() || isWindowLocked || !dragStartCursor || !dragStartBounds) {
        stopWindowDrag(false);
        return;
      }
      const cur = screen.getCursorScreenPoint();
      const nx = Math.round(dragStartBounds.x + (cur.x - dragStartCursor.x));
      const ny = Math.round(dragStartBounds.y + (cur.y - dragStartCursor.y));
      const nextBounds = clampPetBoundsAboveTaskbar(
        {
          x: nx,
          y: ny,
          width: dragStartBounds.width,
          height: dragStartBounds.height,
        },
        dragCharRect
      );
      petWindow.setBounds({
        x: nextBounds.x,
        y: nextBounds.y,
        width: dragStartBounds.width,
        height: dragStartBounds.height,
      });
      const cand = findDockCandidate(nextBounds, dragCharRect);
      sendSnapPreview(!!cand, cand?.win?.title || cand?.win?.proc || '');
    }, getDisplayFrameIntervalMs(dragStartBounds));
  });

  ipcMain.on('window:drag-end', (_e, charRect) => {
    const stableCharRect = dragCharRect || charRect || null;
    if (stableCharRect && stableCharRect.width > 10 && stableCharRect.height > 10) {
      lastKnownCharRect = stableCharRect;
    }
    const finalBounds = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : null;
    const cand = finalBounds ? findDockCandidate(finalBounds, stableCharRect) : null;
    stopWindowDrag(!cand);
    if (cand && finalBounds) {
      applySnapToWindow(cand, finalBounds);
    }
    logger?.info('WINDOW', '拖拽结束', {
      finalBounds,
      docked: !!cand,
      dockTarget: cand?.win?.proc || '',
    });
    dragCharRect = null;
  });

  ipcMain.handle('window:hide', () => setPetVisible(false));
  ipcMain.handle('hub:open', (_e, tab = 'dock') => openHubWindow(tab));

  ipcMain.handle('window:save-scale', (_e, scale) => {
    const safeScale = clampScale(scale);
    const data = store.load();
    data.window.scale = safeScale;
    const adjusted = applyPetWindowScale(safeScale);
    if (adjusted) {
      data.window.x = adjusted.x;
      data.window.y = adjusted.y;
    }
    store.save(data);
    broadcastState();
    return safeScale;
  });

  ipcMain.handle('window:set-display-mode', (_e, mode) => {
    clearDockedTarget(false);
    const data = store.load();
    const nextMode = mode === 'full' ? 'full' : 'chibi';
    if (data.window.displayMode !== nextMode) {
      lastKnownCharRect = null;
    }
    data.window.displayMode = nextMode;
    store.save(data);
    broadcastState();
    return data.window.displayMode;
  });

  ipcMain.handle('window:toggle-hit-zones', () => {
    const data = store.load();
    data.window.showHitZones = !data.window.showHitZones;
    store.save(data);
    broadcastState();
    return data.window.showHitZones;
  });

  // 轻游戏养成 IPC
  ipcMain.handle('game:interact', (_e, { shipId, zone } = {}) => {
    const data = store.load();
    const active = store.getActiveSelection(data);
    const targetShipId = shipId || active?.ship?.id || '';
    const res = gameService.recordInteraction(data, targetShipId, zone || 'body');
    if (res.changed) {
      store.save(data);
      broadcastState();
    }
    return res;
  });

  ipcMain.handle('game:buy-food', (_e, { foodId, qty = 1 } = {}) => {
    const data = store.load();
    const res = gameService.buyFood(data, foodId, qty);
    if (res.ok) {
      store.save(data);
      broadcastState();
    }
    return res;
  });

  ipcMain.handle('game:feed-food', (_e, { shipId, foodId } = {}) => {
    const data = store.load();
    const active = store.getActiveSelection(data);
    const targetShipId = shipId || active?.ship?.id || '';
    const res = gameService.feedFood(data, targetShipId, foodId);
    if (res.ok) {
      store.save(data);
      broadcastState();
    }
    return res;
  });

  ipcMain.handle('game:claim-task', (_e, { taskId } = {}) => {
    const data = store.load();
    const res = gameService.claimTask(data, taskId);
    if (res.ok) {
      store.save(data);
      broadcastState();
      const allDailyClaimed = (gameService.DAILY_TASK_DEFS || []).every(
        (d) => !!data.game?.tasks?.dailyClaimed?.[d.id]
      );
      const isMvp = String(taskId || '').startsWith('w_') || allDailyClaimed;
      petWindow?.webContents.send('pet:voice-event', {
        zone: isMvp ? 'mvp' : 'mission_complete',
        reason: isMvp ? 'task-all-clear' : 'task-claim',
      });
    }
    return res;
  });

  ipcMain.handle('game:claim-all-tasks', () => {
    const data = store.load();
    const prevWeekly = { ...(data.game?.tasks?.weeklyClaimed || {}) };
    const res = gameService.claimAllTasks(data);
    if (res.claimedCount > 0) {
      store.save(data);
      broadcastState();
      const curWeekly = data.game?.tasks?.weeklyClaimed || {};
      const claimedAnyWeekly = Object.keys(curWeekly).some((k) => curWeekly[k] && !prevWeekly[k]);
      const allDailyClaimed = (gameService.DAILY_TASK_DEFS || []).every(
        (d) => !!data.game?.tasks?.dailyClaimed?.[d.id]
      );
      const isMvp = claimedAnyWeekly || allDailyClaimed;
      petWindow?.webContents.send('pet:voice-event', {
        zone: isMvp ? 'mvp' : 'mission_complete',
        reason: isMvp ? 'task-all-clear' : 'task-claim-all',
      });
    }
    return res;
  });

  ipcMain.handle('game:complete-focus', (_e, { shipId, minutes } = {}) => {
    const data = store.load();
    const active = store.getActiveSelection(data);
    const targetShipId = shipId || active?.ship?.id || '';
    const res = gameService.completeFocus(data, targetShipId, minutes);
    store.save(data);
    broadcastState();
    return res;
  });

  ipcMain.handle('game:debug-adjust', (_e, { shipId, patch } = {}) => {
    const data = store.load();
    const active = store.getActiveSelection(data);
    const targetShipId = shipId || active?.ship?.id || '';
    const res = gameService.debugAdjust(data, targetShipId, patch || {});
    store.save(data);
    broadcastState();
    return res;
  });

  ipcMain.handle('dock:save-skin-preview', (_e, { shipId, skinId, dataUrl }) => {
    if (!shipId || !skinId || !dataUrl || !dataUrl.startsWith('data:image/png;base64,')) {
      return false;
    }
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    const previewsDir = path.join(store.modelsRoot, 'previews');
    fs.mkdirSync(previewsDir, { recursive: true });
    const safeName = `${String(skinId).replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    fs.writeFileSync(path.join(previewsDir, safeName), Buffer.from(base64, 'base64'));

    const data = store.load();
    const ship = data.ships.find((s) => s.id === shipId);
    const skin = ship?.skins.find((sk) => sk.id === skinId);
    if (skin) {
      skin.previewRel = path.join('previews', safeName);
      store.save(data);
      broadcastState();
      return true;
    }
    return false;
  });

  ipcMain.handle('voice:get-interaction', async (_e, payload) => {
    if (!voiceService) return { ok: false, text: '', audioUrl: '' };
    const data = store.load();
    const ship = (data.ships || []).find((s) => s.id === payload?.shipId);
    const res = await voiceService.getInteraction({
      ...(payload || {}),
      affection: typeof ship?.affection === 'number' ? ship.affection : (payload?.affection ?? 50),
      voicePoolConfig: data.voicePoolConfig,
    });
    return {
      ...res,
      audioUrl: res.audioRel ? toVoiceUrl(res.audioRel) : '',
    };
  });

  ipcMain.handle('voice:get-catalog', (_e, payload) => {
    if (!voiceService) return { ok: false, items: [] };
    const data = store.load();
    const ship = (data.ships || []).find((s) => s.id === payload?.shipId);
    return voiceService.getVoiceCatalog({
      ...(payload || {}),
      affection: typeof ship?.affection === 'number' ? ship.affection : 50,
      isOath: !!(ship?.oath || payload?.isOath),
      voicePoolConfig: data.voicePoolConfig,
    });
  });

  ipcMain.handle('voice:save-pool', (_e, { skinPoolKey, enabledKeys } = {}) => {
    if (!skinPoolKey) return { ok: false };
    const data = store.load();
    data.voicePoolConfig = data.voicePoolConfig || { bySkin: {} };
    data.voicePoolConfig.bySkin = data.voicePoolConfig.bySkin || {};
    if (enabledKeys === null) {
      delete data.voicePoolConfig.bySkin[String(skinPoolKey)];
    } else if (Array.isArray(enabledKeys)) {
      data.voicePoolConfig.bySkin[String(skinPoolKey)] = [...new Set(enabledKeys.map(String))];
    }
    store.save(data);
    broadcastState();
    return { ok: true };
  });

  ipcMain.handle('voice:preview', async (_e, payload) => {
    if (!voiceService || !payload?.voiceKey) return { ok: false, text: '', audioUrl: '' };
    const data = store.load();
    const res = await voiceService.getInteraction({
      ...payload,
      strictKey: payload.voiceKey,
      voicePoolConfig: data.voicePoolConfig,
    });
    return {
      ...res,
      audioUrl: res.audioRel ? toVoiceUrl(res.audioRel) : '',
    };
  });

  ipcMain.handle('l2d:get-rules', async (_e, voiceSkinId) => {
    if (!voiceService || !voiceSkinId) return [];
    return voiceService.getL2dRules(voiceSkinId);
  });

  ipcMain.handle('l2d:save-state', (_e, { key, l2dState }) => {
    if (!key || !l2dState || typeof l2dState !== 'object') return false;
    const data = store.load();
    data.l2dStates = data.l2dStates || {};
    data.l2dStates[String(key)] = l2dState;
    store.save(data);
    return true;
  });

  ipcMain.handle('l2d:reset-state', (_e, key) => {
    if (!key) return false;
    const data = store.load();
    if (data.l2dStates && data.l2dStates[String(key)]) {
      delete data.l2dStates[String(key)];
      store.save(data);
    }
    return true;
  });

  ipcMain.handle('dock:ensure-chibi-spine', async (_e, { shipId, skinId, voiceSkinId } = {}) => {
    const data = store.load();
    const ship = data.ships.find((s) => s.id === shipId);
    const skin = ship?.skins?.find((sk) => sk.id === skinId);
    if (!ship || !skin) return { ok: false };

    if (skin.chibiSpineEntryRel) {
      const absExisting = path.join(store.modelsRoot, skin.chibiSpineEntryRel);
      if (isSdSkelComplete(absExisting)) {
        return { ok: true, entryUrl: toModelUrl(skin.chibiSpineEntryRel) };
      }
    }

    const prefabs = voiceService.resolveSdPrefabs({
      voiceSkinId: voiceSkinId || skin.voiceSkinId || '',
      skinId: skin.id,
      shipId: ship.id,
    });
    if (!prefabs.length) return { ok: false };

    const taskKey = `${shipId}:${skinId}`;
    if (sdFetchFailed.has(taskKey)) return { ok: false };
    if (sdFetchInFlight.has(taskKey)) return sdFetchInFlight.get(taskKey);

    const task = (async () => {
      for (const prefab of prefabs) {
        const relSkel = await downloadSdPrefabToCache(prefab);
        if (relSkel) {
          const latest = store.load();
          const targetShip = latest.ships.find((s) => s.id === shipId);
          const targetSkin = targetShip?.skins?.find((sk) => sk.id === skinId);
          if (targetSkin) {
            targetSkin.chibiSpineEntryRel = relSkel;
            store.save(latest);
            broadcastState();
          }
          return { ok: true, prefab, entryUrl: toModelUrl(relSkel) };
        }
      }
      sdFetchFailed.add(taskKey);
      return { ok: false };
    })();

    sdFetchInFlight.set(taskKey, task);
    try {
      return await task;
    } finally {
      sdFetchInFlight.delete(taskKey);
    }
  });

  ipcMain.handle('dock:sync-missing-assets', async () => {
    try {
      supplyService?.loadLocalIndex?.();
      voiceService?.reloadLocalIndexes?.();
      sdFetchFailed.clear();

      const data = store.load();
      const supplyItems = supplyService?.index?.items || [];
      const byVoiceSkinId = new Map();
      const bySkinId = new Map();
      const byShipName = new Map();
      const typeRank = { live2d: 0, spine: 1, static: 2 };

      const putBetter = (map, key, item) => {
        if (!key) return;
        const prev = map.get(key);
        if (!prev || (typeRank[item.type] ?? 9) < (typeRank[prev.type] ?? 9)) {
          map.set(key, item);
        }
      };

      for (const it of supplyItems) {
        const vsid = String(it.voiceSkinId || it.payload?.meta?.voiceSkinId || '').trim();
        putBetter(byVoiceSkinId, vsid, it);
        putBetter(bySkinId, String(it.skinId || '').trim(), it);
        if (it.shipName && !byShipName.has(it.shipName)) {
          byShipName.set(it.shipName, it);
        }
      }

      const entries = [];
      for (const ship of data.ships || []) {
        for (const skin of ship.skins || []) {
          entries.push({ ship, skin });
        }
      }

      const total = entries.length;
      let updatedSd = 0;
      let updatedCover = 0;
      let updatedChibi = 0;
      let updatedMeta = 0;
      let failedSd = 0;
      let changed = false;

      const sendProgress = (current, shipName, skinName, message) => {
        hubWindow?.webContents.send('dock:sync-progress', {
          current,
          total,
          shipName,
          skinName,
          message,
        });
      };

      const checkLocalFileOk = (rel, minSize = 256) => {
        if (!rel) return false;
        try {
          const abs = path.join(store.modelsRoot, rel);
          return fs.existsSync(abs) && fs.statSync(abs).size > minSize;
        } catch {
          return false;
        }
      };

      const saveAssetFromUrl = async (url, safeSkinDir, fileName) => {
        if (!url) return '';
        try {
          const buf = await fetchBufferWithTimeout(url, 12000);
          if (buf.length <= 256) return '';
          const relDir = path.posix.join('synced_meta', safeSkinDir);
          const absDir = path.join(store.modelsRoot, 'synced_meta', safeSkinDir);
          fs.mkdirSync(absDir, { recursive: true });
          fs.writeFileSync(path.join(absDir, fileName), buf);
          return path.posix.join(relDir, fileName);
        } catch {
          return '';
        }
      };

      const shipPatches = new Map();
      const skinPatches = new Map();

      for (let i = 0; i < entries.length; i++) {
        const { ship, skin } = entries[i];
        sendProgress(i + 1, ship.name || '', skin.name || '', '检查中');

        const rawVsid = String(skin.voiceSkinId || '').trim();
        const matchSkin =
          (rawVsid && byVoiceSkinId.get(rawVsid)) ||
          bySkinId.get(String(skin.id || '').trim()) ||
          null;
        const matchShip = matchSkin || byShipName.get(ship.name) || null;

        // 1. 补全舰娘元数据
        const shipPatch = {};
        if (matchShip) {
          if ((!ship.faction || ship.faction === '未知') && matchShip.faction) {
            shipPatch.faction = matchShip.faction;
          }
          if ((!ship.shipType || ship.shipType === '其他') && matchShip.shipType) {
            shipPatch.shipType = matchShip.shipType;
          }
          if (!ship.rarity && matchShip.rarity) {
            shipPatch.rarity = matchShip.rarity;
          }
          if (!ship.gid && matchShip.gid) {
            shipPatch.gid = matchShip.gid;
          }
        }
        if (Object.keys(shipPatch).length) {
          shipPatches.set(ship.id, { ...(shipPatches.get(ship.id) || {}), ...shipPatch });
          Object.assign(ship, shipPatch);
          updatedMeta += 1;
          changed = true;
        }

        const skinPatch = {};
        // 2. 补全 voiceSkinId
        if (!skin.voiceSkinId) {
          const resolvedVsid =
            matchSkin?.voiceSkinId ||
            matchSkin?.payload?.meta?.voiceSkinId ||
            voiceService?.resolveKnownSkinId?.({
              voiceSkinId: '',
              skinId: skin.id,
              shipId: ship.id,
            }) ||
            '';
          if (resolvedVsid) {
            skinPatch.voiceSkinId = String(resolvedVsid);
            skin.voiceSkinId = skinPatch.voiceSkinId;
            updatedMeta += 1;
            changed = true;
          }
        }

        // 3. 补全 SD Q 版动态 Spine 骨骼
        const absSd = skin.chibiSpineEntryRel
          ? path.join(store.modelsRoot, skin.chibiSpineEntryRel)
          : '';
        if (!absSd || !isSdSkelComplete(absSd)) {
          const prefabs = voiceService.resolveSdPrefabs({
            voiceSkinId: skin.voiceSkinId || '',
            skinId: skin.id,
            shipId: ship.id,
          });
          if (prefabs.length) {
            sendProgress(i + 1, ship.name || '', skin.name || '', '补全 Q 版骨骼');
            let fetched = '';
            for (const prefab of prefabs) {
              const relSkel = await downloadSdPrefabToCache(prefab);
              if (relSkel) {
                fetched = relSkel;
                break;
              }
            }
            if (fetched) {
              skinPatch.chibiSpineEntryRel = fetched;
              updatedSd += 1;
              changed = true;
            } else {
              failedSd += 1;
            }
          }
        }

        const safeSkinDir = String(skin.id || skin.voiceSkinId || `skin_${i}`).replace(/[^a-zA-Z0-9_-]/g, '_');
        const metaObj = matchSkin?.payload?.meta || {};
        const coverUrl = metaObj.coverUrl || (matchSkin?.type === 'static' ? matchSkin.payload?.url : '') || '';
        const chibiUrl = metaObj.chibiUrl || matchSkin?.payload?.chibiUrl || '';

        // 4. 补全封面图
        if ((isBadPreviewRel(skin.previewRel) || !checkLocalFileOk(skin.previewRel)) && coverUrl) {
          sendProgress(i + 1, ship.name || '', skin.name || '', '补全封面');
          const relCover = await saveAssetFromUrl(coverUrl, safeSkinDir, 'cover.png');
          if (relCover) {
            skinPatch.previewRel = relCover;
            updatedCover += 1;
            changed = true;
          }
        }

        // 5. 补全静态 Q 版图
        if (!checkLocalFileOk(skin.chibiRel) && chibiUrl) {
          sendProgress(i + 1, ship.name || '', skin.name || '', '补全 Q 版图');
          const relChibi = await saveAssetFromUrl(chibiUrl, safeSkinDir, 'chibi.png');
          if (relChibi) {
            skinPatch.chibiRel = relChibi;
            updatedChibi += 1;
            changed = true;
          }
        }

        if (Object.keys(skinPatch).length) {
          skinPatches.set(`${ship.id}::${skin.id}`, skinPatch);
        }
      }

      if (changed) {
        // 并发安全合并：重新读取最新磁盘状态再打补丁，避免覆盖用户在同步期间的设置/切舰操作
        const latest = store.load();
        for (const ship of latest.ships || []) {
          const sp = shipPatches.get(ship.id);
          if (sp) Object.assign(ship, sp);
          for (const skin of ship.skins || []) {
            const skp = skinPatches.get(`${ship.id}::${skin.id}`);
            if (skp) Object.assign(skin, skp);
          }
        }
        store.save(latest);
        broadcastState();
      }

      return {
        ok: true,
        total,
        updatedSd,
        updatedCover,
        updatedChibi,
        updatedMeta,
        failedSd,
      };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('dock:import-chibi-spine', async (_e, { shipId, skinId }) => {
    const parentWin = hubWindow && !hubWindow.isDestroyed() ? hubWindow : petWindow;
    const picked = await dialog.showOpenDialog(parentWin, {
      title: '选择 SD Spine Q 版文件夹（含 .skel / .atlas / .png）',
      properties: ['openDirectory'],
    });
    if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };

    const srcDir = picked.filePaths[0];
    const allFiles = walkFiles(srcDir);
    const skelEntry = allFiles.find((f) => f.toLowerCase().endsWith('.skel'));
    if (!skelEntry) return { ok: false, error: '未在文件夹中找到 .skel 文件' };

    const stamp = Date.now();
    const safeSkin = String(skinId || 'skin').replace(/[^a-zA-Z0-9_-]/g, '_');
    const folder = `chibi_spine_${safeSkin}_${stamp}`;
    copyDirRecursive(srcDir, path.join(store.modelsRoot, folder));
    const entryRel = path.join(folder, path.relative(srcDir, skelEntry));

    const data = store.load();
    const ship = data.ships.find((s) => s.id === shipId);
    const skin = ship?.skins.find((sk) => sk.id === skinId);
    if (!skin) return { ok: false, error: '未找到对应皮肤' };

    skin.chibiSpineEntryRel = entryRel;
    store.save(data);
    broadcastState();
    return { ok: true, entryRel };
  });

  // 立即切换桌宠展示指定舰娘与皮肤（若不在秘书舰槽位则替换当前活动槽位或新增）
  ipcMain.handle('dock:activate-skin', (_e, { shipId, skinId }) => {
    const data = store.load();
    const existIdx = data.secretaries.findIndex((s) => s.shipId === shipId && s.skinId === skinId);
    if (existIdx >= 0) {
      data.activeSecretaryIndex = existIdx;
    } else if (data.secretaries.length < 5) {
      data.secretaries.push({ shipId, skinId, period: 'any' });
      data.activeSecretaryIndex = data.secretaries.length - 1;
    } else {
      const idx = Math.min(data.activeSecretaryIndex || 0, data.secretaries.length - 1);
      data.secretaries[idx] = { shipId, skinId, period: data.secretaries[idx]?.period || 'any' };
    }
    store.save(data);
    broadcastState();
    return true;
  });

  ipcMain.handle('dock:delete-skin', (_e, { shipId, skinId }) => {
    const data = store.load();
    const ship = data.ships.find((s) => s.id === shipId);
    const removedSkin = ship?.skins.find((sk) => sk.id === skinId) || null;
    if (ship) {
      ship.skins = ship.skins.filter((sk) => sk.id !== skinId);
      if (ship.preferredSkinId === skinId) ship.preferredSkinId = '';
      if (!ship.skins.length) {
        data.ships = data.ships.filter((s) => s.id !== shipId);
      }
    }
    data.secretaries = data.secretaries.filter((s) => !(s.shipId === shipId && s.skinId === skinId));
    if (Array.isArray(data.secretaryPool)) {
      data.secretaryPool = data.secretaryPool.filter((p) => !(p.shipId === shipId && p.skinId === skinId));
    }
    if (data.activeSecretaryIndex >= data.secretaries.length) data.activeSecretaryIndex = 0;
    store.save(data);

    // 清理不再被任何剩余皮肤引用的本地下载/导入目录，防止 userData/models 无限膨胀
    if (removedSkin) {
      try {
        const remainingTopDirs = new Set();
        const collectTopDir = (rel) => {
          if (!rel) return '';
          const parts = String(rel).split(/[\\/]+/).filter(Boolean);
          return parts[0] || '';
        };
        for (const sh of data.ships || []) {
          for (const sk of sh.skins || []) {
            for (const rel of [sk.relativeEntry, ...(sk.relativePaths || []), sk.previewRel, sk.chibiRel, sk.chibiSpineEntryRel]) {
              const top = collectTopDir(rel);
              if (top) remainingTopDirs.add(top);
            }
          }
        }
        const candidates = [
          removedSkin.relativeEntry,
          ...(removedSkin.relativePaths || []),
        ]
          .map(collectTopDir)
          .filter((d) => d && /^(dl_|local_|chibi_spine_)/.test(d) && !remainingTopDirs.has(d));
        for (const dirName of new Set(candidates)) {
          const absDir = path.join(store.modelsRoot, dirName);
          if (isPathInsideRoot(store.modelsRoot, absDir) && fs.existsSync(absDir)) {
            fs.rmSync(absDir, { recursive: true, force: true });
          }
        }
      } catch {}
    }

    broadcastState();
    return true;
  });

  ipcMain.handle('dock:set-preferred-skin', (_e, { shipId, skinId }) => {
    const data = store.load();
    const ship = data.ships.find((s) => s.id === shipId);
    if (!ship || !ship.skins.some((sk) => sk.id === skinId)) return false;
    ship.preferredSkinId = skinId;
    store.save(data);
    broadcastState();
    return true;
  });

  ipcMain.handle('dock:import-local', (_e, shipName) => importLocalFolderToDock(shipName));

  // 秘书舰槽位管理
  ipcMain.handle('secretary:next', () => switchNextSecretary());

  ipcMain.handle('secretary:add', (_e, { shipId, skinId, period = 'any' }) => {
    const data = store.load();
    if (data.secretaries.length >= 5) return { ok: false, error: '最多设置 5 个秘书舰槽位' };
    if (!data.secretaries.some((s) => s.shipId === shipId && s.skinId === skinId)) {
      data.secretaries.push({ shipId, skinId, period });
      store.save(data);
      broadcastState();
    }
    return { ok: true };
  });

  ipcMain.handle('secretary:update-slot', (_e, { index, period }) => {
    const data = store.load();
    if (data.secretaries[index]) {
      data.secretaries[index].period = period;
      store.save(data);
      broadcastState();
    }
    return true;
  });

  ipcMain.handle('secretary:remove-slot', (_e, index) => {
    const data = store.load();
    data.secretaries.splice(index, 1);
    if (data.activeSecretaryIndex >= data.secretaries.length) data.activeSecretaryIndex = 0;
    store.save(data);
    broadcastState();
    return true;
  });

  ipcMain.handle('secretary:select-slot', (_e, index) => {
    const data = store.load();
    if (index >= 0 && index < data.secretaries.length) {
      data.activeSecretaryIndex = index;
      store.save(data);
      broadcastState();
    }
    return true;
  });

  ipcMain.handle('secretary:reorder', (_e, { fromIndex, toIndex }) => {
    const data = store.load();
    const list = data.secretaries || [];
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= list.length ||
      toIndex >= list.length ||
      fromIndex === toIndex
    ) {
      return false;
    }
    const activeItem = list[data.activeSecretaryIndex || 0];
    const [moved] = list.splice(fromIndex, 1);
    list.splice(toIndex, 0, moved);
    const nextActiveIdx = list.indexOf(activeItem);
    data.activeSecretaryIndex = nextActiveIdx >= 0 ? nextActiveIdx : 0;
    store.save(data);
    broadcastState();
    return true;
  });

  ipcMain.handle('secretary:toggle-pool', (_e, { shipId, skinId, byShip }) => {
    const data = store.load();
    data.secretaryPool = Array.isArray(data.secretaryPool) ? data.secretaryPool : [];
    if (byShip) {
      const exists = data.secretaryPool.some((p) => p.shipId === shipId);
      if (exists) {
        data.secretaryPool = data.secretaryPool.filter((p) => p.shipId !== shipId);
      } else {
        const ship = data.ships.find((s) => s.id === shipId);
        const primary = ship ? pickShipPrimarySkin(ship) : null;
        const targetSkinId = skinId || primary?.id;
        if (targetSkinId) data.secretaryPool.push({ shipId, skinId: targetSkinId });
      }
    } else {
      const idx = data.secretaryPool.findIndex((p) => p.shipId === shipId && p.skinId === skinId);
      if (idx >= 0) data.secretaryPool.splice(idx, 1);
      else data.secretaryPool.push({ shipId, skinId });
    }
    store.save(data);
    broadcastState();
    return data.secretaryPool;
  });

  ipcMain.handle('secretary:set-pool', (_e, list) => {
    const data = store.load();
    data.secretaryPool = Array.isArray(list) ? list : [];
    store.save(data);
    broadcastState();
    return data.secretaryPool;
  });

  ipcMain.handle('secretary:roll-from-pool', () => {
    const data = store.load();
    const ok = rollPoolIntoSecretaries(data);
    if (!ok) return { ok: false, error: '候选池为空，请先勾选至少 1 位舰娘' };
    store.save(data);
    broadcastState();
    return { ok: true, count: data.secretaries.length };
  });

  ipcMain.handle('dock:toggle-oath', async (_e, { shipId }) => {
    const data = store.load();
    gameService.ensureGameState(data);
    const ship = data.ships.find((s) => s.id === shipId);
    if (!ship) return { ok: false, oath: false, playedOnPet: false, voice: null };
    if (!ship.oath && (Number(ship.affection) || 0) < 100) {
      return {
        ok: false,
        oath: false,
        playedOnPet: false,
        voice: null,
        error: '亲密度满 100 后方可缔结誓约',
      };
    }
    ship.oath = !ship.oath;
    if (ship.oath && ship.affection < 100) ship.affection = 100;
    store.save(data);
    broadcastState();

    if (!ship.oath) {
      return { ok: true, oath: false, playedOnPet: false, voice: null };
    }

    const active = getHydratedState()?.active;
    const isOnDesktop = active?.ship?.id === ship.id;
    const targetSkin = isOnDesktop ? active.skin : pickShipPrimarySkin(ship);
    let voicePayload = {
      shipId: ship.id,
      shipName: ship.name,
      text: '今后也要一直陪在我身边哦，指挥官。',
      audioUrl: '',
    };
    try {
      const voiceRes = await voiceService.getInteraction({
        shipId: ship.id,
        skinId: targetSkin?.id || '',
        voiceSkinId: targetSkin?.voiceSkinId || '',
        zone: 'propose',
        preferredKey: 'propose',
        isOath: true,
      });
      voicePayload = {
        shipId: ship.id,
        shipName: ship.name,
        text: voiceRes?.text || voicePayload.text,
        audioUrl: voiceRes?.audioRel ? toVoiceUrl(voiceRes.audioRel) : '',
      };
    } catch {}

    if (isOnDesktop) {
      petWindow?.webContents.send('pet:oath-voice', voicePayload);
      return { oath: true, playedOnPet: true, voice: voicePayload };
    }
    return { oath: true, playedOnPet: false, voice: voicePayload };
  });

  ipcMain.handle('dock:mark-introduced', (_e, { shipId } = {}) => {
    if (!shipId) return false;
    const data = store.load();
    const ship = data.ships.find((s) => s.id === shipId);
    if (!ship || ship.introduced !== false) return false;
    ship.introduced = true;
    store.save(data);
    broadcastState();
    return true;
  });

  ipcMain.handle('settings:save', (_e, patch) => {
    const data = store.load();
    if (patch.rotation) data.rotation = { ...data.rotation, ...patch.rotation };
    if (patch.reminders) data.reminders = { ...data.reminders, ...patch.reminders };
    if (patch.ai) data.ai = { ...data.ai, ...patch.ai };
    if (patch.window) {
      if (patch.window.displayMode && patch.window.displayMode !== data.window.displayMode) {
        lastKnownCharRect = null;
      }
      data.window = { ...data.window, ...patch.window };
      if (typeof patch.window.scale === 'number') {
        data.window.scale = clampScale(patch.window.scale);
        const adjusted = applyPetWindowScale(data.window.scale);
        if (adjusted) {
          data.window.x = adjusted.x;
          data.window.y = adjusted.y;
        }
      }
      if (typeof patch.window.isLocked === 'boolean') {
        isWindowLocked = patch.window.isLocked;
        if (isWindowLocked) stopWindowDrag(false);
      }
      if (typeof patch.window.alwaysOnTop === 'boolean') {
        petWindow?.setAlwaysOnTop(patch.window.alwaysOnTop, 'screen-saver');
      }
      if (typeof patch.window.openAtLogin === 'boolean') {
        applyOpenAtLogin(patch.window.openAtLogin);
      }
      if (typeof patch.window.autoHideFullscreen === 'boolean' && !patch.window.autoHideFullscreen && isPetHiddenByFullscreen) {
        isPetHiddenByFullscreen = false;
        syncEffectivePetVisibility('fullscreen-disabled');
      }
    }
    store.save(data);
    restartBackgroundTimers();
    broadcastState();
    return true;
  });

  // 换装商城多维搜索与一键下载入船坞
  ipcMain.handle('supply:search', async (_e, params) => {
    return supplyService.search(params || {});
  });

  ipcMain.handle('supply:refresh-index', async () => {
    const res = await supplyService.refreshOnlineIndex();
    voiceService.reloadLocalIndexes();
    return res;
  });

  ipcMain.handle('supply:download', async (event, item) => {
    const skinMeta = await supplyService.downloadItemToModels(item, store.modelsRoot, (msg) => {
      event.sender.send('supply:progress', { supplyId: item.supplyId, message: msg });
    });
    const data = store.load();
    const existedBefore = data.ships.some((s) => s.id === item.shipId);
    store.upsertShipAndSkin(
      data,
      {
        id: item.shipId,
        gid: item.gid || '',
        name: item.shipName,
        enName: item.enName || item.shipName,
        faction: item.faction || '其他',
        shipType: item.shipType || '其他',
        rarity: item.rarity || 'SR',
      },
      skinMeta
    );
    if (!existedBefore) {
      const addedShip = data.ships.find((s) => s.id === item.shipId);
      if (addedShip) addedShip.introduced = false;
    }
    store.save(data);
    broadcastState();
    return skinMeta;
  });

  // AI 陪聊（自动按当前秘书舰角色切换人设！）
  ipcMain.handle('ai:chat', async (_e, { message, history = [] }) => {
    const data = store.load();
    const active = store.getActiveSelection(data);
    const shipName = active?.ship?.name || '长门';
    const defaultPersona =
      active?.ship?.persona ||
      `你是《碧蓝航线》中的舰娘「${shipName}」，正在作为秘书舰陪伴指挥官工作与生活。请用贴合角色性格的简短自然中文（1~3句）回应指挥官。`;
    let systemPrompt = data.ai.customPrompt?.trim() || defaultPersona;
    if (data.window?.activityAware !== false && latestActivityContext?.category && latestActivityContext.category !== 'idle') {
      const actLabelMap = {
        coding: '正在写代码',
        video: '正在看视频',
        game: '正在玩游戏',
        office: '正在办公或学习',
        browse: '正在浏览网页社区',
      };
      const label = actLabelMap[latestActivityContext.category];
      if (label) {
        systemPrompt += `\n（当前观察：指挥官此刻${label}，可自然轻巧地呼应一句，不必刻意报软件名。）`;
      }
    }

    if (!data.ai.apiKey || !data.ai.apiKey.trim()) {
      const offlineMap = {
        长门: [
          '吾乃重樱神子长门。汝若想与吾深谈，可在港区中心填入 API Key；不过此刻静静陪在汝身侧，倒也不坏。',
          '唔……指挥官，纵使公务繁忙，也莫忘了歇息与饮茶。',
        ],
        爱宕: [
          '呵呵，指挥官这么想和姐姐聊天呀？去港区中心配好 API Key，姐姐就能一直陪你聊个够哦~',
          '辛苦啦指挥官，要不要靠在姐姐这里稍微休息一会儿呢？',
        ],
      };
      const pool = offlineMap[shipName] || [
        `指挥官，${shipName}一直在你身边哦~去「港区中心 → 陪伴与设置」填入 API Key 就能解锁真实 AI 陪聊啦！`,
      ];
      return { ok: true, reply: pool[Math.floor(Math.random() * pool.length)] };
    }

    const safeHistory = Array.isArray(history)
      ? history
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .slice(-8)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }))
      : [];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const endpoint = `${(data.ai.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '')}/chat/completions`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.ai.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: data.ai.model || 'deepseek-chat',
          messages: [{ role: 'system', content: systemPrompt }, ...safeHistory, { role: 'user', content: String(message || '').slice(0, 1500) }],
          temperature: 0.8,
          max_tokens: 180,
        }),
        signal: controller.signal,
      });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const json = await res.json();
      return { ok: true, reply: json?.choices?.[0]?.message?.content?.trim() || '……' };
    } catch (err) {
      if (err?.name === 'AbortError') return { ok: false, error: '请求超时，请检查网络或接口地址' };
      return { ok: false, error: err?.message || '网络请求失败' };
    } finally {
      clearTimeout(timer);
    }
  });
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (petWindow && !petWindow.isDestroyed()) {
      setPetVisible(true);
    }
    if (hubWindow && !hubWindow.isDestroyed() && hubWindow.isVisible()) {
      openHubWindow('dock');
    }
  });

  app.whenReady().then(async () => {
    const bundledSamples = path.join(process.resourcesPath, 'samples');
    const bundledDataCandidates = [
      path.join(process.resourcesPath, 'data'),
      path.join(process.cwd(), 'data'),
    ];
    const bundledDataDir = bundledDataCandidates.find((d) => fs.existsSync(d)) || '';
    const userDataDir = app.getPath('userData');
    logger = createLogger(userDataDir);
    await logger.logStartupEnvironment({ app, screen });
    store = createDockStore(userDataDir, bundledSamples);
    const initData = store.seedInitialSamplesIfEmpty();
    isWindowLocked = !!initData?.window?.isLocked;
    if (!isSelfCheck && typeof initData?.window?.openAtLogin === 'boolean') {
      applyOpenAtLogin(initData.window.openAtLogin);
    }
    voiceService = new VoiceService(userDataDir, bundledDataDir);
    supplyService = new SupplyService(userDataDir, bundledDataDir);

    const srv = await startLocalAssetServer(store.modelsRoot, voiceService.voicesRoot);
    assetServer = srv.server;
    assetPort = srv.port;

    setupIpc();
    createPetWindow();
    createTray();
    restartBackgroundTimers();
    if (!isSelfCheck) {
      clearInterval(gameTickTimer);
      gameTickTimer = setInterval(() => {
        try {
          const cur = store.load();
          gameService.ensureGameState(cur);
          const active = store.getActiveSelection(cur);
          const activeShip = active ? cur.ships.find((s) => s.id === active.ship.id) : null;
          const prevSupply = Number(cur.game?.dorm?.supply) || 0;
          const prevMood = typeof activeShip?.mood === 'number' ? activeShip.mood : 100;
          const changed = gameService.tickOnlineMinute(cur, active?.ship?.id || '');
          if (changed) {
            store.save(cur);
            broadcastState();
          }
          const nextSupply = Number(cur.game?.dorm?.supply) || 0;
          const nextMood = typeof activeShip?.mood === 'number' ? activeShip.mood : 100;
          const dormEmpty = prevSupply > 0 && nextSupply === 0;
          const lowMood = prevMood >= 40 && nextMood < 40;
          if ((dormEmpty || lowMood) && Date.now() - lastHpWarningAt >= 30 * 60 * 1000) {
            lastHpWarningAt = Date.now();
            petWindow?.webContents.send('pet:voice-event', {
              zone: 'hp_warning',
              reason: dormEmpty ? 'dorm-empty' : 'low-mood',
            });
          }
        } catch (err) {
          logger?.warn('GAME', '在线分钟结算异常', { error: err?.message || String(err) });
        }
      }, 60 * 1000);
      clearInterval(afkCheckTimer);
      afkCheckTimer = setInterval(() => {
        try {
          const idleSec = powerMonitor.getSystemIdleTime();
          if (idleSec >= 1200) {
            wasLongAfk = true;
          } else if (wasLongAfk && idleSec < 30) {
            wasLongAfk = false;
            petWindow?.webContents.send('pet:welcome-back');
          }
        } catch {}
      }, 20 * 1000);
      desktopSensor = new DesktopSensor({ logger });
      desktopSensor.on('sample', handleDesktopSample);
      desktopSensor.start();
      startCursorGuard();
    }
    const onDisplayChanged = (eventName) => {
      if (!petWindow || petWindow.isDestroyed()) return;
      const before = petWindow.getBounds();
      const safe = isRectVisibleOnAnyDisplay(before)
        ? clampPetBoundsToDisplays(before)
        : computePetWindowBoundsForScale(store.load()?.window?.scale || 1);
      if (safe.x !== before.x || safe.y !== before.y || safe.width !== before.width || safe.height !== before.height) {
        petWindow.setBounds(safe);
      }
      reinforcePetWindowAfterResume(eventName, true);
      logger?.info('WINDOW', `显示器配置变化 (${eventName})`, {
        before,
        after: safe,
        displays: screen.getAllDisplays().map((d) => ({
          id: d.id,
          workArea: d.workArea,
          scaleFactor: d.scaleFactor,
          hz: d.displayFrequency,
        })),
      });
    };
    screen.on('display-added', () => onDisplayChanged('display-added'));
    screen.on('display-removed', () => onDisplayChanged('display-removed'));
    screen.on('display-metrics-changed', () => onDisplayChanged('display-metrics-changed'));
    globalShortcut.register('CommandOrControl+Shift+H', togglePetVisibility);
    powerMonitor.on('unlock-screen', () => {
      reinforcePetWindowAfterResume('unlock-screen', true);
      petWindow?.webContents.send('pet:welcome-back');
    });
    powerMonitor.on('resume', () => {
      reinforcePetWindowAfterResume('resume', true);
      petWindow?.webContents.send('pet:welcome-back');
    });
  });
}

app.on('will-quit', () => {
  logger?.info('BOOT', '应用退出 (will-quit)');
  logger?.flushSync();
  globalShortcut.unregisterAll();
  stopWindowDrag(false);
  clearInterval(dropFallTimer);
  clearInterval(cursorGuardTimer);
  cursorGuardTimer = null;
  clearTimeout(resumeReinforceTimer);
  resumeReinforceTimer = null;
  desktopSensor?.stop();
  desktopSensor = null;
  clearTimeout(movedSaveTimer);
  clearInterval(rotationTimer);
  clearInterval(gameTickTimer);
  clearInterval(afkCheckTimer);
  if (assetServer) assetServer.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
