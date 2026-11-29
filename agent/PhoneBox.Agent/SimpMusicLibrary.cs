using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace PhoneBox.Agent;

/// <summary>
/// The owner's PUBLIC YouTube Music playlists, with NO credentials (nothing here reads or sends an account session): titles, covers and tracks
/// from the public channel page and public playlist pages; a playlist published later shows up by itself on the next refresh. Private playlists
/// are not reachable this way (ytmdesktop lists and plays those). Kept as the fallback for when ytmdesktop is not running, and as the source
/// of covers. (SimpMusic, the app this was first built for, was uninstalled on 28/11/2026: its database reader and its simpmusic:// launcher
/// were removed on 28/11/2026 too.)
/// </summary>
public sealed class SimpMusicLibrary : IDisposable
{
    private const string Origin = "https://music.youtube.com";
    private static readonly TimeSpan ListTtl = TimeSpan.FromSeconds(45), TracksTtl = TimeSpan.FromMinutes(5);
    private static readonly Regex SafeId = new("^[A-Za-z0-9_-]{6,64}$", RegexOptions.Compiled);
    private static readonly string[] ImageHosts = ["googleusercontent.com", "ggpht.com", "ytimg.com"];

    private readonly HttpClient _http;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, (long At, JsonObject Value)> _playlists = new();
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, (long At, byte[] Bytes, string Mime)> _images = new();
    private (long At, JsonObject Value)? _list;
    private string? _channel;

