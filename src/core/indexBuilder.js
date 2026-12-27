const fs = require('fs');
const path = require('path');
const { atomicWriteFileSync } = require('./sharedUtils');

const EN_REMOTE_BASE = 'https://raw.githubusercontent.com/Fernando2603/AzurLane/main';
const CN_REMOTE_BASE = 'https://raw.githubusercontent.com/AzurLaneTools/AzurLaneData/main/CN';
const EIKANYA_SUBPATH = ['碧蓝航线 Azue Lane', 'Azue Lane(JP)'];
const CORE_VOICE_KEYS = [
  'login',
  'home',
  'headtouch',
  'touch',
  'touch2',
  'main1',
  'main2',
  'main3',
  'detail',
  'feeling1',
  'feeling2',
  'feeling3',
  'feeling4',
  'feeling5',
  'propose',
  'mission',
  'mission_complete',
  'battle',
  'win_mvp',
  'mvp',
  'expedition',
  'mail',
  'lose',
  'hp_warning',
  'skill',
  'profile',
  'login_ex',
  'home_ex',
  'headtouch_ex',
  'touch_ex',
  'touch2_ex',
  'main1_ex',
  'main2_ex',
  'main3_ex',
  'main4_ex',
  'detail_ex',
  'feeling5_ex',
  'mission_ex',
  'mission_complete_ex',
  'battle_ex',
  'win_mvp_ex',
  'mvp_ex',
  'expedition_ex',
  'mail_ex',
  'lose_ex',
  'hp_warning_ex',
  'skill_ex',
  'profile_ex',
];

const FACTION_MAP = {
  1: '白鹰',
  2: '皇家',
  3: '重樱',
  4: '铁血',
  5: '东煌',
  6: '撒丁',
  7: '北方联合',
  8: '自由鸢尾',
  9: '维希教廷',
  96: '飓风',
  97: 'META',
};

const SHIP_TYPE_MAP = {
  1: '驱逐',
  2: '轻巡',
  3: '重巡',
  4: '战列',
  5: '战列',
  6: '航母',
  7: '航母',
  8: '潜艇',
  10: '战列',
  12: '其他',
  13: '其他',
  17: '潜艇',
  18: '重巡',
  19: '其他',
  20: '驱逐',
  22: '其他',
};

const SHIP_TYPE_EXACT = {
  1: '驱逐',
  2: '轻巡',
  3: '重巡',
  4: '战巡',
  5: '战列',
  6: '轻航',
  7: '航母',
  8: '潜艇',
  10: '航战',
  12: '维修',
  13: '重炮',
  17: '潜母',
  18: '超巡',
  19: '运输',
  20: '导驱',
  22: '风帆',
};

const RARITY_MAP = { 6: 'UR', 5: 'SSR', 4: 'SR', 3: 'R', 2: 'N' };

function readJsonSafe(filePath) {
  if (!filePath) return null;
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {}
  return null;
}

