#Requires -Version 7.4
# PARA O USUÁRIO RODAR (o Claude não baixa nem executa código de repositórios de terceiros).
# Instala, no Claude Code GERAL (todas as suas sessões), skills de terceiros para UX/visual do Desk Hub, em camadas, só as que você escolher.
# Cada linha é `npx skills add <repositório> --skill <nome>` (o CLI "skills" baixa os arquivos do GitHub e pergunta o escopo: escolha
# "Global" e o agente "Claude Code"; confira as opções com `npx skills add --help`). Skills são instruções (e, em alguns casos, scripts) que o
# Claude passa a seguir em TODAS as sessões: instale só o que você leu/aceita.
#
#   -Camada A : só texto (Markdown), sem nenhum script. RECOMENDADA. emilkowalski/skills (MIT): animação, gestos, mobile nativo.
#   -Camada B : nextlevelbuilder/ui-ux-pro-max-skill (MIT): 894 arquivos, 158 SCRIPTS Python que o Claude roda no seu PC ao usá-la. Leia antes.
#   -Mostrar  : só imprime os comandos (não instala nada).
param(
    [switch]$CamadaA,
    [switch]$CamadaB,
    [switch]$Mostrar
)
$A = @(
    'npx skills add https://github.com/emilkowalski/skills --skill animation-performance',
    'npx skills add https://github.com/emilkowalski/skills --skill animation-vocabulary',
    'npx skills add https://github.com/emilkowalski/skills --skill gestures',
    'npx skills add https://github.com/emilkowalski/skills --skill mobile-native',
    'npx skills add https://github.com/emilkowalski/skills --skill review-animations',
    'npx skills add https://github.com/emilkowalski/skills --skill improve-animations'
)
$B = @(
    'npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max',
    'npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill --skill design-system',
    'npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill --skill ui-styling'
)
$wanted = @(); if ($CamadaA) { $wanted += $A }; if ($CamadaB) { $wanted += $B }
if (!$wanted) { Write-Host 'Use -CamadaA e/ou -CamadaB (ou -Mostrar). Nada foi instalado.'; return }
$wanted | ForEach-Object { Write-Host $_ }
if ($Mostrar) { return }
if ((Read-Host 'Digite SIM para instalar estas skills de terceiros no Claude Code (global)') -ne 'SIM') { Write-Host 'Cancelado.'; return }
foreach ($line in $wanted) { Write-Host "`n> $line" -ForegroundColor Cyan; Invoke-Expression $line }
