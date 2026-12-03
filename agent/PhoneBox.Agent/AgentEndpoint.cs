namespace PhoneBox.Agent;

/// <summary>A separate local port allows development checks beside an installed agent.</summary>
public sealed record AgentEndpoint(int Port = 8810)
{
    /// <summary>The installed PhoneBox's port. The Alpha never listens on it: the official app on the phone would talk to the lab agent.</summary>
    public const int OfficialPort = 8765;

    public string SettingsUrl => $"http://127.0.0.1:{Port}/";
    public string MutexName => $@"Local\DeskHubAlpha.Agent.{Port}";

    /// <summary>What a start-with-Windows shortcut must pass to bring up this same agent: the port and the profile it was
    /// started with. Without them it opens the empty default profile and never finds the phone.</summary>
    public static string AutostartArguments(string[] args)
    {
        var kept = new List<string>();
        if (args.Contains("--port")) kept.Add($"--port {FromArgs(args).Port}");
        var config = args.SkipWhile(a => a != "--config").Skip(1).FirstOrDefault();
        if (config is not null) kept.Add($"--config \"{Path.GetFullPath(config)}\"");
        return string.Join(' ', kept);
    }

    public static AgentEndpoint FromArgs(string[] args)
    {
        var positions = args.Select((arg, i) => (arg, i)).Where(x => x.arg == "--port").ToArray();
        if (positions.Length == 0) return new();
        var index = positions[0].i;
        if (positions.Length != 1 || index + 1 >= args.Length || !int.TryParse(args[index + 1], out var port) || port is < 1024 or > 65535)
            throw new ArgumentException("--port requires one integer between 1024 and 65535");
        if (port == OfficialPort)
            throw new ArgumentException($"--port {OfficialPort} belongs to the installed PhoneBox; the Alpha agent uses 8810 or another port");
        return new(port);
    }
}