async function fetchJsonWithTimeout(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'DesktopAzur/0.7' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGithubTreeDirs(treeUrl, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(treeUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${treeUrl}`);
    const json = await res.json();
    const out = new Set();
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (node.contentType === 'directory' && node.name) out.add(String(node.name));
      for (const v of Object.values(node)) {
        if (v && typeof v === 'object') walk(v);
      }
    };
    walk(json?.payload?.codeViewTreeRoute || json);
    return [...out];
  } finally {
    clearTimeout(timer);
  }
}

function isNpcStoryId(gid, skinId) {
  const g = Number(gid);
  const s = Number(skinId);
  return (g >= 900000 && g < 901000) || (s >= 900000 && s < 901000);
}

function resolveNameCodes(text, nameCodeMap) {
  if (!text) return '';
  return String(text).replace(/\{namecode:(\d+)\}/g, (_m, id) => {
    const hit = nameCodeMap?.[id];
    return hit?.name || hit?.code || '';
  });
}

function buildSupplyIndexData({
  spineIndex,
  staticList,
  l2dCatalog,
  l2dBungakuFolders,
  l2dEikanyaFolders,
  cnSkinTemplate,
  cnShipGroup,
  cnShipStats,
  cnNameCode,
}) {
  const staticById = new Map();
  for (const s of staticList || []) {
    if (s && s.id != null) staticById.set(String(s.id), s);
  }

  const gidToRarity = new Map();
  const rarOrder = { UR: 6, SSR: 5, SR: 4, R: 3, N: 2 };
  for (const st of Object.values(cnShipStats || {})) {
    if (!st || typeof st !== 'object' || !st.id) continue;
    const gid = String(Math.floor(Number(st.id) / 10));
    const rar = RARITY_MAP[Number(st.rarity)] || '';
    const prev = gidToRarity.get(gid);
    if (rar && (!prev || (rarOrder[rar] || 0) > (rarOrder[prev] || 0))) {
      gidToRarity.set(gid, rar);
    }
  }

  const gidToShip = new Map();
  for (const g of Object.values(cnShipGroup || {})) {
    if (!g || typeof g !== 'object' || !g.group_type) continue;
    const gid = String(g.group_type);
    const nat = Number(g.nationality);
    const typeId = Number(g.type);
    gidToShip.set(gid, {
      gid,
      shipName: '',
      faction: FACTION_MAP[nat] || '其他',
      shipType: SHIP_TYPE_EXACT[typeId] || '其他',
      shipTypeCategory: SHIP_TYPE_MAP[typeId] || '其他',
      rarity: gidToRarity.get(gid) || 'SR',
    });
  }

  const tplValues = Object.values(cnSkinTemplate || {}).filter(
    (x) => x && typeof x === 'object' && x.id && x.ship_group && !isNpcStoryId(x.ship_group, x.id)
  );
  for (const sk of tplValues) {
    if (Number(sk.id) % 10 !== 0) continue;
    const gid = String(sk.ship_group);
    const cleanName = resolveNameCodes(sk.name || '', cnNameCode).trim();
    const cur = gidToShip.get(gid) || {
      gid,
      shipName: cleanName,
      faction: '其他',
      shipType: '其他',
      shipTypeCategory: '其他',
      rarity: gidToRarity.get(gid) || 'SR',
    };
    if (cleanName) cur.shipName = cleanName;
    gidToShip.set(gid, cur);
  }

  const skinIdToSkin = new Map();
  const paintingToSkin = new Map();
  for (const sk of tplValues) {
    const skinId = String(sk.id);
    const gid = String(sk.ship_group);
    const shipMeta = gidToShip.get(gid) || {
      gid,
      shipName: resolveNameCodes(sk.name || '', cnNameCode).trim(),
      faction: '其他',
      shipType: '其他',
      shipTypeCategory: '其他',
      rarity: gidToRarity.get(gid) || 'SR',
    };
    const skinName = Number(sk.id) % 10 === 0 ? '默认' : resolveNameCodes(sk.name || '', cnNameCode).trim();
    const painting = String(sk.painting || '').trim().toLowerCase();
    const info = {
      skinId,
      gid,
      shipName: shipMeta.shipName || skinName,
      skinName,
      painting,
      faction: shipMeta.faction,
      shipType: shipMeta.shipType,
      shipTypeCategory: shipMeta.shipTypeCategory,
      rarity: shipMeta.rarity,
    };
    skinIdToSkin.set(skinId, info);
    if (painting) paintingToSkin.set(painting, info);
  }

  // 同舰娘下双形态同名皮肤（如 317021/317022、805033/805034）自动加「· 形态2」后缀，避免误认重复
  const byGidAndName = new Map();
  for (const info of skinIdToSkin.values()) {
    if (!info.gid || !info.skinName || info.skinName === '默认') continue;
    const key = `${info.gid}::${info.skinName}`;
    if (!byGidAndName.has(key)) byGidAndName.set(key, []);
    byGidAndName.get(key).push(info);
  }
  for (const group of byGidAndName.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => (Number(a.skinId) || 0) - (Number(b.skinId) || 0));
    group.forEach((info, idx) => {
      if (idx > 0) info.skinName = `${info.skinName} · 形态${idx + 1}`;
    });
  }

  const gidToDefaultCover = new Map();
  const gidHasDefaultCover = new Set();
  for (const s of staticList || []) {
    if (!s || s.gid == null) continue;
    const gid = String(s.gid);
    const cover = s.painting || s.painting_n || s.icon || '';
    if (!cover) continue;
    const isDefault = Number(s.id) % 10 === 0;
    if (isDefault || !gidToDefaultCover.has(gid)) {
      gidToDefaultCover.set(gid, cover);
      if (isDefault) gidHasDefaultCover.add(gid);
    }
  }

  const basePaintingToShip = new Map();
  const basePaintingHasDefault = new Set();
  for (const info of skinIdToSkin.values()) {
    if (!info.painting || !info.gid) continue;
    const baseKey = info.painting.replace(/_\d+.*$/, '').toLowerCase();
    if (!baseKey) continue;
    const isDefault = Number(info.skinId) % 10 === 0;
    const shipMeta = gidToShip.get(info.gid) || {
      gid: info.gid,
      shipName: info.shipName,
      faction: info.faction,
      shipType: info.shipType,
      shipTypeCategory: info.shipTypeCategory,
      rarity: info.rarity,
    };
    if (isDefault || !basePaintingToShip.has(baseKey)) {
      if (!basePaintingHasDefault.has(baseKey) || isDefault) {
        basePaintingToShip.set(baseKey, shipMeta);
        if (isDefault) basePaintingHasDefault.add(baseKey);
      }
    }
  }

  const nameToGids = new Map();
  for (const ship of gidToShip.values()) {
    const n = String(ship.shipName || '').trim().toLowerCase();
    if (!n) continue;
    if (!nameToGids.has(n)) nameToGids.set(n, []);
    nameToGids.get(n).push(ship);
  }
  const shipNameToShip = new Map();
  for (const [n, list] of nameToGids.entries()) {
    if (list.length === 1) shipNameToShip.set(n, list[0]);
  }

  const lookupByPainting = (key = '') => {
    const raw = String(key).trim().toLowerCase();
    return paintingToSkin.get(raw) || paintingToSkin.get(raw.replace(/_hx$/i, '')) || null;
  };

  const lookupShipFallback = (folderOrKey = '', chShipHint = '') => {
    const raw = String(folderOrKey).trim().toLowerCase();
    if (raw) {
      const baseWithVariant = raw.replace(/_\d+.*$/, '');
      if (basePaintingToShip.has(baseWithVariant)) return basePaintingToShip.get(baseWithVariant);
      const stripped = baseWithVariant.replace(/_(g|hx|h|n|asmr|bj)$/i, '');
      if (basePaintingToShip.has(stripped)) return basePaintingToShip.get(stripped);
      // 处理无下划线前缀或改名后仅带 _g/_hx 等后缀的情况（如 beierfasite_g -> beierfasite）
      const rawStripped = raw.replace(/_(g|hx|h|n|asmr|bj)$/i, '');
      if (basePaintingToShip.has(rawStripped)) return basePaintingToShip.get(rawStripped);
    }
    const hint = String(chShipHint || '').trim().toLowerCase();
    if (hint && shipNameToShip.has(hint)) return shipNameToShip.get(hint);
    return null;
  };

  const catalogList = Array.isArray(l2dCatalog) ? l2dCatalog : [];
  const findCatalogEntry = (chShip, chSkin, folder) => {
    const shipL = String(chShip || '').trim().toLowerCase();
    const skinL = String(chSkin || '').trim().toLowerCase();
    const folderL = String(folder || '').trim().toLowerCase();
    const isCvFolder = /_cv(_|$)/i.test(folderL);
    const isAlterFolder = /_alter(_|$)/i.test(folderL);
    const isGerFolder = /_ger(_|$)/i.test(folderL);

    const wikiMatchesFolderVariant = (c) => {
      const wikiImg = String(c?.wikiImage || '').toLowerCase();
      if (!wikiImg) return 0;
      const hasCv = wikiImg.includes('cv换装') || wikiImg.includes('cv.');
      const hasAlter = wikiImg.includes('meta') || wikiImg.includes('alter');
      if (isCvFolder) return hasCv ? 2 : -2;
      if (hasCv && folderL) return -2;
      if (isAlterFolder) return hasAlter ? 2 : -1;
      if (isGerFolder) return wikiImg.includes('Ⅱ') || wikiImg.includes('ger') ? 2 : 0;
      return 1;
    };

    if (shipL && skinL) {
      const exacts = catalogList.filter(
        (c) =>
          String(c.character || '').trim().toLowerCase() === shipL &&
          String(c.name || '').trim().toLowerCase() === skinL
      );
      if (exacts.length === 1) return exacts[0];
      if (exacts.length > 1) {
        exacts.sort((a, b) => wikiMatchesFolderVariant(b) - wikiMatchesFolderVariant(a));
        return exacts[0];
      }
    }

    const cands = catalogList.filter((c) => shipL && String(c.character || '').trim().toLowerCase() === shipL);
    if (cands.length === 0) return null;

    // 过滤明显形态不符的候选（如 tiancheng_cv_3 不应撞上战巡天城的 wikiImage）
    const compatible = cands.filter((c) => wikiMatchesFolderVariant(c) >= 0);
    const pool = compatible.length > 0 ? compatible : (isCvFolder ? [] : cands);
    if (pool.length === 0) return null;

    if (pool.length === 1) {
      // 如果指定了明确中文皮肤名且与唯一候选不同，避免强行误撞
      if (skinL && String(pool[0].name || '').trim().toLowerCase() !== skinL) return null;
      return pool[0];
    }

    if (folderL) {
      const m = folderL.match(/_(\d+)(?:_|$)/);
      if (m) {
        const num = Number(m[1]);
        const skinNo = num - 1;
        const hit = pool.find((c) => {
          const v = String(c.variant || '').trim();
          if (skinNo === 1 && v === '换装') return true;
          return v === `换装${skinNo}` || v === `换装${num}`;
        });
        if (hit) return hit;
      }
    }
    return null;
  };

  const findCatalogCharCover = (chShip, folder) => {
    const shipL = String(chShip || '').trim().toLowerCase();
    if (!shipL) return '';
    const folderL = String(folder || '').trim().toLowerCase();
    const isCvFolder = /_cv(_|$)/i.test(folderL);
    const cands = catalogList.filter((c) => String(c.character || '').trim().toLowerCase() === shipL && c.artworkSource);
    if (!cands.length) return '';
    const filtered = cands.filter((c) => {
      const wikiImg = String(c.wikiImage || '').toLowerCase();
      const hasCv = wikiImg.includes('cv换装') || wikiImg.includes('cv.');
      return isCvFolder ? hasCv : !hasCv;
    });
    const pick = filtered[0] || cands[0];
    return pick?.artworkSource || '';
  };

  const shipChMap = new Map();
  for (const [k, v] of Object.entries(spineIndex || {})) {
    shipChMap.set(k.toLowerCase(), v.chName || k);
  }

  const items = [];
  let live2dCount = 0;
  let spineCount = 0;
  let staticCount = 0;

  // 1. Live2D（双源合并 + 去 _hx + 按 skinId 去重）
  const combined = new Map();
  for (const f of l2dBungakuFolders || []) combined.set(f, 'bungaku');
  for (const f of l2dEikanyaFolders || []) {
    if (!combined.has(f)) combined.set(f, 'eikanya');
  }
  const seenL2d = new Set();
  for (const [folder, source] of combined.entries()) {
    if (/_hx$/i.test(folder) && combined.has(folder.replace(/_hx$/i, ''))) continue;
    const cnSkin = lookupByPainting(folder);
    const baseKey = folder.replace(/_\d+.*$/, '').toLowerCase();
    const shipFallback = cnSkin ? null : lookupShipFallback(folder, shipChMap.get(baseKey) || '');
    const gid = cnSkin?.gid || shipFallback?.gid || '';
    const chShip = cnSkin?.shipName || shipFallback?.shipName || shipChMap.get(baseKey) || baseKey;
    const chSkin = cnSkin?.skinName || '';
    const cat = findCatalogEntry(chShip, chSkin, folder);
    const enSkin = cnSkin?.skinId ? staticById.get(cnSkin.skinId) : null;
    const catTag = cat?.type && cat.type !== 'L2D' ? ` · ${cat.type}` : '';
    const coverUrl =
      cat?.artworkSource ||
      enSkin?.painting ||
      enSkin?.painting_n ||
      enSkin?.icon ||
      (gid ? gidToDefaultCover.get(gid) : '') ||
      findCatalogCharCover(chShip, folder) ||
      '';
    const fallbackPreviewUrlRaw =
      enSkin?.icon || (gid ? gidToDefaultCover.get(gid) : '') || '';
    const fallbackPreviewUrl =
      fallbackPreviewUrlRaw && fallbackPreviewUrlRaw !== coverUrl ? fallbackPreviewUrlRaw : '';
    const skinId = cnSkin?.skinId ? `l2d_${cnSkin.skinId}` : `l2d_${folder}`;
    if (seenL2d.has(skinId)) continue;
    seenL2d.add(skinId);

    const item = {
      supplyId: `live2d:${source}:${folder}`,
      type: 'live2d',
      gid,
      shipId: gid ? `ship_${gid}` : baseKey,
      shipName: chShip,
      enName: enSkin?.name || baseKey,
      skinId,
      skinName: `${chSkin || cat?.name || folder}${catTag}`,
      voiceSkinId: cnSkin?.skinId || '',
      faction: cnSkin?.faction || shipFallback?.faction || '其他',
      shipType: cnSkin?.shipType || shipFallback?.shipType || '其他',
      shipTypeCategory: cnSkin?.shipTypeCategory || shipFallback?.shipTypeCategory || '其他',
      rarity: cnSkin?.rarity || shipFallback?.rarity || 'SSR',
      previewUrl: coverUrl,
      search: `${folder} ${baseKey} ${chShip} ${chSkin} ${cat?.name || ''} ${cat?.type || ''} ${enSkin?.name || ''}`.toLowerCase(),
      payload: {
        folder,
        source,
        meta: {
          voiceSkinId: cnSkin?.skinId || '',
          coverUrl,
          chibiUrl: enSkin?.chibi || '',
        },
      },
    };
    if (fallbackPreviewUrl) item.fallbackPreviewUrl = fallbackPreviewUrl;
    items.push(item);
    live2dCount++;
  }

  // 2. Spine
  for (const [shipKey, shipVal] of Object.entries(spineIndex || {})) {
    const chShipFallback = shipVal.chName || shipKey;
    for (const [skinKey, skinVal] of Object.entries(shipVal.skins || {})) {
      const firstSpine = (skinVal.spines || [])[0];
      if (!firstSpine) continue;
      const cnSkin = lookupByPainting(skinKey);
      const shipFallback = cnSkin ? null : lookupShipFallback(skinKey, chShipFallback) || lookupShipFallback(shipKey, chShipFallback);
      const gid = cnSkin?.gid || shipFallback?.gid || '';
      const chShip = cnSkin?.shipName || shipFallback?.shipName || chShipFallback;
      const chSkin = cnSkin?.skinName || skinVal.chName || skinKey;
      const cat = findCatalogEntry(chShip, chSkin, skinKey);
      const enSkin = cnSkin?.skinId ? staticById.get(cnSkin.skinId) : null;
      const coverUrl =
        cat?.artworkSource ||
        enSkin?.painting ||
        enSkin?.painting_n ||
        enSkin?.icon ||
        (gid ? gidToDefaultCover.get(gid) : '') ||
        findCatalogCharCover(chShip, skinKey) ||
        '';
      const fallbackPreviewUrlRaw =
        enSkin?.icon || (gid ? gidToDefaultCover.get(gid) : '') || '';
      const fallbackPreviewUrl =
        fallbackPreviewUrlRaw && fallbackPreviewUrlRaw !== coverUrl ? fallbackPreviewUrlRaw : '';

      const item = {
        supplyId: `spine:${shipKey}:${skinKey}`,
        type: 'spine',
        gid,
        shipId: gid ? `ship_${gid}` : shipKey,
        shipName: chShip,
        enName: enSkin?.name || shipKey,
        skinId: cnSkin?.skinId ? `spine_${cnSkin.skinId}` : `spine_${skinKey}`,
        skinName: chSkin,
        voiceSkinId: cnSkin?.skinId || '',
        faction: cnSkin?.faction || shipFallback?.faction || '其他',
        shipType: cnSkin?.shipType || shipFallback?.shipType || '其他',
        shipTypeCategory: cnSkin?.shipTypeCategory || shipFallback?.shipTypeCategory || '其他',
        rarity: cnSkin?.rarity || shipFallback?.rarity || 'SSR',
        previewUrl: coverUrl,
        search: `${shipKey} ${chShip} ${skinKey} ${chSkin} ${skinVal.chName || ''} ${enSkin?.name || ''}`.toLowerCase(),
        payload: {
          shipKey,
          skinKey,
          skelName: firstSpine.skelName,
          atlasName: firstSpine.atlasName,
          pages: firstSpine.pages || [],
          meta: {
            voiceSkinId: cnSkin?.skinId || '',
            coverUrl,
            chibiUrl: enSkin?.chibi || '',
          },
        },
      };
      if (fallbackPreviewUrl) item.fallbackPreviewUrl = fallbackPreviewUrl;
      items.push(item);
      spineCount++;
    }
  }

  // 3. Static 原画（强制优先 s.painting 完整有脸，过滤 900000~900999 剧情 NPC 占位立绘）
  for (const s of staticList || []) {
    if (!s?.painting && !s?.painting_n) continue;
    const sid = String(s.id);
    const gid = String(s.gid || '');
    if (isNpcStoryId(gid, sid)) continue;
    const cnSkin = skinIdToSkin.get(sid);
    const cnShip = gidToShip.get(gid);
    const chShip = cnSkin?.shipName || cnShip?.shipName || s.name || `舰娘 #${gid}`;
    const chSkin = cnSkin?.skinName || (s.type && s.type !== 'Default' ? s.type : '默认');
    const fullUrl = s.painting || s.painting_n;
    const previewUrl = fullUrl || s.icon || '';
    const fallbackPreviewUrl = s.icon && s.icon !== previewUrl ? s.icon : '';

    const item = {
      supplyId: `static:${sid}`,
      type: 'static',
      gid,
      shipId: `ship_${gid || sid}`,
      shipName: chShip,
      enName: s.name || chShip,
      skinId: `static_${sid}`,
      skinName: chSkin,
      voiceSkinId: sid,
      faction: cnSkin?.faction || cnShip?.faction || '其他',
      shipType: cnSkin?.shipType || cnShip?.shipType || '其他',
      shipTypeCategory: cnSkin?.shipTypeCategory || cnShip?.shipTypeCategory || '其他',
      rarity: cnSkin?.rarity || cnShip?.rarity || 'SR',
      previewUrl,
      search: `${chShip} ${chSkin} ${s.name || ''} ${s.type || ''} ${sid} ${gid} ${cnSkin?.painting || ''}`.toLowerCase(),
      payload: {
        id: sid,
        url: fullUrl,
        fallbackUrl: s.painting_n || s.painting,
        chibiUrl: s.chibi || '',
      },
    };
    if (fallbackPreviewUrl) item.fallbackPreviewUrl = fallbackPreviewUrl;
    items.push(item);
    staticCount++;
  }

  // 兜底：对尚未进入国服表、使用国际服英文分类名（如 Bunny Girl）的同舰娘双形态皮肤也补上「· 形态2」后缀
  const fallbackDupMap = new Map();
  for (const it of items) {
    if (!it.shipId || !it.skinName || it.skinName === '默认' || it.skinName.includes('· 形态')) continue;
    const key = `${it.type}::${it.shipId}::${it.skinName}`;
    if (!fallbackDupMap.has(key)) fallbackDupMap.set(key, []);
    fallbackDupMap.get(key).push(it);
  }
  for (const list of fallbackDupMap.values()) {
    const uniqueSids = [...new Set(list.map((x) => x.voiceSkinId || x.skinId))];
    if (uniqueSids.length < 2) continue;
    list.sort((a, b) => (Number(a.voiceSkinId) || 0) - (Number(b.voiceSkinId) || 0));
    list.forEach((it, idx) => {
      if (idx > 0) {
        it.skinName = `${it.skinName} · 形态${idx + 1}`;
      }
    });
  }

  return {
    schemaVersion: 2,
    builtAt: new Date().toISOString(),
    stats: { live2d: live2dCount, spine: spineCount, static: staticCount, total: items.length },
    items,
  };
}

function extractExtraFieldText(val) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0) {
    const last = val[val.length - 1];
    if (Array.isArray(last) && typeof last[1] === 'string') return last[1];
    if (typeof last === 'string') return last;
  }
  return '';
}

