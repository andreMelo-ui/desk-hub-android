namespace PhoneBox.Agent;

/// <summary>The part of the browser-window capture that is the same on every platform (and is tested on every platform).</summary>
public sealed partial class ScreenShare
{
    // process name (lower case, no .exe) of the browsers a video usually plays in
    internal static readonly string[] Browsers = ["brave", "chrome", "msedge", "firefox", "opera", "vivaldi", "arc"];

    /// <summary>The process name to look for when the media session names its app ("Brave" -> "brave"); null = any browser.</summary>
    internal static string? ProcessFor(string? app)
    {
        var l = (app ?? "").Trim().ToLowerInvariant();
        if (l == "edge") return "msedge";
        return Browsers.Contains(l) ? l : null;
    }

    /// <summary>
    /// Where the picture is moving. <paramref name="heat"/> is a w x h grid where recent change is high (a video repaints every frame, the page
    /// around it does not). The rows and the columns that hold enough change are projected, and the longest run of each gives the box; null when
    /// nothing moves or the moving part is tiny (a blinking cursor, a spinner). Boxes smaller than 6 % of the grid are not a video.
    /// </summary>
    internal static System.Drawing.Rectangle? MotionBox(float[] heat, int w, int h, float hot = 1f)
    {
        var rows = new int[h]; var cols = new int[w];
        for (var y = 0; y < h; y++)
            for (var x = 0; x < w; x++)
                if (heat[y * w + x] >= hot) { rows[y]++; cols[x]++; }
        var (y0, y1) = LongestRun(rows, Math.Max(3, w / 14));
        var (x0, x1) = LongestRun(cols, Math.Max(3, h / 14));
        if (y1 < y0 || x1 < x0) return null;
        var box = new System.Drawing.Rectangle(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
        return (long)box.Width * box.Height < (long)w * h * 6 / 100 ? null : box;
    }

    private static (int Start, int End) LongestRun(int[] projection, int minimum)
    {
        int best0 = 0, best1 = -1, start = -1, gap = 0;
        for (var i = 0; i <= projection.Length; i++)
        {
            var on = i < projection.Length && projection[i] >= minimum;
            if (on) { if (start < 0) start = i; gap = 0; if (i - start > best1 - best0) { best0 = start; best1 = i; } }
            else if (start >= 0 && ++gap > 2) start = -1;   // a gap of up to two rows/columns (a line of text over the picture) does not split it
        }
        return (best0, best1);
    }

    public sealed record Frame(byte[] Jpeg, int Width, int Height, string Title, string Process, bool Cropped = false);
}
