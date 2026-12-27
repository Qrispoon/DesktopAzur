const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_LOG_BYTES = 2 * 1024 * 1024; // 单文件上限 2 MB
const MAX_ROTATED_FILES = 3;

function formatTimestamp(d = new Date()) {
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
  );
}

function safeSerialize(data) {
  if (data === undefined || data === null) return '';
  if (typeof data === 'string') return data;
  try {
    const seen = new WeakSet();
    const json = JSON.stringify(data, (_k, v) => {
      if (v instanceof Error) {
        return { name: v.name, message: v.message, stack: v.stack };
      }
      if (typeof v === 'object' && v !== null) {
        if (seen.has(v)) return '[Circular]';
        seen.add(v);
      }
      return v;
    });
    return json.length > 2400 ? `${json.slice(0, 2400)}...(truncated)` : json;
  } catch {
    return String(data);
  }
}

function createLogger(userDataDir) {
  const logsDir = path.join(userDataDir, 'logs');
  const logFile = path.join(logsDir, 'desktopazur.log');
  fs.mkdirSync(logsDir, { recursive: true });

  let queue = [];
  let flushTimer = null;

  function rotateIfNeeded() {
    try {
      if (!fs.existsSync(logFile)) return;
      const size = fs.statSync(logFile).size;
      if (size < MAX_LOG_BYTES) return;
      for (let i = MAX_ROTATED_FILES; i >= 1; i--) {
        const src = i === 1 ? logFile : path.join(logsDir, `desktopazur.${i - 1}.log`);
        const dst = path.join(logsDir, `desktopazur.${i}.log`);
        if (fs.existsSync(src)) {
          try {
            if (fs.existsSync(dst)) fs.unlinkSync(dst);
            fs.renameSync(src, dst);
          } catch {}
        }
      }
    } catch {}
  }

  function flushSync() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!queue.length) return;
    const chunk = queue.join('');
    queue = [];
    try {
      fs.mkdirSync(logsDir, { recursive: true });
      rotateIfNeeded();
      fs.appendFileSync(logFile, chunk, 'utf8');
    } catch {}
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushSync();
    }, 250);
  }

  function write(level, tag, message, data = null, immediate = false) {
    const lvl = String(level || 'INFO').toUpperCase().padEnd(5, ' ');
    const safeTag = String(tag || 'APP').toUpperCase();
    const extra = data !== null && data !== undefined ? ` ${safeSerialize(data)}` : '';
    const cleanMsg = String(message || '').replace(/\r?\n+/g, ' ').trim();
    const line = `[${formatTimestamp()}] [${lvl}] [${safeTag}] ${cleanMsg}${extra}\n`;
    queue.push(line);
    if (immediate || level === 'ERROR' || queue.length >= 20) {
      flushSync();
    } else {
      scheduleFlush();
    }
  }

  async function logStartupEnvironment({ app, screen }) {
    try {
      const displays = screen.getAllDisplays().map((d) => ({
        id: d.id,
        bounds: d.bounds,
        workArea: d.workArea,
        scaleFactor: d.scaleFactor,
        hz: d.displayFrequency,
        primary: d.id === screen.getPrimaryDisplay().id,
      }));
      const gpuStatus = typeof app.getGPUFeatureStatus === 'function' ? app.getGPUFeatureStatus() : {};
      let gpuBasic = null;
      if (typeof app.getGPUInfo === 'function') {
        try {
          const info = await app.getGPUInfo('basic');
          gpuBasic = {
            gpuDevice: (info?.gpuDevice || []).map((g) => ({
              vendorId: g.vendorId,
              deviceId: g.deviceId,
              active: g.active,
              driverVendor: g.driverVendor,
              driverVersion: g.driverVersion,
            })),
            auxAttributes: info?.auxAttributes
              ? {
                  glRenderer: info.auxAttributes.glRenderer,
                  glVendor: info.auxAttributes.glVendor,
                  inProcessGpu: info.auxAttributes.inProcessGpu,
                }
              : undefined,
          };
        } catch {}
      }

      write(
        'INFO',
        'BOOT',
        '================ DesktopAzur 启动 ================',
        {
          appVersion: app.getVersion(),
          isPackaged: app.isPackaged,
          platform: process.platform,
          arch: process.arch,
          osRelease: os.release(),
          totalMemGB: +(os.totalmem() / 1024 / 1024 / 1024).toFixed(1),
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          node: process.versions.node,
          displays,
          gpuFeatureStatus: {
            webgl: gpuStatus.webgl,
            webgl2: gpuStatus.webgl2,
            gpu_compositing: gpuStatus.gpu_compositing,
            direct_rendering_display_compositor: gpuStatus.direct_rendering_display_compositor,
          },
          gpuBasic,
        },
        true
      );
    } catch (err) {
      write('WARN', 'BOOT', '采集启动环境指纹失败', { error: err?.message || String(err) });
    }
  }

  return {
    logsDir,
    logFile,
    info: (tag, msg, data) => write('INFO', tag, msg, data, false),
    warn: (tag, msg, data) => write('WARN', tag, msg, data, false),
    error: (tag, msg, data) => write('ERROR', tag, msg, data, true),
    flushSync,
    logStartupEnvironment,
  };
}

module.exports = { createLogger };
