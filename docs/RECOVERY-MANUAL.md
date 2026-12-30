# Manual de recuperação integral

Para quando o servidor se perde e só restam o PC com as cópias, o GitHub e as palavras-passe de recuperação. Cada etapa diz se já foi ensaiada.

| Etapa | Ensaiada | Onde |
| --- | --- | --- |
| Debian, Docker, Pi-hole e dashboard | Sim | Máquina virtual limpa, 29 de dezembro de 2026, 5 min 13 s depois do Debian |
| PostgreSQL da Chérie | Sim | Mesmo servidor, isolado, 2.092 permissões iguais |
| Studio e catálogo | Sim, sem rotas públicas | A partir de uma cópia do PC, numa revisão anterior |
| Nextcloud em laboratório | Sim | Mesmo servidor |
| Atmosphere, com certificados | Ensaio automático pronto | Falta correr no servidor |
| Cloudflare, Tailscale, Portainer e Telegram | Não | Exigem acesso às contas |

## Antes de precisares

- As palavras-passe de recuperação da infraestrutura e da Chérie estão fora do servidor e do PC.
- Tens acesso às contas Tailscale, Cloudflare, GitHub e Telegram sem depender do servidor.
- Existe uma cópia fora de casa. **Hoje não existe:** o PC está no mesmo sítio. O Nextcloud também não tem cópia externa, porque falta o disco.

## Ordem

Repõe pela ordem das dependências. Não avances com uma etapa por validar.

### 1. Debian e código

Debian 13, nome `aegis-server`, utilizador `aegis` com UID e GID 1000, e de preferência o mesmo IP. Segue os passos 1 a 3 de [ENSAIO.md](../infrastructure/platform/ENSAIO.md). No fim tens:

| Dentro do backup | Contém |
| --- | --- |
| `payload/home/.config/aegis` | Credenciais do dashboard |
| `payload/services/state/state.tar.gz` | Histórico, coletores, Atmosphere, broker e unidades |
| `payload/services/debian/debian.tar.gz` | SSH, UFW, rede e unidades |
| `payload/services/pihole/teleporter.zip` | Configuração do Pi-hole |

### 2. SSH, firewall e rede

Compara antes de copiar. Não ponhas por cima os ficheiros de rede de outra máquina.

```bash
mkdir -p ~/debian-antigo && tar -xzf "$(find ~/ensaio/reposto -name debian.tar.gz)" -C ~/debian-antigo
diff -r ~/debian-antigo/etc/ssh/sshd_config.d /etc/ssh/sshd_config.d
sudo bash ~/aegis-github/infrastructure/security/firewall.sh ligar   # desliga-se sozinho se não confirmares
```

Mantém uma sessão aberta enquanto testas outra.

### 3. Tailscale e Pi-hole

```bash
sudo tailscale up
```

Remove da tailnet o servidor antigo antes de reutilizar o nome. Arranca o Pi-hole com o `compose.yaml` do repositório e importa o `teleporter.zip` em Definições, Teleporter. Confirma que `dig @IP example.org` responde.

### 4. Dashboard

`aegis init` com `--history`, como em ENSAIO.md. Entra com a palavra-passe e o código de sempre. Confirma com `aegis verify 5`.

### 5. Atmosphere

Se o IP for o mesmo, o ESP32 volta sozinho, sem firmware novo.

```bash
E=~/ensaio/estado/state
sudo apt install mosquitto python3-paho-mqtt
sudo systemctl disable --now mosquitto
id aegis-atmo || sudo useradd --system --no-create-home --shell /usr/sbin/nologin aegis-atmo
sudo cp -a "$E/etc/aegis-atmosphere" /etc/ && sudo cp -a "$E/etc/mosquitto/atmosphere" /etc/mosquitto/
sudo install -d -o aegis-atmo -g aegis-atmo -m 700 /var/lib/aegis-atmosphere
sudo cp "$E"/var/lib/aegis-atmosphere/{room.db,settings.json} /var/lib/aegis-atmosphere/ 2>/dev/null || true
sudo cp "$E/usr/local/lib/aegis-atmosphere.py" /usr/local/lib/
sudo cp "$E"/etc/systemd/system/aegis-atmosphere{,-mqtt}.service /etc/systemd/system/
# Os números de grupo podem ser outros no sistema novo.
sudo chown -R root:aegis-atmo /etc/aegis-atmosphere && sudo chown -R root:mosquitto /etc/mosquitto/atmosphere
sudo chown -R aegis-atmo:aegis-atmo /var/lib/aegis-atmosphere
sudo systemctl daemon-reload && sudo systemctl enable --now aegis-atmosphere-mqtt aegis-atmosphere
sudo python3 -I ~/aegis-github/infrastructure/atmosphere/check_mqtt.py
```

