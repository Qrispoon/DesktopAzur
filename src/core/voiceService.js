const fs = require('fs');
const path = require('path');
const { atomicWriteFileSync, fetchBufferWithTimeout } = require('./sharedUtils');

const ZONE_KEY_CANDIDATES = {
  head: ['headtouch', 'feeling5', 'detail', 'touch'],
  pat: ['headtouch', 'feeling5', 'detail', 'touch'],
  special: ['touch2', 'touch'],
  body: ['touch', 'main1', 'main2', 'main3'],
  drag: ['main2', 'main3', 'touch'],
  login: ['login', 'home'],
  home: ['home', 'login'],
  idle: ['main1', 'main2', 'main3', 'main4_ex', 'detail'],
  idle_low: ['main1', 'main2', 'main3', 'detail'],
  idle_high: ['feeling4', 'feeling5', 'feeling3', 'main4_ex', 'main3'],
  propose: ['propose', 'feeling5'],
  focus_start: ['skill', 'battle', 'mission', 'detail'],
  focus_poke: ['mission', 'touch', 'main2'],
  focus_complete: ['mission_complete', 'home', 'feeling5'],
  focus_complete_mvp: ['mvp', 'mission_complete', 'feeling5', 'home'],
  focus_abort: ['lose', 'hp_warning', 'touch', 'main1'],
  break_end: ['expedition', 'home', 'login'],
  battle_cheer: ['battle', 'skill', 'mission'],
  mission_complete: ['mission_complete', 'expedition', 'home'],
  mvp: ['mvp', 'mission_complete', 'home'],
  mail: ['mail', 'expedition', 'detail'],
  profile: ['profile', 'login', 'detail'],
  hp_warning: ['hp_warning', 'lose', 'touch'],
  switch: ['skill', 'detail', 'main2', 'login'],
  night: ['hp_warning', 'main3', 'home', 'detail'],
  night_ide: ['hp_warning', 'main3', 'home', 'detail'],
};

const STRICT_PRIORITY_ZONES = new Set([
  'login',
  'home',
  'profile',
  'mail',
  'mvp',
  'focus_complete_mvp',
  'mission_complete',
  'hp_warning',
  'focus_abort',
]);

const MULTI_PRIMARY_ZONES = {
  battle_cheer: { primary: ['battle', 'skill'], fallback: ['mission'] },
  focus_start: { primary: ['skill', 'battle', 'mission'], fallback: ['detail'] },
};

const ZONE_LABELS = {
  head: '摸头',
  pat: '摸头',
  special: '特殊',
  body: '互动',
  drag: '拖拽',
  login: '问候',
  home: '欢迎回来',
  idle: '日常',
  idle_low: '冷落',
  idle_high: '亲昵',
  propose: '誓约',
  focus_start: '专注开始',
  focus_poke: '专注中',
  focus_complete: '专注完成',
  focus_complete_mvp: '专注凯旋',
  focus_abort: '专注中断',
  break_end: '休息结束',
  battle_cheer: '出击助威',
  mission_complete: '任务完成',
  mvp: '战斗MVP',
  mail: '邮件提醒',
  profile: '自我介绍',
  hp_warning: '告急提醒',
  switch: '登场',
  night: '深夜',
  night_ide: '深夜陪伴',
};

const VOICE_KEY_LABELS = {
  login: '登录',
  home: '回港',
  main1: '主界面1',
  main2: '主界面2',
  main3: '主界面3',
  main4_ex: '主界面4 (EX)',
  detail: '详情',
  profile: '自我介绍',
  headtouch: '摸头',
  touch: '普通触摸',
  touch2: '特殊触摸',
  feeling1: '好感-失望',
  feeling2: '好感-陌生',
  feeling3: '好感-友好',
  feeling4: '好感-喜欢',
  feeling5: '好感-爱',
  propose: '誓约',
  mission: '任务提醒',
  mission_complete: '任务完成',
  expedition: '委托完成',
  mail: '邮件提醒',
  battle: '出击',
  mvp: '战斗MVP',
  skill: '技能',
  hp_warning: '血量告急',
  lose: '失败',
};

