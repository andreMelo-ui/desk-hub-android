using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging.Abstractions;
using PhoneBox.Agent;
using Xunit;

namespace PhoneBox.Agent.Tests;

public sealed class NotionTasksTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "notion-" + Guid.NewGuid().ToString("N"));
    public NotionTasksTests() => Directory.CreateDirectory(_dir);
    public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

    private const string Db = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    private const string Token = "ntn_SEGREDO_DE_TESTE_123";
    private const string P1 = "11111111-1111-4111-8111-111111111111", P2 = "22222222-2222-4222-8222-222222222222", P3 = "33333333-3333-4333-8333-333333333333";

    private sealed class Fake : HttpMessageHandler
    {
        public readonly List<(HttpMethod Method, string Path, string Body, string? Auth, string? Version)> Calls = [];
        public Func<HttpMethod, string, HttpStatusCode> Status = (_, _) => HttpStatusCode.OK;
        public string Schema = """{"properties":{"Nome":{"type":"title"},"Prioridade":{"type":"select"},"Concluído":{"type":"checkbox"},"Outra":{"type":"checkbox"}}}""";
        public string Query = """
            {"results":[
              {"id":"@P1@","archived":false,"properties":{"Nome":{"type":"title","title":[{"plain_text":"Comprar "},{"plain_text":"café"}]},"Concluído":{"checkbox":true}}},
              {"id":"@P2@","archived":false,"properties":{"Nome":{"type":"title","title":[{"plain_text":"Responder e-mails"}]},"Concluído":{"checkbox":false}}},
              {"id":"@P3@","archived":true,"properties":{"Nome":{"type":"title","title":[{"plain_text":"Arquivada"}]},"Concluído":{"checkbox":false}}},
              {"id":"não-é-id","archived":false,"properties":{"Nome":{"type":"title","title":[{"plain_text":"Id inválido"}]}}},
              {"id":"@P3@","archived":false,"properties":{"Nome":{"type":"title","title":[]},"Concluído":{"checkbox":false}}}
            ]}
            """.Replace("@P1@", P1).Replace("@P2@", P2).Replace("@P3@", P3);
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct);
            Calls.Add((request.Method, request.RequestUri!.PathAndQuery, body, request.Headers.Authorization?.ToString(), request.Headers.TryGetValues("Notion-Version", out var v) ? v.First() : null));
            var code = Status(request.Method, request.RequestUri.AbsolutePath);
            if (code != HttpStatusCode.OK) return new HttpResponseMessage(code) { Content = new StringContent($$"""{"message":"eco {{Token}} do pedido"}""") };
            var text = request.Method == HttpMethod.Get ? Schema : request.RequestUri.AbsolutePath.EndsWith("/query") ? Query : "{}";
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(text, Encoding.UTF8, "application/json") };
        }
    }

    private NotionTasks Make(Fake fake, string? token = Token, string? db = Db, long[]? clock = null)
    {
        var path = Path.Combine(_dir, "config.json");
        File.WriteAllText(path, JsonSerializer.Serialize(new { notion = new { token, databaseId = db } }));
        var now = clock ?? [1_000_000];
        return new NotionTasks(new ConfigStore(path), NullLogger<NotionTasks>.Instance) { Handler = fake, Now = () => now[0] };
    }

    [Fact]
    public async Task Reads_the_list_open_tasks_first_skipping_archived_invalid_and_untitled()
    {
        var fake = new Fake(); var n = Make(fake);
        var v = await n.ViewAsync(CancellationToken.None);
        Assert.True(v.Connected); Assert.Null(v.Error);
        Assert.Equal([new NotionTask(P2, "Responder e-mails", false), new NotionTask(P1, "Comprar café", true)], v.Tasks);
        // schema then query, both with the bearer token and the pinned API version
        Assert.Equal(["GET", "POST"], fake.Calls.Select(c => c.Method.Method));
        Assert.Equal($"/v1/databases/{Db}", fake.Calls[0].Path); Assert.Equal($"/v1/databases/{Db}/query", fake.Calls[1].Path);
        Assert.All(fake.Calls, c => { Assert.Equal("Bearer " + Token, c.Auth); Assert.Equal(NotionTasks.Version, c.Version); });
    }

    [Fact]
    public async Task The_list_is_cached_for_a_short_while_and_the_database_schema_is_read_once()
    {
        var fake = new Fake(); var clock = new long[] { 1_000_000 }; var n = Make(fake, clock: clock);
        await n.ViewAsync(CancellationToken.None); await n.ViewAsync(CancellationToken.None);
        Assert.Equal(2, fake.Calls.Count);   // 1 schema + 1 query for two views
        clock[0] += 21_000; await n.ViewAsync(CancellationToken.None);
        Assert.Equal(3, fake.Calls.Count);   // only the query again
    }

    [Fact]
    public async Task Not_connected_without_a_token_or_a_database_and_nothing_is_asked()
    {
        foreach (var (t, d) in new (string?, string?)[] { (null, Db), (Token, null), ("", Db), (Token, "lixo") })
        {
            var fake = new Fake(); var v = await Make(fake, t, d).ViewAsync(CancellationToken.None);
            Assert.False(v.Connected); Assert.Empty(v.Tasks); Assert.Empty(fake.Calls);
        }
    }

    [Fact]
    public async Task Ticking_patches_the_checkbox_property_of_a_page_in_the_list_and_updates_the_list()
    {
        var fake = new Fake(); var n = Make(fake);
        await n.ViewAsync(CancellationToken.None);
        Assert.Null(await n.SetDoneAsync(P2, true, CancellationToken.None));
        var patch = fake.Calls.Last();
        Assert.Equal(HttpMethod.Patch, patch.Method); Assert.Equal($"/v1/pages/{P2}", patch.Path);
        Assert.Equal(true, JsonNode.Parse(patch.Body)!["properties"]!["Concluído"]!["checkbox"]!.GetValue<bool>());   // prefers the property named like "Done"
        Assert.True((await n.ViewAsync(CancellationToken.None)).Tasks.Single(t => t.Id == P2).Done);
        Assert.Null(await n.SetDoneAsync(P1, false, CancellationToken.None));
        Assert.False((await n.ViewAsync(CancellationToken.None)).Tasks.Single(t => t.Id == P1).Done);
    }

    [Theory]
    [InlineData("99999999-9999-4999-8999-999999999999")]   // a well-formed id that is not in the list
    [InlineData("../v1/users")]
    [InlineData("")]
    [InlineData(null)]
    public async Task Only_a_page_of_the_current_list_can_be_ticked(string? id)
    {
        var fake = new Fake(); var n = Make(fake);
        await n.ViewAsync(CancellationToken.None); var before = fake.Calls.Count;
        Assert.NotNull(await n.SetDoneAsync(id, true, CancellationToken.None));
        Assert.Equal(before, fake.Calls.Count);   // nothing was sent
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, "recusou o token")]
    [InlineData(HttpStatusCode.NotFound, "compartilhe o banco")]
    [InlineData(HttpStatusCode.TooManyRequests, "esperar")]
    [InlineData(HttpStatusCode.InternalServerError, "erro 500")]
    public async Task A_failure_is_explained_without_echoing_the_answer_or_the_token_and_the_last_list_stays(HttpStatusCode code, string expected)
    {
        var fake = new Fake(); var clock = new long[] { 1_000_000 }; var n = Make(fake, clock: clock);
        await n.ViewAsync(CancellationToken.None);
        fake.Status = (m, p) => p.EndsWith("/query") ? code : HttpStatusCode.OK; clock[0] += 21_000;
        var v = await n.ViewAsync(CancellationToken.None);
        Assert.Contains(expected, v.Error); Assert.DoesNotContain(Token, v.Error); Assert.DoesNotContain("eco", v.Error);
        Assert.Equal(2, v.Tasks.Count);   // the last good list is kept
        Assert.DoesNotContain(Token, JsonSerializer.Serialize(v));
    }

    [Fact]
    public async Task A_database_without_a_checkbox_or_a_title_says_so()
    {
        var fake = new Fake { Schema = """{"properties":{"Nome":{"type":"title"}}}""" };
        var v = await Make(fake).ViewAsync(CancellationToken.None);
        Assert.Contains("Caixa de seleção", v.Error); Assert.Empty(v.Tasks);
    }

    [Fact]
    public void Picks_the_title_and_the_checkbox_preferring_a_done_like_name()
    {
        using var d = JsonDocument.Parse("""{"A":{"type":"checkbox"},"T":{"type":"title"},"Feito":{"type":"checkbox"}}""");
        var s = NotionSchema.Pick(d.RootElement)!;
        Assert.Equal(("T", "checkbox", "Feito"), (s.Title, s.Kind, s.Prop));
        using var e = JsonDocument.Parse("""{"A":{"type":"checkbox"},"B":{"type":"checkbox"},"T":{"type":"title"}}""");
        Assert.Equal("A", NotionSchema.Pick(e.RootElement)!.Prop);
    }

    // the shape of a database made from Notion's own "Tasks" template: a Status property with To-do / In progress / Complete groups
    private const string NativeStatus = """
        {"Nome da tarefa":{"type":"title"},"Prazo":{"type":"date"},"Status":{"type":"status","status":{
          "options":[{"id":"a1","name":"Não iniciada"},{"id":"b2","name":"Em andamento"},{"id":"c3","name":"Concluída"}],
          "groups":[{"name":"To-do","option_ids":["a1"]},{"name":"In progress","option_ids":["b2"]},{"name":"Complete","option_ids":["c3"]}]}}}
        """;
    // the "Personal Task List" template: a Select property with To Do / Doing / Done 🙌
    private const string TemplateSelect = """
        {"Name":{"type":"title"},"Date Created":{"type":"created_time"},"Status":{"type":"select","select":{"options":[{"name":"To Do"},{"name":"Doing"},{"name":"Done 🙌"}]}}}
        """;

    [Fact]
    public void A_status_property_uses_its_Complete_group_as_done_and_the_To_do_group_as_open()
    {
        using var d = JsonDocument.Parse(NativeStatus);
        var s = NotionSchema.Pick(d.RootElement)!;
        Assert.Equal(("Nome da tarefa", "status", "Status", "Concluída", "Não iniciada"), (s.Title, s.Kind, s.Prop, s.DoneName, s.OpenName));
        Assert.Equal(new[] { "Concluída" }, s.DoneNames);
    }

    [Fact]
    public void A_select_property_with_a_done_like_option_works_and_Doing_counts_as_open()
    {
        using var d = JsonDocument.Parse(TemplateSelect);
        var s = NotionSchema.Pick(d.RootElement)!;
        Assert.Equal(("Name", "select", "Status", "Done 🙌", "To Do"), (s.Title, s.Kind, s.Prop, s.DoneName, s.OpenName));
        Assert.DoesNotContain("Doing", s.DoneNames);
    }

    [Theory]
    [InlineData("""{"Name":{"type":"title"},"Tags":{"type":"select","select":{"options":[{"name":"casa"},{"name":"trabalho"}]}}}""")]   // a select without a done-like option is not a status
    [InlineData("""{"Name":{"type":"title"},"Data":{"type":"date"}}""")]
    [InlineData("""{"Status":{"type":"status","status":{"options":[],"groups":[]}}}""")]   // no title
    public void Anything_else_is_not_a_checklist(string json)
    {
        using var d = JsonDocument.Parse(json);
        Assert.Null(NotionSchema.Pick(d.RootElement));
    }

    [Fact]
    public async Task A_status_database_lists_and_ticks_with_status_values()
    {
        var fake = new Fake { Schema = $$"""{"properties":{{NativeStatus}}}""" };
        fake.Query = """
            {"results":[
              {"id":"11111111-1111-4111-8111-111111111111","properties":{"Nome da tarefa":{"type":"title","title":[{"plain_text":"Fazer backup"}]},"Status":{"type":"status","status":{"name":"Concluída"}}}},
              {"id":"22222222-2222-4222-8222-222222222222","properties":{"Nome da tarefa":{"type":"title","title":[{"plain_text":"Pagar conta"}]},"Status":{"type":"status","status":{"name":"Em andamento"}}}}
            ]}
            """;
        var n = Make(fake);
        var v = await n.ViewAsync(CancellationToken.None);
        Assert.Equal([new NotionTask(P2, "Pagar conta", false), new NotionTask(P1, "Fazer backup", true)], v.Tasks);   // "Em andamento" is still open
        Assert.Null(await n.SetDoneAsync(P2, true, CancellationToken.None));
        Assert.Equal("Concluída", JsonNode.Parse(fake.Calls.Last().Body)!["properties"]!["Status"]!["status"]!["name"]!.GetValue<string>());
        Assert.Null(await n.SetDoneAsync(P1, false, CancellationToken.None));
        Assert.Equal("Não iniciada", JsonNode.Parse(fake.Calls.Last().Body)!["properties"]!["Status"]!["status"]!["name"]!.GetValue<string>());
    }

    [Fact]
    public async Task A_select_database_ticks_with_select_values()
    {
        var fake = new Fake { Schema = $$"""{"properties":{{TemplateSelect}}}""" };
        fake.Query = """{"results":[{"id":"11111111-1111-4111-8111-111111111111","properties":{"Name":{"type":"title","title":[{"plain_text":"Ler"}]},"Status":{"type":"select","select":{"name":"Doing"}}}}]}""";
        var n = Make(fake);
        Assert.False((await n.ViewAsync(CancellationToken.None)).Tasks.Single().Done);
        Assert.Null(await n.SetDoneAsync(P1, true, CancellationToken.None));
        Assert.Equal("Done 🙌", JsonNode.Parse(fake.Calls.Last().Body)!["properties"]!["Status"]!["select"]!["name"]!.GetValue<string>());
        Assert.True((await n.ViewAsync(CancellationToken.None)).Tasks.Single().Done);
    }

    [Theory]
    [InlineData("https://www.notion.so/Tarefas-0a1b2c3d4e5f4a6b8c7d9e0f1a2b3c4d?v=11111111111141118111111111111111&pvs=4", Db)]   // the view id after ? is not the database
    [InlineData("0A1B2C3D4E5F4A6B8C7D9E0F1A2B3C4D", Db)]
    [InlineData("0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", Db)]
    [InlineData("  https://notion.so/workspace/0a1b2c3d4e5f4a6b8c7d9e0f1a2b3c4d  ", Db)]
    [InlineData("não é um endereço", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Database_id_comes_from_an_id_or_a_notion_address(string? text, string? expected) => Assert.Equal(expected, NotionConfig.ParseDatabaseId(text));

    [Theory]
    [InlineData("http://127.0.0.1:8899", "http://127.0.0.1:8899")]
    [InlineData("http://localhost:8899/", "http://localhost:8899")]
    [InlineData("https://127.0.0.1:8899", null)]
    [InlineData("http://evil.example:8899", null)]
    [InlineData("http://127.0.0.1", null)]
    [InlineData("http://127.0.0.1:8899/x", null)]
    [InlineData("http://127.0.0.1.evil.com:8899", null)]
    [InlineData(null, null)]
    public void A_test_address_is_only_ever_a_loopback_one(string? text, string? expected) => Assert.Equal(expected, NotionConfig.LoopbackBase(text));

    [Fact]
    public void The_token_is_normalized_and_kept_when_a_redacted_client_saves_the_settings_back()
    {
        var path = Path.Combine(_dir, "c.json");
        File.WriteAllText(path, JsonSerializer.Serialize(new { notion = new { token = "  " + Token + "  ", databaseId = "https://www.notion.so/x-0a1b2c3d4e5f4a6b8c7d9e0f1a2b3c4d?v=1", apiBase = "http://evil.example:1" } }));
        var c = new ConfigStore(path).Get().Notion;
        Assert.Equal(Token, c.Token); Assert.Equal(Db, c.DatabaseId); Assert.Null(c.ApiBase);
        var redacted = new AgentConfig { Notion = new NotionConfig { Token = null, DatabaseId = Db } };
        Assert.True(ConfigStore.PreserveNotionToken(redacted, Token)); Assert.Equal(Token, redacted.Notion.Token);
        var cleared = new AgentConfig { Notion = new NotionConfig { Token = "", DatabaseId = Db } };
        Assert.False(ConfigStore.PreserveNotionToken(cleared, Token));   // an empty field means "remove it"
    }

    [Fact]
    public void The_phone_config_never_carries_the_notion_token()
    {
        var path = Path.Combine(_dir, "p.json");
        File.WriteAllText(path, JsonSerializer.Serialize(new { notion = new { token = Token, databaseId = Db } }));
        var json = JsonSerializer.Serialize(new ConfigStore(path).Get().ToPublic("phone"));
        Assert.DoesNotContain(Token, json); Assert.DoesNotContain(Db, json); Assert.DoesNotContain("notion", json, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("notion", "http://127.0.0.1:8810/?abrir=notion#general")]
    [InlineData("calendar", "http://127.0.0.1:8810/?abrir=calendar#general")]
    public void The_connect_buttons_open_only_the_agents_own_settings_page(string what, string expected)
    {
        Assert.Equal(expected, SetupLinks.Address("http://127.0.0.1:8810/", what)!.AbsoluteUri);
        var opened = new List<Uri>(); var before = SetupLinks.Opener;
        try { SetupLinks.Opener = opened.Add; Assert.Null(SetupLinks.Open("http://127.0.0.1:8810/", what)); }
        finally { SetupLinks.Opener = before; }
        Assert.Equal([expected], opened.Select(u => u.AbsoluteUri));
    }

    [Theory]
    [InlineData("https://evil.example/")]
    [InlineData("notionCard")]
    [InlineData("../x")]
    [InlineData("")]
    [InlineData(null)]
    public void Any_other_target_opens_nothing(string? what)
    {
        var opened = new List<Uri>(); var before = SetupLinks.Opener;
        try { SetupLinks.Opener = opened.Add; Assert.NotNull(SetupLinks.Open("http://127.0.0.1:8810/", what)); }
        finally { SetupLinks.Opener = before; }
        Assert.Empty(opened);
    }
}
