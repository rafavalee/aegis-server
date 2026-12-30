# Extensões

Uma extensão é um coletor teu que mostra o que quiseres em **Shield, Servidor**. Escreve um ficheiro JSON e o dashboard só o lê: não executa a extensão nem lhe dá acesso a nada.

## Contrato, versão 1

Ficheiro `/var/lib/aegis-shield/extensoes/NOME.json`, com `NOME` em minúsculas, números e hífenes.

```json
{"schema": 1, "name": "UPS", "at": 1798632000, "every": 300,
 "items": [{"level": "ok", "text": "Bateria a 100%"},
           {"level": "review", "text": "Bateria com 5 anos", "how": "upsc ups@localhost"}]}
```

| Campo | Regra |
| --- | --- |
| `at` | Segundos Unix da recolha |
| `every` | Intervalo previsto, de 60 s a 31 dias. Depois de 2,5 intervalos, tudo aparece como antigo |
| `level` | `ok`, `review` ou `unknown`. Usa `unknown` quando a fonte não respondeu, nunca `ok` |
| `text`, `how` | Até 200 caracteres, numa linha. `how` é opcional |
| Limites | 50 linhas, 64 KiB por ficheiro, 20 extensões |

Um ficheiro inválido mostra o motivo e não esconde os outros. As extensões não abrem incidentes nem enviam mensagens.

**Nunca publiques** palavras-passe, tokens, MAC, endereços públicos ou nomes de pessoas.

## Escrever uma

`extension.py` valida e grava de forma atómica. `example.py` mostra se o Debian pede um reinício e quantos pacotes têm atualização conhecida.

```bash
cd ~/aegis-github/infrastructure/extensions
python3 -B example.py --ver          # mostra, não grava
sudo bash install.sh example.py 1h   # instala com um temporizador próprio
sudo bash install.sh remove example  # retira-a
```

## Incluídas

| Extensão | Mostra | Instalar |
| --- | --- | --- |
| `example.py` | Reinício pedido e pacotes por atualizar | `install.sh example.py 1h` |
| `ligacao.py` | Perdas e atraso até ao router e ao DNS | `install.sh ligacao.py 15min rede` |
| `imagens.py` | Imagens com uma versão mais recente publicada. Não descarrega nada | `install.sh imagens.py 1d docker` |
| `certificados.py` | Validade dos certificados dos sites, do acesso privado e do MQTT | `install.sh certificados.py 12h rede` |
| `registos.py` | Tamanho dos registos e containers sem limite | `install.sh registos.py 6h docker` |

`rede` e `docker` abrem o que está fechado por omissão. O acesso ao Docker equivale a root.

O instalador copia o ficheiro para uma pasta de root e corre-o sem rede, com o sistema em modo só de leitura. **Corre como root**: lê o código antes de instalares uma extensão que não escreveste.
