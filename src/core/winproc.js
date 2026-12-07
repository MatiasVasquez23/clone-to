'use strict';
/** Utilidades de Windows vía PowerShell (siempre con -EncodedCommand para evitar problemas de comillas). */
const { execFile } = require('child_process');

function psRun(script, env = {}, timeout = 30000) {
  return new Promise((res) => {
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      { env: { ...process.env, ...env }, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (e, out, err) => res({ out: String(out || '').trim(), err: String(err || '').trim(), code: e ? (e.code ?? 1) : 0 }));
  });
}

/** Procesos cuya línea de comandos contiene `sub` (p. ej. la carpeta del clon). */
async function findProcs(sub) {
  const r = await psRun(`$s=$env:CT_SUB;$p=@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($s) } | Select-Object ProcessId,Name);ConvertTo-Json -InputObject $p -Compress`, { CT_SUB: sub }, 20000);
  try { const j = JSON.parse(r.out || '[]'); return Array.isArray(j) ? j : [j]; } catch { return []; }
}

/** Datos del paquete MSIX: carpeta de instalación y ejecutable principal (leídos del manifiesto, sin tocar WindowsApps). */
async function msixInfo(aumid) {
  const r = await psRun(`$fam=$env:CT_AUMID.Split('!')[0]; $aid=$env:CT_AUMID.Split('!')[1]
$o=@{ install=''; exe=''; exeExists=$false; version=''; errors=@() }
try { $nm=$fam.Split('_')[0]; $pkg=Get-AppxPackage -Name $nm | Where-Object { $_.PackageFamilyName -eq $fam } | Select-Object -First 1 } catch { $o.errors+=('pkg: '+$_.Exception.Message) }
if($pkg){
  $o.install=[string]$pkg.InstallLocation; $o.version=[string]$pkg.Version
  try { $m=Get-AppxPackageManifest $pkg
    $apps=@($m.Package.Applications.Application)
    $app=$apps | Where-Object { $_.Id -eq $aid } | Select-Object -First 1
    if(-not $app){ $app=$apps | Select-Object -First 1 }
    if($app.Executable){ $o.exe=Join-Path $pkg.InstallLocation $app.Executable } } catch { $o.errors+=('manifest: '+$_.Exception.Message) }
  if(-not $o.exe){ try { $c=Get-ChildItem -LiteralPath (Join-Path $pkg.InstallLocation 'app') -Filter *.exe -ErrorAction Stop | Select-Object -First 1; if($c){ $o.exe=$c.FullName } } catch { $o.errors+=('buscar exe: '+$_.Exception.Message) } }
  if($o.exe){ $o.exeExists=[bool](Test-Path -LiteralPath $o.exe) }
} else { $o.errors+='paquete no encontrado' }
ConvertTo-Json -Compress -InputObject $o`, { CT_AUMID: aumid });
  try { const j = JSON.parse(r.out); if (r.err) j.stderr = r.err.slice(0, 300); return j; } catch { return { error: (r.err || r.out || 'sin salida').slice(0, 400) }; }
}

/**
 * Ayudante de barra de tareas (Windows). Mientras el clon tiene ventanas abiertas, les asigna:
 *  - un AppUserModelID propio (la barra de tareas las agrupa APARTE de la app original),
 *  - tu icono (WM_SETICON) y los datos de "relanzar" (así, al anclarla, se ancla el clon con su icono y nombre).
 * Corre oculto, una sola vez por clon (mutex) y termina solo cuando el clon se cierra. Registra en taskbar.log.
 */
