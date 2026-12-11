// Stand Pet window watcher. Event-driven: Windows tells us when a top-level window is shown, hidden, moved,
// minimised, restored or brought to the front (SetWinEventHook), and only then do we re-read the window list,
// coalesced to at most ~30 times a second while you drag a window and not at all while nothing changes.
// Prints one JSON line per change:
//   {"w":[[hwnd,l,t,r,b],...] (top of z-order first, physical pixels), "fs":true|false (foreground covers its monitor)}
// Exits when its stdin closes (the app quit or crashed), so it can never outlive Stand Pet.
// Compiled once by watcher.js into the user's app-data folder; the PowerShell script windows.ps1 is the fallback.
using System;
using System.Text;
using System.Threading;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class WinWatch {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);
  delegate void TimerProc(IntPtr h, uint msg, IntPtr id, uint time);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc f, uint pid, uint tid, uint flags);
  [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr h, IntPtr id, uint ms, TimerProc f);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
  [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG m);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG m);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cb; public RECT mon; public RECT work; public uint flags; }
  [StructLayout(LayoutKind.Sequential)] public struct MSG { public IntPtr h; public uint msg; public IntPtr w; public IntPtr l; public uint time; public int x, y; }
  static readonly HashSet<string> Skip = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow", "TopLevelWindowForOverflowXamlIsland" };
  static uint Self;
  static volatile bool dirty = true;
  static string last = "";
  static int quiet = 0;
  // the delegates must stay referenced or the GC frees them under Windows' feet
  static WinEventProc onEvent = OnEvent;
  static TimerProc onTimer = OnTimer;

  static void OnEvent(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time) {
    if (idObject != 0 || idChild != 0 || hwnd == IntPtr.Zero) return;  // windows only, not carets/cursors/controls
    if (ev == 0x800B && GetAncestor(hwnd, 2) != hwnd) return;           // location changes of child windows don't matter
    dirty = true;
  }
  static void OnTimer(IntPtr h, uint msg, IntPtr id, uint time) {
    // safety net: re-read every ~3 s even without events (some apps move windows without telling anyone)
    if (!dirty && ++quiet < 90) return;
    quiet = 0; dirty = false;
    string s = Take();
    if (s != last) { last = s; Console.Out.WriteLine(s); Console.Out.Flush(); }
  }
  static string Take() {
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
    sb.Append("],\"fs\":").Append(Fullscreen() ? "true" : "false");
    sb.Append(",\"app\":\"").Append(ForegroundProcess()).Append("\"}");
    return sb.ToString();
  }
  // Only the executable's name (e.g. "code", "chrome"), never the window title: Stand Pet must not read
  // what you are looking at, only roughly what kind of app it is.
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder s, ref uint n);
  static uint lastPid = 0; static string lastName = "";
  static string ForegroundProcess() {
    var h = GetForegroundWindow();
    if (h == IntPtr.Zero) return "";
    uint pid; GetWindowThreadProcessId(h, out pid);
    if (pid == 0 || pid == Self) return "";
    if (pid == lastPid) return lastName;
    string name = "";
    var p = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
    if (p != IntPtr.Zero) {
      var sb = new StringBuilder(520); uint n = 520;
      if (QueryFullProcessImageName(p, 0, sb, ref n)) {
        string s = sb.ToString(); int k = s.LastIndexOf('\\'); s = k >= 0 ? s.Substring(k + 1) : s;
        if (s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) s = s.Substring(0, s.Length - 4);
        var clean = new StringBuilder();
        foreach (char c in s.ToLowerInvariant()) if (char.IsLetterOrDigit(c) || c == '.' || c == '_' || c == '-') clean.Append(c);
        name = clean.ToString();
      }
      CloseHandle(p);
    }
    lastPid = pid; lastName = name;
    return name;
  }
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
  public static void Main(string[] args) {
    SetThreadDpiAwarenessContext(new IntPtr(-4)); // per-monitor v2: physical pixels everywhere
    uint.TryParse(Environment.GetEnvironmentVariable("STANDPET_PID") ?? "0", out Self);
    // our lifeline: when Stand Pet goes away its end of the pipe closes and we leave with it
    var life = new Thread(() => { try { while (Console.In.ReadLine() != null) { } } catch { } Environment.Exit(0); });
    life.IsBackground = true; life.Start();
    const uint OUT_OF_CONTEXT = 0x0000, SKIP_OWN = 0x0002;
    SetWinEventHook(0x0003, 0x0003, IntPtr.Zero, onEvent, 0, 0, OUT_OF_CONTEXT | SKIP_OWN); // foreground
    SetWinEventHook(0x000A, 0x000B, IntPtr.Zero, onEvent, 0, 0, OUT_OF_CONTEXT | SKIP_OWN); // move/size start-end
    SetWinEventHook(0x0016, 0x0017, IntPtr.Zero, onEvent, 0, 0, OUT_OF_CONTEXT | SKIP_OWN); // minimise start-end
    SetWinEventHook(0x8001, 0x8003, IntPtr.Zero, onEvent, 0, 0, OUT_OF_CONTEXT | SKIP_OWN); // destroy, show, hide
    SetWinEventHook(0x800B, 0x800B, IntPtr.Zero, onEvent, 0, 0, OUT_OF_CONTEXT | SKIP_OWN); // location change
    SetWinEventHook(0x8017, 0x8018, IntPtr.Zero, onEvent, 0, 0, OUT_OF_CONTEXT | SKIP_OWN); // cloaked, uncloaked
    SetTimer(IntPtr.Zero, IntPtr.Zero, 33, onTimer);
    MSG m;
    while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref m); DispatchMessage(ref m); }
  }
}