function buildVoicesIndexData({ cnWords, cnWordsExtra, cnNameCode, cnSkinTemplate, voiceline, voicelink }) {
  const skins = {};
  const sdPrefabs = {};
  const ensure = (id) => {
    const k = String(id);
    if (!skins[k]) skins[k] = {};
    return skins[k];
  };

  // 全量 skinId -> prefab 映射（用于自动拉取 algwiki.moe 的 Q 版 SD Spine）
  for (const sk of Object.values(cnSkinTemplate || {})) {
    if (!sk || typeof sk !== 'object' || !sk.id) continue;
    const prefab = String(sk.prefab || sk.painting || '').trim().toLowerCase();
    if (prefab) sdPrefabs[String(sk.id)] = prefab;
  }

  // 国服中文台词（清洗 {namecode:xx} 并拆分 main1/2/3）
  for (const [id, raw] of Object.entries(cnWords || {})) {
    if (!raw || typeof raw !== 'object') continue;
    const zh = {};
    for (const k of [
      'login',
      'home',
      'headtouch',
      'touch',
      'touch2',
      'detail',
      'feeling1',
      'feeling2',
      'feeling3',
      'feeling4',
      'feeling5',
      'propose',
      'mission',
      'mission_complete',
      'battle',
      'expedition',
      'mail',
      'lose',
      'hp_warning',
      'skill',
      'profile',
    ]) {
      const v = resolveNameCodes(raw[k] || '', cnNameCode).trim();
      if (v) zh[k] = v;
    }
    const mvpZh = resolveNameCodes(raw.win_mvp || raw.mvp || '', cnNameCode).trim();
    if (mvpZh) zh.mvp = mvpZh;
    if (raw.main && typeof raw.main === 'string') {
      raw.main
        .split('|')
        .map((s) => resolveNameCodes(s, cnNameCode).trim())
        .filter(Boolean)
        .slice(0, 3)
        .forEach((line, idx) => {
          zh[`main${idx + 1}`] = line;
        });
    }
    if (Object.keys(zh).length) ensure(id).zh = zh;
  }

  // 国服誓约后 EX 台词（CN/ShareCfg/ship_skin_words_extra.json）
  for (const [id, raw] of Object.entries(cnWordsExtra || {})) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = ensure(id);
    if (!entry.zh) entry.zh = {};
    for (const k of [
      'login',
      'home',
      'headtouch',
      'touch',
      'touch2',
      'detail',
      'feeling5',
      'mission',
      'mission_complete',
      'battle',
      'expedition',
      'mail',
      'lose',
      'hp_warning',
      'skill',
      'profile',
    ]) {
      const text = resolveNameCodes(extractExtraFieldText(raw[k]), cnNameCode).trim();
      if (text) entry.zh[`${k}_ex`] = text;
    }
    const mvpExZh = resolveNameCodes(
      extractExtraFieldText(raw.win_mvp) || extractExtraFieldText(raw.mvp),
      cnNameCode
    ).trim();
    if (mvpExZh) entry.zh.mvp_ex = mvpExZh;
    const rawMain = extractExtraFieldText(raw.main_extra) || extractExtraFieldText(raw.main);
    if (rawMain) {
      rawMain
        .split('|')
        .map((s) => resolveNameCodes(s, cnNameCode).trim())
        .filter(Boolean)
        .slice(0, 4)
        .forEach((line, idx) => {
          entry.zh[`main${idx + 1}_ex`] = line;
        });
    }
  }

  // 国际服 .ogg 直链 + 缺失中文时的英文兜底
  const allEnIds = new Set([...Object.keys(voiceline || {}), ...Object.keys(voicelink || {})]);
  for (const id of allEnIds) {
    const vl = voiceline?.[id] || {};
    const lk = voicelink?.[id] || {};
    const links = {};
    const en = {};
    const hasZh = !!skins[String(id)]?.zh;
    for (const k of CORE_VOICE_KEYS) {
      const targetKey = k === 'win_mvp' ? 'mvp' : k === 'win_mvp_ex' ? 'mvp_ex' : k;
      const link = vl?.[k]?.link || lk?.[k] || '';
      if (link && !links[targetKey]) links[targetKey] = link;
      if (!hasZh && vl?.[k]?.line && !en[targetKey]) en[targetKey] = String(vl[k].line).trim();
    }
    // 国际服 voiceline/voicelink 的 EX 主界面语音命名为 main4_ex~main9_ex，按顺序映射为 main1_ex~main4_ex
    const mainExKeys = [...new Set([...Object.keys(vl), ...Object.keys(lk)])]
      .filter((k) => /^main\d+_ex$/.test(k))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    mainExKeys.slice(0, 4).forEach((origKey, idx) => {
      const targetKey = `main${idx + 1}_ex`;
      const link = vl?.[origKey]?.link || lk?.[origKey] || '';
      if (link && !links[targetKey]) links[targetKey] = link;
      if (!hasZh && vl?.[origKey]?.line && !en[targetKey]) en[targetKey] = String(vl[origKey].line).trim();
    });
    if (Object.keys(links).length || Object.keys(en).length) {
      const entry = ensure(id);
      if (Object.keys(links).length) entry.links = links;
      if (Object.keys(en).length) entry.en = en;
    }
  }

  return {
    builtAt: new Date().toISOString(),
    skinCount: Object.keys(skins).length,
    sdPrefabCount: Object.keys(sdPrefabs).length,
    skins,
    sdPrefabs,
  };
}

