using PhoneBox.Agent;
using Xunit;

public sealed class EndpointTests
{
    [Fact]
    public void DefaultsAndIsolatedInstancesHaveDistinctUrlsAndMutexes()
    {
        var standard = AgentEndpoint.FromArgs([]);
        var isolated = AgentEndpoint.FromArgs(["--config", "test.json", "--port", "18765"]);
        Assert.Equal(8810, standard.Port);
        Assert.Equal(@"Local\DeskHubAlpha.Agent.8810", standard.MutexName);
        Assert.Equal("http://127.0.0.1:18765/", isolated.SettingsUrl);
        Assert.NotEqual(standard.MutexName, isolated.MutexName);
    }

    [Fact]
    public void TheAlphaSharesNeitherPortMutexNorProfileWithTheInstalledPhoneBox()
    {
        Assert.NotEqual(AgentEndpoint.OfficialPort, new AgentEndpoint().Port);
        Assert.NotEqual(@"Local\PhoneBox.Agent", new AgentEndpoint().MutexName);
        Assert.NotEqual(@"Local\PhoneBox.Agent.8765", new AgentEndpoint().MutexName);
        Assert.Equal("DeskHubAlpha", AppPaths.AppName);
        Assert.EndsWith("DeskHubAlpha", AppPaths.ConfigDir);
        Assert.EndsWith("DeskHubAlpha", AppPaths.LocalDir);
        Assert.EndsWith("DeskHubAlpha.lnk", AppPaths.StartupShortcut);
    }

    [Fact]
    public void ThePortOfTheInstalledPhoneBoxCannotBeChosen()
    {
        var error = Assert.Throws<ArgumentException>(() => AgentEndpoint.FromArgs(["--port", "8765"]));
        Assert.Contains("installed PhoneBox", error.Message);
        Assert.Equal(8766, AgentEndpoint.FromArgs(["--port", "8766"]).Port);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("65536")]
    [InlineData("not-a-port")]
    [InlineData("8765; command")]
    public void InvalidPortsAreRejected(string value) => Assert.Throws<ArgumentException>(() => AgentEndpoint.FromArgs(["--port", value]));

    [Fact]
    public void MissingAndRepeatedPortsAreRejected()
    {
        Assert.Throws<ArgumentException>(() => AgentEndpoint.FromArgs(["--port"]));
        Assert.Throws<ArgumentException>(() => AgentEndpoint.FromArgs(["--port", "18765", "--port", "18766"]));
    }

    [Fact]
    public void TheStartWithWindowsShortcutKeepsThePortAndTheProfile()
    {
        var config = Path.Combine(Path.GetTempPath(), "test folder", "config.json");
        Assert.Equal($"--port 18765 --config \"{config}\"",
            AgentEndpoint.AutostartArguments(["--config", config, "--port", "18765", "--restart"]));
        Assert.Equal($"--config \"{Path.GetFullPath("profile.json")}\"", AgentEndpoint.AutostartArguments(["--config", "profile.json"]));
        Assert.Equal("", AgentEndpoint.AutostartArguments([]));
    }

    [Fact]
    public void RestartPreservesTheConfigPathAndPortAsSeparateArguments()
    {
        var info = AppRestart.StartInfo("PhoneBoxAgent.exe", ["--config", "C:/test folder/config.json", "--port", "18765", "--restart"]);
        Assert.Equal(new[] { "--config", "C:/test folder/config.json", "--port", "18765", "--restart" }, info.ArgumentList);
        Assert.False(info.UseShellExecute);
        var hosted = AppRestart.StartInfo("dotnet", ["--port", "18765"]);
        Assert.EndsWith("PhoneBoxAgent.dll", hosted.ArgumentList[0]);
    }
}
