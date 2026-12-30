# Instalar ou reconstruir o AEGIS

## Instalação guiada

Num Debian 13 novo, com o nome `aegis-server`, o utilizador `aegis` (UID e GID 1000) e `sudo`:

```bash
sudo apt-get install -y git
git clone https://github.com/rafavalee/aegis-server.git ~/aegis-github
cd ~/aegis-github && python3 -I -B infrastructure/platform/instalar.py
```

Pergunta que partes queres, qual é o IP do servidor e onde ficam as cópias das fotografias. Mostra o plano e corre um passo de cada vez, sempre depois de carregares em Enter. Cada passo é confirmado antes do seguinte. Se algo falhar, para aí e continua no mesmo sítio quando repetires o comando.

| Comando | O que faz |
| --- | --- |
| `instalar.py` | Continua onde ficou |
| `instalar.py plano` | Só mostra o que está feito e o que falta |
| `instalar.py mudar` | Volta às perguntas |

**És tu que fazes:** entrar na tua conta Tailscale, criar as contas do Nextcloud e do Immich, e escrever as palavras-passe. Nenhuma fica nas escolhas guardadas.

**Estado:** testado com um servidor simulado, passo a passo. Ainda não correu numa máquina nova.

Os serviços de base também se instalam um a um com `bases.sh`. Recusa continuar se já existirem.

## Verificar

O verificador diz o que falta e qual é o passo seguinte. Só lê.

```bash
sudo -v
python3 -I -B infrastructure/platform/check.py          # o obrigatório e o passo seguinte
python3 -I -B infrastructure/platform/check.py --todos  # inclui opções e lacunas conhecidas
```

Os componentes, a ordem e os ficheiros de cada um estão em `components.json`.

## Só o dashboard, à mão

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
- **Nome e utilizador fixos:** o CLI só aceita `aegis-server` e `aegis`.
- O dashboard já foi reconstruído de raiz numa máquina virtual, em 5 min 13 s depois do Debian. Um servidor físico e os restantes serviços continuam por ensaiar.

## Auditar o servidor

```bash
sudo python3 -I infrastructure/platform/audit.py            # tudo, alguns minutos
sudo python3 -I infrastructure/platform/audit.py --rapida   # sem o ensaio de restauro nem os testes
```

Só lê. Guarda o relatório em `~/auditoria-*.txt`. Um segundo ficheiro, terminado em `-codigo.txt`, junta o código instalado que não está no Git, com as linhas suspeitas ocultadas. Revê os dois antes de partilhar.
