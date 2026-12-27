/**
 * Live2DAdapter - 1:1 对齐官方 live2d.lua / live2ddrag.lua 的碧蓝 L2D+ 渲染与互动引擎
 * 支持：
 * 1. setOpacityFromMotion + 小写 idle 组修复互斥手臂重叠，初始化 l2d_hx=0
 * 2. 校准 Cubism4 Drawable 模型像素空间到屏幕坐标系的真实投影（过滤画布外不可见碰撞体）
 * 3. 独立规则运行时（this.drags），支持同 draw_able_name 多规则并发
 * 4. 原版事件监听总线（listener_data / ON_ACTION_PLAY / ON_ACTION_DRAG_CLICK / ON_ACTION_CHANGE_IDLE）
 * 5. Cubism 参数混合模式（1=Override, 2=Additive, 3=Multiply）与 paramDirty 精准写入
 * 6. 原版拖拽公式、fixParameterTargetValue、parts_data 吸附、revert 延迟回弹、revert_idle_index 切态重置
 * 7. 全套 action_trigger.type（1/2/3/4/5/6/7/8/9/10/11/12/13/14）与 action_trigger_active
 * 8. offset_circle 旋转拖拽、react_pos_x/y 视线参数联动、Paramring 誓约婚戒、save_parameter 状态持久化
 * 9. 过渡动画保护：切态时优先播放过渡动作，仅更新目标 idle 组，绝不中途打断动画
 * 10. getCheatSheetData() 自动解析彩蛋触发指南
 */