Valida com `curl -s http://127.0.0.1:8123/status`: `online` em menos de dois minutos. O extrato foi aberto sem privilégios, por isso os donos têm de ser repostos como acima.

### 6. Chérie

A cópia `cherie-latest.tar.gz` do PC contém o repositório Restic. A palavra-passe é a da Chérie.

```bash
mkdir -p ~/cherie && tar -xzf cherie-latest.tar.gz -C ~/cherie
restic -r ~/cherie/restic restore latest --tag cherie-full --target ~/cherie/reposto
cd ~/cherie/reposto && sha256sum -c SHA256SUMS
mkdir -p ~/aegis/web-hosting && tar -xf deployment.tar -C ~/aegis/web-hosting
```

1. Arranca só a base de dados da aplicação.
2. Importa `roles.sql`. As contas vêm sem palavra-passe: define-as com os valores do `.env` reposto.
3. Importa `database.dump` com `pg_restore --exit-on-error`.
4. Compara as permissões como em `infrastructure/recovery/cherie/verify-v3.sh`.
5. Arranca o Studio, o catálogo e os gateways. Entra com uma conta de teste e abre uma fotografia.

Para ensaiar só a base numa máquina virtual: `bash infrastructure/recovery/drills/cherie-vm.sh cherie-latest.tar.gz`. Recusa correr no servidor. A máquina fica com dados de clientes: apaga-a no fim.

### 7. Nextcloud

A cópia é uma pasta `nextcloud-DATA-ID` com `database.sql`, `html.tar` e `SHA256SUMS`. Usa a mesma versão principal do Nextcloud e do MariaDB: as imagens exatas estão em `infrastructure/host/images.txt`. Dentro da pasta do Compose, com o `.env` reposto:

```bash
C=/caminho/nextcloud-DATA-ID
(cd "$C" && sudo sha256sum -c SHA256SUMS)
sudo docker compose up -d db redis && sudo docker compose create app
sudo cat "$C/database.sql" | sudo docker exec -i nextcloud-db-1 sh -c 'MYSQL_PWD="$MARIADB_PASSWORD" exec mariadb -u"$MARIADB_USER" "$MARIADB_DATABASE"'
sudo cat "$C/html.tar" | sudo docker cp - nextcloud-app-1:/var/www/html
sudo docker compose up -d app
sudo docker exec -u www-data nextcloud-app-1 php occ maintenance:mode --off
sudo docker exec -u www-data nextcloud-app-1 php occ files:scan --all
```

A cópia é feita em modo de manutenção, por isso o Nextcloud volta fechado até ao penúltimo comando. Entra e abre um ficheiro antes de confiar nele.

Se o servidor se perdeu, a cópia está no PC, em `AEGIS-Backups\Servidor\DATA\nextcloud.tar`. Extrai-a e repõe-na com `restic -r nextcloud restore latest --target .` e a chave `nextcloud-pc.key`, que tens de ter guardado fora do servidor. O Immich segue o mesmo caminho, com `immich.tar` e a chave dele.

Para ensaiar a cópia no servidor, sem tocar na produção: `sudo python3 -I infrastructure/recovery/drills/nextcloud.py --registar`. Importa a base para um container temporário sem rede e confirma que cada ficheiro que ela conhece está no arquivo, com o mesmo tamanho. A sequência completa acima ainda não foi ensaiada noutra máquina.

### 8. Acesso público e avisos

- Cloudflare: volta a ligar o conector ao túnel existente com um token novo e revoga o antigo.
- Telegram, túneis e analytics: repõe as credenciais ou cria novas. Ver [CREDENTIALS.md](CREDENTIALS.md).
- Só publica depois de os logins privados funcionarem.

O Immich tem as suas próprias instruções em [infrastructure/immich](../infrastructure/immich/README.md).

### 9. Fechar

```bash
aegis doctor
python3 -I -B ~/aegis-github/infrastructure/platform/check.py --todos
sudo python3 -I ~/aegis-github/infrastructure/platform/audit.py
```

Confirma que os temporizadores de backup correram uma vez com sucesso e que o PC recebeu a primeira cópia do servidor novo.

## Registar

| Campo | Como medir |
| --- | --- |
| RTO de cada serviço | Desde o início da etapa até à validação |
| RPO | Hora da falha menos a hora da última cópia usada |
| Ajuda externa | Tudo o que não veio do Git, do PC ou das palavras-passe |

Os backups correm uma vez por dia, por isso podes perder até cerca de 24 horas de dados. As cópias para o PC saem às 20:00 e às 20:15: se o servidor se perder antes disso, a última cópia disponível pode ter mais tempo.
