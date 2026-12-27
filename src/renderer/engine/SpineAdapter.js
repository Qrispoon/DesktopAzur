/**
 * SpineAdapter - 高清 Spine 动态立绘与 SD Q 版骨骼动画渲染适配器
 * 强制开启图集 Mipmap + 16x 各向异性过滤，支持 isChibi 动态 Q 版模式与舒适热区
 */
window.SpineAdapter = class SpineAdapter {
  constructor(app, stageWidth, stageHeight) {
    this.app = app;
    this.stageWidth = stageWidth;
    this.stageHeight = stageHeight;
    this.container = new PIXI.Container();
    this.spineObj = null;
    this.userScale = 1;
    this.baseScale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.timeScale = 1;
    this.animations = [];
    this.currentAnim = '';
    this.defaultIdleAnim = '';
    this.hiddenSlots = new Set();
    this.slotNames = [];
    this.isChibi = false;
    this.facing = 1;
    this.roamX = 0;
    this.roamTargetX = 0;
    this.chibiState = 'stand'; // 'stand' | 'walk' | 'sit' | 'emote' | 'drag'
    this.chibiStateTimer = 2.8;
    this.focusMode = false;
    this.docked = false;
    this.musicMode = false;
    this.musicElapsed = 0;
    this.patEnjoyTimer = 0;
    this.moodKey = 'happy';
    this.activityPosture = 'normal';
    this.isDragging = false;
    this.lastLookFlipAt = 0;
    this.clampLiftY = 0;
    this.clampCheckAcc = 0;
    this.loadedUrl = '';
    this.destroyed = false;
  }

  async load(skelUrl, options = {}) {
    if (!window.PIXI?.Assets || !window.PIXI?.spine?.Spine) {
      throw new Error('Spine 运行时未就绪');
    }

    this.isChibi = !!options.isChibi;
    this.loadedUrl = skelUrl;
    const resource = await window.PIXI.Assets.load(skelUrl);
    if (this.destroyed) return;
    if (!resource || !resource.spineData) {
      throw new Error('未能解析 Spine 骨架数据');
    }

    const atlasPages = resource.spineAtlas?.pages || [];
    for (const page of atlasPages) {
      window.RendererManager.upgradeTextureQuality(page?.baseTexture);
    }

    const spineObj = new window.PIXI.spine.Spine(resource.spineData);
    spineObj.autoUpdate = false;
    this.spineObj = spineObj;
    if (spineObj.state?.data) {
      spineObj.state.data.defaultMix = 0.2;
    }

    this.animations = (resource.spineData.animations || []).map((a) => a.name);
    this.slotNames = (spineObj.skeleton?.slots || []).map((s) => s.data.name);

    const idleCandidate = this.isChibi
      ? this.findAnim(['stand', 'stand2', 'idle', 'wait', 'normal']) || this.animations[0] || ''
      : this.animations.find((n) => /^(normal|idle|stand|loop)$/i.test(n)) ||
        this.animations.find((n) => /(normal|idle)/i.test(n)) ||
        this.animations[0] ||
        '';
    this.defaultIdleAnim = idleCandidate;

    spineObj.skeleton?.setToSetupPose?.();
    if (idleCandidate) this.playAnimation(idleCandidate, true);
    spineObj.update(0.05);

    const rawBounds = spineObj.getLocalBounds();
    const skelW = Number(resource.spineData?.width) || 0;
    const skelH = Number(resource.spineData?.height) || 0;
    const w = Math.max(1, rawBounds.width || 0, skelW);
    const h = Math.max(1, rawBounds.height || 0, skelH);
    const localBounds =
      rawBounds.width > 1 && rawBounds.height > 1
        ? rawBounds
        : {
            x: Number(resource.spineData?.x) || -w / 2,
            y: -(Number(resource.spineData?.y) || 0) - h,
            width: w,
            height: h,
          };

    if (this.isChibi) {
      this.baseScale = Math.min(182 / w, 182 / h);
    } else {
      const maxW = 620 * 0.94;
      const maxH = 740 * 0.92;
      this.baseScale = Math.min(maxW / w, maxH / h);
    }
    this.localBounds = localBounds;

    this.applyTransform();
    this.container.addChild(spineObj);
    this.clampChibiBottomInStage(this.baseScale * this.userScale, 0);
  }

  getChibiBaseY(scaleY) {
    const bottomY = this.localBounds ? this.localBounds.y + this.localBounds.height : 0;
    const bottomPad = this.isChibi ? 54 : 14;
    return this.stageHeight - bottomPad - bottomY * scaleY + this.offsetY;
  }

  clampChibiBottomInStage(scaleY, dt = 0) {
    if (!this.spineObj) return;
    const baseY = this.getChibiBaseY(scaleY);
    if (!this.isChibi || this.offsetY !== 0) {
      this.clampLiftY = 0;
      this.spineObj.y = baseY;
      return;
    }
    // 节流：高频帧下每 ~60ms 才重算一次 getBounds，大幅降低 CPU 开销
    if (dt > 0) {
      this.clampCheckAcc += dt;
      if (this.clampCheckAcc < 0.06) {
        this.spineObj.y = baseY - this.clampLiftY;
        return;
      }
      this.clampCheckAcc = 0;
    }
    this.spineObj.y = baseY;
    const wb = this.spineObj.getBounds();
    const limitY = this.stageHeight - 40;
    const neededLift =
      wb && wb.height > 10 && wb.y + wb.height > limitY
        ? Math.min(wb.y + wb.height - limitY, 120)
        : 0;
    if (dt > 0) {
      const rate = neededLift > this.clampLiftY ? 18 : 10;
      const factor = Math.min(1, 0.06 * rate);
      this.clampLiftY += (neededLift - this.clampLiftY) * factor;
      if (Math.abs(neededLift - this.clampLiftY) < 0.25) this.clampLiftY = neededLift;
    } else {
      this.clampLiftY = neededLift;
    }
    this.spineObj.y = baseY - this.clampLiftY;
  }

  applyTransform() {
    if (!this.spineObj || !this.localBounds) return;
    const s = this.baseScale * this.userScale;
    this.spineObj.scale.set(this.isChibi ? s * this.facing : s, s);
    const centerX = this.localBounds.x + this.localBounds.width / 2;
    const rx = this.isChibi ? this.roamX : 0;
    this.spineObj.x =
      this.stageWidth / 2 - centerX * s * (this.isChibi ? this.facing : 1) + this.offsetX + rx;
    this.clampChibiBottomInStage(s, 0);
  }

  findAnim(keywords) {
    for (const k of keywords) {
      const exact = this.animations.find((n) => n.toLowerCase() === k);
      if (exact) return exact;
    }
    return this.animations.find((n) => keywords.some((k) => n.toLowerCase().includes(k))) || '';
  }

  setDragging(dragging) {
    this.isDragging = !!dragging;
    if (!this.isChibi || !this.spineObj) return;
    if (dragging) {
      this.chibiState = 'drag';
      const dragAnim = this.findAnim(['tuozhuai', 'drag']);
      if (dragAnim) this.playAnimation(dragAnim, true);
    } else if (this.chibiState === 'drag') {
      if (this.focusMode || this.docked || this.activityPosture === 'sit') {
        this.chibiState = 'sit';
        const sitAnim = this.findAnim(['sit', 'zuo', 'sleep']) || this.defaultIdleAnim;
        if (sitAnim) this.playAnimation(sitAnim, true);
      } else {
        this.chibiState = 'stand';
        this.chibiStateTimer = 3.5 + Math.random() * 3.5;
        if (this.defaultIdleAnim) this.playAnimation(this.defaultIdleAnim, true);
      }
    }
  }

  setMoodState(moodKey) {
    this.moodKey = String(moodKey || 'happy');
  }

  setActivityPosture(posture) {
    const next = posture === 'sit' ? 'sit' : 'normal';
    if (this.activityPosture === next) return;
    this.activityPosture = next;
    if (!this.isChibi || !this.spineObj || this.isDragging || this.focusMode || this.docked) return;
    if (next === 'sit') {
      const sitAnim = this.findAnim(['sit', 'zuo', 'sleep']);
      if (sitAnim) {
        this.chibiState = 'sit';
        this.roamTargetX = this.roamX;
        this.playAnimation(sitAnim, true);
      }
    } else if (this.chibiState === 'sit') {
      this.chibiState = 'stand';
      this.chibiStateTimer = 3.5 + Math.random() * 3;
      if (this.defaultIdleAnim) this.playAnimation(this.defaultIdleAnim, true);
    }
  }

  lookAt(clientX, clientY) {
    if (!this.isChibi || !this.spineObj || this.isDragging) return;
    if (this.chibiState !== 'stand' || this.isOneShotPlaying() || this.musicMode) return;
    const now = performance.now();
    if (now - this.lastLookFlipAt < 350) return;
    const anchorX = this.stageWidth / 2 + this.offsetX + this.roamX;
    const dx = clientX - anchorX;
    if (Math.abs(dx) < 28) return;
    const nextFacing = dx > 0 ? 1 : -1;
    if (nextFacing !== this.facing) {
      this.facing = nextFacing;
      this.lastLookFlipAt = now;
      this.applyTransform();
    }
  }

  isIdle() {
    if (!this.spineObj) return false;
    if (this.isDragging || this.patEnjoyTimer > 0) return false;
    if (this.isOneShotPlaying()) return false;
    if (this.isChibi) {
      return this.chibiState === 'stand' || this.chibiState === 'sit';
    }
    return true;
  }

  setFocusMode(active) {
    this.focusMode = !!active;
    if (!this.isChibi || !this.spineObj) return;
    if (this.focusMode || this.docked) {
      this.chibiState = 'sit';
      this.roamTargetX = this.roamX;
      const sitAnim = this.findAnim(['sit', 'zuo', 'sleep']) || this.defaultIdleAnim;
      if (sitAnim) this.playAnimation(sitAnim, true);
    } else if (this.chibiState === 'sit') {
      this.chibiState = 'stand';
      this.chibiStateTimer = 3.5 + Math.random() * 3;
      if (this.defaultIdleAnim) this.playAnimation(this.defaultIdleAnim, true);
    }
  }

  setDocked(docked) {
    this.docked = !!docked;
    if (!this.isChibi || !this.spineObj) return;
    if (this.docked) {
      this.chibiState = 'sit';
      this.roamTargetX = this.roamX;
      const sitAnim = this.findAnim(['sit', 'zuo', 'sleep']) || this.defaultIdleAnim;
      if (sitAnim) this.playAnimation(sitAnim, true);
    } else if (!this.focusMode && this.chibiState === 'sit') {
      this.chibiState = 'stand';
      this.chibiStateTimer = 3.5 + Math.random() * 3;
      if (this.defaultIdleAnim) this.playAnimation(this.defaultIdleAnim, true);
    }
  }

  setMusicMode(playing) {
    this.musicMode = !!playing;
    if (!this.musicMode && this.spineObj && this.patEnjoyTimer <= 0) {
      this.spineObj.rotation = 0;
      this.applyTransform();
    }
  }

  setPatEnjoy(active) {
    this.patEnjoyTimer = active ? 1.5 : 0;
    if (!active && this.spineObj && !this.musicMode) {
      this.spineObj.rotation = 0;
    }
  }

  playCelebration() {
    if (!this.spineObj || !this.animations.length) return;
    const anim = this.findAnim(['victory', 'dance', 'cheer', 'happy', 'touch']);
    if (anim) this.playOneShotEmote(anim);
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

  setTimeScale(speed) {
    this.timeScale = speed;
    if (this.spineObj?.state) this.spineObj.state.timeScale = speed;
  }

  isOneShotPlaying() {
    const cur = this.spineObj?.state?.getCurrent?.(0);
    if (!cur || cur.loop) return false;
    const end = Number(cur.animationEnd) || Number(cur.animation?.duration) || 0;
    if (end <= 0) return false;
    return cur.trackTime < end - 0.04;
  }

  playAnimation(name, loop = true) {
    if (!this.spineObj || !this.animations.includes(name)) return null;
    this.currentAnim = name;
    const entry = this.spineObj.state.setAnimation(0, name, loop);
    if (!loop && this.defaultIdleAnim && this.defaultIdleAnim !== name) {
      this.spineObj.state.addAnimation(0, this.defaultIdleAnim, true, 0);
    }
    return entry;
  }

  playOneShotEmote(name) {
    const entry = this.playAnimation(name, false);
    if (!entry) return;
    const dur = Number(entry?.animation?.duration) || 2.4;
    if (this.isChibi) {
      this.chibiState = 'emote';
      this.roamTargetX = this.roamX;
      this.chibiStateTimer = Math.max(2.2, dur + 0.9);
    }
  }

  playInteraction(zone) {
    if (!this.animations.length) return;
    const nonIdle = this.animations.filter((n) => n !== this.defaultIdleAnim);
    if (this.isChibi) {
      const priorityMap = {
        head: ['touch', 'dance', 'stand2', 'happy', 'cheer', 'victory'],
        pat: ['touch', 'dance', 'stand2', 'happy', 'cheer', 'victory'],
        special: ['skill', 'attack', 'yun', 'dead', 'victory', 'cheer', 'touch'],
        drag: ['tuozhuai', 'drag', 'move'],
        body: ['stand2', 'dance', 'victory', 'cheer', 'touch'],
      };
      const order = priorityMap[zone] || priorityMap.body;
      for (const kw of order) {
        const exact = nonIdle.find((n) => n.toLowerCase() === kw);
        if (exact) {
          this.playOneShotEmote(exact);
          return exact;
        }
        const partial = nonIdle.find((n) => n.toLowerCase().includes(kw));
        if (partial) {
          this.playOneShotEmote(partial);
          return partial;
        }
      }
      const safeFallback = nonIdle.filter(
        (n) => !/(move|walk|run|sit|sleep|zuo)/i.test(n)
      );
      const pool = safeFallback.length ? safeFallback : nonIdle;
      if (!pool.length) return;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      this.playOneShotEmote(pick);
      return pick;
    }

    const zoneKeywords = {
      head: ['head', 'touch_head', 'pat', 'touch'],
      pat: ['head', 'touch_head', 'pat', 'touch'],
      special: ['special', 'touch_special', 'drag', 'touch'],
      drag: ['drag', 'touch_drag', 'touch'],
      body: ['touch', 'tap', 'login', 'drag'],
    };
    const keys = zoneKeywords[zone] || zoneKeywords.body;
    const matched = nonIdle.filter((n) => keys.some((k) => n.toLowerCase().includes(k)));
    const pool = matched.length ? matched : nonIdle;
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    this.playOneShotEmote(pick);
    return pick;
  }

  detectZone(clientX, clientY) {
    if (!this.spineObj) return 'body';
    const bounds = this.spineObj.getBounds();
    if (!bounds || bounds.height <= 0 || bounds.width <= 0) return 'body';
    const relX = (clientX - bounds.x) / bounds.width;
    const relY = (clientY - bounds.y) / bounds.height;
    if (this.isChibi) {
      if (relY <= 0.56 && relX >= 0.14 && relX <= 0.86) return 'head';
      if (relY <= 0.78 && relX >= 0.18 && relX <= 0.82) return 'special';
      return 'body';
    }
    if (relY <= 0.30 && relX >= 0.20 && relX <= 0.80) return 'head';
    if (relY <= 0.56 && relX >= 0.22 && relX <= 0.78) return 'special';
    return 'body';
  }

  setSlotVisible(slotName, visible) {
    if (!this.spineObj?.skeleton) return;
    const slot = this.spineObj.skeleton.findSlot(slotName);
    if (!slot) return;
    if (visible) {
      this.hiddenSlots.delete(slotName);
      slot.color.a = 1;
    } else {
      this.hiddenSlots.add(slotName);
      slot.color.a = 0;
    }
  }

  toggleAutoHideBackground() {
    const bgRegex = /(^|_)(bg|back|background|scene|beijing|floor|wall|sky)(_|$|\d)/i;
    const bgSlots = this.slotNames.filter((n) => bgRegex.test(n));
    if (!bgSlots.length) return { matched: 0, hidden: false };
    const alreadyHidden = bgSlots.every((n) => this.hiddenSlots.has(n));
    for (const n of bgSlots) this.setSlotVisible(n, alreadyHidden);
    return { matched: bgSlots.length, hidden: !alreadyHidden };
  }

  update(deltaMS = 16.67) {
    if (!this.spineObj) return;
    const dt = Math.min(0.1, Math.max(0, (deltaMS || 16.67) * 0.001));
    this.spineObj.update(dt);
    this.musicElapsed += dt;

    if (this.hiddenSlots.size) {
      for (const name of this.hiddenSlots) {
        const slot = this.spineObj.skeleton.findSlot(name);
        if (slot) slot.color.a = 0;
      }
    }

    if (this.patEnjoyTimer > 0 && this.chibiState !== 'drag') {
      this.patEnjoyTimer = Math.max(0, this.patEnjoyTimer - dt);
      this.spineObj.rotation = Math.sin(this.musicElapsed * 9.5) * (this.isChibi ? 0.055 : 0.02);
      if (this.patEnjoyTimer <= 0 && !this.musicMode) {
        this.spineObj.rotation = 0;
      }
      this.clampChibiBottomInStage(this.baseScale * this.userScale, dt);
    } else if (this.musicMode && this.chibiState !== 'drag' && this.chibiState !== 'walk') {
      const s = this.baseScale * this.userScale;
      const wave = Math.sin(this.musicElapsed * 3.1);
      const beat = Math.abs(wave);
      const sway = wave * (this.isChibi ? 0.068 : 0.022);
      const bounce = 1 + beat * (this.isChibi ? 0.024 : 0.01);
      const sy = s * bounce;
      this.spineObj.rotation = sway;
      this.spineObj.scale.set(this.isChibi ? s * this.facing : s, sy);
      this.clampChibiBottomInStage(sy, dt);
      if (this.isChibi) {
        this.spineObj.y -= beat * 3.2;
      }
    } else if (this.spineObj.rotation !== 0) {
      this.spineObj.rotation = 0;
      this.applyTransform();
    } else {
      this.clampChibiBottomInStage(this.baseScale * this.userScale, dt);
    }

    if (!this.isChibi || this.chibiState === 'drag' || this.focusMode || this.docked || this.activityPosture === 'sit') return;
    if (this.isOneShotPlaying()) return;
    this.chibiStateTimer -= dt;

    if (this.chibiState === 'walk') {
      const diff = this.roamTargetX - this.roamX;
      const speed = 28;
      if (Math.abs(diff) <= 1.5 || this.chibiStateTimer <= 0) {
        this.roamX = this.roamTargetX;
        this.chibiState = 'stand';
        this.chibiStateTimer = 4 + Math.random() * 4;
        if (this.defaultIdleAnim) this.playAnimation(this.defaultIdleAnim, true);
        this.applyTransform();
      } else {
        const dir = diff > 0 ? 1 : -1;
        this.facing = dir;
        this.roamX += dir * Math.min(Math.abs(diff), speed * dt);
        this.applyTransform();
      }
      return;
    }

    if (this.chibiStateTimer <= 0) {
      const r = Math.random();
      const walkProb = this.moodKey === 'sleepy' ? 0.14 : this.moodKey === 'sparkling' ? 0.36 : 0.35;
      const sitProb = this.moodKey === 'sleepy' ? 0.80 : this.moodKey === 'sparkling' ? 0.46 : 0.65;
      const emoteProb = this.moodKey === 'sparkling' ? 0.96 : 0.90;
      if (r < walkProb) {
        const nextTarget = Math.round((Math.random() * 2 - 1) * 75);
        if (Math.abs(nextTarget - this.roamX) > 16) {
          this.roamTargetX = nextTarget;
          this.facing = nextTarget >= this.roamX ? 1 : -1;
          this.chibiState = 'walk';
          this.chibiStateTimer = 6.5;
          const moveAnim = this.findAnim(['move', 'walk', 'run']);
          if (moveAnim) this.playAnimation(moveAnim, true);
          this.applyTransform();
        } else {
          this.chibiStateTimer = 3.0;
        }
      } else if (r < sitProb) {
        const restAnim = this.findAnim(['sit', 'sleep', 'zuo']);
        if (restAnim) {
          this.chibiState = 'sit';
          this.chibiStateTimer = 6 + Math.random() * 5;
          this.playAnimation(restAnim, true);
        } else {
          this.chibiStateTimer = 3.5;
        }
      } else if (r < emoteProb) {
        const emotePool = ['dance', 'victory', 'stand2', 'touch', 'cheer', 'happy']
          .map((k) => this.animations.find((n) => n.toLowerCase().includes(k) && n !== this.defaultIdleAnim))
          .filter(Boolean);
        if (emotePool.length) {
          const pick = emotePool[Math.floor(Math.random() * emotePool.length)];
          this.playOneShotEmote(pick);
        } else {
          this.chibiStateTimer = 3.2;
        }
      } else {
        this.chibiState = 'stand';
        this.chibiStateTimer = 4 + Math.random() * 4;
        if (this.defaultIdleAnim) this.playAnimation(this.defaultIdleAnim, true);
      }
    }
  }

  hitTest(clientX, clientY) {
    if (!this.spineObj) return false;
    const bounds = this.spineObj.getBounds();
    const pad = this.isChibi ? 16 : 0;
    return (
      clientX >= bounds.x - pad &&
      clientX <= bounds.x + bounds.width + pad &&
      clientY >= bounds.y - pad &&
      clientY <= bounds.y + bounds.height + pad
    );
  }

  getHitZonesOverlay() {
    const b = this.getBounds();
    if (!b || b.width <= 0 || b.height <= 0) return [];
    const headEnd = this.isChibi ? 0.56 : 0.30;
    const specEnd = this.isChibi ? 0.78 : 0.56;
    return [
      {
        x: b.x + b.width * 0.18,
        y: b.y,
        width: b.width * 0.64,
        height: b.height * headEnd,
        kind: 'head',
        label: '🌸 摸头',
        detail: '点击 / 轻抚',
      },
      {
        x: b.x + b.width * 0.22,
        y: b.y + b.height * headEnd,
        width: b.width * 0.56,
        height: b.height * (specEnd - headEnd),
        kind: 'special',
        label: '💢 特殊',
        detail: '点击特殊',
      },
      {
        x: b.x + b.width * 0.14,
        y: b.y + b.height * specEnd,
        width: b.width * 0.72,
        height: b.height * (1 - specEnd),
        kind: 'body',
        label: '✨ 互动',
        detail: '点击对话',
      },
    ];
  }

  getBounds() {
    return this.spineObj ? this.spineObj.getBounds() : null;
  }

  getAnchorFootPoint() {
    const bottomPad = this.isChibi ? 54 : 14;
    return {
      x: this.stageWidth / 2 + this.offsetX + (this.isChibi ? this.roamX : 0),
      y: this.stageHeight - bottomPad + this.offsetY,
    };
  }

  getBubbleAnchorPoint() {
    if (!this.spineObj) return null;
    if (this.isChibi && this.localBounds) {
      const s = this.baseScale * this.userScale;
      const stableX = this.stageWidth / 2 + this.offsetX + this.roamX;
      const footY = this.getChibiBaseY(s) - this.clampLiftY + this.localBounds.y * s + this.localBounds.height * s;
      const approxHeadY = footY - this.localBounds.height * s * 0.92;
      const wb = this.spineObj.getBounds();
      const headY = wb && wb.height > 10 ? Math.max(wb.y, Math.min(approxHeadY, wb.y + wb.height * 0.35)) : approxHeadY;
      return { x: stableX, y: headY };
    }
    const b = this.spineObj.getBounds();
    if (!b || b.width <= 0 || b.height <= 0) return null;
    return {
      x: this.stageWidth / 2 + this.offsetX,
      y: b.y + Math.min(24, b.height * 0.04),
    };
  }

  getInspector() {
    return {
      mode: this.isChibi ? 'chibi-spine' : 'spine',
      timeScale: this.timeScale,
      expressions: [],
      motions: this.animations.map((name, index) => ({
        group: 'spine',
        index,
        name,
        label: name,
        active: name === this.currentAnim,
      })),
      parts: this.slotNames.slice(0, 80).map((id) => ({
        id,
        visible: !this.hiddenSlots.has(id),
      })),
    };
  }

  destroy() {
    this.destroyed = true;
    const urlToUnload = this.loadedUrl;
    this.loadedUrl = '';
    if (this.spineObj) {
      this.container.removeChild(this.spineObj);
      this.spineObj.destroy({ children: true });
      this.spineObj = null;
    }
    this.container.destroy({ children: true });
    if (urlToUnload && window.PIXI?.Assets?.unload) {
      Promise.resolve(window.PIXI.Assets.unload(urlToUnload)).catch(() => {});
    }
  }
};
