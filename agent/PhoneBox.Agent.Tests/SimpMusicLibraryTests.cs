using System.Text.Json.Nodes;
using PhoneBox.Agent;
using Xunit;

namespace PhoneBox.Agent.Tests;

public sealed class SimpMusicLibraryTests
{
    private static JsonNode Parse(string json) => JsonNode.Parse(json)!;

    [Fact]
    public void ParseChannelPlaylists_reads_titles_and_ids_and_ignores_albums()
    {
        var page = Parse("""
            {"contents":{"a":[{"musicCarouselShelfRenderer":{"contents":[
              {"musicTwoRowItemRenderer":{"title":{"runs":[{"text":"Hip Hop"}]},"subtitle":{"runs":[{"text":"Playlist"},{"text":" • "},{"text":"152 visualizações"}]},
               "navigationEndpoint":{"browseEndpoint":{"browseId":"VLPL631lqGmuom-IHkdmbTo39dsFTXOtiQNW"}},
               "thumbnailRenderer":{"musicThumbnailRenderer":{"thumbnail":{"thumbnails":[{"url":"https://i.ytimg.com/vi/x/hq.jpg","width":226}]}}}}},
              {"musicTwoRowItemRenderer":{"title":{"runs":[{"text":"Um álbum"}]},"navigationEndpoint":{"browseEndpoint":{"browseId":"MPREb_x"}}}}]}}]}}
            """);
        var list = SimpMusicLibrary.ParseChannelPlaylists(page);
        var one = Assert.Single(list);
        Assert.Equal("PL631lqGmuom-IHkdmbTo39dsFTXOtiQNW", (string?)one["id"]);
        Assert.Equal("Hip Hop", (string?)one["title"]);
        Assert.Equal("https://i.ytimg.com/vi/x/hq.jpg", (string?)one["thumb"]);
    }

    [Fact]
    public void OwnerChannel_needs_the_user_channel_page_type()
    {
        var page = Parse("""
            {"header":{"musicResponsiveHeaderRenderer":{
              "other":{"innertubeCommand":{"browseEndpoint":{"browseId":"UCartist","browseEndpointContextSupportedConfigs":{"browseEndpointContextMusicConfig":{"pageType":"MUSIC_PAGE_TYPE_ARTIST"}}}}},
              "facepile":{"tap":{"innertubeCommand":{"browseEndpoint":{"browseId":"UCiMDI4dO7nohL5ksWblzk3g","browseEndpointContextSupportedConfigs":{"browseEndpointContextMusicConfig":{"pageType":"MUSIC_PAGE_TYPE_USER_CHANNEL"}}}}}}}}}
            """);
        Assert.Equal("UCiMDI4dO7nohL5ksWblzk3g", SimpMusicLibrary.OwnerChannel(page));
    }

    [Fact]
    public void ParsePlaylist_reads_title_tracks_and_durations()
    {
        var page = Parse("""
            {"header":{"musicResponsiveHeaderRenderer":{"title":{"runs":[{"text":"Chaos Workout Mode"}]}}},
             "contents":[{"musicResponsiveListItemRenderer":{"playlistItemData":{"videoId":"4wOLVrGHiIU"},
               "flexColumns":[{"musicResponsiveListItemFlexColumnRenderer":{"text":{"runs":[{"text":"Lose Yourself"}]}}},{"musicResponsiveListItemFlexColumnRenderer":{"text":{"runs":[{"text":"Eminem"}]}}}],
               "fixedColumns":[{"musicResponsiveListItemFixedColumnRenderer":{"text":{"runs":[{"text":"5:23"}]}}}]}},
              {"musicResponsiveListItemRenderer":{"flexColumns":[]}}]}
            """);
        var pl = SimpMusicLibrary.ParsePlaylist("PLabcdef", page);
        Assert.Equal("Chaos Workout Mode", (string?)pl["title"]);
        var track = Assert.Single((JsonArray)pl["tracks"]!)!.AsObject();
        Assert.Equal("4wOLVrGHiIU", (string?)track["id"]);
        Assert.Equal("Lose Yourself", (string?)track["title"]);
        Assert.Equal("Eminem", (string?)track["artist"]);
        Assert.Equal(323, (int?)track["secs"]);
    }

    [Theory]
    [InlineData("2:38", 158)]
    [InlineData("1:00:05", 3605)]
    [InlineData("", 0)]
    [InlineData("ao vivo", 0)]
    public void ParseDuration_handles_minutes_hours_and_junk(string text, int secs) => Assert.Equal(secs, SimpMusicLibrary.ParseDuration(text));

    [Fact]
    public void ContinuationToken_finds_both_continuation_shapes()
    {
        Assert.Equal("T1", SimpMusicLibrary.ContinuationToken(Parse("""{"x":{"continuationItemRenderer":{"continuationEndpoint":{"continuationCommand":{"token":"T1"}}}}}""")));
        Assert.Equal("T2", SimpMusicLibrary.ContinuationToken(Parse("""{"continuations":[{"nextContinuationData":{"continuation":"T2"}}]}""")));
        Assert.Null(SimpMusicLibrary.ContinuationToken(Parse("""{"a":1}""")));
    }

