/**
 * RendererManager - 高清三合一桌宠渲染引擎统一调度器
 * 支持 Q版待机 / Live2D / Spine / Static 切换、精准部位判定与首帧封面截图捕获
 */
window.RendererManager = class RendererManager {
  constructor(mountEl) {
    // 全局默认纹理过滤策略：清晰度与显存占用平衡（避免老旧核显 16x 异常）
    if (window.PIXI?.BaseTexture?.defaultOptions) {
      window.PIXI.BaseTexture.defaultOptions.mipmap = window.PIXI.MIPMAP_MODES.ON;
      window.PIXI.BaseTexture.defaultOptions.scaleMode = window.PIXI.SCALE_MODES.LINEAR;
      window.PIXI.BaseTexture.defaultOptions.anisotropicLevel = 4;
    }

    this.mountEl = mountEl;
    this.width = mountEl.clientWidth || 620;
    this.height = mountEl.clientHeight || 740;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));

    this.app = new PIXI.Application({
      width: this.width,
      height: this.height,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: dpr,
      // 严禁开启 preserveDrawingBuffer: true，否则 Windows ANGLE 禁用 Flip-Model 交换链极易在隐藏/出屏后残留永久黑块
      preserveDrawingBuffer: false,
    });
    this.app.ticker.maxFPS = 60;
    this.app.ticker.minFPS = 10;
    this.app.view.style.width = '100%';
    this.app.view.style.height = '100%';
    this.app.view.style.display = 'block';
    this.mountEl.innerHTML = '';
    this.mountEl.appendChild(this.app.view);

    this.adapter = null;
    this.loadToken = 0;
    this.mode = 'static';
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.onTick = null;
    this.suspended = false;
    this.lastDescriptor = null;
    this.lastOptions = null;
    this.onContextRestored = null;

    this.app.view.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      try {
        this.app.ticker.stop();
      } catch {}
    });
    this.app.view.addEventListener('webglcontextrestored', () => {
      if (!this.suspended) {
        try {
          this.app.ticker.start();
        } catch {}
      }
      if (typeof this.onContextRestored === 'function') {
        this.onContextRestored();
      } else if (this.lastDescriptor) {
        this.loadModel(this.lastDescriptor, this.lastOptions || {}).catch(() => {});
      }
    });

    this.app.ticker.add(() => {
      if (this.adapter && typeof this.adapter.update === 'function') {
        this.adapter.update(this.app.ticker.deltaMS);
      }
      if (typeof this.onTick === 'function') {
        this.onTick();
      }
    });
  }

  static upgradeTextureQuality(baseTexture) {
    if (!baseTexture) return;
    baseTexture.mipmap = window.PIXI.MIPMAP_MODES.ON;
    baseTexture.scaleMode = window.PIXI.SCALE_MODES.LINEAR;
    baseTexture.anisotropicLevel = 4;
    if (typeof baseTexture.update === 'function') {
      baseTexture.update();
    }
  }

  setSuspended(paused) {
    const next = !!paused;
    if (this.suspended === next) return;
    this.suspended = next;
    try {
      if (next) this.app.ticker.stop();
      else this.app.ticker.start();
    } catch {}
  }

  setTargetFPS(fps) {
    const safe = Math.max(15, Math.min(120, Number(fps) || 60));
    if (this.app?.ticker) {
      this.app.ticker.maxFPS = safe;
    }
  }

  clearAdapter() {
    if (this.adapter) {
      if (this.adapter.container) {
        this.app.stage.removeChild(this.adapter.container);
      }
      this.adapter.destroy();
      this.adapter = null;
    }
    if (this.app?.stage?.children?.length) {
      this.app.stage.removeChildren();
    }
  }

  async loadModel(descriptor, options = {}) {
    const token = ++this.loadToken;
    this.lastDescriptor = descriptor;
    this.lastOptions = options;
    this.clearAdapter();
    const displayMode = options.displayMode || 'full';
    const chibiCandidate =
      descriptor.chibiUrl || descriptor.previewUrl || (descriptor.urls || [])[0] || '';

    this.offsetX = 0;
    this.offsetY = 0;

    const commitAdapter = (adapter, nextMode) => {
      if (token !== this.loadToken) {
        try {
          adapter.destroy();
        } catch {}
        return null;
      }
      this.clearAdapter();
      this.mode = nextMode;
      adapter.setScale(this.scale);
      this.app.stage.addChild(adapter.container);
      this.adapter = adapter;
      return this.getInspector();
    };

    if (displayMode === 'chibi') {
      if (descriptor.chibiSpineEntryUrl) {
        const adapter = new window.SpineAdapter(this.app, this.width, this.height);
        await adapter.load(descriptor.chibiSpineEntryUrl, { isChibi: true });
        return commitAdapter(adapter, 'chibi-spine');
      }
      if (chibiCandidate) {
        const adapter = new window.StaticAdapter(this.app, this.width, this.height);
        await adapter.load([chibiCandidate], { isChibi: true });
        return commitAdapter(adapter, 'chibi');
      }
    }

    const { type } = descriptor;

    if (type === 'live2d') {
      const adapter = new window.Live2DAdapter(this.app, this.width, this.height);
      await adapter.load(descriptor.entryUrl);
      return commitAdapter(adapter, 'live2d');
    } else if (type === 'spine') {
      const adapter = new window.SpineAdapter(this.app, this.width, this.height);
      await adapter.load(descriptor.entryUrl);
      return commitAdapter(adapter, 'spine');
    } else {
      const adapter = new window.StaticAdapter(this.app, this.width, this.height);
      await adapter.load(descriptor.urls || [], { isChibi: false });
      return commitAdapter(adapter, type || 'static');
    }
  }

  setScale(scale) {
    this.scale = scale;
    this.adapter?.setScale?.(scale);
  }

  resize(width, height) {
    const w = Math.max(1, Math.round(width || this.mountEl.clientWidth || 620));
    const h = Math.max(1, Math.round(height || this.mountEl.clientHeight || 740));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.app.renderer.resize(w, h);
    this.adapter?.setStageSize?.(w, h);
  }

  addOffset(dx, dy) {
    const prevX = this.offsetX;
    const prevY = this.offsetY;
    this.offsetX += dx;
    this.offsetY += dy;
    this.adapter?.setOffset?.(this.offsetX, this.offsetY);

    // 防止 Shift+拖拽把角色（尤其是 Q 版）拖出透明窗口画布边界导致裁切或丢失
    const b = this.getBounds();
    if (b && b.width > 0 && b.height > 0 && this.width > 0 && this.height > 0) {
      const isChibi = this.mode === 'chibi' || this.mode === 'chibi-spine';
      let fixX = 0;
      let fixY = 0;
      if (isChibi) {
        const pad = 8;
        if (b.x < pad) fixX = pad - b.x;
        else if (b.x + b.width > this.width - pad) fixX = this.width - pad - (b.x + b.width);
        if (b.y < pad) fixY = pad - b.y;
        else if (b.y + b.height > this.height - pad) fixY = this.height - pad - (b.y + b.height);
      } else {
        const minVisible = 80;
        if (b.x + b.width < minVisible) fixX = minVisible - (b.x + b.width);
        else if (b.x > this.width - minVisible) fixX = this.width - minVisible - b.x;
        if (b.y + b.height < minVisible) fixY = minVisible - (b.y + b.height);
        else if (b.y > this.height - minVisible) fixY = this.height - minVisible - b.y;
      }
      if (fixX !== 0 || fixY !== 0) {
        // 若单方向画布比角色还小，避免抖动回退到上一次偏移
        if (isChibi && b.width > this.width - 16) this.offsetX = prevX;
        else this.offsetX += fixX;
        if (isChibi && b.height > this.height - 16) this.offsetY = prevY;
        else this.offsetY += fixY;
        this.adapter?.setOffset?.(this.offsetX, this.offsetY);
      }
    }
  }

  resetView() {
    this.offsetX = 0;
    this.offsetY = 0;
    this.scale = 1;
    this.adapter?.setOffset?.(0, 0);
    this.adapter?.setScale?.(1);
  }

  onPointerMove(clientX, clientY) {
    if (this.mode === 'live2d') {
      this.adapter?.lookAt?.(clientX, clientY);
    }
  }

  hitTest(clientX, clientY) {
    if (!this.adapter) return false;
    return this.adapter.hitTest(clientX, clientY);
  }

  detectBodyZone(clientX, clientY) {
    if (typeof this.adapter?.detectZone === 'function') {
      return this.adapter.detectZone(clientX, clientY);
    }
    const bounds = this.getBounds();
    if (!bounds || bounds.height <= 0) return 'body';
    const relY = (clientY - bounds.y) / bounds.height;
    if (relY <= 0.30) return 'head';
    if (relY <= 0.56) return 'special';
    return 'body';
  }

  getBounds() {
    return this.adapter?.getBounds?.() || null;
  }

  getAnchorFootPoint() {
    return this.adapter?.getAnchorFootPoint?.() || null;
  }

  getHitZonesOverlay() {
    return this.adapter?.getHitZonesOverlay?.() || [];
  }

  playInteraction(zone) {
    return this.adapter?.playInteraction?.(zone) || '';
  }

  setDragging(dragging) {
    this.adapter?.setDragging?.(!!dragging);
  }

  setFocusMode(active) {
    this.adapter?.setFocusMode?.(!!active);
  }

  setDocked(docked) {
    this.adapter?.setDocked?.(!!docked);
  }

  setMusicMode(playing) {
    this.adapter?.setMusicMode?.(!!playing);
  }

  setPatEnjoy(active) {
    this.adapter?.setPatEnjoy?.(!!active);
  }

  playCelebration() {
    this.adapter?.playCelebration?.();
  }

  /**
   * 捕获当前渲染模型首帧作为正式封面 PNG DataURL（最大边 360px）
   */
  capturePreviewDataUrl() {
    if (!this.adapter?.container || !this.app?.renderer?.extract?.canvas) return '';
    try {
      const rawCanvas = this.app.renderer.extract.canvas(this.adapter.container);
      if (!rawCanvas || rawCanvas.width < 10 || rawCanvas.height < 10) return '';
      const maxEdge = 360;
      const ratio = Math.min(1, maxEdge / Math.max(rawCanvas.width, rawCanvas.height));
      const outW = Math.max(1, Math.round(rawCanvas.width * ratio));
      const outH = Math.max(1, Math.round(rawCanvas.height * ratio));
      const out = document.createElement('canvas');
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext('2d');
      ctx.drawImage(rawCanvas, 0, 0, outW, outH);
      return out.toDataURL('image/png');
    } catch {
      return '';
    }
  }

  getInspector() {
    return (
      this.adapter?.getInspector?.() || {
        mode: this.mode,
        expressions: [],
        motions: [],
        parts: [],
      }
    );
  }
};
