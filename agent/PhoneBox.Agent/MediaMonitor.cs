using Windows.Media.Control;

namespace PhoneBox.Agent;

/// <summary>Watches and controls the current Windows media session (Spotify, browsers, ...).</summary>
public sealed class MediaMonitor(ILogger<MediaMonitor> log) : BackgroundService
{
    private GlobalSystemMediaTransportControlsSessionManager? _mgr;
    private volatile MediaSnapshot? _snap;
    private readonly MediaArtworkCache _art = new();
    private readonly SemaphoreSlim _pollGate = new(1, 1);
    private GlobalSystemMediaTransportControlsSession? _observed;
    private long _revision;

    public AlbumArt? Art => _art.Current;
    public MediaSnapshot? Snapshot() => _snap;
    /// <summary>The same as Snapshot here: Windows hears about changes, it does not poll (see Unix/MediaMonitor).</summary>
    public MediaSnapshot? Peek() => _snap;

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    if (_mgr is null)
                    {
                        _mgr = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
                        _mgr.CurrentSessionChanged += SessionChanged;
                    }
                    await Poll(ct);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
                catch (Exception ex)
                {
                    log.LogDebug("media: {Msg}", ex.Message);
                    _snap = null;
                }
                await Task.Delay(1000, ct);
            }
        }
        finally
        {
            if (_mgr is not null) _mgr.CurrentSessionChanged -= SessionChanged;
            Observe(null);
            _art.Clear();
        }
    }

    private void SessionChanged(GlobalSystemMediaTransportControlsSessionManager sender, CurrentSessionChangedEventArgs args) => Interlocked.Increment(ref _revision);
    private void PropertiesChanged(GlobalSystemMediaTransportControlsSession sender, MediaPropertiesChangedEventArgs args) { Interlocked.Increment(ref _revision); PollSoon(); }
    private void InfoChanged(GlobalSystemMediaTransportControlsSession sender, PlaybackInfoChangedEventArgs args) => PollSoon();
    // The player announces a pause, a play or a new track: read it now instead of at the next 1 s tick (the phone waited up to a second more).
    private void PollSoon() => _ = Task.Run(async () => { try { await Poll(); } catch { } });
    private void Observe(GlobalSystemMediaTransportControlsSession? session)
    {
        if (ReferenceEquals(session, _observed)) return;
        if (_observed is not null) { _observed.MediaPropertiesChanged -= PropertiesChanged; _observed.PlaybackInfoChanged -= InfoChanged; }
        _observed = session;
        if (_observed is not null) { _observed.MediaPropertiesChanged += PropertiesChanged; _observed.PlaybackInfoChanged += InfoChanged; }
    }

    private async Task Poll(CancellationToken ct = default)
    {
        await _pollGate.WaitAsync(ct);
        var before = _snap;
        try { await PollCore(ct); }
        finally
        {
            _pollGate.Release();
            // a new track, a pause or a seek reaches the phone now, not at its next whole-second state
            if (StateSignal.MediaChanged(before, _snap)) StateSignal.Poke();
        }
    }

    // Keep transport and visual metadata on the same active Windows player.
    private GlobalSystemMediaTransportControlsSession? SelectSession()
    {
        if (_mgr is null) return null;
        var current = _mgr.GetCurrentSession();
        if (Playing(current)) return current;
        var active = _mgr.GetSessions().Where(Playing).ToList();
        return active.FirstOrDefault(session => session.SourceAppUserModelId == _observed?.SourceAppUserModelId)
            ?? active.FirstOrDefault()
            ?? current;
    }

    private static bool Playing(GlobalSystemMediaTransportControlsSession? session)
    {
        try { return session?.GetPlaybackInfo()?.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; }
        catch (System.Runtime.InteropServices.COMException) { return false; }
    }

    private async Task PollCore(CancellationToken ct)
    {
        var s = SelectSession();
        Observe(s);
        if (s is null) { _snap = null; _art.Clear(); return; }
        var revision = Interlocked.Read(ref _revision);

        var props = await s.TryGetMediaPropertiesAsync();
        var pb = s.GetPlaybackInfo();
        var tl = s.GetTimelineProperties();
        var playing = pb.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;

        var key = $"{s.SourceAppUserModelId}|{props.Title}|{props.Artist}";
        // Refresh after metadata events and while a new track's thumbnail is still settling.
        try
        {
            await _art.UpdateAsync(key, revision, props.Thumbnail is { } thumb ? async token =>
            {
                using var stream = await thumb.OpenReadAsync();
                if (stream.Size > 8 * 1024 * 1024) return null;
                using var ms = new MemoryStream();
                await stream.AsStreamForRead().CopyToAsync(ms, token);
                return ms.Length > 0 ? new AlbumArt(ms.ToArray(), string.IsNullOrEmpty(stream.ContentType) ? "image/png" : stream.ContentType) : null;
            } : null, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex) { log.LogDebug("cover art: {Msg}", ex.Message); }

        var sampledAt = System.Diagnostics.Stopwatch.GetTimestamp();
        var pos = tl.Position;
        if (playing && tl.LastUpdatedTime.Year > 2000)
            pos += DateTimeOffset.Now - tl.LastUpdatedTime;
        var dur = tl.EndTime - tl.StartTime;
        if (dur > TimeSpan.Zero && pos > dur) pos = dur;
        if (pos < TimeSpan.Zero) pos = TimeSpan.Zero;

        var app = MediaAppName.Friendly(s.SourceAppUserModelId);
        var estimated = false;   // a player whose session publishes no length stays without one (the phone shows a read-only bar)

        _snap = new MediaSnapshot(
            App: app,
            Title: props.Title ?? "",
            Artist: props.Artist ?? "",
            Album: props.AlbumTitle ?? "",
            Playing: playing,
            PosMs: (long)pos.TotalMilliseconds,
            DurMs: (long)Math.Max(0, dur.TotalMilliseconds),
            ArtId: Art is null ? 0 : _art.Id,
            CanSeek: !estimated && pb.Controls.IsPlaybackPositionEnabled) { SampledAt = sampledAt, Estimated = estimated };
    }

    public async Task<bool> Control(string action, long? ms)
    {
        var s = SelectSession();
        if (s is null)
        {
            // No session: send the media key instead (wakes up Spotify, for example).
            if (action == "playpause") { Keys.Tap(Keys.VK_MEDIA_PLAY_PAUSE); return true; }
            return false;
        }
        var ok = action switch
        {
            "playpause" => await s.TryTogglePlayPauseAsync(),
            "next" => await s.TrySkipNextAsync(),
            "prev" => await s.TrySkipPreviousAsync(),
            "seek" when ms is { } m => await s.TryChangePlaybackPositionAsync(TimeSpan.FromMilliseconds(m).Ticks),
            _ => false,
        };
        // The player takes a few milliseconds to publish what the command did; read it again until it shows, so the answer (and the phone's next
        // read) carries the new state instead of the old one.
        var before = _snap;
        try { await Poll(); } catch { }
        foreach (var wait in new[] { 80, 160, 300, 500 })
        {
            if (!ok || _snap is null || before is null || !SameFace(before, _snap, action)) break;
            await Task.Delay(wait);
            try { await Poll(); } catch { }
        }
        return ok;
    }

    private static bool SameFace(MediaSnapshot a, MediaSnapshot b, string action) => action switch
    {
        "playpause" => a.Playing == b.Playing,
        "next" or "prev" => a.Title == b.Title && a.Artist == b.Artist,
        "seek" => a.PosMs == b.PosMs,
        _ => false,
    };

    public async Task<bool> PauseAsync()
    {
        var s = SelectSession();
        if (s is null || s.GetPlaybackInfo().PlaybackStatus != GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
            return false;
        var ok = await s.TryPauseAsync();
        try { await Poll(); } catch { }
        return ok;
    }
}
