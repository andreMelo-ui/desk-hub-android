#Requires -Version 7.0
<#
Troca os fundos animados da tela de repouso do Desk Hub Alpha no celular (sem reinstalar o app).

  pwsh desk-hub\trocar-wallpaper.ps1 -Adicionar "C:\caminho\meu-wallpaper.mp4" [-Nome meu-fundo]
  pwsh desk-hub\trocar-wallpaper.ps1 -Listar
  pwsh desk-hub\trocar-wallpaper.ps1 -Remover meu-fundo

O vídeo (mp4, webm, mov, gif... qualquer coisa que o ffmpeg abra) é convertido para H.264 720p, 30 fps, sem áudio, e copiado para
a pasta do app lab no celular (Android/data/<pacote>/files/wallpapers). Depois escolha o fundo em Ajustes > Modo repouso.
Tudo roda com prazo; não reinicia o servidor ADB e não toca no PhoneBox oficial.
#>
param(
    [string]$Adicionar,
    [string]$Nome,
    [switch]$Listar,
    [string]$Remover,
    [Parameter(Mandatory)][string]$Adb,    # caminho do adb.exe (platform-tools)
    [Parameter(Mandatory)][string]$Serial,  # número de série do aparelho (adb devices)
    [string]$Pacote = 'net.oxog.phonebox.deskpanel.lab'
)
$ErrorActionPreference = 'Stop'
$pasta = "/sdcard/Android/data/$Pacote/files/wallpapers"
function Invoke-AdbTimed([string[]]$A, [int]$Sec = 60) {
    $psi = [Diagnostics.ProcessStartInfo]::new($Adb); foreach ($x in $A) { $psi.ArgumentList.Add($x) }
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $p = [Diagnostics.Process]::Start($psi); $so = $p.StandardOutput.ReadToEndAsync(); $se = $p.StandardError.ReadToEndAsync()
    if ($p.WaitForExit($Sec * 1000)) { ($so.Result + $se.Result).Trim() } else { try { $p.Kill() } catch { }; throw "adb expirou: $($A -join ' ')" }
}
if ($Listar) { Invoke-AdbTimed @('-s', $Serial, 'shell', 'ls', '-l', $pasta); return }
if ($Remover) {
    if ($Remover -notmatch '^[a-z0-9][a-z0-9-]{0,39}$') { throw 'nome inválido (use letras minúsculas, números e hífen)' }
    Invoke-AdbTimed @('-s', $Serial, 'shell', 'rm', "$pasta/$Remover.mp4"); "removido: $Remover"; return
}
if (-not $Adicionar) { Get-Help $PSCommandPath | Out-String; return }
if (-not (Test-Path $Adicionar)) { throw "arquivo não encontrado: $Adicionar" }
$ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue)?.Source
if (-not $ffmpeg) { $ffmpeg = (Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue | Select-Object -First 1).FullName }
if (-not $ffmpeg) { throw 'ffmpeg não encontrado' }
if (-not $Nome) { $Nome = [IO.Path]::GetFileNameWithoutExtension($Adicionar) }
$Nome = ($Nome.ToLower() -replace '[^a-z0-9]+', '-').Trim('-'); if ($Nome.Length -gt 40) { $Nome = $Nome.Substring(0, 40).Trim('-') }
if ($Nome -notmatch '^[a-z0-9][a-z0-9-]{0,39}$') { throw 'não consegui montar um nome válido; use -Nome' }
$tmp = Join-Path ([IO.Path]::GetTempPath()) "$Nome.mp4"
& $ffmpeg -v error -y -i $Adicionar -an -vf 'scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:720,fps=30' -c:v libx264 -profile:v main -level 4.0 -preset medium -crf 26 -maxrate 3M -bufsize 6M -pix_fmt yuv420p -movflags +faststart $tmp
if ($LASTEXITCODE -ne 0) { throw 'ffmpeg falhou' }
"convertido: {0:N1} MB" -f ((Get-Item $tmp).Length / 1MB)
Invoke-AdbTimed @('-s', $Serial, 'shell', 'mkdir', '-p', $pasta) | Out-Null
Invoke-AdbTimed @('-s', $Serial, 'push', $tmp, "$pasta/$Nome.mp4") 120
Remove-Item $tmp -Force
"pronto: abra Ajustes > Modo repouso e escolha '$Nome'."
