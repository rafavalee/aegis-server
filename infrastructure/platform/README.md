# Instalar ou reconstruir o AEGIS

O verificador diz o que falta e qual é o passo seguinte. Só lê.

```bash
sudo -v
python3 -I -B infrastructure/platform/check.py          # o obrigatório e o passo seguinte
python3 -I -B infrastructure/platform/check.py --todos  # inclui opções e lacunas conhecidas
```

Os componentes, a ordem e os ficheiros de cada um estão em `components.json`.

## Primeira instalação

Precisas de Debian 13, com o nome `aegis-server` e o utilizador `aegis` com UID e GID 1000. Segue o verificador até ao Pi-hole e depois:

```bash
bash infrastructure/deployment/AEGIS-Install.sh
aegis init --origin https://NOME.ts.net:8452 --pihole IP_DO_SERVIDOR
sudo tailscale serve --bg --https=8452 http://127.0.0.1:8110
```

O `init` pede só os segredos que faltam, corre os testes, cria a primeira versão e confirma que responde. Se falhar, não deixa nada ativo. Recusa correr onde já exista uma instalação.

## Reconstruir a partir de um backup

1. Restaura o repositório Restic para uma pasta privada e extrai o `state.tar.gz`.
2. Copia `~/.config/aegis` do backup, para manteres a palavra-passe e o segundo fator.
3. Indica a pasta com o histórico: `aegis init ... --history PASTA/history-AAAAMMDD-...`
4. Repõe os restantes componentes pela ordem do verificador.

O histórico traz as contas de leitura, os nomes dos equipamentos, os incidentes e os relatórios.

## Ensaiar sem arriscar o servidor

O guia passo a passo está em [ENSAIO.md](ENSAIO.md).

Usa uma máquina virtual com Debian 13 no PC, com 4 GiB de memória e 30 GiB de disco. Não lhe dês o IP do servidor nem a ligues à mesma tailnet com o mesmo nome. Os coletores com credenciais, como Telegram e Cloudflare, ficam desligados no ensaio.

## O que ainda não é reproduzível

- **ESP32:** com credenciais novas, precisa de novo firmware por USB. Se repuseres `/etc/aegis-atmosphere` e `/etc/mosquitto/atmosphere` do backup e mantiveres o IP, continua a funcionar sem lhe mexer.
- **Estado dos ensaios de restauro:** sem instalador.
- **Nome e utilizador fixos:** o CLI só aceita `aegis-server` e `aegis`.
- O dashboard já foi reconstruído de raiz numa máquina virtual, em 5 min 13 s depois do Debian. Um servidor físico e os restantes serviços continuam por ensaiar.

## Auditar o servidor

```bash
sudo python3 -I infrastructure/platform/audit.py            # tudo, alguns minutos
sudo python3 -I infrastructure/platform/audit.py --rapida   # sem o ensaio de restauro nem os testes
```

Só lê. Guarda o relatório em `~/auditoria-*.txt`. Um segundo ficheiro, terminado em `-codigo.txt`, junta o código instalado que não está no Git, com as linhas suspeitas ocultadas. Revê os dois antes de partilhar.
