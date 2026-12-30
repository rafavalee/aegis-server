# Credenciais: onde estão e como se trocam

Nenhum valor está neste repositório. O dashboard mostra a idade de cada ficheiro em Shield, Servidor. A idade conta desde a última escrita, por isso repor um backup também a altera.

## Quando trocar

- Logo que haja suspeita de fuga, ou depois de um valor aparecer num chat, num log ou num ecrã partilhado.
- Quando um dispositivo com acesso se perde.
- Uma vez por ano, nas que dão acesso a serviços externos.

As palavras-passe dos backups são diferentes: trocá-las não protege cópias antigas, e perdê-las impede o restauro. Guarda-as fora do servidor.

## Inventário

| Credencial | Ficheiro no servidor | Como trocar |
| --- | --- | --- |
| Dashboard, palavra-passe e segundo fator | `~/.config/aegis/aegis.hash` | Segundo fator: `mfa.py desligar` e `mfa.py ligar`. Palavra-passe: procedimento abaixo |
| Contas de leitura | Base do dashboard | `contas.py palavra-passe NOME` |
| Pi-hole, aplicação | `~/.config/aegis/pihole.password` | Cria outra palavra-passe de aplicação no Pi-hole e reescreve o ficheiro |
| Nextcloud, aplicação | `~/.config/aegis/nextcloud.credentials` | Nextcloud, Segurança, Dispositivos: cria outra, reescreve o ficheiro e revoga a antiga |
| Telegram | `/etc/aegis-notify/bot` | No BotFather, `/revoke`. Depois corre o instalador das notificações |
| Cloudflare, túneis | `/etc/aegis-perimeter/cf` | `bash dashboard/setup-perimeter.sh --rotate` |
| Cloudflare, analytics | `/etc/aegis-edge/analytics` | `bash dashboard/setup-edge.sh --rotate` |
| Atmosphere, ESP32 e coletor | `/etc/mosquitto/atmosphere/passwd` | Exige novo firmware. Ver o README do Atmosphere |
| Backups cifrados | `/etc/aegis-recovery/` | `restic key add`, testar a nova, guardar fora do servidor e só depois `restic key remove` |
| Cópias para o PC | `/etc/aegis-recovery/nextcloud-pc.key` | Igual às outras cópias. Sem ela, a cópia do Nextcloud no PC não abre: guarda-a fora do servidor |
| MariaDB, PostgreSQL e Studio | `.env` de cada aplicação | Mudar primeiro na base, depois no `.env`, e recriar só essa aplicação. Exige cópia recente |
| Chaves SSH | `~/.ssh/authorized_keys` | Adiciona a nova, entra com ela noutra janela e só depois apaga a antiga |

Revoga sempre a credencial antiga no serviço de origem. Reescrever o ficheiro não a invalida.

## Palavra-passe do dashboard

O segundo fator fica na segunda linha do ficheiro e tem de ser preservado.

```bash
cp -p ~/.config/aegis/aegis.hash ~/.config/aegis/aegis.hash.anterior
python3 -I - <<'PY'
import getpass, hashlib, os, secrets
from pathlib import Path
p = Path.home() / '.config/aegis/aegis.hash'
new = getpass.getpass('Nova palavra-passe, 16 ou mais caracteres: ')
assert 16 <= len(new) and len(new.encode()) <= 512 and new == getpass.getpass('Repete: '), 'Curta ou diferente'
salt = secrets.token_bytes(16)
lines = p.read_text().splitlines()
lines[0] = salt.hex() + ':' + hashlib.scrypt(new.encode(), salt=salt, n=32768, r=8, p=1, dklen=32, maxmem=64 * 1024 * 1024).hex()
# O container tem este ficheiro montado: escreve no mesmo, sem o substituir.
with p.open('r+') as f:
    f.write('\n'.join(lines) + '\n'); f.truncate(); f.flush(); os.fsync(f.fileno())
print('Trocada. Entra numa janela privada antes de apagares aegis.hash.anterior.')
PY
```

As sessões já abertas continuam até 12 horas. Para as terminar já, usa Sair ou reinicia o container ativo.

## Revisão das bases de dados

A auditoria do servidor lista as contas de cada base e os privilégios de administração, sem mostrar palavras-passe. O esperado:

- Chérie: `cherie` é dono da aplicação. `cherie_catalog_reader` só lê e não acede a `Customer`.
- Nextcloud: a conta `nextcloud` só tem privilégios na base `nextcloud`. `root` não aceita ligações de fora do container.
