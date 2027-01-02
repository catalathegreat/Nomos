// Site acikken bilgisayar kendiliginden uykuya gecmesin (SPEC-v40 1.3). Guc ayari degistirilmez: istek yalniz bu surec yasadikca
// gecerlidir, baslatici kapaninca kalkar. Kapagi kapatmak ve elle uyutmak engellenmez; ekran kararabilir.
// Kapatmak icin ZORBY_ALLOW_SLEEP=1.
import { spawn } from 'node:child_process';

export function uyanikKomutu(pid, platform = process.platform) {
  if (platform === 'win32') {
    // ES_CONTINUOUS | ES_SYSTEM_REQUIRED; baslatici kapaninca Wait-Process biter, istek kendiliginden kalkar
    const ps = "$k = Add-Type -PassThru -Name U -Namespace Zorby -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; "
      + `if ($k::SetThreadExecutionState([uint32]2147483649) -eq 0) { exit 2 }; Wait-Process -Id ${Number(pid)}`;
    return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')] };
  }
  if (platform === 'darwin') return { cmd: 'caffeinate', args: ['-i', '-w', String(Number(pid))] };
  return { cmd: 'systemd-inhibit', args: ['--what=idle:sleep', '--who=Zorby Map', '--why=Site acik / Site is open', 'tail', `--pid=${Number(pid)}`, '-f', '/dev/null'] };
}

// Doner: { stop() }. Arac yoksa ya da dusserse site yine calisir.
export function uyanikTut({ pid = process.pid, env = process.env, spawnImpl = spawn, platform = process.platform } = {}) {
  if (String(env.ZORBY_ALLOW_SLEEP ?? '').trim() === '1') return { active: false, stop() {} };
  let proc = null;
  try {
    const { cmd, args } = uyanikKomutu(pid, platform);
    proc = spawnImpl(cmd, args, { stdio: 'ignore', windowsHide: true });
    proc.on('error', () => { proc = null; });
    proc.on('exit', () => { proc = null; });
    if (proc.unref) proc.unref();
  } catch { proc = null; }
  return {
    get active() { return !!proc; },
    stop() { if (proc) { try { proc.kill(); } catch { /* kapali */ } proc = null; } },
  };
}
