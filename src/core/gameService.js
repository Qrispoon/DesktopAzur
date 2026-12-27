/**
 * gameService.js - DesktopAzur 轻游戏养成核心引擎
 * - 舰娘亲密度 (0~100, 誓约后上限 200) & 心情 (0~150)
 * - 全港区共享后宅存粮槽（上限 40,000，消耗 40/分钟 = 2,400/小时，即原版单人消化时长减半）
 * - 6 种原版食物库存与叠加加成（同类最高叠至 24 小时，不同类加算）
 * - 单一货币「物资」& 每日/每周任务（无长期里程碑）
 */

const DORM_SUPPLY_MAX = 40000;
const DORM_CONSUME_PER_MIN = 40; // 2,400 / 小时 (原版 1 人 1,200/小时 的两倍速 -> 时长减半)
const BUFF_MAX_MS = 24 * 3600 * 1000;
const MOOD_MAX = 150;

const FOOD_CATALOG = [
  {
    id: 'oxy_cola',
    name: '酸素可乐',
    rarity: 'N',
    supply: 1000,
    durationText: '25分钟',
    price: 100,
    buffPct: 0,
    buffHours: 0,
    moodGain: 4,
    affectionGain: 0.2,
    icon: 'oxy_cola.png',
    desc: '经典补给饮料，基础存粮。',
  },
  {
    id: 'coolant',
    name: '秘制冷却水',
    rarity: 'N',
    supply: 2000,
    durationText: '50分钟',
    price: 200,
    buffPct: 0,
    buffHours: 0,
    moodGain: 6,
    affectionGain: 0.3,
    icon: 'coolant.png',
    desc: '清凉解暑的港区特调饮品。',
  },
  {
    id: 'torpedo_tempura',
    name: '鱼雷天妇罗',
    rarity: 'R',
    supply: 3000,
    durationText: '1小时15分',
    price: 300,
    buffPct: 0,
    buffHours: 0,
    moodGain: 8,
    affectionGain: 0.5,
    icon: 'torpedo_tempura.png',
    desc: '外酥里嫩，舰娘们最爱的零食。',
  },
  {
    id: 'naval_curry',
    name: '海军咖喱',
    rarity: 'R',
    supply: 5000,
    durationText: '2小时5分',
    price: 500,
    buffPct: 5,
    buffHours: 3,
    moodGain: 10,
    affectionGain: 0.8,
    icon: 'naval_curry.png',
    desc: '亲密获取 +5%（持续 3 小时）。',
  },
  {
    id: 'royal_gourmet',
    name: '皇家料理',
    rarity: 'SR',
    supply: 10000,
    durationText: '4小时10分',
    price: 1000,
    buffPct: 10,
    buffHours: 3,
    moodGain: 14,
    affectionGain: 1.2,
    icon: 'royal_gourmet.png',
    desc: '亲密获取 +10%（持续 3 小时）。',
  },
  {
    id: 'full_course',
    name: '满汉全席',
    rarity: 'SSR',
    supply: 20000,
    durationText: '8小时20分',
    price: 2000,
    buffPct: 20,
    buffHours: 6,
    moodGain: 18,
    affectionGain: 2.0,
    icon: 'full_course.png',
    desc: '亲密获取 +20%（持续 6 小时）。',
  },
];

const FOOD_BY_ID = Object.fromEntries(FOOD_CATALOG.map((f) => [f.id, f]));

const DAILY_TASK_DEFS = [
  {
    id: 'd_login',
    scope: 'daily',
    title: '港区打卡',
    desc: '今日上线与秘书舰报到',
    target: 1,
    rewards: { coins: 120, foods: { oxy_cola: 1 } },
  },
  {
    id: 'd_interact',
    scope: 'daily',
    title: '亲密互动',
    desc: '与秘书舰摸头或触摸互动 5 次',
    target: 5,
    rewards: { coins: 150, foods: {} },
  },
  {
    id: 'd_online',
    scope: 'daily',
    title: '在线陪伴',
    desc: '累计在线陪伴 60 分钟',
    target: 60,
    rewards: { coins: 200, foods: { torpedo_tempura: 1 } },
  },
  {
    id: 'd_focus',
    scope: 'daily',
    title: '专注出击',
    desc: '完成 1 次专注番茄钟',
    target: 1,
    rewards: { coins: 250, foods: { naval_curry: 1 } },
  },
  {
    id: 'd_feed',
    scope: 'daily',
    title: '后宅添粮',
    desc: '今日给后宅添粮 1 次',
    target: 1,
    rewards: { coins: 120, foods: {} },
  },
];

