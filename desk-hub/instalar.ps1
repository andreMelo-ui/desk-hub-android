#Requires -Version 7.0
<#
Desk Hub Android: instalador para Windows 11.

Confere o PC e o celular, baixa os pacotes da versão mais recente no GitHub (conferindo o SHA-256 de cada um), instala o app no celular por USB,
extrai e inicia o agente no PC. Cada passo escreve o que faz. O que muda o sistema (instalar o .NET, baixar o adb, criar a tarefa de início com o
Windows) pede a sua confirmação; -Sim responde "sim" a tudo. Nunca reinicia o servidor ADB, nunca mexe no firewall e nunca usa a porta do PhoneBox oficial (8765).

Antes de rodar: no celular, ative a Depuração USB e conecte o cabo (veja INSTALAR-COM-IA.md ou o README).

Exemplos:
  pwsh -File desk-hub\instalar.ps1 -SoVerificar            # só confere requisitos e baixa/confere os pacotes; não instala nada
  pwsh -File desk-hub\instalar.ps1                          # instalação completa
  pwsh -File desk-hub\instalar.ps1 -Serial 1234567890ABCDEF -IniciarComOWindows
#>
param(
    [string]$Repo = 'andreMelo-ui/desk-hub-android',
    [string]$Versao = 'latest',
    [string]$Pasta = (Join-Path $env:LOCALAPPDATA 'DeskHub'),
    [string]$Adb,
    [string]$Serial,
    [int]$Porta = 8810,
    [switch]$BaixarAdb,
    [switch]$IniciarComOWindows,
    [switch]$Sim,
    [switch]$SoVerificar
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Pacote = 'net.oxog.phonebox.deskpanel.lab'
$Atividade = 'net.oxog.phonebox.deskpanel.MainActivity'

function Passo([string]$n, [string]$texto) { Write-Host "`n[$n] $texto" -ForegroundColor Cyan }
function Ok([string]$texto) { Write-Host "    ok: $texto" -ForegroundColor Green }
function Aviso([string]$texto) { Write-Host "    atenção: $texto" -ForegroundColor Yellow }
function Parar([string]$texto) { Write-Host "`n    PARADO: $texto`n" -ForegroundColor Red; exit 1 }
function Confirmar([string]$pergunta) {
    if ($Sim) { Write-Host "    $pergunta -> sim (-Sim)"; return $true }
    return ((Read-Host "    $pergunta [s/N]") -match '^(s|sim|y|yes)$')
}

# adb sempre com prazo: um servidor ADB sem resposta não pode travar o instalador (e ele NÃO é reiniciado aqui)
function Invoke-Adb([string[]]$Argumentos, [int]$Segundos = 30) {
    $psi = [Diagnostics.ProcessStartInfo]::new($script:AdbExe)
    foreach ($a in $Argumentos) { $psi.ArgumentList.Add($a) }
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $p = [Diagnostics.Process]::Start($psi)
    $so = $p.StandardOutput.ReadToEndAsync(); $se = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($Segundos * 1000)) { try { $p.Kill() } catch { }; return [pscustomobject]@{ TimedOut = $true; Exit = $null; Text = '' } }
    $p.WaitForExit()
    [pscustomobject]@{ TimedOut = $false; Exit = $p.ExitCode; Text = (($so.Result + "`n" + $se.Result).Trim()) }
}

if ($Repo -like '__*') { Parar 'Este instalador veio sem o nome do repositório. Rode com -Repo <dono>/<repositório>.' }
if (-not $IsWindows) { Parar 'O agente do Desk Hub roda no Windows (testado no Windows 11).' }
New-Item -ItemType Directory -Force -Path $Pasta | Out-Null
Write-Host "Desk Hub Android: instalação em '$Pasta' (repositório $Repo, versão $Versao)"

# ---------------------------------------------------------------- 1) .NET
Passo '1/7' 'Conferindo o .NET 10 (o agente precisa do runtime, ele não vem embutido)'
function Tem-Runtime([string]$nome) { $dotnet = Get-Command dotnet -ErrorAction SilentlyContinue; $dotnet -and ((& dotnet --list-runtimes 2>$null) -match "^$([regex]::Escape($nome)) 10\.") }
$faltam = @(@('Microsoft.NETCore.App', 'Microsoft.DotNet.DesktopRuntime.10'), @('Microsoft.AspNetCore.App', 'Microsoft.DotNet.AspNetCore.10'), @('Microsoft.WindowsDesktop.App', 'Microsoft.DotNet.DesktopRuntime.10') |
    Where-Object { -not (Tem-Runtime $_[0]) } | ForEach-Object { $_[1] } | Select-Object -Unique)
