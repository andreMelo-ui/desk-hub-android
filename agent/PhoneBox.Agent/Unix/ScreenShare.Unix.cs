namespace PhoneBox.Agent;

/// <summary>The Windows agent shows a browser window on the phone; elsewhere there is nothing to capture.</summary>
public sealed partial class ScreenShare
{
    public string LastNote => "not available on this platform";
    public Frame? Capture(string? app, int maxWidth, int quality, string mode = "video", string? hint = null) => null;
}
