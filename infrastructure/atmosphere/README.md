# Atmosphere · firmware, broker e coletor

O ESP32 mede o quarto e envia as leituras por MQTT com TLS. O coletor guarda-as em SQLite e serve o dashboard em `127.0.0.1:8123`. O Atmosphere não usa o Telegram.

```text
ESP32 (DHT11, LDR, OLED, botão) ── MQTT TLS 8883 ──> Mosquitto ──> coletor ──> room.db ──> dashboard
             <── definições ───────────────────────────────────────────────┘
```

## Ligações

| Peça | Pino do ESP32 |
| --- | --- |
| DHT11, dados | 27 |
| LDR, divisor de tensão | 34 |
| Botão, ligado à massa | 32 |
| OLED SDA / SCL | 21 / 22 |

O OLED é um SSD1306 de 128×64, no endereço 0x3C ou 0x3D. O botão usa a resistência interna do ESP32.

## O que está em cada sítio

| Caminho no servidor | Conteúdo | Dono e modo |
| --- | --- | --- |
| `/usr/local/lib/aegis-atmosphere.py` | Coletor, com o IP do broker | root, 644 |
| `/etc/aegis-atmosphere/` | `ca.crt`, `reader`, `control` | root:aegis-atmo, 640 |
| `/etc/aegis-atmosphere/private/` | Chave da CA e `secrets.h` | root, 700 |
| `/etc/mosquitto/atmosphere/` | Configuração, certificado, `passwd`, `acl` | root:mosquitto, 640 |
| `/var/lib/aegis-atmosphere/` | `room.db` e `settings.json` | aegis-atmo, 700 |

| Unidade | Função |
| --- | --- |
| `aegis-atmosphere-mqtt.service` | Broker Mosquitto, só com TLS na porta 8883 |
| `aegis-atmosphere.service` | Coletor e API local |

As duas voltam sozinhas dez segundos depois de uma falha. O `mosquitto.service` do pacote escuta sem cifra e fica desligado.

## Permissões MQTT

| Utilizador | Pode |
| --- | --- |
| `bedroom`, o ESP32 | Enviar `sample` e `ack`, ler `config` |
| `collector` | Ler `sample` e `ack`, enviar `config` |

Os tópicos começam por `aegis/bedroom/v1/`. Ligações anónimas são recusadas.

## Instalar num servidor novo

```bash
sudo apt install mosquitto openssl python3-paho-mqtt
sudo bash install-new.sh IP_DO_SERVIDOR
```

Cria uma CA própria (10 anos), o certificado do broker (825 dias) e credenciais novas. Recusa correr onde já exista uma instalação. O `install.sh` e o `upgrade139.sh` servem só para atualizar o servidor original.

## Enviar o firmware

1. No Arduino IDE, instala o suporte `esp32` e as bibliotecas DHT sensor library, Adafruit GFX, Adafruit SSD1306 e PubSubClient. Escolhe a placa **ESP32 Dev Module**.
2. Põe `Atmosphere138.ino`, `Control.h` e `secrets.h` numa pasta chamada `Atmosphere138`.
3. O `secrets.h` vem de `/etc/aegis-atmosphere/private/secrets.h`. Preenche o Wi-Fi. Nunca vai para o Git.
4. Confirma o IP em `mqtt.setServer`. Tem de ser o do certificado.
5. Envia por USB e abre o monitor série a 115200. A ligação está pronta quando aparece `MQTT TLS OK`.

O relógio do ESP32 vem de NTP. Sem hora certa, o TLS não liga.

## Definições remotas

Atmosphere, Controlo do ESP32. A ordem dos valores é a do vetor `values`:

| Posição | Definição | Origem | Limites |
| ---: | --- | ---: | --- |
| 0 | Ecrã: 0 desligado, 1 ligado, 2 desligar à noite | 1 | 0 a 2 |
| 1 | Brilho, % | 70 | 1 a 100 |
| 2 | Rotação, segundos | 5 | 3 a 60 |
| 3 | Páginas, soma de 1, 2 e 4 | 7 | 1 a 7 |
| 4, 5 | Noite, início e fim | 23, 7 | 0 a 23 |
| 6, 7 | Conforto, °C | 18, 26 | 0 a 50 |
| 8, 9 | Conforto, % HR | 35, 65 | 1 a 100 |
| 10 | Correção da temperatura, décimas de °C | 0 | -50 a 50 |
| 11 | Correção da humidade, pontos | 0 | -15 a 15 |
| 12, 13 | ADC escuro e claro | 0, 4095 | diferença mínima de 100 |

Cada gravação sobe a revisão. "Confirmado" quer dizer que o ESP32 devolveu exatamente estas definições e as guardou.

## Calibrar a luz

1. Tapa o LDR, espera que o ADC bruto mude e carrega em **Usar a leitura atual como escuro**.
2. Acende a luz mais forte do quarto, espera outra vez e carrega em **Usar a leitura atual como claro**.
3. Guarda. Só as leituras seguintes usam a nova escala.

O resultado é uma percentagem relativa. Não são lux.

## Certificados

```bash
sudo openssl x509 -noout -enddate -in /etc/mosquitto/atmosphere/server.crt
```

O resumo diário avisa 30 dias antes do fim. Mudar só o certificado do broker, com a mesma CA e o mesmo IP, não exige firmware novo. Mudar a CA, o IP ou a palavra-passe do sensor exige.

## Testar

```bash
python3 -m unittest                    # coletor, certificados, broker verdadeiro e firmware simulado
sudo python3 -I check_mqtt.py          # recusas do broker em produção
sudo python3 -I reconnect.py broker    # reinicia o broker e mede o regresso
sudo python3 -I ../recovery/drills/atmosphere.py   # restauro isolado a partir do backup
```

O teste do firmware compila o `.ino` com ecrã, botão e relógio simulados. Prova a lógica, não as ligações físicas.
