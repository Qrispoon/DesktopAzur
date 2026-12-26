const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_EXE = path.join(ROOT, 'DesktopAzur.exe');
const ICON_PATH = path.join(ROOT, 'build', 'icon.ico');

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
];
const cscPath = cscCandidates.find((p) => fs.existsSync(p));
if (!cscPath) {
  console.error('❌ 未找到 .NET Framework csc.exe，无法编译轻量启动器。');
  process.exit(1);
}

const csSource = `
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        string packagedExe = Path.Combine(baseDir, "dist", "win-unpacked", "DesktopAzur.exe");
        string devElectron = Path.Combine(baseDir, "node_modules", "electron", "dist", "electron.exe");

        try
        {
            if (File.Exists(packagedExe))
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = packagedExe;
                psi.WorkingDirectory = Path.GetDirectoryName(packagedExe);
                psi.UseShellExecute = false;
                Process.Start(psi);
                return;
            }

            if (File.Exists(devElectron))
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = devElectron;
                psi.Arguments = ".";
                psi.WorkingDirectory = baseDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                Process.Start(psi);
                return;
            }

            MessageBox.Show(
                "未找到 DesktopAzur 可执行文件或 Electron 运行时，请先在项目目录运行 npm install。",
                "DesktopAzur 启动器",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning
            );
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "启动失败：" + ex.Message,
                "DesktopAzur 启动器",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
        }
    }
}
`;

const tmpCs = path.join(os.tmpdir(), `desktopazur_launcher_${Date.now()}.cs`);
fs.writeFileSync(tmpCs, csSource, 'utf8');

try {
  const args = ['/nologo', '/target:winexe', '/optimize+'];
  if (fs.existsSync(ICON_PATH)) {
    args.push(`/win32icon:${ICON_PATH}`);
  }
  args.push(`/out:${OUT_EXE}`, tmpCs);
  execFileSync(cscPath, args, { stdio: 'inherit' });
  const sizeKb = (fs.statSync(OUT_EXE).size / 1024).toFixed(1);
  console.log(`✅ 轻量启动器生成完成 (${sizeKb} KB) -> ${OUT_EXE}`);
} finally {
  try {
    fs.unlinkSync(tmpCs);
  } catch {}
}
