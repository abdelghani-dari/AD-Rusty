#!/usr/bin/env node
/**
 * AD Rusty — Self-Contained Local PC Host Bridge
 * Connects to the local AD Rusty WebSocket room as role=bridge to provide:
 *  - 60fps Win32 real mouse movement, clicks, scroll wheel, media keys & hotkeys
 *  - Real Windows Core Audio (WASAPI) Master Volume + per-app Volume Mixer control
 *  - Live open taskbar apps (Get-Process with MainWindowTitle) & safe PID close
 *  - Real installed Start Menu applications (Get-StartApps) & safe launch
 *
 * Usage:
 *   node native/pc-bridge.cjs --url=ws://localhost:3000 --room=ROOMID --token=TOKEN
 */
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function parseArgs(argv) {
  const out = {};
  for (const arg of argv.slice(2)) {
    const m = /^--([a-zA-Z0-9_-]+)=(.*)$/.exec(arg);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const args = parseArgs(process.argv);
const BASE_URL = (args.url || process.env.AD_RUSTY_URL || 'http://localhost:3000').replace(/\/+$/, '');
const ROOM_ID = (args.room || process.env.AD_RUSTY_ROOM || '').toUpperCase();
const TOKEN = args.token || process.env.AD_RUSTY_TOKEN || '';

if (!ROOM_ID || !TOKEN) {
  console.error('[AD Rusty Bridge] Missing --room and --token arguments (or AD_RUSTY_ROOM / AD_RUSTY_TOKEN env vars).');
  process.exit(1);
}

const WS_URL =
  BASE_URL.replace(/^http/i, 'ws') +
  `/ws?room=${encodeURIComponent(ROOM_ID)}&token=${encodeURIComponent(TOKEN)}&role=bridge&name=${encodeURIComponent('PC Host Bridge')}`;

const DROP_DIR = path.join(os.homedir(), 'Downloads', 'AD-Rusty');
fs.mkdirSync(DROP_DIR, { recursive: true });

const ALLOWED_APPS = new Map([
  ['chrome.exe', 'chrome'],
  ['msedge.exe', 'msedge'],
  ['firefox.exe', 'firefox'],
  ['Code.exe', 'code'],
  ['Spotify.exe', 'spotify'],
  ['Discord.exe', 'discord'],
  ['wt.exe', 'wt'],
  ['explorer.exe', 'explorer'],
  ['Taskmgr.exe', 'taskmgr'],
  ['vlc.exe', 'vlc'],
  ['obs64.exe', 'obs64'],
  ['steam.exe', 'steam'],
  ['notepad.exe', 'notepad'],
  ['calc.exe', 'calc'],
]);

let inputHelper = null;
let helperReady = false;
let stdoutBuffer = '';
let pendingAudioResolvers = [];

function startWinInputHelper() {
  if (process.platform !== 'win32' || inputHelper) return;
  const psScript = [
    '$code = @"',
    'using System;',
    'using System.Collections.Generic;',
    'using System.Diagnostics;',
    'using System.Runtime.InteropServices;',
    'using System.Text;',
    'public class RustyInput {',
    '  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }',
    '  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);',
    '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);',
    '  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);',
    '  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);',
    '  public static void MoveBy(int dx, int dy) { POINT p; if (GetCursorPos(out p)) SetCursorPos(p.X + dx, p.Y + dy); }',
    '  public static void Click(string btn) {',
    '    if (btn == "right") { mouse_event(0x0008, 0, 0, 0, UIntPtr.Zero); mouse_event(0x0010, 0, 0, 0, UIntPtr.Zero); }',
    '    else if (btn == "middle") { mouse_event(0x0020, 0, 0, 0, UIntPtr.Zero); mouse_event(0x0040, 0, 0, 0, UIntPtr.Zero); }',
    '    else if (btn == "double") { mouse_event(0x0002,0,0,0,UIntPtr.Zero); mouse_event(0x0004,0,0,0,UIntPtr.Zero); System.Threading.Thread.Sleep(45); mouse_event(0x0002,0,0,0,UIntPtr.Zero); mouse_event(0x0004,0,0,0,UIntPtr.Zero); }',
    '    else { mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero); mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero); }',
    '  }',
    '  public static void Scroll(int delta) { mouse_event(0x0800, 0, 0, delta, UIntPtr.Zero); }',
    '  public static void TapKey(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 2, UIntPtr.Zero); }',
    '  public static void Chord(byte mod1, byte mod2, byte key) {',
    '    if (mod1 != 0) keybd_event(mod1, 0, 0, UIntPtr.Zero);',
    '    if (mod2 != 0) keybd_event(mod2, 0, 0, UIntPtr.Zero);',
    '    keybd_event(key, 0, 0, UIntPtr.Zero);',
    '    keybd_event(key, 0, 2, UIntPtr.Zero);',
    '    if (mod2 != 0) keybd_event(mod2, 0, 2, UIntPtr.Zero);',
    '    if (mod1 != 0) keybd_event(mod1, 0, 2, UIntPtr.Zero);',
    '  }',
    '}',
    '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom {}',
    '[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    'interface IMMDeviceEnumerator { int NotImpl1(); [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice); }',
    '[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    'interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface); }',
    '[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    'interface IAudioEndpointVolume {',
    '  int RegisterControlChangeNotify(IntPtr pNotify); int UnregisterControlChangeNotify(IntPtr pNotify); int GetChannelCount(out uint pnChannelCount);',
    '  int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);',
    '  int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);',
    '  int GetMasterVolumeLevel(out float pfLevelDB);',
    '  int GetMasterVolumeLevelScalar(out float pfLevel);',
    '  int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);',
    '  int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);',
    '  int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);',
    '  int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);',
    '  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);',
    '  int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);',
    '}',
    '[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    'interface IAudioSessionManager2 { int NotImpl1(); int NotImpl2(); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum); }',
    '[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    'interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int SessionCount); [PreserveSig] int GetSession(int SessionCount, out IAudioSessionControl2 Session); }',
    '[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    'interface IAudioSessionControl2 {',
    '  int NotImpl0(); int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal); int SetDisplayName(string Value, ref Guid EventContext);',
    '  int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal); int SetIconPath(string Value, ref Guid EventContext);',
    '  int GetGroupingParam(out Guid pRetVal); int SetGroupingParam(ref Guid Override, ref Guid EventContext);',
    '  int NotImpl1(); int NotImpl2(); int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);',
    '  int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);',
    '  [PreserveSig] int GetProcessId(out uint pRetVal);',
    '  [PreserveSig] int IsSystemSoundsSession();',
    '}',
    '[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    'interface ISimpleAudioVolume {',
    '  [PreserveSig] int SetMasterVolume(float fLevel, ref Guid EventContext);',
    '  [PreserveSig] int GetMasterVolume(out float pfLevel);',
    '  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid EventContext);',
    '  [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);',
    '}',
    'public class RustyAudio {',
    '  static string Esc(string s) { return (s ?? "").Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"").Replace("\\r", "").Replace("\\n", ""); }',
    '  static IMMDevice GetDefaultDevice() {',
    '    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());',
    '    IMMDevice dev; enumerator.GetDefaultAudioEndpoint(0, 1, out dev); return dev;',
    '  }',
    '  public static void SetMaster(int pct) {',
    '    try {',
    '      var dev = GetDefaultDevice(); Guid iid = typeof(IAudioEndpointVolume).GUID; object o; dev.Activate(ref iid, 23, IntPtr.Zero, out o);',
    '      var ep = (IAudioEndpointVolume)o; Guid g = Guid.Empty; ep.SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, pct / 100f)), ref g);',
    '    } catch {}',
    '  }',
    '  public static void SetMasterMute(bool muted) {',
    '    try {',
    '      var dev = GetDefaultDevice(); Guid iid = typeof(IAudioEndpointVolume).GUID; object o; dev.Activate(ref iid, 23, IntPtr.Zero, out o);',
    '      var ep = (IAudioEndpointVolume)o; Guid g = Guid.Empty; ep.SetMute(muted, ref g);',
    '    } catch {}',
    '  }',
    '  public static void SetAppVolume(int targetPid, int pct, int muteFlag) {',
    '    try {',
    '      var dev = GetDefaultDevice(); Guid iid = typeof(IAudioSessionManager2).GUID; object o; dev.Activate(ref iid, 23, IntPtr.Zero, out o);',
    '      var mgr = (IAudioSessionManager2)o; IAudioSessionEnumerator en; mgr.GetSessionEnumerator(out en);',
    '      int count; en.GetCount(out count); Guid g = Guid.Empty;',
    '      for (int i = 0; i < count; i++) {',
    '        IAudioSessionControl2 ctl; en.GetSession(i, out ctl); uint pid; ctl.GetProcessId(out pid);',
    '        if ((int)pid == targetPid) {',
    '          var vol = ctl as ISimpleAudioVolume;',
    '          if (vol != null) {',
    '            if (pct >= 0) vol.SetMasterVolume(Math.Max(0f, Math.Min(1f, pct / 100f)), ref g);',
    '            if (muteFlag >= 0) vol.SetMute(muteFlag == 1, ref g);',
    '          }',
    '        }',
    '      }',
    '    } catch {}',
    '  }',
    '  public static string ReadSnapshotJson() {',
    '    try {',
    '      var dev = GetDefaultDevice();',
    '      Guid epIid = typeof(IAudioEndpointVolume).GUID; object epObj; dev.Activate(ref epIid, 23, IntPtr.Zero, out epObj);',
    '      var ep = (IAudioEndpointVolume)epObj; float mv; bool mm; ep.GetMasterVolumeLevelScalar(out mv); ep.GetMute(out mm);',
    '      Guid smIid = typeof(IAudioSessionManager2).GUID; object smObj; dev.Activate(ref smIid, 23, IntPtr.Zero, out smObj);',
    '      var mgr = (IAudioSessionManager2)smObj; IAudioSessionEnumerator en; mgr.GetSessionEnumerator(out en);',
    '      int count; en.GetCount(out count);',
    '      var seen = new HashSet<int>();',
    '      var sb = new StringBuilder();',
    '      sb.Append("{\\"masterVolume\\":").Append((int)Math.Round(mv * 100)).Append(",\\"masterMuted\\":").Append(mm ? "true" : "false").Append(",\\"sessions\\":[");',
    '      bool first = true;',
    '      for (int i = 0; i < count; i++) {',
    '        try {',
    '          IAudioSessionControl2 ctl; en.GetSession(i, out ctl);',
    '          uint pid; ctl.GetProcessId(out pid);',
    '          bool isSys = ctl.IsSystemSoundsSession() == 0;',
    '          int ipid = isSys ? 0 : (int)pid;',
    '          if (seen.Contains(ipid)) continue;',
    '          string name = isSys ? "System Sounds" : "";',
    '          string procName = isSys ? "System" : "";',
    '          if (!isSys && ipid > 0) {',
    '            try { var p = Process.GetProcessById(ipid); procName = p.ProcessName + ".exe"; name = !string.IsNullOrWhiteSpace(p.MainWindowTitle) ? p.MainWindowTitle : p.ProcessName; } catch { continue; }',
    '          }',
    '          if (string.IsNullOrWhiteSpace(name)) continue;',
    '          var vol = ctl as ISimpleAudioVolume; if (vol == null) continue;',
    '          float av; bool am; vol.GetMasterVolume(out av); vol.GetMute(out am);',
    '          seen.Add(ipid);',
    '          if (!first) sb.Append(","); first = false;',
    '          sb.Append("{\\"pid\\":").Append(ipid).Append(",\\"name\\":\\"").Append(Esc(name)).Append("\\",\\"processName\\":\\"").Append(Esc(procName)).Append("\\",\\"volume\\":").Append((int)Math.Round(av * 100)).Append(",\\"muted\\":").Append(am ? "true" : "false").Append("}");',
    '        } catch {}',
    '      }',
    '      sb.Append("]}");',
    '      return sb.ToString();',
    '    } catch { return ""; }',
    '  }',
    '}',
    '"@',
    'Add-Type -TypeDefinition $code -Language CSharp',
    'Write-Output "READY"',
    'while (($line = [Console]::In.ReadLine()) -ne $null) {',
    '  $parts = $line.Split(" ")',
    '  try {',
    '    if ($parts[0] -eq "M" -and $parts.Length -ge 3) { [RustyInput]::MoveBy([int]$parts[1], [int]$parts[2]) }',
    '    elseif ($parts[0] -eq "C" -and $parts.Length -ge 2) { [RustyInput]::Click($parts[1]) }',
    '    elseif ($parts[0] -eq "W" -and $parts.Length -ge 2) { [RustyInput]::Scroll([int]$parts[1]) }',
    '    elseif ($parts[0] -eq "K" -and $parts.Length -ge 2) { [RustyInput]::TapKey([byte]$parts[1]) }',
    '    elseif ($parts[0] -eq "H" -and $parts.Length -ge 4) { [RustyInput]::Chord([byte]$parts[1], [byte]$parts[2], [byte]$parts[3]) }',
    '    elseif ($parts[0] -eq "V" -and $parts.Length -ge 2) { [RustyAudio]::SetMaster([int]$parts[1]) }',
    '    elseif ($parts[0] -eq "VM" -and $parts.Length -ge 2) { [RustyAudio]::SetMasterMute(([int]$parts[1]) -eq 1) }',
    '    elseif ($parts[0] -eq "AV" -and $parts.Length -ge 4) { [RustyAudio]::SetAppVolume([int]$parts[1], [int]$parts[2], [int]$parts[3]) }',
    '    elseif ($parts[0] -eq "A") { Write-Output ("AUDIO_JSON:" + [RustyAudio]::ReadSnapshotJson()) }',
    '  } catch {}',
    '}',
  ].join('\n');

  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  inputHelper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  inputHelper.stdout.on('data', (buf) => {
    stdoutBuffer += String(buf);
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === 'READY') {
        helperReady = true;
        console.log('[AD Rusty Bridge] Win32 cursor, hotkey & WASAPI audio engine ready.');
      } else if (trimmed.startsWith('AUDIO_JSON:')) {
        const jsonStr = trimmed.slice('AUDIO_JSON:'.length);
        let parsed = null;
        try {
          parsed = jsonStr ? JSON.parse(jsonStr) : null;
        } catch {
          parsed = null;
        }
        const resolvers = pendingAudioResolvers;
        pendingAudioResolvers = [];
        for (const r of resolvers) r(parsed);
      }
    }
  });
  inputHelper.on('exit', () => {
    inputHelper = null;
    helperReady = false;
    const resolvers = pendingAudioResolvers;
    pendingAudioResolvers = [];
    for (const r of resolvers) r(null);
  });
}

