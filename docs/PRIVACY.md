# Privacidade

O AEGIS serve uma casa e um dono. Não tem telemetria própria nem envia dados ao autor. Este documento diz o que guarda, durante quanto tempo e o que sai do servidor.

## O que fica guardado

| Dados | Duração |
| --- | --- |
| Leituras do servidor | 8 dias completas, 400 dias em médias por hora |
| Leituras do quarto | 90 dias |
| Equipamentos da rede: nome, fabricante, IP e referência do MAC | Até 90 dias sem serem vistos. Os que classificaste ficam |
| Entradas e saídas de um equipamento | 7 dias, só onde as ligaste |
| Rotina por hora de um equipamento | 5 semanas, só onde a ligaste. Nos outros, 2 dias para a percentagem de 24 horas |
| Número de equipamentos presentes, sem dizer quais | 35 dias |
| Entradas no dashboard | 7 dias |
| Tamanho das bases e estado dos discos | 400 dias |
| Incidentes | 90 dias. As notas saem com o incidente, depois de 20 encerrados |
| Relatórios, decisões simuladas e entregas do Telegram | 90 dias |
| Backups cifrados | 3 recentes, 7 diários, 4 semanais e 6 mensais |

O MAC completo não chega ao dashboard: vê só uma referência e os dois últimos caracteres. O Pi-hole guarda os domínios consultados segundo as suas próprias definições.

O Vault mostra, procura, descarrega e envia ficheiros do teu Nextcloud, só com a conta principal. Não substitui nem apaga. Os ficheiros passam pelo dashboard sem lá ficarem guardados. Quem tiver a tua sessão aberta consegue lê-los: usa o segundo fator e termina a sessão em computadores que não são teus.

## O que sai do servidor

| Destino | O que recebe |
| --- | --- |
| Telegram | Tipo e hora dos avisos, contagens e estados. Nunca domínios visitados, nomes de equipamentos nem dados do quarto |
| Cloudflare | O tráfego dos sites públicos. O AEGIS lê de lá só números agregados |
| Tailscale | Os dispositivos da rede privada, para os ligar entre si |
| PC de cópias | Arquivos cifrados |

## Outras pessoas

A rotina de um telemóvel mostra os hábitos de uma pessoa. Liga esse registo só nos teus equipamentos, ou com o acordo do dono. Uma conta de leitura com a área `link` vê quem está em casa, e com `pihole` vê domínios visitados.

## Apagar

- Um equipamento: desliga o registo no painel dele. As horas e os eventos são apagados na recolha seguinte.
- Tudo do dashboard: apagar as pastas `history-*` em `~/aegis-deployment`. As cópias antigas mantêm os dados até saírem pela retenção.

Antes de partilhar uma exportação ou uma captura de ecrã, procura nomes, endereços IP e o nome da tailnet.
