# Instalar o Desk Hub Android com uma IA (ou na mão)

Este guia serve para **uma pessoa** e para **uma IA que ajuda a pessoa** (Claude, ChatGPT, Codex, Gemini… o assistente que você preferir).
O caminho recomendado é deixar a IA conduzir, passo a passo, com você olhando o celular e aprovando cada instalação.

> **English:** this guide installs Desk Hub Android (an old Android phone as a desk panel for a Windows PC). The prompt below works with any AI assistant.
> Everything in this file is also valid for a human following it by hand. Phone: enable USB debugging and plug it in; PC: run `pwsh -File desk-hub\instalar.ps1`.

## O que você precisa

* **PC com Windows 11** e internet.
* **Celular Android** (6.0 ou mais novo; o painel foi desenhado para telas 16:9 na horizontal, testado em 1280×720) e um **cabo USB que transmite dados** (não só de carga).
* ~10 minutos.

## Opção A (recomendada): peça para uma IA instalar

1. Abra o seu assistente (Claude, ChatGPT, Codex ou outro) numa conversa que **possa rodar comandos no seu PC** (Claude Code, Codex CLI, o modo de agente do ChatGPT/Gemini, ou qualquer terminal em que você cole os comandos que ela sugerir).
2. Cole este texto, **com o link do repositório**:

```text
Você é meu assistente de instalação. Instale o Desk Hub Android neste PC com Windows 11 e no meu celular Android, seguindo o guia
https://github.com/andreMelo-ui/desk-hub-android/blob/main/desk-hub/INSTALAR-COM-IA.md (leia o arquivo inteiro antes de começar).

Regras:
- Faça um passo por vez e me mostre o resultado de cada comando.
- Peça a minha confirmação antes de instalar qualquer programa (PowerShell 7, .NET 10, platform-tools do Android).
- Não reinicie o servidor ADB (nada de "adb kill-server"), não mexa no firewall e não desligue o antivírus.
- NUNCA peça, leia ou digite senhas, tokens ou chaves minhas. Se algo precisar de uma chave (Notion, Google Agenda), me diga onde colar eu mesmo.
- Use somente o instalador `desk-hub/instalar.ps1`. Os arquivos `setup.ps1` e `setup.sh` da raiz do repositório são do PhoneBox original e NÃO devem ser executados.
- Se algo falhar, diagnostique com as mensagens e o log antes de tentar outra coisa.
- Comece conferindo se o celular está conectado por USB com a Depuração USB ligada.
```

3. Siga o que a IA pedir (normalmente: ligar a Depuração USB no celular e tocar em "Permitir" quando o celular perguntar).

## Opção B: na mão, passo a passo

### 1. No celular: ligar a Depuração USB

1. **Configurações › Sobre o telefone** (em alguns aparelhos: *Informações do software*) e toque **7 vezes** em **Número da versão** (ou *Versão da compilação*). Aparece "Você agora é um desenvolvedor".
2. Volte e abra **Opções do desenvolvedor** (em *Configurações*, às vezes dentro de *Sistema*). Ligue a chave geral, depois **Depuração USB**.
3. Aparelhos Xiaomi/Redmi/POCO: ligue também **Instalar via USB** e **Depuração USB (configurações de segurança)**. Samsung com Android 14 ou mais novo: se houver **Auto Blocker**, desligue-o (ele bloqueia comandos por USB).
4. Deixe a **tela desbloqueada** e o **brilho/tempo de tela** alto durante a instalação.

### 2. Conectar o cabo

1. Ligue o cabo **direto numa porta do PC** (sem hub).
2. No celular, a notificação "Carregando este dispositivo por USB" deve estar em **Transferência de arquivos (MTP)** (não em "Somente carregar").
3. Aparece a janela **"Permitir depuração USB?"**: marque **"Sempre permitir neste computador"** e toque em **Permitir**.

### 3. No PC: PowerShell 7 e o instalador

Abra o **Terminal** (ou PowerShell). Se `pwsh --version` não funcionar, instale o PowerShell 7:

```powershell
winget install --id Microsoft.PowerShell -e
```

Baixe o instalador (**leia o arquivo antes de rodar**, é um script de texto) e confira os pacotes sem instalar nada:

```powershell
mkdir $env:USERPROFILE\DeskHub -Force | Out-Null; cd $env:USERPROFILE\DeskHub
Invoke-WebRequest https://raw.githubusercontent.com/andreMelo-ui/desk-hub-android/main/desk-hub/instalar.ps1 -OutFile instalar.ps1
pwsh -File .\instalar.ps1 -SoVerificar
```

Se tudo estiver certo (celular encontrado, pacotes baixados com SHA-256 conferido), rode a instalação completa:

```powershell
pwsh -File .\instalar.ps1
```

O instalador, nesta ordem:

