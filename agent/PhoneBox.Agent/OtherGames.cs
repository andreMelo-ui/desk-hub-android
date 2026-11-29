using System.Text.Json;

namespace PhoneBox.Agent;

/// <summary>A game that is not in Steam's library (League of Legends, a launcher game…), learned from the frame collector.</summary>
/// <param name="Icon">The program's own icon as a small PNG data URI the collector sent, or null.</param>
public sealed record OtherGame(string Exe, string Name, long LastPlayed, long TotalSec, double AvgFps, string? Icon);

/// <summary>
/// Remembers the games the frame collector (PhoneBoxGamesTab) has seen that are NOT Steam games, so the phone's Biblioteca can list them
/// next to the Steam ones (cover = the program's icon, "há quanto tempo", average FPS). Nothing is launched from here: these cards are
/// read-only, because starting a non-Steam game would need a launcher command the agent does not know.
/// Learned from the <c>game</c> item the collector pushes once a second; the list survives restarts (other-games.json next to config.json)
/// and is seeded from the collector's own history.json (sessions it recorded before this existed).
/// </summary>
public sealed class OtherGames(PushStore push, ILogger<OtherGames> log) : BackgroundService
{
    private const int MaxGames = 40, MaxIconChars = 60_000;
    private readonly Lock _gate = new();
    private readonly Dictionary<string, OtherGame> _games = new(StringComparer.OrdinalIgnoreCase);
    private string Path_ => System.IO.Path.Combine(AppPaths.ConfigDir, "other-games.json");
    private bool _dirty;
    private long _savedAt;

    /// <summary>Overridable for tests: the collector's history file.</summary>
    internal string HistoryPath { get; init; } = System.IO.Path.Combine(AppContext.BaseDirectory, "collector", "isolated-data", "history.json");
    /// <summary>Overridable for tests: where the list is kept.</summary>
    internal string? StorePath { get; init; }
    private string File_ => StorePath ?? Path_;

    internal static bool IsPngIcon(string? icon) =>
        icon is { Length: > 40 } && icon.Length <= MaxIconChars && icon.StartsWith("data:image/png;base64,", StringComparison.Ordinal)
        && icon.AsSpan(22).IndexOfAnyExcept("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=") < 0;

    /// <summary>
    /// What a collector <c>game</c> record teaches: a non-Steam game being played right now (store "PC", no Steam app id), or null.
    /// </summary>
    internal static OtherGame? Learn(JsonElement data, long nowSec, OtherGame? previous)
    {
        if (data.ValueKind != JsonValueKind.Object || !data.TryGetProperty("on", out var on) || on.ValueKind != JsonValueKind.True) return null;
        if (!data.TryGetProperty("g", out var g) || g.ValueKind != JsonValueKind.Object) return null;
        var exe = Str(g, "exe");
        var store = Str(g, "store");
        if (string.IsNullOrWhiteSpace(exe) || exe.Length > 120 || !string.Equals(store, "PC", StringComparison.Ordinal)) return null;
        if (g.TryGetProperty("appid", out var app) && app.ValueKind is JsonValueKind.String or JsonValueKind.Number && !string.IsNullOrEmpty(app.ToString())) return null;
        var name = Str(g, "n") is { Length: > 0 and <= 120 } n ? n : exe;
        var icon = Str(g, "icon");
        var avg = data.TryGetProperty("avg", out var a) && a.ValueKind == JsonValueKind.Number && a.TryGetDouble(out var d) && d > 0 && d < 10_000 ? d : previous?.AvgFps ?? 0;
        var elapsed = previous is null ? 0 : Math.Clamp(nowSec - previous.LastPlayed, 0, 10);   // seconds since the last look, never a big jump
        return new OtherGame(exe, name, nowSec, (previous?.TotalSec ?? 0) + elapsed, avg, IsPngIcon(icon) ? icon : previous?.Icon);
    }

    private static string Str(JsonElement e, string key) => e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    /// <summary>The sessions the collector recorded on its own (history.json), for games that were played before the agent learned them.</summary>
    internal static IEnumerable<OtherGame> FromHistory(string json)
    {
        JsonDocument doc;
        try { doc = JsonDocument.Parse(json); } catch (JsonException) { yield break; }
        using (doc)
        {
            if (doc.RootElement.ValueKind != JsonValueKind.Array) yield break;
            foreach (var s in doc.RootElement.EnumerateArray())
            {
                if (s.ValueKind != JsonValueKind.Object || Str(s, "store") != "PC") continue;
                if (s.TryGetProperty("appid", out var app) && app.ValueKind is JsonValueKind.String or JsonValueKind.Number) continue;
                var exe = Str(s, "exe");
                if (string.IsNullOrWhiteSpace(exe) || exe.Length > 120) continue;
                var end = s.TryGetProperty("end", out var e) && e.ValueKind == JsonValueKind.Number && e.TryGetInt64(out var ms) ? ms / 1000 : 0;
                var sec = s.TryGetProperty("sec", out var q) && q.ValueKind == JsonValueKind.Number && q.TryGetInt64(out var sv) ? Math.Max(0, sv) : 0;
                var avg = s.TryGetProperty("avg", out var av) && av.ValueKind == JsonValueKind.Number && av.TryGetDouble(out var ad) && ad > 0 ? ad : 0;
                yield return new OtherGame(exe, Str(s, "n") is { Length: > 0 } n ? n : exe, end, sec, avg, null);
            }
        }
    }

