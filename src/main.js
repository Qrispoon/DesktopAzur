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
} = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { createDockStore } = require('./core/dockStore');
const { SupplyService } = require('./core/supplyService');
const { VoiceService } = require('./core/voiceService');
const { DesktopSensor } = require('./core/desktopSensor');

let petWindow = null;
let hubWindow = null;
let tray = null;
let assetServer = null;
let assetPort = 0;
let store = null;
let voiceService = null;
let supplyService = null;
let rotationTimer = null;
let drinkTimer = null;
let standTimer = null;
let isWindowLocked = false;
let desktopSensor = null;
const ALGWIKI_CHAR_BASE = 'https://algwiki.moe/assets/char';
const sdFetchInFlight = new Map();
const sdFetchFailed = new Set();

async function fetchBufferWithTimeout(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'DesktopAzur/0.8' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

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

function isBadPreviewRel(rel) {
  if (!rel) return true;
  const s = String(rel);
  return s.includes('changmen_6.png') || s.includes('texture_00.png');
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
let movedSaveTimer = null;
let dockedTarget = null;
let dropFallTimer = null;
let lastSnapPreviewKey = '';
let lastDesktopCtxKey = '';
let latestDipWindows = [];

const IDE_PROC_RE = /^(code|code - insiders|cursor|windsurf|antigravity|idea64|idea|pycharm64|pycharm|webstorm64|webstorm|goland64|goland|clion64|clion|rider64|rider|devenv|sublime_text|zed|eclipse|androidstudio64|studio64|fleet)$/i;

function isIdeApp(proc, title) {
  const p = String(proc || '').trim();
  if (IDE_PROC_RE.test(p)) return true;
  if (/^electron$/i.test(p)) {
    return /(visual studio code|cursor|windsurf|antigravity)/i.test(String(title || ''));
  }
  return false;
}

function toDipRect(phys) {
  if (!phys) return null;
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

function normalizeCharRect(charRect, winBounds) {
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
  return {
    x: Math.round(w * 0.36),
    y: Math.round(h * 0.68),
    width: Math.round(w * 0.28),
    height: Math.round(h * 0.25),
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

function clampPetBoundsAboveTaskbar(bounds) {
  if (!bounds) return bounds;
  let work = null;
  try {
    work = screen.getDisplayMatching(bounds).workArea;
  } catch {
    work = screen.getPrimaryDisplay().workArea;
  }
  const maxY = Math.round(work.y + work.height - bounds.height);
  return {
    ...bounds,
    y: Math.min(Math.round(bounds.y), maxY),
  };
}

function applySnapToWindow(cand, winBounds) {
  if (!petWindow || petWindow.isDestroyed() || !cand?.win) return false;
  const { win, mode = 'top-edge', work = null } = cand;
  const cr = normalizeCharRect(cand.charRect, winBounds);
  const charCenterOffsetX = cr.x + cr.width / 2;
  const charTopOffsetY = cr.y;
  const charFootOffsetY = cr.y + cr.height;
  const minX = Math.round(win.x + 16 - charCenterOffsetX);
  const maxX = Math.round(win.x + win.width - 16 - charCenterOffsetX);
  const targetX = maxX >= minX ? Math.max(minX, Math.min(winBounds.x, maxX)) : Math.round(win.x + win.width / 2 - charCenterOffsetX);
  const targetY =
    mode === 'top-inner'
      ? Math.round((work?.y ?? 0) + 8 - charTopOffsetY)
      : Math.round(win.y - charFootOffsetY + 6);

  const clampedBounds = clampPetBoundsAboveTaskbar({
    x: targetX,
    y: targetY,
    width: winBounds.width,
    height: winBounds.height,
  });
  petWindow.setBounds(clampedBounds);

  dockedTarget = {
    hwnd: win.hwnd,
    mode,
    offsetFromWinLeft: clampedBounds.x - win.x,
    charCenterOffsetX,
    charTopOffsetY,
    charFootOffsetY,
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
    const startBounds = petWindow.getBounds();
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
  const rawWins = Array.isArray(raw.windows) ? raw.windows : [];
  latestDipWindows = rawWins.map(toDipRect).filter((w) => w && !isOwnDesktopAzurWindow(w));

  const fgDip = raw.fg ? toDipRect(raw.fg) : null;
  const fgProc = fgDip?.proc || '';
  const fgTitle = fgDip?.title || '';
  const isFullscreenGame = !!(fgDip && fgDip.isFullscreen && !isOwnDesktopAzurWindow(fgDip));
  const isIde = !!(fgDip && isIdeApp(fgProc, fgTitle));
  const mediaPlaying = !!raw.media?.playing;
  const mediaSource = String(raw.media?.source || '');

  const ctxKey = `${mediaPlaying ? 1 : 0}|${mediaSource}|${fgProc}|${isFullscreenGame ? 1 : 0}|${isIde ? 1 : 0}`;
  if (ctxKey !== lastDesktopCtxKey) {
    lastDesktopCtxKey = ctxKey;
    petWindow?.webContents.send('pet:desktop-context', {
      mediaPlaying,
      mediaSource,
      fgProc,
      fgTitle,
      isFullscreenGame,
      isIde,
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
    const minX = Math.round(targetWin.x + 16 - dockedTarget.charCenterOffsetX);
    const maxX = Math.round(targetWin.x + targetWin.width - 16 - dockedTarget.charCenterOffsetX);
    const rawX = Math.round(targetWin.x + dockedTarget.offsetFromWinLeft);
    const nextX = maxX >= minX ? Math.max(minX, Math.min(rawX, maxX)) : Math.round(targetWin.x + targetWin.width / 2 - dockedTarget.charCenterOffsetX);
    const nextY =
      dockedTarget.mode === 'top-inner'
        ? Math.round(work.y + 8 - (dockedTarget.charTopOffsetY ?? 0))
        : Math.round(targetWin.y - dockedTarget.charFootOffsetY + 6);
    if (Math.abs(nextX - curBounds.x) > 1 || Math.abs(nextY - curBounds.y) > 1) {
      const clampedBounds = clampPetBoundsAboveTaskbar({
        x: nextX,
        y: nextY,
        width: curBounds.width,
        height: curBounds.height,
      });
      if (Math.abs(clampedBounds.x - curBounds.x) > 1 || Math.abs(clampedBounds.y - curBounds.y) > 1) {
        petWindow.setBounds(clampedBounds);
      }
    }
  }
}

const PET_BASE_W = 620;
const PET_BASE_H = 740;

function clampScale(scale) {
  return Math.min(3.5, Math.max(0.35, +(Number(scale) || 1).toFixed(2)));
}

function computePetWindowBoundsForScale(scale, curBounds = null, display = null) {
  const safeScale = clampScale(scale);
  const targetDisplay = display || (curBounds ? screen.getDisplayMatching(curBounds) : screen.getPrimaryDisplay());
  const work = targetDisplay.workArea;
  const targetW = Math.min(work.width, Math.max(PET_BASE_W, Math.round(PET_BASE_W * Math.max(1, safeScale))));
  const targetH = Math.min(work.height, Math.max(PET_BASE_H, Math.round(PET_BASE_H * Math.max(1, safeScale))));

  const oldW = curBounds?.width || PET_BASE_W;
  const oldH = curBounds?.height || PET_BASE_H;
  const oldX = curBounds?.x ?? (work.x + work.width - targetW - 12);
  const oldY = curBounds?.y ?? (work.y + work.height - targetH - 6);

  let nx = oldX - Math.round((targetW - oldW) / 2);
  let ny = oldY - (targetH - oldH);
  nx = Math.max(work.x - Math.round(targetW * 0.25), Math.min(nx, work.x + work.width - Math.round(targetW * 0.35)));
  ny = Math.max(work.y, Math.min(ny, work.y + work.height - targetH));
  return { x: nx, y: ny, width: targetW, height: targetH };
}

function getPetWindowHwnd() {
  if (!petWindow || petWindow.isDestroyed() || process.platform !== 'win32') return 0;
  try {
    const buf = petWindow.getNativeWindowHandle();
    if (!buf || !buf.length) return 0;
    return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
  } catch {
    return 0;
  }
}

function stripPetCaption() {
  const hwnd = getPetWindowHwnd();
  if (hwnd > 0) desktopSensor?.stripWindowCaption?.(hwnd);
}

function applyPetWindowScale(scale) {
  if (!petWindow || petWindow.isDestroyed()) return null;
  const curBounds = petWindow.getBounds();
  const nextBounds = computePetWindowBoundsForScale(scale, curBounds);
  if (
    curBounds.width !== nextBounds.width ||
    curBounds.height !== nextBounds.height
  ) {
    petWindow.setMinimumSize(PET_BASE_W, PET_BASE_H);
    petWindow.setBounds(nextBounds);
    stripPetCaption();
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

function getSkinSortOrder(skin) {
  const sid = String(skin?.voiceSkinId || '').trim();
  if (/^\d+$/.test(sid)) return Number(sid);
  const id = String(skin?.id || '');
  const name = String(skin?.name || '');
  if (/default/i.test(id) || name.includes('默认')) return 0;
  const tailMatch = id.match(/(\d+)$/);
  if (tailMatch) return 1000000 + Number(tailMatch[1]);
  return 99999999;
}

function pickShipPrimarySkin(ship) {
  const skins = Array.isArray(ship?.skins) ? ship.skins : [];
  if (!skins.length) return null;
  if (ship.preferredSkinId) {
    const preferred = skins.find((sk) => sk.id === ship.preferredSkinId);
    if (preferred) return preferred;
  }
  const typeRank = { live2d: 0, spine: 1, static: 2 };
  const sorted = skins.slice().sort((a, b) => {
    const oa = getSkinSortOrder(a);
    const ob = getSkinSortOrder(b);
    if (oa !== ob) return oa - ob;
    const ta = typeRank[a.type] ?? 3;
    const tb = typeRank[b.type] ?? 3;
    if (ta !== tb) return ta - tb;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
  return sorted[0];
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

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.moc3': 'application/octet-stream',
  '.moc': 'application/octet-stream',
  '.skel': 'application/octet-stream',
  '.atlas': 'text/plain; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

function startLocalAssetServer(modelsRoot, voicesRoot) {
  return new Promise((resolve, reject) => {
    const absModelsRoot = path.resolve(modelsRoot);
    const absVoicesRoot = path.resolve(voicesRoot);
    assetServer = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url, 'http://127.0.0.1');
        let absRoot = '';
        let relPath = '';
        if (reqUrl.pathname.startsWith('/models/')) {
          absRoot = absModelsRoot;
          relPath = decodeURIComponent(reqUrl.pathname.slice('/models/'.length));
        } else if (reqUrl.pathname.startsWith('/voices/')) {
          absRoot = absVoicesRoot;
          relPath = decodeURIComponent(reqUrl.pathname.slice('/voices/'.length));
        } else {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const target = path.resolve(absRoot, relPath);
        if (!target.startsWith(absRoot) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(target).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache',
        });
        fs.createReadStream(target).pipe(res);
      } catch {
        res.writeHead(500);
        res.end('Server Error');
      }
    });
    assetServer.on('error', reject);
    assetServer.listen(0, '127.0.0.1', () => {
      assetPort = assetServer.address().port;
      resolve(assetPort);
    });
  });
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
  const ships = data.ships.map((ship) => ({
    ...ship,
    skins: ship.skins.map(hydrateSkin),
  }));
  const active = store.getActiveSelection(data);
  const activeHydrated = active
    ? {
        slotIndex: active.slotIndex,
        ship: {
          id: active.ship.id,
          name: active.ship.name,
          enName: active.ship.enName,
          persona: active.ship.persona,
          oath: !!active.ship.oath,
        },
        skin: hydrateSkin(active.skin),
      }
    : null;

  return {
    ...data,
    ships,
    active: activeHydrated,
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
  clearInterval(drinkTimer);
  clearInterval(standTimer);
  rotationTimer = null;
  drinkTimer = null;
  standTimer = null;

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

  // 定时健康提醒暂已停用（保留定时器清理逻辑，待后续重新设计）
}

function createPetWindow() {
  const data = store.load();
  const initScale = clampScale(data.window.scale || 1);
  const { x: workX, y: workY, width: workW, height: workH } = screen.getPrimaryDisplay().workArea;
  const initSize = computePetWindowBoundsForScale(initScale);
  const winW = initSize.width;
  const winH = initSize.height;
  const startX = typeof data.window.x === 'number' ? data.window.x : workX + workW - winW - 12;
  const rawStartY = typeof data.window.y === 'number' ? data.window.y : workY + workH - winH;
  const startY = clampPetBoundsAboveTaskbar({
    x: startX,
    y: rawStartY,
    width: winW,
    height: winH,
  }).y;

  petWindow = new BrowserWindow({
    width: winW,
    height: winH,
    minWidth: PET_BASE_W,
    minHeight: PET_BASE_H,
    x: startX,
    y: startY,
    transparent: true,
    frame: false,
    thickFrame: false,
    focusable: false,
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
    },
  });

  if (data.window.alwaysOnTop !== false) {
    petWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  petWindow.setIgnoreMouseEvents(true, { forward: true });
  petWindow.webContents.on('did-finish-load', () => {
    petWindow?.webContents.setZoomFactor(1);
    petWindow?.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  });
  petWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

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
    stripPetCaption();
    petWindow?.webContents.send('window:reset-interaction');
  });

  petWindow.on('focus', () => {
    stripPetCaption();
  });

  petWindow.on('show', () => {
    stripPetCaption();
  });

  petWindow.on('closed', () => {
    petWindow = null;
  });

  if (process.env.DESKTOP_AZUR_SELF_CHECK === '1') {
    const consoleErrors = [];
    petWindow.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 2 && !msg.includes('Insecure Content-Security-Policy')) {
        consoleErrors.push(msg);
      }
    });
    petWindow.webContents.on('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1500));
      const initialReport = await petWindow.webContents.executeJavaScript(`(() => {
        const b = window.__debugRenderer?.getBounds?.();
        const cx = b ? b.x + b.width / 2 : -1;
        const cy = b ? b.y + b.height / 2 : -1;
        const chibiHitTest = b ? !!window.__debugRenderer?.hitTest?.(cx, cy) : false;
        const bubble = document.getElementById('bubble');
        const bubbleTop = bubble ? parseFloat(bubble.style.top || '0') : 0;
        const bubbleNearChibi = !!(b && bubble && !bubble.classList.contains('hidden') && bubbleTop > 200 && bubbleTop < b.y + 20);
        return {
          pixi: !!window.PIXI,
          cubismCore: !!window.Live2DCubismCore,
          live2d: !!window.PIXI?.live2d?.Live2DModel,
          spine: !!window.PIXI?.spine?.Spine,
          manager: !!window.RendererManager,
          initialMode: window.__debugRenderer?.mode || '',
          chibiBounds: b,
          chibiHitTest,
          hitZonesCount: (window.__debugRenderer?.getHitZonesOverlay?.() || []).length,
          bubbleTop,
          bubbleNearChibi,
          shipName: document.getElementById('bubble-ship-name')?.textContent || '',
          hasEngineBadge: !!document.getElementById('engine-badge'),
          hasZoneBadge: !!document.getElementById('zone-badge'),
        };
      })()`);

      // 切换为 full 模式并载入爱宕 Live2D，验证 idle 与互斥手臂透明度
      const cur = store.load();
      cur.window.displayMode = 'full';
      const atagoIdx = cur.secretaries.findIndex((s) => s.shipId === 'atago');
      if (atagoIdx >= 0) cur.activeSecretaryIndex = atagoIdx;
      store.save(cur);
      broadcastState();
      await new Promise((r) => setTimeout(r, 1800));

      const l2dReport = await petWindow.webContents.executeJavaScript(`(() => {
        const ad = window.__debugRenderer?.adapter;
        const b = ad?.getBounds?.();
        const firstDrawable = ad?.model?.internalModel?.getDrawableIDs?.()?.[0] || '';
        const dRect = firstDrawable ? ad?.getDrawableScreenRect?.(firstDrawable) : null;
        return {
          mode: window.__debugRenderer?.mode || '',
          idleGroup: ad?.idleGroup || '',
          part28: ad?.getPartOpacity?.('Part28'),
          part35: ad?.getPartOpacity?.('Part35'),
          part24: ad?.getPartOpacity?.('Part24'),
          part27: ad?.getPartOpacity?.('Part27'),
          modelBounds: b,
          sampleDrawable: firstDrawable,
          sampleDrawableRect: dRect,
          drawableInsideBounds: !!(b && dRect && dRect.x >= b.x - 10 && dRect.y >= b.y - 10 && dRect.width > 1),
        };
      })()`);

      // 验证动态缩放扩展窗口大小并复位
      const boundsBefore = petWindow.getBounds();
      const scaledBounds = applyPetWindowScale(1.6);
      await new Promise((r) => setTimeout(r, 150));
      const boundsAfter = petWindow.getBounds();
      applyPetWindowScale(1.0);
      await new Promise((r) => setTimeout(r, 120));
      const boundsRestored = petWindow.getBounds();
      const scaleResizeReport = {
        before: { w: boundsBefore.width, h: boundsBefore.height },
        scaled: { w: boundsAfter.width, h: boundsAfter.height },
        restored: { w: boundsRestored.width, h: boundsRestored.height },
        grew: boundsAfter.width > boundsBefore.width && boundsAfter.height > boundsBefore.height,
        requested: scaledBounds ? { w: scaledBounds.width, h: scaledBounds.height } : null,
      };

      // 恢复默认 chibi 模式
      cur.window.displayMode = 'chibi';
      cur.activeSecretaryIndex = 0;
      store.save(cur);

      const st = getHydratedState();
      const nagato = st.ships.find((s) => s.id === 'nagato');
      const atago = st.ships.find((s) => s.id === 'atago');
      const hasAtlasCover = st.ships.some((sh) =>
        sh.skins.some(
          (sk) =>
            sk.previewRel &&
            (sk.previewRel.includes('changmen_6.png') || sk.previewRel.includes('texture_00.png'))
        )
      );

      let voiceCheck = { ok: false };
      let cnVoiceCheck = { ok: false };
      let siriusSearch = {};
      let shinanoCheck = {};
      let jianwuCheck = {};
      let l2dDedupCheck = {};
      let siriusHeadVoice = {};
      let siriusSpecialVoice = {};
      let l2dRulesCount = 0;
      try {
        voiceCheck = await voiceService.getInteraction({
          shipId: 'nagato',
          shipName: '长门',
          skinId: 'nagato_spine_6',
          voiceSkinId: '305055',
          zone: 'head',
        });
        cnVoiceCheck = await voiceService.getInteraction({
          shipId: 'atago',
          shipName: '爱宕',
          skinId: 'atago_l2d_2',
          voiceSkinId: '303121',
          zone: 'body',
          preferredKey: 'main1',
        });
        const rules = await voiceService.getL2dRules('9600141');
        l2dRulesCount = Array.isArray(rules) ? rules.length : 0;

        // 验证信浓 / 建武 L2D 与全量去重（适配真分页返回结构 { items, total, hasMore }）
        const shinanoRes = await supplyService.search({ query: '信浓', type: 'all' });
        const shinanoList = shinanoRes.items || [];
        const shinanoL2d = shinanoList.filter((x) => x.type === 'live2d');
        const shinanoDefaults = shinanoList.filter((x) => x.skinName === '默认');
        shinanoCheck = {
          total: shinanoRes.total,
          live2dCount: shinanoL2d.length,
          live2dFolders: shinanoL2d.map((x) => x.payload?.folder),
          defaultCount: shinanoDefaults.length,
        };

        const jianwuRes = await supplyService.search({ query: '建武', type: 'all' });
        const jianwuList = jianwuRes.items || [];
        const jianwuL2d = jianwuList.filter((x) => x.type === 'live2d');
        jianwuCheck = {
          total: jianwuRes.total,
          live2dCount: jianwuL2d.length,
          live2dFolders: jianwuL2d.map((x) => x.payload?.folder),
        };

        const allRes = await supplyService.search({ query: '', type: 'all', sort: 'rarity', limit: 60 });
        const allL2dRes = await supplyService.search({ query: '', type: 'live2d', limit: 200 });
        const allL2d = allL2dRes.items || [];
        const hxCount = allL2d.filter((x) => /_hx$/i.test(x.payload?.folder || '')).length;
        const emileCount = allL2d.filter((x) => /aimierbeierding_3/i.test(x.payload?.folder || '')).length;
        l2dDedupCheck = {
          indexSource: supplyService.getMeta().source,
          indexStats: supplyService.getMeta().stats,
          allTotal: allRes.total,
          firstAllRarity: allRes.items?.[0]?.rarity || '',
          firstAllType: allRes.items?.[0]?.type || '',
          returnedL2d: allL2d.length,
          l2dTotal: allL2dRes.total,
          hxCount,
          emile3Count: emileCount,
        };

        // 验证天狼星 Live2D 与静态立绘完整脸部
        const sRes = await supplyService.search({ query: '天狼星', type: 'all' });
        const sList = sRes.items || [];
        const sL2d = sList.filter((x) => x.type === 'live2d');
        siriusSearch = {
          total: sRes.total,
          live2dCount: sL2d.length,
        };

        siriusHeadVoice = await voiceService.getInteraction({
          shipName: '天狼星',
          voiceSkinId: '202208',
          zone: 'head',
        });
        siriusSpecialVoice = await voiceService.getInteraction({
          shipName: '天狼星',
          voiceSkinId: '202208',
          zone: 'special',
        });
      } catch (err) {
        voiceCheck = { ok: false, error: err?.message };
      }

      console.log(
        'SELF_CHECK_REPORT=' +
          JSON.stringify({
            ...initialReport,
            initialDisplayMode: initialReport.initialMode,
            voiceVolume: st.window?.voiceVolume,
            l2dReport,
            scaleResizeReport,
            dockShips: st.ships.length,
            nagatoSkins: nagato?.skins?.length || 0,
            atagoSkins: atago?.skins?.length || 0,
            hasAtlasCover,
            secretaries: st.secretaries.length,
            voiceCheck,
            cnVoiceCheck,
            l2dRulesCount,
            shinanoCheck,
            jianwuCheck,
            l2dDedupCheck,
            siriusSearch,
            siriusHeadVoice,
            siriusSpecialVoice,
            consoleErrors,
          })
      );
      app.quit();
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

function togglePetVisibility() {
  if (!petWindow) return;
  if (petWindow.isVisible()) petWindow.hide();
  else petWindow.showInactive();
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
    { type: 'separator' },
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
function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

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

  ipcMain.on('window:set-ignore-mouse', (_e, ignore) => {
    if (!petWindow) return;
    if (ignore) petWindow.setIgnoreMouseEvents(true, { forward: true });
    else petWindow.setIgnoreMouseEvents(false);
  });

  ipcMain.on('window:set-focusable', (_e, focusable) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    const next = !!focusable;
    petWindow.setFocusable(next);
    if (next) {
      petWindow.focus();
    } else {
      stripPetCaption();
    }
  });

  ipcMain.on('window:move-by', (_e, dx, dy) => {
    if (!petWindow || isWindowLocked) return;
    const b = petWindow.getBounds();
    const clamped = clampPetBoundsAboveTaskbar({
      x: Math.round(b.x + dx),
      y: Math.round(b.y + dy),
      width: b.width,
      height: b.height,
    });
    petWindow.setPosition(clamped.x, clamped.y);
  });

  ipcMain.on('window:drag-start', (_e, charRect) => {
    if (!petWindow || petWindow.isDestroyed() || isWindowLocked) return;
    clearInterval(dropFallTimer);
    dropFallTimer = null;
    clearDockedTarget(false);
    stopWindowDrag(false);
    dragCharRect = charRect || null;
    dragStartCursor = screen.getCursorScreenPoint();
    dragStartBounds = petWindow.getBounds();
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
      const nextBounds = clampPetBoundsAboveTaskbar({
        x: nx,
        y: ny,
        width: dragStartBounds.width,
        height: dragStartBounds.height,
      });
      petWindow.setBounds(nextBounds);
      const cand = findDockCandidate(nextBounds, dragCharRect);
      sendSnapPreview(!!cand, cand?.win?.title || cand?.win?.proc || '');
    }, getDisplayFrameIntervalMs(dragStartBounds));
  });

  ipcMain.on('window:drag-end', (_e, charRect) => {
    const stableCharRect = dragCharRect || charRect || null;
    const finalBounds = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : null;
    const cand = finalBounds ? findDockCandidate(finalBounds, stableCharRect) : null;
    stopWindowDrag(!cand);
    if (cand && finalBounds) {
      applySnapToWindow(cand, finalBounds);
    }
    dragCharRect = null;
  });

  ipcMain.handle('window:hide', () => petWindow?.hide());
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
    data.window.displayMode = mode === 'full' ? 'full' : 'chibi';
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

  ipcMain.handle('window:toggle-dnd', () => {
    const data = store.load();
    data.window.dndMode = !data.window.dndMode;
    store.save(data);
    broadcastState();
    return data.window.dndMode;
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
    const res = await voiceService.getInteraction(payload || {});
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
        let shipMetaChanged = false;
        if (matchShip) {
          if ((!ship.faction || ship.faction === '未知') && matchShip.faction) {
            ship.faction = matchShip.faction;
            shipMetaChanged = true;
          }
          if ((!ship.shipType || ship.shipType === '其他') && matchShip.shipType) {
            ship.shipType = matchShip.shipType;
            shipMetaChanged = true;
          }
          if (!ship.rarity && matchShip.rarity) {
            ship.rarity = matchShip.rarity;
            shipMetaChanged = true;
          }
          if (!ship.gid && matchShip.gid) {
            ship.gid = matchShip.gid;
            shipMetaChanged = true;
          }
        }
        if (shipMetaChanged) {
          updatedMeta += 1;
          changed = true;
        }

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
            skin.voiceSkinId = String(resolvedVsid);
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
              skin.chibiSpineEntryRel = fetched;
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
            skin.previewRel = relCover;
            updatedCover += 1;
            changed = true;
          }
        }

        // 5. 补全静态 Q 版图
        if (!checkLocalFileOk(skin.chibiRel) && chibiUrl) {
          sendProgress(i + 1, ship.name || '', skin.name || '', '补全 Q 版图');
          const relChibi = await saveAssetFromUrl(chibiUrl, safeSkinDir, 'chibi.png');
          if (relChibi) {
            skin.chibiRel = relChibi;
            updatedChibi += 1;
            changed = true;
          }
        }
      }

      if (changed) {
        store.save(data);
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
    const ship = data.ships.find((s) => s.id === shipId);
    if (!ship) return { oath: false, playedOnPet: false, voice: null };
    ship.oath = !ship.oath;
    store.save(data);
    broadcastState();

    if (!ship.oath) {
      return { oath: false, playedOnPet: false, voice: null };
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

  ipcMain.handle('settings:save', (_e, patch) => {
    const data = store.load();
    if (patch.rotation) data.rotation = { ...data.rotation, ...patch.rotation };
    if (patch.reminders) data.reminders = { ...data.reminders, ...patch.reminders };
    if (patch.ai) data.ai = { ...data.ai, ...patch.ai };
    if (patch.window) {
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
    const systemPrompt = data.ai.customPrompt?.trim() || defaultPersona;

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
          messages: [{ role: 'system', content: systemPrompt }, ...history.slice(-8), { role: 'user', content: message }],
          temperature: 0.8,
          max_tokens: 180,
        }),
      });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const json = await res.json();
      return { ok: true, reply: json?.choices?.[0]?.message?.content?.trim() || '……' };
    } catch (err) {
      return { ok: false, error: err?.message || '网络请求失败' };
    }
  });
}

app.whenReady().then(async () => {
  const bundledSamples = path.join(process.resourcesPath, 'samples');
  const bundledDataCandidates = [
    path.join(process.resourcesPath, 'data'),
    path.join(process.cwd(), 'data'),
  ];
  const bundledDataDir = bundledDataCandidates.find((d) => fs.existsSync(d)) || '';
  const userDataDir = app.getPath('userData');
  store = createDockStore(userDataDir, bundledSamples);
  const initData = store.seedInitialSamplesIfEmpty();
  isWindowLocked = !!initData?.window?.isLocked;
  if (
    process.env.DESKTOP_AZUR_SELF_CHECK !== '1' &&
    typeof initData?.window?.openAtLogin === 'boolean'
  ) {
    applyOpenAtLogin(initData.window.openAtLogin);
  }
  voiceService = new VoiceService(userDataDir, bundledDataDir);
  supplyService = new SupplyService(userDataDir, bundledDataDir);

  await startLocalAssetServer(store.modelsRoot, voiceService.voicesRoot);
  setupIpc();
  createPetWindow();
  createTray();
  restartBackgroundTimers();
  if (process.env.DESKTOP_AZUR_SELF_CHECK !== '1') {
    desktopSensor = new DesktopSensor();
    desktopSensor.on('sample', handleDesktopSample);
    desktopSensor.start();
    stripPetCaption();
  }
  globalShortcut.register('CommandOrControl+Shift+H', togglePetVisibility);
  powerMonitor.on('unlock-screen', () => petWindow?.webContents.send('pet:welcome-back'));
  powerMonitor.on('resume', () => petWindow?.webContents.send('pet:welcome-back'));
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopWindowDrag(false);
  clearInterval(dropFallTimer);
  desktopSensor?.stop();
  desktopSensor = null;
  clearTimeout(movedSaveTimer);
  clearInterval(rotationTimer);
  clearInterval(drinkTimer);
  clearInterval(standTimer);
  if (assetServer) assetServer.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
