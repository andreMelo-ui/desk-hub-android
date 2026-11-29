#Requires -Version 7.4
<#
Seleção de sessão de mídia do agente Alpha contra sessões SMTC SINTÉTICAS e SILENCIOSAS (fixture), com a sessão real do navegador
(se houver) ao fundo. Sobe um agente ISOLADO (porta de teste, adb de mentira). Confere:
  * a sessão exposta em /api/media é a que está tocando (e não uma pausada que o Windows considere "atual");
  * a capa (/api/art), o título e o artista vêm da MESMA sessão;
  * os comandos de mídia (/api/media/<ação>) chegam à sessão exposta e a nenhuma outra.
  -AgentDir : pasta com PhoneBoxAgent.exe     -FixtureExe : DeskHubSmtcFixture.exe     -OutDir : pasta NOVA
Nenhum áudio é produzido; nenhum aparelho, o PhoneBox oficial ou o agente de bancada é tocado.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AgentDir,
    [Parameter(Mandatory)][string]$FixtureExe,
    [Parameter(Mandatory)][string]$OutDir,
    [string]$Label = 'agente',
    [ValidateRange(1024,65535)][int]$Port = 8817
)
$ErrorActionPreference = 'Stop'
if ($Port -in 8765, 8810) { throw "A porta $Port pertence ao PhoneBox oficial (8765) ou ao agente de bancada (8810)." }
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { throw "A porta $Port já está em uso." }
$exe = Join-Path $AgentDir 'PhoneBoxAgent.exe'
if (!(Test-Path -LiteralPath $exe)) { throw "PhoneBoxAgent.exe não encontrado em '$AgentDir'." }
if (!(Test-Path -LiteralPath $FixtureExe)) { throw "Fixture não encontrada: '$FixtureExe'." }
if (Test-Path -LiteralPath $OutDir) { throw "Escolha uma pasta de saída nova: '$OutDir'." }
$work = Join-Path $OutDir 'work'; New-Item -ItemType Directory -Path $work -Force | Out-Null

$stub = Join-Path $work 'adb.cmd'
@'
@echo off
>> "%~dp0adb-calls.log" echo %*
if "%~1"=="devices" (echo List of devices attached& echo.& exit /b 0)
exit /b 1
'@ | Set-Content -LiteralPath $stub -Encoding ascii
$cfg0 = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\lab-config.json') | ConvertFrom-Json
$cfg0 | Add-Member -Force -NotePropertyName adbPath -NotePropertyValue $stub
$cfg0 | Add-Member -Force -NotePropertyName deviceSerial -NotePropertyValue 'deskhub-alpha-sem-aparelho'
$cfgPath = Join-Path $work 'config.json'
$cfg0 | ConvertTo-Json -Depth 32 | Set-Content -LiteralPath $cfgPath -Encoding utf8

$checks = [System.Collections.Generic.List[object]]::new()
$timeline = [System.Collections.Generic.List[object]]::new()
function Add-Check([string]$name, [bool]$pass, $detail = '', [switch]$Info) { $checks.Add([pscustomobject]@{ name = $name; pass = $pass; info = [bool]$Info; detail = "$detail" }) }
$base = "http://127.0.0.1:$Port"
function Get-Media { try { (Invoke-RestMethod "$base/api/media" -TimeoutSec 5).media } catch { $null } }
function Wait-Media([scriptblock]$Predicate, [int]$Seconds = 7) {
    $end = (Get-Date).AddSeconds($Seconds); $m = $null
    do { $m = Get-Media; if (& $Predicate $m) { return $m }; Start-Sleep -Milliseconds 400 } while ((Get-Date) -lt $end)
    $m
}
function Get-ArtSha { try { $r = Invoke-WebRequest "$base/api/art" -TimeoutSec 5 -SkipHttpErrorCheck; if ($r.StatusCode -eq 200) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($r.RawContentStream.ToArray())).ToLower() } else { "http-$($r.StatusCode)" } } catch { 'erro' } }
function Brief($m) { if ($m) { "{0} | {1} | app={2} | playing={3}" -f $m.title, $m.artist, $m.app, $m.playing } else { '(nenhuma sessão)' } }
function Note([string]$scenario, $m) { $timeline.Add([ordered]@{ at = (Get-Date).ToString('o'); scenario = $scenario; media = $m }) }
function Start-Fixture([string]$id, [string]$title, [string]$artist, [string]$color) {
    $log = Join-Path $work "fixture-$id.log"
    $psi = [Diagnostics.ProcessStartInfo]::new($FixtureExe)
    foreach ($a in @($id, $title, $artist, $color, $log)) { $psi.ArgumentList.Add($a) }
    $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $p = [Diagnostics.Process]::Start($psi)
    for ($i = 0; $i -lt 60; $i++) { if ((Test-Path $log) -and (Select-String -Path $log -Pattern '^READY' -Quiet)) { break }; Start-Sleep -Milliseconds 250 }
    [pscustomobject]@{ id = $id; proc = $p; log = $log; title = $title; cover = (Join-Path ([IO.Path]::GetTempPath()) "deskhub-smtc-$id.png") }
}
function Send-Fixture($f, [string]$cmd) { $f.proc.StandardInput.WriteLine($cmd); $f.proc.StandardInput.Flush() }
function Get-Buttons($f) { if (Test-Path $f.log) { @(Select-String -Path $f.log -Pattern '^BUTTON (\w+)' | ForEach-Object { $_.Matches[0].Groups[1].Value }) } else { @() } }
function Post-Media([string]$action) { try { (Invoke-WebRequest "$base/api/media/$action" -Method Post -TimeoutSec 8 -SkipHttpErrorCheck).StatusCode } catch { -1 } }