const WEEKLY_TASK_DEFS = [
  {
    id: 'w_focus_min',
    scope: 'weekly',
    title: '本周专注',
    desc: '本周累计完成专注 180 分钟',
    target: 180,
    rewards: { coins: 800, foods: { royal_gourmet: 2 } },
  },
  {
    id: 'w_days',
    scope: 'weekly',
    title: '本周陪伴天数',
    desc: '本周累计上线陪伴 5 天',
    target: 5,
    rewards: { coins: 1000, foods: { full_course: 1 } },
  },
  {
    id: 'w_interact',
    scope: 'weekly',
    title: '本周互动',
    desc: '本周累计与舰娘互动 30 次',
    target: 30,
    rewards: { coins: 500, foods: { naval_curry: 2 } },
  },
];

const lastInteractCooldown = new Map(); // `${shipId}:${zone}` -> ts

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getLocalDateKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function getLocalWeekKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  // Monday as first day of week
  const dayNr = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const firstDayNr = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNr + 3);
  const weekNo = 1 + Math.round((target - firstThursday) / (7 * 86400 * 1000));
  return `${target.getFullYear()}-W${pad2(weekNo)}`;
}

function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function getAffectionTier(affection, isOath = false) {
  const val = Number(affection) || 0;
  if (isOath) {
    return { key: 'oath', label: '誓约', max: 200 };
  }
  if (val < 30) return { key: 'stranger', label: '陌生', max: 100 };
  if (val < 60) return { key: 'friendly', label: '友好', max: 100 };
  if (val < 90) return { key: 'crush', label: '喜欢', max: 100 };
  return { key: 'love', label: '爱', max: 100 };
}

function getMoodTier(mood) {
  const val = Number(mood) || 0;
  if (val >= 120) return { key: 'sparkling', label: '闪耀绝佳', bonusPct: 50 };
  if (val >= 80) return { key: 'happy', label: '愉快惬意', bonusPct: 0 };
  if (val >= 40) return { key: 'calm', label: '平静微倦', bonusPct: 0 };
  return { key: 'sleepy', label: '犯困求贴贴', bonusPct: 0 };
}

function ensureShipStats(ship) {
  if (!ship) return false;
  let changed = false;
  const maxAff = ship.oath ? 200 : 100;
  if (typeof ship.affection !== 'number' || !Number.isFinite(ship.affection)) {
    ship.affection = ship.oath ? 100 : 50;
    changed = true;
  } else {
    let nextAff = clamp(ship.affection, 0, maxAff);
    if (ship.oath && nextAff < 100) nextAff = 100;
    if (nextAff !== ship.affection) {
      ship.affection = nextAff;
      changed = true;
    }
  }
  if (typeof ship.mood !== 'number' || !Number.isFinite(ship.mood)) {
    ship.mood = 100;
    changed = true;
  } else {
    const nextMood = clamp(ship.mood, 0, MOOD_MAX);
    if (nextMood !== ship.mood) {
      ship.mood = nextMood;
      changed = true;
    }
  }
  return changed;
}

function normalizeFoodInventory(inv) {
  const out = {};
  for (const f of FOOD_CATALOG) {
    out[f.id] = Math.max(0, Math.floor(Number(inv?.[f.id]) || 0));
  }
  return out;
}

