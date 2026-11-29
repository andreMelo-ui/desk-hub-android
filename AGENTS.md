# Para assistentes de IA (Claude, ChatGPT, Codex…) que abriram este repositório

Este é o **Desk Hub Android**: um painel de mesa para um celular Android antigo, ligado por USB a um PC com Windows (fork alpha do PhoneBox, MIT).

* **Se a pessoa pediu para instalar:** siga **[`desk-hub/INSTALAR-COM-IA.md`](desk-hub/INSTALAR-COM-IA.md)** do começo ao fim. Um passo por vez, mostrando os resultados, confirmando antes de instalar qualquer coisa.
* **Regras que valem sempre:** não reiniciar o servidor ADB, não mexer no firewall nem nas proteções do Windows, não expor nada na internet, nunca pedir/ler/digitar segredos (tokens do Notion, endereço secreto do Google Agenda, senhas), não tocar no PhoneBox oficial (porta 8765, pacote `net.oxog.phonebox.deskpanel`).
* **Se a pessoa pediu para mexer no código:** leia [`desk-hub/README.md`](desk-hub/README.md) e [`desk-hub/LEIA-ME-LAB.md`](desk-hub/LEIA-ME-LAB.md). Interface em `android/app/src/main/assets/www/alpha/` (JS/CSS puro); agente em `agent/PhoneBox.Agent` (C#, .NET 10). Testes: `node --test desk-hub/tests/data.test.mjs` e `dotnet test agent/PhoneBox.Agent.Tests`. Depois de toda mudança visual, conferir as 20 telas (nada cortado, texto ≥ 12 px). Dados inventados para ver o painel sem celular: `python desk-hub/demo/demo-server.py`.

English: to install, follow `desk-hub/INSTALAR-COM-IA.md` step by step; never ask for or type the user's secrets; never restart the ADB server or touch the firewall.