| Passo | O que faz | Pede confirmação? |
|---|---|---|
| 1 | confere o **.NET 10** (o agente precisa dele) e oferece instalar pelo winget | sim |
| 2 | procura o **adb**; se não achar, oferece baixar o platform-tools do Google | sim |
| 3 | procura **um** celular com a depuração autorizada e mostra o modelo e a tela | não |
| 4 | baixa o app e o agente da última *release* e **confere o SHA-256** de cada um (se não bater, apaga e para) | não |
| 5 | instala o app no celular (pacote `net.oxog.phonebox.deskpanel.lab`, que convive com o PhoneBox oficial) | não |
| 6 | extrai e inicia o agente no PC (porta 8810, só local) e oferece ligá-lo ao entrar no Windows | sim (tarefa agendada) |
| 7 | abre o app no celular | não |

### 4. Esperar o pareamento

O celular fica em **"Sem conexão" por até uns 3 minutos**: o agente e o app se reconhecem sozinhos pelo cabo. Quando o canto da tela mostrar **"USB"**, está funcionando. Não precisa fazer nada.

## Depois de instalar

* **Notion (checklist) e Google Agenda:** no Planner, toque em **Conectar no PC**, ou abra `http://127.0.0.1:8810/settings` no PC. **Cole os tokens/endereços você mesmo na página**; eles ficam só no PC.
* **FPS dos jogos:** o agente acompanha os jogos sozinho (leitura passiva do Windows, sem mexer nos jogos).
* **Wi-Fi em vez de cabo (opcional):** é uma mudança do sistema (regra de firewall) que só **você** deve aprovar; veja `desk-hub/LEIA-ME-LAB.md`.

## Se algo der errado

| Sintoma | O que fazer |
|---|---|
| `Nenhum celular pronto` | Cabo de dados, porta direta no PC, Depuração USB ligada, tela desbloqueada, aceitar o aviso no celular. |
| Aparelho `unauthorized` | Olhe o celular e toque **Permitir** na janela "Permitir depuração USB?". Se não aparece: *Opções do desenvolvedor › Revogar autorizações de depuração USB*, desconecte e conecte de novo. |
| `O adb não respondeu em 15 s` | O servidor ADB está travado ou ocupado por outro programa. Feche o Android Studio/outros e, **só se você decidir**, rode `adb kill-server` e tente de novo. O instalador nunca faz isso por você. |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | Já havia o app com outra assinatura: `adb -s <série> uninstall net.oxog.phonebox.deskpanel.lab` e rode de novo (isso **não** mexe no PhoneBox oficial). |
| Falta .NET | Responda **s** ao instalador, ou `winget install Microsoft.DotNet.DesktopRuntime.10` e `winget install Microsoft.DotNet.AspNetCore.10`. |
| Porta 8810 ocupada | Outro programa usa a porta: rode com `-Porta 8830` (e abra `http://127.0.0.1:8830/settings`). |
| Continua "Sem conexão" depois de 5 min | Veja `%LOCALAPPDATA%\DeskHubAlpha\agent.log` (últimas 30 linhas). Reconecte o cabo e espere mais 3 min. Aparelhos com tela fora de 16:9 podem ficar cortados (o painel é 640×360 px de CSS). |
| Tela preta no celular | Desbloqueie a tela, reabra o app (`adb shell am start -n net.oxog.phonebox.deskpanel.lab/net.oxog.phonebox.deskpanel.MainActivity`). |

## Desinstalar

```powershell
adb -s <série> uninstall net.oxog.phonebox.deskpanel.lab          # só o app do Desk Hub
Invoke-RestMethod -Method Post http://127.0.0.1:8810/api/quit      # para o agente
Unregister-ScheduledTask -TaskName DeskHub-Agente -Confirm:$false  # se você ligou o início com o Windows
Remove-Item -Recurse $env:LOCALAPPDATA\DeskHub                     # arquivos baixados e o agente
```

## Regras para a IA que está instalando (resumo)

1. Um passo por vez; mostrar o resultado de cada comando; parar e perguntar quando algo não for o esperado.
2. Confirmar com a pessoa **antes** de instalar programas ou baixar arquivos que o instalador não baixa sozinho.
3. Nunca reiniciar o servidor ADB, nunca mexer no firewall, nunca desativar proteções do Windows, nunca expor o agente na internet.
4. Nunca pedir, ler ou digitar segredos (tokens do Notion, endereço secreto do Google Agenda, senhas). A pessoa cola na página de configuração do agente.
5. Não apagar nem sobrescrever nada fora de `%LOCALAPPDATA%\DeskHub`. O PhoneBox oficial (porta 8765, pacote `net.oxog.phonebox.deskpanel`) **não é tocado**.
6. Se o instalador disser que um SHA-256 não confere, **parar** e avisar a pessoa. Não instalar.
7. Nunca executar o `setup.ps1` nem o `setup.sh` da raiz do repositório: instalam o PhoneBox original, não o Desk Hub.