function buildL2dRulesIndexData(cnShipL2d) {
  const bySkinId = {};
  let totalRules = 0;
  for (const item of Object.values(cnShipL2d || {})) {
    if (!item || typeof item !== 'object' || !item.ship_skin_id) continue;
    const sid = String(item.ship_skin_id);
    if (!bySkinId[sid]) bySkinId[sid] = [];
    bySkinId[sid].push({
      id: item.id || 0,
      draw_able_name: item.draw_able_name || '',
      action_trigger: item.action_trigger || '',
      action_trigger_active: item.action_trigger_active || '',
      parameter: item.parameter || '',
      range: item.range || '',
      range_abs: item.range_abs ?? 0,
      drag_direct: item.drag_direct ?? 0,
      smooth: item.smooth ?? 100,
      revert: item.revert ?? -1,
      revert_smooth: item.revert_smooth ?? 50,
      start_value: item.start_value ?? 0,
      revert_idle_index: item.revert_idle_index ?? '',
      relation_parameter: item.relation_parameter || '',
      limit_time: item.limit_time ?? 0,
      mode: item.mode ?? 1,
      offset_x: item.offset_x ?? 0,
      offset_y: item.offset_y ?? 0,
      react_condition: item.react_condition || '',
      parts_data: item.parts_data || '',
      ignore_action: item.ignore_action ?? 0,
      ignore_react: item.ignore_react ?? 0,
      listener_data: item.listener_data || '',
      offset_circle: item.offset_circle || '',
      revert_action_index: item.revert_action_index ?? 0,
      save_parameter: item.save_parameter ?? 0,
      react_pos_x: item.react_pos_x ?? 0,
      react_pos_y: item.react_pos_y ?? 0,
    });
    totalRules++;
  }
  for (const rules of Object.values(bySkinId)) {
    rules.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
  }
  return {
    builtAt: new Date().toISOString(),
    skinCount: Object.keys(bySkinId).length,
    totalRules,
    bySkinId,
  };
}

