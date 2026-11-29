using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PhoneBox.Agent;

/// <summary>One checklist item from the Notion database. <see cref="Id"/> is the Notion page id.</summary>
public sealed record NotionTask(string Id, string Title, bool Done);

public sealed record NotionView(bool Connected, IReadOnlyList<NotionTask> Tasks, long Updated, string? Error);

/// <summary>
/// The Desk Hub checklist kept in a Notion database (a "Name" title property and a checkbox property). The integration token
/// lives only in <see cref="NotionConfig"/> on this computer: the phone gets titles and done marks, asks to tick, untick or add a
/// task, and never sees the token, the database id or a Notion address. Requests go to api.notion.com only (a loopback test
/// address when the config says so), with a short timeout, and nothing is fetched until the phone asks (list cached for 20 s).
/// A tick is accepted only for a page that is in the list the agent read last.
/// </summary>
public sealed class NotionTasks(ConfigStore config, ILogger<NotionTasks> log)
{
    internal const string Version = "2022-06-28";
    internal const int MaxTasks = 12, MaxTitle = 120;
    internal static readonly TimeSpan CacheFor = TimeSpan.FromSeconds(20);
    private static readonly Regex PageId = new("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", RegexOptions.Compiled);

    /// <summary>Test seam: the HTTP handler behind the requests.</summary>
    internal HttpMessageHandler? Handler { get; init; }
    /// <summary>Test seam: the clock, in Unix milliseconds.</summary>
    internal Func<long> Now { get; init; } = () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    private readonly Lock _gate = new();
    private readonly SemaphoreSlim _refresh = new(1, 1);
    private HttpClient? _http;
    private HttpClient Http => _http ??= new HttpClient(Handler ?? new SocketsHttpHandler { AllowAutoRedirect = false }, disposeHandler: Handler is null) { Timeout = TimeSpan.FromSeconds(15) };

    private List<NotionTask> _tasks = [];
    private NotionSchema? _schema;
    private string _schemaFor = "";
    private long _fetchedAt;
    private string? _error;

    private NotionConfig Cfg => config.Get().Notion;
    private string _cfgKey = "";

    /// <summary>A new token or database drops the list and the schema read for the old one.</summary>
    private void CheckConfig()
    {
        var key = Cfg.DatabaseId + "|" + Cfg.Token;
        if (key == _cfgKey) return;
        lock (_gate) { _cfgKey = key; _tasks = []; _fetchedAt = 0; _error = null; }
        _schema = null; _schemaFor = "";
    }
    public bool Connected => Cfg is { Token: { Length: > 0 }, DatabaseId: { Length: > 0 } };
    private string Base => Cfg.ApiBase ?? "https://api.notion.com";

    /// <summary>The list for the phone: connected or not, and the tasks (open ones first).</summary>
    public async Task<NotionView> ViewAsync(CancellationToken ct)
    {
        if (!Connected) return new(false, [], 0, null);
        CheckConfig();
        if (Now() - _fetchedAt > CacheFor.TotalMilliseconds) await RefreshAsync(ct);
        return Snapshot();
    }

    private NotionView Snapshot()
    {
        lock (_gate)
            return new(true, _tasks.OrderBy(t => t.Done).Take(MaxTasks).ToList(), _fetchedAt, _error);
    }

    private async Task RefreshAsync(CancellationToken ct)
    {
        // one read at a time; a request that waited uses the list the first one just read
        await _refresh.WaitAsync(ct);
        try
        {
            if (Now() - _fetchedAt <= CacheFor.TotalMilliseconds && _error is null && _fetchedAt > 0) return;   // outro pedido acabou de ler
            var (schema, err) = await SchemaAsync(ct);
            if (err is not null) { Fail(err); return; }
            using var res = await SendAsync(HttpMethod.Post, $"/v1/databases/{Cfg.DatabaseId}/query",
                new { page_size = 50, sorts = new[] { new { timestamp = "last_edited_time", direction = "descending" } } }, ct);
            if (!res.Ok) { Fail(res.Error!); return; }
            var tasks = new List<NotionTask>();
            foreach (var page in res.Json!.RootElement.GetProperty("results").EnumerateArray())
            {
                if (Parse(page, schema!) is { } t) tasks.Add(t);
            }
            lock (_gate) { _tasks = tasks; _fetchedAt = Now(); _error = null; }
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            Fail(ex is OperationCanceledException ? "Sem resposta do Notion agora" : ex is JsonException or KeyNotFoundException or InvalidOperationException ? "Resposta inesperada do Notion" : "Sem resposta do Notion agora");
        }
        finally { _refresh.Release(); }
    }

    private void Fail(string error)
    {
        lock (_gate) { _error = error; _fetchedAt = Now() - (long)CacheFor.TotalMilliseconds + 5000; }   // tenta de novo em ~5 s; a última lista boa fica
        log.LogInformation("notion: {Error}", error);
    }