function getVoiceKeyLabel(key) {
  const k = String(key || '');
  if (VOICE_KEY_LABELS[k]) return VOICE_KEY_LABELS[k];
  if (k.endsWith('_ex')) {
    const base = k.slice(0, -3);
    if (VOICE_KEY_LABELS[base]) return `${VOICE_KEY_LABELS[base]} (EX)`;
    return `${base} (EX)`;
  }
  return k;
}

const FALLBACK_LINES = {
  head: ['唔嗯……莫要随便摸头啦！……虽说手还挺暖和的。', '这种摸头方式可是会让人犯困的哦。'],
  special: ['喂！手往哪儿放呢？！', '真是大胆呢，这种地方怎么能随便碰……'],
  body: ['有什么吩咐吗，指挥官？', '今天港区也很平静，记得劳逸结合呀。'],
  drag: ['哎呀，别这么拉扯啦！', '抓着不放是想干嘛呀？'],
  login: ['欢迎回来，指挥官。'],
  home: ['回来啦？今天辛苦了呢，指挥官。', '嗯，我已经在这里等你很久了哦。'],
  idle: ['在忙些什么呢？需要我陪着你吗？', '风好舒服呀……稍微发会儿呆吧。'],
  idle_low: ['好久没有理我了……是不是把人家忘了？', '哼，忙完了也记得看人家一眼嘛。'],
  idle_high: ['嘻嘻，和指挥官待在一起的时间总是过得很快呢。', '只要你在身边，心情就会变得暖暖的。'],
  propose: ['今后也要一直陪在我身边哦，指挥官。'],
  focus_start: ['好，开始专注吧！我会乖乖在旁边陪着你的。', '打起精神来，这段时间不许偷偷摸鱼哦！'],
  focus_poke: ['喂，现在还在专注呢，别分心呀！', '等倒计时结束再陪你玩嘛~'],
  focus_complete: ['辛苦啦，任务圆满完成！快起来活动一下吧！', '干得漂亮，不愧是我最信任的指挥官！'],
  focus_complete_mvp: ['太帅啦，这一局妥妥的 MVP！快好好歇一下吧！', '大获全胜！不愧是我的指挥官！'],
  focus_abort: ['呜……怎么中途放弃了呀？下次一定能坚持到底的。', '休息好了就再挑战一次吧，我陪着你。'],
  break_end: ['休息时间到啦，准备好继续了吗？', '呼——伸个懒腰，我们接着出发吧！'],
  battle_cheer: ['出击顺利哦，指挥官！我就在港区等你凯旋！', '武运昌隆！打完记得早点回来报道呀~'],
  mission_complete: ['任务报酬已经领到手啦，真棒！', '干得不错呢，又有新收获了~'],
  mvp: ['恭喜凯旋！这波表现绝对是 MVP 级别呢！', '欢迎回来，今天也大显身手啦！'],
  mail: ['指挥官，好像收到新消息了哦，抽空瞄一眼吧~', '叮咚~ 有新邮件或消息来啦！'],
  profile: ['初次见面，指挥官。今后就请多多指教啦！', '终于见到你啦，从今天起我就是你的专属秘书舰哦~'],
  hp_warning: ['指挥官，状态有点告急啦，快检查一下补给或电量吧！', '呜……快撑不住了，快来照顾一下我嘛！'],
  switch: ['交给我来执勤吧，指挥官！'],
  night: ['已经很晚了哦，再熬夜的话可要扛不住啦……', '早点休息吧，剩下的明天再说好不好？'],
  night_ide: [
    '这么晚了还在盯着编辑器敲代码呀……Bug 明天再修嘛，再熬夜可要掉头发啦！',
    '深夜写代码最容易写出奇怪的 Bug 啦，先去睡觉好不好嘛~',
  ],
};

/**
 * VoiceService - 碧蓝航线台词、语音与 Live2D 官方规则服务（本地预编译索引 0ms 秒读版）
 * 优先读取 userData/cache/ 中的覆盖索引，其次读取随包内置的 bundledDataDir/，
 * 仅在首次播放某条 .ogg 语音时才按需下载并缓存至 userData/voices/。
 */
