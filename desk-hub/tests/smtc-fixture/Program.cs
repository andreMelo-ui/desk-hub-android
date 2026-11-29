// Sessão de mídia SINTÉTICA e SILENCIOSA (SMTC do Windows) para testar a seleção de sessão do agente Alpha.
// Sem áudio, sem navegador, sem rede. Uso: DeskHubSmtcFixture <id> <título> <artista> <cor #RRGGBB>
// Comandos (stdin, um por linha): play | pause | stop | title <texto> | quit
// Saída (stdout): READY, e a cada comando de mídia recebido por esta sessão: "BUTTON <Botão>" seguido de "STATUS <estado>".
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using Windows.Media;
using Windows.Media.Playback;
using Windows.Storage;
using Windows.Storage.Streams;

internal static class Program
{
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

    private static async Task<int> Main(string[] args)
    {
        var id = args.ElementAtOrDefault(0) ?? "F1";
        var title = args.ElementAtOrDefault(1) ?? "DeskHub Fixture";
        var artist = args.ElementAtOrDefault(2) ?? "Alpha Test";
        var color = ColorTranslator.FromHtml(args.ElementAtOrDefault(3) ?? "#d0021b");
        var logPath = args.ElementAtOrDefault(4);     // opcional: espelha a saída em um arquivo (o harness lê daqui)
        void Say(string text) { Console.WriteLine(text); if (logPath is not null) File.AppendAllText(logPath, text + "\n"); }
        // identidade própria no SMTC: o agente enxerga uma "app" distinta por fixture
        SetCurrentProcessExplicitAppUserModelID("DeskHub.SmtcFixture." + id);

        var coverPath = Path.Combine(Path.GetTempPath(), $"deskhub-smtc-{id}.png");
        using (var bitmap = new Bitmap(160, 160))
        {
            using var g = Graphics.FromImage(bitmap);
            g.Clear(color);
            bitmap.Save(coverPath, ImageFormat.Png);
        }

        var player = new MediaPlayer();
        player.CommandManager.IsEnabled = false;      // quem publica o estado somos nós
        var smtc = player.SystemMediaTransportControls;
        smtc.IsEnabled = true;
        smtc.IsPlayEnabled = true; smtc.IsPauseEnabled = true; smtc.IsStopEnabled = true;
        smtc.IsNextEnabled = true; smtc.IsPreviousEnabled = true;
        smtc.ButtonPressed += (_, e) =>
        {
            Say("BUTTON " + e.Button);
            smtc.PlaybackStatus = e.Button switch
            {
                SystemMediaTransportControlsButton.Play => MediaPlaybackStatus.Playing,
                SystemMediaTransportControlsButton.Pause => MediaPlaybackStatus.Paused,
                SystemMediaTransportControlsButton.Stop => MediaPlaybackStatus.Stopped,
                _ => smtc.PlaybackStatus,
            };
            Say("STATUS " + smtc.PlaybackStatus);
        };

        void Publish()
        {
            var updater = smtc.DisplayUpdater;
            updater.Type = MediaPlaybackType.Music;
            updater.MusicProperties.Title = title;
            updater.MusicProperties.Artist = artist;
            updater.MusicProperties.AlbumTitle = "Alpha";
            updater.Update();
        }

        var file = await StorageFile.GetFileFromPathAsync(coverPath);
        smtc.DisplayUpdater.Thumbnail = RandomAccessStreamReference.CreateFromFile(file);
        Publish();
        smtc.UpdateTimelineProperties(new SystemMediaTransportControlsTimelineProperties
        {
            StartTime = TimeSpan.Zero, MinSeekTime = TimeSpan.Zero, Position = TimeSpan.FromSeconds(42),
            MaxSeekTime = TimeSpan.FromMinutes(3), EndTime = TimeSpan.FromMinutes(3),
        });
        smtc.PlaybackStatus = MediaPlaybackStatus.Paused;
        Say("READY");

        string? line;
        while ((line = Console.ReadLine()) is not null)
        {
            var command = line.Trim();
            if (command == "quit") break;
            switch (command.Split(' ', 2)[0])
            {
                case "play": smtc.PlaybackStatus = MediaPlaybackStatus.Playing; break;
                case "pause": smtc.PlaybackStatus = MediaPlaybackStatus.Paused; break;
                case "stop": smtc.PlaybackStatus = MediaPlaybackStatus.Stopped; break;
                case "title": title = command.Length > 6 ? command[6..] : title; Publish(); break;
            }
            Say("STATUS " + smtc.PlaybackStatus);
        }
        smtc.IsEnabled = false;
        player.Dispose();
        return 0;
    }
}
