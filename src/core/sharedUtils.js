const fs = require('fs');
const path = require('path');

const PET_BASE_W = 620;
const PET_BASE_H = 740;
const USER_AGENT = 'DesktopAzur/0.9';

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

/**
 * 原子写入文件：先写临时文件，成功后再替换目标文件（可选保留 .bak 备份）
 */
function atomicWriteFileSync(targetPath, data, { encoding = undefined, backup = false } = {}) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  if (encoding) {
    fs.writeFileSync(tmpPath, data, encoding);
  } else {
    fs.writeFileSync(tmpPath, data);
  }
  if (backup && fs.existsSync(targetPath)) {
    try {
      fs.copyFileSync(targetPath, `${targetPath}.bak`);
    } catch {}
  }
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    // 某些 Windows 杀软短时锁文件时回退覆盖写，并清理临时文件
    try {
      if (encoding) fs.writeFileSync(targetPath, data, encoding);
      else fs.writeFileSync(targetPath, data);
    } finally {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
    }
  }
}

function isBadPreviewRel(rel) {
  if (!rel) return true;
  const s = String(rel);
  return s.includes('changmen_6.png') || s.includes('texture_00.png');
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

function isPathInsideRoot(absRoot, targetPath) {
  const rel = path.relative(path.resolve(absRoot), path.resolve(targetPath));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function fetchBufferWithTimeout(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  PET_BASE_W,
  PET_BASE_H,
  USER_AGENT,
  copyDirRecursive,
  walkFiles,
  atomicWriteFileSync,
  isBadPreviewRel,
  getSkinSortOrder,
  pickShipPrimarySkin,
  isPathInsideRoot,
  fetchBufferWithTimeout,
};
