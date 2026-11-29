#Requires -Version 7.4
<#
Para o agente Alpha de forma LIMPA: POST /api/quit. Ao encerrar, o agente tira do aparelho a própria regra "adb reverse tcp:<porta>".
Por quê: matar o processo deixa a regra no aparelho, e o servidor ADB compartilhado pode travar (visto em 26/11/2026 com o J7:
todo comando adb expirava até o servidor ser reiniciado). Este script NUNCA reinicia o servidor ADB nem usa --remove-all; só observa.
  -Adb     : caminho do adb.exe (usado apenas para conferir; todo comando adb tem timeout)
  -Serial  : serial do aparelho, para conferir que a regra do lab saiu
  -Force   : se o agente não sair sozinho, remove ANTES a regra do lab (só tcp:<porta>) e só então encerra o processo
#>
param(
    [Parameter(Mandatory)][string]$Adb,
    [string]$Serial,
    [ValidateRange(1024,65535)][int]$Port = 8810,
    [ValidateRange(5,120)][int]$TimeoutSec = 30,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
if ($Port -eq 8765) { throw 'A porta 8765 é do PhoneBox oficial: este script não mexe nela.' }
$adbExe = (Get-Command $Adb).Source
function Invoke-AdbTimed([string[]]$A, [int]$Ms = 8000) {
    $psi = [Diagnostics.ProcessStartInfo]::new($adbExe); foreach ($x in $A) { $psi.ArgumentList.Add($x) }
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $p = [Diagnostics.Process]::Start($psi); $so = $p.StandardOutput.ReadToEndAsync(); $se = $p.StandardError.ReadToEndAsync()
    if ($p.WaitForExit($Ms)) { [pscustomobject]@{ timedOut = $false; exit = $p.ExitCode; text = (($so.Result + $se.Result).Trim()) } }
    else { $p.Kill(); [pscustomobject]@{ timedOut = $true; exit = $null; text = '' } }
}
function Get-LabAgents {
    @(Get-CimInstance Win32_Process -Filter "Name='PhoneBoxAgent.exe' OR Name='dotnet.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match "--port ${Port}(\s|$)" -and $_.CommandLine -match 'PhoneBoxAgent' })
}
$agents = Get-LabAgents
if ($agents.Count -eq 0) { "Nenhum agente Alpha na porta $Port." }
else {
    "Parada limpa do agente (PID $(($agents.ProcessId) -join ',')) via POST /api/quit..."
    try { $null = Invoke-WebRequest "http://127.0.0.1:${Port}/api/quit" -Method Post -TimeoutSec 5 -SkipHttpErrorCheck } catch { Write-Warning "A rota /api/quit não respondeu: $($_.Exception.Message)" }
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline -and (Get-LabAgents).Count -gt 0) { Start-Sleep -Milliseconds 500 }
    $left = Get-LabAgents
    if ($left.Count -gt 0) {
        if (-not $Force) { throw "O agente (PID $(($left.ProcessId) -join ',')) não encerrou em ${TimeoutSec}s. Ele NÃO foi morto com a regra no aparelho. Reexecute com -Force (remove antes a regra do lab) ou encerre-o pela bandeja." }
        if (-not $Serial) { throw '-Force exige -Serial: a regra do lab precisa sair do aparelho antes de encerrar o processo.' }
        $rm = Invoke-AdbTimed @('-s', $Serial, 'reverse', '--remove', "tcp:$Port") 8000
        if ($rm.timedOut) { throw 'O adb não respondeu ao remover a regra: o agente NÃO foi encerrado (o servidor ADB parece travado; não será reiniciado por este script).' }
        foreach ($a in $left) { Stop-Process -Id $a.ProcessId -Force }
        "Agente encerrado depois de remover a regra do lab."
    } else { "Agente encerrou sozinho." }
}
# conferência final (somente leitura, com timeout)
$d = Invoke-AdbTimed @('devices', '-l') 8000
if ($d.timedOut) { Write-Warning 'O servidor ADB NÃO respondeu a "devices" em 8 s. Este script não o reinicia: avalie com o usuário.'; exit 2 }
"adb responde: $(($d.text -split "`r?`n" | Select-Object -Skip 1) -join ' | ')"
if ($Serial) {
    $l = Invoke-AdbTimed @('-s', $Serial, 'reverse', '--list') 8000
    if ($l.timedOut) { Write-Warning 'reverse --list expirou.'; exit 2 }
    if ($l.text -match "tcp:$Port\b") { Write-Warning "A regra tcp:$Port ainda está no aparelho: $($l.text)"; exit 3 }
    "Regras de reverse restantes no aparelho: '$($l.text)' (nenhuma do lab)."
}
