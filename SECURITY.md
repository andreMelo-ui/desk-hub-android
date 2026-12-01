# Política de segurança / Security policy

## Como relatar uma vulnerabilidade do Desk Hub Android

Use o **relato privado do GitHub** deste repositório: aba **Security › Report a vulnerability**, ou direto em
[github.com/andreMelo-ui/desk-hub-android/security/advisories/new](https://github.com/andreMelo-ui/desk-hub-android/security/advisories/new).
**Não abra uma issue pública** para uma vulnerabilidade.

Conte a versão (por exemplo `0.1.0-alpha`), o Windows e o celular, como reproduzir e qual é o impacto.
**Não inclua** tokens, chaves, o endereço secreto do Google Agenda, nem conversas ou sessões pessoais.

*English:* please use this repository's private vulnerability reporting (Security › Report a vulnerability) and do not
open a public issue. Include the version, operating system, steps to reproduce and impact, and never any tokens, keys or
personal data.

## O que esperar

O Desk Hub é um projeto **alpha** mantido por uma pessoa. As correções de segurança vão para a **versão mais nova**:
instale o app do celular e o agente do PC juntos quando uma correção mexer nos dois lados.

## O que já protege o Desk Hub

O Desk Hub pode executar atalhos do PC (Control Deck) e controlar aplicativos locais. Por isso o agente escuta só em
`127.0.0.1`, fala com o celular pelo túnel USB com chave ou, se você ligar, pela conexão Wi-Fi autenticada com TLS fixado,
e nunca é exposto à internet. Widgets HTML personalizados rodam isolados e só podem usar a interface de mensagens
documentada. Os segredos (token do Notion, endereço do Google Agenda, chave da Steam) ficam no PC e saem redigidos de
qualquer leitura de configuração. Detalhes na seção "Privacidade e segurança" do [README](README.md).

## Vulnerabilidades que são do PhoneBox original

O Desk Hub é um fork do [PhoneBox](https://github.com/ersinkoc/phonebox) (MIT). Uma falha que exista no código do PhoneBox
**sem relação com as mudanças do Desk Hub** pode também ser relatada ao projeto original, pelo
[relato privado dele](https://github.com/ersinkoc/phonebox/security/advisories/new).
