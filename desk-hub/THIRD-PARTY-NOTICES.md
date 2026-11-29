# Avisos de terceiros: Desk Hub Alpha

Este arquivo cobre o que o **Desk Hub Alpha** acrescenta ao PhoneBox. Os avisos do próprio PhoneBox e do agente (.NET, QRCoder, NAudio…) continuam em
[`agent/PhoneBox.Agent/THIRD-PARTY-NOTICES.txt`](../agent/PhoneBox.Agent/THIRD-PARTY-NOTICES.txt) e a licença do projeto em [`LICENSE`](../LICENSE) (MIT).

## Código e arquivos que vão junto

| Item | Onde | Licença | Origem |
|---|---|---|---|
| **PhoneBox** (base deste fork, v0.9.30) | todo o repositório | MIT | https://github.com/ersinkoc/phonebox |
| **Sora** (fonte dos títulos) | `android/app/src/main/assets/www/alpha/fonts/sora-latin.woff2` | SIL Open Font License 1.1 (texto em `alpha/fonts/OFL.txt`) | © 2019 The Sora Project Authors, https://github.com/sora-xor/sora-font |
| **Lucide** (ícones: engrenagem, abrir link, clima, gota, sol…) | `android/app/src/main/assets/www/alpha/icons.js` (caminhos SVG) | ISC | https://lucide.dev, https://github.com/lucide-icons/lucide |
| **PhoneBoxGamesTab** (coletor passivo de FPS por ETW, programa separado) | não está no repositório; o agente só o inicia se os dois arquivos forem **byte a byte** a versão conferida (SHA-256 fixo em `GamesCollector.cs`) | MIT | https://github.com/lucasaz/phonebox-games-tab, commit `594dc716…` |

O coletor é um programa à parte: escuta os eventos de apresentação de quadros que o próprio Windows publica (ETW), **não injeta nada em jogos** e não
precisa de administrador. Para desligá-lo, crie um arquivo chamado `disabled` na pasta `collector` do agente.

## Serviços de internet que o app consulta (sem chave de API)

| Serviço | Para quê | Observação |
|---|---|---|
| Open-Meteo (https://open-meteo.com) | clima e previsão em Utilidades | o celular envia só a latitude e a longitude configuradas no agente; dados sob CC BY 4.0 |
| Frankfurter (https://frankfurter.dev) | dólar e euro em reais (referência do BCE) | diário, não é cotação ao vivo |
| CoinGecko (https://www.coingecko.com) | Bitcoin e Ethereum em reais | plano gratuito, com atribuição ("Powered by CoinGecko") |
| Notion API (https://developers.notion.com) | checklist do Planner | só pelo agente, com o token do próprio usuário; nunca pelo celular |
| Google Agenda, endereço secreto iCal | agenda do Planner | só pelo agente; o endereço é um segredo do usuário e fica só no PC |

## Programas do usuário com os quais o agente conversa (não vão junto)

* **ytmdesktop** (YouTube Music Desktop App 2.x), pela API local "Companion" com token do usuário.
* **Steam**, lendo os arquivos locais da biblioteca; **Wallpaper Engine**, apenas pela lista de aplicativos.
* **Claude Code / Codex**, pelos ganchos (hooks) de aprovação do PhoneBox.

## Frases da Home

`alpha/quotes.js` traz frases curtas com o nome do autor, como citações. **A atribuição de cada frase ainda não foi revisada** (ver as limitações no README).
