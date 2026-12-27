const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_EXE = path.join(ROOT, 'build', 'DesktopSensor.exe');

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
];
const cscPath = cscCandidates.find((p) => fs.existsSync(p));
if (!cscPath) {
  console.error('❌ 未找到 .NET Framework csc.exe，无法编译 DesktopSensor.exe。');
  process.exit(1);
}

const csSource = `
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class Program
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO
    {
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
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
    [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    // Core Audio COM interfaces (Vista ~ Win11 built-in, zero WinRT dependency)
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumeratorComObject { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        [PreserveSig]
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceCollection
    {
        [PreserveSig]
        int GetCount(out uint pcDevices);
        [PreserveSig]
        int Item(uint nDevice, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionManager2
    {
        int NotImpl1();
        int NotImpl2();
        [PreserveSig]
        int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnum);
    }

    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionEnumerator
    {
        [PreserveSig]
        int GetCount(out int sessionCount);
        [PreserveSig]
        int GetSession(int sessionIndex, out IAudioSessionControl session);
    }

    [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl
    {
        [PreserveSig]
        int GetState(out int pRetVal);
    }

    [Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int pRetVal);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);
        int GetGroupingParam(out Guid pRetVal);
        int SetGroupingParam(ref Guid @override, ref Guid eventContext);
        int NotImpl1();
        int NotImpl2();
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        [PreserveSig] int GetProcessId(out uint pRetVal);
        [PreserveSig] int IsSystemSoundsSession();
    }

    [Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioMeterInformation
    {
        [PreserveSig]
        int GetPeakValue(out float pfPeak);
    }

    private static readonly HashSet<string> ShellClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow", "DV2ControlHost", "TopLevelWindowForOverflowXamlIsland"
    };

    private static readonly HashSet<string> ShellProcs = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "SearchHost", "ShellExperienceHost", "StartMenuExperienceHost", "LockApp", "TextInputHost"
    };

    private static bool s_dpiAware = false;

    private static void InitDpi()
    {
        try
        {
            if (SetProcessDpiAwarenessContext(new IntPtr(-4)))
            {
                s_dpiAware = true;
                return;
            }
        }
        catch { }

        try
        {
            if (SetProcessDPIAware())
            {
                s_dpiAware = true;
                return;
            }
        }
        catch { }
    }

    private static RECT GetActualRect(IntPtr hWnd)
    {
        RECT r;
        if (DwmGetWindowAttribute(hWnd, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0)
            return r;
        GetWindowRect(hWnd, out r);
        return r;
    }

    private static bool IsCloaked(IntPtr hWnd)
    {
        int cloaked = 0;
        if (DwmGetWindowAttribute(hWnd, 14, out cloaked, sizeof(int)) == 0)
            return cloaked != 0;
        return false;
    }

    private static string GetTitle(IntPtr hWnd)
    {
        int len = GetWindowTextLength(hWnd);
        if (len <= 0) return "";
        StringBuilder sb = new StringBuilder(len + 1);
        GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    private static string GetClass(IntPtr hWnd)
    {
        StringBuilder sb = new StringBuilder(256);
        GetClassName(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    private static string GetProcName(uint pid, Dictionary<uint, string> cache)
    {
        string name;
        if (cache.TryGetValue(pid, out name)) return name;
        try
        {
            using (Process p = Process.GetProcessById((int)pid))
            {
                name = p.ProcessName ?? "";
            }
        }
        catch
        {
            name = "";
        }
        cache[pid] = name;
        return name;
    }

    private static bool IsFullscreenRect(IntPtr hWnd, RECT r)
    {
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

    private static void CheckDevicePlaying(IMMDevice device, uint selfPid, Dictionary<uint, string> procCache, List<string> sources, HashSet<string> seen)
    {
        if (device == null) return;
        IAudioSessionManager2 mgr = null;
        IAudioSessionEnumerator sessionEnum = null;
        try
        {
            Guid iid = typeof(IAudioSessionManager2).GUID;
            object obj;
            if (device.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0 || obj == null) return;
            mgr = (IAudioSessionManager2)obj;
            if (mgr.GetSessionEnumerator(out sessionEnum) != 0 || sessionEnum == null) return;

            int count;
            sessionEnum.GetCount(out count);
            for (int i = 0; i < count; i++)
            {
                IAudioSessionControl ctl = null;
                try
                {
                    if (sessionEnum.GetSession(i, out ctl) != 0 || ctl == null) continue;
                    int st;
                    if (ctl.GetState(out st) != 0 || st != 1) continue; // 1 = AudioSessionStateActive

                    IAudioSessionControl2 ctl2 = ctl as IAudioSessionControl2;
                    uint pid = 0;
                    if (ctl2 != null)
                    {
                        if (ctl2.IsSystemSoundsSession() == 0) continue;
                        ctl2.GetProcessId(out pid);
                        if (pid == 0 || pid == selfPid) continue;
                    }

                    string proc = pid > 0 ? GetProcName(pid, procCache) : "";
                    if (proc.IndexOf("DesktopAzur", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        proc.Equals("electron", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    float peak = 0f;
                    IAudioMeterInformation meter = ctl as IAudioMeterInformation;
                    if (meter != null)
                    {
                        meter.GetPeakValue(out peak);
                        if (peak < 0.0006f) continue;
                    }

                    if (!string.IsNullOrEmpty(proc) && seen.Add(proc))
                    {
                        sources.Add(proc);
                    }
                }
                finally
                {
                    if (ctl != null) Marshal.ReleaseComObject(ctl);
                }
            }
        }
        catch { }
        finally
        {
            if (sessionEnum != null) Marshal.ReleaseComObject(sessionEnum);
            if (mgr != null) Marshal.ReleaseComObject(mgr);
        }
    }

    private static void DetectMediaPlaying(uint selfPid, Dictionary<uint, string> procCache, out bool playing, out string source, out List<string> sources)
    {
        playing = false;
        source = "";
        sources = new List<string>();
        HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        IMMDeviceEnumerator enumerator = null;
        IMMDeviceCollection collection = null;
        try
        {
            enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            // 遍历所有活跃播放端点 (eRender=0, DEVICE_STATE_ACTIVE=1)，兼容蓝牙耳机/USB DAC/多声卡
            if (enumerator.EnumAudioEndpoints(0, 1, out collection) == 0 && collection != null)
            {
                uint devCount = 0;
                collection.GetCount(out devCount);
                for (uint d = 0; d < devCount; d++)
                {
                    IMMDevice dev = null;
                    try
                    {
                        if (collection.Item(d, out dev) == 0 && dev != null)
                        {
                            CheckDevicePlaying(dev, selfPid, procCache, sources, seen);
                        }
                    }
                    finally
                    {
                        if (dev != null) Marshal.ReleaseComObject(dev);
                    }
                }
            }

            // 兜底检查默认播放设备 (eConsole=0 / eMultimedia=1)
            for (int role = 0; role <= 1; role++)
            {
                IMMDevice defDev = null;
                try
                {
                    if (enumerator.GetDefaultAudioEndpoint(0, role, out defDev) == 0 && defDev != null)
                    {
                        CheckDevicePlaying(defDev, selfPid, procCache, sources, seen);
                    }
                }
                finally
                {
                    if (defDev != null) Marshal.ReleaseComObject(defDev);
                }
            }

            if (sources.Count > 0)
            {
                playing = true;
                source = sources[0];
            }
        }
        catch
        {
            playing = false;
            source = "";
            sources.Clear();
        }
        finally
        {
            if (collection != null) Marshal.ReleaseComObject(collection);
            if (enumerator != null) Marshal.ReleaseComObject(enumerator);
        }
    }

    private sealed class WinInfo
    {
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

    private static void AppendJsonString(StringBuilder sb, string s)
    {
        sb.Append('"');
        if (!string.IsNullOrEmpty(s))
        {
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                switch (c)
                {
                    case '"': sb.Append("\\\\\\""); break;
                    case '\\\\': sb.Append("\\\\\\\\"); break;
                    case '\\b': sb.Append("\\\\b"); break;
                    case '\\f': sb.Append("\\\\f"); break;
                    case '\\n': sb.Append("\\\\n"); break;
                    case '\\r': sb.Append("\\\\r"); break;
                    case '\\t': sb.Append("\\\\t"); break;
                    default:
                        if (c < 0x20)
                            sb.AppendFormat("\\\\u{0:x4}", (int)c);
                        else
                            sb.Append(c);
                        break;
                }
            }
        }
        sb.Append('"');
    }

    private static void AppendWinInfo(StringBuilder sb, WinInfo w)
    {
        if (w == null)
        {
            sb.Append("null");
            return;
        }
        sb.Append("{\\"hwnd\\":"); sb.Append(w.hwnd);
        sb.Append(",\\"pid\\":"); sb.Append(w.pid);
        sb.Append(",\\"proc\\":"); AppendJsonString(sb, w.proc);
        sb.Append(",\\"title\\":"); AppendJsonString(sb, w.title);
        sb.Append(",\\"x\\":"); sb.Append(w.x);
        sb.Append(",\\"y\\":"); sb.Append(w.y);
        sb.Append(",\\"w\\":"); sb.Append(w.w);
        sb.Append(",\\"h\\":"); sb.Append(w.h);
        sb.Append(",\\"isFullscreen\\":"); sb.Append(w.isFullscreen ? "true" : "false");
        sb.Append('}');
    }

    [STAThread]
    private static void Main()
    {
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        InitDpi();

        Console.WriteLine("{\\"ready\\":true,\\"dpiAware\\":" + (s_dpiAware ? "true" : "false") + "}");
        Console.Out.Flush();

        bool lastMediaPlaying = false;
        string lastMediaSource = "";
        List<string> lastMediaSources = new List<string>();

        string line;
        while ((line = Console.ReadLine()) != null)
        {
            string trimmed = line.Trim();
            if (trimmed.Length == 0) continue;
            string[] parts = trimmed.Split(' ');
            if (parts[0] == "EXIT") break;
            if (parts[0] != "POLL") continue;

            uint selfPid = 0;
            if (parts.Length >= 2) uint.TryParse(parts[1], out selfPid);
            bool withMedia = parts.Length >= 3 && parts[2] == "1";

            Dictionary<uint, string> procCache = new Dictionary<uint, string>();
            WinInfo fg = null;
            List<WinInfo> windows = new List<WinInfo>();

            IntPtr fgHwnd = GetForegroundWindow();
            if (fgHwnd != IntPtr.Zero && IsWindowVisible(fgHwnd) && !IsIconic(fgHwnd))
            {
                uint fgPid = 0;
                GetWindowThreadProcessId(fgHwnd, out fgPid);
                string fgClass = GetClass(fgHwnd);
                string fgProc = GetProcName(fgPid, procCache);
                if (fgPid != selfPid && !ShellClasses.Contains(fgClass) && !ShellProcs.Contains(fgProc))
                {
                    RECT r = GetActualRect(fgHwnd);
                    int w = r.Right - r.Left;
                    int h = r.Bottom - r.Top;
                    if (w > 80 && h > 60)
                    {
                        fg = new WinInfo
                        {
                            hwnd = fgHwnd.ToInt64(),
                            pid = fgPid,
                            proc = fgProc,
                            title = GetTitle(fgHwnd),
                            x = r.Left,
                            y = r.Top,
                            w = w,
                            h = h,
                            isFullscreen = IsFullscreenRect(fgHwnd, r)
                        };
                    }
                }
            }

            EnumWindows((hWnd, lParam) =>
            {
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

                windows.Add(new WinInfo
                {
                    hwnd = hWnd.ToInt64(),
                    pid = pid,
                    proc = proc,
                    title = title,
                    x = r.Left,
                    y = r.Top,
                    w = w,
                    h = h,
                    isFullscreen = IsFullscreenRect(hWnd, r)
                });
                return true;
            }, IntPtr.Zero);

            if (withMedia)
            {
                DetectMediaPlaying(selfPid, procCache, out lastMediaPlaying, out lastMediaSource, out lastMediaSources);
            }

            StringBuilder sb = new StringBuilder(2048);
            sb.Append("{\\"dpiAware\\":"); sb.Append(s_dpiAware ? "true" : "false");
            sb.Append(",\\"fg\\":"); AppendWinInfo(sb, fg);
            sb.Append(",\\"windows\\":[");
            for (int i = 0; i < windows.Count; i++)
            {
                if (i > 0) sb.Append(',');
                AppendWinInfo(sb, windows[i]);
            }
            sb.Append("],\\"media\\":{\\"playing\\":"); sb.Append(lastMediaPlaying ? "true" : "false");
            sb.Append(",\\"source\\":"); AppendJsonString(sb, lastMediaSource);
            sb.Append(",\\"sources\\":[");
            for (int i = 0; i < lastMediaSources.Count; i++)
            {
                if (i > 0) sb.Append(',');
                AppendJsonString(sb, lastMediaSources[i]);
            }
            sb.Append("]}}");

            Console.WriteLine(sb.ToString());
            Console.Out.Flush();
        }
    }
}
`;

fs.mkdirSync(path.dirname(OUT_EXE), { recursive: true });
const tmpCs = path.join(os.tmpdir(), `desktopazur_sensor_build_${Date.now()}.cs`);
fs.writeFileSync(tmpCs, csSource, 'utf8');

try {
  const args = ['/nologo', '/target:exe', '/optimize+', `/out:${OUT_EXE}`, tmpCs];
  execFileSync(cscPath, args, { stdio: 'inherit' });
  const sizeKb = (fs.statSync(OUT_EXE).size / 1024).toFixed(1);
  console.log(`✅ 桌面感知轻工具编译完成 (${sizeKb} KB) -> ${OUT_EXE}`);
} finally {
  try {
    fs.unlinkSync(tmpCs);
  } catch {}
}