const TASKBAR_SCRIPT = `$ErrorActionPreference='Stop'
$log=$env:CT_LOG
function W($t){ try { Add-Content -LiteralPath $log -Value ((Get-Date -Format s)+' '+$t) } catch {} }
W ('inicio PS '+$PSVersionTable.PSVersion)
$mtx=$null
try { $mtx=New-Object System.Threading.Mutex($false,('Local\\CloneToTaskbar_'+$env:CT_ID)); if(-not $mtx.WaitOne(0)){ W 'ya hay otro ayudante'; exit 0 } } catch { W ('mutex: '+$_.Exception.Message) }
try {
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPropertyStoreCT {
  [PreserveSig] int GetCount(out uint c);
  [PreserveSig] int GetAt(uint i, out PROPERTYKEYCT k);
  [PreserveSig] int GetValue(ref PROPERTYKEYCT k, out PROPVARIANTCT v);
  [PreserveSig] int SetValue(ref PROPERTYKEYCT k, ref PROPVARIANTCT v);
  [PreserveSig] int Commit();
}
[StructLayout(LayoutKind.Sequential, Pack=4)] public struct PROPERTYKEYCT { public Guid fmtid; public uint pid; }
[StructLayout(LayoutKind.Explicit, Size=24)] public struct PROPVARIANTCT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
public static class CloneToTaskbar {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr hi, string name, uint type, int cx, int cy, uint fl);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStoreCT ps);
  static IntPtr big = IntPtr.Zero, small = IntPtr.Zero;
  static HashSet<long> done = new HashSet<long>();
  public static string OrigName = ""; public static string Last = ""; public static int Total = 0, Vis = 0, Own = 0; public static string Titles = "";
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool SetWindowText(IntPtr h, string s);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
  public static int ShowHidden(uint[] pids) {
    HashSet<uint> set = new HashSet<uint>(pids); List<IntPtr> hs = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (set.Contains(pid) && !IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero) {
        StringBuilder c = new StringBuilder(64); GetClassName(h, c, 64);
        StringBuilder t = new StringBuilder(64); GetWindowText(h, t, 64);
        if (c.ToString() == "Chrome_WidgetWin_1" && t.Length > 0) hs.Add(h);
      }
      return true; }, IntPtr.Zero);
    foreach (IntPtr h in hs) { ShowWindow(h, 9); SetForegroundWindow(h); }
    return hs.Count;
  }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
  public static void Init(string ico) {
    big = LoadImage(IntPtr.Zero, ico, 1, 48, 48, 0x10);
    small = LoadImage(IntPtr.Zero, ico, 1, 16, 16, 0x10);
    if (big == IntPtr.Zero) Last = "LoadImage fallo (" + Marshal.GetLastWin32Error() + ")";
  }
  static void SetStr(IPropertyStoreCT ps, uint pid, string v) {
    PROPERTYKEYCT k; k.fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); k.pid = pid;
    PROPVARIANTCT pv = new PROPVARIANTCT(); pv.vt = 31; pv.p = Marshal.StringToCoTaskMemUni(v);
    int hr = ps.SetValue(ref k, ref pv); if (hr != 0) Last += " SetValue pid" + pid + " hr=" + hr;
    Marshal.FreeCoTaskMem(pv.p);
  }
  public static int Apply(uint[] pids, string aumid, string rcmd, string ricon, string rname) {
    Total = 0; Vis = 0; Own = 0; Titles = "";
    HashSet<uint> set = new HashSet<uint>(pids); int n = 0; List<IntPtr> wins = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (set.Contains(pid)) { Total++; bool v = IsWindowVisible(h); bool o = GetWindow(h, 4) != IntPtr.Zero; if (v) Vis++; if (o) Own++;
        if (v && !o) wins.Add(h); else if (Titles.Length < 300) { StringBuilder sb = new StringBuilder(80); GetWindowText(h, sb, 80); Titles += "[" + pid + (v ? " vis" : " oculta") + (o ? " con-dueno" : "") + " '" + sb + "'] "; } }
      return true; }, IntPtr.Zero);
    foreach (IntPtr h in wins) {
      { StringBuilder tt = new StringBuilder(80); GetWindowText(h, tt, 80); if (OrigName.Length > 0 && (tt.ToString() == OrigName || tt.ToString().StartsWith(OrigName + " -"))) SetWindowText(h, rname); }
      if (big != IntPtr.Zero) { SendMessage(h, 0x80, (IntPtr)1, big); SendMessage(h, 0x80, (IntPtr)0, small); }
      if (!done.Contains(h.ToInt64())) {
        Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"); IPropertyStoreCT ps;
        int hr = SHGetPropertyStoreForWindow(h, ref iid, out ps);
        if (hr == 0 && ps != null) {
          SetStr(ps, 2, rcmd); SetStr(ps, 3, ricon); SetStr(ps, 4, rname); SetStr(ps, 5, aumid);
          ps.Commit(); Marshal.ReleaseComObject(ps); done.Add(h.ToInt64());
        } else Last += " SHGetPropertyStoreForWindow hr=" + hr;
      }
      n++;
    }
    return n;
  }
}
'@
  W 'compilado'
  [CloneToTaskbar]::OrigName=$env:CT_APPNAME
  [CloneToTaskbar]::Init($env:CT_ICO)
  $t0=Get-Date; $miss=0; $i=0; $pids=@(); $lastN=-1
  while($true){
    if($i % 4 -eq 0){
      $pids=@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:CT_BASE) } | ForEach-Object { [uint32]$_.ProcessId })
      if($pids.Count -eq 0){ $miss++ } else { $miss=0 }
      if($miss -ge 3 -and ((Get-Date)-$t0).TotalSeconds -gt 40){ break }
    }
    if($i % 10 -eq 0){ $lastN=-1 }
    $flag=Join-Path $env:CT_BASE 'show.flag'
    if((Test-Path -LiteralPath $flag) -and $pids.Count -gt 0){
      $sh=[CloneToTaskbar]::ShowHidden($pids)
      if($sh -gt 0){ W ('ventana oculta del clon mostrada: '+$sh); Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue }
      elseif(((Get-Date)-(Get-Item -LiteralPath $flag).LastWriteTime).TotalSeconds -gt 60){ Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue }
    }
    if($pids.Count -gt 0){
      $n=[CloneToTaskbar]::Apply($pids,$env:CT_AUMID,$env:CT_RCMD,$env:CT_RICON,$env:CT_RNAME)
      if($n -ne $lastN){ W ('ventanas aplicadas: '+$n+' | procesos='+$pids.Count+' ventanas_total='+[CloneToTaskbar]::Total+' visibles='+[CloneToTaskbar]::Vis+' con_dueno='+[CloneToTaskbar]::Own+' '+[CloneToTaskbar]::Last+' '+[CloneToTaskbar]::Titles); $lastN=$n }
    }
    $i++; Start-Sleep -Milliseconds 1000
  }
  W 'clon cerrado, ayudante termina'
} catch { W ('ERROR: '+$_.Exception.Message) }
finally { try { $mtx.ReleaseMutex() } catch {} }`;