if ($faltam.Count -eq 0) { Ok '.NET 10 (Core, ASP.NET Core e Desktop) encontrado' }
else {
    Aviso "Faltam: $($faltam -join ', ') (instalação oficial da Microsoft pelo winget)"
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Parar 'O winget não foi encontrado. Instale o .NET 10 Desktop Runtime e o ASP.NET Core Runtime em https://dotnet.microsoft.com/download/dotnet/10.0 e rode de novo.' }
    if (-not (Confirmar "Instalar agora com o winget ($($faltam -join ', '))?")) { Parar 'Sem o .NET 10 o agente não inicia. Instale e rode de novo.' }
    foreach ($id in $faltam) { winget install --id $id -e --accept-source-agreements --accept-package-agreements; if ($LASTEXITCODE -ne 0) { Parar "O winget falhou em $id." } }
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    Ok '.NET 10 instalado'
}

# ---------------------------------------------------------------- 2) adb
Passo '2/7' 'Procurando o adb (platform-tools do Android)'
$candidatos = @(@($Adb, (Get-Command adb -ErrorAction SilentlyContinue)?.Source, (Join-Path $Pasta 'platform-tools\adb.exe')) | Where-Object { $_ -and (Test-Path -LiteralPath $_) })
if ($candidatos.Count -eq 0) {
    Aviso 'adb não encontrado.'
    if ($BaixarAdb -or (Confirmar 'Baixar o platform-tools oficial do Google (dl.google.com, ~7 MB) para a pasta do Desk Hub?')) {
        $zip = Join-Path $Pasta 'platform-tools.zip'
        Invoke-WebRequest 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip' -OutFile $zip
        Expand-Archive -LiteralPath $zip -DestinationPath $Pasta -Force; Remove-Item $zip
        $candidatos = @(Join-Path $Pasta 'platform-tools\adb.exe')
    }
    else { Parar 'Sem o adb não dá para instalar no celular. Baixe o platform-tools em https://developer.android.com/tools/releases/platform-tools e informe -Adb <caminho do adb.exe>.' }
}
$script:AdbExe = (Resolve-Path $candidatos[0]).Path
Ok "adb: $script:AdbExe"

# ---------------------------------------------------------------- 3) celular
Passo '3/7' 'Procurando o celular (USB, com a Depuração USB ligada)'
$lista = Invoke-Adb @('devices', '-l') 15
if ($lista.TimedOut) { Parar "O adb não respondeu em 15 s. O servidor ADB pode estar travado; este instalador NÃO o reinicia. Feche programas que usam o adb (ou reinicie-o você mesmo: 'adb kill-server') e rode de novo." }
$linhas = @($lista.Text -split "`r?`n" | Where-Object { $_ -match '^\S+\s+(device|unauthorized|offline)\b' })
$prontos = @($linhas | Where-Object { $_ -match '^\S+\s+device\b' -and ($_ -split '\s+')[0] -notmatch ':' })
if ($linhas | Where-Object { $_ -match '\bunauthorized\b' }) { Aviso 'Há um aparelho "unauthorized": olhe a tela do celular e toque em "Permitir" na janela "Permitir depuração USB?" (marque "Sempre permitir").' }
if ($Serial) { $prontos = @($prontos | Where-Object { ($_ -split '\s+')[0] -eq $Serial }) }
if ($prontos.Count -eq 0) {
    Parar @'
Nenhum celular pronto. Confira:
  1. Cabo USB que transmite dados (não só de carga), ligado direto no PC (sem hub).
  2. No celular: Configurações > Sobre o telefone > toque 7 vezes em "Número da versão" > volta > Opções do desenvolvedor > ligue "Depuração USB".
  3. Ao conectar, aceite "Permitir depuração USB?" no celular.
  4. Rode de novo (ou informe -Serial se houver mais de um aparelho).
'@
}
if ($prontos.Count -gt 1) { Parar "Há $($prontos.Count) aparelhos conectados. Informe qual com -Serial (veja 'adb devices -l')." }
$script:Serial = ($prontos[0] -split '\s+')[0]
$modelo = if ($prontos[0] -match 'model:(\S+)') { $Matches[1] } else { 'desconhecido' }
Ok "celular: $modelo (série $script:Serial)"
$tamanho = (Invoke-Adb @('-s', $script:Serial, 'shell', 'wm', 'size') 15).Text
if ($tamanho) { Ok "tela: $(($tamanho -split "`r?`n")[0])  (o painel foi desenhado para 1280x720 na horizontal)" }

