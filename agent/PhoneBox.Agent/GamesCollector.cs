using System.Diagnostics;
using System.Security.Cryptography;

namespace PhoneBox.Agent;

/// <summary>
/// Keeps the frame collector (PhoneBoxGamesTab, a separate MIT program that listens to Windows' own present events, ETW, and touches no game) running
/// while the agent runs, so any game (Steam or not) shows up in Gaming without anyone starting it by hand. It lives in a <c>collector</c> folder next to
/// the agent and only starts if both files are byte-for-byte the build that was checked (pinned SHA-256); a file named <c>collector\disabled</c>
/// turns it off. It ends with the agent, however the agent exits.
/// </summary>
public sealed class GamesCollector(AgentEndpoint endpoint, ILogger<GamesCollector> log) : BackgroundService
{
    internal const string ExeSha256 = "ebec86da0f776e963a022cd30207ad92192a2ee4fff7c8214c712cc9159ae1af", DllSha256 = "02a0cb8d8e97746aea3e7616664ab8d36a18f10a501551b045791be11a0beb94";
    private Process? _mine;

    internal enum Verdict { Start, AlreadyRunning, Missing, Disabled, Tampered }

    internal static Verdict Decide(string folder, bool running, Func<string, string?> sha256)
    {
        var exe = Path.Combine(folder, "PhoneBoxGamesTab.exe");
        if (File.Exists(Path.Combine(folder, "disabled"))) return Verdict.Disabled;
        if (!File.Exists(exe) || !File.Exists(Path.Combine(folder, "PhoneBoxGamesTab.dll"))) return Verdict.Missing;
        if (running) return Verdict.AlreadyRunning;
        return string.Equals(sha256(exe), ExeSha256, StringComparison.OrdinalIgnoreCase) && string.Equals(sha256(Path.Combine(folder, "PhoneBoxGamesTab.dll")), DllSha256, StringComparison.OrdinalIgnoreCase)
            ? Verdict.Start : Verdict.Tampered;
    }

    private static string? Hash(string path)
    {
        try { using var f = File.OpenRead(path); return Convert.ToHexString(SHA256.HashData(f)); }
        catch { return null; }
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        if (!OperatingSystem.IsWindows()) return;
        var folder = Path.Combine(AppContext.BaseDirectory, "collector");
        Verdict? last = null;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var verdict = Decide(folder, Process.GetProcessesByName("PhoneBoxGamesTab").Length > 0, Hash);
                if (verdict != last) { log.LogInformation("games collector: {Verdict}", verdict); last = verdict; }
                if (verdict == Verdict.Start) Start(folder);
            }
            catch (Exception ex) { log.LogDebug("games collector: {Msg}", ex.Message); }
            try { await Task.Delay(TimeSpan.FromSeconds(20), ct); } catch (OperationCanceledException) { break; }
        }
    }

    private void Start(string folder)
    {
        var info = new ProcessStartInfo(Path.Combine(folder, "PhoneBoxGamesTab.exe")) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = folder };
        info.ArgumentList.Add("--port");
        info.ArgumentList.Add(endpoint.Port.ToString());
        _mine = Process.Start(info);
        if (_mine is not null && OperatingSystem.IsWindows()) JobObject.Track(_mine);   // ends with the agent even if the agent is killed
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        await base.StopAsync(cancellationToken);
        try
        {
            if (_mine is { HasExited: false } p)
            {
                p.Kill(entireProcessTree: true);
                // a clean stop also ends the collector's own ETW session (a killed process leaves it behind)
                using var logman = Process.Start(new ProcessStartInfo("logman", $"stop \"PhoneBoxGamesTab-{Environment.UserName}\" -ets") { UseShellExecute = false, CreateNoWindow = true });
                logman?.WaitForExit(4000);
            }
        }
        catch { }
    }
}
