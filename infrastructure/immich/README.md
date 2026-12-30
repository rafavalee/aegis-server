# Immich

Galeria privada para as fotografias do telemóvel. Versão 4.0.1, só acessível pela tailnet, em `https://aegis-server.TAILNET.ts.net:8454`.

**Estado:** instalado a 30 de dezembro de 2026. Primeira cópia restaurada e comparada byte a byte, e envio do telemóvel confirmado.

## O que tens de saber antes

- Pede 6 GB de memória com o reconhecimento ligado. O servidor tem 7,6 GiB para tudo, por isso instala-se **sem** reconhecimento de caras e objetos. O resto funciona: envio automático, álbuns, mapa, datas e partilha.
- Enquanto não houver outro disco, o backup fica no mesmo disco das fotografias. Protege de um engano, não de uma avaria. **Não apagues os originais do telemóvel.**
- O Immich pergunta na Internet se há versões novas e descarrega os mapas. Podes desligar as duas coisas em Administração, Definições.

## Instalar

```bash
cd ~/aegis-github/infrastructure/immich
bash install.sh verificar     # não altera nada
bash install.sh instalar
```

Cria a conta de administrador **antes** de publicar, porque a primeira pessoa a entrar fica a mandar. No PC:

```bash
ssh -L 2283:127.0.0.1:2283 aegis@aegis-server
```

Abre `http://localhost:2283`, cria a conta e envia uma fotografia de teste. Depois, no servidor:

```bash
bash install.sh backup        # primeira cópia e ensaio de restauro
bash install.sh publicar      # abre na tailnet
```

No telemóvel, com o Tailscale ligado, instala a aplicação Immich e usa o endereço acima. Liga a cópia automática para um álbum pequeno primeiro.

## Backup

Todos os dias às 4:20: base de dados e originais, cifrados com restic. Guarda 7 dias, 4 semanas e 3 meses. As miniaturas ficam de fora porque se voltam a criar. Para antes de encher o disco, com 40 GiB de reserva.

```bash
bash install.sh estado
sudo python3 -I -B /usr/local/lib/aegis-immich/backup.py ensaiar
```

O ensaio repõe a base num container sem rede e compara 50 fotografias, byte a byte. Quando houver um disco externo montado: `bash install.sh backup /mnt/DISCO/immich`.

## Voltar atrás

| Quero | Comando |
| --- | --- |
| Fechar o acesso | `bash install.sh despublicar` |
| Parar sem perder nada | `bash install.sh parar` |
| Voltar a ligar | `bash install.sh arrancar` |

Nenhum destes comandos apaga fotografias. Para retirar de vez, confirma primeiro que tens os originais noutro sítio e só então apaga à mão `~/aegis/immich`.

## Repor num servidor novo

1. Instala o Docker, copia `compose.yaml` e cria o `.env`, mas não arranques o Immich.
2. `restic -r REPOSITORIO restore latest --tag immich --target /` com a chave de `/etc/aegis-recovery/immich.key`.
3. Arranca só a base: `sudo docker compose up -d database`.
4. Importa `/var/lib/aegis-immich/atual/immich.sql` como no [guia oficial](https://docs.immich.app/administration/backup-and-restore), incluindo a correção do `search_path`.
5. `sudo docker compose up -d` e, em Administração, Tarefas, volta a gerar miniaturas e vídeos.

## Atualizar

Lê as notas da versão, faz `backup`, muda as etiquetas em `compose.yaml` e repete `instalar`. O Immich pode mudar a base de dados sem volta: para recuar, é preciso repor a cópia.
