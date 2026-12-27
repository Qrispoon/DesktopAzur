const fs = require('fs');
const path = require('path');
const { copyDirRecursive, atomicWriteFileSync } = require('./sharedUtils');

function createDockStore(userDataDir, bundledSamplesDir) {
  const dockFile = path.join(userDataDir, 'dock.json');
  const modelsRoot = path.join(userDataDir, 'models');
  fs.mkdirSync(modelsRoot, { recursive: true });

  const defaultData = {
    version: 3,
    ships: [],
    secretaries: [], // [{ shipId, skinId }] max 5
    secretaryPool: [], // [{ shipId, skinId }] 随机抽选候选池
    activeSecretaryIndex: 0,
    rotation: {
      enabled: false,
      intervalMinutes: 60,
      randomFromPool: false,
      groupByShip: false,
      randomSkinPerShip: false,
    },
    reminders: {
      enabled: false,
      drinkMinutes: 45,
      standMinutes: 60,
    },
    window: {
      x: null,
      y: null,
      scale: 1.0,
      alwaysOnTop: true,
      isLocked: false,
      muteVoice: false,
      voiceVolume: 0.8,
      showHitZones: false,
      displayMode: 'chibi', // 'chibi' | 'full'
      openAtLogin: false,
      autoHideFullscreen: true,
      activityAware: true,
      mailNotify: true,
      targetFPS: 0,
      preferDiscreteGpu: false,
      bubbleTheme: 'light', // 'light' | 'dark'
    },
    l2dStates: {},
    voicePoolConfig: {
      bySkin: {},
    },
    game: null,
    ai: {
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
      customPrompt: '',
    },
  };

  function resolveSamplesDir() {
    const candidateDirs = [bundledSamplesDir, path.join(process.cwd(), 'samples')].filter(
      (d) => d && fs.existsSync(d)
    );
    return candidateDirs[0] || '';
  }

  let cachedData = null;

  function normalizeLoaded(parsed) {
    const winMerged = { ...defaultData.window, ...(parsed.window || {}) };
    delete winMerged.dndMode;
    delete winMerged.oathRing;
    if (winMerged.bubbleTheme !== 'dark' && winMerged.bubbleTheme !== 'light') {
      winMerged.bubbleTheme = 'light';
    }
    const allowedFps = [0, 30, 60, 120, 144, 165, 240];
    winMerged.targetFPS = allowedFps.includes(Number(winMerged.targetFPS))
      ? Number(winMerged.targetFPS)
      : 0;
    winMerged.preferDiscreteGpu = !!winMerged.preferDiscreteGpu;
    const rawBySkin = parsed.voicePoolConfig?.bySkin;
    const ships = Array.isArray(parsed.ships)
      ? parsed.ships.map((s) => {
          const isOath = !!s.oath;
          const maxAff = isOath ? 200 : 100;
          let affection =
            typeof s.affection === 'number' && Number.isFinite(s.affection)
              ? Math.max(0, Math.min(maxAff, s.affection))
              : isOath
                ? 100
                : 50;
          if (isOath && affection < 100) affection = 100;
          const mood =
            typeof s.mood === 'number' && Number.isFinite(s.mood)
              ? Math.max(0, Math.min(150, s.mood))
              : 100;
          return {
            ...s,
            affection,
            mood,
            introduced: s.introduced === false ? false : true,
          };
        })
      : [];
    return {
      ...defaultData,
      ...parsed,
      ships,
      rotation: { ...defaultData.rotation, ...(parsed.rotation || {}) },
      reminders: { ...defaultData.reminders, ...(parsed.reminders || {}) },
      window: winMerged,
      secretaryPool: Array.isArray(parsed.secretaryPool) ? parsed.secretaryPool : [],
      l2dStates: { ...(parsed.l2dStates || {}) },
      voicePoolConfig: {
        bySkin: rawBySkin && typeof rawBySkin === 'object' ? { ...rawBySkin } : {},
      },
      game: parsed.game && typeof parsed.game === 'object' ? parsed.game : null,
      ai: { ...defaultData.ai, ...(parsed.ai || {}) },
    };
  }

  function cloneData(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function load() {
    if (cachedData) return cloneData(cachedData);
    for (const candidate of [dockFile, `${dockFile}.bak`]) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const raw = fs.readFileSync(candidate, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          cachedData = normalizeLoaded(parsed);
          return cloneData(cachedData);
        }
      } catch (err) {
        console.warn(`[dockStore] 读取 ${path.basename(candidate)} 失败:`, err?.message || err);
      }
    }
    cachedData = cloneData(defaultData);
    return cloneData(cachedData);
  }

  function save(data) {
    const normalized = normalizeLoaded(data || {});
    cachedData = cloneData(normalized);
    atomicWriteFileSync(dockFile, JSON.stringify(normalized, null, 2), {
      encoding: 'utf-8',
      backup: true,
    });
    return cloneData(cachedData);
  }

  function syncSeedSupportAssets(samplesDir) {
    if (!samplesDir) return;
    // 同步 Q 版小人资源
    const chibiSrc = path.join(samplesDir, 'chibi');
    if (fs.existsSync(chibiSrc)) {
      copyDirRecursive(chibiSrc, path.join(modelsRoot, 'seed_chibi'));
    }
    // 同步爱宕正式立绘封面
    const atagoCoverSrc = path.join(samplesDir, 'l2d_aidang_2', 'cover.png');
    const atagoCoverDest = path.join(modelsRoot, 'seed_l2d_aidang_2', 'cover.png');
    if (fs.existsSync(atagoCoverSrc) && fs.existsSync(path.dirname(atagoCoverDest))) {
      fs.copyFileSync(atagoCoverSrc, atagoCoverDest);
    }
  }

  function upsertShipAndSkin(data, shipMeta, skinMeta) {
    let ship = data.ships.find((s) => s.id === shipMeta.id);
    if (!ship) {
      ship = {
        id: shipMeta.id,
        gid: shipMeta.gid || '',
        name: shipMeta.name,
        enName: shipMeta.enName || shipMeta.name,
        faction: shipMeta.faction || '未知',
        shipType: shipMeta.shipType || '其他',
        rarity: shipMeta.rarity || 'SR',
        oath: false,
        preferredSkinId: '',
        persona: shipMeta.persona || '',
        skins: [],
      };
      data.ships.push(ship);
    } else {
      if (shipMeta.gid && !ship.gid) ship.gid = shipMeta.gid;
      if (shipMeta.enName && !ship.enName) ship.enName = shipMeta.enName;
      if (shipMeta.faction && shipMeta.faction !== '未知') ship.faction = shipMeta.faction;
      if (shipMeta.shipType && shipMeta.shipType !== '其他') ship.shipType = shipMeta.shipType;
      if (shipMeta.rarity) ship.rarity = shipMeta.rarity;
    }
    const existingIdx = ship.skins.findIndex((sk) => sk.id === skinMeta.id);
    if (existingIdx >= 0) {
      ship.skins[existingIdx] = { ...ship.skins[existingIdx], ...skinMeta };
    } else {
      ship.skins.push(skinMeta);
    }
    return ship;
  }

  function buildNagatoSplitStaticSkins(staticFolder) {
    const absFolder = path.join(modelsRoot, staticFolder);
    if (!fs.existsSync(absFolder)) return [];
    const files = fs
      .readdirSync(absFolder)
      .filter((f) => /\.(png|webp|jpg|jpeg)$/i.test(f))
      .sort();
    if (!files.length) return [];

    const specs = [
      {
        match: (f) => f.includes('默认') || f.includes('02_'),
        id: 'nagato_default',
        name: '默认',
        chibiRel: path.join('seed_chibi', 'nagato_default.png'),
        voiceSkinId: '305050',
        order: 1,
      },
      {
        match: (f) => f.includes('牵心结缘') || f.includes('01_'),
        id: 'nagato_static_6',
        name: '牵心结缘',
        chibiRel: path.join('seed_chibi', 'nagato_6.png'),
        voiceSkinId: '305055',
        order: 2,
      },
      {
        match: (f) => f.includes('御狐') || f.includes('誓约') || f.includes('03_'),
        id: 'nagato_oath',
        name: '御狐的白装束',
        chibiRel: path.join('seed_chibi', 'nagato_oath.png'),
        voiceSkinId: '305058',
        order: 3,
      },
    ];

    const skins = [];
    for (const file of files) {
      const spec = specs.find((sp) => sp.match(file));
      const rel = path.join(staticFolder, file);
      if (spec) {
        skins.push({
          id: spec.id,
          name: spec.name,
          type: 'static',
          relativePaths: [rel],
          previewRel: rel,
          chibiRel: spec.chibiRel,
          voiceSkinId: spec.voiceSkinId,
          _order: spec.order,
        });
      } else {
        const cleanName = file.replace(/\.(png|webp|jpg|jpeg)$/i, '').replace(/^\d+_长门_/, '');
        skins.push({
          id: `nagato_static_${cleanName}`,
          name: cleanName,
          type: 'static',
          relativePaths: [rel],
          previewRel: rel,
          chibiRel: path.join('seed_chibi', 'nagato_default.png'),
          voiceSkinId: '305050',
          _order: 99,
        });
      }
    }

    skins.sort((a, b) => a._order - b._order);
    return skins.map(({ _order, ...rest }) => rest);
  }

  function migrateIfNeeded(data) {
    const samplesDir = resolveSamplesDir();
    let changed = false;

    const nagato = data.ships.find((s) => s.id === 'nagato');
    const atago = data.ships.find((s) => s.id === 'atago');

    const hasOldPack = !!nagato?.skins?.some((sk) => sk.id === 'nagato_static_pack');
    const hasAtlasPreview = data.ships.some((s) =>
      (s.skins || []).some(
        (sk) =>
          sk.previewRel &&
          (sk.previewRel.includes('changmen_6.png') || sk.previewRel.includes('texture_00.png'))
      )
    );
    const needsUpgrade = (data.version || 0) < 3 || hasOldPack || hasAtlasPreview;

    if (nagato) {
      if (!nagato.shipType || nagato.shipType === '其他') { nagato.shipType = '战列'; changed = true; }
      if (!nagato.rarity) { nagato.rarity = 'SSR'; changed = true; }
      if (!nagato.gid) { nagato.gid = '30505'; changed = true; }
      if (!nagato.faction) { nagato.faction = '重樱'; changed = true; }
    }
    if (atago) {
      if (!atago.shipType || atago.shipType === '其他') { atago.shipType = '重巡'; changed = true; }
      if (!atago.rarity) { atago.rarity = 'SSR'; changed = true; }
      if (!atago.gid) { atago.gid = '30312'; changed = true; }
      if (!atago.faction) { atago.faction = '重樱'; changed = true; }
    }

    if (!needsUpgrade) {
      if (!data.window.displayMode) {
        data.window.displayMode = 'chibi';
        changed = true;
      }
      return changed ? save(data) : data;
    }

    syncSeedSupportAssets(samplesDir);

    // 1. 拆分长门静态原画合集 & 修正长门 Spine 封面与 chibi
    if (nagato) {
      const staticFolder = 'seed_static_nagato';
      const nagatoStaticSrc = samplesDir ? path.join(samplesDir, 'static_nagato') : '';
      if (nagatoStaticSrc && fs.existsSync(nagatoStaticSrc) && !fs.existsSync(path.join(modelsRoot, staticFolder))) {
        copyDirRecursive(nagatoStaticSrc, path.join(modelsRoot, staticFolder));
      }

      const splitSkins = buildNagatoSplitStaticSkins(staticFolder);
      const nextSkins = [];
      for (const sk of nagato.skins) {
        if (sk.id === 'nagato_static_pack') {
          nextSkins.push(...splitSkins);
          changed = true;
        } else if (sk.id === 'nagato_spine_6') {
          const officialCover = fs.existsSync(
            path.join(modelsRoot, staticFolder, '01_长门_牵心结缘_无背景.png')
          )
            ? path.join(staticFolder, '01_长门_牵心结缘_无背景.png')
            : '';
          nextSkins.push({
            ...sk,
            name: '牵心结缘',
            previewRel: officialCover || (sk.previewRel?.includes('changmen_6.png') ? '' : sk.previewRel),
            chibiRel: path.join('seed_chibi', 'nagato_6.png'),
            voiceSkinId: '305055',
          });
          changed = true;
        } else {
          nextSkins.push(sk);
        }
      }

      // 确保去重（保留首次出现的 ID）
      const seen = new Set();
      nagato.skins = nextSkins.filter((sk) => {
        if (seen.has(sk.id)) return false;
        seen.add(sk.id);
        return true;
      });

      // 如果有槽位指向旧的 nagato_static_pack，改指向 nagato_default
      for (const slot of data.secretaries) {
        if (slot.shipId === 'nagato' && slot.skinId === 'nagato_static_pack') {
          slot.skinId = 'nagato_default';
          changed = true;
        }
      }
    }

    // 2. 修正爱宕 Live2D 封面、名称、chibi 与 voiceSkinId
    if (atago) {
      const coverPath = path.join('seed_l2d_aidang_2', 'cover.png');
      const hasCover = fs.existsSync(path.join(modelsRoot, coverPath));
      atago.skins = atago.skins.map((sk) => {
        if (sk.id === 'atago_l2d_2') {
          changed = true;
          return {
            ...sk,
            name: '盛夏进行曲',
            previewRel: hasCover ? coverPath : sk.previewRel?.includes('texture_00.png') ? '' : sk.previewRel,
            chibiRel: path.join('seed_chibi', 'atago_2.png'),
            voiceSkinId: '303121',
          };
        }
        return sk;
      });
    }

    // 3. 清理其他可能残留的碎图封面字段（本地或在线下载）
    for (const ship of data.ships) {
      for (const sk of ship.skins || []) {
        if (
          sk.type === 'live2d' &&
          sk.previewRel &&
          /textures?[\\/]/i.test(sk.previewRel)
        ) {
          sk.previewRel = '';
          changed = true;
        }
      }
    }

    if (!data.window.displayMode) data.window.displayMode = 'chibi';
    data.version = 3;
    return save(data);
  }

  // 首次启动时自动将本地 samples/ 中的长门（Spine + 3 套独立原画）与爱宕（Live2D）导入船坞，并兼容迁移旧版数据
  function seedInitialSamplesIfEmpty() {
    const data = load();
    if (data.ships.length > 0) {
      return migrateIfNeeded(data);
    }

    const samplesDir = resolveSamplesDir();
    if (!samplesDir) return data;

    // 1. 预装 Q 版小人
    const chibiSrc = path.join(samplesDir, 'chibi');
    if (fs.existsSync(chibiSrc)) {
      copyDirRecursive(chibiSrc, path.join(modelsRoot, 'seed_chibi'));
    }

    // 2. 导入长门静态原画（先拷贝，便于长门 Spine 复用正式立绘作为封面）
    const staticFolder = 'seed_static_nagato';
    const nagatoStaticSrc = path.join(samplesDir, 'static_nagato');
    if (fs.existsSync(nagatoStaticSrc)) {
      copyDirRecursive(nagatoStaticSrc, path.join(modelsRoot, staticFolder));
    }

    // 3. 导入长门 Spine《牵心结缘》
    const nagatoSpineSrc = path.join(samplesDir, 'spine_nagato_changmen_6');
    if (fs.existsSync(nagatoSpineSrc)) {
      const folder = 'seed_spine_nagato_changmen_6';
      copyDirRecursive(nagatoSpineSrc, path.join(modelsRoot, folder));
      const officialCover = fs.existsSync(
        path.join(modelsRoot, staticFolder, '01_长门_牵心结缘_无背景.png')
      )
        ? path.join(staticFolder, '01_长门_牵心结缘_无背景.png')
        : '';
      upsertShipAndSkin(
        data,
        {
          id: 'nagato',
          gid: '30505',
          name: '长门',
          enName: 'Nagato',
          faction: '重樱',
          shipType: '战列',
          rarity: 'SSR',
          persona:
            '你是《碧蓝航线》重樱联合舰队总旗舰、重樱神子“长门”。自称“吾”，称呼对方“汝”或“指挥官”。外表娇小、庄重威严又带着容易害羞的少女心，被摸狐耳会嘴硬脸红。',
        },
        {
          id: 'nagato_spine_6',
          name: '牵心结缘',
          type: 'spine',
          relativeEntry: path.join(folder, 'changmen_6.skel'),
          previewRel: officialCover,
          chibiRel: path.join('seed_chibi', 'nagato_6.png'),
          voiceSkinId: '305055',
        }
      );
    }

    // 4. 拆分为 3 套独立长门静态皮肤
    const splitSkins = buildNagatoSplitStaticSkins(staticFolder);
    for (const sk of splitSkins) {
      upsertShipAndSkin(
        data,
        { id: 'nagato', name: '长门', enName: 'Nagato', faction: '重樱' },
        sk
      );
    }

    // 5. 导入爱宕 Live2D《盛夏进行曲》
    const atagoL2dSrc = path.join(samplesDir, 'l2d_aidang_2');
    if (fs.existsSync(atagoL2dSrc)) {
      const folder = 'seed_l2d_aidang_2';
      copyDirRecursive(atagoL2dSrc, path.join(modelsRoot, folder));
      const coverRel = path.join(folder, 'cover.png');
      const hasCover = fs.existsSync(path.join(modelsRoot, coverRel));
      upsertShipAndSkin(
        data,
        {
          id: 'atago',
          gid: '30312',
          name: '爱宕',
          enName: 'Atago',
          faction: '重樱',
          shipType: '重巡',
          rarity: 'SSR',
          persona:
            '你是《碧蓝航线》重樱重巡洋舰“爱宕”。温柔大姐姐性格，自称“姐姐”或“我”，称呼对方“指挥官”，言语间带着宠溺与一点点俏皮的撩拨感。',
        },
        {
          id: 'atago_l2d_2',
          name: '盛夏进行曲',
          type: 'live2d',
          relativeEntry: path.join(folder, 'aidang_2.model3.json'),
          previewRel: hasCover ? coverRel : '',
          chibiRel: path.join('seed_chibi', 'atago_2.png'),
          voiceSkinId: '303121',
        }
      );
    }

    // 默认把长门 Spine 和爱宕 Live2D 设为 1 号、2 号秘书舰
    const nagato = data.ships.find((s) => s.id === 'nagato');
    const atago = data.ships.find((s) => s.id === 'atago');
    if (nagato?.skins[0]) {
      data.secretaries.push({
        shipId: nagato.id,
        skinId: nagato.skins[0].id,
        period: 'any',
      });
    }
    if (atago?.skins[0]) {
      data.secretaries.push({
        shipId: atago.id,
        skinId: atago.skins[0].id,
        period: 'any',
      });
    }
    data.activeSecretaryIndex = 0;
    data.window.displayMode = 'chibi';
    data.version = 3;

    return save(data);
  }

  function getActiveSelection(data) {
    if (!data.secretaries.length) {
      const firstShip = data.ships[0];
      const firstSkin = firstShip?.skins?.[0];
      return firstShip && firstSkin ? { ship: firstShip, skin: firstSkin, slotIndex: 0 } : null;
    }

    // 昼夜模式优先匹配
    if (data.rotation?.dayNightMode) {
      const hour = new Date().getHours();
      const targetPeriod = hour >= 7 && hour < 20 ? 'day' : 'night';
      const idx = data.secretaries.findIndex((s) => s.period === targetPeriod);
      if (idx >= 0) {
        const slot = data.secretaries[idx];
        const ship = data.ships.find((s) => s.id === slot.shipId);
        const skin = ship?.skins.find((sk) => sk.id === slot.skinId);
        if (ship && skin) return { ship, skin, slotIndex: idx };
      }
    }

    const idx =
      ((data.activeSecretaryIndex || 0) % data.secretaries.length + data.secretaries.length) %
      data.secretaries.length;
    const slot = data.secretaries[idx];
    const ship = data.ships.find((s) => s.id === slot.shipId);
    const skin = ship?.skins.find((sk) => sk.id === slot.skinId);
    if (ship && skin) return { ship, skin, slotIndex: idx };

    const fallbackShip = data.ships[0];
    const fallbackSkin = fallbackShip?.skins?.[0];
    return fallbackShip && fallbackSkin
      ? { ship: fallbackShip, skin: fallbackSkin, slotIndex: 0 }
      : null;
  }

  return {
    modelsRoot,
    load,
    save,
    upsertShipAndSkin,
    seedInitialSamplesIfEmpty,
    getActiveSelection,
  };
}

module.exports = { createDockStore };
