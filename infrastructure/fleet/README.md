# Outras máquinas

Mostra em **Core** o estado de outros computadores com Linux e systemd. O servidor pergunta a cada um, por SSH, a cada 5 minutos. As máquinas não abrem portas novas nem têm acesso ao servidor.

**Estado:** percurso completo testado em desenvolvimento com um SSH verdadeiro. Ainda não instalado no servidor.

| Proteção | Como |
| --- | --- |
| A máquina prova quem é | A impressão digital é comparada por ti uma vez e fica fixa. Se mudar, a ligação é recusada |
| O servidor prova quem é | Chave própria, só para isto |
| A chave serve para uma coisa | Corre o agente e mais nada: sem terminal, túneis ou outros comandos |
| O agente não obedece | Não recebe argumentos. Só lê CPU, memória, disco, temperatura e serviços falhados |

## Instalar

1. No servidor: `cd ~/aegis-github/infrastructure/fleet && sudo bash install.sh instalar`. Mostra o comando para a outra máquina.
2. Copia esta pasta para a outra máquina e corre lá esse comando. No fim aparece a impressão digital.
3. No servidor: `sudo bash install.sh juntar NOME ENDEREÇO`. Compara a impressão digital e responde.

Usa o endereço Tailscale quando a máquina não estiver em casa. `sudo bash install.sh ver` mostra quem responde.

## Retirar

`sudo bash install.sh retirar NOME` no servidor e `sudo bash agent-install.sh remover` na máquina. `sudo bash install.sh desinstalar` retira tudo do servidor.

## Limites

Não junta incidentes nem envia avisos, e não atua nas outras máquinas. Até 20 máquinas.
