using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using PhoneBox.Agent;
using Xunit;

namespace PhoneBox.Agent.Tests;

public sealed class YtmDesktopTests
{
    private sealed class Stub(Func<HttpRequestMessage, (HttpStatusCode Code, string Body)> answer) : HttpMessageHandler
    {
        public List<(string Method, string Path, string? Auth, string? Body)> Seen { get; } = new();
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var auth = request.Headers.TryGetValues("Authorization", out var values) ? string.Join(",", values) : null;
            Seen.Add((request.Method.Method, request.RequestUri!.AbsolutePath, auth, request.Content is null ? null : await request.Content.ReadAsStringAsync(ct)));
            var (code, body) = answer(request);
            return new HttpResponseMessage(code) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }

    private static YtmDesktop Make(Stub stub, string? token = "secret-token") =>
        new(new HttpClient(stub) { BaseAddress = new Uri("http://127.0.0.1:9863/api/v1/") }, () => token, id => id == "PLpublic000000" ? "https://yt3.ggpht.com/cover" : null, null, 0);

    private const string State = """
        {"player":{"trackState":1,"videoProgress":83.4,"adPlaying":false,"queue":{"selectedItemIndex":1,"shuffleEnabled":true,
           "items":[{"videoId":"aaaaaaaaaaa","title":"Um","author":"A","duration":"3:00"},null,{"videoId":"bbbbbbbbbbb","title":"Dois","author":"B","duration":"2:10"},{"videoId":"ccccccccccc","title":"Três","author":"C","duration":"4:00"}],
           "automixItems":[{"videoId":"ddddddddddd","title":"Mix 1","author":"D","duration":"3:30"}]}},
         "video":{"title":"Dois","author":"B","album":"Disco","durationSeconds":130,"id":"bbbbbbbbbbb","thumbnails":[{"url":"https://lh3.googleusercontent.com/x=w226","width":226}]},
         "playlistId":"PL123456789"}
        """;

    [Fact]
    public async Task State_is_normalised_and_the_token_goes_in_the_Authorization_header()
    {
        var stub = new Stub(_ => (HttpStatusCode.OK, State));
        var s = await Make(stub).State(default);
        Assert.True((bool?)s["connected"]);
        Assert.True((bool?)s["playing"]);
        Assert.Equal("Dois", (string?)s["title"]);
        Assert.Equal(130, (int?)s["secs"]);
        Assert.Equal(83.4, (double?)s["pos"]);
        Assert.Equal("PL123456789", (string?)s["playlistId"]);
        Assert.True((bool?)s["shuffle"]);
        var q = s["queue"]!;
        Assert.Equal(1, (int?)q["at"]);
        Assert.Equal(3, ((JsonArray)q["items"]!).Count);            // the null entry is dropped
        Assert.Equal("Mix 1", (string?)((JsonArray)q["mix"]!)[0]!["title"]);
        Assert.Equal("secret-token", Assert.Single(stub.Seen).Auth);
    }

