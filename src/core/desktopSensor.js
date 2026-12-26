const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PS_SCRIPT = String.raw`
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$csCode = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public class DesktopSensorBridge {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
    }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
    [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref int pvAttribute, int cbAttribute);

    private static readonly HashSet<string> ShellClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow", "DV2ControlHost", "TopLevelWindowForOverflowXamlIsland"
    };

    private static readonly HashSet<string> ShellProcs = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "SearchHost", "ShellExperienceHost", "StartMenuExperienceHost", "LockApp", "TextInputHost"
    };

    public static void InitDpi() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
    }

    public static void StripCaption(long hwndVal) {
        IntPtr hWnd = new IntPtr(hwndVal);
        if (hWnd == IntPtr.Zero) return;
        const int GWL_STYLE = -16;
        const int WS_CAPTION = 0x00C00000;
        const int WS_THICKFRAME = 0x00040000;
        const int WS_BORDER = 0x00800000;
        const int WS_DLGFRAME = 0x00400000;
        const int WS_SYSMENU = 0x00080000;
        const int WS_MINIMIZEBOX = 0x00020000;
        const int WS_MAXIMIZEBOX = 0x00010000;
        const uint SWP_NOMOVE = 0x0002;
        const uint SWP_NOSIZE = 0x0001;
        const uint SWP_NOZORDER = 0x0004;
        const uint SWP_NOACTIVATE = 0x0010;
        const uint SWP_FRAMECHANGED = 0x0020;

        int style = GetWindowLong(hWnd, GWL_STYLE);
        int clean = style & ~(WS_CAPTION | WS_THICKFRAME | WS_BORDER | WS_DLGFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
        clean |= unchecked((int)0x80000000);
        if (clean != style) {
            SetWindowLong(hWnd, GWL_STYLE, clean);
            SetWindowPos(hWnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        }
        try {
            int ncPolicy = 1; // DWMNCRP_DISABLED: 禁止 DWM 绘制任何非客户区标题栏/边框
            DwmSetWindowAttribute(hWnd, 2, ref ncPolicy, sizeof(int));
        } catch {}
    }

    public static RECT GetActualRect(IntPtr hWnd) {
        RECT r;
        if (DwmGetWindowAttribute(hWnd, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0) {
            return r;
        }
        GetWindowRect(hWnd, out r);
        return r;
    }

    public static bool IsCloaked(IntPtr hWnd) {
        int cloaked = 0;
        if (DwmGetWindowAttribute(hWnd, 14, out cloaked, sizeof(int)) == 0) {
            return cloaked != 0;
        }
        return false;
    }

    public static string GetTitle(IntPtr hWnd) {
        int len = GetWindowTextLength(hWnd);
        if (len <= 0) return "";
        StringBuilder sb = new StringBuilder(len + 1);
        GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    public static string GetClass(IntPtr hWnd) {
        StringBuilder sb = new StringBuilder(256);
        GetClassName(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    public static string GetProcName(uint pid, Dictionary<uint, string> cache) {
        string name;
        if (cache.TryGetValue(pid, out name)) return name;
        try {
            using (Process p = Process.GetProcessById((int)pid)) {
                name = p.ProcessName ?? "";
            }
        } catch {
            name = "";
        }
        cache[pid] = name;
        return name;
    }

    public static bool IsFullscreenRect(IntPtr hWnd, RECT r) {
        IntPtr mon = MonitorFromWindow(hWnd, 2);
        if (mon == IntPtr.Zero) return false;
        MONITORINFO mi = new MONITORINFO();
        mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
        if (!GetMonitorInfo(mon, ref mi)) return false;
        return r.Left <= mi.rcMonitor.Left + 2 &&
               r.Top <= mi.rcMonitor.Top + 2 &&
               r.Right >= mi.rcMonitor.Right - 2 &&
               r.Bottom >= mi.rcMonitor.Bottom - 2;
    }

    public class WinInfo {
        public long hwnd;
        public uint pid;
        public string proc;
        public string title;
        public int x;
        public int y;
        public int w;
        public int h;
        public bool isFullscreen;
    }

    public class SampleResult {
        public WinInfo fg;
        public List<WinInfo> windows = new List<WinInfo>();
    }

    public static SampleResult Sample(uint selfPid) {
        SampleResult res = new SampleResult();
        Dictionary<uint, string> procCache = new Dictionary<uint, string>();

        IntPtr fgHwnd = GetForegroundWindow();
        if (fgHwnd != IntPtr.Zero && IsWindowVisible(fgHwnd) && !IsIconic(fgHwnd)) {
            uint fgPid = 0;
            GetWindowThreadProcessId(fgHwnd, out fgPid);
            string fgClass = GetClass(fgHwnd);
            string fgProc = GetProcName(fgPid, procCache);
            if (fgPid != selfPid && !ShellClasses.Contains(fgClass) && !ShellProcs.Contains(fgProc)) {
                RECT r = GetActualRect(fgHwnd);
                int w = r.Right - r.Left;
                int h = r.Bottom - r.Top;
                if (w > 80 && h > 60) {
                    WinInfo fgInfo = new WinInfo();
                    fgInfo.hwnd = fgHwnd.ToInt64();
                    fgInfo.pid = fgPid;
                    fgInfo.proc = fgProc;
                    fgInfo.title = GetTitle(fgHwnd);
                    fgInfo.x = r.Left;
                    fgInfo.y = r.Top;
                    fgInfo.w = w;
                    fgInfo.h = h;
                    fgInfo.isFullscreen = IsFullscreenRect(fgHwnd, r);
                    res.fg = fgInfo;
                }
            }
        }

        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
            if (IsCloaked(hWnd)) return true;
            uint pid = 0;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == 0 || pid == selfPid) return true;

            string cls = GetClass(hWnd);
            if (ShellClasses.Contains(cls)) return true;

            int exStyle = GetWindowLong(hWnd, -20);
            bool isTool = (exStyle & 0x00000080) != 0;
            bool isApp = (exStyle & 0x00040000) != 0;
            bool isTransparent = (exStyle & 0x00000020) != 0;
            bool isNoActivate = (exStyle & 0x08000000) != 0;
            if ((isTool && !isApp) || isTransparent || isNoActivate) return true;

            string title = GetTitle(hWnd);
            if (string.IsNullOrWhiteSpace(title)) return true;

            string proc = GetProcName(pid, procCache);
            if (ShellProcs.Contains(proc)) return true;

            RECT r = GetActualRect(hWnd);
            int w = r.Right - r.Left;
            int h = r.Bottom - r.Top;
            if (w < 160 || h < 100) return true;

            WinInfo info = new WinInfo();
            info.hwnd = hWnd.ToInt64();
            info.pid = pid;
            info.proc = proc;
            info.title = title;
            info.x = r.Left;
            info.y = r.Top;
            info.w = w;
            info.h = h;
            info.isFullscreen = IsFullscreenRect(hWnd, r);
            res.windows.Add(info);
            return true;
        }, IntPtr.Zero);

        return res;
    }
}
'@

Add-Type -TypeDefinition $csCode -ErrorAction Stop
[DesktopSensorBridge]::InitDpi()

$script:mediaMgr = $null
$script:asTaskGeneric = $null
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $script:asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name.StartsWith('IAsyncOperation') -and $_.GetParameters()[0].ParameterType.IsGenericType
    })[0]
} catch {}

function Get-MediaState {
    $out = @{ playing = $false; source = '' }
    if (-not $script:asTaskGeneric) { return $out }
    try {
        if (-not $script:mediaMgr) {
            $op = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()
            $task = $script:asTaskGeneric.MakeGenericMethod([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]).Invoke($null, @($op))
            $script:mediaMgr = $task.GetAwaiter().GetResult()
        }
        if ($script:mediaMgr) {
            $sessions = $script:mediaMgr.GetSessions()
            foreach ($s in $sessions) {
                if (-not $s) { continue }
                $src = [string]$s.SourceAppUserModelId
                if ($src -match 'DesktopAzur|electron') { continue }
                $pb = $s.GetPlaybackInfo()
                if ($pb -and ([string]$pb.PlaybackStatus -eq 'Playing' -or [int]$pb.PlaybackStatus -eq 4)) {
                    $out.playing = $true
                    $out.source = $src
                    break
                }
            }
        }
    } catch {
        $script:mediaMgr = $null
    }
    return $out
}

$lastMedia = @{ playing = $false; source = '' }
Write-Output '{"ready":true}'
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $parts = $line.Trim().Split(' ')
    if ($parts[0] -eq 'EXIT') { break }
    if ($parts[0] -eq 'STRIP' -and $parts.Length -ge 2) {
        $targetHwnd = [long]0
        if ([long]::TryParse($parts[1], [ref]$targetHwnd) -and $targetHwnd -gt 0) {
            try { [DesktopSensorBridge]::StripCaption($targetHwnd) } catch {}
        }
        continue
    }
    if ($parts[0] -eq 'POLL') {
        $selfPid = [uint32]0
        [uint32]::TryParse($parts[1], [ref]$selfPid) | Out-Null
        $withMedia = ($parts.Length -ge 3 -and $parts[2] -eq '1')
        $sample = [DesktopSensorBridge]::Sample($selfPid)
        if ($withMedia) {
            $lastMedia = Get-MediaState
        }
        $payload = [ordered]@{
            fg = $sample.fg
            windows = @($sample.windows)
            media = $lastMedia
        }
        Write-Output ($payload | ConvertTo-Json -Compress -Depth 4)
        [Console]::Out.Flush()
    }
}
`;

