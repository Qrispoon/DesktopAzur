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
    const preferDiscreteGpu = new URLSearchParams(window.location.search).get('preferDiscreteGpu') === '1';
    this.powerPreference = preferDiscreteGpu ? 'high-performance' : 'default';
    this.resolution = dpr;

    this.app = new PIXI.Application({
      width: this.width,
      height: this.height,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: dpr,
      powerPreference: this.powerPreference,
      // 严禁开启 preserveDrawingBuffer: true，否则 Windows ANGLE 禁用 Flip-Model 交换链极易在隐藏/出屏后残留永久黑块
      preserveDrawingBuffer: false,
    });
    this.app.ticker.maxFPS = 0;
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
    this.targetFPS = 0;
    this.lastDescriptor = null;
    this.lastOptions = null;
    this.onContextRestored = null;
    this.contextLost = false;
    this.contextLostTimer = null;

    this.app.view.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.log('ERROR', 'WEBGL', 'WebGL 上下文丢失 (webglcontextlost)', {
        mode: this.mode,
        width: this.width,
        height: this.height,
        scale: this.scale,
      });
      try {
        this.app.ticker.stop();
      } catch {}
      clearTimeout(this.contextLostTimer);
      this.contextLostTimer = setTimeout(() => {
        this.contextLostTimer = null;
        if (!this.contextLost || this.suspended) return;
        this.log('WARN', 'WEBGL', 'WebGL 上下文丢失超时未派发恢复事件，尝试主动重建模型');
        if (typeof this.onContextRestored === 'function') {
          this.onContextRestored();
        } else if (this.lastDescriptor) {
          this.loadModel(this.lastDescriptor, this.lastOptions || {}).catch(() => {});
        }
      }, 4500);
    });
    this.app.view.addEventListener('webglcontextrestored', () => {
      clearTimeout(this.contextLostTimer);
      this.contextLostTimer = null;
      this.contextLost = false;
      this.log('WARN', 'WEBGL', 'WebGL 上下文已恢复 (webglcontextrestored)', {
        mode: this.mode,
        suspended: this.suspended,
      });
      try {
        window.PIXI?.utils?.clearTextureCache?.();
      } catch {}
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

    this.logWebGLInitInfo(dpr);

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

  log(level, tag, message, data = null) {
    try {
      window.desktopAzur?.logEvent?.(level, tag, message, data);
    } catch {}
  }

  logWebGLInitInfo(resolution) {
    try {
      const gl = this.app?.renderer?.gl;
      let glVendor = '';
      let glRenderer = '';
      let maxTextureSize = 0;
      let webglVersion = '';
      if (gl) {
        webglVersion = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? 'WebGL2' : 'WebGL1';
        maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          glVendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '';
          glRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '';
        } else {
          glVendor = gl.getParameter(gl.VENDOR) || '';
          glRenderer = gl.getParameter(gl.RENDERER) || '';
        }
      }
      this.log('INFO', 'WEBGL', 'PIXI WebGL 渲染器初始化完成', {
        webglVersion,
        glVendor,
        glRenderer,
        maxTextureSize,
        devicePixelRatio: window.devicePixelRatio || 1,
        resolution,
        stageWidth: this.width,
        stageHeight: this.height,
        canvasPixelW: this.app?.view?.width || 0,
        canvasPixelH: this.app?.view?.height || 0,
        powerPreference: this.powerPreference,
        preserveDrawingBuffer: false,
        maxFPS: this.app?.ticker?.maxFPS,
      });
    } catch (err) {
      this.log('WARN', 'WEBGL', '采集 WebGL 初始化信息失败', { error: err?.message || String(err) });
    }
  }

  setSuspended(paused) {
    const next = !!paused;
    if (this.suspended === next) return;
    this.suspended = next;
    this.log('INFO', 'RENDER', next ? '渲染循环挂起 (ticker.stop)' : '渲染循环恢复 (ticker.start)', {
      mode: this.mode,
    });
    try {
      if (next) {
        this.app.ticker.stop();
        const gl = this.app?.renderer?.gl;
        if (gl && !this.contextLost) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      } else if (!this.contextLost) {
        this.app.ticker.start();
        try {
          this.app.renderer.render(this.app.stage);
        } catch {}
      }
    } catch {}
  }

  setTargetFPS(fps) {
    const n = Number(fps);
    const allowed = [0, 30, 60, 120, 144, 165, 240];
    const safe = allowed.includes(n) ? n : 0;
    this.targetFPS = safe;
    if (!this.app?.ticker) return;
    if (safe <= 0) {
      this.app.ticker.maxFPS = 0;
    } else {
      // 绕过 PIXI v7 `const n = t - this._lastFrame | 0; if (n < _minElapsedMS) return;`
      // 的向下取整掉帧 Bug：给 _minElapsedMS 留 1ms 容差（如 60fps -> 15ms，60Hz/120Hz 均稳锁 60fps）
      this.app.ticker._minElapsedMS = Math.max(1, Math.floor(1000 / safe) - 1);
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
    const t0 = performance.now();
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
        this.log('INFO', 'RENDER', '模型加载竞态取消，销毁过期适配器', {
          nextMode,
          skinId: descriptor?.id,
        });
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
      const b = this.getBounds();
      this.log('INFO', 'RENDER', '模型加载成功', {
        skinId: descriptor?.id,
        skinType: descriptor?.type,
        displayMode,
        mode: nextMode,
        costMs: Math.round(performance.now() - t0),
        scale: this.scale,
        bounds: b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null,
      });
      return this.getInspector();
    };

    try {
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
    } catch (err) {
      this.log('ERROR', 'RENDER', '模型加载失败', {
        skinId: descriptor?.id,
        skinType: descriptor?.type,
        displayMode,
        entryUrl: descriptor?.entryUrl || descriptor?.chibiSpineEntryUrl || chibiCandidate || '',
        costMs: Math.round(performance.now() - t0),
        error: err?.message || String(err),
      });
      throw err;
    }
  }

  setScale(scale) {
    this.scale = scale;
    this.adapter?.setScale?.(scale);
  }

  resize(width, height) {
    const w = Math.max(1, Math.round(width || this.mountEl.clientWidth || 620));
    const h = Math.max(1, Math.round(height || this.mountEl.clientHeight || 740));
    const nextDpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    if (w === this.width && h === this.height && nextDpr === this.resolution) return;
    this.width = w;
    this.height = h;
    this.resolution = nextDpr;
    if (this.app?.renderer) {
      this.app.renderer.resolution = nextDpr;
      this.app.renderer.resize(w, h);
    }
    this.adapter?.setStageSize?.(w, h);
    this.log('INFO', 'RENDER', '渲染画布尺寸变更', {
      width: w,
      height: h,
      dpr: window.devicePixelRatio || 1,
      resolution: this.app?.renderer?.resolution,
    });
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
    if (this.mode === 'live2d' || this.mode === 'chibi-spine' || this.mode === 'chibi') {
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

  getBubbleAnchorPoint() {
    if (typeof this.adapter?.getBubbleAnchorPoint === 'function') {
      return this.adapter.getBubbleAnchorPoint();
    }
    const b = this.getBounds();
    if (!b || b.width <= 0 || b.height <= 0) return null;
    return { x: b.x + b.width / 2, y: b.y };
  }

  isIdle() {
    if (!this.adapter) return false;
    if (typeof this.adapter.isIdle === 'function') return !!this.adapter.isIdle();
    return true;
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

  setMoodState(moodKey) {
    this.adapter?.setMoodState?.(moodKey);
  }

  setActivityPosture(posture) {
    this.adapter?.setActivityPosture?.(posture);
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