class VoiceService {
  constructor(userDataDir, bundledDataDir = '') {
    this.cacheDir = path.join(userDataDir, 'cache');
    this.voicesRoot = path.join(userDataDir, 'voices');
    this.bundledDataDir = bundledDataDir || '';
    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.mkdirSync(this.voicesRoot, { recursive: true });

    this.builtinVoices = {};
    try {
      const builtinPath = path.join(__dirname, 'builtinVoices.json');
      if (fs.existsSync(builtinPath)) {
        this.builtinVoices = JSON.parse(fs.readFileSync(builtinPath, 'utf-8'));
      }
    } catch {
      this.builtinVoices = {};
    }

    this.voicesSkins = null; // { [skinId]: { zh?, en?, links? } }
    this.sdPrefabs = {}; // { [skinId]: prefab }
    this.l2dRulesBySkinId = null; // { [skinId]: [...] }
    this.lastPickedMap = new Map();
    this.voiceFetchInFlight = new Map();

    this.reloadLocalIndexes();
  }

  readJsonSafe(filePath) {
    try {
      if (filePath && fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      }
    } catch {}
    return null;
  }

  reloadLocalIndexes() {
    const vUser = this.readJsonSafe(path.join(this.cacheDir, 'voices_index.json'));
    const vBundled = this.bundledDataDir
      ? this.readJsonSafe(path.join(this.bundledDataDir, 'voices_index.json'))
      : null;
    const hasMvpKey = (idx) => {
      if (!idx?.skins) return false;
      for (const s of Object.values(idx.skins)) {
        if (s?.zh?.mvp || s?.links?.mvp) return true;
      }
      return false;
    };
    let chosenVoices = vUser || vBundled;
    if (vUser && vBundled) {
      const userTime = Date.parse(vUser.builtAt || '') || 0;
      const bundledTime = Date.parse(vBundled.builtAt || '') || 0;
      if (bundledTime > userTime || (!hasMvpKey(vUser) && hasMvpKey(vBundled))) {
        chosenVoices = vBundled;
      }
    }
    this.voicesSkins = chosenVoices?.skins || {};
    this.sdPrefabs = chosenVoices?.sdPrefabs || vUser?.sdPrefabs || vBundled?.sdPrefabs || {};

    const rUser = this.readJsonSafe(path.join(this.cacheDir, 'l2d_rules_index.json'));
    const rBundled = this.bundledDataDir
      ? this.readJsonSafe(path.join(this.bundledDataDir, 'l2d_rules_index.json'))
      : null;
    this.l2dRulesBySkinId = rUser?.bySkinId || rBundled?.bySkinId || {};
  }

  async downloadFileWithTimeout(url, dest, timeoutMs = 10000) {
    const buf = await fetchBufferWithTimeout(url, timeoutMs);
    if (!buf || buf.length <= 256) throw new Error('语音文件过小或为空');
    atomicWriteFileSync(dest, buf);
    return true;
  }

  getL2dRules(voiceSkinId) {
    if (!voiceSkinId) return [];
    return this.l2dRulesBySkinId?.[String(voiceSkinId)] || [];
  }

  resolveKnownSkinId({ voiceSkinId, skinId, shipId }) {
    if (voiceSkinId) return String(voiceSkinId);
    const idMap = {
      nagato_spine_6: '305055',
      nagato_static_6: '305055',
      nagato_default: '305050',
      nagato_oath: '305058',
      atago_l2d_2: '303121',
    };
    if (skinId && idMap[skinId]) return idMap[skinId];
    if (shipId === 'nagato') return '305050';
    if (shipId === 'atago') return '303121';
    return '';
  }

  resolveSdPrefabs({ voiceSkinId, skinId, shipId }) {
    const targetSkinId = this.resolveKnownSkinId({ voiceSkinId, skinId, shipId });
    const baseSkinId =
      targetSkinId && /^\d+$/.test(targetSkinId)
        ? String(Math.floor(Number(targetSkinId) / 10) * 10)
        : '';
    const fallbackMap = {
      305050: 'changmen',
      305055: 'changmen_6',
      305058: 'changmen_h',
      303120: 'aidang',
      303121: 'aidang_2',
    };
    const candidates = [];
    const pushUnique = (val) => {
      const clean = String(val || '').trim().toLowerCase();
      if (clean && !candidates.includes(clean)) candidates.push(clean);
    };
    if (targetSkinId) {
      pushUnique(this.sdPrefabs?.[targetSkinId]);
      pushUnique(fallbackMap[targetSkinId]);
    }
    if (baseSkinId && baseSkinId !== targetSkinId) {
      pushUnique(this.sdPrefabs?.[baseSkinId]);
      pushUnique(fallbackMap[baseSkinId]);
    }
    return candidates;
  }

