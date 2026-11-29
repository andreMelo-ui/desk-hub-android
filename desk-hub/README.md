# Desk Hub Alpha 0.1

**English, in short:** an alpha fork of [PhoneBox](https://github.com/ersinkoc/phonebox) (MIT, v0.9.30) that turns an old Android phone into a landscape
desk panel for a Windows PC: home, gaming (library and real FPS), media, AI tools, control deck and a daily planner. It runs as a separate "lab" app
and never touches the official PhoneBox install. Everything below is in Brazilian Portuguese.

Um painel de mesa para um celular Android antigo (testado em um Galaxy J7, Android 6, tela 1280×720 na horizontal), ligado por **USB** a um PC com Windows.
É um fork alpha do PhoneBox: o aplicativo é instalado **ao lado** do PhoneBox oficial (`net.oxog.phonebox.deskpanel.lab`) e o agente usa a **porta 8810**
(o PhoneBox oficial usa a 8765). Nada do oficial é substituído, e este projeto **não é afiliado** ao PhoneBox.

> **Estado: alpha.** Funciona de ponta a ponta no aparelho de teste. Leia os [limites conhecidos](#limites-conhecidos) antes de usar.

## O que tem

| Tela | O que mostra |
|---|---|
| **Home** | relógio, frase do período do dia, 4 métricas do PC (toque abre o detalhe) e o player de música |
| **Gaming** | biblioteca da Steam e de jogos fora dela, painel compacto e detalhado com FPS, frametime, 1 % baixo, GPU, temperatura, potência (dados reais; sem dado aparece "—", nunca zero inventado) |
| **Mídia** | player do ytmdesktop (play, pausa, busca, volume, playlists), mixer por aplicativo e saída de áudio, vídeo do navegador |
| **AI Hub** | cotas, sessões e **aprovações** do Claude Code / Codex pelo celular |
| **Deck** | atalhos do PC |
| **Daily** | Planner (próximo compromisso, agenda por dia, checklist do Notion), Foco (pomodoro), Utilidades (horas, clima, Lua) e News (manchetes; o toque abre a matéria no PC) |
| **Ajustes** | aparência (modo, animações, cor de cada tela), repouso e conexão |

Princípios: **dados reais ou "—"**, nada de digitar no celular, segredos só no PC, e cada versão com prova e como voltar atrás.

## Como instalar (resumo)

Requisitos: Windows 11, **.NET 10 Runtime** (o agente não vem com o .NET dentro), `adb` (platform-tools) e um celular Android com a **depuração USB** ligada.

1. **Agente** (PC): `dotnet publish agent/PhoneBox.Agent/PhoneBox.Agent.csproj -f net10.0-windows10.0.19041.0 -c Release --no-self-contained -o <pasta>` e inicie com
   `desk-hub/iniciar-agente.ps1 -Adb <caminho do adb.exe> -Serial <número de série do aparelho>`.
   Para ligar junto com o Windows, use uma tarefa agendada do usuário que rode o script de início (veja `desk-hub/LEIA-ME-LAB.md`).
2. **Aplicativo** (celular): `cd android && ./gradlew :app:assembleDebug` e instale com `desk-hub/j7-lab.ps1 -Mode Install ...` (confere a assinatura e o hash).
3. **Configuração** no PC: `http://127.0.0.1:8810/settings` (só local). Lá ficam o Notion e os calendários.

O guia completo do laboratório, com todos os scripts, está em [`LEIA-ME-LAB.md`](LEIA-ME-LAB.md).

### Notion (checklist)

1. Em notion.so/profile/integrations crie uma integração interna e copie o token.
2. No banco de tarefas: **•••› Conexões** e adicione a integração.
3. Na página de configuração do agente, seção **Notion**, cole o token e o link do banco (ou use `conectar-notion/conectar-notion.ps1`, que lê o token de um TXT, guarda no agente e **apaga o token do TXT**).

O banco precisa ter um título e uma coluna de **Caixa de seleção**, **Status** ou **Seleção** com uma opção "Feito/Concluída". O celular só **mostra e marca**; não cria tarefas.

### Google Agenda

No Google Agenda: Configurações › sua agenda › **Integrar agenda** › "Endereço secreto no formato iCal". Cole na seção **Calendários** da página de configuração do agente. O endereço é
um segredo: não o publique nem o coloque em nenhum arquivo do repositório.

Se algo não estiver conectado, os cartões do Planner mostram **Conectar no PC**, que abre a página certa no computador.

## Privacidade e segurança

* **Nenhum segredo vai para o celular**: token do Notion, endereço secreto do Google Agenda, chave da Steam e token do ytmdesktop ficam no agente (e saem redigidos de qualquer leitura de configuração feita por scripts).
* O agente **não é exposto à internet**. Fala só com `127.0.0.1` e com o celular (USB, ou Wi-Fi na rede local com a chave de pareamento do PhoneBox).
* O celular só pede ao agente coisas de uma lista fixa; abrir uma matéria ou a página de configuração no PC usa **o id** de algo que o próprio agente listou, nunca um endereço enviado pelo celular.
* O coletor de FPS é passivo (ETW). Nenhuma injeção em jogos, nenhuma mudança nas proteções do Windows, sem administrador.
* Veja também [`PRIVACY.md`](../PRIVACY.md) e [`SECURITY.md`](../SECURITY.md) do PhoneBox.

## Limites conhecidos

* **Primeiro pareamento:** depois de instalar (ou reinstalar) o aplicativo no celular, a tela fica em "Sem conexão" por alguns minutos (medido: cerca de 2 min 45 s) até o agente reconhecer o app novo e entregar a chave USB sozinho. Não precisa fazer nada; as preferências do app (cores, repouso) voltam ao padrão.
* **Aparelho antigo:** em alguns momentos, por 3 a 4 segundos, aparecem códigos minúsculos num canto da tela e há *flicker* em alguns widgets. Foi visto no Galaxy J7 (Android 6, WebView 106); não foi investigado e é provável que seja do aparelho.
* **Spotify** aparece como indisponível sem a conexão no agente (o foco de música é o ytmdesktop, que precisa de **um clique em ▶** no próprio app a cada vez que abre).
* **Aprovações interativas** (Claude Code / Codex) foram testadas com um "celular" emulado e com decisões reais por toque no J7, mas o teste completo com sessões reais dos dois programas ficou **pendente**.
* **Steam:** depois de fechar um jogo o Steam pode deixar o `RunningAppID` preso; o aviso "Jogo detectado" só nasce do FPS ao vivo do coletor.
* **News:** as manchetes traduzidas (vindas por `/api/push/claude-news`) não trazem link e **não abrem**; só as fontes configuradas no agente abrem.
* **Horas:** o primeiro relógio e o título do clima seguem o fuso do clima configurado no agente; o segundo relógio é sempre Nova York.
* **Frases da Home:** a atribuição dos autores não foi revisada.
* Sem Google Tarefas; a agenda é só por endereço iCal; um único banco do Notion; o celular não escreve nada além de marcar/desmarcar tarefa.
* O J7 mostra uma tela de "Abrir jogo?" do Android se um jogo for iniciado pelo celular. O app **nunca confirma** esse pedido sozinho.

## Desenvolvimento e verificação

```powershell
node --test desk-hub/tests/data.test.mjs                        # interface: lógica dos dados + checagem de sintaxe de todos os arquivos
dotnet test agent/PhoneBox.Agent.Tests                          # agente
pwsh desk-hub/tests/...                                         # roteiros de teste no aparelho (veja LEIA-ME-LAB.md)
```

Interface: JavaScript e CSS simples em `android/app/src/main/assets/www/alpha/` (sem framework). Agente: C# (.NET 10) em `agent/PhoneBox.Agent`.
Regra de ouro: depois de **toda** mudança visual, rodar a verificação das 20 telas no aparelho (nada cortado, texto ≥ 12 px).

Avisos de terceiros: [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md). Licença: MIT (herdada do PhoneBox).
