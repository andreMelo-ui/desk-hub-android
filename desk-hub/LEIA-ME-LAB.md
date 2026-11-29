# Desk Hub Alpha — bancada: isolamento, scripts e procedimentos

## Invariantes de isolamento (verificados por teste)

| Item | Alpha (lab) | PhoneBox oficial (nunca tocado) |
| --- | --- | --- |
| Pacote Android | `net.oxog.phonebox.deskpanel.lab` (versionCode 51, versionName `0.1.0-lab`) | `net.oxog.phonebox.deskpanel` |
| Autoridade USB / provider | `net.oxog.phonebox.deskpanel.lab.usb` | `net.oxog.phonebox.deskpanel.usb` |
| Porta no aparelho / no PC | `127.0.0.1:8810` (o agente **recusa** `--port 8765`) | 8765 |
| Regra `adb reverse` | só `tcp:8810`; nunca `--remove-all`; o servidor ADB compartilhado nunca é parado | `tcp:8765` |
| Mutex | `Local\DeskHubAlpha.Agent.<porta>` | `Local\PhoneBox.Agent` |
| Dados / logs / atalho de inicialização | `%APPDATA%\DeskHubAlpha`, `%LOCALAPPDATA%\DeskHubAlpha`, `DeskHubAlpha.lnk` | `…\PhoneBox` |
| Padrões do agente | `keepAwake=false`, `openOnConnect=false`, `standby=off`, `homeScreen=false`, `updates.auto=false`, `lan.enabled=false` | — |
| Instalação / atualização | rotas `POST /api/phone/install`, `/api/update/check`, `/api/update/apply` respondem **403**; o `UpdateService` não roda | — |

Wi-Fi: a porta LAN padrão do agente é 8766 (a do hub oficial). Ao ligar o Wi-Fi no lab, fixe `lan.port = 8812` (o `lab-config.json` já fixa).

## Scripts

| Script | Função |
| --- | --- |
| `iniciar-agente.ps1 -Adb <adb> [-Serial <s> \| -NoDevice]` | Inicia o agente Alpha (8810). `-NoDevice` sobe sem mirar nenhum celular. Espera uma pasta `agent/` ao lado, com os binários e uma cópia de trabalho do perfil lab. A consulta `adb devices -l` tem prazo de 12 s: com o servidor ADB sem resposta o script falha rápido e **não** o reinicia. |
| `j7-lab.ps1 -Mode Status\|Open\|Capture\|Smoke\|Install\|Rollback\|Watch` | Operações no J7. Padrões: pacote `.lab`, classe `net.oxog.phonebox.deskpanel.MainActivity`, porta do aparelho 8810. `Watch` exige `-HostPort`. O pacote oficial exige `-AllowOfficial` (e `Install/Rollback` recusam qualquer pacote sem `.lab`). Todo comando `adb` tem prazo (12–30 s; 180 s no `install`): com o servidor ADB sem resposta o script falha em ~12 s e **não** o reinicia. |
| `tests/data.test.mjs` | Lógica da interface (valor ausente ≠ zero, telemetria vencida, aprovações expiradas, GitHub, zeros do coletor). `node --test desk-hub/tests/data.test.mjs` |
| `tests/agent-smoke.ps1 -AgentDir … -OutDir …` | Smoke do agente **sem celular** (adb de mentira): bloqueios 403, rotas do editor e da interface, listeners só em loopback, perfil oficial intacto. `-CheckOfficialPortRefusal` só para builds com a recusa. |
| `tests/agent-deck-flow.ps1 -AgentDir … -OutDir …` | Editor + Control Deck: criar, editar, reordenar, executar e remover atalhos; persistência em disco. |
| `tests/approvals-flow.ps1 -AgentDir … -OutDir … [-ClaudeExe …]` | Aprovações **sem celular físico**: o "celular" é emulado (cabeçalho `X-PhoneBox-App` + decisões em `/api/approvals`). Parte A: payloads `PermissionRequest` no formato do Claude Code e do Codex (permitir, negar, expirar, celular ausente, pergunta, decisão recusada, corpo inválido, chave "Perguntar no celular" desligada pelo salvar do editor). Parte B (com `-ClaudeExe`): o Claude Code **real** (`-p`) com um hook só daquela execução (`--settings` temporário + `--setting-sources project`), permitido, negado e sem celular. **Não instala hooks globais** e confere os hashes de `~/.claude/settings.json` e `~/.codex/hooks.json`. |
| `tests/media-switch.ps1 -AgentDir … -FixtureExe … -OutDir …` | Seleção de sessão de mídia (Spotify/YouTube Music) com sessões SMTC **sintéticas e silenciosas** (`tests/smtc-fixture/`): tocando vence pausado, troca nos dois sentidos, capa, fila. |
| `tests/fps-chain.ps1 -AgentDir … -CollectorExe … -OutDir … -ProfileDir …` | Cadeia de FPS com **verdade de referência**: apresentador de quadros num Chrome com perfil temporário (`tests/fps-presenter.html`, `tests/cdp-eval.mjs`) → coletor ETW (`PhoneBoxGamesTab.exe`) → agente → `push.items.game.data`. Não abre jogo. |
| `tests/j7-perf.mjs <adb> <serial> <saida.json> <cenários> <janelas> <s por janela> <intervalo s> [abortar-temp]` | Desempenho no WebView **físico**: `requestAnimationFrame` (fps, p50/p95/p99, intervalos > 25/50 ms), PSS do app, temperatura/nível da bateria e quadros descartados do vídeo, em janelas repetidas (curta para A/B entre builds; longa para soak). Cenários `home-studio`, `home-flat`, `ambient-video`. Aborta se a bateria passar do limite (padrão 45,0 °C). Exige o `adb forward tcp:9225`; mexe só nas preferências do app lab. Com a variável `NOADB=1` não faz nenhuma chamada `adb` durante a medição (só CDP). Em 26/11/2026 o vídeo de fundo do Ambient **parou** depois de poucos segundos em D0 e D2 (ver `relatorios/RELATORIO-FASE-FISICA.md`, seção 4): leia `video.t/paused/total` nas amostras antes de interpretar o fps do Ambient. Compare builds **na mesma condição de partida**: os primeiros minutos depois de abrir o app são mais lentos (partida fria). |
| `tests/presentmon-probe.ps1 -OutDir …` | Sonda do PresentMon da NVIDIA (assinatura, versão, ajuda, token). |
| `tests/j7-webview.mjs <adb> <serial> <pasta>` | Runner CDP no WebView físico (16 telas + desempenho). Exige `adb forward tcp:9225 localabstract:webview_devtools_remote_<pid>`. |
| `parar-agente.ps1 -Adb <adb> [-Serial <s>] [-Port 8810] [-Force]` | **Única** forma recomendada de parar o agente: `POST /api/quit` (parada limpa, o agente tira a própria regra `tcp:<porta>`), depois só **observa** o adb (todo comando com timeout). Nunca reinicia o servidor ADB nem usa `--remove-all`. |
| `serve-preview.py [--port 8811] [--agent-port 8810]` | Prévia local somente leitura (127.0.0.1) para ver a interface num navegador; recusa `Host` estranho e a porta 8765. |
| `coletar-noticias-en.py [--saida f.json] [--horas 48]` | Lê RSS internacionais (inglês) e grava `noticias-originais.json` para o Claude escolher e **traduzir**. Só lê; não envia nada. |
| `enviar-noticias.ps1 -Arquivo noticias-pt.json [-Horas 30] \| -Remover` | Envia ao agente (`/api/push/claude-news`, só neste PC) as manchetes que o Claude traduziu; o agente apaga sozinho depois do prazo. Recusa a porta 8765. |
| `liberar-wifi-firewall.ps1 [-Remover] [-Porta 8812] [-Agente <exe>]` | Cria (ou apaga) UMA regra de entrada no Firewall do Windows para o Wi-Fi do lab: só o `agent\PhoneBoxAgent.exe` desta pasta, só TCP na porta do lab, só a sub-rede local. Pede administrador (UAC); recusa 8765/8766. **Rodado pelo usuário, nunca por mim.** |
| `live-window.py` / `.html` | Bancada de vídeo da Fase 03A (fixture própria na 8804; não é padrão de nenhum helper). |