function ensureGameState(data, nowMs = Date.now()) {
  if (!data || typeof data !== 'object') return false;
  let changed = false;

  if (!data.game || typeof data.game !== 'object') {
    data.game = {
      coins: 600,
      foodInventory: {
        oxy_cola: 2,
        coolant: 0,
        torpedo_tempura: 1,
        naval_curry: 0,
        royal_gourmet: 0,
        full_course: 0,
      },
      dorm: {
        supply: 0,
        buffs: {}, // { [foodId]: remainingMs }
      },
      tasks: {
        dailyDate: '',
        dailyProgress: {},
        dailyClaimed: {},
        weeklyKey: '',
        weeklyDays: [],
        weeklyProgress: {},
        weeklyClaimed: {},
      },
      lastInteractAt: nowMs,
    };
    changed = true;
  }

  const g = data.game;
  if (typeof g.coins !== 'number' || !Number.isFinite(g.coins) || g.coins < 0) {
    g.coins = 600;
    changed = true;
  }
  g.coins = Math.floor(g.coins);

  const normInv = normalizeFoodInventory(g.foodInventory);
  if (!g.foodInventory || JSON.stringify(normInv) !== JSON.stringify(g.foodInventory)) {
    g.foodInventory = normInv;
    changed = true;
  }

  if (!g.dorm || typeof g.dorm !== 'object') {
    g.dorm = { supply: 0, buffs: {} };
    changed = true;
  }
  const nextSupply = clamp(g.dorm.supply || 0, 0, DORM_SUPPLY_MAX);
  if (nextSupply !== g.dorm.supply) {
    g.dorm.supply = nextSupply;
    changed = true;
  }
  if (!g.dorm.buffs || typeof g.dorm.buffs !== 'object') {
    g.dorm.buffs = {};
    changed = true;
  }
  for (const [fid, ms] of Object.entries(g.dorm.buffs)) {
    const cleanMs = clamp(ms, 0, BUFF_MAX_MS);
    if (!FOOD_BY_ID[fid] || FOOD_BY_ID[fid].buffPct <= 0 || cleanMs <= 0) {
      delete g.dorm.buffs[fid];
      changed = true;
    } else if (cleanMs !== ms) {
      g.dorm.buffs[fid] = cleanMs;
      changed = true;
    }
  }

  if (!g.tasks || typeof g.tasks !== 'object') {
    g.tasks = {
      dailyDate: '',
      dailyProgress: {},
      dailyClaimed: {},
      weeklyKey: '',
      weeklyDays: [],
      weeklyProgress: {},
      weeklyClaimed: {},
    };
    changed = true;
  }

  const today = getLocalDateKey(nowMs);
  if (g.tasks.dailyDate !== today) {
    g.tasks.dailyDate = today;
    g.tasks.dailyProgress = { d_login: 1 };
    g.tasks.dailyClaimed = {};
    changed = true;
  } else {
    g.tasks.dailyProgress = g.tasks.dailyProgress || {};
    g.tasks.dailyClaimed = g.tasks.dailyClaimed || {};
    if ((g.tasks.dailyProgress.d_login || 0) < 1) {
      g.tasks.dailyProgress.d_login = 1;
      changed = true;
    }
  }

  const weekKey = getLocalWeekKey(nowMs);
  if (g.tasks.weeklyKey !== weekKey) {
    g.tasks.weeklyKey = weekKey;
    g.tasks.weeklyDays = [today];
    g.tasks.weeklyProgress = { w_days: 1 };
    g.tasks.weeklyClaimed = {};
    changed = true;
  } else {
    g.tasks.weeklyDays = Array.isArray(g.tasks.weeklyDays) ? g.tasks.weeklyDays : [];
    g.tasks.weeklyProgress = g.tasks.weeklyProgress || {};
    g.tasks.weeklyClaimed = g.tasks.weeklyClaimed || {};
    if (!g.tasks.weeklyDays.includes(today)) {
      g.tasks.weeklyDays.push(today);
      changed = true;
    }
    const dayCount = g.tasks.weeklyDays.length;
    if ((g.tasks.weeklyProgress.w_days || 0) !== dayCount) {
      g.tasks.weeklyProgress.w_days = dayCount;
      changed = true;
    }
  }

  if (typeof g.lastInteractAt !== 'number' || !Number.isFinite(g.lastInteractAt)) {
    g.lastInteractAt = nowMs;
    changed = true;
  }

  for (const ship of data.ships || []) {
    if (ensureShipStats(ship)) changed = true;
  }

  return changed;
}

function getActiveFoodBuffPct(game) {
  let total = 0;
  for (const [fid, ms] of Object.entries(game?.dorm?.buffs || {})) {
    if (ms > 0 && FOOD_BY_ID[fid]?.buffPct > 0) {
      total += FOOD_BY_ID[fid].buffPct;
    }
  }
  return total;
}

