'use strict';
/**
 * Extrae el icono real de una app en alta resolución (256 px). Prueba varias técnicas y registra por qué falla cada una.
 * Devuelve data URL PNG o null.
 */
const fs = require('fs');
const { psRun, msixInfo } = require('./winproc');

const EXE_SCRIPT = `$ErrorActionPreference='Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Drawing; using System.Drawing.Imaging; using System.IO;
public static class CloneToIcon {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] phicon, uint[] piconid, uint n, uint flags);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
  public static string Get(string file, int size) {
    IntPtr[] h = new IntPtr[1]; uint[] id = new uint[1];
    uint n = PrivateExtractIcons(file, 0, size, size, h, id, 1, 0);
    if (n == 0 || h[0] == IntPtr.Zero) return "";
    using (var ic = Icon.FromHandle(h[0])) using (var bmp = ic.ToBitmap()) using (var ms = new MemoryStream()) { bmp.Save(ms, ImageFormat.Png); DestroyIcon(h[0]); return Convert.ToBase64String(ms.ToArray()); }
  }
}
'@
[CloneToIcon]::Get($env:CT_FILE, 256)`;

// Icono tal como lo muestra el Menú Inicio (funciona para apps de la Microsoft Store). Lee los píxeles con GetDIBits para conservar la transparencia.
const SHELL_SCRIPT = `$ErrorActionPreference='Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Drawing; using System.Drawing.Imaging; using System.IO;
public static class CloneToShellIcon {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int bmType, bmWidth, bmHeight, bmWidthBytes; public short bmPlanes, bmBitsPixel; public IntPtr bmBits; }
  [StructLayout(LayoutKind.Sequential)] struct BITMAPINFOHEADER { public int biSize, biWidth, biHeight; public short biPlanes, biBitCount; public int biCompression, biSizeImage, biXPels, biYPels, biClrUsed, biClrImportant; }
  [DllImport("shell32.dll", CharSet=CharSet.Unicode, PreserveSig=false)] static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int cb, out BITMAP bm);
  [DllImport("gdi32.dll")] static extern int GetDIBits(IntPtr hdc, IntPtr hbm, uint start, uint lines, byte[] bits, ref BITMAPINFOHEADER bmi, uint usage);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  public static string Get(string parsing, int size) {
    Guid iid = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"); IShellItemImageFactory f;
    SHCreateItemFromParsingName(parsing, IntPtr.Zero, ref iid, out f);
    IntPtr hbm; int hr = f.GetImage(new SIZE { cx = size, cy = size }, 0x4, out hbm);
    if (hr != 0 || hbm == IntPtr.Zero) return "";
    BITMAP bm; GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), out bm);
    int w = bm.bmWidth, h = bm.bmHeight;
    BITMAPINFOHEADER bi = new BITMAPINFOHEADER(); bi.biSize = 40; bi.biWidth = w; bi.biHeight = -h; bi.biPlanes = 1; bi.biBitCount = 32;
    byte[] bits = new byte[w * h * 4]; IntPtr dc = GetDC(IntPtr.Zero);
    GetDIBits(dc, hbm, 0, (uint)h, bits, ref bi, 0); ReleaseDC(IntPtr.Zero, dc); DeleteObject(hbm);
    GCHandle gh = GCHandle.Alloc(bits, GCHandleType.Pinned);
    try {
      using (var src = new Bitmap(w, h, w * 4, PixelFormat.Format32bppPArgb, gh.AddrOfPinnedObject()))
      using (var dst = new Bitmap(w, h, PixelFormat.Format32bppArgb))
      using (var g = Graphics.FromImage(dst)) using (var ms = new MemoryStream()) { g.DrawImage(src, 0, 0, w, h); dst.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
    } finally { gh.Free(); }
  }
}
'@
[CloneToShellIcon]::Get('shell:AppsFolder\\' + $env:CT_AUMID, 256)`;