## Verificar um candidato antes de instalar (somente leitura)

```powershell
$bt  = '<toolchain>\android\build-tools\34.0.0'
& "$bt\apksigner.bat" verify --verbose --min-sdk-version 23 --print-certs <apk>   # certificado deve ser 515cee0969ab…a084
& "$bt\aapt2.exe" dump badging <apk> | Select-String "^package:|sdkVersion"        # pacote .lab, versionCode 51, minSdk 21
Get-FileHash -Algorithm SHA256 <apk>                                               # comparar com MANIFESTO-SHA256.txt
```

## Instalar o candidato por cima do APK validado (exige autorização)

Mesmo pacote, mesmo certificado e mesmo `versionCode` (51): `adb install -r` substitui o app e **preserva os dados**.

```powershell
.\j7-lab.ps1 -Mode Install -Adb <adb> -Serial <serial> -Apk <candidato.apk> `
  -SignerSha256 515cee0969ab7ff2686cef4977289bb3be045cd0308d9170fb003d5010a0a084 -ApkSigner <apksigner.bat> -Aapt <aapt2.exe>
.\j7-lab.ps1 -Mode Status -Adb <adb> -Serial <serial>     # versão instalada, primeiro plano e regras de reverse
```

## Rollback para o APK validado

O APK validado (`DeskHub-Alpha-0.1.apk`, SHA-256 `9ece032e5507338ed9c638b5354317049e361bab26c14dae59ceb805b02c527d`) tem o mesmo pacote, certificado e `versionCode`, então volta com o mesmo comando:

```powershell
.\j7-lab.ps1 -Mode Rollback -Adb <adb> -Serial <serial> -Apk <DeskHub-Alpha-0.1.apk> -SignerSha256 515cee09…a084 -ApkSigner … -Aapt …
adb -s <serial> pull /data/app/net.oxog.phonebox.deskpanel.lab-<n>/base.apk .   # o SHA-256 do arquivo puxado deve ser o do APK validado
```

Como o `versionCode` é o mesmo em todas as distribuições, o hash do `base.apk` instalado é a única forma de saber qual build está no aparelho.

## Repouso: sem vídeo no WebView e sem a cena em código (D4 → D7 → D20)

* No J7 (Android 6) o `<video>` do papel de parede **parava depois de ~8–25 s** (a superfície ficava **branca**) e **recarregá-lo (`load()`) derrubava o app** com falha nativa (`Segmentation fault`, 26/11/2026). A causa raiz (pipeline de vídeo do WebView 106 / Exynos) **não foi determinada** (testes descartados em `relatorios/RELATORIO-FASE-FISICA.md`, seções 9 e 10).
* Regras: não reintroduzir `<video>`, `.play()`, `.load()` nem `Audio` em `alpha/` (teste estático em `tests/data.test.mjs`). Quem toca os fundos é o app Android (seção abaixo).
* A **cena em CSS** (céu, lua, colinas, gato, estrelas, estrela cadente) foi **removida a pedido do usuário (26/11/2026)**: o repouso é um dos vídeos dele ou, sem vídeo disponível (ou se todos falharem), só o relógio sobre preto (tela AMOLED). `starField` e o CSS da cena saíram; um teste garante que não voltam.
## Encerrar a bancada sem tocar no que não é seu

* **Não encerre o agente matando o processo enquanto houver regra de reverse no aparelho.** Em 26/11/2026 um `Stop-Process` no agente (8810) com o J7 conectado deixou a regra `tcp:8810` no aparelho e o servidor ADB compartilhado passou a **não responder a nenhum comando** (todos expiravam, processo ocioso) até ser reiniciado. Use `.\parar-agente.ps1 -Adb <adb> -Serial <serial>` (parada limpa via `/api/quit`).
* **Não use `adb reconnect` como teste de reconexão:** em 26/11/2026 ele tirou o J7 do ADB no Windows (o aparelho continuava visível ao sistema, mas o servidor não o listava) e só um reinício do servidor o trouxe de volta. Para testar reconexão, desligue e religue o cabo (o agente registra o aviso e recria a regra `tcp:8810` sozinho quando o aparelho volta).
* Todo comando `adb` das rotinas da bancada deve ter timeout. Se o servidor ADB não responder, **não** o reinicie por conta própria: ele também atende o PhoneBox oficial; peça decisão ao usuário.
* Parar a prévia (`serve-preview.py`) é seguro (não toca no aparelho).
* Remover **apenas** a regra do lab: `adb -s <serial> reverse --remove tcp:8810` (e `adb -s <serial> forward --remove tcp:9225` se o runner CDP a criou). Nunca `adb kill-server`, nunca `--remove-all`.
* Configurações globais do Android que uma execução anterior com os padrões antigos gravou (`stay_on_while_plugged_in`, `screensaver_*`) **não** são restauradas automaticamente: os valores originais nunca foram medidos. Decisão do usuário.

## Fundos animados da tela de repouso (D7)

O vídeo **dentro do WebView** é instável no J7 (Android 6): para depois de alguns segundos. Por isso os fundos são tocados pelo **app nativo**
(`WallpaperLayer.kt`, VideoView do sistema) numa camada por cima do WebView, com o relógio e "Toque para voltar". Se o vídeo falhar ou travar
(2 verificações de 4 s sem avançar), a camada some e o painel volta sozinho para a **cena em CSS** (sem vídeo).

* Onde ficam: `Android/data/net.oxog.phonebox.deskpanel.lab/files/wallpapers/*.mp4` (H.264 720p, 30 fps, sem áudio).
* Escolher: **Ajustes > Modo repouso > Fundo do repouso** (o toque no nome já abre a prévia). "Cena" é a animação em CSS.
* Trocar/adicionar sem reinstalar: `pwsh desk-hub\trocar-wallpaper.ps1 -Adb <adb.exe> -Serial <série> -Adicionar "C:\...\arquivo.mp4"` (converte e envia); `-Listar`; `-Remover nome`.
* Wallpaper Engine só toca no PC e não dá para transmiti-lo ao vivo para o J7. O caminho é exportar/baixar o vídeo (.mp4) do wallpaper e usar o script.
* Segurança: o nome do fundo só aceita `[a-z0-9-]`, a chamada exige a chave da ponte do painel e nada disso toca no PhoneBox oficial.

## Desempenho da interface no J7 (D11 → D20): o que foi medido e as regras que saíram disso

Medido no aparelho real (traces do Chromium via CDP, `adb input swipe`, 13 gestos por rodada; scripts em `relatorios/ferramentas/fase-fisica/`):

* **Uma animação contínua custa caro aqui.** Os 61 pulsos de brilho (`::before` de cada card) rodavam na **thread principal a cada quadro** (o WebView não os compõe): ~30% de CPU parado e a maior parte das travadas. Até **uma única** camada animada a 60 quadros/s custa **+80% de um núcleo**; em degraus de 0,3 s (3,3 quadros/s) custa +10%. Regra: nada de animação contínua por elemento; só o fundo do app respira, em degraus (`appbreathe` em `alpha/visual.css`).
* **Mudar uma variável CSS herdada refaz o estilo de todos os elementos** (~110 ms). A cor de destaque de cada página (`--accent`, `--ambient-rgb`) é fixa em cada caixa, botão do menu e barra de subpágina; `.app[data-page]` não existe mais.
* **Trocar de tela é mostrar outra caixa** (`.pagebox`, uma por página:subpágina, montadas aos poucos em segundo plano, `visibility:hidden` quando inativas). `display:none` e `content-visibility` custavam ~75 ms de estilo por troca. A caixa nova entra com `opacity:.01` (com 0 o Chrome não pinta a camada e ela aparecia com pedaços faltando).
* **A área de rolagem recorta o que desliza** (o conteúdo não invade mais o título nem as subpáginas) e as subpáginas são uma barra por página, montada uma vez.
* **Nada de `scrollTop` na hora do toque** (força layout: ~65 ms), **nada de rede/atualização durante o movimento** (`later()`), **sem `:hover` em tela de toque** (`@media(hover:hover)`: o hover ficava preso no card sob o dedo) e sem `:active` de escala em cards que não são botões.
* Imagens (capas, arte de álbum) são baixadas **uma vez**, reduzidas (180 px) e guardadas em `blob:`: antes cada troca refazia o download pelo túnel e as capas "pipocavam".
* O argumento do `requestAnimationFrame` **não está na mesma base de tempo** de `performance.now()` neste WebView (diferença de ~3 s): use `performance.now()` dentro do callback ao medir.
## Frase do dia (D21)

* alpha/quotes.js guarda as frases ([texto, autor]); quoteOfDay (em alpha/data.js) escolhe uma por dia, sem repetir em 7 dias; a Home mostra frase e autor. Para trocar ou acrescentar frases basta editar quotes.js (os testes exigem autor, texto ≤ 112 caracteres e nenhuma duplicada).


## Notícias em português (D22)

* **Fontes automáticas** (funcionam sem o Claude aberto): o agente busca RSS/Atom a cada 15 min **enquanto uma página habilitada tem o widget "News feeds"**; por isso o lab tem `{"type":"feeds"}` na página Daily (sem ele o agente não busca nada). Fontes e categorias ficam em `lab-config.json › feeds` (editor do agente › notícias): Mundo = Folha, DW Brasil, RFI, Agência Brasil; IA = Olhar Digital, MIT Tech Review Brasil, InfoMoney. Categoria "IA" vai para o cartão de IA, qualquer outra para o Mundo. Para trocar: editor do agente, ou `PUT /api/settings` com o `X-Config-Version` lido antes. Fonte parada não entra (feed de IA do Canaltech está com matérias de julho): a tela ignora o que tem mais de 72 h.
* **Tela** (`Daily › News`, `alpha/app.js`, regras em `alpha/data.js`): dois cartões com 3 manchetes cada (as mais novas, uma por fonte antes de repetir fonte, a mesma manchete só uma vez) e quatro cotações — USD/BRL, EUR/BRL, BTC/BRL, ETH/BRL — com variação, fonte e horário. Sem dado: "—" e "indisponível" (nunca zero); último dado velho: "antigo" (cripto > 30 min, BCE > 5 dias).
* **Cotações:** o celular busca direto (tem Wi-Fi próprio): Frankfurter (referência diária do BCE em dias úteis; variação sobre o dia útil anterior) e CoinGecko (preço em R$, variação em 24 h, horário da cotação), a cada 5 min enquanto a tela está aberta, nova tentativa em 1 min se falhar. Se a busca direta falhar, `safeFetch` cai no proxy do agente (só pelo cabo; `/api/proxy` não existe por Wi-Fi). **Armadilha:** o proxy do agente não manda User-Agent e o CoinGecko responde 403 por isso (câmbio passa, cripto não): para cripto só vale a busca direta do celular.
* **Notícias traduzidas pelo Claude** (opcional): `coletar-noticias-en.py` lê RSS em inglês (BBC, Guardian, NPR, Al Jazeera, DW; Verge, Ars Technica, TechCrunch, MIT TR, OpenAI, DeepMind) → `noticias-originais.json`; o Claude escolhe e **traduz** → `noticias-pt.json` (`{"world":[{"title","source","published"?}],"ia":[…]}`, `published` em ms só se a hora da matéria é conhecida); `enviar-noticias.ps1 -Arquivo noticias-pt.json [-Horas 30]` entrega ao agente (`/api/push/claude-news?ttl=`), que apaga sozinho depois do prazo. A tela mistura com as fontes em português (mais novas primeiro) e marca "via Claude"; sem hora da matéria mostra "enviado há …" (nunca inventa horário). Nada disso roda sozinho: o usuário abre o Claude e pede "atualize as notícias"; automatizar (tarefa agendada do Windows, comando do Claude Code) depende de autorização.

## Biblioteca de jogos (D23)

* **Tela** (`Gaming › Biblioteca`, `alpha/app.js › libraryView/libCard`, regras em `alpha/data.js`): 4 capas inteiras por página (2:3, imagem de 300 px), embaixo "há quanto tempo" e tamanho; sem estrela e sem botão desabilitado. O aviso ("Somente visualização" / "Toque numa capa para abrir no PC") e o paginador `‹ 1/2 ›` ficam na linha das abas (`subtools`, só no Gaming › Biblioteca). A ordem é a do último uso (mais novo primeiro); o título não é escrito: a capa traz (sem capa, o cartão mostra o ícone e o nome).
* **Abrir jogo pelo celular:** depende de `pages[gaming].widgets[steam-library].options.allowLaunch` no agente (hoje `true`, por decisão do usuário; o lab-config.json também). Ligado, a capa é um botão e o toque abre o diálogo "Abrir <jogo>" com [Agora não] [Abrir]; só "Abrir" chama `POST /api/steam/launch`. **Em testes: nunca confirmar o diálogo** (nem em jogo leve) sem o usuário pedir; para testar, abrir o diálogo e apertar só "Agora não".
* **Efeitos das bordas:** fio de borda em degradê + sombra na cor média da capa (matiz calculado uma vez por capa em `shrink()`, guardado em `artHues`); **nada animado, sem blur**, e no modo Performance (`data-mode=flat`) some. O teste `data.test.mjs` proíbe `animation`, `@keyframes`, `backdrop-filter` e `filter: blur` no bloco "Biblioteca" do CSS.
* **Armadilhas do WebView 106:** um cartão `<button>` com `display:flex` não estica os filhos (dar `width:100%` ao rodapé); `refresh()` não deve esvaziar a lista numa falha momentânea (mantém a última boa); a lista de estados do Steam é `ready/update/updating/paused` (nunca `downloading`).

## Wi-Fi e cabo (2026-11-27)

* **Como funciona (do PhoneBox, sem mudança no lab):** o celular é pareado **pelo cabo** (o app pede `/api/pair` por USB e renova a cada ~1 min: recebe os IPs do PC, uma chave e a impressão do certificado autoassinado); depois fala HTTPS com o agente na porta `lan.port` (**8812**, escuta `0.0.0.0`) confiando só nesse certificado e mandando a chave. Rotas por Wi-Fi: `Lan.AllowedOverLan` (a interface Alpha usa só as liberadas; `/api/proxy`, `/api/pair` e o editor ficam só locais). **Cabo ligado manda; sem cabo, Wi-Fi sozinho** (`AgentLink`).
* **Para ligar:** (1) uma regra de firewall (`liberar-wifi-firewall.ps1`, o usuário roda; a rede do PC é "Pública", então o Windows barra a entrada); (2) `lan.enabled=true` (editor do agente ou `PUT /api/settings`; o `lab-config.json` já vem assim); (3) **reiniciar o agente pelo script oficial** (`parar-agente.ps1`, depois `iniciar-agente.ps1`): "Requires an agent restart"; (4) deixar o celular uns minutos no cabo para parear. Conferir: `bridge.pcs()` no app lista o PC; `/api/info` mostra `via=Wi-Fi` sem cabo; no log, `live stream opened (phone, Wi-Fi)`.
* **Testado:** TCP do celular à porta, 200/403 com e sem chave, cabo puxado (Wi-Fi em ~1 s) e reconectado (USB em ~2 s): `relatorios/fisico-candidato-2/wifi-cabo/testes.txt`.
* **Armadilhas:** o `ping` do celular ao PC falha (o Windows barra ICMP): teste TCP com `toybox nc -w 3 <ip> 8812` (Android 6 não tem `nc` solto, só `toybox nc`); `run-as` não funciona neste Samsung (não dá para ler as preferências do app: use `bridge.pcs()` via `import('./main.js')` na página de cima); sem o cabo o `adb` cai, então sem foto da tela nem CDP no Wi-Fi; o IP do PC é DHCP: se mudar com o cabo desligado, o Wi-Fi falha até o próximo pareamento pelo cabo (reservar o IP no roteador resolve); o fluxo ao vivo reabre a cada 60 s no Wi-Fi (normal).
* **Desfazer:** `liberar-wifi-firewall.ps1 -Remover` (administrador) e `lan.enabled=false` + reiniciar o agente.

## Detalhado, rede e como conferir os números (D24)

* **Gaming › Detalhado** (`alpha/app.js › advancedView`): 12 indicadores (V3.1) + gráfico; linha pequena opcional (`.tsub`, **não** use `.sub`: é a classe da barra de abas e herda `position:absolute`). Frequência/potência/ventoinha/VRAM total vêm de `state.pc.gpu` (`clock`, `memClock`, `power`, `powerLimit`, `fan`, `vramTotal`). Rede: `rateText()` (B/s, KB/s, MB/s).
* **Como conferir os números do app:** RAM = `Win32_OperatingSystem` (total − livre); CPU = `Win32_PerfFormattedData_Counters_ProcessorInformation` (`PercentProcessorUtility`; o `Get-Counter` com nome em inglês falha num Windows em português); GPU = `nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,power.draw,clocks.gr,clocks.mem,memory.used,fan.speed --format=csv`. Resultado de 27/11: batem (RAM ±0,1 GB, GPU/VRAM/clock/ventoinha idênticos, CPU média igual). Rede só foi comparada com tráfego pequeno.
* **FPS de jogo real:** depois que o usuário abrir o jogo, rodar `PhoneBoxGamesTab.exe --port 8810 --console` (a porta padrão do coletor é a do PhoneBox oficial: nunca sem `--port 8810`); ele envia `POST /api/push/game`; o celular mostra Compacto/Detalhado e o aviso "Jogo detectado". `--test` lista o FPS por PID. A chave `game` do push guarda o último jogo (some da tela em 15 s; é sobrescrita na próxima sessão).

## Testes restantes de 27/11 (mídia, jogo real, aprovações)

* **Mídia real:** `playpause` pelo celular age na sessão do Brave/YouTube Music (SMTC); confira por `GET /api/media` (`playing`, `posMs`) e devolva a faixa ao ponto original com `POST /api/media/seek?ms=<posMs>`. O Spotify exige conectar a conta nas configurações do PC (só o usuário).
* **Jogo real:** abrir pela rota do celular (`POST /api/steam/launch?id=<appid>&widget=gaming/steam-library`) e rodar `PhoneBoxGamesTab.exe --port 8810 --console` (**sempre com `--port 8810`**; sem isso ele fala com o PhoneBox oficial); ao terminar: matar o coletor, `logman stop "PhoneBoxGamesTab-%USERNAME%" -ets`, fechar o jogo com `CloseMainWindow()` (não matar). O menu do Kingdom Hearts roda a 60 fps com GPU em 2–5 %.
* **Aprovações:** `teste-aprovacao-interativa/` (gancho **só do projeto**; `executar.ps1` liga `claude.phoneApprovals` no lab durante a sessão e restaura ao sair). O lab vem com `phoneApprovals=false`: sem ligar, o gancho volta vazio ("Ask on the phone is off"). O gancho só chega ao celular se o fluxo ao vivo do app foi visto nos últimos 5 s.

## Fuso do celular (27/11)

* **Sintoma:** o relógio do J7 ficava **1 h adiantado** (`date` = `-02`). **Causa:** fuso `America/Sao_Paulo` com a base de fusos de 2017 do Android 6, que ainda aplica o horário de verão brasileiro (extinto em 2019); o WebView já dava `-03`.
* **Correção (só configuração):** Configurações › Data e hora › "Data e hora automáticas" desligado › fuso **Buenos Aires** (UTC‑3 fixo), e `settings put global auto_time 1` para manter a hora por NTP (`auto_time_zone=0`). Relógio do sistema = PC (±1 s). `service call alarm 3` é negado ao shell; `run-as` também.
* **Rollback e evidências:** `relatorios/DELTA-FUSO-DO-CELULAR.md` e `relatorios/fisico-candidato-2/fuso-do-celular/`.

## Saudação da Home (D25)

* `greeting(date)` em `alpha/data.js` escolhe pela hora local: 00h a 05h59 **Boa madrugada**, 06h a 11h59 Bom dia, 12h a 17h59 Boa tarde, 18h a 23h59 Boa noite. A Home só chama `greeting(d)`; os limites estão no teste de `desk-hub/tests/data.test.mjs`.
* Para ver outra hora no celular sem mexer no relógio dele: pelo CDP, `w.Date.now=()=>t` (guarde o original antes e devolva depois); `desk-hub` não grava nada disso. Roteiro usado: `relatorios/ferramentas/fase-fisica/saudacao-j7.ps1`.

## Frase por período do dia e avisos (D26)

* `dayPeriod(date)` (em `alpha/data.js`) divide o dia em madrugada 00h–05h59, manhã 06h–11h59, tarde 12h–17h59 e noite 18h–23h59; `greeting` e `quoteOfPeriod` usam o mesmo recorte. Madrugada, manhã e noite têm pacote próprio em `PERIOD_QUOTES` (`alpha/quotes.js`, 14 frases ou mais cada, nenhuma repetida do pacote geral: os testes exigem); a tarde usa o pacote geral `QUOTES`. A frase só muda na virada do período e não se repete em 7 dias dentro de cada período.
* Para acrescentar frases de um período, edite `PERIOD_QUOTES.<periodo>` (mantenha 14 ou mais; autor sempre; texto até 112 caracteres; autor até 34). Para ver outra hora no celular sem mexer no relógio dele, use o roteiro `relatorios/ferramentas/fase-fisica/d26-j7.ps1` (troca `Date.now` só na página por CDP e devolve).
* `command()` não mostra mais "Comando recebido" quando o comando funciona; só as falhas avisam.

## Notícias automáticas, agente A3, Codex e Spotify (27/11)

* **Notícias via Claude (automático):** `atualizar-noticias.ps1` coleta, Claude **Haiku** traduz (sem ferramentas/MCP, ~US$ 0,001 por rodada) e envia ao 8810. Tarefa do Windows `DeskHubAlpha-Noticias` às 07:00 e 19:00 (só seu usuário); log em `%LOCALAPPDATA%\DeskHubAlpha
oticias.log`; desligar com `Unregister-ScheduledTask -TaskName DeskHubAlpha-Noticias -Confirm:$false`.
* **Agente A3** (`candidato-2/agent-A3`): `SystemMonitor.Counted` ignora as camadas de filtro do driver que o .NET 10 lista como Ethernet (a velocidade de rede vinha ~4x maior). Publicar: `dotnet publish agent\PhoneBox.Agent\PhoneBox.Agent.csproj -f net10.0-windows10.0.19041.0 -c Release --no-self-contained -o <pasta>`; trocar só `PhoneBoxAgent.dll`/`.pdb` com `parar-agente.ps1` antes e `iniciar-agente.ps1` depois. Medir sempre com tráfego grande (o erro não aparece em KB/s): 3 `curl.exe -s -o NUL https://proof.ovh.net/files/100Mb.dat` em paralelo e o contador `Get-NetAdapterStatistics -Name Ethernet`. A fonte `speed.cloudflare.com` passou a responder 403.
* **Codex:** o `hooks.json` global é do projeto Aura: não mexer. `codex exec` não pede aprovação; teste real = `desk-hub/teste-aprovacao-codex/` interativo.
* **Spotify no lab:** configuração própria (Redirect URI `http://127.0.0.1:8810/api/controls/spotify/callback` + Client ID em `http://127.0.0.1:8810/` › Control Deck).
* Armadilha do PowerShell: uma função chamada `Rd` é recusada (alias de `Remove-Item`); o iniciar-agente deixa o pipe aberto (o processo filho herda a saída): não use `| Select-Object -Last N` direto, ou ele só termina no timeout.

## Visual D29: cabeçalho em pílula, Sora, escala para mesa e arrastar na biblioteca (27/11)

* **Fonte:** títulos em **Sora** (`alpha/fonts/sora-latin.woff2` + `OFL.txt`); texto em Roboto. Nunca carregar fonte de CDN (teste). Para trocar a fonte de título: troque o arquivo e o `font-family` do bloco "D29" em `alpha-native.css`.
* **Escala:** nenhum texto abaixo de 12 px (teste confere); título de tela 20, título de cartão 13/600, números grandes inalterados. Abas/Repouso 30/28 px com área de toque invisível de 40 px (`::before`): não aumente as caixas, aumente a área de toque.
* **Biblioteca:** arrastar as capas para os lados troca a página (`swipeTo(..., lib)` em `app.js`); bolinhas no cabeçalho em vez de setas. Fora das capas, o deslize lateral continua trocando de aba.
* **Antes de dizer que uma tela está pronta, rode o verificador de vazamento** no J7: `relatorios/ferramentas/fase-fisica/verificar-vazamento.ps1` (fotografa as 16 telas e confere se algo passa da tela/margem ou se sobrepõe; saída em `relatorios/design/`). A tela do J7 é pequena: o que cabe no navegador pode vazar aqui.
* **Armadilha de teste:** o `Wake-App` toca no centro da tela. Com a Biblioteca aberta isso abre o diálogo "Abrir <jogo>?" (nunca confirmar). Acordar o app sempre pela Home.

## Ajustes em três abas (D30, 27/11)

* **Aparência | Repouso | Conexão** (`tabs.settings` em `alpha/app.js`; `settings()` escolhe pela aba). Interruptores com texto "Ligado/Desligado" (`.aj-sw`, `role="switch"`), seletor Studio | Performance (`.aj-seg`), fundos em grade (`.aj-chip`). Os `data-action` não mudaram: roteiros e testes antigos continuam valendo.
* A aba Aparência é curta de propósito (vai crescer). Para acrescentar uma opção: uma `swRow(...)` ou `segRow(...)` na aba certa; o verificador de vazamento confere o encaixe.
* Teste de toque real: `relatorios/ferramentas/fase-fisica/ajustes-toques.ps1` (restaura todos os valores; nunca toca em "Abrir repouso", fundos nem PhoneBox). Mostra também como provar a área de toque invisível: toque alguns px FORA do desenho.

## AI Hub com anéis (D31, 27/11)

* **Cotas:** dois cartões (Claude Code, Codex), cada um com dois anéis (Sessão de 5 h e Semana) desenhados em SVG (`ahRing` em `alpha/app.js`; `stroke-dasharray`). Cor pelo nível: verde até 74 %, âmbar a partir de 75 % ou `severity: warning`, vermelho a partir de 95 % ou `critical`. Sem percentual vindo do agente o anel não é desenhado e aparece "—" (nunca zero inventado). Rodapé: modelo e contexto do Codex, "atualizado há X" (âmbar quando passa de 1 h). Funções puras testadas em `data.js`: `quotaLabel`, `quotaLevel`, `renewIn`, `updatedText`, `ctxPercent`.
* **Sessões:** linhas "C"/"X" com título legível (o Codex usa o fim do nome do projeto: `https-github-com-dono-repo` vira `repo`), estado em português (Trabalhando / Parado / Aguardando você) e "há X". GitHub vira nota de rodapé quando o `gh` não existe no PC.
* **Aprovações:** estado vazio com escudo e explicação; com pedido, o cartão de sempre (`decision:allow|deny:<id>`) e a aba mostra "Aprovações · N".
* Teste de tela sem mexer no agente: sobrescrever `window.fetch` via CDP para devolver um pedido falso em `/approvals` (foto `design/telas-D31/aprovacoes-com-pedido-SIMULADO.png`).
* Armadilhas: (1) `pidof` do Android 6 devolve todos os PIDs; use `ps | grep deskpanel.lab` (script `reabrir-lab.ps1`); (2) `Save-Shot` recusa sobrescrever arquivo existente; (3) `verificar-vazamento.ps1 -Saida` é só o nome da pasta (ex.: `telas-D31-todas`), não um caminho; (4) se o telefone travar (deslize), as fotos saem da tela de bloqueio: confira a primeira foto.

## SimpMusic e vídeo do navegador (D32/D33, agente A4, 27/11)

* **SimpMusic sem credencial** (`agent/PhoneBox.Agent/SimpMusicLibrary.cs`): playlists públicas pela página do canal (descoberto a partir do banco do SimpMusic, `C:\Users\<você>\.simpmusic\db\Music Database`, SQLite lido no lugar, só `queue`, ids de `playlist`/`your_youtube_playlist_list`; a tabela `GoogleAccountEntity` com a sessão **nunca** é aberta); fila "A seguir" = tabela `queue`; tocar = link `simpmusic://watch?v=ID` (só uma música; `playlist?list=` apenas abre a tela). Rotas `/api/simpmusic/state|playlist|play|img` e `/api/screen/frame` estão em `Lan.AllowedOverLan` (o celular recebe 403 de qualquer rota que não esteja ali) e a de capa em `READ_ONLY_IMAGES` do `MainActivity.kt`.
* **Playlists privadas/Curtidas:** só com a conta. A sessão guardada pelo SimpMusic respondeu "não logado" nas duas tentativas e o acesso foi bloqueado pelo sistema de segurança: não tentar de novo sem o usuário liberar. Alternativa oficial: OAuth do Google.
* **Vídeo** (`ScreenShare.cs`): captura só janela de navegador, sob demanda (aba Vídeo aberta), recorte automático pelo movimento (`MotionBox`, testado). `Invoke-Cdp` não espera promessas: guarde o resultado em `w.__x` e leia depois.
* **Armadilhas:** (1) `pidof` do Android 6 não filtra (use `ps | grep`); (2) o `UsbLink`/`Lan` devolve 403 para rotas novas até entrarem na lista; (3) o Kotlin só deixa o `<img>`/`fetch` sem cabeçalho buscar caminhos de `READ_ONLY_IMAGES`; (4) `.card` tem `overflow:hidden` e vence `.minha-classe{overflow-y:auto}`: use `.pai>.card.minha-classe`; (5) o estado play/pause do Brave chega com atraso: espere até 8 s antes de concluir, e **nunca** aperte play/pause "de novo" sem saber qual sessão é a atual (a sessão de mídia muda quando uma pausa); (6) dentro do painel use seletores com `.pagebox.on` (as páginas ficam em cache).

## Tempo do SimpMusic e vídeo no celular (D34/D35, agente A5, 27/11)

* **SimpMusic não publica linha do tempo** na sessão de mídia do Windows (fim=posição=0, nunca atualizada): sem barra real e sem busca. O agente estima (`EstimatedProgress.cs`, duração vinda da fila do próprio SimpMusic) e marca `estimated:true`, `canSeek:false`. Para ver o que um player publica: `scratchpad/smtc` (programa .NET `net10.0-windows10.0.19041.0` que lista `GetTimelineProperties`/controles e mede a latência dos comandos). `MediaMonitor` agora reage a `PlaybackInfoChanged` e, depois de um comando, relê até mudar (a resposta do POST já traz o estado novo).
* **Vídeo no celular:** `VideoLink.cs` acha o vídeo do YouTube pelo título+canal+duração da sessão de mídia do navegador (busca pública; aceita título trocado se canal e duração batem) ou pelo link copiado no PC; o celular toca com `https://www.youtube.com/embed/ID?start=S` (o WebView do J7 tem `mediaPlaybackRequiresUserGesture=false`, então toca sozinho). A captura de janela (`ScreenShare`) virou "Espelhar a janela".
* Cuidados: nunca devolver ao estado "tocando" um vídeo que estava pausado (guarde o estado inicial); só pausar o PC ao transferir quando o app for navegador; fechar o iframe ao sair da aba (`vidStop`).

## Vídeo só com a imagem (D36, agente A6, 27/11)

* A aba Vídeo manda **só o player do YouTube** do Brave (retângulo exato pela acessibilidade do Windows, `System.Windows.Automation`, que exige `FrameworkReference Microsoft.WindowsDesktop.App.WPF` no csproj), pintado pelo próprio Windows (`PrintWindow` flag 2). O som fica no PC; nada é pausado. `crop=video|auto|full`, `title=` escolhe a janela. A resposta 404 traz `note` com o motivo.
* O Chromium pode parar de desenhar uma janela **totalmente coberta** (oclusão): teste com `scratchpad/occl-real.ps1` (cobre a janela do Brave com um formulário e compara os quadros). Conserto único no navegador: `brave://flags/#calculate-native-win-occlusion` = Disabled.
* Cuidado ao apagar blocos grandes do `Program.cs`: a rota `/api/screen/frame` ficava entre dois comentários que usei como limites e foi junto (restaurada). Conferir com `grep api/screen/frame` e uma chamada real depois de qualquer limpeza.
* Estudo de alternativas ao SimpMusic: `relatorios/DELTA-D36-video-so-imagem-e-alternativas-ao-simpmusic.md` (recomendado: ytmdesktop, API Companion v1).

## ytmdesktop (D37, agente A7, 28/11)

* Instalado em `%LOCALAPPDATA%\youtube_music_desktop_app` (instalador oficial, Squirrel `--silent`). A API Companion (porta 9863, token em `%LOCALAPPDATA%\DeskHubAlpha\ytmd-token.json`) foi autorizada pelo usuário: `POST /api/v1/auth/requestcode` (`appId deskhub-alpha`) → `POST /api/v1/auth/request` com o código (a janela do app pede a aprovação) → token. Limites: `/state` 1 por 5 s, `/playlists` 1 por 30 s, `/command` 2 por s; por isso o agente usa o canal em tempo real (`/api/v1/realtime`, Socket.IO, `state-update`).
* Playlists/Player: `YtmDesktop.cs`; transporte e linha do tempo pela sessão de mídia do Windows (o ytmdesktop publica duração e posição reais, ao contrário do SimpMusic). Nome do player: "YT Music".
* Armadilha: depois de `changeVideo`, a música só toca sozinha se o usuário já clicou em ▶ uma vez dentro do app desde que ele abriu.
* Teste: `relatorios/ferramentas/fase-fisica/ytm-teste.ps1` (só adianta a barra quando a sessão atual é "YT Music"; pausa/retoma apps pelo nome com `scratchpad/smtc`: `dotnet run -c Release --no-build -- pause <parte-do-AUMID>`).

## SimpMusic removido (28/11, a pedido do usuário)

* Desinstalado o pacote do Windows (`Simpmusic_2.7.0.0`) e movidos para a **Lixeira**: `C:\Users\<você>\.simpmusic` (banco, logs, configurações), `Downloads\SimpMusic-Windows-installer` e `Downloads\simpmusic-utils-chrome-extension` (se a extensão estiver carregada no Brave, remova-a em brave://extensions). O protocolo `simpmusic://` saiu junto. O usuário já tinha saído das contas dentro do app.
* O Desk Hub **não depende mais** dos dados do SimpMusic: as capas das playlists públicas agora partem dos ids que o ytmdesktop informa (`SimpMusicLibrary.Seed`), e a rota `/api/simpmusic/playlist` (músicas das playlists públicas) e `/api/simpmusic/img` (capas) continuam, porque usam só a página pública do YouTube Music. O código de fila/tocar do SimpMusic ficou inerte (responde `installed=false`).

## Jogo fora do Steam não aparecia (28/11, League of Legends)

* **Causa:** o Gaming › Compacto/Detalhado só mostra jogo quando o **coletor de quadros** (`PhoneBoxGamesTab.exe --port 8810`, ETW passivo) está rodando; ele **não inicia sozinho**. Sem ele o agente não tem o item `push.items.game` e a tela diz "Nenhum jogo detectado". O LoL não é Steam, então a Biblioteca (só Steam) também não o lista.
* **Conserto do momento:** iniciei o coletor (`work/DeskHub-Android/phase-03a/games-isolado/bin/Release/net10.0-windows/PhoneBoxGamesTab.exe --port 8810`, janela oculta): detectou "League of Legends (TM) Client" (DXGI, ~135 fps) e o celular mostrou o "Jogo detectado". Para parar: `Stop-Process -Name PhoneBoxGamesTab` (o coletor encerra a sessão ETW dele).
* **D38:** a capa do jogo sem Steam agora é o **ícone do próprio executável** (o coletor manda em `g.icon`), e o desenho padrão é o controle (era uma nota musical por engano).

## Coletor de quadros automático (agente A9, 28/11)

* O agente agora **sobe o coletor sozinho** (`GamesCollector.cs`): confere a cada 20 s e inicia `agent\collector\PhoneBoxGamesTab.exe --port <porta do agente>` se não houver um rodando. Só inicia se `.exe` **e** `.dll` forem exatamente o build verificado (SHA-256 fixado no código: exe `ebec86da…`, dll `02a0cb8d…`); com arquivo diferente ele **recusa** (`Tampered`). Para desligar: criar o arquivo vazio `agent\collector\disabled`. O coletor morre junto com o agente (Job Object, mesmo se o agente for morto) e, na parada limpa, a sessão ETW `PhoneBoxGamesTab-<usuário>` também é encerrada.
* Testado: sobe sozinho com o agente (pai = agente), volta em ~8 s se for fechado, e some junto com a sessão ETW ao parar o agente com `parar-agente.ps1`.
* Limite: "automático" = sempre que o agente roda. O agente em si ainda é iniciado pelos scripts (`iniciar-agente.ps1`); ele não sobe sozinho com o Windows (isso seria uma tarefa agendada à parte).
* Origem do coletor: `lucasaz/phonebox-games-tab @594dc716` (MIT), compilado de cópia limpa (fase 03A).

## Agente liga junto com o Windows (27/11/2026)
* Tarefa agendada do usuário (sem administrador): **`DeskHubAlpha-Agente`**, gatilho "ao entrar no Windows" (usuário comum do Windows, nível Limitado, sem limite de tempo, até 3 reinícios em caso de falha).
* Ela roda `iniciar-no-logon.ps1` (pasta `run-candidato-2`): espera 20 s, **só inicia se a porta 8810 estiver livre**, chama `iniciar-agente.ps1 -Serial <número de série do aparelho>` e registra em `logon.log` (texto simples, sem tokens). O coletor de FPS sobe junto com o agente.
* Não usa a porta 8765, não mexe no perfil do PhoneBox oficial, no firewall nem reinicia o servidor ADB.
* Testado: com o agente já de pé a tarefa registra "a porta 8810 já está em uso: nada a fazer" e não duplica nada.
* **Remover:** `Unregister-ScheduledTask -TaskName DeskHubAlpha-Agente -Confirm:$false`. **Desligar sem remover:** `Disable-ScheduledTask -TaskName DeskHubAlpha-Agente`.
* Parar o agente continua sendo só por `parar-agente.ps1` (a tarefa não reinicia o agente depois de uma parada limpa).

## D39: o LoL sumia dos FPS no celular (27/11/2026)
* Causa: o relógio do J7 estava 4,5 s atrasado em relação ao PC e a tela descartava registros "do futuro" (> 3 s). O agente/coletor detectavam o jogo normalmente (registro de 1 s, 20 min).
* Correção só na interface (`alpha/data.js`): aprende a diferença de relógio com o `at` que o agente põe em cada item de push, mede a validade de 15 s no relógio do agente, tolera 15 s de "futuro" (GitHub: 30 s). Teste novo; UI 53/53. APK D39 instalado (rollback D38). Relatório: `relatorios/DELTA-D39-relogio-do-celular-e-inicio-com-o-windows.md`.

## D40 + D41 + agente A10 (28/11/2026)
* Biblioteca lista também os jogos fora da Steam que o coletor viu (`OtherGames.cs`; só leitura, ícone do programa + FPS médio). `agent\collector\include.txt` trata o LoL como jogo mesmo em janela.
* Limpeza do SimpMusic: sem leitor de banco, sem `simpmusic://`, sem fila dele; só as playlists públicas do YouTube Music como reserva.
* D41: Mixer (% + saída em uso), Deck (blocos menores), Foco com − e +, Planner (estados vazios), Daily em dourado, Aparência com "Cor por tela" e prévia.
* A tarefa `DeskHubAlpha-Agente` subiu o agente do zero no logon de 28/11. `verificar-vazamento.ps1` agora acorda o app sempre pela Home.
* Relatório: `relatorios/DELTA-D40-D41-A10-fechamento-dos-pontos-abertos.md`.

## D42 (28/11/2026): Ajustes
* O botão de Ajustes é uma engrenagem (era um símbolo de sol) e mostra a mesma barrinha de "tela atual" das outras telas do menu.

## D43 (28/11/2026): Home, disposição B
* Relógio + frase + 4 métricas em cima; player em faixa alta embaixo (capa 128, botões 42/56 px, volume na linha dos controles). `relatorios/DELTA-D43-home-player-embaixo.md`.
