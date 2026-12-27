const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');

/**
 * DesktopSensor - 基于预编译轻量原生工具 build/DesktopSensor.exe 的桌面窗口与媒体感知桥接
 * 特性：
 * - 零 PowerShell / 零运行期 Add-Type 编译，消除杀软误报与启动延迟
 * - 完整 error / stdin EPIPE 监听，永不向主进程抛出未捕获异常
 * - inFlight 超时看门狗，防止异常环境下永久僵死
 * - 上报 dpiAware 标志，避免旧版 Windows 坐标二次缩放错位
 */
class DesktopSensor extends EventEmitter {
  constructor(options = {}) {
    super();
    this.customExePath = options.exePath || '';
    this.logger = options.logger || null;
    this.proc = null;
    this.timer = null;
    this.restartTimer = null;
    this.inFlightTimer = null;
    this.stopped = false;
    this.ready = false;
    this.dpiAware = true;
    this.inFlight = false;
    this.fastMode = false;
    this.lastMediaAt = 0;
    this.buffer = '';
    this.restartCount = 0;
    this.snapshot = {
      dpiAware: true,
      fg: null,
      windows: [],
      media: { playing: false, source: '' },
    };
  }

  resolveSensorExe() {
    const candidates = [
      this.customExePath,
      path.join(process.resourcesPath || '', 'DesktopSensor.exe'),
      path.join(process.resourcesPath || '', 'build', 'DesktopSensor.exe'),
      path.resolve(__dirname, '..', '..', 'build', 'DesktopSensor.exe'),
      path.join(process.cwd(), 'build', 'DesktopSensor.exe'),
    ].filter(Boolean);
    return candidates.find((p) => {
      try {
        return fs.existsSync(p) && fs.statSync(p).isFile();
      } catch {
        return false;
      }
    }) || '';
  }

  start() {
    if (process.platform !== 'win32') return;
    if (this.proc) return;
    this.stopped = false;
    this.restartCount = 0;
    this.spawnBridge();
  }

  spawnBridge() {
    if (this.stopped) return;
    clearTimeout(this.restartTimer);
    this.restartTimer = null;
    clearTimeout(this.inFlightTimer);
    this.inFlightTimer = null;
    this.ready = false;
    this.inFlight = false;
    this.buffer = '';

    const exePath = this.resolveSensorExe();
    if (!exePath) {
      console.warn('[DesktopSensor] 未找到预编译 DesktopSensor.exe，桌面窗口吸附与媒体感知已静默停用');
      this.logger?.warn('SENSOR', '未找到预编译 DesktopSensor.exe，桌面感知停用');
      return;
    }
    this.logger?.info('SENSOR', '启动原生桌面感知工具', { exePath });

    try {
      const child = spawn(exePath, [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.proc = child;

      child.on('error', (err) => {
        console.warn('[DesktopSensor] 子进程启动失败:', err?.message || err);
        this.logger?.error('SENSOR', 'DesktopSensor 子进程启动失败', { error: err?.message || String(err) });
        if (this.proc === child) this.proc = null;
        this.ready = false;
        this.inFlight = false;
        clearTimeout(this.inFlightTimer);
        clearTimeout(this.timer);
      });

      child.stdin.on('error', () => {
        // 静默吞掉管道关闭时的 EPIPE
        this.inFlight = false;
      });

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        this.buffer += chunk;
        // 防止异常噪声导致缓冲无限膨胀
        if (this.buffer.length > 512 * 1024) {
          this.buffer = this.buffer.slice(-64 * 1024);
        }
        let idx;
        while ((idx = this.buffer.indexOf('\n')) >= 0) {
          const rawLine = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (!rawLine || !rawLine.startsWith('{')) continue;
          try {
            const msg = JSON.parse(rawLine);
            if (msg.ready) {
              this.ready = true;
              this.dpiAware = msg.dpiAware !== false;
              this.restartCount = 0;
              this.logger?.info('SENSOR', 'DesktopSensor 就绪', { dpiAware: this.dpiAware });
              this.pollNow(true);
              this.scheduleNext();
            } else {
              this.inFlight = false;
              clearTimeout(this.inFlightTimer);
              this.inFlightTimer = null;
              this.dpiAware = msg.dpiAware !== false;
              this.snapshot = {
                dpiAware: this.dpiAware,
                fg: msg.fg || null,
                windows: Array.isArray(msg.windows) ? msg.windows : [],
                media: msg.media || { playing: false, source: '' },
              };
              this.emit('sample', this.snapshot);
            }
          } catch {
            this.inFlight = false;
            clearTimeout(this.inFlightTimer);
            this.inFlightTimer = null;
          }
        }
      });

      child.stderr.on('data', () => {
        // 忽略 stderr 噪声
      });

      child.on('exit', () => {
        if (this.proc === child) this.proc = null;
        this.ready = false;
        this.inFlight = false;
        clearTimeout(this.inFlightTimer);
        this.inFlightTimer = null;
        clearTimeout(this.timer);
        this.timer = null;
        if (!this.stopped && this.restartCount < 4) {
          this.restartCount += 1;
          clearTimeout(this.restartTimer);
          this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            this.spawnBridge();
          }, 2000 * this.restartCount);
        }
      });
    } catch (err) {
      console.warn('[DesktopSensor] spawnBridge 异常:', err?.message || err);
      this.proc = null;
    }
  }

  setFastMode(fast) {
    const next = !!fast;
    if (this.fastMode === next) return;
    this.fastMode = next;
    if (this.ready) {
      this.pollNow(false);
      this.scheduleNext();
    }
  }

  scheduleNext() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.stopped || !this.ready) return;
    const intervalMs = this.fastMode ? 120 : 1400;
    this.timer = setTimeout(() => {
      this.pollNow(false);
      this.scheduleNext();
    }, intervalMs);
  }

  pollNow(forceMedia = false) {
    if (!this.ready || !this.proc || this.proc.killed || this.inFlight) return;
    const now = Date.now();
    const withMedia = forceMedia || now - this.lastMediaAt >= 1350;
    if (withMedia) this.lastMediaAt = now;
    this.inFlight = true;

    clearTimeout(this.inFlightTimer);
    this.inFlightTimer = setTimeout(() => {
      if (!this.inFlight) return;
      this.inFlight = false;
      this.logger?.warn('SENSOR', 'DesktopSensor 轮询超时 (4.5s)，尝试重启自愈');
      // 看门狗超时：温和重建子进程以自愈
      if (this.proc && !this.proc.killed) {
        try {
          this.proc.kill();
        } catch {}
      }
    }, 4500);

    try {
      this.proc.stdin.write(`POLL ${process.pid} ${withMedia ? '1' : '0'}\n`, 'utf8');
    } catch {
      this.inFlight = false;
      clearTimeout(this.inFlightTimer);
      this.inFlightTimer = null;
    }
  }

  getSnapshot() {
    return this.snapshot;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    clearTimeout(this.restartTimer);
    this.restartTimer = null;
    clearTimeout(this.inFlightTimer);
    this.inFlightTimer = null;
    this.ready = false;
    this.inFlight = false;
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      try {
        p.stdin.write('EXIT\n', 'utf8');
      } catch {}
      try {
        p.kill();
      } catch {}
    }
  }
}

module.exports = { DesktopSensor };