function startTaskbarHelper({ id, base, ico, name, appName, relaunchCmd, log }) {
  const fs = require('fs'); const path = require('path'); const cp = require('child_process');
  const ps1 = path.join(base, 'taskbar.ps1'); const logf = path.join(base, 'taskbar.log');
  fs.writeFileSync(ps1, '\ufeff' + TASKBAR_SCRIPT.replace(/\r?\n/g, '\r\n'), 'utf8');
  const env = { ...process.env, CT_ID: id, CT_BASE: base, CT_ICO: ico, CT_AUMID: 'MadeBy.CloneTo.' + id, CT_RCMD: relaunchCmd, CT_RICON: ico + ',0', CT_RNAME: name, CT_APPNAME: appName || '', CT_LOG: logf };
  const t0 = Date.now(); const size0 = (() => { try { return fs.statSync(logf).size; } catch { return 0; } })();
  const alive = () => { try { return fs.statSync(logf).size !== size0; } catch { return false; } };
  const args = ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', ps1];
  // Método 1: como los demás comandos de PowerShell de la app (sin "detached", que en esta máquina no arrancaba).
  const c1 = cp.spawn('powershell.exe', args, { env, stdio: 'ignore', windowsHide: true });
  c1.on('error', (e) => { if (log) log('  ayudante (método 1): ' + e.message); });
  c1.on('exit', (code) => { if (log && !alive()) log('  ayudante (método 1) terminó con código ' + code + ' sin escribir nada'); });
  // Método 2 (respaldo): si en 8 s no hay señales, se ejecuta con otra forma de arranque.
  setTimeout(() => {
    if (alive()) { if (log) log('  ayudante de barra de tareas activo'); return; }
    if (log) log('  ayudante sin señales tras 8 s: probando método de respaldo');
    const c2 = cp.execFile('cmd.exe', ['/c', 'start', '""', '/B', 'powershell.exe', ...args.map((x) => (x === ps1 ? '"' + ps1 + '"' : x))], { env, windowsHide: true, windowsVerbatimArguments: true }, (e) => { if (e && log) log('  ayudante (método 2): ' + e.message); });
    try { c2.unref && c2.unref(); } catch {}
  }, 8000);
}

module.exports = { psRun, findProcs, msixInfo, startTaskbarHelper, TASKBAR_SCRIPT };