  pickKey(cacheBucket, availableKeys) {
    if (!availableKeys.length) return '';
    if (availableKeys.length === 1) return availableKeys[0];
    const last = this.lastPickedMap.get(cacheBucket);
    const pool = availableKeys.filter((k) => k !== last);
    const pick = pool[Math.floor(Math.random() * pool.length)] || availableKeys[0];
    this.lastPickedMap.set(cacheBucket, pick);
    return pick;
  }

  async ensureVoiceCached(skinId, voiceKey, link) {
    if (!skinId || !voiceKey || !link) return '';
    const safeSkin = String(skinId).replace(/[^a-zA-Z0-9_-]/g, '');
    const safeKey = String(voiceKey).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeSkin || !safeKey) return '';
    const rel = path.posix.join(safeSkin, `${safeKey}.ogg`);
    const abs = path.join(this.voicesRoot, safeSkin, `${safeKey}.ogg`);
    if (fs.existsSync(abs) && fs.statSync(abs).size > 256) {
      return rel;
    }
    const inflightKey = `${safeSkin}:${safeKey}`;
    if (this.voiceFetchInFlight.has(inflightKey)) {
      return this.voiceFetchInFlight.get(inflightKey);
    }
    const task = (async () => {
      try {
        await this.downloadFileWithTimeout(link, abs, 9000);
        return fs.existsSync(abs) && fs.statSync(abs).size > 256 ? rel : '';
      } catch {
        return '';
      }
    })();
    this.voiceFetchInFlight.set(inflightKey, task);
    try {
      return await task;
    } finally {
      this.voiceFetchInFlight.delete(inflightKey);
    }
  }

  findAudioLink(skinId, voiceKey) {
    const sid = String(skinId);
    const idxLink = this.voicesSkins?.[sid]?.links?.[voiceKey];
    if (idxLink) return idxLink;
    const builtinLink = this.builtinVoices?.[sid]?.voices?.[voiceKey]?.link;
    if (builtinLink) return builtinLink;
    return '';
  }

  getSkinPoolKey({ voiceSkinId, skinId, shipId }) {
    const resolved = this.resolveKnownSkinId({ voiceSkinId, skinId, shipId });
    return String(resolved || skinId || shipId || '');
  }

  buildMergedVoices(targetSkinId) {
    const baseSkinId =
      targetSkinId && /^\d+$/.test(targetSkinId)
        ? String(Math.floor(Number(targetSkinId) / 10) * 10)
        : '';
    const merged = {};
    const ownerMap = {};
    const enMap = {};
    const sourceMap = {};

    const skinEntry = targetSkinId ? this.voicesSkins?.[targetSkinId] || {} : {};
    const baseEntry =
      baseSkinId && baseSkinId !== targetSkinId ? this.voicesSkins?.[baseSkinId] || {} : {};

    for (const [k, v] of Object.entries(baseEntry.zh || {})) {
      if (!v) continue;
      merged[k] = v;
      ownerMap[k] = baseSkinId;
      enMap[k] = baseEntry.en?.[k] || '';
      sourceMap[k] = 'inherited';
    }
    for (const [k, v] of Object.entries(skinEntry.zh || {})) {
      if (!v) continue;
      merged[k] = v;
      ownerMap[k] = targetSkinId;
      enMap[k] = skinEntry.en?.[k] || '';
      sourceMap[k] = 'skin';
    }

    // 若本地预编译索引无数据，用 builtinVoices 兜底
    if (!Object.keys(merged).length && targetSkinId && this.builtinVoices?.[targetSkinId]?.voices) {
      const bVoices = this.builtinVoices[targetSkinId].voices;
      for (const [k, v] of Object.entries(bVoices)) {
        if (!v?.zh && !v?.en) continue;
        merged[k] = v.zh || v.en;
        ownerMap[k] = targetSkinId;
        enMap[k] = v.en || '';
        sourceMap[k] = 'builtin';
      }
    }

    return { merged, ownerMap, enMap, sourceMap, baseSkinId };
  }

  getDefaultIdleKeys(merged, { affection = 50, isOath = false } = {}) {
    const aff = Number(affection) || 0;
    const base = ['main1', 'main2', 'main3', 'detail'];
    if (isOath || aff >= 90) {
      base.push('main4_ex', 'feeling3', 'feeling4', 'feeling5', 'feeling5_ex');
    } else if (aff >= 60) {
      base.push('feeling3', 'feeling4');
    } else if (aff >= 30) {
      base.push('feeling3');
    }
    // 绝不默认包含 feeling1（失望）
    const unique = [...new Set(base)].filter((k) => merged[k] && k !== 'feeling1');
    if (unique.length) return unique;
    return Object.keys(merged).filter((k) => k !== 'feeling1' && k !== 'feeling2' && k !== 'lose' && k !== 'hp_warning');
  }

  getVoiceCatalog({
    shipId,
    skinId,
    voiceSkinId,
    affection = 50,
    isOath = false,
    voicePoolConfig = null,
  } = {}) {
    const targetSkinId = this.resolveKnownSkinId({ voiceSkinId, skinId, shipId });
    const poolKey = this.getSkinPoolKey({ voiceSkinId, skinId, shipId });
    const { merged, ownerMap, sourceMap } = this.buildMergedVoices(targetSkinId);
    const defaultIdleKeys = this.getDefaultIdleKeys(merged, { affection, isOath });
    const customList = voicePoolConfig?.bySkin?.[poolKey];
    const hasCustom = Array.isArray(customList);
    const enabledSet = new Set(hasCustom ? customList.filter((k) => merged[k]) : defaultIdleKeys);

    const orderKeys = [
      'login', 'login_ex', 'home', 'home_ex',
      'main1', 'main1_ex', 'main2', 'main2_ex', 'main3', 'main3_ex', 'main4_ex',
      'detail', 'detail_ex', 'profile',
      'headtouch', 'headtouch_ex', 'touch', 'touch_ex', 'touch2', 'touch2_ex',
      'feeling1', 'feeling2', 'feeling3', 'feeling4', 'feeling5', 'feeling5_ex',
      'propose',
      'mission', 'mission_ex', 'mission_complete', 'mission_complete_ex',
      'expedition', 'expedition_ex', 'mail', 'mail_ex',
      'battle', 'battle_ex', 'mvp', 'mvp_ex',
      'skill', 'skill_ex', 'hp_warning', 'hp_warning_ex', 'lose', 'lose_ex',
    ];
    const allKeys = Object.keys(merged);
    allKeys.sort((a, b) => {
      const ia = orderKeys.indexOf(a);
      const ib = orderKeys.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });

    const items = allKeys.map((key) => ({
      key,
      label: getVoiceKeyLabel(key),
      text: merged[key],
      ownerSkinId: ownerMap[key] || targetSkinId,
      source: sourceMap[key] || 'skin',
      isEx: key.endsWith('_ex'),
      inDefaultPool: defaultIdleKeys.includes(key),
      enabled: enabledSet.has(key),
      hasAudio: !!this.findAudioLink(ownerMap[key] || targetSkinId, key),
    }));

    return {
      ok: true,
      skinPoolKey: poolKey,
      targetSkinId,
      hasCustom,
      items,
      defaultIdleKeys,
    };
  }

  async getInteraction({
    shipId,
    skinId,
    voiceSkinId,
    zone = 'body',
    preferredKey = '',
    strictKey = '',
    isOath = false,
    affection = 50,
    voicePoolConfig = null,
  }) {
    const normZone = ZONE_KEY_CANDIDATES[zone] ? zone : 'body';
    const zoneLabel = ZONE_LABELS[normZone] || '互动';
    let baseCandidates = ZONE_KEY_CANDIDATES[normZone];
    if (isOath && (normZone === 'head' || normZone === 'pat' || normZone === 'body')) {
      baseCandidates = ['propose', 'feeling5', ...baseCandidates];
    }
    const candidates = preferredKey
      ? [preferredKey, ...baseCandidates]
      : baseCandidates;

    const targetSkinId = this.resolveKnownSkinId({ voiceSkinId, skinId, shipId });
    const baseSkinId =
      targetSkinId && /^\d+$/.test(targetSkinId)
        ? String(Math.floor(Number(targetSkinId) / 10) * 10)
        : '';

    // 1. 第一优先级：本地预编译国服中文台词（自动继承同舰娘默认皮肤 baseSkinId）
    if (targetSkinId && this.voicesSkins) {
      const skinEntry = this.voicesSkins[targetSkinId] || {};
      const baseEntry = baseSkinId && baseSkinId !== targetSkinId ? this.voicesSkins[baseSkinId] || {} : {};
      const { merged, ownerMap, enMap } = this.buildMergedVoices(targetSkinId);

      if (Object.keys(merged).length) {
        let available = [];
        // -1. 开发者工具严格试听指定 Key
        if (strictKey && merged[strictKey]) {
          available = [strictKey];
        }
        // 0. 誓约台词严格唯一优先
        if (!available.length && normZone === 'propose' && merged.propose) {
          available = ['propose'];
        }
        // 1. 优先严格匹配动作同步传来的 preferredKey（誓约状态优先 EX 版本）
        if (!available.length && preferredKey) {
          const exKey = `${preferredKey}_ex`;
          if (isOath && merged[exKey]) {
            available = [exKey];
          } else if (merged[preferredKey]) {
            available = [preferredKey];
          }
        }
        // 1.5 待机随机闲聊池：支持开发者工具自定义覆盖，否则按亲密度档位（绝不包含 feeling1）
        if (!available.length && (normZone === 'idle' || normZone === 'idle_low' || normZone === 'idle_high')) {
          const poolKey = this.getSkinPoolKey({ voiceSkinId, skinId, shipId });
          const customList = voicePoolConfig?.bySkin?.[poolKey];
          if (Array.isArray(customList)) {
            const validCustom = customList.filter((k) => merged[k]);
            if (validCustom.length) available = validCustom;
          }
          if (!available.length) {
            available = this.getDefaultIdleKeys(merged, { affection, isOath });
          }
        }
        // 2. 否则按区域语义选择
        if (!available.length && STRICT_PRIORITY_ZONES.has(normZone)) {
          // 强语义单主轴：按顺序依次找第一个可用键（每个键誓约态优先其 _ex，绝不让兜底键的 _ex 抢走主语义键）
          for (const k of baseCandidates) {
            const exKey = `${k}_ex`;
            if (isOath && merged[exKey]) {
              available = [exKey];
              break;
            }
            if (merged[k]) {
              available = [k];
              break;
            }
          }
        } else if (!available.length && MULTI_PRIMARY_ZONES[normZone]) {
          // 多主轴轮播：优先在主语义组中收集所有可用键（誓约优先其 _ex），全无再降级到兜底组
          const spec = MULTI_PRIMARY_ZONES[normZone];
          const primaryPool = [];
          for (const k of spec.primary) {
            const exKey = `${k}_ex`;
            if (isOath && merged[exKey]) primaryPool.push(exKey);
            else if (merged[k]) primaryPool.push(k);
          }
          if (primaryPool.length) {
            available = primaryPool;
          } else {
            for (const k of spec.fallback) {
              const exKey = `${k}_ex`;
              if (isOath && merged[exKey]) {
                available = [exKey];
                break;
              }
              if (merged[k]) {
                available = [k];
                break;
              }
            }
          }
        } else if (!available.length) {
          if (isOath) {
            const exPool = baseCandidates
              .map((k) => `${k}_ex`)
              .filter((k) => merged[k]);
            if (exPool.length) available = exPool;
          }
        }
        if (!available.length) {
          available = candidates.filter((k) => merged[k]);
          if (normZone === 'head' || normZone === 'pat') {
            if (isOath && merged.headtouch_ex) available = ['headtouch_ex'];
            else if (isOath && merged.propose && Math.random() < 0.35) available = ['propose'];
            else if (isOath && merged.feeling5 && Math.random() < 0.4) available = ['feeling5'];
            else if (merged.headtouch) available = ['headtouch'];
          } else if (normZone === 'special') {
            if (isOath && merged.touch2_ex) available = ['touch2_ex'];
            else if (merged.touch2) available = ['touch2'];
          }
        }
        if (!available.length) {
          available = Object.keys(merged).filter((k) => k !== 'feeling1');
        }
        if (!available.length) available = Object.keys(merged);

        const voiceKey = strictKey && merged[strictKey]
          ? strictKey
          : this.pickKey(`cn:${targetSkinId}:${normZone}`, available);
        if (voiceKey && merged[voiceKey]) {
          const audioOwnerId = ownerMap[voiceKey] || targetSkinId;
          const link =
            this.findAudioLink(audioOwnerId, voiceKey) ||
            (audioOwnerId !== targetSkinId ? this.findAudioLink(targetSkinId, voiceKey) : '');
          const audioRel = await this.ensureVoiceCached(audioOwnerId, voiceKey, link);
          return {
            ok: true,
            source: audioOwnerId === targetSkinId ? 'cn-official' : 'cn-base-inherited',
            skinId: audioOwnerId,
            voiceKey,
            zoneLabel,
            text: merged[voiceKey],
            en: enMap[voiceKey] || (audioOwnerId === targetSkinId ? skinEntry.en?.[voiceKey] : baseEntry.en?.[voiceKey]) || '',
            audioRel,
          };
        }
      }
    }

    // 2. 第二优先级：内置离线中文表（兜底）
    const builtinEntry = targetSkinId ? this.builtinVoices?.[targetSkinId] : null;
    if (builtinEntry?.voices) {
      const voices = builtinEntry.voices;
      let available = candidates.filter((k) => voices[k]);
      if (normZone === 'head' || normZone === 'pat') {
        if (voices.headtouch) available = ['headtouch'];
      } else if (normZone === 'special') {
        if (voices.touch2) available = ['touch2'];
      }
      if (!available.length) available = Object.keys(voices);

      const voiceKey = this.pickKey(`builtin:${targetSkinId}:${normZone}`, available);
      if (voiceKey && voices[voiceKey]) {
        const v = voices[voiceKey];
        const audioRel = await this.ensureVoiceCached(targetSkinId, voiceKey, v.link);
        return {
          ok: true,
          source: 'builtin',
          skinId: targetSkinId,
          voiceKey,
          zoneLabel,
          text: v.zh || v.en || '',
          en: v.en || '',
          audioRel,
        };
      }
    }

    // 3. 第三优先级：本地索引中的英文原版兜底（同样支持继承 baseSkinId）
    if (targetSkinId && this.voicesSkins) {
      const skinEn = this.voicesSkins[targetSkinId]?.en || {};
      const baseEn = baseSkinId && baseSkinId !== targetSkinId ? this.voicesSkins[baseSkinId]?.en || {} : {};
      const mergedEn = { ...baseEn, ...skinEn };
      let available = candidates.filter((k) => mergedEn[k]);
      if (!available.length) available = Object.keys(mergedEn);

      const voiceKey = this.pickKey(`en:${targetSkinId}:${normZone}`, available);
      if (voiceKey && mergedEn[voiceKey]) {
        const ownerId = skinEn[voiceKey] ? targetSkinId : baseSkinId || targetSkinId;
        const link = this.findAudioLink(ownerId, voiceKey);
        const audioRel = await this.ensureVoiceCached(ownerId, voiceKey, link);
        return {
          ok: true,
          source: 'local-en',
          skinId: ownerId,
          voiceKey,
          zoneLabel,
          text: mergedEn[voiceKey],
          en: mergedEn[voiceKey],
          audioRel,
        };
      }
    }

    // 4. 本地兜底
    const pool = FALLBACK_LINES[normZone] || FALLBACK_LINES.body;
    return {
      ok: true,
      source: 'fallback',
      skinId: targetSkinId || '',
      voiceKey: '',
      zoneLabel,
      text: pool[Math.floor(Math.random() * pool.length)],
      en: '',
      audioRel: '',
    };
  }
}

module.exports = { VoiceService, VOICE_KEY_LABELS, getVoiceKeyLabel };
