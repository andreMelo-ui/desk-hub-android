using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using PhoneBox.Agent;
using Xunit;

namespace PhoneBox.Agent.Tests;

public sealed class OtherGamesTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "other-games-" + Guid.NewGuid().ToString("N"));
    public OtherGamesTests() => Directory.CreateDirectory(_dir);
    public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

    private const string Png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    private static JsonElement Rec(string json) => JsonDocument.Parse(json).RootElement.Clone();
    private OtherGames Make(string? history = null) => new(new PushStore(NullLogger<PushStore>.Instance, Path.Combine(_dir, "push.json")), NullLogger<OtherGames>.Instance)
    { StorePath = Path.Combine(_dir, "other.json"), HistoryPath = history ?? Path.Combine(_dir, "none.json") };

    [Fact]
    public void A_non_steam_game_in_play_is_learned_with_its_icon_and_average()
    {
        var g = OtherGames.Learn(Rec($$$"""{"on":true,"avg":141.4,"g":{"n":"League of Legends (TM) Client","exe":"League of Legends","store":"PC","appid":null,"icon":"{{{Png}}}"}}"""), 1000, null);
        Assert.NotNull(g);
        Assert.Equal("League of Legends", g!.Exe);
        Assert.Equal("League of Legends (TM) Client", g.Name);
        Assert.Equal(1000, g.LastPlayed);
        Assert.Equal(141.4, g.AvgFps);
        Assert.Equal(Png, g.Icon);
    }

    [Theory]
    [InlineData("""{"on":false,"g":{"exe":"x","store":"PC"}}""")]                              // not playing
    [InlineData("""{"on":true,"g":{"exe":"Witcher","store":"Steam","appid":"292030"}}""")]    // a Steam game: the Steam list already has it
    [InlineData("""{"on":true,"g":{"exe":"x","store":"PC","appid":"42"}}""")]
    [InlineData("""{"on":true,"g":{"exe":"","store":"PC"}}""")]
    [InlineData("""{"on":true}""")]
    [InlineData("""[1,2]""")]
    public void Anything_else_teaches_nothing(string json) => Assert.Null(OtherGames.Learn(Rec(json), 1000, null));

    [Fact]
    public void Time_played_counts_small_steps_only_and_a_bad_icon_never_replaces_a_good_one()
    {
        var first = OtherGames.Learn(Rec($$$"""{"on":true,"avg":100,"g":{"n":"G","exe":"g","store":"PC","icon":"{{{Png}}}"}}"""), 1000, null)!;
        var second = OtherGames.Learn(Rec("""{"on":true,"avg":0,"g":{"n":"G","exe":"g","store":"PC","icon":"data:image/svg+xml;base64,PHN2Zz4="}}"""), 1003, first)!;
        Assert.Equal(3, second.TotalSec);
        Assert.Equal(100, second.AvgFps);          // 0 means "no sample": keep the last average
        Assert.Equal(Png, second.Icon);            // not a PNG: ignored
        var afterGap = OtherGames.Learn(Rec("""{"on":true,"g":{"n":"G","exe":"g","store":"PC"}}"""), 1003 + 3600, second)!;
        Assert.Equal(13, afterGap.TotalSec);       // an hour of agent downtime is not an hour of play
    }

    [Theory]
    [InlineData("data:image/png;base64,AAAA!AAAA")]
    [InlineData("data:image/png;base64,")]
    [InlineData("javascript:alert(1)")]
    [InlineData(null)]
    public void Only_a_png_data_uri_is_accepted_as_an_icon(string? icon) => Assert.False(OtherGames.IsPngIcon(icon));

    [Fact]
    public void The_collectors_own_history_seeds_the_list_and_sessions_add_up()
    {
        var history = Path.Combine(_dir, "history.json");
        File.WriteAllText(history, """
            [{"n":"League of Legends (TM) Client","exe":"League of Legends","appid":null,"store":"PC","start":1795812604868,"end":1795814933877,"sec":2329,"avg":136.5,"low1":80.9,"img":null},
             {"n":"League of Legends (TM) Client","exe":"League of Legends","appid":null,"store":"PC","start":1795815279874,"end":1795816610877,"sec":1331,"avg":139.8,"low1":87.8,"img":null},
             {"n":"Witcher","exe":"witcher3","appid":"292030","store":"Steam","start":1,"end":2,"sec":3,"avg":60}]
            """);
        var games = Make(history);
        games.Load();
        var list = games.Games();
        var lol = Assert.Single(list);
        Assert.Equal("pc:League of Legends", lol.Id);
        Assert.True(lol.Other);
        Assert.False(lol.Cover);
        Assert.Equal(1795816610, lol.LastPlayed);
        Assert.Equal(140, lol.AvgFps);            // the newest session's average (rounded)
    }

    [Fact]
    public void The_list_survives_a_restart_and_is_merged_after_the_steam_games_by_last_play()
    {
        var a = Make();
        a.Observe(Rec($$$"""{"on":true,"avg":120,"g":{"n":"G","exe":"g","store":"PC","icon":"{{{Png}}}"}}"""), 5000);
        a.Save();
        var b = Make();
        b.Load();
        Assert.Equal(Png, Assert.Single(b.Games()).Icon);
        var steam = new SteamLibraryView(true, true, null, null, [new SteamGame("1", "Old", 100, 1, "ready", null, true), new SteamGame("2", "New", 9000, 2, "ready", null, true)]);
        Assert.Equal(["New", "G", "Old"], b.Merge(steam).Games.Select(x => x.Name));
    }

    [Fact]
    public void Merge_leaves_a_disabled_library_alone_and_makes_a_missing_steam_not_an_error_when_other_games_exist()
    {
        var a = Make();
        a.Observe(Rec("""{"on":true,"g":{"n":"G","exe":"g","store":"PC"}}"""), 5000);
        var off = new SteamLibraryView(false, false, null, null, []);
        Assert.Same(off, a.Merge(off));
        var nosteam = a.Merge(new SteamLibraryView(true, false, "Steam was not found on this computer", null, []));
        Assert.True(nosteam.Found);
        Assert.Null(nosteam.Error);
        Assert.Single(nosteam.Games);
    }

    [Fact]
    public void The_json_the_phone_reads_carries_icon_other_and_avgFps()
    {
        var json = JsonSerializer.Serialize(new SteamGame("pc:g", "G", 1, 0, "ready", null, false, Png, true, 140), new JsonSerializerOptions(JsonSerializerDefaults.Web));
        using var doc = JsonDocument.Parse(json);
        Assert.True(doc.RootElement.GetProperty("other").GetBoolean());
        Assert.Equal(140, doc.RootElement.GetProperty("avgFps").GetDouble());
        Assert.Equal(Png, doc.RootElement.GetProperty("icon").GetString());
    }
}