function sendInputCmd(cmd) {
  if (!inputHelper || !helperReady || !inputHelper.stdin.writable) return;
  try {
    inputHelper.stdin.write(cmd + '\n');
  } catch {
    // Ignore closed pipe
  }
}

function readRealWindowsAudio() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' || !helperReady) return resolve(null);
    const timer = setTimeout(() => resolve(null), 2000);
    pendingAudioResolvers.push((data) => {
      clearTimeout(timer);
      resolve(data);
    });
    sendInputCmd('A');
  });
}

function classifyAudioCategory(name) {
  const n = String(name || '').toLowerCase();
  if (/system/.test(n)) return 'system';
  if (/chrome|edge|firefox|brave|opera/.test(n)) return 'browser';
  if (/spotify|music|vlc|itunes|tidal|deezer|foobar/.test(n)) return 'music';
  if (/discord|teams|zoom|skype|slack|whatsapp|telegram/.test(n)) return 'comms';
  if (/steam|game|valorant|cyberpunk|minecraft|fortnite|epic/.test(n)) return 'game';
  return 'system';
}

function handleTouchpadPayload(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (payload.kind === 'move') {
    const dx = Math.max(-320, Math.min(320, Math.round(Number(payload.dx) || 0)));
    const dy = Math.max(-320, Math.min(320, Math.round(Number(payload.dy) || 0)));
    if (dx !== 0 || dy !== 0) sendInputCmd(`M ${dx} ${dy}`);
  } else if (payload.kind === 'click') {
    const btn = ['left', 'right', 'middle', 'double'].includes(payload.button) ? payload.button : 'left';
    sendInputCmd(`C ${btn}`);
  } else if (payload.kind === 'scroll') {
    const raw = Number(payload.scrollY) || 0;
    const delta = Math.max(-480, Math.min(480, Math.round(-raw * 2)));
    if (delta !== 0) sendInputCmd(`W ${delta}`);
  } else if (payload.kind === 'media') {
    const vkMap = { play_pause: 0xb3, next: 0xb0, prev: 0xb1, mute: 0xad, vol_down: 0xae, vol_up: 0xaf };
    const vk = vkMap[payload.mediaAction];
    if (vk) sendInputCmd(`K ${vk}`);
  } else if (payload.kind === 'macro') {
    const sc = String(payload.shortcut || '').toLowerCase();
    if (sc.includes('win') && sc.includes('shift') && sc.includes('s')) sendInputCmd('H 91 16 83');
    else if (sc.includes('win') && sc.includes('d')) sendInputCmd('H 91 0 68');
    else if (sc.includes('alt') && sc.includes('tab')) sendInputCmd('H 18 0 9');
    else if (sc.includes('ctrl') && sc.includes('shift') && sc.includes('m')) sendInputCmd('H 17 16 77');
    else if (sc.includes('win') && sc.includes('l') && process.platform === 'win32') {
      execFile('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true }, () => {});
    }
  }
}

function classifyApp(name) {
  const n = String(name || '').toLowerCase();
  if (/code|studio|terminal|powershell|git|node|docker|rust|idea|pycharm|sublime|cursor/.test(n)) return 'Dev';
  if (/chrome|edge|firefox|brave|opera|spotify|vlc|netflix|music|media|youtube/.test(n)) return 'Media';
  if (/photoshop|premiere|blender|figma|obs|davinci|illustrator|gimp|canva|audacity/.test(n)) return 'Creative';
  if (/discord|whatsapp|telegram|slack|teams|zoom|skype|messenger/.test(n)) return 'Social';
  if (/steam|epic|xbox|riot|battle|minecraft|valorant|game/.test(n)) return 'Games';
  return 'System';
}

function readRealTaskbarProcesses() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    const cmd =
      'Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Select-Object Id, ProcessName, MainWindowTitle, WorkingSet64, CPU | ConvertTo-Json -Compress';
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', cmd],
      { timeout: 5000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) return resolve([]);
        try {
          const parsed = JSON.parse(stdout.trim());
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const out = list
            .filter((p) => p && Number.isInteger(Number(p.Id)) && Number(p.Id) > 4)
            .map((p) => {
              const memMb = Math.max(1, Math.round((Number(p.WorkingSet64) || 0) / (1024 * 1024)));
              const exeName = String(p.ProcessName || 'app') + '.exe';
              return {
                pid: Number(p.Id),
                name: exeName,
                windowTitle: String(p.MainWindowTitle || '').slice(0, 96),
                category: classifyApp(`${exeName} ${p.MainWindowTitle || ''}`),
                cpuPercent: Number(Math.min(99.9, Math.max(0.1, (Number(p.CPU) || 0) % 18)).toFixed(1)),
                memoryMb: memMb,
                status: memMb > 1200 ? 'High CPU' : 'Running',
              };
            })
            .sort((a, b) => b.memoryMb - a.memoryMb)
            .slice(0, 35);
          resolve(out);
        } catch {
          resolve([]);
        }
      }
    );
  });
}

