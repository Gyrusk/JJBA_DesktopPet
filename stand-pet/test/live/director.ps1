# Live showcase take on the real desktop: records the screen (ffmpeg ddagrab + NVENC, 60 fps), launches
# Stand Pet with test/live/live.steps.json, and plays the human part with real input: double-click to
# summon, typing in Notepad, grab-and-throw, dragging and closing a window the pet stands on.
#   powershell -ExecutionPolicy Bypass -File test/live/director.ps1 -Out <dir> -FFmpeg <ffmpeg.exe> [-Seconds 113]
param([string]$Out, [string]$FFmpeg, [int]$Seconds = 113, [switch]$SetupOnly)
$ErrorActionPreference = 'Stop'
$app = Split-Path (Split-Path $PSScriptRoot)
New-Item -ItemType Directory -Force $Out | Out-Null

Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class In {
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public MI mi; [FieldOffset(8)] public KI ki; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  public struct RECT { public int L, T, R, B; }
  public static int[] Frame(IntPtr h) { RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r); return new int[] { r.L, r.T, r.R - r.L, r.B - r.T }; }
  public static int[] Outer(IntPtr h) { RECT r; GetWindowRect(h, out r); return new int[] { r.L, r.T, r.R - r.L, r.B - r.T }; }
  static void Mouse(uint flags, int x, int y) {
    var i = new INPUT[1]; i[0].type = 0; i[0].mi.flags = flags;
    i[0].mi.dx = (int)Math.Round(x * 65535.0 / 1919); i[0].mi.dy = (int)Math.Round(y * 65535.0 / 1079);
    SendInput(1, i, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Move(int x, int y) { Mouse(0x8001, x, y); }
  public static void Down(int x, int y) { Mouse(0x8003, x, y); }
  public static void Up(int x, int y) { Mouse(0x8005, x, y); }
  public static void Key(ushort vk) {
    var i = new INPUT[2]; i[0].type = 1; i[0].ki.vk = vk; i[1].type = 1; i[1].ki.vk = vk; i[1].ki.flags = 2;
    SendInput(2, i, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Chord(ushort mod, ushort vk) {
    var i = new INPUT[4]; for (int k = 0; k < 4; k++) i[k].type = 1;
    i[0].ki.vk = mod; i[1].ki.vk = vk; i[2].ki.vk = vk; i[2].ki.flags = 2; i[3].ki.vk = mod; i[3].ki.flags = 2;
    SendInput(4, i, Marshal.SizeOf(typeof(INPUT)));
  }
}
'@
[In]::SetProcessDPIAware() | Out-Null

$log = New-Object System.Collections.ArrayList
function Now { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function Note($kind, $vol = 1) { [void]$log.Add(@{ t = (Now); synth = $kind; vol = $vol }) }
function Ease($u) { if ($u -lt 0.5) { 4 * $u * $u * $u } else { 1 - [math]::Pow(-2 * $u + 2, 3) / 2 } }
$script:cx = 960; $script:cy = 540
$glides = New-Object System.Collections.ArrayList
# wall-clock glide: position comes from elapsed time, so a slow input hook drops steps instead of dragging the schedule
function Glide($x, $y, $ms, [switch]$Linear) {
  $x0 = $script:cx; $y0 = $script:cy; $g0 = Now; $n = 0
  while ($true) {
    $e = (Now) - $g0; if ($e -ge $ms) { break }
    $u = if ($Linear) { $e / $ms } else { Ease ($e / $ms) }
    [In]::Move([int]($x0 + ($x - $x0) * $u), [int]($y0 + ($y - $y0) * $u)); $n++
    Start-Sleep -Milliseconds 4
  }
  [In]::Move($x, $y); $script:cx = $x; $script:cy = $y
  [void]$glides.Add("$($g0 - $T0) +$ms -> $((Now) - $g0) ms, $n moves")
}
# the app prints 'POS x y' (main character's chest, screen px) when a step asks; take the newest one
function Pos {
  $l = Get-Content (Join-Path $Out 'app.log') | Select-String 'POS (\d+) (\d+)' | Select-Object -Last 1
  if ($l) { return @([int]$l.Matches[0].Groups[1].Value, [int]$l.Matches[0].Groups[2].Value) } else { return @(1382, 925) }
}function Click($x, $y) { [In]::Down($x, $y); Start-Sleep -Milliseconds 45; [In]::Up($x, $y); Note 'click' }
function WaitWin($proc, $title, $sec = 15) {
  for ($k = 0; $k -lt $sec * 10; $k++) {
    $p = Get-Process $proc -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like $title } | Select-Object -First 1
    if ($p) { return $p.MainWindowHandle }
    Start-Sleep -Milliseconds 100
  }
  throw "no window: $proc $title"
}
# Place a window so its *visible* frame lands at x,y,w,h (Win11 windows have invisible resize borders)
function Place($h, $x, $y, $w, $hh) {
  [In]::ShowWindow($h, 9) | Out-Null
  [In]::SetWindowPos($h, [IntPtr]::Zero, $x, $y, $w, $hh, 0x0040) | Out-Null
  Start-Sleep -Milliseconds 150
  $f = [In]::Frame($h); $o = [In]::Outer($h)
  [In]::SetWindowPos($h, [IntPtr]::Zero, $x - ($f[0] - $o[0]), $y - ($f[1] - $o[1]), $w + ($o[2] - $f[2]), $hh + ($o[3] - $f[3]), 0x0040) | Out-Null
}

# ---------------------------------------------------------------- the stage: your desktop, two windows
$shell = New-Object -ComObject Shell.Application
$shell.MinimizeAll(); Start-Sleep -Milliseconds 900
$notes = Join-Path $Out 'notes.txt'
[IO.File]::WriteAllText($notes, "stand pet - live test`r`n`r`n- finish part 5`r`n- reread steel ball run`r`n- buy a hat`r`n`r`n")
Start-Process notepad.exe -ArgumentList "`"$notes`""
$np = WaitWin 'Notepad' '*notes*'
Place $np 90 430 700 450
Start-Process calc.exe
$calc = WaitWin 'ApplicationFrameHost' 'Calculator*'
Place $calc 1450 300 340 520
Start-Sleep -Milliseconds 800
[In]::Move(960, 200); $script:cx = 960; $script:cy = 200
$f = [In]::Frame($calc); "calc frame: $($f -join ',')"; $f = [In]::Frame($np); "notepad frame: $($f -join ',')"
if ($SetupOnly) { return }

# ---------------------------------------------------------------- record + launch
$raw = Join-Path $Out 'raw.mp4'
$psi = New-Object System.Diagnostics.ProcessStartInfo $FFmpeg
$psi.Arguments = "-y -loglevel error -f lavfi -i ddagrab=output_idx=0:framerate=60:draw_mouse=1 -c:v h264_nvenc -preset p6 -tune hq -rc vbr -cq 17 -b:v 0 -g 120 -t $Seconds `"$raw`""
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.CreateNoWindow = $true
$rec0 = Now; $ff = [System.Diagnostics.Process]::Start($psi)
Start-Sleep -Milliseconds 1500

$snap = Join-Path $Out 'app'; New-Item -ItemType Directory -Force $snap | Out-Null
Remove-Item (Join-Path $snap 'ready.txt') -ErrorAction SilentlyContinue
$env:PET_SNAPSHOT = $snap; $env:PET_STEPS = '@test/live/live.steps.json'
$el = Start-Process -FilePath (Join-Path $app 'node_modules\electron\dist\electron.exe') -ArgumentList '.' -WorkingDirectory $app -PassThru -RedirectStandardOutput (Join-Path $Out 'app.log') -RedirectStandardError (Join-Path $Out 'app.err')
Remove-Item Env:PET_SNAPSHOT, Env:PET_STEPS
$ready = Join-Path $snap 'ready.txt'
for ($k = 0; $k -lt 200 -and -not (Test-Path $ready); $k++) { Start-Sleep -Milliseconds 25 }
$T0 = [int64](Get-Content $ready)
function At($ms) { $due = $T0 + $ms; while ((Now) -lt $due) { Start-Sleep -Milliseconds 2 } }

# Jotaro lands on the taskbar around x 1382 (the app's default spot on a 1920 screen)
$JX = 1382; $JY = 925
# double-click: summon
At 4200; $p = Pos; $JX = $p[0]; $JY = $p[1]; Glide $JX $JY 900
At 5400; Click $JX $JY; Start-Sleep -Milliseconds 90; Click $JX $JY
# typing in Notepad: the typing-speed rush
At 7600; Glide 520 760 900
At 8700; Click 520 760
At 9000; [In]::Chord(0x11, 0x23)   # Ctrl+End
$text = 'ora ora ora ora ora ora ora ora ora ora ora ora ora ora'
$tk = Now; $i = 0
foreach ($ch in $text.ToCharArray()) {
  $vk = if ($ch -eq ' ') { 0x20 } else { [int][char]::ToUpper($ch) }
  [In]::Key([uint16]$vk); if ($i % 2 -eq 0) { Note 'key' 0.5 }
  $i++; $due = $tk + $i * 62; while ((Now) -lt $due) { Start-Sleep -Milliseconds 1 }
}
# Calculator: he hops on at ~13 s (app side); drag the window with him riding it, then close it under him
$f = [In]::Frame($calc)
$gx = $f[0] + 70; $gy = $f[1] + 18   # left of where he stands, so the press lands on the title bar, not on him
At 15200; Glide $gx $gy 900
At 16300; [In]::Down($gx, $gy); Note 'click'
At 16450; Glide ($gx - 620) ($gy + 40) 1800
At 18400; [In]::Up($gx - 620, $gy + 40)
$f = [In]::Frame($calc); $xx = $f[0] + $f[2] - 22; $xy = $f[1] + 16
At 18800; Glide $xx $xy 600
At 19700; Click $xx $xy
# grab and throw, from wherever he landed
At 20950; $p = Pos; $JX = $p[0]; $JY = $p[1]; Glide $JX $JY 650
At 21700; [In]::Down($JX, $JY); Note 'click'
At 21800; Glide ($JX + 120) ($JY - 260) 650
At 22500; Glide ($JX - 260) ($JY - 420) 110 -Linear
[In]::Up($JX - 260, $JY - 420)# out of the way for the fight and the abilities
At 26600; Glide 960 140 900
# the panel (opened by the app at 87.5 s): point at things
At 90200; Glide 1120 260 600
At 91300; Glide 990 640 500
At 100500; Glide 960 140 600

$el.WaitForExit()
At ($Seconds * 1000 - 3000)
while (-not $ff.HasExited -and (Now) -lt $rec0 + $Seconds * 1000 + 4000) { Start-Sleep -Milliseconds 200 }
if (-not $ff.HasExited) { $ff.StandardInput.Write('q'); $ff.WaitForExit(10000) | Out-Null }

# ---------------------------------------------------------------- tidy up: keep the note saved, close both
[In]::SetForegroundWindow($np) | Out-Null; Start-Sleep -Milliseconds 300; [In]::Chord(0x11, 0x53); Start-Sleep -Milliseconds 600
Get-Process Notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*notes*' } | ForEach-Object { [void]$_.CloseMainWindow() }
Get-Process CalculatorApp -ErrorAction SilentlyContinue | ForEach-Object { [void]$_.CloseMainWindow() }
$shell.UndoMinimizeALL()

@{ rec0 = $rec0; t0 = $T0; events = $log; glides = $glides } | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 (Join-Path $Out 'director.json')
"recorded from $rec0, app clock $T0 (+$($T0 - $rec0) ms)"
