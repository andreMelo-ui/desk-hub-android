# Teste de aprovação com o Codex, no celular (só desta pasta)

Por que existe: o `codex exec` (modo automático) não consegue pedir aprovação nesta versão (0.170), e o `hooks.json` global do Codex é do seu projeto Aura (não vou mexer nele).
Então o teste é interativo, com o gancho só desta pasta (`.codex\hooks.json`). Nada em `~/.codex` é alterado por mim; só o Codex grava a confiança que VOCÊ der.

1. Deixe o app do laboratório aberto no celular (cabo ou Wi-Fi).
2. No PowerShell: `pwsh -File "<esta pasta>\executar.ps1"`
3. No Codex: confie na pasta; digite `/hooks` e confie no gancho PermissionRequest.
4. Peça: `Run echo ok > teste.txt` (a pasta é somente leitura, então ele pede aprovação).
5. No celular: AI Hub > Aprovações > Permitir uma vez. Esperado: o Codex segue e cria `teste.txt`. Repita e toque Negar: não cria.
6. `/exit` para sair; o script devolve a chave do celular ao valor anterior. Para apagar a confiança dada, remova esta pasta de `[projects]` no `~/.codex/config.toml` (ou me peça).