function addShipAffection(ship, delta) {
  if (!ship || !delta) return { changed: false, prevTier: null, nextTier: null };
  ensureShipStats(ship);
  const prevTier = getAffectionTier(ship.affection, ship.oath);
  const maxAff = ship.oath ? 200 : 100;
  const next = round2(clamp(ship.affection + delta, ship.oath ? 100 : 0, maxAff));
  const changed = next !== ship.affection;
  ship.affection = next;
  const nextTier = getAffectionTier(ship.affection, ship.oath);
  return {
    changed,
    prevTier,
    nextTier,
    leveledUpTier: nextTier.key !== prevTier.key,
  };
}

function addShipMood(ship, delta) {
  if (!ship || !delta) return false;
  ensureShipStats(ship);
  const next = round2(clamp(ship.mood + delta, 0, MOOD_MAX));
  if (next === ship.mood) return false;
  ship.mood = next;
  return true;
}

function bumpTask(game, taskId, delta = 1) {
  const dailyDef = DAILY_TASK_DEFS.find((t) => t.id === taskId);
  if (dailyDef) {
    const cur = Number(game.tasks.dailyProgress[taskId]) || 0;
    const next = Math.min(dailyDef.target, cur + delta);
    if (next !== cur) {
      game.tasks.dailyProgress[taskId] = next;
      return true;
    }
    return false;
  }
  const weeklyDef = WEEKLY_TASK_DEFS.find((t) => t.id === taskId);
  if (weeklyDef) {
    const cur = Number(game.tasks.weeklyProgress[taskId]) || 0;
    const next = Math.min(weeklyDef.target, cur + delta);
    if (next !== cur) {
      game.tasks.weeklyProgress[taskId] = next;
      return true;
    }
    return false;
  }
  return false;
}

function tickOnlineMinute(data, activeShipId, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const g = data.game;
  let changed = bumpTask(g, 'd_online', 1);

  const ship = (data.ships || []).find((s) => s.id === activeShipId) || null;
  if (g.dorm.supply > 0) {
    const consume = Math.min(g.dorm.supply, DORM_CONSUME_PER_MIN);
    g.dorm.supply = Math.max(0, round2(g.dorm.supply - consume));
    changed = true;

    // 扣减食物加成剩余毫秒
    for (const [fid, ms] of Object.entries(g.dorm.buffs)) {
      const nextMs = ms - 60000;
      if (nextMs <= 0) delete g.dorm.buffs[fid];
      else g.dorm.buffs[fid] = nextMs;
    }

    if (ship) {
      if (addShipMood(ship, 2.0)) changed = true;
      const moodTier = getMoodTier(ship.mood);
      const foodBuffPct = getActiveFoodBuffPct(g);
      const gain = 0.18 * (1 + moodTier.bonusPct / 100) * (1 + foodBuffPct / 100);
      if (addShipAffection(ship, gain).changed) changed = true;
    }
  } else if (ship) {
    // 无存粮时基础陪伴仍稳步增加亲密，且绝不扣亲密
    if (addShipAffection(ship, 0.06).changed) changed = true;
    const idleMs = nowMs - (g.lastInteractAt || nowMs);
    if (idleMs > 45 * 60 * 1000 && ship.mood > 35) {
      if (addShipMood(ship, -1.0)) changed = true;
    }
  }

  return changed;
}