    /// <summary>Folds a history session into the list: sums time, keeps the newest play and the latest average.</summary>
    internal static OtherGame Merge(OtherGame? old, OtherGame session) => old is null ? session
        : old with { LastPlayed = Math.Max(old.LastPlayed, session.LastPlayed), TotalSec = old.TotalSec + session.TotalSec,
            AvgFps = session.LastPlayed >= old.LastPlayed && session.AvgFps > 0 ? session.AvgFps : old.AvgFps };

    public IReadOnlyList<SteamGame> Games()
    {
        lock (_gate)
            return _games.Values.OrderByDescending(g => g.LastPlayed).Take(MaxGames)
                .Select(g => new SteamGame("pc:" + g.Exe, g.Name, g.LastPlayed, 0, "ready", null, false, g.Icon, true, g.AvgFps > 0 ? Math.Round(g.AvgFps) : null)).ToList();
    }

    /// <summary>The Steam list plus the games the collector learned, most recently played first (Steam's own entries are untouched).</summary>
    public SteamLibraryView Merge(SteamLibraryView view)
    {
        if (!view.Enabled) return view;
        var extra = Games();
        if (extra.Count == 0) return view;
        var all = view.Games.Concat(extra).OrderByDescending(g => g.LastPlayed).ThenBy(g => g.Name, StringComparer.OrdinalIgnoreCase).ToList();
        return view with { Found = true, Error = view.Found ? view.Error : null, Games = all };
    }

    internal void Observe(JsonElement data, long nowSec)
    {
        lock (_gate)
        {
            string? exe = null;
            if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("g", out var g) && g.ValueKind == JsonValueKind.Object) exe = Str(g, "exe");
            _games.TryGetValue(exe ?? "", out var previous);
            if (Learn(data, nowSec, previous) is not { } learned) return;
            if (previous is null && _games.Count >= MaxGames) return;
            _games[learned.Exe] = learned;
            if (previous is null || previous.Icon != learned.Icon || previous.Name != learned.Name) _dirty = true;
        }
    }

    internal void Load()
    {
        lock (_gate)
        {
            try
            {
                if (System.IO.File.Exists(File_))
                {
                    foreach (var g in JsonSerializer.Deserialize<List<OtherGame>>(System.IO.File.ReadAllText(File_)) ?? [])
                    {
                        if (!string.IsNullOrWhiteSpace(g.Exe)) _games[g.Exe] = g with { Icon = IsPngIcon(g.Icon) ? g.Icon : null };
                    }
                }
                else if (System.IO.File.Exists(HistoryPath))
                {
                    // first run: what the collector recorded before this list existed
                    foreach (var s in FromHistory(System.IO.File.ReadAllText(HistoryPath)))
                        _games[s.Exe] = Merge(_games.GetValueOrDefault(s.Exe), s);
                    _dirty = _games.Count > 0;
                }
            }
            catch (Exception ex) { log.LogDebug("other games: {Msg}", ex.Message); }
        }
    }

    internal void Save()
    {
        string json;
        lock (_gate)
        {
            if (_games.Count == 0 || (!_dirty && Environment.TickCount64 - _savedAt < 120_000)) return;
            json = JsonSerializer.Serialize(_games.Values.OrderByDescending(g => g.LastPlayed).ToList());
            _dirty = false;
            _savedAt = Environment.TickCount64;
        }
        try
        {
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(File_)!);
            var tmp = File_ + ".tmp";
            AppPaths.WriteAllTextPrivate(tmp, json);
            System.IO.File.Move(tmp, File_, overwrite: true);
        }
        catch (Exception ex) { log.LogDebug("other games: could not save: {Msg}", ex.Message); }
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        Load();
        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (push.Get("game") is { } item) Observe(item.Data, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
                Save();
            }
            catch (Exception ex) { log.LogDebug("other games: {Msg}", ex.Message); }
            try { await Task.Delay(TimeSpan.FromSeconds(3), ct); } catch (OperationCanceledException) { break; }
        }
        Save();
    }
}
