using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Windows.Automation;
using System.Runtime.InteropServices;

namespace PhoneBox.Agent;

/// <summary>
/// The window of the browser that is playing (YouTube and the like) as single JPEG frames for the phone's Vídeo tab. The phone asks for each
/// frame; nothing is captured while nobody asks, nothing is recorded or kept, and only a browser window is ever captured (never the whole
/// desktop). It captures what is on screen, so the video tab has to be the active one in that window and not covered by another window.
/// </summary>
public sealed partial class ScreenShare
{
    /// <summary>Largest first, so the main window wins over small pop-ups.</summary>
    internal static IEnumerable<T> LargestFirst<T>(IEnumerable<T> windows, Func<T, long> area) => windows.OrderByDescending(area);

    private delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int max);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out Rect rect, int size);
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
    private static readonly IntPtr PerMonitorV2 = new(-4);
    private const int DwmExtendedFrameBounds = 9;

    /// <summary>One frame of the best browser window, scaled to at most <paramref name="maxWidth"/> px wide; null when no browser window can be seen.</summary>
    private readonly SemaphoreSlim _one = new(1, 1);
    /// <summary>Why the last capture returned nothing (for the 404 answer and the logs).</summary>
    public string LastNote { get; private set; } = "";

    // motion tracking for "auto": a small grey copy of the last frame and a decaying heat map of what changed (per window)
    private const int GridW = 128;
    private IntPtr _tracked;
    private byte[]? _prev;
    private float[]? _heat;
    private int _gridH;
    private Rectangle? _box;   // in grid cells

    /// <param name="mode">"video": only the video player (found with UI Automation; else the moving part); "auto": the moving part; "full": the whole window.</param>
    /// <param name="hint">The playing title: the browser window whose title holds it is preferred.</param>
    public Frame? Capture(string? app, int maxWidth, int quality, string mode = "video", string? hint = null)
    {
        if (!_one.Wait(1500)) { LastNote = "busy"; return null; }   // one capture at a time: a slow phone must not pile up GDI work
        try { return CaptureCore(app, maxWidth, quality, mode, hint); }
        finally { _one.Release(); }
    }

    [DllImport("user32.dll")] private static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out Rect r);

    // The video player's rectangle on screen, from the page's accessibility tree (YouTube names its player "html5-video-player"). Cached for 1.5 s:
    // walking the tree costs some milliseconds, and the player only moves when the window or the page layout does.
    private IntPtr _playerWindow; private long _playerAt; private Rectangle? _player;
    private Rectangle? PlayerRect(IntPtr window)
    {
        if (_playerWindow == window && Environment.TickCount64 - _playerAt < 1500) return _player;
        Rectangle? found = null;
        try
        {
            var root = AutomationElement.FromHandle(window);
            var request = new CacheRequest();
            request.Add(AutomationElement.ClassNameProperty);
            request.Add(AutomationElement.BoundingRectangleProperty);
            using (request.Activate())
            {
                var groups = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Group));
                foreach (AutomationElement e in groups)
                {
                    if (!(e.Cached.ClassName ?? "").Contains("html5-video-player")) continue;
                    var r = e.Cached.BoundingRectangle;
                    if (r.IsEmpty || r.Width < 200 || r.Height < 120) continue;
                    found = new Rectangle((int)r.X, (int)r.Y, (int)r.Width, (int)r.Height);
                    break;
                }
            }
        }
        catch { }
        _playerWindow = window; _playerAt = Environment.TickCount64; _player = found;
        return found;
    }

    // The window as Windows paints it for itself (works while another window covers it, unlike copying the screen). Null when it cannot.
    private static Bitmap? PrintedWindow(IntPtr h, out Rectangle bounds)
    {
        bounds = Rectangle.Empty;
        if (!GetWindowRect(h, out var r)) return null;
        bounds = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
        if (bounds.Width < 50 || bounds.Height < 50 || bounds.Width > 8000 || bounds.Height > 8000) return null;
        var bmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
        bool ok;
        using (var g = Graphics.FromImage(bmp))
        {
            var hdc = g.GetHdc();
            try { ok = PrintWindow(h, hdc, 2); }   // PW_RENDERFULLCONTENT: what the compositor has, for Chromium too
            finally { g.ReleaseHdc(hdc); }
        }
        if (!ok) { bmp.Dispose(); return null; }
        return bmp;
    }

    private Frame? CaptureCore(string? app, int maxWidth, int quality, string mode, string? hint)
    {
        maxWidth = Math.Clamp(maxWidth, 320, 1600);
        quality = Math.Clamp(quality, 25, 90);
        var previous = SetThreadDpiAwarenessContext(PerMonitorV2);   // pixel coordinates, whatever the display scaling is
        try
        {
            var wanted = ProcessFor(app);
            var found = new List<(IntPtr H, Rectangle R, string Title, string Proc)>();
            EnumWindows((h, _) =>
            {
                if (!IsWindowVisible(h) || IsIconic(h)) return true;
                var title = new System.Text.StringBuilder(256);
                if (GetWindowText(h, title, 256) == 0) return true;
                GetWindowThreadProcessId(h, out var pid);
                string name;
                try { name = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { return true; }
                if (!Browsers.Contains(name) || (wanted is not null && name != wanted)) return true;
                if (DwmGetWindowAttribute(h, DwmExtendedFrameBounds, out var r, Marshal.SizeOf<Rect>()) != 0) return true;
                var rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                if (rect.Width < 200 || rect.Height < 150) return true;
                found.Add((h, rect, title.ToString(), name));
                return true;
            }, IntPtr.Zero);
            if (found.Count == 0 && wanted is not null) return CaptureCore(null, maxWidth, quality, mode, hint);
            var withTitle = string.IsNullOrWhiteSpace(hint) ? found : found.Where(f => f.Title.Contains(hint.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();
            var pick = LargestFirst(withTitle.Count > 0 ? withTitle : found, f => (long)f.R.Width * f.R.Height).Cast<(IntPtr H, Rectangle R, string Title, string Proc)?>().FirstOrDefault();
            if (pick is null) { LastNote = $"no browser window (seen {found.Count}, wanted {wanted ?? "any"})"; return null; }
            var (handle, area, windowTitle, proc) = pick.Value;
            var screen = SystemInformation_VirtualScreen();
            area.Intersect(screen);
            if (area.Width < 50 || area.Height < 50) { LastNote = $"window off screen ({area})"; return null; }
            Bitmap? full = null;
            var source = Rectangle.Empty;
            var cropped = false;
            if (mode == "video" && PlayerRect(handle) is { } player)
            {
                // exactly the video player, painted by the window itself (still right when something covers it); on a failure, copy that part of the screen
                full = PrintedWindow(handle, out var win);
                if (full is not null)
                {
                    source = Rectangle.Intersect(new Rectangle(player.X - win.X, player.Y - win.Y, player.Width, player.Height), new Rectangle(Point.Empty, full.Size));
                }
                else
                {
                    var onScreen = Rectangle.Intersect(player, screen);
                    if (onScreen.Width >= 200 && onScreen.Height >= 120)
                    {
                        full = new Bitmap(onScreen.Width, onScreen.Height, PixelFormat.Format24bppRgb);
                        using var gg = Graphics.FromImage(full);
                        gg.CopyFromScreen(onScreen.Location, Point.Empty, onScreen.Size);
                        source = new Rectangle(Point.Empty, onScreen.Size);
                    }
                }
                cropped = full is not null && source.Width >= 200 && source.Height >= 120;
                if (!cropped) { full?.Dispose(); full = null; }
            }
            if (full is null)
            {
                full = new Bitmap(area.Width, area.Height, PixelFormat.Format24bppRgb);
                using (var g = Graphics.FromImage(full)) g.CopyFromScreen(area.Location, Point.Empty, area.Size);
                source = new Rectangle(Point.Empty, area.Size);
            }
            using var owned = full;
            if (!cropped && mode != "full" && TrackMotion(handle, full) is { } moving)
            {
                // grid cells -> pixels, with a small margin so the picture's edge is not cut
                var sx = area.Width / (double)GridW; var sy = area.Height / (double)_gridH;
                var margin = (int)(sx * 1.5);
                source = Rectangle.Intersect(new Rectangle((int)(moving.X * sx) - margin, (int)(moving.Y * sy) - margin, (int)(moving.Width * sx) + 2 * margin, (int)(moving.Height * sy) + 2 * margin), source);
                cropped = source.Width >= 200 && source.Height >= 120;
                if (!cropped) source = new Rectangle(Point.Empty, area.Size);
            }
            var w = Math.Min(maxWidth, source.Width);
            var h2 = Math.Max(1, (int)Math.Round(source.Height * (w / (double)source.Width)));
            using var small = new Bitmap(w, h2, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(small)) { g.InterpolationMode = InterpolationMode.HighQualityBilinear; g.DrawImage(owned, new Rectangle(0, 0, w, h2), source, GraphicsUnit.Pixel); }
            using var ms = new MemoryStream();
            var jpeg = ImageCodecInfo.GetImageEncoders().First(c => c.MimeType == "image/jpeg");
            using var p = new EncoderParameters(1);
            p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
            small.Save(ms, jpeg, p);
            return new Frame(ms.ToArray(), small.Width, small.Height, windowTitle, proc, cropped);
        }
        finally { if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous); }
    }

    // Looks for the moving picture. A frame is reduced to GridW columns of grey; what changed since the last frame heats the map, the heat fades
    // by a third per frame, and the box is the part that stays hot. With no motion the last box is kept (a paused video stays framed).
    private Rectangle? TrackMotion(IntPtr window, Bitmap full)
    {
        var gh = Math.Max(8, (int)Math.Round(full.Height * (GridW / (double)full.Width)));
        using var tiny = new Bitmap(GridW, gh, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(tiny)) { g.InterpolationMode = InterpolationMode.Bilinear; g.DrawImage(full, 0, 0, GridW, gh); }
        var data = tiny.LockBits(new Rectangle(0, 0, GridW, gh), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        var gray = new byte[GridW * gh];
        try
        {
            var row = new byte[Math.Abs(data.Stride)];
            for (var y = 0; y < gh; y++)
            {
                Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, GridW * 3);
                for (var x = 0; x < GridW; x++) gray[y * GridW + x] = (byte)((row[x * 3] + row[x * 3 + 1] * 6 + row[x * 3 + 2] * 3) / 10);
            }
        }
        finally { tiny.UnlockBits(data); }
        if (_tracked != window || _prev is null || _prev.Length != gray.Length)
        {
            _tracked = window; _prev = gray; _heat = new float[gray.Length]; _gridH = gh; _box = null;
            return null;
        }
        var heat = _heat!;
        for (var i = 0; i < gray.Length; i++)
            heat[i] = heat[i] * 0.67f + (Math.Abs(gray[i] - _prev[i]) > 12 ? 1f : 0f);
        _prev = gray; _gridH = gh;
        if (MotionBox(heat, GridW, gh, 1.2f) is { } box) _box = box;
        return _box;
    }

    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);

    // SM_XVIRTUALSCREEN..SM_CYVIRTUALSCREEN follow the thread's DPI awareness, like the window rectangles above
    private static Rectangle SystemInformation_VirtualScreen() => new(GetSystemMetrics(76), GetSystemMetrics(77), GetSystemMetrics(78), GetSystemMetrics(79));
}
