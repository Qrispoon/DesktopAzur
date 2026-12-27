/**
 * StaticAdapter - 高清静态立绘 PNG / Q版小人渲染适配器
 * 支持 Q版待机模式、非透明像素精准包围盒与基于实际人物区域的部位判定
 */
window.StaticAdapter = class StaticAdapter {
  constructor(app, stageWidth, stageHeight) {
    this.app = app;
    this.stageWidth = stageWidth;
    this.stageHeight = stageHeight;
    this.container = new PIXI.Container();
    this.sprite = null;
    this.urls = [];
    this.currentIndex = 0;
    this.userScale = 1;
    this.baseScale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.elapsed = 0;
    this.animMode = null;
    this.animTimer = 0;
    this.isChibi = false;

    this.hitCanvas = document.createElement('canvas');
    this.hitCtx = this.hitCanvas.getContext('2d', { willReadFrequently: true });
    this.hitReady = false;
    this.opaqueBounds = { minX: 0, maxX: 1, minY: 0, maxY: 1 };
    this.facing = 1;
    this.roamX = 0;
    this.roamTargetX = 0;
    this.chibiState = 'stand'; // 'stand' | 'walk' | 'drag'
    this.chibiStateTimer = 4.5;
    this.focusMode = false;
    this.docked = false;
    this.musicMode = false;
    this.patEnjoyTimer = 0;
    this.moodKey = 'happy';
    this.activityPosture = 'normal';
    this.lastLookFlipAt = 0;
    this.isDragging = false;
    this.destroyed = false;
    this.loadSeq = 0;
  }

  async load(urls = [], options = {}) {
    this.isChibi = !!options.isChibi;
    this.urls = (urls || []).filter(Boolean).slice();
    this.currentIndex = 0;
    await this.showIndex(0);
  }

  computeOpaqueBounds(width, height) {
    try {
      const data = this.hitCtx.getImageData(0, 0, width, height).data;
      let minX = width;
      let maxX = -1;
      let minY = height;
      let maxY = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const alpha = data[(y * width + x) * 4 + 3];
          if (alpha > 18) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= minX && maxY >= minY) {
        this.opaqueBounds = {
          minX: minX / width,
          maxX: (maxX + 1) / width,
          minY: minY / height,
          maxY: (maxY + 1) / height,
        };
      } else {
        this.opaqueBounds = { minX: 0, maxX: 1, minY: 0, maxY: 1 };
      }
    } catch {
      this.opaqueBounds = { minX: 0, maxX: 1, minY: 0, maxY: 1 };
    }
  }

  async showIndex(idx) {
    if (!this.urls.length || this.destroyed) return;
    const seq = ++this.loadSeq;
    this.currentIndex = ((idx % this.urls.length) + this.urls.length) % this.urls.length;
    const url = this.urls[this.currentIndex];

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = (err) => reject(err);
      el.src = url;
    });

    if (this.destroyed || seq !== this.loadSeq) return;

    if (this.sprite) {
      this.container.removeChild(this.sprite);
      this.sprite.destroy({ texture: true, baseTexture: true });
      this.sprite = null;
    }

    const texture = PIXI.Texture.from(img);
    if (this.isChibi) {
      texture.baseTexture.mipmap = window.PIXI.MIPMAP_MODES.OFF;
      texture.baseTexture.scaleMode = window.PIXI.SCALE_MODES.LINEAR;
      texture.baseTexture.update();
    } else {
      window.RendererManager.upgradeTextureQuality(texture.baseTexture);
    }

    this.sprite = new PIXI.Sprite(texture);
    this.sprite.anchor.set(0.5, 1);

    if (this.isChibi) {
      // 严禁放大超过 1:1 原始像素，避免 150px 小图被插值发糊
      this.baseScale = Math.min(1, 160 / img.naturalWidth, 176 / img.naturalHeight);
    } else {
      const maxW = 620 * 0.88;
      const maxH = 740 * 0.84;
      this.baseScale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1.5);
    }
    this.applyTransform();
    this.container.addChild(this.sprite);

    const targetW = 160;
    const targetH = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * targetW));
    this.hitCanvas.width = targetW;
    this.hitCanvas.height = targetH;
    this.hitCtx.clearRect(0, 0, targetW, targetH);
    this.hitCtx.drawImage(img, 0, 0, targetW, targetH);
    this.computeOpaqueBounds(targetW, targetH);
    this.hitReady = true;
  }

  applyTransform() {
    if (!this.sprite) return;
    const s = this.baseScale * this.userScale;
    this.sprite.scale.set(s, s);
    const bottomPad = this.isChibi ? 46 : 14;
    this.sprite.position.set(
      this.stageWidth / 2 + this.offsetX,
      this.stageHeight - bottomPad + this.offsetY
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

  setDragging(dragging) {
    this.isDragging = !!dragging;
    if (!this.isChibi) return;
    if (this.isDragging) {
      this.chibiState = 'drag';
    } else if (this.chibiState === 'drag') {
      this.chibiState = 'stand';
      this.chibiStateTimer = 3.5 + Math.random() * 3.5;
    }
  }

  setFocusMode(active) {
    this.focusMode = !!active;
    if (this.focusMode && this.isChibi) {
      this.chibiState = 'stand';
      this.roamTargetX = this.roamX;
    }
  }

  setDocked(docked) {
    this.docked = !!docked;
    if (this.docked && this.isChibi) {
      this.chibiState = 'stand';
      this.roamTargetX = this.roamX;
    }
  }

  setMusicMode(playing) {
    this.musicMode = !!playing;
  }

  setPatEnjoy(active) {
    this.patEnjoyTimer = active ? 1.5 : 0;
  }

  setMoodState(moodKey) {
    this.moodKey = String(moodKey || 'happy');
  }

  setActivityPosture(posture) {
    this.activityPosture = posture === 'sit' ? 'sit' : 'normal';
  }

  lookAt(clientX, clientY) {
    if (!this.isChibi || !this.sprite || this.isDragging || this.chibiState === 'walk' || this.musicMode) return;
    const now = performance.now();
    if (now - this.lastLookFlipAt < 350) return;
    const anchorX = this.stageWidth / 2 + this.offsetX + this.roamX;
    const dx = clientX - anchorX;
    if (Math.abs(dx) < 28) return;
    const nextFacing = dx > 0 ? 1 : -1;
    if (nextFacing !== this.facing) {
      this.facing = nextFacing;
      this.lastLookFlipAt = now;
    }
  }

  isIdle() {
    if (!this.sprite) return false;
    if (this.isDragging || this.animMode || this.patEnjoyTimer > 0) return false;
    if (this.isChibi && (this.chibiState === 'walk' || this.chibiState === 'drag')) return false;
    return true;
  }

  playCelebration() {
    this.animMode = 'celebrate';
    this.animTimer = 0;
  }

  update(deltaMS) {
    if (!this.sprite) return;
    const dt = Math.min(0.1, Math.max(0, (deltaMS || 16.67) * 0.001));
    this.elapsed += dt;
    const s = this.baseScale * this.userScale;
    const fx = this.isChibi ? this.facing : 1;
    const rx = this.isChibi ? this.roamX : 0;
    const bx = this.stageWidth / 2 + this.offsetX + rx;
    const bottomPad = this.isChibi ? 46 : 14;
    const by = this.stageHeight - bottomPad + this.offsetY;

    if (this.animMode === 'celebrate') {
      this.animTimer += dt;
      const t = Math.min(1, this.animTimer / 0.85);
      const jump = Math.abs(Math.sin(t * Math.PI * 2)) * (this.isChibi ? 26 : 18);
      const squash = 1 + Math.sin(t * Math.PI * 4) * (this.isChibi ? 0.07 : 0.035);
      this.sprite.position.set(bx, by - jump);
      this.sprite.scale.set(s * fx * (2 - squash), s * squash);
      this.sprite.rotation = Math.sin(t * Math.PI * 2) * 0.05;
      if (t >= 1) {
        this.animMode = null;
        this.sprite.rotation = 0;
      }
      return;
    }

    if (this.animMode === 'poke') {
      this.animTimer += dt;
      const t = Math.min(1, this.animTimer / 0.42);
      const jump = Math.sin(t * Math.PI) * (this.isChibi ? 18 : 14);
      const squash = 1 + Math.sin(t * Math.PI * 2) * (this.isChibi ? 0.06 : 0.032);
      this.sprite.position.set(bx, by - jump);
      this.sprite.scale.set(s * fx * (2 - squash), s * squash);
      this.sprite.rotation = 0;
      if (t >= 1) this.animMode = null;
      return;
    }

    if (this.animMode === 'pat') {
      this.animTimer += dt;
      const t = Math.min(1, this.animTimer / 0.55);
      this.sprite.rotation = Math.sin(t * Math.PI * 2) * (this.isChibi ? 0.08 : 0.04);
      this.sprite.position.set(bx, by + 2);
      this.sprite.scale.set(s * fx, s * 0.985);
      if (t >= 1) {
        this.animMode = null;
        this.sprite.rotation = 0;
      }
      return;
    }

    if (this.isChibi) {
      if (this.isDragging) {
        this.sprite.rotation = Math.sin(this.elapsed * 9) * 0.14;
        this.sprite.position.set(bx, by - 10);
        this.sprite.scale.set(s * fx, s * 1.03);
        return;
      }

      if (!this.focusMode && !this.docked) {
        this.chibiStateTimer -= dt;
        if (this.chibiState === 'walk') {
          const diff = this.roamTargetX - this.roamX;
          const speed = 26;
          if (Math.abs(diff) <= 1.5 || this.chibiStateTimer <= 0) {
            this.roamX = this.roamTargetX;
            this.chibiState = 'stand';
            this.chibiStateTimer = 4.5 + Math.random() * 5;
          } else {
            const dir = diff > 0 ? 1 : -1;
            this.facing = dir;
            this.roamX += dir * Math.min(Math.abs(diff), speed * dt);
          }
          const hop = Math.abs(Math.sin(this.elapsed * 9.5)) * 7;
          this.sprite.rotation = Math.sin(this.elapsed * 9.5) * 0.06;
          this.sprite.position.set(this.stageWidth / 2 + this.offsetX + this.roamX, by - hop);
          this.sprite.scale.set(s * this.facing, s);
          return;
        }
        if (this.chibiStateTimer <= 0) {
          const nextTarget = Math.round((Math.random() * 2 - 1) * 68);
          if (Math.random() < 0.58 && Math.abs(nextTarget - this.roamX) > 16) {
            this.roamTargetX = nextTarget;
            this.facing = nextTarget >= this.roamX ? 1 : -1;
            this.chibiState = 'walk';
            this.chibiStateTimer = 6;
          } else {
            this.chibiStateTimer = 4 + Math.random() * 4;
          }
        }
      }

      if (this.patEnjoyTimer > 0) {
        this.patEnjoyTimer = Math.max(0, this.patEnjoyTimer - dt);
        this.sprite.rotation = Math.sin(this.elapsed * 9.5) * 0.06;
        this.sprite.position.set(bx, by + 2);
        this.sprite.scale.set(s * fx, s * 0.985);
        return;
      }

      if (this.musicMode) {
        const wave = Math.sin(this.elapsed * 3.1);
        const beat = Math.abs(wave);
        this.sprite.rotation = wave * 0.068;
        this.sprite.position.set(bx, by - beat * 4.2);
        this.sprite.scale.set(s * fx * (1 + beat * 0.02), s * (1 - beat * 0.02));
        return;
      }

      const quiet = this.focusMode || this.docked || this.activityPosture === 'sit' || this.moodKey === 'sleepy';
      const bob = Math.abs(Math.sin(this.elapsed * (quiet ? 1.5 : 2.1)));
      this.sprite.rotation = Math.sin(this.elapsed * 1.05) * (quiet ? 0.008 : 0.015);
      this.sprite.position.set(bx, by - bob * (quiet ? 2 : 3.5));
      this.sprite.scale.set(s * fx * (1 + bob * 0.012), s * (1 - bob * 0.012));
    } else {
      if (this.musicMode) {
        const wave = Math.sin(this.elapsed * 3.1);
        const beat = Math.abs(wave);
        this.sprite.rotation = wave * 0.022;
        this.sprite.position.set(bx, by - beat * 3.0);
        this.sprite.scale.set(s, s * (1 + beat * 0.01));
        return;
      }
      const breath = Math.sin(this.elapsed * 1.65);
      this.sprite.rotation = 0;
      this.sprite.position.set(bx, by - breath * 2.5);
      this.sprite.scale.set(s, s * (1 + breath * 0.006));
    }
  }

  playInteraction(zone) {
    this.animMode = zone === 'head' || zone === 'pat' ? 'pat' : 'poke';
    this.animTimer = 0;
    if (!this.isChibi && this.urls.length > 1) {
      this.showIndex(this.currentIndex + 1).catch(() => {});
    }
  }

  detectZone(clientX, clientY) {
    if (!this.sprite) return 'body';
    const bounds = this.sprite.getBounds();
    if (!bounds || bounds.height <= 0 || bounds.width <= 0) return 'body';
    const nx = (clientX - bounds.x) / bounds.width;
    const ny = (clientY - bounds.y) / bounds.height;
    const ob = this.opaqueBounds;
    const oh = Math.max(0.05, ob.maxY - ob.minY);
    const ow = Math.max(0.05, ob.maxX - ob.minX);
    const relX = (nx - ob.minX) / ow;
    const relY = (ny - ob.minY) / oh;

    if (relY <= (this.isChibi ? 0.56 : 0.30) && relX >= 0.14 && relX <= 0.86) return 'head';
    if (relY <= (this.isChibi ? 0.78 : 0.58) && relX >= 0.18 && relX <= 0.82) return 'special';
    return 'body';
  }

  hitTest(clientX, clientY) {
    if (!this.sprite) return false;
    if (this.isChibi) {
      const b = this.getBounds();
      if (!b) return false;
      const pad = 16;
      return (
        clientX >= b.x - pad &&
        clientX <= b.x + b.width + pad &&
        clientY >= b.y - pad &&
        clientY <= b.y + b.height + pad
      );
    }
    const bounds = this.sprite.getBounds();
    if (
      clientX < bounds.x ||
      clientX > bounds.x + bounds.width ||
      clientY < bounds.y ||
      clientY > bounds.y + bounds.height
    ) {
      return false;
    }
    if (!this.hitReady) return true;
    try {
      const rx = (clientX - bounds.x) / bounds.width;
      const ry = (clientY - bounds.y) / bounds.height;
      const px = Math.min(this.hitCanvas.width - 1, Math.max(0, Math.floor(rx * this.hitCanvas.width)));
      const py = Math.min(this.hitCanvas.height - 1, Math.max(0, Math.floor(ry * this.hitCanvas.height)));
      return this.hitCtx.getImageData(px, py, 1, 1).data[3] > 18;
    } catch {
      return true;
    }
  }

  getHitZonesOverlay() {
    const b = this.getBounds();
    if (!b || b.width <= 0 || b.height <= 0) return [];
    const headEnd = this.isChibi ? 0.56 : 0.30;
    const specEnd = this.isChibi ? 0.78 : 0.58;
    return [
      {
        x: b.x + b.width * 0.14,
        y: b.y,
        width: b.width * 0.72,
        height: b.height * headEnd,
        kind: 'head',
        label: '🌸 摸头',
        detail: '点击 / 轻抚',
      },
      {
        x: b.x + b.width * 0.18,
        y: b.y + b.height * headEnd,
        width: b.width * 0.64,
        height: b.height * (specEnd - headEnd),
        kind: 'special',
        label: '💢 特殊',
        detail: '点击特殊',
      },
      {
        x: b.x + b.width * 0.10,
        y: b.y + b.height * specEnd,
        width: b.width * 0.80,
        height: b.height * (1 - specEnd),
        kind: 'body',
        label: '✨ 互动',
        detail: '点击对话',
      },
    ];
  }

  getBounds() {
    if (!this.sprite) return null;
    const b = this.sprite.getBounds();
    if (!this.hitReady) return b;
    const ob = this.opaqueBounds;
    const flipped = this.isChibi && this.facing < 0;
    const minX = flipped ? 1 - ob.maxX : ob.minX;
    const maxX = flipped ? 1 - ob.minX : ob.maxX;
    return {
      x: b.x + b.width * minX,
      y: b.y + b.height * ob.minY,
      width: b.width * (maxX - minX),
      height: b.height * (ob.maxY - ob.minY),
    };
  }

  getAnchorFootPoint() {
    const bottomPad = this.isChibi ? 46 : 14;
    return {
      x: this.stageWidth / 2 + this.offsetX + (this.isChibi ? this.roamX : 0),
      y: this.stageHeight - bottomPad + this.offsetY,
    };
  }

  getBubbleAnchorPoint() {
    const b = this.getBounds();
    if (!b || b.width <= 0 || b.height <= 0) return null;
    return {
      x: b.x + b.width / 2,
      y: b.y,
    };
  }

  getInspector() {
    return {
      mode: this.isChibi ? 'chibi' : 'static',
      expressions: this.isChibi
        ? []
        : this.urls.map((_u, idx) => ({
            index: idx,
            label: `差分 #${idx + 1}`,
            active: idx === this.currentIndex,
          })),
      motions: [],
      parts: [],
    };
  }

  destroy() {
    this.destroyed = true;
    this.loadSeq += 1;
    if (this.sprite) {
      this.sprite.destroy({ texture: true, baseTexture: true });
      this.sprite = null;
    }
    if (this.hitCanvas) {
      this.hitCanvas.width = 0;
      this.hitCanvas.height = 0;
    }
    this.container.destroy({ children: true });
  }
};