function recordInteraction(data, shipId, zone = 'body', nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const g = data.game;
  const ship = (data.ships || []).find((s) => s.id === shipId) || null;
  if (!ship) return { ok: false, changed: false };

  g.lastInteractAt = nowMs;
  const normZone = zone === 'pat' ? 'head' : String(zone || 'body');
  if (normZone === 'special' || normZone === 'drag') {
    return {
      ok: true,
      changed: false,
      affection: ship.affection,
      mood: ship.mood,
      leveledUpTier: false,
    };
  }

  const cdKey = `${shipId}:${normZone}`;
  const lastAt = lastInteractCooldown.get(cdKey) || 0;
  if (nowMs - lastAt < 15000) {
    return {
      ok: true,
      changed: false,
      throttled: true,
      affection: ship.affection,
      mood: ship.mood,
      leveledUpTier: false,
    };
  }
  lastInteractCooldown.set(cdKey, nowMs);

  const isHead = normZone === 'head';
  const moodTier = getMoodTier(ship.mood);
  const foodBuffPct = getActiveFoodBuffPct(g);
  const baseAff = isHead ? 0.5 : 0.2;
  const affGain = baseAff * (1 + moodTier.bonusPct / 100) * (1 + foodBuffPct / 100);
  const moodGain = isHead ? 4 : 2;

  const affRes = addShipAffection(ship, affGain);
  const moodChanged = addShipMood(ship, moodGain);
  const t1 = bumpTask(g, 'd_interact', 1);
  const t2 = bumpTask(g, 'w_interact', 1);

  return {
    ok: true,
    changed: affRes.changed || moodChanged || t1 || t2,
    affection: ship.affection,
    mood: ship.mood,
    affectionGain: round2(affGain),
    moodGain,
    leveledUpTier: affRes.leveledUpTier,
    tier: affRes.nextTier,
  };
}

function buyFood(data, foodId, qty = 1, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const food = FOOD_BY_ID[foodId];
  if (!food) return { ok: false, error: '未知食物' };
  const count = Math.max(1, Math.min(99, Math.floor(Number(qty) || 1)));
  const cost = food.price * count;
  if (data.game.coins < cost) {
    return { ok: false, error: `物资不足（需要 ${cost}，当前 ${data.game.coins}）` };
  }
  data.game.coins -= cost;
  data.game.foodInventory[foodId] = (data.game.foodInventory[foodId] || 0) + count;
  return {
    ok: true,
    food,
    qty: count,
    cost,
    coins: data.game.coins,
    inventoryCount: data.game.foodInventory[foodId],
  };
}

function feedFood(data, shipId, foodId, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const food = FOOD_BY_ID[foodId];
  if (!food) return { ok: false, reason: 'invalid', error: '未知食物' };
  const curCount = data.game.foodInventory[foodId] || 0;
  if (curCount <= 0) {
    return { ok: false, reason: 'empty', error: `${food.name} 库存不足` };
  }
  if (data.game.dorm.supply >= DORM_SUPPLY_MAX) {
    return { ok: false, reason: 'full', error: '存粮已满，等消化一会儿再喂嘛' };
  }

  data.game.foodInventory[foodId] = curCount - 1;
  data.game.dorm.supply = Math.min(DORM_SUPPLY_MAX, data.game.dorm.supply + food.supply);
  if (food.buffPct > 0 && food.buffHours > 0) {
    const prevMs = Number(data.game.dorm.buffs[foodId]) || 0;
    data.game.dorm.buffs[foodId] = Math.min(BUFF_MAX_MS, prevMs + food.buffHours * 3600 * 1000);
  }
  data.game.lastInteractAt = nowMs;

  const ship = (data.ships || []).find((s) => s.id === shipId) || null;
  let affRes = { changed: false, leveledUpTier: false };
  if (ship) {
    addShipMood(ship, food.moodGain);
    affRes = addShipAffection(ship, food.affectionGain);
  }
  bumpTask(data.game, 'd_feed', 1);

  return {
    ok: true,
    food,
    supply: data.game.dorm.supply,
    max: DORM_SUPPLY_MAX,
    inventoryCount: data.game.foodInventory[foodId],
    affection: ship?.affection ?? null,
    mood: ship?.mood ?? null,
    leveledUpTier: affRes.leveledUpTier,
  };
}

function completeFocus(data, shipId, minutes, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const mins = Math.max(1, Math.min(180, Math.round(Number(minutes) || 30)));
  let coins = 80;
  let dropFoodId = 'oxy_cola';
  let moodGain = 8;
  let affGain = 1.0;

  if (mins >= 60) {
    coins = 450;
    dropFoodId = 'royal_gourmet';
    moodGain = 20;
    affGain = 3.0;
  } else if (mins >= 45) {
    coins = 300;
    dropFoodId = 'naval_curry';
    moodGain = 15;
    affGain = 2.2;
  } else if (mins >= 20) {
    coins = 180;
    dropFoodId = 'torpedo_tempura';
    moodGain = 12;
    affGain = 1.5;
  }

  data.game.coins += coins;
  data.game.foodInventory[dropFoodId] = (data.game.foodInventory[dropFoodId] || 0) + 1;
  data.game.lastInteractAt = nowMs;

  const ship = (data.ships || []).find((s) => s.id === shipId) || null;
  if (ship) {
    addShipMood(ship, moodGain);
    const foodBuffPct = getActiveFoodBuffPct(data.game);
    const finalAff = affGain * (1 + foodBuffPct / 100);
    addShipAffection(ship, finalAff);
  }
  bumpTask(data.game, 'd_focus', 1);
  bumpTask(data.game, 'w_focus_min', mins);

  const food = FOOD_BY_ID[dropFoodId];
  return {
    ok: true,
    minutes: mins,
    coins,
    foods: [{ id: dropFoodId, name: food?.name || dropFoodId, icon: food?.icon || '', qty: 1 }],
  };
}

