<p align="center">
  <img src="docs/brand/banner.png" alt="Desk Hub Android" width="100%">
</p>

# Desk Hub Android

[![ci](https://github.com/andreMelo-ui/desk-hub-android/actions/workflows/ci.yml/badge.svg)](https://github.com/andreMelo-ui/desk-hub-android/actions/workflows/ci.yml)

**Transforme um celular Android antigo em um painel de mesa para o seu PC com Windows.** FPS dos jogos em tempo real, música, mixer de áudio, agenda, checklist, clima, notícias e as suas ferramentas de IA, tudo numa tela horizontal que fica ao lado do monitor.

> *English:* an alpha fork of [PhoneBox](https://github.com/ersinkoc/phonebox) that turns an old Android phone (tested on a Galaxy J7 (2015), Android 6) into a landscape desk dashboard for a Windows PC: live game FPS/frametime/GPU stats, music player and mixer, calendar, Notion checklist, weather, news and AI-assistant quotas/approvals. USB-first, no cloud, secrets stay on the PC. Install it with an AI assistant: see [Install with AI](#instalar-com-uma-ia-recomendado).

**Estado: alpha 0.1.** Funciona de ponta a ponta no aparelho de teste, mas é um projeto jovem: leia os [limites conhecidos](#limites-conhecidos).

<p align="center">
  <img src="docs/brand/social-montage.png" alt="Telas do Desk Hub: Gaming, Daily e Home" width="100%">
</p>

## O que ele faz

| | |
|---|---|
| **Home** | relógio, frase do período, CPU/GPU/RAM/Internet e o player de música com capa, busca e volume |
| **Gaming** | biblioteca (Steam e jogos de fora dela) e painel de desempenho **ao vivo**: FPS, frametime, 1 % e 0,1 % low, GPU, temperatura, potência, VRAM, gráfico de FPS. Leitura passiva do Windows (ETW), **sem injetar nada nos jogos** |
| **Mídia** | player do YouTube Music (ytmdesktop), playlists, **mixer por aplicativo** e troca da saída de áudio |
| **AI Hub** | cotas, sessões e **aprovações** de Claude Code / Codex direto no celular |
| **Control Deck** | atalhos do PC em botões grandes |
| **Daily** | Planner (agenda do Google + checklist do Notion), Foco (pomodoro), Utilidades (horas, clima, Lua) e News (toque abre a matéria no PC) |
| **Ajustes** | modo da tela, animações, **cor de cada tela**, repouso |

<table>
<tr>
<td><img src="desk-hub/screenshots/gaming-detalhado.png" alt="Gaming detalhado"></td>
<td><img src="desk-hub/screenshots/media-player.png" alt="Player de música"></td>
</tr>
<tr>
<td><img src="desk-hub/screenshots/ai-aprovacoes.png" alt="Aprovações do AI Hub"></td>
<td><img src="desk-hub/screenshots/daily-utilidades.png" alt="Utilidades: clima, horas e Lua"></td>
</tr>
<tr>
<td><img src="desk-hub/screenshots/media-mixer.png" alt="Mixer de áudio"></td>
<td><img src="desk-hub/screenshots/ajustes-aparencia.png" alt="Cor de cada tela"></td>
</tr>
</table>

*As imagens usam dados de demonstração inventados (`desk-hub/demo`): nada delas é de uma pessoa real.*

## Instalar com uma IA (recomendado)

O jeito mais fácil: peça para o **Claude, o ChatGPT, o Codex ou o assistente que você preferir** instalar para você. Cole isto na conversa (de preferência numa IA que consiga rodar comandos no seu PC):

```text
Você é meu assistente de instalação. Instale o Desk Hub Android neste PC com Windows 11 e no meu celular Android, seguindo o guia
https://github.com/andreMelo-ui/desk-hub-android/blob/main/desk-hub/INSTALAR-COM-IA.md (leia o arquivo inteiro antes de começar).
Faça um passo por vez, peça minha confirmação antes de instalar programas, não reinicie o servidor ADB, não mexa no firewall e nunca peça
nem digite senhas, tokens ou chaves minhas. Comece conferindo se o celular está conectado por USB com a Depuração USB ligada.
```

O guia completo, que serve para a IA **e** para você seguir na mão, está em **[`desk-hub/INSTALAR-COM-IA.md`](desk-hub/INSTALAR-COM-IA.md)**: como ligar a **Depuração USB**, conectar o cabo, rodar o instalador e resolver os problemas comuns.

### Instalar por terminal (resumo)

Pré-requisitos: **Windows 11**, **PowerShell 7** (`winget install Microsoft.PowerShell`), um **celular Android com a Depuração USB ligada e conectado por cabo** (veja o passo a passo no guia).

```powershell
mkdir $env:USERPROFILE\DeskHub -Force | Out-Null; cd $env:USERPROFILE\DeskHub
Invoke-WebRequest https://raw.githubusercontent.com/andreMelo-ui/desk-hub-android/main/desk-hub/instalar.ps1 -OutFile instalar.ps1
pwsh -File .\instalar.ps1 -SoVerificar     # confere PC, celular e pacotes (SHA-256); não instala nada
pwsh -File .\instalar.ps1                  # instalação completa
```

O instalador confere o **.NET 10** e o **adb**, acha o celular, baixa o app e o agente **da página de releases**, confere o SHA-256, instala o app no celular, inicia o agente e abre o painel. Cada coisa que muda o seu sistema pede confirmação. Depois, espere até ~3 minutos pelo pareamento automático; quando aparecer **"USB"** no canto da tela, está pronto.

Ou baixe os arquivos à mão em **[Releases](https://github.com/andreMelo-ui/desk-hub-android/releases)**: `DeskHub-Alpha-*.apk` (o app), `DeskHub-Agent-*.zip` (o agente do PC) e `SHA256SUMS.txt`.

> **Cuidado:** os arquivos `setup.ps1` e `setup.sh` na raiz do repositório são do **PhoneBox original** e instalam o PhoneBox, **não o Desk Hub**. Para o Desk Hub use só o `desk-hub/instalar.ps1` ou os arquivos da página de Releases.

## Como funciona

```
 Celular Android (app "Desk Hub", WebView)  <── USB (adb reverse) ──>  Agente no PC (C# / .NET 10, só 127.0.0.1)
        mostra e envia toques                                           lê hardware, mídia, Steam, FPS (ETW),
                                                                        Notion, Google Agenda (iCal), ytmdesktop…
```

* O **app** é uma tela web (JavaScript e CSS simples, sem framework) dentro de um WebView, desenhada para **640×360 px de CSS** (1280×720 reais), horizontal. Fonte Sora, identidade escura "OLED" com uma cor por tela.
* O **agente** roda no PC, escuta só em `127.0.0.1` e conversa com o celular pelo cabo USB (Wi-Fi é opcional e fica desligado por padrão).
* Tudo **instala ao lado** do PhoneBox oficial (outro pacote e outra porta); nada do oficial é substituído.

## Privacidade e segurança

* **Nenhum segredo vai para o celular.** Token do Notion, endereço secreto do Google Agenda, chave da Steam e token do ytmdesktop ficam no agente, saem **redigidos** de qualquer leitura de configuração por scripts e nunca aparecem em log.
* O agente **não é exposto à internet**. O celular só pede itens de uma lista fixa; abrir uma matéria ou a página de configuração no PC usa o **id** de algo que o próprio agente listou, nunca um endereço enviado pelo celular.
* O coletor de FPS é **passivo**: escuta os eventos que o próprio Windows publica (ETW), não injeta nada em jogos, não mexe nas proteções do Windows e não precisa de administrador.
* **Dados de demonstração:** as imagens deste repositório vêm de `python desk-hub/demo/demo-server.py`, que serve a mesma interface com dados inventados, sem agente e sem celular.
* Para **relatar uma vulnerabilidade**, veja a [`SECURITY.md`](SECURITY.md) (use o relato privado do GitHub, não uma issue pública). O [`PRIVACY.md`](PRIVACY.md) é o do PhoneBox. Mais em [`desk-hub/README.md`](desk-hub/README.md).

## Limites conhecidos

* **Alpha:** testado em **um** aparelho (Galaxy J7, Android 6, WebView 106) e em um PC (Windows 11). Outros celulares devem funcionar, mas telas que não sejam 16:9 podem ficar cortadas.
* **Aparelho antigo:** em alguns momentos, por 3 a 4 segundos, podem aparecer códigos minúsculos num canto da tela e *flicker* em alguns widgets. É provável que seja do aparelho; não foi investigado.
* **Primeiro pareamento:** depois de instalar o app, a tela fica em "Sem conexão" por alguns minutos (medido ~2 min 45 s) até o agente e o app se reconhecerem sozinhos.
* **Spotify** aparece como indisponível sem a conexão no agente; a música é pelo **ytmdesktop**, que precisa de **um clique em ▶** no próprio app a cada vez que abre.
* **Aprovações de Claude Code/Codex:** testadas com decisões reais por toque, mas o teste completo com sessões reais dos dois programas ficou pendente.
* **News:** manchetes traduzidas por uma IA (enviadas ao agente) não trazem link e **não abrem**.
* **Checklist e agenda:** o celular só **mostra e marca**; nada de digitar. Um banco do Notion e endereços iCal; sem Google Tarefas.
* Frases da Home: a atribuição dos autores não foi revisada.
* Instalação testada no Windows 11 com `winget`; macOS/Linux não são alvo desta versão.

## Desenvolvimento

```powershell
node --test desk-hub/tests/data.test.mjs     # interface: lógica dos dados e sintaxe de todos os arquivos
dotnet test agent/PhoneBox.Agent.Tests       # agente
python desk-hub/demo/demo-server.py --clock 10:24   # ver o painel no navegador com dados de demonstração (http://127.0.0.1:8811/)
```

Mais: [`desk-hub/README.md`](desk-hub/README.md), [`desk-hub/LEIA-ME-LAB.md`](desk-hub/LEIA-ME-LAB.md) e [`AGENTS.md`](AGENTS.md) (para assistentes de IA).

## O que é o quê neste repositório

Este repositório é um **fork** do PhoneBox e mantém o histórico dele. Para não confundir:

| Pasta ou arquivo | De quem é |
|---|---|
| `desk-hub/` (instalador, guia, demonstração, capturas de tela, testes) | **Desk Hub** |
| `android/app/src/main/assets/www/alpha/` (a interface do painel) | **Desk Hub** |
| `agent/` | base do PhoneBox, com módulos acrescentados pelo Desk Hub (por exemplo coletor de jogos, Notion, ytmdesktop) |
| `.github/` (modelos de issue e de pull request, teste automático `ci.yml`), `docs/brand/`, `SECURITY.md`, este `README.md` | **Desk Hub** |
| `setup.ps1`, `setup.sh`, `docs/` (menos `brand/`), `packaging/`, `bucket/`, `ios/`, `extras/`, `README.PhoneBox.md` | **PhoneBox original**: ficam pelo histórico e pela licença e **não instalam o Desk Hub** |

## Créditos e licença

* Base: **[PhoneBox](https://github.com/ersinkoc/phonebox)** (MIT), de Ersin Koç e colaboradores. O README original está em [`README.PhoneBox.md`](README.PhoneBox.md). Este projeto **não é afiliado** ao PhoneBox.
* Fonte **Sora** (OFL 1.1), ícones **Lucide** (ISC), coletor de FPS **PhoneBoxGamesTab** (MIT). Todos os avisos em [`desk-hub/THIRD-PARTY-NOTICES.md`](desk-hub/THIRD-PARTY-NOTICES.md).
* Licença do projeto: **MIT** ([`LICENSE`](LICENSE)).
* Feito com a ajuda do Claude (Anthropic). O logo e as imagens foram criados para este projeto.
