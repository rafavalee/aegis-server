# Perdi o acesso

Começa pela tua situação. Nenhum destes passos apaga dados.

| Perdi | Ainda tenho | Faz isto |
| --- | --- | --- |
| O telemóvel com os códigos | SSH | [Desligar o segundo fator](#segundo-fator) |
| A palavra-passe do dashboard | SSH | [Trocar a palavra-passe](CREDENTIALS.md#palavra-passe-do-dashboard) |
| A palavra-passe de uma conta de leitura | SSH | `python3 -I -B ~/aegis-github/infrastructure/security/contas.py palavra-passe NOME` |
| A palavra-passe do Nextcloud | SSH | [Nextcloud](#nextcloud) |
| O Tailscale | A rede de casa | SSH pelo endereço local. O UFW só o aceita dessa rede |
| A chave SSH | O portátil à frente | [Consola do servidor](#consola-do-servidor) |
| Tudo menos os backups | O PC com as cópias | [Recuperação integral](RECOVERY-MANUAL.md) |

## Segundo fator

```bash
cd ~/aegis-github/infrastructure/security
python3 -I -B mfa.py desligar
```

Entra só com a palavra-passe, e liga-o de novo com `mfa.py ligar` no telemóvel novo. Se o telemóvel foi roubado, termina também as sessões em Shield, Access, e revoga a palavra-passe de aplicação dele no Nextcloud.

## Nextcloud

```bash
sudo docker exec -it -u www-data nextcloud-app-1 php occ user:list
sudo docker exec -it -u www-data nextcloud-app-1 php occ user:resetpassword UTILIZADOR
```

Se aparecer uma página de manutenção que não sai, confirma primeiro que não há um backup a correr (`systemctl is-active aegis-nextcloud-backup.service` tem de dizer `inactive`). Depois:

```bash
sudo docker exec -u www-data nextcloud-app-1 php occ maintenance:mode --off
```

## Consola do servidor

Com teclado e ecrã do próprio portátil, entra com a conta `aegis` e a palavra-passe do sistema. O SSH recusa palavras-passe, a consola não.

1. No computador novo, cria uma chave: `ssh-keygen -t ed25519`.
2. Leva o ficheiro `.pub` numa pen e acrescenta-o a `~/.ssh/authorized_keys`, sem apagar as linhas que já lá estão.
3. Entra por SSH numa janela nova antes de fechares a consola.
4. Se o computador antigo foi perdido ou roubado, só então apaga a linha dele.

## A casa ficou sem Internet

Se o Pi-hole parar, os equipamentos que o usam como DNS deixam de abrir páginas. Põe o DNS do equipamento em automático e depois vê o servidor com `sudo docker ps`.

## O que guardar fora do servidor

- As chaves de recuperação dos backups. Sem elas, as cópias não abrem.
- A palavra-passe da conta `aegis` do Debian.
- Uma segunda chave SSH, noutro equipamento.

**Estado:** desligar o segundo fator e trocar a palavra-passe usam programas testados. O caminho pela consola e o `occ user:resetpassword` ainda não foram ensaiados neste servidor.
