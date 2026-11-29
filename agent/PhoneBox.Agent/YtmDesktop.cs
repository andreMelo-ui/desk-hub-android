using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace PhoneBox.Agent;

/// <summary>
/// The YouTube Music Desktop App (ytmdesktop 2.x) through its own Companion Server (http://127.0.0.1:9863/api/v1). The user approved this app once
/// inside ytmdesktop; the token it handed back lives in %LOCALAPPDATA%\DeskHubAlpha\ytmd-token.json and is only ever sent to that local server. The
/// app does the signing in to Google, so no session or cookie is read here. Gives the account's playlists (private ones and Liked songs too), the
/// queue with the mix, and playing a playlist or a track inside a playlist. Transport (play, pause, next, seek) stays on the Windows media session.
/// </summary>
public sealed class YtmDesktop : IDisposable
{
    private static readonly Regex SafeList = new("^[A-Za-z0-9_-]{2,64}$", RegexOptions.Compiled), SafeVideo = new("^[A-Za-z0-9_-]{11}$", RegexOptions.Compiled);
    private static readonly TimeSpan StateTtl = TimeSpan.FromMilliseconds(700), ListTtl = TimeSpan.FromMinutes(5);

    private readonly HttpClient _http;
    private readonly Func<string?> _token;
    private readonly Func<string, string?> _thumbFor;
    private readonly Action? _warm;
    private readonly Action<IEnumerable<string>>? _seed;
    private readonly int _pollMs;
    private readonly Lock _flight = new();
    private (long At, JsonObject Value)? _state, _list;
    private Task? _refreshing;
    private long _blockedUntil;

    public YtmDesktop(SimpMusicLibrary thumbs) : this(new HttpClient { BaseAddress = new Uri("http://127.0.0.1:9863/api/v1/"), Timeout = TimeSpan.FromSeconds(6) }, ReadToken, thumbs.ThumbFor, thumbs.WarmList, 400, thumbs.Seed) { }
    internal YtmDesktop(HttpClient http, Func<string?> token, Func<string, string?> thumbFor, Action? warm = null, int pollMs = 400, Action<IEnumerable<string>>? seed = null) { _seed = seed; _http = http; _token = token; _thumbFor = thumbFor; _warm = warm; _pollMs = pollMs; }

    private static long Now => Environment.TickCount64;
    private static bool Fresh(long at, TimeSpan ttl) => Now - at < ttl.TotalMilliseconds;

    private static string? ReadToken()
    {
        try
        {
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DeskHubAlpha", "ytmd-token.json");
            return File.Exists(path) ? (string?)JsonNode.Parse(File.ReadAllText(path))?["token"] : null;
        }
        catch { return null; }
    }

    private static JsonObject Offline(string reason) => new() { ["connected"] = false, ["reason"] = reason };

