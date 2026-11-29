#Requires -Version 7.4
# Cria (ou remove) UMA regra de ENTRADA no Firewall do Windows para o agente Alpha do laboratório, só para o Wi-Fi do celular.
# A regra é estreita de propósito:
#   * só o programa agent\PhoneBoxAgent.exe desta pasta (não o PhoneBox oficial, não outro programa);
#   * só TCP na porta do Wi-Fi do lab (lan.port, padrão 8812; recusa 8765 e 8766, que são do PhoneBox oficial);
#   * só a SUB-REDE LOCAL (RemoteAddress = LocalSubnet): nada vindo da internet;
#   * qualquer perfil de rede (a rede deste PC está marcada como "Pública").
# O agente ainda exige HTTPS com certificado fixado + chave do celular (pareada pelo cabo): a regra só deixa o pacote chegar.
# Precisa de administrador: se não estiver elevado, o script pede a elevação (aviso do UAC) e roda de novo. Não altera nada além da regra.
#   -Remover : apaga a regra.      -Porta N : outra porta do lab (se mudar lan.port).      -Agente <exe> : outro caminho do agente.
param(
    [switch]$Remover,
    [ValidateRange(1024, 65535)][int]$Porta = 8812,
    [string]$Agente
)
$ErrorActionPreference = 'Stop'
if ($Porta -in 8765, 8766) { throw "A porta $Porta é do PhoneBox oficial; o lab usa 8812." }
if (!$Agente) { $Agente = Join-Path $PSScriptRoot 'agent\PhoneBoxAgent.exe' }
$name = 'DeskHub Alpha lab - Wi-Fi (rede local)'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$admin) {
    $argv = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $PSCommandPath, '-Porta', "$Porta", '-Agente', $Agente)
    if ($Remover) { $argv += '-Remover' }
    Write-Host 'Pedindo permissão de administrador (aviso do UAC)...'
    Start-Process -FilePath (Get-Process -Id $PID).Path -Verb RunAs -ArgumentList $argv -Wait
    return
}
if ($Remover) {
    Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    "Regra '$name' removida (se existia)."
    Read-Host 'Enter para fechar' | Out-Null
    return
}
if (!(Test-Path -LiteralPath $Agente)) { throw "Agente não encontrado: $Agente" }
Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule   # refaz do zero: nunca duas regras
New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Porta -RemoteAddress LocalSubnet `
    -Program $Agente -Profile Any -Description 'DeskHub Alpha (lab): celular por Wi-Fi na porta do lab, só da rede local.' | Out-Null
$rule = Get-NetFirewallRule -DisplayName $name
$port = $rule | Get-NetFirewallPortFilter
$addr = $rule | Get-NetFirewallAddressFilter
$app = $rule | Get-NetFirewallApplicationFilter
"Regra criada: '$name'"
"  entrada, permitir, TCP porta $($port.LocalPort), origem: $($addr.RemoteAddress), perfis: $($rule.Profile)"
"  programa: $($app.Program)"
Read-Host 'Enter para fechar' | Out-Null