# ---------------------------------------------------------------- 4) download
Passo '4/7' 'Baixando os pacotes da versão do GitHub e conferindo o SHA-256'
# "latest" = a release mais nova, inclusive pré-lançamentos (o endpoint /releases/latest do GitHub ignora pré-lançamentos, e esta versão é alpha)
$api = if ($Versao -eq 'latest') { "https://api.github.com/repos/$Repo/releases?per_page=1" } else { "https://api.github.com/repos/$Repo/releases/tags/$Versao" }
try { $release = Invoke-RestMethod $api -Headers @{ 'User-Agent' = 'DeskHubInstaller'; Accept = 'application/vnd.github+json' } }
catch { Parar "Não consegui ler a versão em $api ($($_.Exception.Message)). Confira o nome do repositório, a internet e se já existe uma release." }
if ($release -is [array]) { $release = $release[0] }
if (-not $release) { Parar "O repositório $Repo ainda não tem nenhuma release." }
$tag = $release.tag_name
$destino = Join-Path $Pasta "download\$tag"; New-Item -ItemType Directory -Force -Path $destino | Out-Null
$apkInfo = $release.assets | Where-Object { $_.name -like '*.apk' } | Select-Object -First 1
$zipInfo = $release.assets | Where-Object { $_.name -like 'DeskHub-Agent*.zip' } | Select-Object -First 1
$sumInfo = $release.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' } | Select-Object -First 1
if (-not ($apkInfo -and $zipInfo -and $sumInfo)) { Parar "A release $tag não tem os três arquivos esperados (*.apk, DeskHub-Agent*.zip, SHA256SUMS.txt)." }
foreach ($a in @($apkInfo, $zipInfo, $sumInfo)) { Invoke-WebRequest $a.browser_download_url -OutFile (Join-Path $destino $a.name) -Headers @{ 'User-Agent' = 'DeskHubInstaller' } }
$sums = @{}; foreach ($l in Get-Content (Join-Path $destino 'SHA256SUMS.txt')) { if ($l -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') { $sums[$Matches[2].Trim()] = $Matches[1].ToLower() } }
foreach ($a in @($apkInfo, $zipInfo)) {
    $f = Join-Path $destino $a.name; $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $f).Hash.ToLower()
    if (-not $sums.ContainsKey($a.name)) { Parar "SHA256SUMS.txt não lista $($a.name)." }
    if ($sums[$a.name] -ne $hash) { Remove-Item -LiteralPath $f -Force; Parar "SHA-256 de $($a.name) NÃO confere (esperado $($sums[$a.name]), veio $hash). O arquivo foi apagado. Não instale." }
    Ok "$($a.name): SHA-256 confere ($($hash.Substring(0, 12))…)"
}
if ($SoVerificar) { Write-Host "`nModo -SoVerificar: requisitos e pacotes conferidos em '$destino'. Nada foi instalado." -ForegroundColor Green; exit 0 }

# ---------------------------------------------------------------- 5) app no celular
Passo '5/7' 'Instalando o app no celular (pacote .lab, ao lado de qualquer PhoneBox oficial; nada dele é tocado)'
$instalar = Invoke-Adb @('-s', $script:Serial, 'install', '-r', (Join-Path $destino $apkInfo.name)) 120
if ($instalar.TimedOut) { Parar 'A instalação demorou mais de 2 minutos. Olhe a tela do celular (algum aviso do Android?) e rode de novo.' }
if ($instalar.Text -notmatch '\bSuccess\b') {
    if ($instalar.Text -match 'INSTALL_FAILED_UPDATE_INCOMPATIBLE') { Parar "Já existe uma versão do app com outra assinatura. Desinstale só ele ('adb -s $script:Serial uninstall $Pacote') e rode de novo." }
    Parar "O adb não retornou Success: $($instalar.Text)"
}
Ok 'app instalado'

# ---------------------------------------------------------------- 6) agente
Passo '6/7' "Instalando e iniciando o agente no PC (porta $Porta, só local; o celular usa o cabo)"
$pastaAgente = Join-Path $Pasta 'agent'
if (Get-NetTCPConnection -State Listen -LocalPort $Porta -ErrorAction SilentlyContinue) {
    Aviso "A porta $Porta já está em uso (um agente do Desk Hub já rodando?). Peço que ele encerre sozinho."
    try { Invoke-RestMethod -Method Post "http://127.0.0.1:$Porta/api/quit" -TimeoutSec 5 | Out-Null; Start-Sleep 4 } catch { }
    if (Get-NetTCPConnection -State Listen -LocalPort $Porta -ErrorAction SilentlyContinue) { Parar "A porta $Porta continua ocupada por outro programa. Use -Porta <outra> ou feche-o." }
}
$config = Join-Path $pastaAgente 'lab-config.json'
$jaTinha = Test-Path -LiteralPath $config
Expand-Archive -LiteralPath (Join-Path $destino $zipInfo.name) -DestinationPath $pastaAgente -Force   # a configuração existente (lab-config.json do usuário) não vem no zip: fica como está
if (-not (Test-Path -LiteralPath $config)) { Copy-Item (Join-Path $pastaAgente 'lab-config.modelo.json') $config }
$cfg = Get-Content -Raw -LiteralPath $config | ConvertFrom-Json
$cfg | Add-Member -Force -NotePropertyName adbPath -NotePropertyValue $script:AdbExe
$cfg | Add-Member -Force -NotePropertyName deviceSerial -NotePropertyValue $script:Serial
$cfg | ConvertTo-Json -Depth 32 | Set-Content -LiteralPath $config -Encoding utf8
$exe = Join-Path $pastaAgente 'PhoneBoxAgent.exe'
Start-Process -FilePath $exe -ArgumentList '--port', $Porta, '--config', "`"$config`"" -WorkingDirectory $pastaAgente -WindowStyle Hidden
$no_ar = $false
for ($i = 0; $i -lt 30; $i++) { Start-Sleep 2; try { Invoke-RestMethod "http://127.0.0.1:$Porta/api/state" -TimeoutSec 3 | Out-Null; $no_ar = $true; break } catch { } }
if (-not $no_ar) { Parar "O agente não respondeu em 60 s. Veja o log em %LOCALAPPDATA%\DeskHubAlpha\agent.log (ou rode '$exe --port $Porta --config `"$config`"' numa janela para ver o erro)." }
Ok "agente no ar em http://127.0.0.1:$Porta/ (configuração: $config)"

if ($IniciarComOWindows -or (Confirmar 'Ligar o agente sozinho quando você entrar no Windows (tarefa agendada do seu usuário, sem administrador)?')) {
    $acao = New-ScheduledTaskAction -Execute $exe -Argument "--port $Porta --config `"$config`"" -WorkingDirectory $pastaAgente
    $gatilho = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    Register-ScheduledTask -TaskName 'DeskHub-Agente' -Action $acao -Trigger $gatilho -Settings $ajustes -Description 'Liga o agente do Desk Hub Android ao entrar no Windows' -Force | Out-Null
    Ok "tarefa agendada 'DeskHub-Agente' criada (para remover: Unregister-ScheduledTask -TaskName DeskHub-Agente -Confirm:`$false)"
}

# ---------------------------------------------------------------- 7) abrir o app
Passo '7/7' 'Abrindo o app no celular'
$null = Invoke-Adb @('-s', $script:Serial, 'shell', 'am', 'start', '-n', "$Pacote/$Atividade") 20
Ok 'app aberto no celular'
Write-Host @"

Pronto. O que esperar agora:
  * O celular fica em "Sem conexão" por alguns minutos (até ~3 min) enquanto o agente e o app se pareiam sozinhos pelo cabo. Não precisa fazer nada.
  * Quando aparecer "USB" no canto da tela, o painel está funcionando.
  * Notion, Google Agenda e outras conexões: abra http://127.0.0.1:$Porta/settings no PC (ou toque em "Conectar no PC" no Planner).
  * Para parar o agente: Invoke-RestMethod -Method Post http://127.0.0.1:$Porta/api/quit
"@ -ForegroundColor Green