    private async Task<(JsonNode? Body, string? Reason)> Send(HttpMethod method, string path, JsonNode? body, CancellationToken ct)
    {
        var token = _token();
        if (string.IsNullOrEmpty(token)) return (null, "sem-token");
        try
        {
            using var request = new HttpRequestMessage(method, path);
            request.Headers.TryAddWithoutValidation("Authorization", token);
            if (body is not null) request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
            using var response = await _http.SendAsync(request, ct);
            if (response.StatusCode == HttpStatusCode.Unauthorized || response.StatusCode == HttpStatusCode.Forbidden) return (null, "token");
            if (response.StatusCode == HttpStatusCode.TooManyRequests) return (null, "limite");
            if (!response.IsSuccessStatusCode) return (null, "erro");
            var text = await response.Content.ReadAsStringAsync(ct);
            return (string.IsNullOrWhiteSpace(text) ? new JsonObject() : JsonNode.Parse(text), null);
        }
        catch (HttpRequestException) { return (null, "app-fechado"); }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested) { return (null, "app-fechado"); }
    }

    // ---------- state ----------
    // ytmdesktop lets /state be read once every 5 s but pushes every change on its realtime socket (Socket.IO over a plain WebSocket), so the socket
    // is the source of truth while it is up and /state is only the starting point and the fallback.
    private JsonObject? _live; private long _liveAt; private volatile bool _socketUp;
    private readonly CancellationTokenSource _stop = new(); private int _started;

    private void EnsureRealtime() { if (Interlocked.Exchange(ref _started, 1) == 0) _ = Task.Run(() => RealtimeLoop(_stop.Token)); }

    public async Task<JsonObject> State(CancellationToken ct)
    {
        EnsureRealtime();
        if (_socketUp && _live is { } live) return WithWaiting(live);
        if (_state is { } c && Fresh(c.At, TimeSpan.FromSeconds(5.5))) return WithWaiting(c.Value);
        var (body, reason) = await Send(HttpMethod.Get, "state", null, ct);
        if (reason == "limite" && _state is { } old) return WithWaiting(old.Value);
        var value = body is null ? Offline(reason ?? "erro") : Normalize(body);
        _state = (Now, value);
        return WithWaiting(value);
    }

    private JsonObject WithWaiting(JsonObject v)
    {
        var copy = (JsonObject)v.DeepClone();
        copy["waiting"] = _waitingClick && copy["playing"]?.GetValue<bool>() != true;
        return copy;
    }

    private async Task RealtimeLoop(CancellationToken ct)
    {
        const string Ns = "/api/v1/realtime";
        var buffer = new byte[256 * 1024];
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var token = _token();
                if (string.IsNullOrEmpty(token)) { await Task.Delay(5000, ct); continue; }
                using var ws = new ClientWebSocket();
                await ws.ConnectAsync(new Uri("ws://127.0.0.1:9863/socket.io/?EIO=4&transport=websocket"), ct);
                async Task Send(string text) => await ws.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, true, ct);
                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var length = 0; WebSocketReceiveResult r;
                    do
                    {
                        r = await ws.ReceiveAsync(new ArraySegment<byte>(buffer, length, buffer.Length - length), ct);
                        length += r.Count;
                    } while (!r.EndOfMessage && length < buffer.Length);
                    if (r.MessageType == WebSocketMessageType.Close) break;
                    var text = Encoding.UTF8.GetString(buffer, 0, length);
                    if (text.StartsWith('0')) await Send($"40{Ns},{new JsonObject { ["token"] = token }.ToJsonString()}");   // Engine.IO open -> connect to the namespace with the token
                    else if (text == "2") await Send("3");                                                                   // ping -> pong
                    else if (text.StartsWith("40" + Ns)) _socketUp = true;
                    else if (text.StartsWith("44")) { _socketUp = false; break; }                                           // refused (token revoked)
                    else if (text.StartsWith("42" + Ns + ","))
                    {
                        if (JsonNode.Parse(text[(Ns.Length + 3)..]) is JsonArray { Count: >= 1 } packet)
                        {
                            var name = (string?)packet[0];
                            if (name == "state-update" && packet.Count > 1 && packet[1] is { } payload) { _live = Normalize(payload); _liveAt = Now; }
                            else if (name is "playlist-created" or "playlist-deleted") { if (_list is { } l) _list = (0, l.Value); }   // stale: the next read refreshes
                        }
                    }
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch { /* the app is closed or restarting: try again below */ }
            _socketUp = false;
            try { await Task.Delay(3000, ct); } catch (OperationCanceledException) { break; }
        }
    }

    internal static JsonObject Normalize(JsonNode state)
    {
        var player = state["player"]; var video = state["video"]; var queue = player?["queue"];
        static string Artist(JsonNode? n) => (string?)n?["author"] ?? "";
        JsonArray Items(JsonNode? list)
        {
            var result = new JsonArray();
            foreach (var i in (list as JsonArray ?? []).OfType<JsonObject>().Take(120))
            {
                var id = (string?)i["videoId"];
                if (string.IsNullOrEmpty(id)) continue;
                result.Add(new JsonObject { ["id"] = id, ["title"] = (string?)i["title"] ?? "", ["artist"] = Artist(i), ["duration"] = (string?)i["duration"] ?? "" });
            }
            return result;
        }
        var thumbs = video?["thumbnails"] as JsonArray;
        return new JsonObject
        {
            ["connected"] = true,
            ["playing"] = (int?)player?["trackState"] == 1,
            ["ad"] = (bool?)player?["adPlaying"] == true,
            ["title"] = (string?)video?["title"] ?? "",
            ["artist"] = Artist(video),
            ["album"] = (string?)video?["album"],
            ["id"] = (string?)video?["id"],
            ["secs"] = (int?)video?["durationSeconds"] ?? 0,
            ["pos"] = (double?)player?["videoProgress"] ?? 0,
            ["thumb"] = SimpMusicLibrary.BestThumb(thumbs),
            ["playlistId"] = (string?)state["playlistId"],
            ["shuffle"] = (bool?)queue?["shuffleEnabled"] == true,
            ["queue"] = new JsonObject { ["at"] = (int?)queue?["selectedItemIndex"] ?? -1, ["items"] = Items(queue?["items"]), ["mix"] = Items(queue?["automixItems"]) },
        };
    }

    // ---------- playlists ----------
    /// <summary>The account's playlists. ytmdesktop answers one request every 30 s, so the last good list is served at once and refreshed in the background.</summary>
    public async Task<JsonObject> Playlists(CancellationToken ct)
    {
        if (_list is { } cached)
        {
            if (!Fresh(cached.At, ListTtl)) StartRefresh();
            return WithThumbs(cached.Value);
        }
        var task = StartRefresh();
        var done = await Task.WhenAny(task, Task.Delay(2000, ct));
        if (done == task && _list is { } now) return WithThumbs(now.Value);
        return _lastReason is { } r ? Offline(r) : new JsonObject { ["connected"] = true, ["playlists"] = null, ["loading"] = true };
    }

    private string? _lastReason;

    private Task StartRefresh()
    {
        lock (_flight)
        {
            if (Now < _blockedUntil) return Task.CompletedTask;
            return _refreshing ??= Task.Run(async () =>
            {
                try
                {
                    var (body, reason) = await Send(HttpMethod.Get, "playlists", null, CancellationToken.None);
                    if (reason == "limite") { _blockedUntil = Now + 31_000; return; }
                    if (body is not JsonArray list) { _lastReason = reason ?? "erro"; _blockedUntil = Now + 8_000; return; }
                    _lastReason = null;
                    var items = new JsonArray();
                    foreach (var p in list.OfType<JsonObject>())
                    {
                        var id = (string?)p["id"]; var title = (string?)p["title"];
                        if (id is null || !SafeList.IsMatch(id) || string.IsNullOrWhiteSpace(title)) continue;
                        items.Add(new JsonObject { ["id"] = id, ["title"] = title });
                    }
                    _list = (Now, new JsonObject { ["connected"] = true, ["playlists"] = items });
                    _seed?.Invoke(items.OfType<JsonObject>().Select(i => (string?)i["id"] ?? ""));   // the public covers are found from these ids
                }
                finally { lock (_flight) _refreshing = null; }
            });
        }
    }

    // Covers come from the public channel page (private playlists and Liked songs have none: the screen draws an icon).
    private JsonObject WithThumbs(JsonObject list)
    {
        _warm?.Invoke();
        var copy = (JsonObject)list.DeepClone();
        if (copy["playlists"] is JsonArray items)
            foreach (var p in items.OfType<JsonObject>()) p["thumb"] = _thumbFor((string?)p["id"] ?? "");
        return copy;
    }

    // ---------- playing ----------
    /// <summary>Plays a whole playlist, a track, or a track inside a playlist (the queue then follows that playlist).</summary>
    public async Task<(bool Ok, string? Reason)> Play(string? list, string? video, CancellationToken ct)
    {
        var l = string.IsNullOrWhiteSpace(list) ? null : list.Trim();
        var v = string.IsNullOrWhiteSpace(video) ? null : video.Trim();
        if ((l is not null && !SafeList.IsMatch(l)) || (v is not null && !SafeVideo.IsMatch(v)) || (l is null && v is null)) return (false, "pedido");
        var data = new JsonObject();
        if (v is not null) data["videoId"] = v;
        if (l is not null) data["playlistId"] = l;
        var (_, reason) = await Send(HttpMethod.Post, "command", new JsonObject { ["command"] = "changeVideo", ["data"] = data }, ct);
        _state = null;
        if (reason is not null) return (false, reason);
        _ = Task.Run(AfterPlay);   // the phone gives a request 2.5 s: the rest happens in the background and shows up in the state
        return (true, null);
    }

    private volatile bool _waitingClick;

    // The page may load the track and wait ("Iniciar reprodução") until it has had one click since the app started: ask it to play, and flag it
    // in the state ("waiting") if it still does not, so the phone can say what to do.
    private async Task AfterPlay()
    {
        try
        {
            EnsureRealtime();
            for (var attempt = 0; attempt < 2; attempt++)
            {
                for (var i = 0; i < 8; i++) { await Task.Delay(_pollMs); if (_live?["playing"]?.GetValue<bool>() == true) { _waitingClick = false; return; } }
                await Send(HttpMethod.Post, "command", new JsonObject { ["command"] = "play" }, CancellationToken.None);
            }
            _waitingClick = _live?["playing"]?.GetValue<bool>() != true;
        }
        catch { /* the app went away */ }
    }

    public void Dispose() { _stop.Cancel(); _http.Dispose(); }
}