    [Fact]
    public async Task Without_a_token_nothing_is_sent_and_the_screen_is_told_why()
    {
        var stub = new Stub(_ => (HttpStatusCode.OK, "{}"));
        var s = await Make(stub, token: null).State(default);
        Assert.False((bool?)s["connected"]);
        Assert.Equal("sem-token", (string?)s["reason"]);
        Assert.Empty(stub.Seen);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, "token")]
    [InlineData(HttpStatusCode.Forbidden, "token")]
    [InlineData(HttpStatusCode.InternalServerError, "erro")]
    public async Task Server_answers_become_a_reason(HttpStatusCode code, string reason)
    {
        var s = await Make(new Stub(_ => (code, "{}"))).State(default);
        Assert.False((bool?)s["connected"]);
        Assert.Equal(reason, (string?)s["reason"]);
    }

    [Fact]
    public async Task Playlists_come_with_covers_only_where_a_public_cover_exists_and_are_cached()
    {
        var stub = new Stub(_ => (HttpStatusCode.OK, """[{"id":"LM","title":"Músicas que gostei"},{"id":"PLpublic000000","title":"Hip Hop"},{"id":"bad id!","title":"x"}]"""));
        var ytm = Make(stub);
        var first = await ytm.Playlists(default);
        var list = (JsonArray)first["playlists"]!;
        Assert.Equal(2, list.Count);                                  // the id with a space is dropped
        Assert.Null((string?)list[0]!["thumb"]);
        Assert.Equal("https://yt3.ggpht.com/cover", (string?)list[1]!["thumb"]);
        await ytm.Playlists(default);
        Assert.Single(stub.Seen);                                     // the second read is served from the cache (the app allows one every 30 s)
    }

    [Fact]
    public async Task Play_sends_changeVideo_at_once_then_asks_the_page_to_play_in_the_background_and_flags_a_missing_first_click()
    {
        var stub = new Stub(_ => (HttpStatusCode.NoContent, ""));
        var ytm = Make(stub);
        var r = await ytm.Play("PL123456789", "bbbbbbbbbbb", default);
        Assert.True(r.Ok);
        Assert.Null(r.Reason);
        var body = JsonNode.Parse(stub.Seen[0].Body!)!;
        Assert.Equal("changeVideo", (string?)body["command"]);
        Assert.Equal("bbbbbbbbbbb", (string?)body["data"]!["videoId"]);
        Assert.Equal("PL123456789", (string?)body["data"]!["playlistId"]);
        await Task.Delay(300);                                         // the background part: two "play" commands, then the flag
        Assert.True(stub.Seen.Count >= 3);
        Assert.All(stub.Seen.Skip(1), x => Assert.Equal("play", (string?)JsonNode.Parse(x.Body!)!["command"]));
    }

    [Fact]
    public async Task Play_refuses_anything_that_is_not_plain_ids_and_sends_nothing()
    {
        var stub = new Stub(_ => (HttpStatusCode.NoContent, ""));
        var ytm = Make(stub);
        Assert.False((await ytm.Play(null, null, default)).Ok);
        Assert.False((await ytm.Play("x; calc", null, default)).Ok);
        Assert.False((await ytm.Play(null, "short", default)).Ok);
        Assert.Empty(stub.Seen);
    }

    private static string Folder(params string[] files)
    {
        var dir = Path.Combine(Path.GetTempPath(), "gc-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        foreach (var f in files) File.WriteAllText(Path.Combine(dir, f), "x");
        return dir;
    }

    [Fact]
    public void The_collector_starts_only_with_both_checked_files_and_never_twice()
    {
        var both = Folder("PhoneBoxGamesTab.exe", "PhoneBoxGamesTab.dll");
        string? Good(string path) => path.EndsWith(".exe") ? GamesCollector.ExeSha256 : GamesCollector.DllSha256;
        Assert.Equal(GamesCollector.Verdict.Start, GamesCollector.Decide(both, false, Good));
        Assert.Equal(GamesCollector.Verdict.AlreadyRunning, GamesCollector.Decide(both, true, Good));
        Assert.Equal(GamesCollector.Verdict.Tampered, GamesCollector.Decide(both, false, _ => "0000"));
        Assert.Equal(GamesCollector.Verdict.Tampered, GamesCollector.Decide(both, false, p => p.EndsWith(".exe") ? GamesCollector.ExeSha256 : "1111"));
        Assert.Equal(GamesCollector.Verdict.Missing, GamesCollector.Decide(Folder("PhoneBoxGamesTab.exe"), false, Good));
        Assert.Equal(GamesCollector.Verdict.Missing, GamesCollector.Decide(Path.Combine(Path.GetTempPath(), "gc-nao-existe"), false, Good));
        File.WriteAllText(Path.Combine(both, "disabled"), "");
        Assert.Equal(GamesCollector.Verdict.Disabled, GamesCollector.Decide(both, false, Good));
    }

    [Theory]
    [InlineData("/api/ytm/state", true)]
    [InlineData("/api/ytm/playlists", true)]
    [InlineData("/api/ytm/play", true)]
    [InlineData("/api/ytm", false)]
    [InlineData("/api/ytm/command", false)]
    public void The_phone_reaches_only_the_three_ytm_paths(string path, bool allowed) => Assert.Equal(allowed, Lan.AllowedOverLan(new Microsoft.AspNetCore.Http.PathString(path)));

    [Theory]
    [InlineData("com.squirrel.youtube_music_desktop_app.youtube-music-desktop-app", "YT Music")]
    [InlineData("Simpmusic_ejp2bhxmz1qq6!Simpmusic", "SimpMusic")]
    public void Media_app_names_are_friendly(string id, string expected) => Assert.Equal(expected, MediaAppName.Friendly(id));
}