class DesktopSensor extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.timer = null;
    this.stopped = false;
    this.ready = false;
    this.inFlight = false;
    this.fastMode = false;
    this.lastMediaAt = 0;
    this.buffer = '';
    this.restartCount = 0;
    this.petHwnd = 0;
    this.snapshot = { fg: null, windows: [], media: { playing: false, source: '' } };
  }

  start() {
    if (process.platform !== 'win32') return;
    if (this.proc) return;
    this.stopped = false;
    this.spawnBridge();
  }

  spawnBridge() {
    if (this.stopped) return;
    this.ready = false;
    this.inFlight = false;
    this.buffer = '';

    try {
      if (!this.scriptPath || !fs.existsSync(this.scriptPath)) {
        this.scriptPath = path.join(os.tmpdir(), `desktopazur_sensor_${process.pid}.ps1`);
        fs.writeFileSync(this.scriptPath, '\uFEFF' + PS_SCRIPT, 'utf8');
      }
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
      this.proc = child;

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        this.buffer += chunk;
        let idx;
        while ((idx = this.buffer.indexOf('\n')) >= 0) {
          const rawLine = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (!rawLine || !rawLine.startsWith('{')) continue;
          try {
            const msg = JSON.parse(rawLine);
            if (msg.ready) {
              this.ready = true;
              this.restartCount = 0;
              if (this.petHwnd > 0) this.stripWindowCaption(this.petHwnd);
              this.pollNow(true);
              this.scheduleNext();
            } else {
              this.inFlight = false;
              this.snapshot = {
                fg: msg.fg || null,
                windows: Array.isArray(msg.windows) ? msg.windows : [],
                media: msg.media || { playing: false, source: '' },
              };
              this.emit('sample', this.snapshot);
            }
          } catch {
            this.inFlight = false;
          }
        }
      });

      child.stderr.on('data', () => {
        // 静默忽略 PowerShell stderr 进度噪声
      });

      child.on('exit', () => {
        if (this.proc === child) this.proc = null;
        this.ready = false;
        this.inFlight = false;
        clearTimeout(this.timer);
        if (!this.stopped && this.restartCount < 4) {
          this.restartCount += 1;
          setTimeout(() => this.spawnBridge(), 2000 * this.restartCount);
        }
      });
    } catch {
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
    if (this.stopped || !this.ready) return;
    const intervalMs = this.fastMode ? 120 : 1400;
    this.timer = setTimeout(() => {
      this.pollNow(false);
      this.scheduleNext();
    }, intervalMs);
  }

  stripWindowCaption(hwnd) {
    const val = Number(hwnd) || 0;
    if (val > 0) this.petHwnd = val;
    const target = val > 0 ? val : this.petHwnd;
    if (!target || !this.ready || !this.proc || this.proc.killed) return;
    try {
      this.proc.stdin.write(`STRIP ${target}\n`, 'utf8');
    } catch {}
  }

  pollNow(forceMedia = false) {
    if (!this.ready || !this.proc || this.proc.killed || this.inFlight) return;
    const now = Date.now();
    const withMedia = forceMedia || now - this.lastMediaAt >= 1350;
    if (withMedia) this.lastMediaAt = now;
    this.inFlight = true;
    try {
      this.proc.stdin.write(`POLL ${process.pid} ${withMedia ? '1' : '0'}\n`, 'utf8');
    } catch {
      this.inFlight = false;
    }
  }

  getSnapshot() {
    return this.snapshot;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    if (this.proc) {
      try {
        this.proc.stdin.write('EXIT\n', 'utf8');
      } catch {}
      try {
        this.proc.kill();
      } catch {}
      this.proc = null;
    }
    if (this.scriptPath) {
      try {
        fs.unlinkSync(this.scriptPath);
      } catch {}
      this.scriptPath = '';
    }
  }
}

module.exports = { DesktopSensor };