// Lee el logo más grande declarado en el manifiesto del paquete.
const LOGO_SCRIPT = `$ErrorActionPreference='Stop'
$fam=$env:CT_AUMID.Split('!')[0]
$pkg=Get-AppxPackage -Name $fam.Split('_')[0] | Where-Object { $_.PackageFamilyName -eq $fam } | Select-Object -First 1
$m=Get-AppxPackageManifest $pkg
$ve=$m.SelectSingleNode("//*[local-name()='VisualElements']")
$c=@(); foreach($a in 'Square150x150Logo','Square44x44Logo','Logo'){ $v=$ve.GetAttribute($a); if($v){$c+=$v} }
$best=$null;$size=0
foreach($x in $c){ $full=Join-Path $pkg.InstallLocation $x; $dir=Split-Path $full; $b=[IO.Path]::GetFileNameWithoutExtension($full)
  Get-ChildItem -LiteralPath $dir -Filter ($b+'*.png') | ForEach-Object { if($_.Length -gt $size){$size=$_.Length;$best=$_.FullName} } }
if($best){ [Convert]::ToBase64String([IO.File]::ReadAllBytes($best)) }`;

const valid = (s) => { const t = (s || '').split(/\r?\n/).pop().trim(); return /^[A-Za-z0-9+/=]{200,}$/.test(t) ? 'data:image/png;base64,' + t : null; };

/** macOS: lee el .icns del paquete .app y lo convierte a PNG con sips en un proceso aparte (nunca puede cerrar la app). */
function macIcon(appPath, log) {
  const { execFileSync } = require('child_process'); const os = require('os'); const path = require('path');
  try {
    const res = path.join(appPath, 'Contents', 'Resources'); let name = '';
    try { name = execFileSync('/usr/bin/defaults', ['read', path.join(appPath, 'Contents', 'Info'), 'CFBundleIconFile'], { encoding: 'utf8', timeout: 5000 }).trim(); } catch {}
    const cands = [name, name + '.icns', 'AppIcon.icns', 'app.icns', 'electron.icns'].filter(Boolean).map((n) => path.join(res, n.endsWith('.icns') ? n : n + '.icns'));
    let icns = cands.find((f) => fs.existsSync(f));
    if (!icns && fs.existsSync(res)) { const l = fs.readdirSync(res).filter((f) => f.toLowerCase().endsWith('.icns')); if (l.length) icns = path.join(res, l[0]); }
    if (!icns) return null;
    const tmp = path.join(os.tmpdir(), 'cloneto-icon-' + process.pid + '-' + Date.now() + '.png');
    try { execFileSync('/usr/bin/sips', ['-s', 'format', 'png', '-Z', '256', icns, '--out', tmp], { stdio: 'ignore', timeout: 10000 }); return 'data:image/png;base64,' + fs.readFileSync(tmp).toString('base64'); } finally { try { fs.rmSync(tmp, { force: true }); } catch {} }
  } catch (e) { log(`ICONO ${appPath}: ${String(e.message || e).slice(0, 200)}`); return null; }
}

async function extractIcon(a, log = () => {}) {
  if (process.platform === 'darwin') return a && a.path ? macIcon(a.path, log) : null;
  if (process.platform !== 'win32') return null;
  const attempts = [];
  if (a.msix && a.msix.aumid) {
    const info = await msixInfo(a.msix.aumid).catch(() => ({}));
    if (info.exe) attempts.push(['exe del paquete', EXE_SCRIPT, { CT_FILE: info.exe }]);
    attempts.push(['icono del Menú Inicio', SHELL_SCRIPT, { CT_AUMID: a.msix.aumid }]);
    attempts.push(['logo del manifiesto', LOGO_SCRIPT, { CT_AUMID: a.msix.aumid }]);
  } else if (a.path && fs.existsSync(a.path)) {
    attempts.push(['exe', EXE_SCRIPT, { CT_FILE: a.path }]);
  }
  for (const [name, script, env] of attempts) {
    const r = await psRun(script, env, 40000);
    const v = valid(r.out);
    if (v) { log(`ICONO ${a.name || a.id}: obtenido con «${name}»`); return v; }
    log(`ICONO ${a.name || a.id}: «${name}» falló ${r.err ? '— ' + r.err.slice(0, 300) : '(sin imagen)'}`);
  }
  return null;
}
module.exports = { extractIcon };