function grantRewards(game, rewards) {
  if (!rewards) return { coins: 0, foods: [] };
  const coins = Math.max(0, Math.floor(Number(rewards.coins) || 0));
  game.coins += coins;
  const foods = [];
  for (const [fid, qty] of Object.entries(rewards.foods || {})) {
    const n = Math.max(0, Math.floor(Number(qty) || 0));
    if (n > 0 && FOOD_BY_ID[fid]) {
      game.foodInventory[fid] = (game.foodInventory[fid] || 0) + n;
      foods.push({ id: fid, name: FOOD_BY_ID[fid].name, icon: FOOD_BY_ID[fid].icon, qty: n });
    }
  }
  return { coins, foods };
}

function claimTask(data, taskId, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const g = data.game;
  const dailyDef = DAILY_TASK_DEFS.find((t) => t.id === taskId);
  if (dailyDef) {
    const prog = Number(g.tasks.dailyProgress[taskId]) || 0;
    if (g.tasks.dailyClaimed[taskId]) return { ok: false, error: '该任务奖励已领取' };
    if (prog < dailyDef.target) return { ok: false, error: '任务尚未完成' };
    g.tasks.dailyClaimed[taskId] = true;
    const reward = grantRewards(g, dailyDef.rewards);
    return { ok: true, taskId, title: dailyDef.title, reward };
  }
  const weeklyDef = WEEKLY_TASK_DEFS.find((t) => t.id === taskId);
  if (weeklyDef) {
    const prog = Number(g.tasks.weeklyProgress[taskId]) || 0;
    if (g.tasks.weeklyClaimed[taskId]) return { ok: false, error: '该任务奖励已领取' };
    if (prog < weeklyDef.target) return { ok: false, error: '任务尚未完成' };
    g.tasks.weeklyClaimed[taskId] = true;
    const reward = grantRewards(g, weeklyDef.rewards);
    return { ok: true, taskId, title: weeklyDef.title, reward };
  }
  return { ok: false, error: '任务不存在' };
}

function claimAllTasks(data, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const g = data.game;
  let totalCoins = 0;
  const foodTotals = {};
  let claimedCount = 0;

  for (const def of DAILY_TASK_DEFS) {
    const prog = Number(g.tasks.dailyProgress[def.id]) || 0;
    if (prog >= def.target && !g.tasks.dailyClaimed[def.id]) {
      g.tasks.dailyClaimed[def.id] = true;
      const r = grantRewards(g, def.rewards);
      totalCoins += r.coins;
      for (const f of r.foods) foodTotals[f.id] = (foodTotals[f.id] || 0) + f.qty;
      claimedCount += 1;
    }
  }
  for (const def of WEEKLY_TASK_DEFS) {
    const prog = Number(g.tasks.weeklyProgress[def.id]) || 0;
    if (prog >= def.target && !g.tasks.weeklyClaimed[def.id]) {
      g.tasks.weeklyClaimed[def.id] = true;
      const r = grantRewards(g, def.rewards);
      totalCoins += r.coins;
      for (const f of r.foods) foodTotals[f.id] = (foodTotals[f.id] || 0) + f.qty;
      claimedCount += 1;
    }
  }

  return {
    ok: true,
    claimedCount,
    coins: totalCoins,
    foods: Object.entries(foodTotals).map(([id, qty]) => ({
      id,
      name: FOOD_BY_ID[id]?.name || id,
      icon: FOOD_BY_ID[id]?.icon || '',
      qty,
    })),
  };
}