    internal static NotionTask? Parse(JsonElement page, NotionSchema schema)
    {
        if (page.TryGetProperty("archived", out var a) && a.ValueKind == JsonValueKind.True) return null;
        if (page.TryGetProperty("in_trash", out var tr) && tr.ValueKind == JsonValueKind.True) return null;
        var id = page.TryGetProperty("id", out var i) ? i.GetString()?.ToLowerInvariant() : null;
        if (id is null || !PageId.IsMatch(id) || !page.TryGetProperty("properties", out var props)) return null;
        if (!props.TryGetProperty(schema.Title, out var t) || !t.TryGetProperty("title", out var parts) || parts.ValueKind != JsonValueKind.Array) return null;
        var title = string.Concat(parts.EnumerateArray().Select(p => p.TryGetProperty("plain_text", out var s) ? s.GetString() : "")).Trim();
        if (title.Length == 0) return null;
        var done = false;
        if (props.TryGetProperty(schema.Prop, out var v))
        {
            if (schema.Kind == "checkbox") done = v.TryGetProperty("checkbox", out var b) && b.ValueKind == JsonValueKind.True;
            else if (v.TryGetProperty(schema.Kind, out var opt) && opt.ValueKind == JsonValueKind.Object && opt.TryGetProperty("name", out var n)) done = n.GetString() is { } name && schema.DoneNames.Contains(name);
        }
        return new NotionTask(id, title.Length > MaxTitle ? title[..MaxTitle] : title, done);
    }

    /// <summary>The title property and how "done" is kept in the database (read once per database).</summary>
    private async Task<(NotionSchema? Schema, string? Error)> SchemaAsync(CancellationToken ct)
    {
        var db = Cfg.DatabaseId!;
        if (_schema is { } known && _schemaFor == db) return (known, null);
        using var res = await SendAsync(HttpMethod.Get, $"/v1/databases/{db}", null, ct);
        if (!res.Ok) return (null, res.Error);
        var found = NotionSchema.Pick(res.Json!.RootElement.GetProperty("properties"));
        if (found is null) return (null, "O banco do Notion precisa ter uma propriedade de título e uma de Caixa de seleção, Status ou Seleção (A fazer / Feito)");
        _schema = found; _schemaFor = db;
        return (found, null);
    }

    /// <summary>Ticks or unticks a task of the current list. Returns an error text for the phone, or null when it worked.</summary>
    public async Task<string?> SetDoneAsync(string? id, bool done, CancellationToken ct)
    {
        if (!Connected) return "Notion não está conectado";
        CheckConfig();
        NotionTask? task;
        lock (_gate) task = _tasks.FirstOrDefault(t => t.Id == id);
        if (task is null) return "Essa tarefa não está mais na lista";
        var (schema, err) = await SchemaAsync(ct);
        if (err is not null) return err;
        using var res = await SendAsync(HttpMethod.Patch, $"/v1/pages/{task.Id}", new { properties = new Dictionary<string, object> { [schema!.Prop] = schema.Value(done) } }, ct);
        if (!res.Ok) return res.Error;
        lock (_gate) _tasks = _tasks.Select(t => t.Id == task.Id ? t with { Done = done } : t).ToList();
        return null;
    }

    private sealed class Reply : IDisposable
    {
        public bool Ok; public string? Error; public JsonDocument? Json;
        public void Dispose() => Json?.Dispose();
    }

    private async Task<Reply> SendAsync(HttpMethod method, string path, object? body, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(method, Base + path);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Cfg.Token);
        req.Headers.Add("Notion-Version", Version);
        req.Headers.UserAgent.ParseAdd("DeskHubAlpha");
        if (body is not null) req.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        HttpResponseMessage res;
        try { res = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return new Reply { Error = "Sem resposta do Notion agora" }; }
        using (res)
        {
            if (!res.IsSuccessStatusCode) return new Reply { Error = Explain(res.StatusCode) };
            // the answer of a page list is a few KB; a hostile or broken one is cut off
            await using var s = await res.Content.ReadAsStreamAsync(ct);
            using var ms = new MemoryStream();
            var buffer = new byte[16384]; int n;
            while ((n = await s.ReadAsync(buffer, ct)) > 0) { ms.Write(buffer, 0, n); if (ms.Length > 2_000_000) return new Reply { Error = "Resposta grande demais do Notion" }; }
            ms.Position = 0;
            try { return new Reply { Ok = true, Json = await JsonDocument.ParseAsync(ms, cancellationToken: ct) }; }
            catch (JsonException) { return new Reply { Error = "Resposta inesperada do Notion" }; }
        }
    }

    /// <summary>What a failed status means to the person, without the answer's own text (which can echo what was sent).</summary>
    internal static string Explain(HttpStatusCode code) => code switch
    {
        HttpStatusCode.Unauthorized => "O Notion recusou o token: confira o token no editor do agente",
        HttpStatusCode.Forbidden => "A integração do Notion não tem permissão neste banco",
        HttpStatusCode.NotFound => "Banco não encontrado: compartilhe o banco com a integração (menu ••• › Conexões)",
        HttpStatusCode.BadRequest or HttpStatusCode.UnprocessableEntity => "O Notion não aceitou o pedido (confira as propriedades do banco)",
        HttpStatusCode.TooManyRequests => "O Notion pediu para esperar um pouco",
        _ => $"O Notion respondeu com erro {(int)code}",
    };
}

