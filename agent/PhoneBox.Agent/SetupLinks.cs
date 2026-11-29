namespace PhoneBox.Agent;

/// <summary>
/// The phone's "Connect on the computer" buttons: they open this agent's own settings page, at the Notion or the Calendars card, in the
/// browser on this computer. The target is one of two fixed names; the address is built here from the agent's own port, so the phone can never
/// make the computer open anything else.
/// </summary>
public static class SetupLinks
{
    /// <summary>What the phone may ask for, and the id of the settings card it scrolls to.</summary>
    internal static readonly IReadOnlyDictionary<string, string> Targets = new Dictionary<string, string> { ["notion"] = "notionCard", ["calendar"] = "calCard" };

    /// <summary>Test seam: opens an address on this computer.</summary>
    internal static Action<Uri> Opener { get; set; } = FeedMonitor.OpenInBrowser;

    /// <summary>The address to open for <paramref name="what"/> ("notion" or "calendar"), or null.</summary>
    internal static Uri? Address(string baseUrl, string? what) =>
        what is not null && Targets.ContainsKey(what) && Uri.TryCreate($"{baseUrl.TrimEnd('/')}/?abrir={what}#general", UriKind.Absolute, out var u) ? u : null;

    /// <summary>Opens the settings card; returns an error text, or null when it was asked of the browser.</summary>
    public static string? Open(string baseUrl, string? what)
    {
        if (Address(baseUrl, what) is not { } uri) return "Destino desconhecido";
        try { Opener(uri); }
        catch { return "Não consegui abrir no computador"; }
        return null;
    }
}