async function fetchAllSourcesWithFallback(fallbackCacheDir = '') {
  const loadFallback = (fn) => (fallbackCacheDir ? readJsonSafe(path.join(fallbackCacheDir, fn)) : null);
  const bungakuTreeUrl = 'https://github.com/bungaku-moe/AzurLaneLive2D/tree/main/Live2D';
  const eikanyaTreeUrl =
    'https://github.com/Eikanya/Live2d-model/tree/master/' +
    EIKANYA_SUBPATH.map(encodeURIComponent).join('/');

  const results = await Promise.allSettled([
    fetchJsonWithTimeout('https://ww-rm.github.io/azurlane_spinepainting/index.json'),
    fetchJsonWithTimeout(`${EN_REMOTE_BASE}/skin_list.json`),
    fetchJsonWithTimeout('https://raw.githubusercontent.com/gouluanjiang/azurlane-l2d-gallery/main/data/catalog.json'),
    fetchGithubTreeDirs(bungakuTreeUrl),
    fetchGithubTreeDirs(eikanyaTreeUrl),
    fetchJsonWithTimeout(`${CN_REMOTE_BASE}/ShareCfg/ship_skin_template.json`),
    fetchJsonWithTimeout(`${CN_REMOTE_BASE}/ShareCfg/ship_data_group.json`),
    fetchJsonWithTimeout(`${CN_REMOTE_BASE}/sharecfgdata/ship_data_statistics.json`),
    fetchJsonWithTimeout(`${CN_REMOTE_BASE}/ShareCfg/name_code.json`),
    fetchJsonWithTimeout(`${CN_REMOTE_BASE}/sharecfgdata/ship_skin_words.json`),
    fetchJsonWithTimeout(`${CN_REMOTE_BASE}/ShareCfg/ship_skin_words_extra.json`),
    fetchJsonWithTimeout(`${CN_REMOTE_BASE}/ShareCfg/ship_l2d.json`),
    fetchJsonWithTimeout(`${EN_REMOTE_BASE}/voiceline.json`, 25000),
    fetchJsonWithTimeout(`${EN_REMOTE_BASE}/voicelink.json`, 20000),
  ]);

  const pick = (i, fallbackFn, transform) => {
    const r = results[i];
    if (r.status === 'fulfilled' && r.value) return transform ? transform(r.value) : r.value;
    const fb = fallbackFn ? loadFallback(fallbackFn) : null;
    if (fb && Array.isArray(fb.dirs)) return fb.dirs;
    return fb;
  };

  return {
    spineIndex: pick(0, null),
    staticList: pick(1, 'skin_list.json'),
    l2dCatalog: pick(2, null, (j) => j?.skins || []),
    l2dBungakuFolders: pick(3, 'l2d_bungaku_dirs.json'),
    l2dEikanyaFolders: pick(4, 'l2d_eikanya_dirs.json'),
    cnSkinTemplate: pick(5, 'cn_ship_skin_template.json'),
    cnShipGroup: pick(6, 'cn_ship_data_group.json'),
    cnShipStats: pick(7, 'cn_ship_data_statistics.json'),
    cnNameCode: pick(8, 'cn_name_code.json'),
    cnWords: pick(9, 'cn_ship_skin_words.json'),
    cnWordsExtra: pick(10, null),
    cnShipL2d: pick(11, 'cn_ship_l2d.json'),
    voiceline: pick(12, 'voiceline.json'),
    voicelink: pick(13, 'voicelink.json'),
  };
}

