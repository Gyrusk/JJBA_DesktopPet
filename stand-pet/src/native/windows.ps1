# Long-lived helper: prints one JSON line whenever the set of visible top-level windows changes.
# {"w":[[hwnd,l,t,r,b],...] (top of z-order first, physical pixels), "fs":true|false (foreground app is fullscreen)}
# The owning Electron process id arrives in $env:STANDPET_PID so its own windows are skipped.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class Snap {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cb; public RECT mon; public RECT work; public uint flags; }
  static readonly HashSet<string> Skip = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow" };
  public static uint Self;
  public static string Take() {
    SetThreadDpiAwarenessContext(new IntPtr(-4)); // per-monitor v2: physical pixels everywhere
    var sb = new StringBuilder("{\"w\":[");
    bool first = true;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h) || GetWindowTextLength(h) == 0) return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80) != 0) return true;                    // WS_EX_TOOLWINDOW
      int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (cloaked != 0) return true;                         // other virtual desktop / hidden UWP
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == Self) return true;
      var cls = new StringBuilder(64); GetClassName(h, cls, 64);
      if (Skip.Contains(cls.ToString())) return true;
      RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true; // visible frame, no shadow
      if (r.R - r.L < 120 || r.B - r.T < 60) return true;
      if (!first) sb.Append(',');
      first = false;
      sb.Append('[').Append(h.ToInt64()).Append(',').Append(r.L).Append(',').Append(r.T).Append(',').Append(r.R).Append(',').Append(r.B).Append(']');
      return true;
    }, IntPtr.Zero);
    sb.Append("],\"fs\":").Append(Fullscreen() ? "true" : "false").Append('}');
    return sb.ToString();
  }
  // a game or video owns the screen: its window covers the whole monitor
  static bool Fullscreen() {
    var h = GetForegroundWindow();
    if (h == IntPtr.Zero) return false;
    var cls = new StringBuilder(64); GetClassName(h, cls, 64);
    if (Skip.Contains(cls.ToString())) return false;
    uint pid; GetWindowThreadProcessId(h, out pid);
    if (pid == Self) return false;
    RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return false;
    var mi = new MONITORINFO(); mi.cb = Marshal.SizeOf(mi);
    if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return false;
    return r.L <= mi.mon.L && r.T <= mi.mon.T && r.R >= mi.mon.R && r.B >= mi.mon.B;
  }
}
'@
[Snap]::Self = [uint32]$env:STANDPET_PID
$last = ''
while ($true) {
  $s = [Snap]::Take()
  if ($s -ne $last) { [Console]::Out.WriteLine($s); [Console]::Out.Flush(); $last = $s }
  Start-Sleep -Milliseconds 120
}