$agent = Start-Process -FilePath $exe -ArgumentList @('--port', $Port, '--config', $cfgPath) -PassThru -WindowStyle Hidden -WorkingDirectory $work
$f1 = $null; $f2 = $null
try {
    $ready = $false
    for ($i = 0; $i -lt 90 -and !$agent.HasExited; $i++) { try { if ((Invoke-WebRequest "$base/api/info" -TimeoutSec 2 -SkipHttpErrorCheck).StatusCode -eq 200) { $ready = $true; break } } catch { }; Start-Sleep -Milliseconds 500 }
    Add-Check 'agente-iniciou' $ready "pid=$($agent.Id) porta=$Port"
    if ($ready) {
        $m0 = Wait-Media { param($m) $true } 3
        Note 'baseline (sem fixtures)' $m0
        Add-Check 'baseline: sessão real ao fundo (informativo)' $true (Brief $m0) -Info

        $f1 = Start-Fixture 'F1' 'Fixture Um' 'Artista Um' '#d0021b'
        $f2 = Start-Fixture 'F2' 'Fixture Dois' 'Artista Dois' '#1b4fd0'
        Add-Check 'fixtures SMTC iniciadas' ((Select-String -Path $f1.log -Pattern '^READY' -Quiet) -and (Select-String -Path $f2.log -Pattern '^READY' -Quiet)) "F1 pid=$($f1.proc.Id) F2 pid=$($f2.proc.Id)"
        $sha1 = if (Test-Path $f1.cover) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([IO.File]::ReadAllBytes($f1.cover))).ToLower() }
        $sha2 = if (Test-Path $f2.cover) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([IO.File]::ReadAllBytes($f2.cover))).ToLower() }

        # S1: F1 pausada, F2 tocando -> F2
        Send-Fixture $f1 'pause'; Send-Fixture $f2 'play'
        $m = Wait-Media { param($m) $m -and $m.title -eq 'Fixture Dois' -and $m.playing -eq $true }
        Note 'S1 F1 pausada, F2 tocando' $m
        Add-Check 'S1: expõe a sessão que toca (F2), com título e artista dela' ($m -and $m.title -eq 'Fixture Dois' -and $m.artist -eq 'Artista Dois' -and $m.playing -eq $true) (Brief $m)
        $art = Get-ArtSha
        Add-Check 'S1: a capa é a da sessão exposta (F2)' ($art -eq $sha2) "art=$($art.Substring(0, [Math]::Min(12, $art.Length))) F2=$($sha2.Substring(0,12)) F1=$($sha1.Substring(0,12))"
        $b1 = (Get-Buttons $f1).Count; $b2 = (Get-Buttons $f2).Count
        $st = Post-Media 'playpause'; Start-Sleep -Milliseconds 1500
        $d1 = (Get-Buttons $f1).Count - $b1; $d2 = (Get-Buttons $f2).Count - $b2
        Add-Check 'S1: playpause chega à sessão exposta (F2) e a nenhuma outra' ($st -eq 200 -and $d2 -ge 1 -and $d1 -eq 0) "status=$st botoesF2=+$d2 ($(((Get-Buttons $f2) | Select-Object -Last 2) -join ',')) botoesF1=+$d1"
        Note 'S1 após playpause' (Get-Media)

        # S2: as duas pausadas (informativo: o agente cai na sessão "atual" do Windows)
        Send-Fixture $f1 'pause'; Send-Fixture $f2 'pause'; Start-Sleep -Seconds 3
        $m = Get-Media; Note 'S2 ambas pausadas' $m
        Add-Check 'S2: ambas pausadas -> usa a sessão atual do Windows (informativo)' $true (Brief $m) -Info

        # S3: F1 tocando, F2 pausada -> F1; next chega a F1
        Send-Fixture $f1 'play'; Send-Fixture $f2 'pause'
        $m = Wait-Media { param($m) $m -and $m.title -eq 'Fixture Um' -and $m.playing -eq $true }
        Note 'S3 F1 tocando, F2 pausada' $m
        Add-Check 'S3: expõe a sessão que toca (F1)' ($m -and $m.title -eq 'Fixture Um' -and $m.artist -eq 'Artista Um' -and $m.playing -eq $true) (Brief $m)
        $art = Get-ArtSha
        Add-Check 'S3: a capa é a da sessão exposta (F1)' ($art -eq $sha1) "art=$($art.Substring(0, [Math]::Min(12, $art.Length))) F1=$($sha1.Substring(0,12))"
        $b1 = (Get-Buttons $f1).Count; $b2 = (Get-Buttons $f2).Count
        $st = Post-Media 'next'; Start-Sleep -Milliseconds 1500
        $d1 = (Get-Buttons $f1).Count - $b1; $d2 = (Get-Buttons $f2).Count - $b2
        Add-Check 'S3: next chega à sessão exposta (F1) e a nenhuma outra' ($st -eq 200 -and $d1 -ge 1 -and $d2 -eq 0 -and ((Get-Buttons $f1) | Select-Object -Last 1) -eq 'Next') "status=$st botoesF1=+$d1 ($(((Get-Buttons $f1) | Select-Object -Last 1))) botoesF2=+$d2"

        # S4: as duas tocando -> permanece em F1; F1 pausa -> troca para F2
        Send-Fixture $f2 'play'; Start-Sleep -Seconds 3
        $m = Get-Media; Note 'S4 ambas tocando' $m
        Add-Check 'S4: com as duas tocando, não pula de sessão (permanece em F1)' ($m -and $m.title -eq 'Fixture Um' -and $m.playing -eq $true) (Brief $m)
        Send-Fixture $f1 'pause'
        $m = Wait-Media { param($m) $m -and $m.title -eq 'Fixture Dois' -and $m.playing -eq $true }
        Note 'S4 F1 pausa' $m
        Add-Check 'S4: F1 pausa -> passa para a que ainda toca (F2)' ($m -and $m.title -eq 'Fixture Dois' -and $m.playing -eq $true) (Brief $m)

        # S5: troca de título numa sessão tocando é refletida
        Send-Fixture $f2 'title Fixture Dois (nova faixa)'
        $m = Wait-Media { param($m) $m -and $m.title -like 'Fixture Dois (nova faixa)' }
        Add-Check 'S5: mudança de metadados da sessão exposta é refletida' ($m -and $m.title -eq 'Fixture Dois (nova faixa)') (Brief $m)

        # S6: fixtures encerradas -> não sobra sessão sintética exposta
        Send-Fixture $f1 'quit'; Send-Fixture $f2 'quit'
        foreach ($f in $f1, $f2) { if (!$f.proc.WaitForExit(8000)) { $f.proc.Kill() } }
        $m = Wait-Media { param($m) -not $m -or $m.title -notlike 'Fixture*' } 8
        Note 'S6 fixtures encerradas' $m
        Add-Check 'S6: sem fixtures, nenhuma sessão sintética continua exposta' (-not $m -or $m.title -notlike 'Fixture*') (Brief $m)
    }
} finally {
    foreach ($f in $f1, $f2) { if ($f -and !$f.proc.HasExited) { try { $f.proc.Kill() } catch { } } }
    if (!$agent.HasExited) {
        try { $null = Invoke-WebRequest "$base/api/quit" -Method Post -TimeoutSec 5 -SkipHttpErrorCheck } catch { }
        if (!$agent.WaitForExit(20000)) { Stop-Process -Id $agent.Id -Force; $null = $agent.WaitForExit(10000) }
    }
}
$report = [ordered]@{ label = $Label; agentDir = $AgentDir; port = $Port; dllSha256 = (Get-FileHash -Algorithm SHA256 (Join-Path $AgentDir 'PhoneBoxAgent.dll')).Hash.ToLower(); at = (Get-Date).ToString('o')
    passed = @($checks | Where-Object { !$_.info -and $_.pass }).Count; failed = @($checks | Where-Object { !$_.info -and !$_.pass }).Count; checks = $checks; timeline = $timeline }
$report | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $OutDir 'media-switch.json') -Encoding utf8
foreach ($c in $checks) { '{0} {1}{2}' -f $(if ($c.info) { 'INFO' } elseif ($c.pass) { 'OK  ' } else { 'FAIL' }), $c.name, $(if ($c.detail) { " -- $($c.detail)" } else { '' }) }
"RESULTADO ($Label): passou=$($report.passed) falhou=$($report.failed)"
if ($report.failed -gt 0) { exit 1 }