function debugAdjust(data, shipId, patch = {}, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const ship = (data.ships || []).find((s) => s.id === shipId) || null;
  if (patch.addCoins) {
    data.game.coins = Math.max(0, Math.floor(data.game.coins + Number(patch.addCoins)));
  }
  if (ship) {
    ensureShipStats(ship);
    if (typeof patch.setAffection === 'number') {
      const maxAff = ship.oath ? 200 : 100;
      ship.affection = clamp(patch.setAffection, ship.oath ? 100 : 0, maxAff);
    } else if (typeof patch.addAffection === 'number') {
      addShipAffection(ship, patch.addAffection);
    }
    if (typeof patch.setMood === 'number') {
      ship.mood = clamp(patch.setMood, 0, MOOD_MAX);
    }
  }
  return {
    ok: true,
    coins: data.game.coins,
    affection: ship?.affection ?? null,
    mood: ship?.mood ?? null,
  };
}

function buildTaskItem(def, progressMap, claimedMap) {
  const progress = Math.min(def.target, Math.max(0, Math.floor(Number(progressMap?.[def.id]) || 0)));
  const claimed = !!claimedMap?.[def.id];
  const claimable = !claimed && progress >= def.target;
  const foods = Object.entries(def.rewards?.foods || {}).map(([id, qty]) => ({
    id,
    name: FOOD_BY_ID[id]?.name || id,
    icon: FOOD_BY_ID[id]?.icon || '',
    qty,
  }));
  return {
    id: def.id,
    scope: def.scope,
    title: def.title,
    desc: def.desc,
    progress,
    target: def.target,
    claimed,
    claimable,
    rewards: {
      coins: def.rewards?.coins || 0,
      foods,
    },
  };
}

function buildPublicGameSummary(data, nowMs = Date.now()) {
  ensureGameState(data, nowMs);
  const g = data.game;
  const supply = Math.round(g.dorm.supply);
  const remainingSec = supply > 0 ? Math.ceil((supply / DORM_CONSUME_PER_MIN) * 60) : 0;
  const activeBuffs = Object.entries(g.dorm.buffs || {})
    .filter(([id, ms]) => ms > 0 && FOOD_BY_ID[id]?.buffPct > 0)
    .map(([id, ms]) => ({
      id,
      name: FOOD_BY_ID[id].name,
      icon: FOOD_BY_ID[id].icon,
      buffPct: FOOD_BY_ID[id].buffPct,
      remainingMs: Math.round(ms),
    }));
  const totalFoodBuffPct = activeBuffs.reduce((sum, b) => sum + b.buffPct, 0);

  const daily = DAILY_TASK_DEFS.map((d) =>
    buildTaskItem(d, g.tasks.dailyProgress, g.tasks.dailyClaimed)
  );
  const weekly = WEEKLY_TASK_DEFS.map((d) =>
    buildTaskItem(d, g.tasks.weeklyProgress, g.tasks.weeklyClaimed)
  );
  const claimableCount = [...daily, ...weekly].filter((t) => t.claimable).length;

  return {
    catalog: FOOD_CATALOG.map((f) => ({ ...f })),
    coins: g.coins,
    foodInventory: { ...g.foodInventory },
    dorm: {
      supply,
      max: DORM_SUPPLY_MAX,
      consumePerMin: DORM_CONSUME_PER_MIN,
      remainingSec,
      activeBuffs,
      totalFoodBuffPct,
    },
    tasks: {
      dailyDate: g.tasks.dailyDate,
      weeklyKey: g.tasks.weeklyKey,
      daily,
      weekly,
      claimableCount,
    },
  };
}

module.exports = {
  DORM_SUPPLY_MAX,
  DORM_CONSUME_PER_MIN,
  BUFF_MAX_MS,
  MOOD_MAX,
  FOOD_CATALOG,
  FOOD_BY_ID,
  DAILY_TASK_DEFS,
  WEEKLY_TASK_DEFS,
  getAffectionTier,
  getMoodTier,
  ensureGameState,
  tickOnlineMinute,
  recordInteraction,
  buyFood,
  feedFood,
  completeFocus,
  claimTask,
  claimAllTasks,
  debugAdjust,
  buildPublicGameSummary,
};
