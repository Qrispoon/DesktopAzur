const fs = require('fs');
const path = require('path');
const { compileAllToDir, isNpcStoryId } = require('./indexBuilder');
const { fetchBufferWithTimeout, isPathInsideRoot } = require('./sharedUtils');

const EIKANYA_SUBPATH = ['碧蓝航线 Azue Lane', 'Azue Lane(JP)'];

/**
 * SupplyService - 碧蓝航线换装商城（预编译本地索引 0ms 秒开版）
 * 加载优先级：
 * 1. userData/cache/supply_index.json（用户点击「更新索引」后的覆盖版）
 * 2. bundledDataDir/supply_index.json（随 exe 打包的内置全量本地索引）
 * 3. 若均不存在则调用 refreshOnlineIndex() 在线生成
 */
class SupplyService {
  constructor(userDataDir = '', bundledDataDir = '') {
    this.cacheDir = userDataDir ? path.join(userDataDir, 'cache') : '';
    this.bundledDataDir = bundledDataDir || '';
    if (this.cacheDir) fs.mkdirSync(this.cacheDir, { recursive: true });

    this.index = null; // { builtAt, stats, items }
    this.indexSource = '';
    this.loadLocalIndex();
  }

  readJsonSafe(p) {
    try {
      if (p && fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'));
    } catch {}
    return null;
  }

  loadLocalIndex() {
    const userPath = this.cacheDir ? path.join(this.cacheDir, 'supply_index.json') : '';
    const bundledPath = this.bundledDataDir ? path.join(this.bundledDataDir, 'supply_index.json') : '';

    const rawUser = this.readJsonSafe(userPath);
    const rawBundled = this.readJsonSafe(bundledPath);
    const userIdx = rawUser && Array.isArray(rawUser.items) && rawUser.items.length ? rawUser : null;
    const bundledIdx = rawBundled && Array.isArray(rawBundled.items) && rawBundled.items.length ? rawBundled : null;

    if (userIdx && bundledIdx) {
      const userSchema = Number(userIdx.schemaVersion) || 1;
      const bundledSchema = Number(bundledIdx.schemaVersion) || 1;
      const userTime = Date.parse(userIdx.builtAt || '') || 0;
      const bundledTime = Date.parse(bundledIdx.builtAt || '') || 0;
      if (bundledSchema > userSchema || (bundledSchema === userSchema && bundledTime > userTime)) {
        this.index = bundledIdx;
        this.indexSource = 'bundled';
        return true;
      }
      this.index = userIdx;
      this.indexSource = 'user-cache';
      return true;
    }

    if (userIdx) {
      this.index = userIdx;
      this.indexSource = 'user-cache';
      return true;
    }

    if (bundledIdx) {
      this.index = bundledIdx;
      this.indexSource = 'bundled';
      return true;
    }

    return false;
  }

  async ensureIndexLoaded() {
    if (this.index && Array.isArray(this.index.items) && this.index.items.length) return true;
    if (this.loadLocalIndex()) return true;
    await this.refreshOnlineIndex();
    return !!(this.index && this.index.items?.length);
  }

  async refreshOnlineIndex() {
    if (!this.cacheDir) throw new Error('未配置本地缓存目录');
    const res = await compileAllToDir(this.cacheDir, this.cacheDir);
    this.index = res.supply;
    this.indexSource = 'user-cache';
    return {
      ok: true,
      builtAt: res.supply.builtAt,
      stats: res.supply.stats,
      voicesSkins: res.voices.skinCount,
      l2dRules: res.l2dRules.totalRules,
    };
  }

  getMeta() {
    return {
      source: this.indexSource,
      builtAt: this.index?.builtAt || '',
      stats: this.index?.stats || { live2d: 0, spine: 0, static: 0, total: 0 },
    };
  }

  matchesFilter(item, { q, faction, shipType, rarity, type }) {
    if (item.type === 'static' && isNpcStoryId(item.gid, item.voiceSkinId)) return false;
    if (type && type !== 'all' && item.type !== type) return false;
    if (faction && faction !== 'all' && item.faction !== faction) return false;
    if (shipType && shipType !== 'all') {
      if (item.shipType !== shipType && item.shipTypeCategory !== shipType) return false;
    }
    if (rarity && rarity !== 'all' && item.rarity !== rarity) return false;
    if (q) {
      const hay = item.search || `${item.shipName} ${item.skinName} ${item.shipId} ${item.skinId}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  async search(params = {}, legacyType = 'all') {
    const opts =
      typeof params === 'string'
        ? {
            query: params,
            type: legacyType || 'all',
            faction: 'all',
            shipType: 'all',
            rarity: 'all',
            sort: 'rarity',
            offset: 0,
            limit: 60,
          }
        : {
            query: params.query || '',
            type: params.type || 'all',
            faction: params.faction || 'all',
            shipType: params.shipType || 'all',
            rarity: params.rarity || 'all',
            sort: params.sort || 'rarity',
            offset: Math.max(0, Number(params.offset) || 0),
            limit: Math.max(1, Math.min(200, Number(params.limit) || 60)),
          };

    await this.ensureIndexLoaded();
    const q = opts.query.trim().toLowerCase();
    const items = this.index?.items || [];

    const matched = [];
    const seenKey = new Set();
    const filterType = opts.type;

    for (const it of items) {
      if (!this.matchesFilter(it, { q, faction: opts.faction, shipType: opts.shipType, rarity: opts.rarity, type: filterType })) {
        continue;
      }
      // 「全部」视图下同一皮肤按 L2D > SPINE > 原画（items 本身已按此顺序排列）只保留最高配
      if (filterType === 'all') {
        const k = it.voiceSkinId ? `sid:${it.voiceSkinId}` : `name:${it.shipId}:${it.skinName}`;
        if (seenKey.has(k)) continue;
        seenKey.add(k);
      }
      const { search, ...rest } = it;
      matched.push(rest);
    }

    const rarScore = { UR: 6, SSR: 5, SR: 4, R: 3, N: 2 };
    const typeScore = { live2d: 3, spine: 2, static: 1 };

    matched.sort((a, b) => {
      if (opts.sort === 'type') {
        const td = (typeScore[b.type] || 0) - (typeScore[a.type] || 0);
        if (td !== 0) return td;
        const rd = (rarScore[b.rarity] || 0) - (rarScore[a.rarity] || 0);
        if (rd !== 0) return rd;
      } else if (opts.sort === 'name') {
        const nd = String(a.shipName || '').localeCompare(String(b.shipName || ''), 'zh-CN');
        if (nd !== 0) return nd;
        const rd = (rarScore[b.rarity] || 0) - (rarScore[a.rarity] || 0);
        if (rd !== 0) return rd;
      } else {
        // 默认按稀有度降序 → 形态优先 → 舰娘中文名
        const rd = (rarScore[b.rarity] || 0) - (rarScore[a.rarity] || 0);
        if (rd !== 0) return rd;
        const td = (typeScore[b.type] || 0) - (typeScore[a.type] || 0);
        if (td !== 0) return td;
      }
      return String(a.shipName || '').localeCompare(String(b.shipName || ''), 'zh-CN');
    });

    const total = matched.length;
    const slice = matched.slice(opts.offset, opts.offset + opts.limit);
    return {
      items: slice,
      total,
      hasMore: opts.offset + slice.length < total,
    };
  }

  async downloadBuffer(url, timeoutMs = 20000) {
    return fetchBufferWithTimeout(url, timeoutMs);
  }

  async trySaveCoverAndChibi(destDir, folder, meta = {}) {
    let previewRel = '';
    let chibiRel = '';
    if (meta.coverUrl) {
      try {
        const buf = await this.downloadBuffer(meta.coverUrl);
        fs.writeFileSync(path.join(destDir, 'cover.png'), buf);
        previewRel = path.join(folder, 'cover.png');
      } catch {}
    }
    if (meta.chibiUrl) {
      try {
        const buf = await this.downloadBuffer(meta.chibiUrl);
        fs.writeFileSync(path.join(destDir, 'chibi.png'), buf);
        chibiRel = path.join(folder, 'chibi.png');
      } catch {}
    }
    return {
      previewRel,
      chibiRel,
      voiceSkinId: meta.voiceSkinId || '',
    };
  }

  cleanupDirSafe(dirPath) {
    try {
      if (dirPath && fs.existsSync(dirPath)) {
        fs.rmSync(dirPath, { recursive: true, force: true });
      }
    } catch {}
  }

  async downloadItemToModels(item, modelsRoot, onProgress = () => {}) {
    const stamp = Date.now();

    if (item.type === 'static') {
      const folder = `dl_static_${String(item.payload.id).replace(/[^a-zA-Z0-9_-]/g, '_')}_${stamp}`;
      const destDir = path.join(modelsRoot, folder);
      fs.mkdirSync(destDir, { recursive: true });
      try {
        onProgress('正在下载原画...');
        let buf;
        try {
          buf = await this.downloadBuffer(item.payload.url, 25000);
        } catch (err) {
          if (item.payload.fallbackUrl && item.payload.fallbackUrl !== item.payload.url) {
            buf = await this.downloadBuffer(item.payload.fallbackUrl, 25000);
          } else {
            throw err;
          }
        }
        const fileName = `${String(item.payload.id).replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
        fs.writeFileSync(path.join(destDir, fileName), buf);

        let chibiRel = '';
        if (item.payload.chibiUrl) {
          try {
            const cBuf = await this.downloadBuffer(item.payload.chibiUrl, 12000);
            fs.writeFileSync(path.join(destDir, 'chibi.png'), cBuf);
            chibiRel = path.join(folder, 'chibi.png');
          } catch {}
        }

        return {
          id: item.skinId,
          name: item.skinName,
          type: 'static',
          relativePaths: [path.join(folder, fileName)],
          previewRel: path.join(folder, fileName),
          chibiRel,
          voiceSkinId: String(item.payload.id),
        };
      } catch (err) {
        this.cleanupDirSafe(destDir);
        throw err;
      }
    }

    if (item.type === 'spine') {
      const { shipKey, skinKey, skelName, atlasName, pages, meta } = item.payload;
      const folder = `dl_spine_${String(skinKey).replace(/[^a-zA-Z0-9_-]/g, '_')}_${stamp}`;
      const destDir = path.join(modelsRoot, folder);
      fs.mkdirSync(destDir, { recursive: true });
      try {
        const base = `https://ww-rm.github.io/azurlane_spinepainting/${shipKey}/${skinKey}/`;
        const files = [skelName, atlasName, ...(pages || [])].filter(Boolean);
        for (let i = 0; i < files.length; i++) {
          const safeFile = path.basename(files[i]);
          const destFile = path.join(destDir, safeFile);
          if (!isPathInsideRoot(destDir, destFile)) throw new Error(`非法文件名: ${files[i]}`);
          onProgress(`下载资源 ${i + 1}/${files.length}`);
          const buf = await this.downloadBuffer(base + encodeURIComponent(safeFile), 25000);
          fs.writeFileSync(destFile, buf);
        }

        const extras = await this.trySaveCoverAndChibi(destDir, folder, meta || {});
        return {
          id: item.skinId,
          name: item.skinName,
          type: 'spine',
          relativeEntry: path.join(folder, path.basename(skelName)),
          previewRel: extras.previewRel,
          chibiRel: extras.chibiRel,
          voiceSkinId: extras.voiceSkinId || item.voiceSkinId || '',
        };
      } catch (err) {
        this.cleanupDirSafe(destDir);
        throw err;
      }
    }

    if (item.type === 'live2d') {
      const { folder: remoteFolder, source = 'bungaku', meta } = item.payload;
      const safeFolder = String(remoteFolder).replace(/[^a-zA-Z0-9_-]/g, '_');
      const folder = `dl_l2d_${safeFolder}_${stamp}`;
      const destDir = path.join(modelsRoot, folder);
      fs.mkdirSync(destDir, { recursive: true });

      try {
        let rawBase = '';
        let mediaBase = '';
        if (source === 'eikanya') {
          const encPath = [...EIKANYA_SUBPATH, remoteFolder].map(encodeURIComponent).join('/');
          rawBase = `https://raw.githubusercontent.com/Eikanya/Live2d-model/master/${encPath}/`;
          mediaBase = `https://media.githubusercontent.com/media/Eikanya/Live2d-model/master/${encPath}/`;
        } else {
          const encFolder = encodeURIComponent(remoteFolder);
          rawBase = `https://raw.githubusercontent.com/bungaku-moe/AzurLaneLive2D/main/Live2D/${encFolder}/`;
          mediaBase = `https://media.githubusercontent.com/media/bungaku-moe/AzurLaneLive2D/main/Live2D/${encFolder}/`;
        }

        const encodeRel = (rel) => rel.split('/').map(encodeURIComponent).join('/');
        const downloadSmart = async (relPath) => {
          const dest = path.resolve(destDir, relPath);
          if (!isPathInsideRoot(destDir, dest)) {
            throw new Error(`非法依赖路径: ${relPath}`);
          }
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          let buf = await this.downloadBuffer(rawBase + encodeRel(relPath), 25000);
          if (
            buf.length < 300 &&
            buf.toString('utf8').startsWith('version https://git-lfs.github.com/spec/v1')
          ) {
            buf = await this.downloadBuffer(mediaBase + encodeRel(relPath), 30000);
          }
          fs.writeFileSync(dest, buf);
          return buf;
        };

        onProgress(`读取配置 ${remoteFolder}`);
        const entryName = `${remoteFolder}.model3.json`;
        const modelBuf = await downloadSmart(entryName);
        const modelJson = JSON.parse(modelBuf.toString('utf8'));
        const refs = modelJson.FileReferences || {};

        const criticalDeps = new Set();
        const optionalDeps = new Set();
        if (refs.Moc) criticalDeps.add(refs.Moc);
        for (const tex of refs.Textures || []) criticalDeps.add(tex);
        if (refs.Physics) optionalDeps.add(refs.Physics);
        if (refs.Pose) optionalDeps.add(refs.Pose);
        if (refs.DisplayInfo) optionalDeps.add(refs.DisplayInfo);
        for (const grp of Object.values(refs.Motions || {})) {
          for (const m of grp || []) if (m?.File) optionalDeps.add(m.File);
        }
        for (const ex of refs.Expressions || []) if (ex?.File) optionalDeps.add(ex.File);

        const allList = [...criticalDeps, ...[...optionalDeps].filter((d) => !criticalDeps.has(d))];
        for (let i = 0; i < allList.length; i++) {
          const rel = allList[i];
          onProgress(`下载资源 ${i + 1}/${allList.length}`);
          if (criticalDeps.has(rel)) {
            // 核心模型文件（.moc3 / 主纹理）必须下载成功，否则回滚清理
            await downloadSmart(rel);
          } else {
            try {
              await downloadSmart(rel);
            } catch {}
          }
        }

        const extras = await this.trySaveCoverAndChibi(destDir, folder, meta || {});
        return {
          id: item.skinId,
          name: item.skinName,
          type: 'live2d',
          relativeEntry: path.join(folder, entryName),
          previewRel: extras.previewRel,
          chibiRel: extras.chibiRel,
          voiceSkinId: extras.voiceSkinId || item.voiceSkinId || '',
        };
      } catch (err) {
        this.cleanupDirSafe(destDir);
        throw err;
      }
    }

    throw new Error('未知补给类型');
  }
}

module.exports = { SupplyService };