    public SimpMusicLibrary() : this(
        new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.All }) { Timeout = TimeSpan.FromSeconds(15) }) { }

    internal SimpMusicLibrary(HttpClient http) { _http = http; }

    private static long Now => Environment.TickCount64;
    private static bool Fresh(long at, TimeSpan ttl) => Now - at < ttl.TotalMilliseconds;

    // ---------- state ----------
    public async Task<JsonObject> State(CancellationToken ct)
    {
        JsonObject list;
        try { list = await PlaylistList(ct); }
        catch (Exception ex) when (ex is not OperationCanceledException) { list = new JsonObject { ["playlists"] = new JsonArray(), ["error"] = "Sem resposta do YouTube Music." }; }
        return new JsonObject
        {
            ["playlists"] = list["playlists"] is JsonArray found ? WithCounts(found) : null,
            ["loading"] = list["loading"]?.DeepClone(),
            ["error"] = list["error"]?.DeepClone(),
        };
    }

    // The number of tracks is only known once a playlist has been read; they are read in the background right after the list.
    private JsonArray WithCounts(JsonArray playlists)
    {
        var copy = new JsonArray();
        foreach (var p in playlists.OfType<JsonObject>())
        {
            var o = (JsonObject)p.DeepClone();
            if (_playlists.TryGetValue((string?)o["id"] ?? "", out var c) && c.Value["tracks"] is JsonArray t) o["count"] = t.Count;
            copy.Add(o);
        }
        return copy;
    }

    private async Task Warm(IEnumerable<string> ids)
    {
        foreach (var id in ids)
        {
            if (_playlists.TryGetValue(id, out var c) && Fresh(c.At, TracksTtl)) continue;
            try { await Playlist(id, CancellationToken.None); } catch { }
            await Task.Delay(300);
        }
    }

    // The phone gives each request 2.5 s, but reading the channel and probing the library takes longer: the last good list is always
    // answered at once, a refresh runs in the background (one at a time), and the first read waits a little for it.
    private Task<JsonObject>? _refresh;
    private readonly Lock _flight = new();

    private async Task<JsonObject> PlaylistList(CancellationToken ct)
    {
        if (_list is { } cached)
        {
            if (!Fresh(cached.At, ListTtl)) StartRefresh();
            return cached.Value;
        }
        var task = StartRefresh();
        var done = await Task.WhenAny(task, Task.Delay(1800, ct));
        return done == task && task.IsCompletedSuccessfully ? task.Result : new JsonObject { ["playlists"] = null, ["loading"] = true };
    }

    private Task<JsonObject> StartRefresh()
    {
        lock (_flight)
        {
            return _refresh ??= Task.Run(async () =>
            {
                try { return await BuildList(); }
                catch (Exception)
                {
                    // keep the last good list; try again in about 5 s
                    if (_list is { } old) { _list = (Now - (long)ListTtl.TotalMilliseconds + 5000, old.Value); return old.Value; }
                    var failed = new JsonObject { ["playlists"] = new JsonArray(), ["error"] = "Sem resposta do YouTube Music." };
                    _list = (Now - (long)ListTtl.TotalMilliseconds + 5000, failed);
                    return failed;
                }
                finally { lock (_flight) _refresh = null; }
            });
        }
    }

    private async Task<JsonObject> BuildList()
    {
        var ct = CancellationToken.None;
        var channel = _channel ??= await DiscoverChannel(ct);
        var found = new List<JsonObject>();
        if (channel is not null)
        {
            var page = await Browse(new JsonObject { ["browseId"] = channel }, ct);
            found.AddRange(ParseChannelPlaylists(page));
            if (MoreEndpoint(page) is { } more) found = Merge(found, ParseChannelPlaylists(await Browse(more, ct)));
        }
        // Playlists of the account (ids from ytmdesktop) that are public/unlisted but not on the channel page.
        foreach (var id in _seeds.Where(id => found.All(f => (string?)f["id"] != id)).Take(24))
        {
            var info = await ProbeTitle(id, ct);
            if (info is not null) found.Add(info);
        }
        var result = new JsonObject { ["playlists"] = new JsonArray(found.Select(f => (JsonNode)f).ToArray()) };
        if (channel is null && found.Count == 0) result["error"] = "Não achei o canal público das suas playlists.";
        _list = (Now, result);
        var ids = found.Select(f => (string?)f["id"]).OfType<string>().ToList();
        _ = Task.Run(() => Warm(ids));
        return result;
    }

    private static List<JsonObject> Merge(List<JsonObject> a, IEnumerable<JsonObject> b)
    {
        foreach (var x in b) if (a.All(y => (string?)y["id"] != (string?)x["id"])) a.Add(x);
        return a;
    }

    private async Task<JsonObject?> ProbeTitle(string id, CancellationToken ct)
    {
        if (_playlists.TryGetValue("probe:" + id, out var c) && Fresh(c.At, TimeSpan.FromMinutes(10))) return c.Value.Count == 0 ? null : c.Value;
        JsonObject? info = null;
        try { info = ParsePlaylist(id, await Browse(new JsonObject { ["browseId"] = "VL" + id }, ct)) is { } pl && (string?)pl["title"] is { Length: > 0 } ? PlaylistSummary(pl) : null; }
        catch (Exception ex) when (ex is not OperationCanceledException) { }
        _playlists["probe:" + id] = (Now, info ?? new JsonObject());
        return info;
    }

    private static JsonObject PlaylistSummary(JsonObject pl) => new()
    {
        ["id"] = pl["id"]!.DeepClone(), ["title"] = pl["title"]!.DeepClone(), ["thumb"] = pl["thumb"]?.DeepClone(), ["count"] = ((JsonArray)pl["tracks"]!).Count, ["meta"] = null,
    };

    private volatile string[] _seeds = [];

    /// <summary>Playlist ids the account has (from ytmdesktop): where the owner's public channel is found.</summary>
    public void Seed(IEnumerable<string> ids)
    {
        var fresh = ids.Where(i => i.StartsWith("PL") && SafeId.IsMatch(i)).Distinct().ToArray();
        if (fresh.Length > 0 && !fresh.SequenceEqual(_seeds)) { _seeds = fresh; if (_channel is null) _list = null; }
    }

    /// <summary>Starts reading the public playlists (covers) in the background; nothing waits for it.</summary>
    public void WarmList() { if (_list is null) _ = PlaylistList(CancellationToken.None).ContinueWith(_ => { }, TaskScheduler.Default); }

    /// <summary>The cover of a public playlist already listed (no network); null for private ones.</summary>
    public string? ThumbFor(string id) => _list?.Value["playlists"] is JsonArray l ? l.OfType<JsonObject>().FirstOrDefault(p => (string?)p["id"] == id)?["thumb"]?.GetValue<string>() : null;

    // ---------- one playlist ----------
    private readonly Dictionary<string, Task<JsonObject?>> _reading = new();
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, long> _missing = new();

    public async Task<JsonObject?> Playlist(string id, CancellationToken ct)
    {
        if (!SafeId.IsMatch(id)) return null;
        if (_playlists.TryGetValue(id, out var c) && Fresh(c.At, TracksTtl)) return c.Value;
        if (_missing.TryGetValue(id, out var gone) && Fresh(gone, TimeSpan.FromMinutes(2))) return null;   // a private playlist: do not ask YouTube again every second
        Task<JsonObject?> task;
        lock (_flight) task = _reading.TryGetValue(id, out var running) ? running : _reading[id] = Task.Run(() => ReadPlaylist(id));
        var done = await Task.WhenAny(task, Task.Delay(1800, ct));
        if (done == task) { if (task.IsCompletedSuccessfully) return task.Result; await task; }   // failure: the caller sees the exception
        return new JsonObject { ["id"] = id, ["loading"] = true };
    }

    private async Task<JsonObject?> ReadPlaylist(string id)
    {
        try
        {
            var ct = CancellationToken.None;
            var page = await Browse(new JsonObject { ["browseId"] = "VL" + id }, ct);
            var pl = ParsePlaylist(id, page);
            var tracks = (JsonArray)pl["tracks"]!;
            for (var n = 0; n < 6 && ContinuationToken(page) is { } token; n++)
            {
                page = await Browse(new JsonObject { ["continuation"] = token }, ct);
                foreach (var t in ParseTracks(page)) tracks.Add(t);
            }
            if (tracks.Count == 0 && string.IsNullOrEmpty((string?)pl["title"])) { _missing[id] = Now; return null; }
            _playlists[id] = (Now, pl);
            return pl;
        }
        finally { lock (_flight) _reading.Remove(id); }
    }

    private async Task<string?> DiscoverChannel(CancellationToken ct)
    {
        foreach (var id in _seeds.Where(i => SafeId.IsMatch(i)).Distinct().Take(10))
        {
            try { if (OwnerChannel(await Browse(new JsonObject { ["browseId"] = "VL" + id }, ct)) is { } channel) return channel; }   // a private playlist has no owner header: try the next
            catch (Exception ex) when (ex is not OperationCanceledException) { }
        }
        return null;
    }

    // ---------- images (only Google image hosts) ----------
    public async Task<(byte[] Bytes, string Mime)?> Image(string url, CancellationToken ct)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != "https" || !ImageHosts.Any(h => u.Host == h || u.Host.EndsWith("." + h))) return null;
        if (_images.TryGetValue(url, out var c) && Fresh(c.At, TimeSpan.FromHours(6))) return (c.Bytes, c.Mime);
        using var response = await _http.GetAsync(u, ct);
        if (!response.IsSuccessStatusCode) return null;
        var mime = response.Content.Headers.ContentType?.MediaType ?? "image/jpeg";
        if (!mime.StartsWith("image/")) return null;
        var bytes = await response.Content.ReadAsByteArrayAsync(ct);
        if (bytes.Length > 1_500_000) return null;
        if (_images.Count > 300) _images.Clear();
        _images[url] = (Now, bytes, mime);
        return (bytes, mime);
    }

    // ---------- YouTube Music (public, no sign-in) ----------
    private async Task<JsonNode> Browse(JsonObject body, CancellationToken ct)
    {
        var payload = (JsonObject)body.DeepClone();
        payload["context"] = new JsonObject { ["client"] = new JsonObject { ["clientName"] = "WEB_REMIX", ["clientVersion"] = "1.20251124.03.00", ["hl"] = "pt", ["gl"] = "BR" } };
        using var request = new HttpRequestMessage(HttpMethod.Post, Origin + "/youtubei/v1/browse?prettyPrint=false") { Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json") };
        request.Headers.TryAddWithoutValidation("Origin", Origin);
        request.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36");
        using var response = await _http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        return JsonNode.Parse(await response.Content.ReadAsStringAsync(ct)) ?? new JsonObject();
    }

    // ---------- parsing (pure, tested) ----------
    internal static IEnumerable<JsonNode> Find(JsonNode? node, string key)
    {
        switch (node)
        {
            case JsonObject o:
                foreach (var (k, v) in o)
                {
                    if (k == key && v is not null) yield return v;
                    foreach (var x in Find(v, key)) yield return x;
                }
                break;
            case JsonArray a:
                foreach (var v in a) foreach (var x in Find(v, key)) yield return x;
                break;
        }
    }

    internal static string Runs(JsonNode? text) => string.Concat((text?["runs"] as JsonArray ?? []).Select(r => (string?)r?["text"] ?? ""));

    internal static string? BestThumb(JsonNode? thumbs)
    {
        var list = thumbs as JsonArray; if (list is null) return null;
        // the largest one that is still light enough for a 640 px screen
        var best = list.OfType<JsonObject>().Select(t => (Url: (string?)t["url"], W: (int?)t["width"] ?? 0)).Where(t => !string.IsNullOrEmpty(t.Url)).OrderBy(t => t.W).ToList();
        if (best.Count == 0) return null;
        return (best.LastOrDefault(t => t.W <= 400) is { Url: not null } pick ? pick : best[0]).Url;
    }

    internal static string? OwnerChannel(JsonNode page)
    {
        foreach (var cmd in Find(page["header"] ?? page, "innertubeCommand"))
        {
            var id = (string?)cmd?["browseEndpoint"]?["browseId"];
            var type = (string?)cmd?["browseEndpoint"]?["browseEndpointContextSupportedConfigs"]?["browseEndpointContextMusicConfig"]?["pageType"];
            if (id is not null && id.StartsWith("UC") && type == "MUSIC_PAGE_TYPE_USER_CHANNEL") return id;
        }
        return null;
    }

    internal static List<JsonObject> ParseChannelPlaylists(JsonNode page)
    {
        var result = new List<JsonObject>();
        foreach (var item in Find(page, "musicTwoRowItemRenderer"))
        {
            var browse = (string?)item["navigationEndpoint"]?["browseEndpoint"]?["browseId"];
            if (browse is null || !browse.StartsWith("VLPL")) continue;
            var id = browse[2..];
            if (result.Any(r => (string?)r["id"] == id)) continue;
            var meta = Runs(item["subtitle"]);
            result.Add(new JsonObject { ["id"] = id, ["title"] = Runs(item["title"]), ["thumb"] = BestThumb(Find(item["thumbnailRenderer"], "thumbnails").FirstOrDefault()), ["count"] = null, ["meta"] = meta });
        }
        return result;
    }

    internal static JsonObject? MoreEndpoint(JsonNode page)
    {
        foreach (var shelf in Find(page, "musicCarouselShelfRenderer"))
        {
            var items = shelf["contents"] as JsonArray;
            if (items is null || !items.Any(i => ((string?)i?["musicTwoRowItemRenderer"]?["navigationEndpoint"]?["browseEndpoint"]?["browseId"])?.StartsWith("VLPL") == true)) continue;
            var be = Find(shelf["header"], "moreContentButton").Select(b => b["buttonRenderer"]?["navigationEndpoint"]?["browseEndpoint"]).FirstOrDefault(b => b is not null);
            if (be is null) continue;
            var body = new JsonObject { ["browseId"] = (string?)be["browseId"] };
            if ((string?)be["params"] is { } p) body["params"] = p;
            return body;
        }
        return null;
    }

    internal static JsonObject ParsePlaylist(string id, JsonNode page)
    {
        var header = Find(page, "musicResponsiveHeaderRenderer").Concat(Find(page, "musicDetailHeaderRenderer")).Concat(Find(page, "musicEditablePlaylistDetailHeaderRenderer")).FirstOrDefault();
        var title = Runs(header?["title"]);
        if (title.Length == 0) title = Runs(Find(header, "title").FirstOrDefault());
        var tracks = new JsonArray();
        foreach (var t in ParseTracks(page)) tracks.Add(t);
        return new JsonObject { ["id"] = id, ["title"] = title, ["thumb"] = BestThumb(Find(header?["thumbnail"], "thumbnails").FirstOrDefault()), ["tracks"] = tracks };
    }

    internal static IEnumerable<JsonObject> ParseTracks(JsonNode page)
    {
        foreach (var item in Find(page, "musicResponsiveListItemRenderer"))
        {
            var video = (string?)item["playlistItemData"]?["videoId"] ?? Find(item["overlay"], "videoId").Select(v => (string?)v).FirstOrDefault(v => v is not null);
            if (string.IsNullOrEmpty(video)) continue;
            var columns = item["flexColumns"] as JsonArray ?? [];
            string Col(int i) => Runs(columns.ElementAtOrDefault(i)?["musicResponsiveListItemFlexColumnRenderer"]?["text"]);
            var secs = ParseDuration(Runs(item["fixedColumns"]?[0]?["musicResponsiveListItemFixedColumnRenderer"]?["text"]));
            yield return new JsonObject { ["id"] = video, ["title"] = Col(0), ["artist"] = Col(1), ["secs"] = secs, ["thumb"] = BestThumb(Find(item["thumbnail"], "thumbnails").FirstOrDefault()) };
        }
    }

    internal static int ParseDuration(string text)
    {
        var parts = text.Trim().Split(':');
        if (parts.Length is < 2 or > 3 || parts.Any(p => !int.TryParse(p, out _))) return 0;
        return parts.Select(int.Parse).Aggregate(0, (acc, p) => acc * 60 + p);
    }

    internal static string? ContinuationToken(JsonNode page) =>
        Find(page, "continuationCommand").Select(c => (string?)c["token"]).FirstOrDefault(t => !string.IsNullOrEmpty(t))
        ?? Find(page, "nextContinuationData").Select(c => (string?)c["continuation"]).FirstOrDefault(t => !string.IsNullOrEmpty(t));

    public void Dispose() { _http.Dispose(); _gate.Dispose(); }
}