window.Live2DAdapter = class Live2DAdapter {
  static DRAG_TIME_ACTION = 1;
  static DRAG_CLICK_ACTION = 2;
  static DRAG_DOWN_ACTION = 3;
  static DRAG_RELATION_XY = 4;
  static DRAG_RELATION_IDLE = 5;
  static DRAG_CLICK_MANY = 6;
  static DRAG_LISTENER_EVENT = 7;
  static DRAG_DOWN_TOUCH = 8;
  static DRAG_CLICK_PARAMETER = 9;
  static DRAG_ANIMATION_PLAY = 10;
  static DRAG_CLICK_RANGE = 11;
  static DRAG_EXTEND_ACTION_RULE = 12;
  static DRAG_WITH_PARAMETER_MOVE = 13;
  static DRAG_MOVE_DOWN_UP = 14;

  static ON_ACTION_PLAY = 1;
  static ON_ACTION_DRAG_CLICK = 2;
  static ON_ACTION_CHANGE_IDLE = 3;
  static ON_ACTION_PARAMETER = 4;
  static ON_ACTION_DOWN = 5;
  static ON_ACTION_XY_TRIGGER = 6;
  static ON_ACTION_DRAG_TRIGGER = 7;

  static REL_DRAG_X = 101;
  static REL_DRAG_Y = 102;
  static REL_ACTION_INDEX = 103;
  static REL_IDLE = 104;

  constructor(app, stageWidth, stageHeight) {
    this.app = app;
    this.stageWidth = stageWidth;
    this.stageHeight = stageHeight;
    this.container = new PIXI.Container();
    this.model = null;
    this.userScale = 1;
    this.baseScale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.lookAtEnabled = true;
    this.hiddenParts = new Set();
    this.partIds = [];
    this.motionGroups = [];
    this.idleGroup = '';

    // L2D+ 官方独立规则运行时与状态机
    this.interactRules = [];
    this.drags = [];
    this.activeDrags = [];
    this.currentIdleIndex = 0;
    this.enablePlayActions = [];
    this.ignorePlayActions = [];
    this.onStateChange = null;
    this.onLimitTriggered = null;
    this.oathRing = false;
    this.reactPos = { x: 0, y: 0 };
    this.lastPlayedMotionName = '';
    this.defaultParamValues = new Map();
    this.wasActionPlaying = false;
    this.docked = false;
    this.isDragging = false;
    this.musicMode = false;
    this.musicTime = 0;
    this.patEnjoyTimer = 0;
    this.patEnjoyAlpha = 0;
    this._beforeUpdateHandler = null;
    this.headDrawableId = null;
  }

  async load(modelUrl) {
    if (!window.PIXI?.live2d?.Live2DModel) {
      throw new Error('Live2D 运行时未就绪');
    }

    if (window.PIXI?.live2d?.CubismConfig) {
      window.PIXI.live2d.CubismConfig.setOpacityFromMotion = true;
    }

    const model = await window.PIXI.live2d.Live2DModel.from(modelUrl, {
      autoInteract: false,
      autoUpdate: false,
    });

    for (const tex of model.textures || []) {
      window.RendererManager.upgradeTextureQuality(tex?.baseTexture);
    }

    this.model = model;
    model.anchor.set(0.5, 1);

    // 基准比例固定以设计参考尺寸 620x740 计算，确保窗口随缩放扩展时不产生二次缩放
    const naturalW = Math.max(1, model.width);
    const naturalH = Math.max(1, model.height);
    this.baseScale = Math.min((620 * 0.94) / naturalW, (740 * 0.9) / naturalH);

    this.applyTransform();
    this.container.addChild(model);

    this.extractPartsAndMotions();

    const mm = model.internalModel?.motionManager;
    if (this.idleGroup && mm?.groups) {
      mm.groups.idle = this.idleGroup;
    }

    // 初始化 l2d_hx = 0（非和谐模式）
    this.writeCoreParam(model.internalModel?.coreModel, 'l2d_hx', 0, 1);

    if (model.internalModel && typeof model.internalModel.on === 'function') {
      this._beforeUpdateHandler = () => {
        const core = model.internalModel?.coreModel;
        if (!core) return;
        if (this.hiddenParts.size && typeof core.setPartOpacityById === 'function') {
          for (const id of this.hiddenParts) {
            try {
              core.setPartOpacityById(id, 0);
            } catch {}
          }
        }
        this.applyDragParametersToCore(core);
        if (this.hasOathRingParam()) {
          this.writeCoreParam(core, 'Paramring', this.oathRing ? 1 : 0, 1);
        }
        this.applyMicroOverlays(core);
      };
      model.internalModel.on('beforeModelUpdate', this._beforeUpdateHandler);
    }

    // 记录模型初始参数快照，用于在动作播完回 idle 时清理残留参数（防止部件被永久卡死隐藏）
    this.defaultParamValues = new Map();
    const core = model.internalModel?.coreModel;
    if (core) {
      const ids = Array.isArray(core._parameterIds) ? core._parameterIds : [];
      if (ids.length && typeof core.getParameterValueById === 'function') {
        for (const id of ids) {
          try {
            this.defaultParamValues.set(id, Number(core.getParameterValueById(id)) || 0);
          } catch {}
        }
      }
    }

    if (this.idleGroup) {
      this.playIdle();
      try {
        model.update(16);
      } catch {}
    }

    // 预解析头部 Drawable ID，避免气泡定位时反复全量扫描
    this.headDrawableId = null;
    try {
      const ids = model.internalModel?.getDrawableIDs?.() || [];
      this.headDrawableId =
        ids.find((id) => /^touchhead/i.test(id)) ||
        ids.find((id) => /hit.*head/i.test(id)) ||
        ids.find((id) => /(head|face)/i.test(id) && !/(bg|back|shadow)/i.test(id)) ||
        null;
    } catch {}
  }

  writeCoreParam(core, paramId, value, mode = 1) {
    if (!core || !this.isValidParam(paramId)) return;
    try {
      if (mode === 2 && typeof core.addParameterValueById === 'function') {
        core.addParameterValueById(paramId, value);
      } else if (mode === 3 && typeof core.multiplyParameterValueById === 'function') {
        core.multiplyParameterValueById(paramId, value);
      } else if (typeof core.setParameterValueById === 'function') {
        core.setParameterValueById(paramId, value);
      }
    } catch {}
  }

  applyDragParametersToCore(core) {
    if (!this.drags.length) return;
    for (const drag of this.drags) {
      if (drag.parameterName && (drag.paramDirty || Math.abs(drag.value - drag.startValue) > 1e-4)) {
        this.writeCoreParam(core, drag.parameterName, drag.value, drag.mode);
      }
      for (const rel of drag.relationStates) {
        if (rel.enable && rel.data?.name) {
          const rMode = Number(rel.data.mode) || drag.mode || 1;
          this.writeCoreParam(core, rel.data.name, rel.value, rMode);
        }
      }
    }
  }

  createDragState(rule) {
    const startVal = Number(rule.start_value) || 0;
    const rawRange = Array.isArray(rule.range) && rule.range.length >= 2 ? rule.range : [0, 0];
    const range = [Number(rawRange[0]) || 0, Number(rawRange[1]) || 0];
    const at = rule.action_trigger && typeof rule.action_trigger === 'object' ? rule.action_trigger : {};
    const ata = rule.action_trigger_active && typeof rule.action_trigger_active === 'object' ? rule.action_trigger_active : {};
    const rc = rule.react_condition && typeof rule.react_condition === 'object' ? rule.react_condition : {};
    const relParam = rule.relation_parameter && typeof rule.relation_parameter === 'object' ? rule.relation_parameter : {};
    const listenerData = rule.listener_data && typeof rule.listener_data === 'object' ? rule.listener_data : null;

    let revertIdleIndex = false;
    if (Array.isArray(rule.revert_idle_index) && rule.revert_idle_index.length > 0) {
      revertIdleIndex = rule.revert_idle_index.map((x) => Number(x));
    } else if (rule.revert_idle_index !== '' && rule.revert_idle_index !== undefined && rule.revert_idle_index !== null) {
      const n = Number(rule.revert_idle_index);
      if (Number.isFinite(n) && n === 1) revertIdleIndex = true;
    }

    const relList = Array.isArray(relParam.list) ? relParam.list : [];
    const relationStates = relList
      .filter((it) => it && it.name)
      .map((it) => ({
        data: it,
        value: Number(it.start ?? startVal) || 0,
        target: Number(it.start ?? startVal) || 0,
        enable: false,
        countStartAt: 0,
      }));

    return {
      id: rule.id || 0,
      rule,
      drawAbleName: rule.draw_able_name || '',
      parameterName: this.isValidParam(rule.parameter) ? String(rule.parameter) : '',
      mode: Number(rule.mode) > 0 ? Number(rule.mode) : 1,
      startValue: startVal,
      range,
      rangeAbs: rule.range_abs === 1,
      dragDirect: Number(rule.drag_direct) || 0,
      offsetX: Number(rule.offset_x) || 0,
      offsetY: Number(rule.offset_y) || 0,
      offsetCirclePos: Array.isArray(rule.offset_circle?.pos) ? rule.offset_circle.pos : null,
      offsetCircleStart: Number(rule.offset_circle?.start) || 0,
      reactPosX: Number(rule.react_pos_x) || 0,
      reactPosY: Number(rule.react_pos_y) || 0,
      saveParameter:
        rule.save_parameter !== undefined && rule.save_parameter !== '' && rule.save_parameter !== null
          ? Number(rule.save_parameter)
          : 0,
      smooth: (Number(rule.smooth) || 0) / 1000,
      smoothRevert: (Number(rule.revert_smooth) || 0) / 1000,
      revert: Number(rule.revert ?? -1),
      ignoreAction: rule.ignore_action === 1,
      ignoreReact: rule.ignore_react === 1,
      partsData: rule.parts_data && typeof rule.parts_data === 'object' ? rule.parts_data : null,
      actionTrigger: at,
      actionTriggerActive: ata,
      relationParameter: relParam,
      listenerData,
      limitTime: Number(rule.limit_time) > 0 ? Number(rule.limit_time) : 0,
      revertIdleIndex,
      revertActionIndex: rule.revert_action_index === 1,
      idleOn: Array.isArray(rc.idle_on) ? rc.idle_on.map(Number) : [],
      idleOff: Array.isArray(rc.idle_off) ? rc.idle_off.map(Number) : [],

      // 运行时状态
      active: false,
      value: startVal,
      target: startVal,
      offsetDragX: startVal,
      offsetDragY: startVal,
      offsetDragTargetX: startVal,
      offsetDragTargetY: startVal,
      paramDirty: false,
      actionListIndex: 0,
      nextTriggerUntil: 0,
      triggerActionTime: 0,
      parameterToStart: 0,
      downAt: 0,
      downX: 0,
      downY: 0,
      relationStates,
      extendActionFlag: at.type === Live2DAdapter.DRAG_EXTEND_ACTION_RULE,
      animationPlayApply: false,
      parameterMoveTrigger: false,
      moveCheckAcc: 0,
      parameterMove: null,
      lastParameterMove: null,
      dragMoveUp: false,
    };
  }

  setInteractRules(rules = []) {
    this.interactRules = Array.isArray(rules) ? rules : [];
    this.drags = this.interactRules.map((r) => this.createDragState(r));
    this.activeDrags = [];
    this.currentIdleIndex = 0;
    this.enablePlayActions = [];
    this.ignorePlayActions = [];
    this.onStateChange?.();
  }

  extractPartsAndMotions() {
    this.partIds = [];
    this.motionGroups = [];
    this.idleGroup = '';
    const internal = this.model?.internalModel;
    if (!internal) return;

    const core = internal.coreModel;
    if (core && Array.isArray(core._partIds)) {
      this.partIds = core._partIds.slice();
    } else if (core && typeof core.getPartCount === 'function' && typeof core.getPartId === 'function') {
      const count = core.getPartCount();
      for (let i = 0; i < count; i++) this.partIds.push(core.getPartId(i));
    }

    const defs = internal.motionManager?.definitions || {};
    const groupNames = Object.keys(defs).filter((g) => Array.isArray(defs[g]) && defs[g].length > 0);
    this.idleGroup =
      groupNames.find((g) => /^idle$/i.test(g)) ||
      groupNames.find((g) => g.toLowerCase().includes('idle')) ||
      '';

    for (const [group, items] of Object.entries(defs)) {
      if (!Array.isArray(items) || !items.length) continue;
      items.forEach((item, idx) => {
        const fileName = item?.File || item?.file || `${group}_${idx}`;
        const clean = String(fileName).split('/').pop().replace(/\.motion3\.json$/i, '');
        this.motionGroups.push({
          group,
          index: idx,
          name: clean,
          label: clean,
        });
      });
    }
  }

  isIdleGroupName(name) {
    return /^idle\d*$/i.test(String(name || ''));
  }

  isActionPlaying() {
    const mm = this.model?.internalModel?.motionManager;
    if (!mm) return false;
    const reservedGroup = mm.state?.reservedGroup || '';
    if (reservedGroup && !this.isIdleGroupName(reservedGroup)) {
      return true;
    }
    const group = mm.state?.currentGroup || '';
    if (!group || this.isIdleGroupName(group)) return false;
    if (typeof mm.isFinished === 'function') {
      return !mm.isFinished();
    }
    return !!mm.playing;
  }

  resolveIdleMotion(idleIdx = 0) {
    const idx = Math.max(0, Number(idleIdx) || 0);
    if (idx === 0) {
      const hit =
        this.motionGroups.find((m) => /^idle0?$/i.test(m.group)) ||
        this.motionGroups.find((m) => /^idle0?$/i.test(m.name));
      if (hit) return hit;
      return this.idleGroup ? { group: this.idleGroup, index: 0, name: 'idle' } : null;
    }

    const targetNames = [`idle${idx}`, `idle_0${idx}`, `idle_${idx}`];
    for (const t of targetNames) {
      const hit =
        this.motionGroups.find((m) => m.group.toLowerCase() === t) ||
        this.motionGroups.find((m) => m.name.toLowerCase() === t);
      if (hit) return hit;
    }

    if (this.idleGroup) {
      const idleItems = this.motionGroups.filter((m) => m.group === this.idleGroup);
      if (idleItems[idx]) return idleItems[idx];
    }
    return this.idleGroup ? { group: this.idleGroup, index: 0, name: this.idleGroup } : null;
  }

  setIdleIndex(idleIdx = 0, { playImmediately = false } = {}) {
    const nextIdx = Math.max(0, Number(idleIdx) || 0);
    const changed = this.currentIdleIndex !== nextIdx;
    this.currentIdleIndex = nextIdx;
    const target = this.resolveIdleMotion(nextIdx);
    const mm = this.model?.internalModel?.motionManager;
    if (target && mm?.groups) {
      mm.groups.idle = target.group;
    }
    if (changed) {
      // 修正 revert_idle_index 语义：切态时重置标记为 revertIdleIndex 的 drag 参数
      for (const drag of this.drags) {
        const shouldReset =
          drag.revertIdleIndex === true ||
          (Array.isArray(drag.revertIdleIndex) && drag.revertIdleIndex.includes(nextIdx));
        if (shouldReset) {
          drag.target = drag.startValue;
          drag.offsetDragX = drag.startValue;
          drag.offsetDragY = drag.startValue;
          drag.offsetDragTargetX = drag.startValue;
          drag.offsetDragTargetY = drag.startValue;
          drag.paramDirty = true;
        }
      }
      this.emitListenerEvent(Live2DAdapter.ON_ACTION_CHANGE_IDLE, {
        idle: nextIdx,
        idle_change: true,
      });
    }
    if (playImmediately && target) {
      this.playMotion(target.group, target.index, true);
    }
  }

  playIdle() {
    if (!this.model) return;
    const target = this.resolveIdleMotion(this.currentIdleIndex);
    if (!target) return;
    const forcePriority = window.PIXI?.live2d?.MotionPriority?.FORCE ?? 3;
    try {
      this.model.motion(target.group, target.index, forcePriority);
    } catch {}
  }

  applyTransform() {
    if (!this.model) return;
    const s = this.baseScale * this.userScale;
    this.model.scale.set(s, s);
    this.model.position.set(
      this.stageWidth / 2 + this.offsetX,
      this.stageHeight - 10 + this.offsetY
    );
  }

  setScale(scale) {
    this.userScale = scale;
    this.applyTransform();
  }

  setStageSize(width, height) {
    this.stageWidth = width;
    this.stageHeight = height;
    this.applyTransform();
  }

  setOffset(ox, oy) {
    this.offsetX = ox;
    this.offsetY = oy;
    this.applyTransform();
  }

  lookAt(clientX, clientY) {
    if (!this.model) return;
    if (this.lookAtEnabled) {
      try {
        this.model.focus(clientX, clientY);
      } catch {}
    }
    const b = this.getBounds();
    const cx = b && b.width > 0 ? b.x + b.width / 2 : this.stageWidth / 2;
    const cy = b && b.height > 0 ? b.y + b.height / 2 : this.stageHeight / 2;
    const halfW = Math.max(120, (b?.width || this.stageWidth) / 2);
    const halfH = Math.max(120, (b?.height || this.stageHeight) / 2);
    this.reactPos = {
      x: Math.max(-1, Math.min(1, (clientX - cx) / halfW)),
      y: Math.max(-1, Math.min(1, -(clientY - cy) / halfH)),
    };
  }

  hasOathRingParam() {
    const core = this.model?.internalModel?.coreModel;
    if (!core) return false;
    if (Array.isArray(core._parameterIds)) {
      return core._parameterIds.includes('Paramring');
    }
    if (typeof core.getParameterIndex === 'function') {
      try {
        return core.getParameterIndex('Paramring') >= 0;
      } catch {}
    }
    return false;
  }

  setOathRing(enabled) {
    this.oathRing = !!enabled;
    const core = this.model?.internalModel?.coreModel;
    if (core && this.hasOathRingParam()) {
      this.writeCoreParam(core, 'Paramring', this.oathRing ? 1 : 0, 1);
    }
  }

  getCurrentMotionProgress() {
    const mm = this.model?.internalModel?.motionManager;
    const qm = mm?.queueManager;
    const group = mm?.state?.currentGroup || '';
    let name = this.lastPlayedMotionName || group || '';
    if (this.isIdleGroupName(group)) {
      name = this.currentIdleIndex > 0 ? `idle${this.currentIdleIndex}` : 'idle';
    }
    let normalizedTime = 0;
    if (qm && Array.isArray(qm._motions) && qm._motions.length) {
      for (let i = qm._motions.length - 1; i >= 0; i--) {
        const entry = qm._motions[i];
        if (!entry || entry.isFinished?.()) continue;
        const motion = entry._motion;
        if (!motion) continue;
        const loopDur = typeof motion.getLoopDuration === 'function' ? motion.getLoopDuration() : -1;
        const baseDur = typeof motion.getDuration === 'function' ? motion.getDuration() : -1;
        const dur = loopDur > 0 ? loopDur : baseDur > 0 ? baseDur : 0;
        const userTime = Number(qm._userTimeSeconds) || 0;
        const startTime = typeof entry.getStartTime === 'function' ? entry.getStartTime() : -1;
        if (dur > 0 && startTime >= 0) {
          const elapsed = Math.max(0, userTime - startTime);
          normalizedTime = motion.isLoop?.() ? (elapsed % dur) / dur : Math.min(1, elapsed / dur);
        }
        break;
      }
    }
    return { name, group, normalizedTime };
  }

  playMotion(group, index = 0, force = false) {
    if (!this.model) return;
    const isIdle = !force && this.idleGroup && group === this.idleGroup;
    const priority = isIdle
      ? (window.PIXI?.live2d?.MotionPriority?.IDLE ?? 1)
      : (window.PIXI?.live2d?.MotionPriority?.FORCE ?? 3);
    const matched = this.motionGroups.find((m) => m.group === group && m.index === index);
    this.lastPlayedMotionName = matched?.name || group || '';
    try {
      this.model.motion(group, index, priority);
    } catch {}
  }

  playMotionByName(name) {
    if (!name || !this.motionGroups.length) return '';
    const lower = String(name).toLowerCase();
    const idleMatch = lower.match(/^idle(\d*)$/);
    if (idleMatch) {
      const idx = idleMatch[1] ? Number(idleMatch[1]) : 0;
      this.setIdleIndex(idx, { playImmediately: true });
      this.lastPlayedMotionName = idx > 0 ? `idle${idx}` : 'idle';
      return this.lastPlayedMotionName;
    }
    const hit =
      this.motionGroups.find((m) => m.name.toLowerCase() === lower || m.group.toLowerCase() === lower) ||
      this.motionGroups.find((m) => m.name.toLowerCase().includes(lower) || m.group.toLowerCase().includes(lower));
    if (hit) {
      this.playMotion(hit.group, hit.index, true);
      this.lastPlayedMotionName = hit.name || hit.group;
      return this.lastPlayedMotionName;
    }
    return '';
  }

  playInteraction(zone) {
    if (!this.model || !this.motionGroups.length) return '';
    const isStandardZone = ['head', 'pat', 'special', 'drag', 'body'].includes(zone);
    if (typeof zone === 'string' && !isStandardZone) {
      const played = this.playMotionByName(zone);
      if (played) {
        this.emitListenerEvent(Live2DAdapter.ON_ACTION_PLAY, { action: played });
        return played;
      }
    }

    const nonIdle = this.motionGroups.filter((m) => !this.isIdleGroupName(m.group));
    const norm = (m) => `${m.group} ${m.name}`.toLowerCase();
    let matched = [];

    if (zone === 'head' || zone === 'pat') {
      matched = nonIdle.filter((m) => /(^|[\s_])touch_head([\s_]|$)/i.test(norm(m)));
      if (!matched.length) {
        matched = nonIdle.filter((m) => {
          const s = norm(m);
          return (s.includes('head') || s.includes('pat')) && !s.includes('special') && !s.includes('body') && !s.includes('drag');
        });
      }
    } else if (zone === 'special') {
      matched = nonIdle.filter((m) => /(^|[\s_])touch_special([\s_]|$)/i.test(norm(m)));
      if (!matched.length) {
        matched = nonIdle.filter((m) => norm(m).includes('special'));
      }
    } else if (zone === 'drag') {
      matched = nonIdle.filter((m) => /(^|[\s_])(touch_drag\d*|main_?[123])([\s_]|$)/i.test(norm(m)));
    } else {
      // body：严禁用宽泛的 'touch' 去匹配到 touch_special / touch_head / touch_drag！
      matched = nonIdle.filter((m) => /(^|[\s_])(touch_body|main_?[123]|tap)([\s_]|$)/i.test(norm(m)));
      if (!matched.length) {
        matched = nonIdle.filter((m) => {
          const s = norm(m);
          return s.includes('body') && !s.includes('special') && !s.includes('head');
        });
      }
    }

    const pool = matched.length ? matched : nonIdle.length ? nonIdle : this.motionGroups;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const actionName = pick.name || pick.group;
    this.playMotion(pick.group, pick.index, true);
    // 原版 live2d.lua: 播放标准 touch_head/body/special 动作后广播真实动作名给 listener_data
    this.emitListenerEvent(Live2DAdapter.ON_ACTION_PLAY, { action: actionName });
    return actionName;
  }

  fixParameterTargetValue(val, range, rangeAbs, dragDirect) {
    let v = Number(val) || 0;
    if (v < 0 && dragDirect === 1) v = 0;
    else if (v > 0 && dragDirect === 2) v = 0;
    if (rangeAbs) v = Math.abs(v);
    const min = Array.isArray(range) && range.length >= 2 ? Number(range[0]) : v;
    const max = Array.isArray(range) && range.length >= 2 ? Number(range[1]) : v;
    if (v < min) v = min;
    else if (v > max) v = max;
    return v;
  }

  readParamValue(paramId) {
    if (!paramId) return 0;
    const owner = this.drags.find((d) => d.parameterName === paramId && d.paramDirty);
    if (owner) return owner.value;
    try {
      const core = this.model?.internalModel?.coreModel;
      if (core && typeof core.getParameterValueById === 'function') {
        return Number(core.getParameterValueById(paramId)) || 0;
      }
    } catch {}
    const anyDrag = this.drags.find((d) => d.parameterName === paramId);
    return anyDrag ? anyDrag.value : 0;
  }

  /**
   * 原版事件监听总线 (onListenerHandle + listener_data)
   */
  emitListenerEvent(eventType, payload = {}) {
    if (!this.drags.length) return;
    let checkName = null;
    if (eventType === Live2DAdapter.ON_ACTION_PLAY) checkName = payload.action;
    else if (eventType === Live2DAdapter.ON_ACTION_DRAG_CLICK) checkName = payload.draw_able_name;
    else if (eventType === Live2DAdapter.ON_ACTION_CHANGE_IDLE) checkName = payload.idle;

    const now = performance.now();
    for (const drag of this.drags) {
      // onListenerTrigger: click_cd 冷却
      if (eventType === Live2DAdapter.ON_ACTION_DRAG_CLICK) {
        const cdList = drag.actionTrigger?.click_cd;
        if (Array.isArray(cdList) && cdList.includes(payload.draw_able_name)) {
          drag.nextTriggerUntil = now + (drag.limitTime || 0.2) * 1000;
        }
      } else if (eventType === Live2DAdapter.ON_ACTION_PLAY) {
        if (drag.limitTime > 0 && drag.actionTrigger?.type !== Live2DAdapter.DRAG_LISTENER_EVENT) {
          drag.nextTriggerUntil = now + Math.min(drag.limitTime, 0.2) * 1000;
        }
      }

      const ld = drag.listenerData;
      if (!ld || Number(ld.type) !== eventType) continue;

      let changed = false;
      if (Array.isArray(ld.change) && checkName !== null && checkName !== undefined) {
        for (const row of ld.change) {
          if (!Array.isArray(row) || row.length < 3) continue;
          const [op, matchList, deltaOrVal, nextListIdx] = row;
          if (!Array.isArray(matchList)) continue;
          const matched = matchList.some((m) => String(m).toLowerCase() === String(checkName).toLowerCase());
          if (!matched) continue;

          let nextVal = null;
          if (op === 1) nextVal = drag.target + Number(deltaOrVal);
          else if (op === 2) nextVal = Number(deltaOrVal);

          if (nextVal !== null && Number.isFinite(nextVal)) {
            drag.target = this.fixParameterTargetValue(nextVal, drag.range, drag.rangeAbs, drag.dragDirect);
            drag.paramDirty = true;
            changed = true;
          }
          if (Number(nextListIdx) > 0) {
            drag.actionListIndex = Number(nextListIdx) - 1;
            changed = true;
          }
        }
      }

      if (changed && Array.isArray(ld.apply) && ld.apply.length >= 2 && ld.apply[0] === 1) {
        const ranges = ld.apply[1];
        if (Array.isArray(ranges)) {
          let targetIdle = null;
          for (const seg of ranges) {
            if (Array.isArray(seg) && seg.length >= 3 && seg[0] <= drag.target && drag.target < seg[1]) {
              targetIdle = Number(seg[2]);
            }
          }
          if (targetIdle !== null && targetIdle !== this.currentIdleIndex) {
            this.applyActiveData(drag.actionTriggerActive, targetIdle, !this.isActionPlaying());
          }
        }
      }
    }
  }

  /**
   * 校准 Cubism4 Drawable 顶点模型像素空间到屏幕坐标系的投影矩形
   * 自动过滤被动画移出当前画布外、与舞台完全无交集的碰撞体
   */
  getDrawableScreenRect(drawableName) {
    const internal = this.model?.internalModel;
    const core = internal?.coreModel;
    if (!internal || !core || !drawableName) return null;

    let idx = -1;
    try {
      idx =
        typeof internal.getDrawableIndex === 'function'
          ? internal.getDrawableIndex(drawableName)
          : core.getDrawableIndex?.(drawableName);
    } catch {
      return null;
    }
    if (idx == null || idx < 0) return null;

    let verts = null;
    try {
      if (typeof internal.getDrawableVertices === 'function') {
        verts = internal.getDrawableVertices(idx);
      } else if (typeof core.getDrawableVertexPositions === 'function') {
        const raw = core.getDrawableVertexPositions(idx);
        const ppu = internal.pixelsPerUnit || 1;
        const halfW = (internal.originalWidth || 0) / 2;
        const halfH = (internal.originalHeight || 0) / 2;
        if (raw && raw.length >= 2) {
          verts = new Float32Array(raw.length);
          for (let i = 0; i < raw.length; i += 2) {
            verts[i] = raw[i] * ppu + halfW;
            verts[i + 1] = -raw[i + 1] * ppu + halfH;
          }
        }
      }
    } catch {
      return null;
    }
    if (!verts || verts.length < 2) return null;

    if (typeof this.model._recursivePostUpdateTransform === 'function') {
      try {
        this.model._recursivePostUpdateTransform();
      } catch {}
    }

    const localMat = internal.localTransform;
    const worldMat = this.model.worldTransform;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < verts.length; i += 2) {
      let x = verts[i];
      let y = verts[i + 1];
      if (localMat) {
        const lx = localMat.a * x + localMat.c * y + localMat.tx;
        const ly = localMat.b * x + localMat.d * y + localMat.ty;
        x = lx;
        y = ly;
      }
      if (worldMat) {
        const wx = worldMat.a * x + worldMat.c * y + worldMat.tx;
        const wy = worldMat.b * x + worldMat.d * y + worldMat.ty;
        x = wx;
        y = wy;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;

    if (
      this.stageWidth > 0 &&
      this.stageHeight > 0 &&
      (maxX <= 0 || minX >= this.stageWidth || maxY <= 0 || minY >= this.stageHeight)
    ) {
      return null;
    }

    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  hitTestDrawable(drawableName, clientX, clientY) {
    const r = this.getDrawableScreenRect(drawableName);
    if (!r) return false;
    return clientX >= r.x && clientX <= r.x + r.width && clientY >= r.y && clientY <= r.y + r.height;
  }

  isValidParam(paramId) {
    return Boolean(paramId && !/^empty\d*$/i.test(String(paramId)));
  }

  getRuleActionNames(rule) {
    const out = [];
    const at = rule?.action_trigger;
    if (!at || typeof at !== 'object') return out;
    if (typeof at.action === 'string' && at.action) out.push(at.action);
    else if (Array.isArray(at.action)) out.push(...at.action.filter(Boolean));
    if (Array.isArray(at.action_list)) {
      for (const item of at.action_list) {
        if (item?.action) out.push(item.action);
      }
    }
    return out;
  }

  isActionAllowed(actionName) {
    if (!actionName) return false;
    const lower = String(actionName).toLowerCase();
    if (lower === 'idle') return true;

    // 检查 type 12 (DRAG_EXTEND_ACTION_RULE) 扩展规则
    for (const drag of this.drags) {
      if (!drag.extendActionFlag) continue;
      const num = drag.actionTrigger?.num;
      if (!Array.isArray(num) || num.length < 2) continue;
      const paramName = drag.actionTrigger?.parameter || drag.parameterName;
      const val = this.readParamValue(paramName);
      if (num[0] < val && val <= num[1]) {
        const ign = drag.actionTriggerActive?.ignore;
        const ena = drag.actionTriggerActive?.enable;
        if (Array.isArray(ign) && ign.some((x) => String(x).toLowerCase() === lower)) return false;
        if (Array.isArray(ena) && ena.some((x) => String(x).toLowerCase() === lower)) return true;
      }
    }

    if (this.enablePlayActions.length > 0 && !this.enablePlayActions.includes(lower)) {
      return false;
    }
    if (this.ignorePlayActions.length > 0 && this.ignorePlayActions.includes(lower)) {
      return false;
    }
    return true;
  }

  isDragActiveInCurrentState(drag) {
    if (!drag) return false;
    if (drag.idleOn.length > 0 && !drag.idleOn.includes(this.currentIdleIndex)) return false;
    if (drag.idleOff.length > 0 && drag.idleOff.includes(this.currentIdleIndex)) return false;

    const actions = this.getRuleActionNames(drag.rule).map((s) => s.toLowerCase());
    if (!actions.length) return true;
    return actions.some((a) => this.isActionAllowed(a));
  }

  isRuleActive(rule) {
    const drag = this.drags.find((d) => d.rule === rule);
    if (drag) return this.isDragActiveInCurrentState(drag);
    return true;
  }

  isDraggableRule(ruleOrDrag) {
    const drag = ruleOrDrag?.rule ? ruleOrDrag : this.drags.find((d) => d.rule === ruleOrDrag) || null;
    const rule = drag ? drag.rule : ruleOrDrag;
    if (!rule) return false;
    if (Number(rule.offset_x) !== 0 || Number(rule.offset_y) !== 0) return true;
    if (Array.isArray(rule.offset_circle?.pos)) return true;
    const at = rule.action_trigger && typeof rule.action_trigger === 'object' ? rule.action_trigger : null;
    const hasParam = this.isValidParam(rule.parameter);
    if (!at && hasParam) return true;
    if (
      at?.type === Live2DAdapter.DRAG_TIME_ACTION ||
      at?.type === Live2DAdapter.DRAG_RELATION_XY ||
      at?.type === Live2DAdapter.DRAG_DOWN_TOUCH ||
      at?.type === Live2DAdapter.DRAG_MOVE_DOWN_UP
    ) {
      return true;
    }
    if (
      Array.isArray(rule.relation_parameter?.list) &&
      rule.relation_parameter.list.some((r) => r?.type === Live2DAdapter.REL_DRAG_X || r?.type === Live2DAdapter.REL_DRAG_Y)
    ) {
      return true;
    }
    return false;
  }

  describeDrag(drag) {
    const rule = drag.rule;
    const at = drag.actionTrigger || {};
    const acts = this.getRuleActionNames(rule);
    const activeIdle = drag.actionTriggerActive?.idle;
    const hasIdleSwitch = activeIdle !== undefined && activeIdle !== '' && activeIdle !== null;
    const isDrag = this.isDraggableRule(drag);
    const isSnap = Boolean(drag.partsData?.parts?.length);

    if (at.type === Live2DAdapter.DRAG_LISTENER_EVENT) {
      const maxVal = drag.range[1] || 0;
      const curVal = Math.round(drag.target);
      return {
        kind: 'l2d-limit',
        detail: maxVal > 0 ? `📡 计数 ${curVal}/${maxVal}` : '📡 计数监听',
      };
    }
    if (at.type === Live2DAdapter.DRAG_DOWN_ACTION) {
      return { kind: 'l2d-limit', detail: `⏱ 长按 ${at.time || 0.5}s` };
    }
    if (at.type === Live2DAdapter.DRAG_DOWN_TOUCH) {
      return { kind: 'l2d-limit', detail: '⏱ 按住蓄力' };
    }
    if (at.type === Live2DAdapter.DRAG_ANIMATION_PLAY) {
      return { kind: 'l2d-limit', detail: `🎬 动作 ${Math.round((Number(at.trigger_rate) || 0) * 100)}% 触发` };
    }
    if (at.type === Live2DAdapter.DRAG_WITH_PARAMETER_MOVE) {
      return { kind: 'l2d-drag', detail: '🔗 参数联动' };
    }
    if (at.type === Live2DAdapter.DRAG_MOVE_DOWN_UP) {
      return { kind: 'l2d-drag', detail: '↕ 拖至区间触发' };
    }
    if (drag.offsetCirclePos) {
      return { kind: 'l2d-drag', detail: '🎡 旋转拖拽' };
    }
    if (hasIdleSwitch) {
      const lbl = Array.isArray(activeIdle) ? activeIdle.join('/') : activeIdle;
      return { kind: 'l2d-idle', detail: `🎭 切态 #${lbl}` };
    }
    if (isDrag) {
      const dirIcon = drag.dragDirect === 1 ? '↕' : drag.dragDirect === 2 ? '✥' : '↔';
      const tags = [];
      if (drag.relationStates.length) tags.push('联动');
      if (isSnap) tags.push('吸附');
      return {
        kind: 'l2d-drag',
        detail: `${dirIcon} 拖拽${tags.length ? '·' + tags.join('·') : ''}`,
      };
    }
    if (at.circle) return { kind: 'l2d-rule', detail: '🔄 点击切换' };
    if (at.type === Live2DAdapter.DRAG_CLICK_MANY) return { kind: 'l2d-rule', detail: '🔁 多段点击' };
    if (acts.length) return { kind: 'l2d-rule', detail: `👆 ${acts[0]}` };
    return { kind: 'l2d-rule', detail: '👆 互动' };
  }

  getHitZonesOverlay() {
    if (!this.model) return [];
    const zones = [];
    const byDrawable = new Map();
    const actionPlaying = this.isActionPlaying();
    const now = performance.now();

    for (const drag of this.drags) {
      if (!drag.drawAbleName || !this.isDragActiveInCurrentState(drag)) continue;
      // 不可触发时撤下对应触摸区（冷却中 / 动画锁死且非可打断规则 / 参数条件不满足）
      if (now < drag.nextTriggerUntil) continue;
      const at = drag.actionTrigger || {};
      if (actionPlaying && !drag.active && at.focus !== 1) continue;
      if (at.type === Live2DAdapter.DRAG_CLICK_PARAMETER) {
        const curVal = this.readParamValue(at.parameter || drag.parameterName);
        if (Math.abs((Number(at.num) || 0) - curVal) > 0.05) continue;
      } else if (at.type === Live2DAdapter.DRAG_CLICK_RANGE && Array.isArray(at.num) && at.num.length >= 2) {
        const curVal = this.readParamValue(at.parameter || drag.parameterName);
        if (!(at.num[0] <= curVal && curVal < at.num[1])) continue;
      }
      const rect = this.getDrawableScreenRect(drag.drawAbleName);
      if (!rect || rect.width < 6 || rect.height < 6) continue;
      const prev = byDrawable.get(drag.drawAbleName);
      const info = this.describeDrag(drag);
      if (!prev) {
        byDrawable.set(drag.drawAbleName, {
          ...rect,
          kind: info.kind,
          label: drag.drawAbleName,
          details: [info.detail],
        });
      } else {
        if (!prev.details.includes(info.detail)) prev.details.push(info.detail);
        if (info.kind !== 'l2d-rule' && prev.kind === 'l2d-rule') prev.kind = info.kind;
      }
    }

    for (const entry of byDrawable.values()) {
      zones.push({
        x: entry.x,
        y: entry.y,
        width: entry.width,
        height: entry.height,
        kind: entry.kind,
        label: entry.label,
        detail: entry.details.slice(0, 2).join(' / '),
      });
    }

    // 动作播放期间彻底撤下不可点击的标准热区框与兜底框
    if (!actionPlaying) {
      // TouchBody 放底层，TouchHead / TouchSpecial 放上层，避免大框遮挡特触框
      const stdDrawables = [
        { name: 'TouchBody', kind: 'body', label: '✨ 互动', detail: '点击对话' },
        { name: 'TouchSpecial', kind: 'special', label: '💢 特殊', detail: '点击特殊' },
        { name: 'TouchHead', kind: 'head', label: '🌸 摸头', detail: '点击 / 轻抚' },
      ];
      let hasStd = false;
      for (const std of stdDrawables) {
        if (byDrawable.has(std.name)) continue;
        const r = this.getDrawableScreenRect(std.name);
        if (r && r.width >= 6 && r.height >= 6) {
          hasStd = true;
          zones.push({ ...r, kind: std.kind, label: std.label, detail: std.detail });
        }
      }

      if (!zones.length && !hasStd) {
        const b = this.model.getBounds();
        if (b && b.width > 0 && b.height > 0) {
          zones.push(
            {
              x: b.x + b.width * 0.22,
              y: b.y,
              width: b.width * 0.56,
              height: b.height * 0.3,
              kind: 'head',
              label: '🌸 摸头',
              detail: '点击 / 左右轻抚',
            },
            {
              x: b.x + b.width * 0.24,
              y: b.y + b.height * 0.3,
              width: b.width * 0.52,
              height: b.height * 0.26,
              kind: 'special',
              label: '💢 特殊',
              detail: '点击特殊反应',
            },
            {
              x: b.x + b.width * 0.16,
              y: b.y + b.height * 0.56,
              width: b.width * 0.68,
              height: b.height * 0.44,
              kind: 'body',
              label: '✨ 互动',
              detail: '点击对话 / 拖动窗口',
            }
          );
        }
      }
    }
    return zones;
  }

  /**
   * 按最小碰撞面积选中命中的 draw_able_name，并返回该 draw_able_name 下所有激活的 drag 规则
   */
  findMatchingDrags(clientX, clientY) {
    const drawableAreas = new Map();
    for (const drag of this.drags) {
      if (!drag.drawAbleName || !this.isDragActiveInCurrentState(drag)) continue;
      if (drawableAreas.has(drag.drawAbleName)) continue;
      const rect = this.getDrawableScreenRect(drag.drawAbleName);
      if (!rect) continue;
      if (
        clientX >= rect.x &&
        clientX <= rect.x + rect.width &&
        clientY >= rect.y &&
        clientY <= rect.y + rect.height
      ) {
        drawableAreas.set(drag.drawAbleName, rect.width * rect.height);
      }
    }
    if (!drawableAreas.size) return [];

    let bestName = '';
    let bestArea = Infinity;
    for (const [name, area] of drawableAreas.entries()) {
      if (area < bestArea) {
        bestArea = area;
        bestName = name;
      }
    }
    return this.drags.filter((d) => d.drawAbleName === bestName && this.isDragActiveInCurrentState(d));
  }

  findMatchingRule(clientX, clientY) {
    const list = this.findMatchingDrags(clientX, clientY);
    return list.length ? list[0].rule : null;
  }

  applySnapParts(drag) {
    const pd = drag.partsData;
    if (!pd || !Array.isArray(pd.parts) || !pd.parts.length) return;
    const isDragLike = drag.offsetX !== 0 || drag.offsetY !== 0 || drag.actionTrigger?.type === Live2DAdapter.DRAG_DOWN_TOUCH;
    if (!isDragLike) return;

    const val = drag.target;
    const snapType = pd.type || 1;
    let bestDist = Infinity;
    let bestVal = null;
    for (const p of pd.parts) {
      const pv = Number(p);
      const dist = Math.abs(val - pv);
      if (snapType === 2) {
        if (pv <= val && dist < bestDist) {
          bestDist = dist;
          bestVal = pv;
        }
      } else if (snapType === 3) {
        if (val <= pv && dist < bestDist) {
          bestDist = dist;
          bestVal = pv;
        }
      } else if (dist < bestDist) {
        bestDist = dist;
        bestVal = pv;
      }
    }
    if (bestVal !== null) {
      drag.target = bestVal;
      if (drag.offsetX !== 0) drag.offsetDragTargetX = bestVal;
      if (drag.offsetY !== 0) drag.offsetDragTargetY = bestVal;
      drag.paramDirty = true;
    }
  }

  applyActiveData(activeCfg, overrideIdle = undefined, playImmediately = false) {
    if (!activeCfg || typeof activeCfg !== 'object') {
      if (overrideIdle !== undefined) {
        this.setIdleIndex(overrideIdle, { playImmediately });
      }
      return false;
    }

    const rawIdle = overrideIdle !== undefined ? overrideIdle : activeCfg.idle;
    let nextIdle = undefined;
    if (typeof rawIdle === 'number' && rawIdle >= 0) {
      nextIdle = rawIdle;
    } else if (Array.isArray(rawIdle) && rawIdle.length > 0) {
      const pool = rawIdle.filter((x) => Number(x) !== this.currentIdleIndex || activeCfg.repeat_flag);
      const pickList = pool.length ? pool : rawIdle;
      nextIdle = Number(pickList[Math.floor(Math.random() * pickList.length)]);
    }

    // enable / idle_enable
    if (Array.isArray(activeCfg.enable)) {
      this.enablePlayActions = activeCfg.enable.map((x) => String(x).toLowerCase());
    } else if (Array.isArray(activeCfg.idle_enable) && nextIdle !== undefined) {
      for (const pair of activeCfg.idle_enable) {
        if (Array.isArray(pair) && Number(pair[0]) === nextIdle && Array.isArray(pair[1])) {
          this.enablePlayActions = pair[1].map((x) => String(x).toLowerCase());
        }
      }
    }

    // ignore / idle_ignore
    if (Array.isArray(activeCfg.ignore)) {
      this.ignorePlayActions = activeCfg.ignore.map((x) => String(x).toLowerCase());
    } else if (Array.isArray(activeCfg.idle_ignore) && nextIdle !== undefined) {
      for (const pair of activeCfg.idle_ignore) {
        if (Array.isArray(pair) && Number(pair[0]) === nextIdle && Array.isArray(pair[1])) {
          this.ignorePlayActions = pair[1].map((x) => String(x).toLowerCase());
        }
      }
    }

    if (nextIdle !== undefined && Number.isFinite(nextIdle)) {
      this.setIdleIndex(nextIdle, { playImmediately });
    }
    this.onStateChange?.();
    return true;
  }

  executeActionTrigger(drag, { fromClick = false, fromHold = false } = {}) {
    const at = drag.actionTrigger || {};
    const step = drag.actionListIndex;

    let playedAction = '';
    let activeCfg = drag.actionTriggerActive || {};
    let focus = at.focus === 1;
    let targetVal = at.target !== undefined ? Number(at.target) : undefined;
    let targetFocus = at.target_focus === 1;
    let paramChanged = false;

    if (at.action) {
      if (Array.isArray(at.action)) {
        playedAction = at.action[Math.floor(Math.random() * at.action.length)] || '';
      } else {
        playedAction = String(at.action);
      }
      if (at.circle && targetVal !== undefined && Math.abs(drag.target - targetVal) < 0.01) {
        targetVal = drag.startValue;
      }
    } else if (Array.isArray(at.action_list) && at.action_list.length > 0) {
      const entry = at.action_list[step % at.action_list.length] || {};
      if (Array.isArray(entry.action)) {
        playedAction = entry.action[Math.floor(Math.random() * entry.action.length)] || '';
      } else if (entry.action) {
        playedAction = String(entry.action);
      }
      if (Array.isArray(drag.actionTriggerActive?.active_list) && drag.actionTriggerActive.active_list[step % at.action_list.length]) {
        activeCfg = drag.actionTriggerActive.active_list[step % at.action_list.length];
      }
      if (entry.focus === 1) focus = true;
      if (entry.target !== undefined) targetVal = Number(entry.target);
      if (entry.target_focus === 1) targetFocus = true;

      drag.actionListIndex = (step + 1) % at.action_list.length;
    } else {
      if (at.circle && targetVal !== undefined && Math.abs(drag.target - targetVal) < 0.01) {
        targetVal = drag.startValue;
      }
    }

    // 检查原版动作播放锁
    if (playedAction && this.isActionPlaying() && !focus && drag.ignoreAction) {
      return { handled: false, action: '', stateChanged: false, paramChanged: false };
    }

    // 检查 repeat_flag 与同 idle 去重（与 live2ddrag.lua:487 一致）
    if (typeof activeCfg.idle === 'number' && activeCfg.idle === this.currentIdleIndex && !activeCfg.repeat_flag && !targetVal && !playedAction) {
      return { handled: false, action: '', stateChanged: false, paramChanged: false };
    }

    if (targetVal !== undefined && Number.isFinite(targetVal) && drag.parameterName) {
      drag.target = this.fixParameterTargetValue(targetVal, drag.range, drag.rangeAbs, drag.dragDirect);
      if (targetFocus) drag.value = drag.target;
      drag.paramDirty = true;
      paramChanged = true;
    }

    if (drag.limitTime > 0) {
      drag.nextTriggerUntil = performance.now() + Math.min(drag.limitTime, 0.2) * 1000;
    }

    // idle_focus === 1 且无显式动作时切回目标 idle
    let stateChanged = false;
    if (activeCfg.idle_focus === 1 && !playedAction) {
      stateChanged = this.applyActiveData(activeCfg, undefined, true);
    } else if (playedAction) {
      this.playMotionByName(playedAction);
      this.emitListenerEvent(Live2DAdapter.ON_ACTION_PLAY, { action: playedAction });
      stateChanged = this.applyActiveData(activeCfg, undefined, false);
    } else if (Object.keys(activeCfg).length > 0) {
      stateChanged = this.applyActiveData(activeCfg, undefined, true);
    }

    // 更新 type 103 离散波形联动（依赖 actionListIndex）
    for (const rel of drag.relationStates) {
      if (rel.data?.type === Live2DAdapter.REL_ACTION_INDEX && Array.isArray(rel.data.relation_value)) {
        const rv = rel.data.relation_value;
        const val = Number(rv[drag.actionListIndex % rv.length]);
        if (Number.isFinite(val)) {
          rel.target = val;
          rel.value = val;
          rel.enable = true;
          paramChanged = true;
        }
      }
    }

    if (fromClick) {
      this.emitListenerEvent(Live2DAdapter.ON_ACTION_DRAG_CLICK, {
        draw_able_name: drag.drawAbleName,
        parameter_name: drag.parameterName,
        parameter_target: drag.target,
      });
    } else if (fromHold) {
      this.emitListenerEvent(Live2DAdapter.ON_ACTION_DOWN, {
        draw_able_name: drag.drawAbleName,
      });
    }

    return {
      handled: Boolean(playedAction || stateChanged || paramChanged),
      action: playedAction,
      stateChanged,
      paramChanged,
    };
  }

  onInteractDown(clientX, clientY) {
    const matched = this.findMatchingDrags(clientX, clientY);
    if (!matched.length) return [];
    const now = performance.now();
    this.activeDrags = matched;

    for (const drag of matched) {
      if (drag.ignoreAction && this.isActionPlaying()) continue;
      drag.active = true;
      drag.downAt = now;
      drag.downX = clientX;
      drag.downY = clientY;
      drag.triggerActionTime = 0;
      drag.parameterToStart = 0;

      // type 3 (DRAG_DOWN_ACTION) 按下重置序列
      if (drag.actionTrigger?.type === Live2DAdapter.DRAG_DOWN_ACTION) {
        drag.actionListIndex = 0;
      }

      // down: true 立即触发
      if (drag.actionTrigger?.down) {
        this.executeActionTrigger(drag, { fromClick: true });
      }
    }
    return matched;
  }

  onInteractMove(clientX, clientY) {
    if (!this.activeDrags.length) return false;
    let movedAny = false;

    for (const drag of this.activeDrags) {
      if (!drag.active) continue;

      // offset_circle 圆周旋转拖拽（对齐 live2ddrag.lua:714-735）
      if (drag.offsetCirclePos && drag.parameterName) {
        const rect = this.getDrawableScreenRect(drag.drawAbleName);
        const bounds = this.getBounds();
        const cx = rect ? rect.x + rect.width / 2 : bounds ? bounds.x + bounds.width / 2 : this.stageWidth / 2;
        const cy = rect ? rect.y + rect.height / 2 : bounds ? bounds.y + bounds.height / 2 : this.stageHeight / 2;
        const deg = Math.atan2(clientX - cx, -(clientY - cy)) * (180 / Math.PI);
        const norm = ((((deg + 360 - drag.offsetCircleStart) % 360) + 360) % 360) / 360;
        const maxVal = Number(drag.range[1]) || 1;
        drag.target = maxVal * norm;
        drag.paramDirty = true;
        movedAny = true;
        continue;
      }

      if (drag.offsetX === 0 && drag.offsetY === 0) continue;

      let candidate = null;
      if (drag.offsetX !== 0) {
        drag.offsetDragX = drag.offsetDragTargetX + (clientX - drag.downX) / drag.offsetX;
        candidate = drag.offsetDragX;
      }
      if (drag.offsetY !== 0) {
        // DOM Y 轴向下为正，取反对齐 Unity 屏幕坐标
        drag.offsetDragY = drag.offsetDragTargetY - (clientY - drag.downY) / drag.offsetY;
        if (candidate === null || Math.abs(drag.offsetDragY - drag.offsetDragTargetY) > Math.abs(drag.offsetDragX - drag.offsetDragTargetX)) {
          candidate = drag.offsetDragY;
        }
      }

      if (candidate !== null && drag.parameterName) {
        drag.target = this.fixParameterTargetValue(candidate, drag.range, drag.rangeAbs, drag.dragDirect);
        drag.paramDirty = true;
        movedAny = true;
      }

      // 更新 relation_parameter 101 / 102
      for (const rel of drag.relationStates) {
        const rType = rel.data?.type;
        if (rType === Live2DAdapter.REL_DRAG_X && drag.offsetX !== 0) {
          rel.target = this.fixParameterTargetValue(
            drag.offsetDragX,
            rel.data.range || drag.range,
            rel.data.range_abs === 1 || drag.rangeAbs,
            rel.data.drag_direct ?? drag.dragDirect
          );
          rel.enable = true;
          movedAny = true;
        } else if (rType === Live2DAdapter.REL_DRAG_Y && drag.offsetY !== 0) {
          rel.target = this.fixParameterTargetValue(
            drag.offsetDragY,
            rel.data.range || drag.range,
            rel.data.range_abs === 1 || drag.rangeAbs,
            rel.data.drag_direct ?? drag.dragDirect
          );
          rel.enable = true;
          movedAny = true;
        }
      }
    }
    return movedAny;
  }

  onInteractUp(moved = false) {
    const drags = this.activeDrags;
    this.activeDrags = [];
    if (!drags.length) return null;

    let combinedAction = '';
    let anyStateChanged = false;
    let anyParamChanged = false;
    let anyHandled = false;
    const now = performance.now();

    for (const drag of drags) {
      if (!drag.active) continue;
      drag.active = false;

      if (drag.offsetX !== 0) {
        drag.offsetDragTargetX = this.fixParameterTargetValue(drag.offsetDragX, drag.range, drag.rangeAbs, drag.dragDirect);
      }
      if (drag.offsetY !== 0) {
        drag.offsetDragTargetY = this.fixParameterTargetValue(drag.offsetDragY, drag.range, drag.rangeAbs, drag.dragDirect);
      }

      // 松手吸附 parts_data
      this.applySnapParts(drag);

      // 延迟回弹 revert（毫秒）
      if (drag.revert > 0) {
        drag.parameterToStart = drag.revert / 1000;
      }

      const at = drag.actionTrigger || {};
      const holdSec = (now - drag.downAt) / 1000;
      const isClick = !moved && holdSec < 0.5 && !at.down;

      // type 14 (DRAG_MOVE_DOWN_UP) 松手触发 (active === 0)
      if (at.type === Live2DAdapter.DRAG_MOVE_DOWN_UP && Array.isArray(at.range) && at.range.length >= 2) {
        drag.dragMoveUp = false;
        if (at.active === 0) {
          const curVal = this.readParamValue(at.parameter || drag.parameterName);
          if (at.range[0] < curVal && curVal <= at.range[1]) {
            const r = this.executeActionTrigger(drag);
            anyHandled = anyHandled || r.handled;
            if (r.action) combinedAction = r.action;
            anyStateChanged = anyStateChanged || r.stateChanged;
            anyParamChanged = anyParamChanged || r.paramChanged;
          }
        }
      }

      // type 3 (DRAG_DOWN_ACTION) 松手 last 收尾
      if (at.type === Live2DAdapter.DRAG_DOWN_ACTION && at.last && drag.actionListIndex !== 0 && Array.isArray(at.action_list)) {
        drag.actionListIndex = at.action_list.length - 1;
        const r = this.executeActionTrigger(drag);
        anyHandled = anyHandled || r.handled;
        if (r.action) combinedAction = r.action;
        anyStateChanged = anyStateChanged || r.stateChanged;
        anyParamChanged = anyParamChanged || r.paramChanged;
        continue;
      }

      if (now < drag.nextTriggerUntil) continue;

      if (isClick && (at.type === Live2DAdapter.DRAG_CLICK_ACTION || at.type === Live2DAdapter.DRAG_CLICK_MANY)) {
        const r = this.executeActionTrigger(drag, { fromClick: true });
        anyHandled = anyHandled || r.handled;
        if (r.action) combinedAction = r.action;
        anyStateChanged = anyStateChanged || r.stateChanged;
        anyParamChanged = anyParamChanged || r.paramChanged;
      } else if (isClick && at.type === Live2DAdapter.DRAG_CLICK_PARAMETER) {
        const curVal = this.readParamValue(at.parameter || drag.parameterName);
        if (Math.abs((Number(at.num) || 0) - curVal) <= 0.05) {
          const r = this.executeActionTrigger(drag, { fromClick: true });
          anyHandled = anyHandled || r.handled;
          if (r.action) combinedAction = r.action;
          anyStateChanged = anyStateChanged || r.stateChanged;
          anyParamChanged = anyParamChanged || r.paramChanged;
        }
      } else if (isClick && at.type === Live2DAdapter.DRAG_CLICK_RANGE && Array.isArray(at.num) && at.num.length >= 2) {
        const curVal = this.readParamValue(at.parameter || drag.parameterName);
        if (at.num[0] <= curVal && curVal < at.num[1]) {
          const r = this.executeActionTrigger(drag, { fromClick: true });
          anyHandled = anyHandled || r.handled;
          if (r.action) combinedAction = r.action;
          anyStateChanged = anyStateChanged || r.stateChanged;
          anyParamChanged = anyParamChanged || r.paramChanged;
        }
      }
    }

    return {
      rule: drags[0]?.rule || null,
      handled: anyHandled,
      action: combinedAction,
      stateChanged: anyStateChanged,
      paramChanged: anyParamChanged,
      moved,
    };
  }

  detectZone(clientX, clientY) {
    if (!this.model) return 'body';

    const rule = this.findMatchingRule(clientX, clientY);
    if (rule) {
      const act = String(this.getRuleActionNames(rule)[0] || rule.draw_able_name || '').toLowerCase();
      if (act.includes('head')) return 'head';
      if (act.includes('special')) return 'special';
      if (act.includes('drag')) return 'drag';
      return 'body';
    }

    // 固定标准热区优先级：TouchSpecial > TouchHead > TouchBody（绝不让小号 TouchBody 抢走 TouchSpecial）
    const specialRect = this.getDrawableScreenRect('TouchSpecial');
    if (
      specialRect &&
      clientX >= specialRect.x &&
      clientX <= specialRect.x + specialRect.width &&
      clientY >= specialRect.y &&
      clientY <= specialRect.y + specialRect.height
    ) {
      return 'special';
    }
    const headRect = this.getDrawableScreenRect('TouchHead');
    if (
      headRect &&
      clientX >= headRect.x &&
      clientX <= headRect.x + headRect.width &&
      clientY >= headRect.y &&
      clientY <= headRect.y + headRect.height
    ) {
      return 'head';
    }
    const bodyRect = this.getDrawableScreenRect('TouchBody');
    if (
      bodyRect &&
      clientX >= bodyRect.x &&
      clientX <= bodyRect.x + bodyRect.width &&
      clientY >= bodyRect.y &&
      clientY <= bodyRect.y + bodyRect.height
    ) {
      // 若 TouchSpecial 不可见，对胸部区域（relY 0.15~0.55）兜底判定为 special
      if (!specialRect) {
        const relY = (clientY - bodyRect.y) / Math.max(1, bodyRect.height);
        if (relY >= 0.15 && relY <= 0.55) return 'special';
      }
      return 'body';
    }

    if (typeof this.model.hitTest === 'function') {
      try {
        const hitAreas = this.model.hitTest(clientX, clientY);
        if (Array.isArray(hitAreas) && hitAreas.length) {
          const joined = hitAreas.map((h) => String(h).toLowerCase()).join(' ');
          if (/(head|face|hair|ear)/.test(joined)) return 'head';
          if (/(special|chest|breast|bust)/.test(joined)) return 'special';
          if (/(body|torso|skirt|leg)/.test(joined)) return 'body';
        }
      } catch {}
    }

    const bounds = this.model.getBounds();
    if (!bounds || bounds.height <= 0 || bounds.width <= 0) return 'body';
    const relX = (clientX - bounds.x) / bounds.width;
    const relY = (clientY - bounds.y) / bounds.height;
    if (relY <= 0.3 && relX >= 0.22 && relX <= 0.78) return 'head';
    if (relY <= 0.56 && relX >= 0.24 && relX <= 0.76) return 'special';
    return 'body';
  }

  getPartOpacity(partId) {
    const core = this.model?.internalModel?.coreModel;
    if (!core || typeof core.getPartOpacityById !== 'function') return null;
    try {
      return core.getPartOpacityById(partId);
    } catch {
      return null;
    }
  }

  setPartVisible(partId, visible) {
    if (visible) {
      this.hiddenParts.delete(partId);
      try {
        this.model?.internalModel?.coreModel?.setPartOpacityById?.(partId, 1);
      } catch {}
    } else {
      this.hiddenParts.add(partId);
      try {
        this.model?.internalModel?.coreModel?.setPartOpacityById?.(partId, 0);
      } catch {}
    }
  }

  toggleAutoHideBackground() {
    const bgRegex = /(^|_)(bg|back|background|scene|beijing|floor|wall|bed|water|sea|sky|chair|sofa)(_|$|\d)/i;
    const bgParts = this.partIds.filter((id) => bgRegex.test(id));
    if (!bgParts.length) return { matched: 0, hidden: false };
    const alreadyHidden = bgParts.every((id) => this.hiddenParts.has(id));
    for (const id of bgParts) this.setPartVisible(id, alreadyHidden);
    return { matched: bgParts.length, hidden: !alreadyHidden };
  }

  setLookAtEnabled(enabled) {
    this.lookAtEnabled = !!enabled;
  }

  setDocked(docked) {
    this.docked = !!docked;
  }

  setDragging(dragging) {
    this.isDragging = !!dragging;
  }

  setMusicMode(playing) {
    this.musicMode = !!playing;
  }

  setPatEnjoy(active) {
    if (active) {
      this.patEnjoyTimer = 2.0;
    } else {
      this.patEnjoyTimer = Math.min(this.patEnjoyTimer, 0.2);
    }
  }

  findExistingParamId(candidates) {
    const core = this.model?.internalModel?.coreModel;
    for (const id of candidates) {
      if (!this.isValidParam(id)) continue;
      if (this.defaultParamValues?.has(id)) return id;
      if (core && Array.isArray(core._parameterIds) && core._parameterIds.includes(id)) return id;
      if (core && typeof core.getParameterIndex === 'function') {
        try {
          if (core.getParameterIndex(id) >= 0) return id;
        } catch {}
      }
    }
    return '';
  }

  applyMicroOverlays(core) {
    if (!core) return;
    const actionPlaying = this.isActionPlaying();

    // 1. 放歌时柔和慢节奏晃头（Additive 叠加，不破坏原有动作和视线跟踪）
    if (this.musicMode && !this.isDragging && !actionPlaying && !this.activeDrags.length) {
      const beat = this.musicTime * 0.72 * Math.PI * 2;
      const headZ = Math.sin(beat) * 6.5;
      const headY = Math.sin(beat * 2) * 2.6;
      const bodyZ = Math.sin(beat) * 2.6;
      const pAngleZ = this.findExistingParamId(['ParamAngleZ', 'PARAM_ANGLE_Z']);
      const pAngleY = this.findExistingParamId(['ParamAngleY', 'PARAM_ANGLE_Y']);
      const pBodyZ = this.findExistingParamId(['ParamBodyAngleZ', 'PARAM_BODY_ANGLE_Z']);
      if (pAngleZ) this.writeCoreParam(core, pAngleZ, headZ, 2);
      if (pAngleY) this.writeCoreParam(core, pAngleY, headY, 2);
      if (pBodyZ) this.writeCoreParam(core, pBodyZ, bodyZ, 2);
    }

    // 2. 摸头来回轻抚时叠加柔和眯眼享受微表情
    const a = this.patEnjoyAlpha;
    if (a > 0.01 && !actionPlaying) {
      const eyeL = this.findExistingParamId(['ParamEyeLOpen', 'PARAM_EYE_L_OPEN']);
      const eyeR = this.findExistingParamId(['ParamEyeROpen', 'PARAM_EYE_R_OPEN']);
      const smileL = this.findExistingParamId(['ParamEyeLSmile', 'PARAM_EYE_L_SMILE']);
      const smileR = this.findExistingParamId(['ParamEyeRSmile', 'PARAM_EYE_R_SMILE']);
      const cheek = this.findExistingParamId(['ParamCheek', 'PARAM_CHEEK']);

      if (eyeL) {
        const cur = Number(core.getParameterValueById?.(eyeL) ?? 1);
        this.writeCoreParam(core, eyeL, cur * (1 - a) + 0.18 * a, 1);
      }
      if (eyeR) {
        const cur = Number(core.getParameterValueById?.(eyeR) ?? 1);
        this.writeCoreParam(core, eyeR, cur * (1 - a) + 0.18 * a, 1);
      }
      if (smileL) {
        const cur = Number(core.getParameterValueById?.(smileL) ?? 0);
        this.writeCoreParam(core, smileL, Math.max(cur, 0.88 * a), 1);
      }
      if (smileR) {
        const cur = Number(core.getParameterValueById?.(smileR) ?? 0);
        this.writeCoreParam(core, smileR, Math.max(cur, 0.88 * a), 1);
      }
      if (cheek) {
        const cur = Number(core.getParameterValueById?.(cheek) ?? 0);
        this.writeCoreParam(core, cheek, Math.max(cur, 0.65 * a), 1);
      }
    }
  }

  canAcceptClick(matchedDrags = []) {
    if (!this.isActionPlaying()) return true;
    return Array.isArray(matchedDrags) && matchedDrags.some((d) => d.actionTrigger?.focus === 1);
  }

  resetOrphanParametersAfterAction() {
    const core = this.model?.internalModel?.coreModel;
    if (!core || !this.defaultParamValues || !this.defaultParamValues.size) return;
    const locked = new Set(['Paramring', 'l2d_hx', 'ParamAngleX', 'ParamAngleY', 'ParamAngleZ', 'ParamEyeBallX', 'ParamEyeBallY', 'ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBodyAngleZ', 'ParamBreath']);
    for (const drag of this.drags) {
      if (drag.parameterName && (drag.paramDirty || Math.abs(drag.value - drag.startValue) > 1e-4)) {
        locked.add(drag.parameterName);
      }
      for (const rel of drag.relationStates) {
        if (rel.enable && rel.data?.name) locked.add(rel.data.name);
      }
    }
    for (const [id, defVal] of this.defaultParamValues.entries()) {
      if (locked.has(id)) continue;
      this.writeCoreParam(core, id, defVal, 1);
    }
  }

  update(deltaMS = 16) {
    const dt = Math.min(0.1, (deltaMS || 16) * 0.001);
    this.musicTime += dt;
    if (this.patEnjoyTimer > 0) {
      this.patEnjoyTimer = Math.max(0, this.patEnjoyTimer - dt);
      this.patEnjoyAlpha = Math.min(1, this.patEnjoyAlpha + dt * 5.5);
    } else if (this.patEnjoyAlpha > 0) {
      this.patEnjoyAlpha = Math.max(0, this.patEnjoyAlpha - dt * 2.4);
    }
    const now = performance.now();
    const actionPlaying = this.isActionPlaying();

    // 动作播放状态切换时立即通知刷新触摸区显示（0 延迟撤下 / 恢复）
    const actionStateChanged = this.wasActionPlaying !== actionPlaying;
    if (this.wasActionPlaying && !actionPlaying) {
      this.resetOrphanParametersAfterAction();
    }
    this.wasActionPlaying = actionPlaying;
    if (actionStateChanged) {
      this.onStateChange?.();
    }

    for (const drag of this.drags) {
      const at = drag.actionTrigger || {};

      // type 1 (DRAG_TIME_ACTION): 拖拽到达 num (25% 容差) 并持续 time 秒
      if (at.type === Live2DAdapter.DRAG_TIME_ACTION && drag.active && now >= drag.nextTriggerUntil) {
        const num = Number(at.num);
        const needTime = Number(at.time) || 0;
        if (Number.isFinite(num) && Math.abs(drag.value - num) <= Math.max(0.05, Math.abs(num) * 0.25)) {
          drag.triggerActionTime += dt;
          if (drag.triggerActionTime >= needTime && !actionPlaying) {
            drag.triggerActionTime = 0;
            const r = this.executeActionTrigger(drag);
            this.emitListenerEvent(Live2DAdapter.ON_ACTION_DRAG_TRIGGER, { draw_able_name: drag.drawAbleName });
            this.onLimitTriggered?.(drag.rule, r.action);
          }
        }
      }

      // type 3 (DRAG_DOWN_ACTION): 按住超过 time 秒触发
      if (at.type === Live2DAdapter.DRAG_DOWN_ACTION && drag.active && now >= drag.nextTriggerUntil) {
        const needTime = Number(at.time) || 0.5;
        if ((now - drag.downAt) / 1000 >= needTime && !actionPlaying) {
          drag.downAt = now;
          const r = this.executeActionTrigger(drag, { fromHold: true });
          this.onLimitTriggered?.(drag.rule, r.action);
        }
      }

      // type 4 (DRAG_RELATION_XY): X/Y 双向拖拽均接近 num[0], num[1] 并持续 time 秒
      if (at.type === Live2DAdapter.DRAG_RELATION_XY && drag.active && now >= drag.nextTriggerUntil && Array.isArray(at.num) && at.num.length >= 2) {
        const fx = this.fixParameterTargetValue(drag.offsetDragX, drag.range, drag.rangeAbs, drag.dragDirect);
        const fy = this.fixParameterTargetValue(drag.offsetDragY, drag.range, drag.rangeAbs, drag.dragDirect);
        const [tx, ty] = at.num;
        if (Math.abs(fx - tx) <= Math.max(0.1, Math.abs(tx) * 0.25) && Math.abs(fy - ty) <= Math.max(0.1, Math.abs(ty) * 0.25)) {
          drag.triggerActionTime += dt;
          if (drag.triggerActionTime >= (Number(at.time) || 0) && !actionPlaying) {
            drag.triggerActionTime = 0;
            const r = this.executeActionTrigger(drag);
            this.emitListenerEvent(Live2DAdapter.ON_ACTION_XY_TRIGGER, { draw_able_name: drag.drawAbleName });
            this.onLimitTriggered?.(drag.rule, r.action);
          }
        }
      }

      // type 5 (DRAG_RELATION_IDLE): 自动匹配当前 idleIndex 的 const_fit 目标值
      if (at.type === Live2DAdapter.DRAG_RELATION_IDLE && Array.isArray(at.const_fit) && !actionPlaying) {
        for (const cf of at.const_fit) {
          if (Number(cf.idle) === this.currentIdleIndex && cf.target !== undefined) {
            drag.target = Number(cf.target);
            drag.paramDirty = true;
          }
        }
      }

      // type 8 (DRAG_DOWN_TOUCH): 按住期间每帧 target += dt / delta
      if (at.type === Live2DAdapter.DRAG_DOWN_TOUCH && drag.active && Number(at.delta) > 0) {
        const nextVal = drag.target + dt / Number(at.delta);
        drag.target = this.fixParameterTargetValue(nextVal, drag.range, drag.rangeAbs, drag.dragDirect);
        drag.paramDirty = true;
      }

      // type 10 (DRAG_ANIMATION_PLAY): 当前动画播放进度 >= trigger_rate 时触发
      if (at.type === Live2DAdapter.DRAG_ANIMATION_PLAY && at.trigger_name) {
        const prog = this.getCurrentMotionProgress();
        let targetName = String(at.trigger_name).toLowerCase();
        if (targetName === 'idle' && Number(at.trigger_index) > 0) {
          targetName = `idle${Number(at.trigger_index)}`;
        }
        const curName = String(prog.name || '').toLowerCase();
        const nameMatch = curName === targetName || curName.includes(targetName);
        const idleMatch = at.trigger_index === undefined || at.trigger_index === null || this.currentIdleIndex === Number(at.trigger_index) || !targetName.startsWith('idle');
        if (nameMatch && idleMatch) {
          let rangeOk = true;
          if (Array.isArray(at.parameter_range) && at.parameter_range.length >= 2) {
            const pVal = this.readParamValue(at.parameter_range[0]);
            const pr = at.parameter_range[1];
            rangeOk = Array.isArray(pr) && pr.length >= 2 && pr[0] <= pVal && pVal < pr[1];
          }
          const rate = Number(at.trigger_rate) || 0;
          if (rangeOk && prog.normalizedTime >= rate && !drag.animationPlayApply) {
            drag.animationPlayApply = true;
            const r = this.executeActionTrigger(drag);
            this.onLimitTriggered?.(drag.rule, r.action);
          }
        } else if (drag.animationPlayApply) {
          drag.animationPlayApply = false;
        }
      }

      // type 13 (DRAG_WITH_PARAMETER_MOVE): 监听参数变化累加至 num 触发
      if (at.type === Live2DAdapter.DRAG_WITH_PARAMETER_MOVE && !actionPlaying) {
        const num = Number(at.num);
        const hasNum = at.num !== undefined && Number.isFinite(num);
        const tol = hasNum ? Math.max(0.01, Math.abs(num) * 0.1) : 0;
        if (hasNum && Math.abs(drag.value - num) <= tol && !drag.parameterMoveTrigger) {
          drag.parameterMoveTrigger = true;
          const r = this.executeActionTrigger(drag);
          this.onLimitTriggered?.(drag.rule, r.action);
        } else if (!hasNum || Math.abs(drag.value - num) > tol) {
          if (drag.parameterMoveTrigger) {
            drag.parameterMoveTrigger = false;
            drag.value = drag.startValue;
            drag.target = drag.startValue;
            drag.paramDirty = true;
          }
          drag.moveCheckAcc = (drag.moveCheckAcc || 0) + dt;
          if (drag.moveCheckAcc >= 0.16) {
            drag.moveCheckAcc = 0;
            drag.lastParameterMove = drag.parameterMove;
            drag.parameterMove = this.readParamValue(at.parameter);
            if (drag.lastParameterMove !== null && drag.parameterMove !== null) {
              const delta = Math.abs(drag.parameterMove - drag.lastParameterMove);
              if (delta > 1e-4) {
                const rate = Number(at.rate) || 0;
                drag.target = this.fixParameterTargetValue(
                  drag.target + delta * rate,
                  drag.range,
                  drag.rangeAbs,
                  drag.dragDirect
                );
                drag.paramDirty = true;
              }
            }
          }
        }
      }

      // type 14 (DRAG_MOVE_DOWN_UP): 拖动过程中进入区间立即触发 (active === 1)
      if (at.type === Live2DAdapter.DRAG_MOVE_DOWN_UP && Array.isArray(at.range) && at.range.length >= 2) {
        if (drag.active && at.active === 1 && !drag.dragMoveUp && drag.value > at.range[0] && drag.value <= at.range[1]) {
          drag.dragMoveUp = true;
          const r = this.executeActionTrigger(drag);
          this.onLimitTriggered?.(drag.rule, r.action);
        } else if (!drag.active && drag.dragMoveUp) {
          drag.dragMoveUp = false;
        }
      }

      // react_pos_x / react_pos_y: 视线/指针归一化偏移驱动参数（对齐 live2ddrag.lua:778-801）
      if ((drag.reactPosX || drag.reactPosY) && !drag.ignoreReact && !drag.active && drag.parameterName) {
        const raw = drag.reactPosX ? this.reactPos.x * drag.reactPosX : this.reactPos.y * drag.reactPosY;
        const fixed = this.fixParameterTargetValue(raw, drag.range, drag.rangeAbs, drag.dragDirect);
        if (Math.abs(fixed - drag.target) > 0.001) {
          drag.target = fixed;
          drag.paramDirty = true;
        }
      }

      // revert 延迟回弹倒计时
      if (!drag.active && drag.parameterToStart > 0) {
        drag.parameterToStart -= dt;
        if (drag.parameterToStart <= 0) {
          drag.parameterToStart = 0;
          drag.target = drag.startValue;
          drag.offsetDragX = drag.startValue;
          drag.offsetDragY = drag.startValue;
          drag.offsetDragTargetX = drag.startValue;
          drag.offsetDragTargetY = drag.startValue;
          drag.paramDirty = true;
        }
      }

      // 参数平滑过渡
      if (Math.abs(drag.target - drag.value) > 0.001) {
        const smoothSec = !drag.active && drag.revert > 0 ? drag.smoothRevert : drag.smooth;
        if (smoothSec <= 0.01) {
          drag.value = drag.target;
        } else {
          const factor = Math.min(1, dt / smoothSec);
          drag.value += (drag.target - drag.value) * factor;
          if (Math.abs(drag.target - drag.value) <= 0.005) drag.value = drag.target;
        }
      }

      // relationStates 平滑过渡与 type 104
      for (const rel of drag.relationStates) {
        if (rel.data?.type === Live2DAdapter.REL_IDLE && Number(rel.data.idle) === this.currentIdleIndex && !actionPlaying) {
          if (rel.data.target !== undefined) {
            rel.target = Number(rel.data.target);
            rel.enable = true;
          }
        }
        if (rel.enable && Math.abs(rel.target - rel.value) > 0.001) {
          const rSmooth = (Number(rel.data?.smooth) || 0) / 1000 || drag.smooth;
          if (rSmooth <= 0.01) rel.value = rel.target;
          else {
            rel.value += (rel.target - rel.value) * Math.min(1, dt / rSmooth);
            if (Math.abs(rel.target - rel.value) <= 0.005) rel.value = rel.target;
          }
        }
      }
    }

    // 多态 idle 维持（仅在没有非 idle 动画正在播放或加载预约时修正，绝不打断过渡动画）
    const mm = this.model?.internalModel?.motionManager;
    if (mm && this.currentIdleIndex > 0 && !actionPlaying) {
      const target = this.resolveIdleMotion(this.currentIdleIndex);
      const alreadyReserved =
        !!target &&
        mm.state?.reservedGroup === target.group &&
        mm.state?.reservedIndex === target.index;
      if (
        target &&
        !alreadyReserved &&
        mm.state?.currentGroup &&
        this.isIdleGroupName(mm.state.currentGroup) &&
        (mm.state.currentGroup !== target.group || mm.state.currentIndex !== target.index)
      ) {
        this.playMotion(target.group, target.index, true);
      }
    }

    // 统一由主 app.ticker 驱动模型更新（消除双 Ticker 错拍与后台残留开销）
    if (this.model && typeof this.model.update === 'function') {
      this.model.update(Math.min(100, Math.max(0, Number(deltaMS) || 16.67)));
    }
  }

  hitTest(clientX, clientY) {
    if (!this.model) return false;
    const bounds = this.model.getBounds();
    return (
      clientX >= bounds.x &&
      clientX <= bounds.x + bounds.width &&
      clientY >= bounds.y &&
      clientY <= bounds.y + bounds.height
    );
  }

  getBounds() {
    return this.model ? this.model.getBounds() : null;
  }

  getAnchorFootPoint() {
    return {
      x: this.stageWidth / 2 + this.offsetX,
      y: this.stageHeight - 10 + this.offsetY,
    };
  }

  isIdle() {
    if (!this.model) return false;
    return !this.isActionPlaying() && !this.isDragging && this.activeDrags.length === 0;
  }

  getBubbleAnchorPoint() {
    if (!this.model) return null;
    try {
      if (this.headDrawableId) {
        const r = this.getDrawableScreenRect(this.headDrawableId);
        if (r && r.width > 12 && r.height > 12) {
          return { x: r.x + r.width / 2, y: r.y };
        }
      }
    } catch {}
    const b = this.getBounds();
    if (!b || b.width <= 0 || b.height <= 0) return null;
    return { x: this.stageWidth / 2 + this.offsetX, y: b.y + Math.min(28, b.height * 0.06) };
  }

  exportL2dState() {
    const params = {};
    for (const drag of this.drags) {
      if (drag.saveParameter === -1) continue;
      if (!drag.parameterName) continue;
      const valueChanged = Math.abs(drag.target - drag.startValue) > 1e-4;
      const idxChanged = drag.actionListIndex > 0;
      if (valueChanged || idxChanged) {
        params[drag.id || drag.parameterName] = {
          param: drag.parameterName,
          target: drag.target,
          actionListIndex: drag.actionListIndex,
        };
      }
    }
    return {
      idleIndex: this.currentIdleIndex,
      enablePlayActions: this.enablePlayActions.slice(),
      ignorePlayActions: this.ignorePlayActions.slice(),
      params,
      updatedAt: Date.now(),
    };
  }

  importL2dState(saved) {
    if (!saved || typeof saved !== 'object') return false;
    if (Array.isArray(saved.enablePlayActions)) {
      this.enablePlayActions = saved.enablePlayActions.map((x) => String(x).toLowerCase());
    }
    if (Array.isArray(saved.ignorePlayActions)) {
      this.ignorePlayActions = saved.ignorePlayActions.map((x) => String(x).toLowerCase());
    }
    if (saved.params && typeof saved.params === 'object') {
      for (const drag of this.drags) {
        if (drag.saveParameter === -1) continue;
        const entry = saved.params[drag.id] || (drag.parameterName ? saved.params[drag.parameterName] : null);
        if (!entry) continue;
        if (typeof entry.target === 'number' && Number.isFinite(entry.target)) {
          drag.target = this.fixParameterTargetValue(entry.target, drag.range, drag.rangeAbs, drag.dragDirect);
          drag.value = drag.target;
          drag.offsetDragX = drag.target;
          drag.offsetDragY = drag.target;
          drag.offsetDragTargetX = drag.target;
          drag.offsetDragTargetY = drag.target;
          drag.paramDirty = true;
        }
        if (typeof entry.actionListIndex === 'number' && entry.actionListIndex >= 0) {
          drag.actionListIndex = Math.floor(entry.actionListIndex);
        }
      }
    }
    if (typeof saved.idleIndex === 'number' && saved.idleIndex >= 0 && saved.idleIndex !== this.currentIdleIndex) {
      this.setIdleIndex(saved.idleIndex, { playImmediately: true });
    }
    this.onStateChange?.();
    return true;
  }

  resetL2dState() {
    for (const drag of this.drags) {
      drag.active = false;
      drag.value = drag.startValue;
      drag.target = drag.startValue;
      drag.offsetDragX = drag.startValue;
      drag.offsetDragY = drag.startValue;
      drag.offsetDragTargetX = drag.startValue;
      drag.offsetDragTargetY = drag.startValue;
      drag.actionListIndex = 0;
      drag.parameterToStart = 0;
      drag.triggerActionTime = 0;
      drag.animationPlayApply = false;
      drag.parameterMoveTrigger = false;
      drag.dragMoveUp = false;
      drag.paramDirty = true;
      for (const rel of drag.relationStates) {
        const s = Number(rel.data?.start ?? drag.startValue) || 0;
        rel.value = s;
        rel.target = s;
        rel.enable = false;
      }
    }
    this.enablePlayActions = [];
    this.ignorePlayActions = [];
    this.activeDrags = [];
    this.currentIdleIndex = 0;
    const target = this.resolveIdleMotion(0);
    const mm = this.model?.internalModel?.motionManager;
    if (target && mm?.groups) mm.groups.idle = target.group;
    this.playIdle();
    this.onStateChange?.();
  }

  getCheatSheetData() {
    const items = [];
    let activeCount = 0;
    const idleLabel = (idx) => (idx > 0 ? `idle${idx}` : '默认待机(idle0)');

    for (const drag of this.drags) {
      const at = drag.actionTrigger || {};
      const ata = drag.actionTriggerActive || {};
      const acts = this.getRuleActionNames(drag.rule);
      const activeNow = this.isDragActiveInCurrentState(drag);

      // 过滤纯视线参数且无触发动作的后台规则
      if (!drag.drawAbleName && !acts.length && (drag.reactPosX || drag.reactPosY)) continue;
      if (activeNow) activeCount++;

      let idleCond = '任意待机态';
      if (drag.idleOn.length) {
        idleCond = `仅 ${drag.idleOn.map((i) => idleLabel(i)).join(' / ')}`;
      } else if (drag.idleOff.length) {
        idleCond = `排除 ${drag.idleOff.map((i) => idleLabel(i)).join(' / ')}`;
      }

      let triggerLabel = '👆 点击互动';
      let progress = null;
      const isSnap = Boolean(drag.partsData?.parts?.length);

      if (at.type === Live2DAdapter.DRAG_LISTENER_EVENT) {
        const maxVal = Number(drag.range[1]) || 0;
        const curVal = Math.round(drag.target);
        const triggers = [];
        if (Array.isArray(drag.listenerData?.change)) {
          for (const row of drag.listenerData.change) {
            if (Array.isArray(row) && Array.isArray(row[1]) && row[1].length) {
              const sample = row[1].slice(0, 3).join('/');
              triggers.push(`${sample}${row[1].length > 3 ? '等' : ''}(+${row[2]})`);
            }
          }
        }
        triggerLabel = `📡 累计监听${triggers.length ? `：互动 ${triggers.join('、')}` : ''}`;
        if (maxVal > 0) progress = { current: curVal, max: maxVal };
      } else if (at.type === Live2DAdapter.DRAG_ANIMATION_PLAY) {
        triggerLabel = `🎬 动作 ${at.trigger_name || ''}${at.trigger_index ? '#' + at.trigger_index : ''} 播至 ${Math.round((Number(at.trigger_rate) || 0) * 100)}% 自动触发`;
      } else if (at.type === Live2DAdapter.DRAG_WITH_PARAMETER_MOVE) {
        triggerLabel = `🔗 拖动参数 ${at.parameter || ''} 累计变化至 ${at.num ?? '?'}`;
      } else if (at.type === Live2DAdapter.DRAG_MOVE_DOWN_UP) {
        const r = Array.isArray(at.range) ? `${at.range[0]}~${at.range[1]}` : '';
        triggerLabel = `↕ 拖拽至区间 [${r}] ${at.active === 0 ? '松手' : '立即'}触发`;
      } else if (at.type === Live2DAdapter.DRAG_TIME_ACTION) {
        triggerLabel = `⏱ 拖至 ${at.num ?? '?'} 并保持 ${at.time || 0.5}s`;
      } else if (at.type === Live2DAdapter.DRAG_DOWN_ACTION) {
        triggerLabel = `⏱ 长按 ${at.time || 0.5}s 触发`;
      } else if (at.type === Live2DAdapter.DRAG_DOWN_TOUCH) {
        triggerLabel = `⏱ 按住蓄力${isSnap ? '（松手吸附）' : ''}`;
      } else if (at.type === Live2DAdapter.DRAG_RELATION_XY) {
        triggerLabel = `✥ 双向拖至 (${Array.isArray(at.num) ? at.num.join(', ') : '?'}) 保持 ${at.time || 0.5}s`;
      } else if (at.type === Live2DAdapter.DRAG_RELATION_IDLE) {
        triggerLabel = '🎭 随待机态自动联动';
      } else if (at.type === Live2DAdapter.DRAG_CLICK_MANY) {
        triggerLabel = `🔁 多段连续点击（共 ${Array.isArray(at.action_list) ? at.action_list.length : 1} 段，当前第 ${(drag.actionListIndex || 0) + 1} 段）`;
      } else if (at.type === Live2DAdapter.DRAG_CLICK_PARAMETER) {
        triggerLabel = `🔘 参数 ${at.parameter || drag.parameterName}=${at.num} 时点击`;
      } else if (at.type === Live2DAdapter.DRAG_CLICK_RANGE) {
        const r = Array.isArray(at.num) ? `${at.num[0]}~${at.num[1]}` : '';
        triggerLabel = `🔘 参数在 [${r}) 时点击`;
      } else if (at.type === Live2DAdapter.DRAG_EXTEND_ACTION_RULE) {
        const r = Array.isArray(at.num) ? `${at.num[0]}~${at.num[1]}` : '';
        triggerLabel = `🧩 条件解锁规则（参数 ${r}）`;
      } else if (drag.offsetCirclePos) {
        triggerLabel = '🎡 围绕热区画圈旋转拖拽';
      } else if (drag.offsetX !== 0 || drag.offsetY !== 0) {
        const dirs = [];
        if (drag.offsetX !== 0) dirs.push('左右');
        if (drag.offsetY !== 0) dirs.push('上下');
        const extra = [];
        if (isSnap) extra.push('松手吸附');
        if (drag.revert > 0) extra.push(`${(drag.revert / 1000).toFixed(1)}s回弹`);
        triggerLabel = `✋ ${dirs.join('/')}拖拽${extra.length ? '·' + extra.join('·') : ''}`;
      } else if (at.circle) {
        triggerLabel = '🔄 点击来回切换';
      }

      const effects = [];
      if (acts.length) effects.push(`动作: ${acts.slice(0, 3).join(' / ')}${acts.length > 3 ? '…' : ''}`);
      if (ata.idle !== undefined && ata.idle !== '' && ata.idle !== null) {
        const lbl = Array.isArray(ata.idle) ? ata.idle.join('/') : ata.idle;
        effects.push(`切至 idle${lbl}`);
      }
      if (Array.isArray(drag.listenerData?.apply?.[1])) {
        const states = drag.listenerData.apply[1].map((s) => `[${s[0]}~${s[1]})→idle${s[2]}`).join(' ');
        if (states) effects.push(`切态: ${states}`);
      }
      if (at.target !== undefined && drag.parameterName) {
        effects.push(`${drag.parameterName}→${at.target}`);
      }
      if (Array.isArray(ata.enable) && ata.enable.length && !effects.length) {
        effects.push(`解锁 ${ata.enable.length} 个隐藏动作`);
      }

      items.push({
        id: drag.id,
        drawAbleName: drag.drawAbleName || '全局规则',
        activeNow,
        idleCond,
        triggerLabel,
        effectLabel: effects.join(' · ') || '参数微调',
        progress,
        category:
          at.type === Live2DAdapter.DRAG_LISTENER_EVENT
            ? 'listener'
            : ata.idle !== undefined && ata.idle !== '' && ata.idle !== null
              ? 'idle'
              : at.type === Live2DAdapter.DRAG_CLICK_MANY
                ? 'combo'
                : drag.offsetX !== 0 || drag.offsetY !== 0 || drag.offsetCirclePos || at.type === Live2DAdapter.DRAG_DOWN_TOUCH
                  ? 'drag'
                  : 'action',
      });
    }

    return {
      hasRules: this.drags.length > 0,
      currentIdleIndex: this.currentIdleIndex,
      idleGroup: this.idleGroup,
      hasOathRing: this.hasOathRingParam(),
      oathRingOn: this.oathRing,
      totalRules: items.length,
      activeCount,
      items,
    };
  }

  getInspector() {
    return {
      mode: 'live2d',
      idleGroup: this.idleGroup,
      idleIndex: this.currentIdleIndex,
      lookAtEnabled: this.lookAtEnabled,
      oathRing: this.oathRing,
      hasOathRing: this.hasOathRingParam(),
      rulesCount: this.interactRules.length,
      expressions: [],
      motions: this.motionGroups,
      parts: this.partIds.map((id) => ({
        id,
        visible: !this.hiddenParts.has(id),
      })),
    };
  }

  destroy() {
    if (this.model) {
      if (this._beforeUpdateHandler && typeof this.model.internalModel?.off === 'function') {
        try {
          this.model.internalModel.off('beforeModelUpdate', this._beforeUpdateHandler);
        } catch {}
      }
      this._beforeUpdateHandler = null;
      this.container.removeChild(this.model);
      this.model.destroy({ children: true, texture: true, baseTexture: true });
      this.model = null;
    }
    this.container.destroy({ children: true });
  }
};