/// <summary>
/// How a Notion database keeps "done": a Checkbox property, a Status property (its "Complete" group) or a Select property whose options
/// include a done-like name ("Done", "Concluído", "Feito"...). <see cref="Value"/> is the property value to write for done or open.
/// </summary>
public sealed record NotionSchema(string Title, string Kind, string Prop, string? DoneName, string? OpenName, IReadOnlySet<string> DoneNames)
{
    private const RegexOptions Opts = RegexOptions.IgnoreCase | RegexOptions.Compiled;
    private static readonly Regex DoneLike = new(@"done|complete|conclu|feito|finaliz|pronto|✓|✔|🙌", Opts);
    private static readonly Regex OpenLike = new(@"to.?do|a fazer|pendente|backlog|not started|n[ãa]o iniciad", Opts);

    public object Value(bool done) => Kind switch
    {
        "checkbox" => new { checkbox = done },
        "status" => new { status = new { name = done ? DoneName : OpenName } },
        _ => new { select = new { name = done ? DoneName : OpenName } },
    };

    /// <summary>The title property plus the best "done" property: a checkbox (preferring a done-like name), else a Status, else a Select with a done-like option.</summary>
    internal static NotionSchema? Pick(JsonElement properties)
    {
        string? title = null; var checks = new List<string>(); var statuses = new List<(string Name, JsonElement Def)>(); var selects = new List<(string Name, JsonElement Def)>();
        foreach (var p in properties.EnumerateObject())
        {
            var type = p.Value.TryGetProperty("type", out var ty) ? ty.GetString() : null;
            if (type == "title") title ??= p.Name;
            else if (type == "checkbox") checks.Add(p.Name);
            else if (type == "status") statuses.Add((p.Name, p.Value));
            else if (type == "select") selects.Add((p.Name, p.Value));
        }
        if (title is null) return null;
        if (checks.Count > 0)
            return new NotionSchema(title, "checkbox", checks.FirstOrDefault(n => Regex.IsMatch(n, "done|conclu|feito|check|pronto", RegexOptions.IgnoreCase)) ?? checks[0], null, null, new HashSet<string>());
        foreach (var (name, def) in statuses)
            if (FromStatus(title, name, def) is { } st) return st;
        foreach (var (name, def) in selects)
            if (FromSelect(title, name, def) is { } se) return se;
        return null;
    }

    private static NotionSchema? FromStatus(string title, string prop, JsonElement def)
    {
        if (!def.TryGetProperty("status", out var st) || st.ValueKind != JsonValueKind.Object) return null;
        var byId = new Dictionary<string, string>();
        if (st.TryGetProperty("options", out var opts) && opts.ValueKind == JsonValueKind.Array)
            foreach (var o in opts.EnumerateArray())
                if (o.TryGetProperty("id", out var id) && o.TryGetProperty("name", out var n) && id.GetString() is { } i && n.GetString() is { } nm) byId[i] = nm;
        var done = new List<string>(); var open = new List<string>();
        if (st.TryGetProperty("groups", out var groups) && groups.ValueKind == JsonValueKind.Array)
            foreach (var g in groups.EnumerateArray())
            {
                var gname = g.TryGetProperty("name", out var gn) ? gn.GetString() ?? "" : "";
                var members = g.TryGetProperty("option_ids", out var ids) && ids.ValueKind == JsonValueKind.Array
                    ? ids.EnumerateArray().Select(x => x.GetString()).OfType<string>().Where(byId.ContainsKey).Select(x => byId[x]).ToList() : [];
                if (DoneLike.IsMatch(gname)) done.AddRange(members);
                else if (OpenLike.IsMatch(gname)) open.AddRange(members);
            }
        if (done.Count == 0) done = byId.Values.Where(v => DoneLike.IsMatch(v)).ToList();
        if (open.Count == 0) open = byId.Values.Where(v => OpenLike.IsMatch(v)).ToList();
        if (open.Count == 0) open = byId.Values.Where(v => !done.Contains(v)).Take(1).ToList();
        return done.Count == 0 || open.Count == 0 ? null : new NotionSchema(title, "status", prop, done[0], open[0], done.ToHashSet());
    }

    private static NotionSchema? FromSelect(string title, string prop, JsonElement def)
    {
        if (!def.TryGetProperty("select", out var sel) || sel.ValueKind != JsonValueKind.Object || !sel.TryGetProperty("options", out var opts) || opts.ValueKind != JsonValueKind.Array) return null;
        var names = opts.EnumerateArray().Select(o => o.TryGetProperty("name", out var n) ? n.GetString() : null).OfType<string>().ToList();
        var done = names.Where(n => DoneLike.IsMatch(n)).ToList();
        if (done.Count == 0) return null;
        var open = names.FirstOrDefault(n => OpenLike.IsMatch(n)) ?? names.FirstOrDefault(n => !done.Contains(n));
        return open is null ? null : new NotionSchema(title, "select", prop, done[0], open, done.ToHashSet());
    }
}