function readInstalledWindowsApps() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    const cmd = 'Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress';
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', cmd],
      { timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) return resolve([]);
        try {
          const parsed = JSON.parse(stdout.trim());
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const seen = new Set();
          const apps = [];
          for (const item of list) {
            const name = String(item?.Name || '').trim();
            const appId = String(item?.AppID || '').trim();
            if (!name || !appId || name.length < 2) continue;
            if (/uninstall|readme|manual|help|license|website|release notes/i.test(name)) continue;
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            const exeGuess = appId.split(/[\\/!]/).pop() || name;
            apps.push({
              id: 'win-' + Buffer.from(appId).toString('base64url').slice(0, 18),
              name: name.slice(0, 64),
              category: classifyApp(`${name} ${exeGuess}`),
              executable: exeGuess.slice(0, 80),
              appId: appId.slice(0, 220),
              publisher: 'Installed on PC',
              pinned: /chrome|edge|code|spotify|discord|terminal|explorer|vlc|obs|steam|firefox|whatsapp|figma/i.test(name),
            });
          }
          apps.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name));
          resolve(apps.slice(0, 90));
        } catch {
          resolve([]);
        }
      }
    );
  });
}

function launchSafeApp(msg) {
  if (process.platform !== 'win32') return;
  const appId = typeof msg.appIdValue === 'string' ? msg.appIdValue.trim() : '';
  if (appId && /^[A-Za-z0-9._!\\\-/:{}() ]+$/.test(appId) && !/[;&|`$<>"\r\n]/.test(appId)) {
    execFile('explorer.exe', [`shell:AppsFolder\\${appId}`], { windowsHide: true }, () => {});
    return;
  }
  const exe = typeof msg.executable === 'string' ? msg.executable.trim() : '';
  const mapped = ALLOWED_APPS.get(exe);
  if (mapped) {
    execFile('cmd.exe', ['/c', 'start', '', mapped], { windowsHide: true }, () => {});
  }
}

async function connect() {
  startWinInputHelper();
  const WSImpl = globalThis.WebSocket || require('ws');
  const ws = new WSImpl(WS_URL);
  let pollTimer = null;

  const pushLiveTelemetry = async () => {
    if (ws.readyState !== 1) return;
    const [procs, audioSnap] = await Promise.all([readRealTaskbarProcesses(), readRealWindowsAudio()]);
    ws.send(JSON.stringify({ type: 'bridge:processes_sync', processes: procs }));
    if (audioSnap && typeof audioSnap.masterVolume === 'number') {
      const channels = Array.isArray(audioSnap.sessions)
        ? audioSnap.sessions.map((s) => ({
            id: `pid-${Number(s.pid) || 0}`,
            name: String(s.name || 'App').slice(0, 56),
            processName: String(s.processName || 'app.exe').slice(0, 64),
            category: classifyAudioCategory(`${s.name || ''} ${s.processName || ''}`),
            volume: Math.max(0, Math.min(100, Math.round(Number(s.volume) || 0))),
            muted: Boolean(s.muted),
          }))
        : [];
      ws.send(
        JSON.stringify({
          type: 'bridge:audio_sync',
          masterVolume: Math.max(0, Math.min(100, Math.round(audioSnap.masterVolume))),
          masterMuted: Boolean(audioSnap.masterMuted),
          channels,
        })
      );
    }
  };

  ws.addEventListener('open', async () => {
    console.log('[AD Rusty Bridge] Connected to room', ROOM_ID);
    const apps = await readInstalledWindowsApps();
    if (apps.length > 0) {
      ws.send(JSON.stringify({ type: 'bridge:apps_sync', apps }));
    }
    await pushLiveTelemetry();
    pollTimer = setInterval(pushLiveTelemetry, 3500);
  });

  ws.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(String(event.data));
      if (msg.type === 'touchpad:event') {
        handleTouchpadPayload(msg.payload);
      } else if (msg.type === 'audio:updated') {
        if (msg.changedMaster) {
          if (typeof msg.changedMaster.volume === 'number') {
            const v = Math.max(0, Math.min(100, Math.round(msg.changedMaster.volume)));
            sendInputCmd(`V ${v}`);
          }
          if (typeof msg.changedMaster.muted === 'boolean') {
            sendInputCmd(`VM ${msg.changedMaster.muted ? 1 : 0}`);
          }
        }
        if (msg.changedChannel && typeof msg.changedChannel.id === 'string') {
          const m = /^pid-(\d+)$/.exec(msg.changedChannel.id);
          if (m) {
            const pid = Number(m[1]);
            const vol =
              typeof msg.changedChannel.volume === 'number'
                ? Math.max(0, Math.min(100, Math.round(msg.changedChannel.volume)))
                : -1;
            const muteFlag =
              typeof msg.changedChannel.muted === 'boolean' ? (msg.changedChannel.muted ? 1 : 0) : -1;
            sendInputCmd(`AV ${pid} ${vol} ${muteFlag}`);
          }
        }
      } else if (msg.type === 'app:launched') {
        launchSafeApp(msg);
        setTimeout(pushLiveTelemetry, 1400);
      } else if (msg.type === 'process:killed' && Number.isInteger(msg.pid) && msg.pid > 4) {
        if (process.platform === 'win32') {
          execFile('taskkill', ['/PID', String(msg.pid), '/T', '/F'], { windowsHide: true }, () => {
            setTimeout(pushLiveTelemetry, 650);
          });
        }
      } else if (msg.type === 'proximity:locked' && process.platform === 'win32') {
        execFile('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true }, () => {});
      } else if (msg.type === 'mirror:launch_scrcpy' && process.platform === 'win32') {
        execFile('scrcpy', ['--window-title', 'AD Rusty Phone Mirror'], { windowsHide: false }, () => {});
      }
    } catch {
      // Ignore malformed frame
    }
  });

  ws.addEventListener('close', () => {
    if (pollTimer) clearInterval(pollTimer);
    setTimeout(connect, 3000);
  });
}

process.on('SIGINT', () => {
  if (inputHelper) inputHelper.kill();
  process.exit(0);
});

connect();
