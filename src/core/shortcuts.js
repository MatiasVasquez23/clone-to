'use strict';
const { t } = require('../i18n');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pngToIco } = require('./ico');

/* Crea el .lnk, le pone la identidad de aplicación propia (para que la barra de tareas/Inicio lo traten como OTRA app) y refresca los iconos. */
const LNK_SCRIPT = `$ErrorActionPreference='Stop'
$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:CT_LNK)
$s.TargetPath=$env:CT_TARGET; $s.Arguments=$env:CT_ARGS; $s.WorkingDirectory=$env:CT_WD; $s.IconLocation=$env:CT_ICON; $s.Description=$env:CT_DESC; $s.Save()
$res='creado'
if($env:CT_AUMID){
try {
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPropStoreL { [PreserveSig] int GetCount(out uint c); [PreserveSig] int GetAt(uint i, out PKL k); [PreserveSig] int GetValue(ref PKL k, out PVL v); [PreserveSig] int SetValue(ref PKL k, ref PVL v); [PreserveSig] int Commit(); }
[ComImport, Guid("0000010B-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPersistFileL { void GetClassID(out Guid g); [PreserveSig] int IsDirty(); void Load([MarshalAs(UnmanagedType.LPWStr)] string f, uint m); void Save([MarshalAs(UnmanagedType.LPWStr)] string f, bool r); void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string f); void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string f); }
[ComImport, Guid("00021401-0000-0000-C000-000000000046")] public class ShellLinkL { }
[StructLayout(LayoutKind.Sequential, Pack=4)] public struct PKL { public Guid fmtid; public uint pid; }
[StructLayout(LayoutKind.Explicit, Size=24)] public struct PVL { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
public static class LnkAumid {
  public static string Set(string lnk, string aumid) {
    object o = new ShellLinkL(); IPersistFileL pf = (IPersistFileL)o; pf.Load(lnk, 2);
    IPropStoreL ps = (IPropStoreL)o; PKL k; k.fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); k.pid = 5;
    PVL v = new PVL(); v.vt = 31; v.p = Marshal.StringToCoTaskMemUni(aumid);
    int hr = ps.SetValue(ref k, ref v); Marshal.FreeCoTaskMem(v.p);
    if (hr < 0) return "SetValue hr=" + hr;
    hr = ps.Commit(); if (hr < 0) return "Commit hr=" + hr;
    pf.Save(lnk, true); return "ok";
  }
}
'@
$res='creado, identidad '+[LnkAumid]::Set($env:CT_LNK,$env:CT_AUMID)
} catch { $res='creado, identidad FALLO: '+$_.Exception.Message }
}
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class CtShell { [DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, System.IntPtr a, System.IntPtr b); }'
[CtShell]::SHChangeNotify(0x08000000,0,[System.IntPtr]::Zero,[System.IntPtr]::Zero)
try { Start-Process -FilePath (Join-Path $env:WINDIR 'System32\\ie4uinit.exe') -ArgumentList '-show' -WindowStyle Hidden } catch {}
Write-Output $res`;

/** Crea un acceso directo (.lnk) en Windows con el logo de la instancia. */
/** Escribe UN archivo de icono (nombre único) que pueden compartir varios accesos directos. */
function prepareIcon(iconPng, iconDir) {
  fs.mkdirSync(iconDir, { recursive: true });
  const ico = path.join(iconDir, `icon-${Date.now()}.ico`);
  fs.writeFileSync(ico, pngToIco(iconPng));
  return ico;
}
/** Borra los iconos antiguos de la carpeta, conservando el vigente. */
function cleanupIcons(iconDir, keep) {
  try { for (const f of fs.readdirSync(iconDir)) if (/^icon(-\d+)?\.ico$/.test(f) && path.join(iconDir, f) !== keep) fs.rmSync(path.join(iconDir, f), { force: true }); } catch {}
}

function createWindowsShortcut({ lnkPath, target, args, workDir, iconPng, iconDir, icoPath, description, aumid, log, run = execFileSync }) {
  fs.mkdirSync(path.dirname(lnkPath), { recursive: true });
  let iconLocation = target + ',0';
  if (icoPath) iconLocation = icoPath + ',0';
  else if (iconPng) {
    // Nombre único por versión: Windows cachea los iconos por ruta, y con el mismo nombre seguiría mostrando el viejo.
    const ico = prepareIcon(iconPng, iconDir);
    cleanupIcons(iconDir, ico);
    iconLocation = ico + ',0';
  }
  const run1 = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(LNK_SCRIPT, 'utf16le').toString('base64')], {
    env: { ...process.env, CT_LNK: lnkPath, CT_TARGET: target, CT_ARGS: args || '', CT_WD: workDir || path.dirname(target), CT_ICON: iconLocation, CT_DESC: description || '', CT_AUMID: aumid || '' },
    stdio: 'pipe',
  });
  if (log) { try { log('  acceso directo ' + path.basename(lnkPath) + ': ' + String(run1 || '').trim().replace(/\s+/g, ' ').slice(0, 200)); } catch {} }
  if (!fs.existsSync(lnkPath)) throw new Error(t('core.lnkFail'));
  return lnkPath;
}

module.exports = { createWindowsShortcut, prepareIcon, cleanupIcons };