async function compileAllToDir(outDir, fallbackCacheDir = '') {
  const src = await fetchAllSourcesWithFallback(fallbackCacheDir);
  fs.mkdirSync(outDir, { recursive: true });

  const supplyIndex = buildSupplyIndexData(src);
  const voicesIndex = buildVoicesIndexData(src);
  const l2dRulesIndex = buildL2dRulesIndexData(src.cnShipL2d);

  if (!supplyIndex.items || supplyIndex.items.length === 0) {
    throw new Error('在线索引拉取失败（未获取到任何换装条目），已保留原有本地缓存');
  }

  atomicWriteFileSync(path.join(outDir, 'supply_index.json'), JSON.stringify(supplyIndex), { encoding: 'utf-8' });
  if (voicesIndex.skinCount > 0) {
    atomicWriteFileSync(path.join(outDir, 'voices_index.json'), JSON.stringify(voicesIndex), { encoding: 'utf-8' });
  }
  if (l2dRulesIndex.totalRules > 0) {
    atomicWriteFileSync(path.join(outDir, 'l2d_rules_index.json'), JSON.stringify(l2dRulesIndex), { encoding: 'utf-8' });
  }

  return {
    supply: supplyIndex,
    voices: voicesIndex,
    l2dRules: l2dRulesIndex,
  };
}

module.exports = {
  isNpcStoryId,
  buildSupplyIndexData,
  buildVoicesIndexData,
  buildL2dRulesIndexData,
  fetchAllSourcesWithFallback,
  compileAllToDir,
};
