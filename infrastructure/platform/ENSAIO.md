# Ensaio: reconstruir o AEGIS numa máquina virtual

Prova que o AEGIS renasce num Debian limpo a partir do GitHub e do backup que está no PC. Não toca no servidor.

**Regras:** rede NAT, sem Tailscale e sem bridge. Não reponhas credenciais do Nextcloud, do Telegram ou do Cloudflare. Apaga a máquina no fim.

Regista a hora de cada passo com `date +%T | tee -a ~/tempos.txt`.

## 1. Preparar o Debian

Debian 13 netinst, nome `aegis-server`, primeiro utilizador `aegis`, só "SSH server" e "standard system utilities". Como `aegis`:

```bash
su -c 'apt update && apt install -y sudo && /usr/sbin/usermod -aG sudo aegis'   # só se não houver sudo. Depois sai e entra outra vez
sudo apt install -y git python3 curl ca-certificates restic
id -u && hostname && hostname -I
```

Instala o Docker pela documentação oficial: https://docs.docker.com/engine/install/debian/

## 2. Trazer o código e o backup

```bash
git clone https://github.com/rafavalee/aegis-server.git ~/aegis-github
```

No PC, com o IP que a máquina mostrou:

```powershell
$a = Get-ChildItem "$HOME\AEGIS-Backups\Infrastructure-Auto" -Filter "infrastructure-latest*.tar.gz" | Select-Object -Last 1
scp $a.FullName aegis@IP_DA_MAQUINA:~/backup.tar.gz
```

## 3. Abrir o backup

Pede a palavra-passe de recuperação, a que está guardada fora do servidor.

```bash
umask 077 && mkdir -p ~/ensaio && cd ~/ensaio
tar -xzf ~/backup.tar.gz
restic -r daily-restic check --read-data
restic -r daily-restic restore latest --target reposto
mkdir -p estado && tar -xzf "$(find reposto -name state.tar.gz)" -C estado
mkdir -p -m 700 ~/.config/aegis
install -m 600 "$(find reposto -path '*/.config/aegis/aegis.hash' | head -1)" ~/.config/aegis/aegis.hash
```

## 4. Pi-hole novo

```bash
IP=$(hostname -I | cut -d' ' -f1)
mkdir -p ~/pihole && sed "s/192\.0\.2\.108/$IP/" ~/aegis-github/infrastructure/pihole/compose.yaml > ~/pihole/compose.yaml
cd ~/pihole && sudo docker compose up -d
sudo docker exec -it pihole-pihole-1 pihole setpassword
```

## 5. AEGIS

```bash
cd ~/aegis-github && bash infrastructure/deployment/AEGIS-Install.sh
aegis init --origin https://aegis-ensaio.ts.net:8452 --pihole "$IP" --history "$(ls -d ~/ensaio/estado/state/home/aegis/aegis-deployment/history-*)"
bash infrastructure/platform/install-inventory.sh
aegis verify 2
python3 -I -B infrastructure/platform/check.py
```

O `init` pede a palavra-passe do Pi-hole do passo 4.

## 6. Confirmar que os dados voltaram

```bash
python3 - <<'PY'
import glob,sqlite3,os
for f in sorted(glob.glob(os.path.expanduser('~/ensaio/estado/state/home/aegis/aegis-deployment/history-*/*.sqlite'))+glob.glob(os.path.expanduser('~/aegis-deployment/history-*/*.sqlite'))):
    c=sqlite3.connect('file:'+f+'?mode=ro',uri=True)
    t='host_samples' if 'host' in f else 'shield_days'
    print(c.execute('select count(*) from '+t).fetchone()[0],t,f.split('/')[-2])
PY
```

A base ativa tem de ter pelo menos tantas linhas como a do backup.

## Critérios, fixados antes do ensaio

| Critério | Passa se |
| --- | --- |
| Backup legível | `restic check --read-data` termina sem erros |
| Dashboard | `aegis verify` responde MANTER |
| Dados | Contagens iguais ou maiores do que as do backup |
| Sem ajuda | Nenhum ficheiro copiado do servidor original, além do backup |

Regista também o que correu mal e quanto tempo levou. Um ensaio que falha e mostra porquê também conta.

## Resultado de 29 de dezembro de 2026

Hyper-V no PC, Debian 13.8 limpo, 4 GiB e 2 processadores. Código do GitHub mais a V18, revisão `cd0b337`. Backup das 15:35 do mesmo dia, copiado para o PC às 20:15.

| Etapa | Fim | Duração |
| --- | --- | ---: |
| Início | 22:42:44 | |
| Docker e ferramentas | 22:43:25 | 41 s |
| Código | 22:45:00 | 1 min 35 s |
| Backup verificado e aberto | 22:45:50 | 50 s |
| Pi-hole | 22:47:14 | 1 min 24 s |
| `aegis init` com o histórico | 22:47:57 | 43 s |

Total: **5 min 13 s**, com o operador a colar os comandos. Não inclui instalar o Debian nem copiar os ficheiros do PC.

| Critério | Resultado |
| --- | --- |
| Backup legível | Passou. 13 cópias, leitura completa sem erros |
| Dashboard | Passou. `aegis verify` respondeu MANTER, 9 verificações sem falhas |
| Palavra-passe original | Entrou no dashboard reconstruído. Uma primeira tentativa foi recusada |
| Contagem dos dados | Por registar |
| Sem ajuda do servidor original | Passou |

**Dificuldades:** a palavra-passe de recuperação foi recusada uma vez e aceite na segunda. O Pi-hole ficou sem palavra-passe à primeira, porque o campo vazio a remove.

**Limites:** uma execução, numa máquina virtual. A cópia tinha 7 horas, por isso faltavam o Nexus, as contas e os incidentes posteriores. Nextcloud, Atmosphere, Telegram, Cloudflare e Tailscale não foram repostos, e o acesso por browser não foi testado.
