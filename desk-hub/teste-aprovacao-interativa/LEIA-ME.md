# Teste de aprovação real, no celular (Claude Code interativo) — só desta pasta

O que é: o Claude Code que você abrir **dentro desta pasta** manda os pedidos de permissão para o agente do laboratório (porta 8810) e o
celular mostra o cartão "Permitir uma vez / Negar". O gancho vive em `.claude/settings.json` **desta pasta**; nada em `~/.claude` ou `~/.codex`
é alterado, e as outras sessões do Claude não são afetadas.

## Como fazer (2 minutos)
1. Deixe o celular ligado ao PC (cabo ou Wi-Fi), com o app do laboratório aberto na tela (o pedido só vai para o celular se ele foi visto nos últimos 5 s).
2. No PowerShell: `pwsh -File "<esta pasta>\executar.ps1"` (ele abre `claude` com `--setting-sources project`).
3. No Claude Code, peça: `Use a ferramenta Bash para rodar exatamente: echo ok > teste.txt`
4. No celular: **AI Hub › Aprovações**. O cartão mostra "Claude Code", "Run a command", o comando e o tempo restante. Toque em **Permitir uma vez**.
   Esperado: o Claude Code segue e cria `teste.txt`. Repita e toque **Negar**: ele não cria o arquivo e diz que foi negado.
5. Deixe passar do tempo sem tocar: o Claude Code volta a perguntar no terminal (é o esperado).
6. Para encerrar: `/exit` no Claude Code e apague esta pasta.

## Se algo não aparecer
* O log do agente (`%LOCALAPPDATA%\DeskHubAlpha\agent.log`) diz "permission prompt left to the computer" quando nenhum celular foi visto.
* Rota usada: `POST /api/hooks/claude/permission` (a mesma dos testes automáticos de 26/11: 40/40 e Claude Code real em modo `-p`).
* Isto **não** testa o Codex (ele usa outro arquivo de gancho global, `~/.codex/hooks.json`); isso só com sua autorização e cópia de segurança.