    [Theory]
    [InlineData("/api/simpmusic/state", true)]
    [InlineData("/api/simpmusic/playlist", true)]
    [InlineData("/api/simpmusic/play", false)]   // removed: nothing starts SimpMusic any more
    [InlineData("/api/simpmusic/img", true)]
    [InlineData("/api/screen/frame", true)]
    [InlineData("/api/screen", false)]
    [InlineData("/api/screen/other", false)]
    [InlineData("/api/simpmusic", false)]
    [InlineData("/api/simpmusic/other", false)]
    public void The_phone_may_reach_only_the_public_playlist_paths_and_the_video_frame(string path, bool allowed)
    {
        Assert.Equal(allowed, Lan.AllowedOverLan(new Microsoft.AspNetCore.Http.PathString(path)));
        Assert.Equal(allowed, UsbLink.Allowed("GET", new Microsoft.AspNetCore.Http.PathString(path)));
    }

    [Theory]
    [InlineData("Brave", "brave")]
    [InlineData("Chrome", "chrome")]
    [InlineData("Edge", "msedge")]
    [InlineData("Firefox", "firefox")]
    [InlineData("SimpMusic", null)]
    [InlineData("Spotify", null)]
    [InlineData(null, null)]
    public void Only_browsers_are_ever_looked_up_for_the_video_tab(string? app, string? expected) => Assert.Equal(expected, ScreenShare.ProcessFor(app));

    private static float[] Grid(int w, int h, params (int X, int Y, int W, int H)[] hot)
    {
        var g = new float[w * h];
        foreach (var r in hot) for (var y = r.Y; y < r.Y + r.H; y++) for (var x = r.X; x < r.X + r.W; x++) g[y * w + x] = 2f;
        return g;
    }

    [Fact]
    public void MotionBox_frames_the_moving_picture_and_ignores_small_noise()
    {
        // a 128x144 window: a 80x45 video at (8,12) plus a blinking cursor and a spinner
        var heat = Grid(128, 144, (8, 12, 80, 45), (100, 100, 2, 2), (120, 3, 3, 3));
        var box = ScreenShare.MotionBox(heat, 128, 144);
        Assert.Equal(new System.Drawing.Rectangle(8, 12, 80, 45), box);
    }

    [Fact]
    public void MotionBox_is_null_when_nothing_moves_or_only_a_speck_does()
    {
        Assert.Null(ScreenShare.MotionBox(new float[128 * 144], 128, 144));
        Assert.Null(ScreenShare.MotionBox(Grid(128, 144, (10, 10, 6, 6)), 128, 144));
    }

    [Fact]
    public void MotionBox_covers_the_whole_window_for_a_full_screen_video()
    {
        var box = ScreenShare.MotionBox(Grid(128, 72, (0, 0, 128, 72)), 128, 72);
        Assert.Equal(new System.Drawing.Rectangle(0, 0, 128, 72), box);
    }

    private sealed class Router(Func<string, string> answer) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct);
            return new HttpResponseMessage(System.Net.HttpStatusCode.OK) { Content = new StringContent(answer(body), System.Text.Encoding.UTF8, "application/json") };
        }
    }

    [Fact]
    public async Task Public_covers_are_found_from_ytmdesktop_ids_from_the_ytmdesktop_ids()
    {
        const string header = """{"header":{"musicResponsiveHeaderRenderer":{"facepile":{"tap":{"innertubeCommand":{"browseEndpoint":{"browseId":"UCowner0000000000000000","browseEndpointContextSupportedConfigs":{"browseEndpointContextMusicConfig":{"pageType":"MUSIC_PAGE_TYPE_USER_CHANNEL"}}}}}}}}}""";
        const string channel = """{"c":[{"musicCarouselShelfRenderer":{"contents":[{"musicTwoRowItemRenderer":{"title":{"runs":[{"text":"Hip Hop"}]},"navigationEndpoint":{"browseEndpoint":{"browseId":"VLPL631lqGmuom-IHkdmbTo39dsFTXOtiQNW"}},"thumbnailRenderer":{"musicThumbnailRenderer":{"thumbnail":{"thumbnails":[{"url":"https://yt3.ggpht.com/hiphop","width":226}]}}}}}]}}]}""";
        using var simp = new SimpMusicLibrary(new HttpClient(new Router(body => body.Contains("UCowner") ? channel : body.Contains("VLPLprivate") ? "{}" : header)));
        simp.Seed(["LM", "PLprivate0000000", "PL631lqGmuom-IHkdmbTo39dsFTXOtiQNW"]);
        simp.WarmList();
        string? cover = null;
        for (var i = 0; i < 50 && cover is null; i++) { await Task.Delay(100); cover = simp.ThumbFor("PL631lqGmuom-IHkdmbTo39dsFTXOtiQNW"); }
        Assert.Equal("https://yt3.ggpht.com/hiphop", cover);
        Assert.Null(simp.ThumbFor("PLprivate0000000"));
    }

    [Fact]
    public void The_media_app_name_of_the_Store_build_is_friendly() => Assert.Equal("SimpMusic", MediaAppName.Friendly("Simpmusic_ejp2bhxmz1qq6!App"));
}
