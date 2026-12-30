# Arquitetura

O dashboard mostra e propõe. Tudo o que precisa de privilégios fica fora dele, em coletores pequenos que deixam ficheiros JSON para ele ler.

## Quem fala com quem

```mermaid
flowchart LR
  subgraph fora[Fora de casa]
    visitante[Visitantes dos sites]
    tu[Os teus dispositivos]
  end
  subgraph servidor[aegis-server · Debian]
    tunel[Conector Cloudflare]
    sites[Sites públicos]
    serve[Tailscale Serve · HTTPS]
    dash[Dashboard<br/>sem acesso ao Docker]
    nc[Nextcloud]
    pi[Pi-hole]
    recolha[Coletores systemd]
    json[(Ficheiros JSON)]
    atmo[Coletor Atmosphere]
  end
  esp[ESP32]
  visitante --> cf[Cloudflare] --> tunel --> sites
  tu -- tailnet --> serve
  serve --> dash
  serve --> nc
  dash -- leituras --> pi
  dash -- ficheiros, conta principal --> nc
  recolha -- escreve --> json -- lê --> dash
  esp -- MQTT com TLS --> atmo --> dash
```

Os sites públicos e o dashboard não partilham caminho: os primeiros entram pelo Cloudflare, o segundo só pela rede privada. Não há portas abertas no router.

## Porque é que o dashboard não executa nada

```mermaid
flowchart TB
  root[Coletores com privilégios<br/>Docker, discos, SSH, firewall] -- relatório validado --> dash[Dashboard · utilizador 1000]
  dash -- proposta --> tu((Tu))
  tu -- escreve o nome do alvo no terminal --> agir[aegis-agir · root]
  lista[Lista fechada de alvos] --> agir
  agir --> alvo[Um serviço]
  dash -. sem caminho .-x alvo
```

Se alguém tomar conta do dashboard, vê dados mas não controla containers, systemd nem a firewall. As exceções são pequenas e conhecidas: as definições do ecrã do ESP32 e o envio de ficheiros novos para o Nextcloud.

## Do sinal ao aviso

```mermaid
flowchart LR
  fontes[DNS, Docker, sites, túneis,<br/>acessos, backups, rede] --> shield{Shield<br/>regras por fonte}
  shield --> incidente[Incidente]
  incidente --> diag[Intelligence<br/>hipóteses e provas]
  incidente --> auto[Autonomy<br/>o que faria]
  incidente --> filtro{Silêncio, manutenção<br/>ou área calada?}
  filtro -- urgente passa sempre --> tg[Telegram]
  filtro -- não --> tg
  filtro -- sim --> espera[Fica no dashboard]
  quarto[Dados do quarto] -. nunca .-x tg
```

Um site só conta como em baixo depois de duas falhas seguidas. Uma fonte parada dá "por confirmar". Nunca conta como saudável nem encerra um incidente.

## Dados e cópias

```mermaid
flowchart LR
  bases[Bases do dashboard, coletores,<br/>Atmosphere, Chérie] --> restic[(Restic cifrado<br/>no servidor)]
  restic --> pc[Cópia diária no PC]
  restic --> ensaio[Ensaio de restauro isolado]
  nc[Nextcloud] --> local[(Cópia local)]
  local -. falta o disco .-> externo[Disco externo]
```

O PC está na mesma casa do servidor. Enquanto não houver uma cópia noutro sítio, um incêndio ou um roubo pode levar as duas.

## Um deploy

```mermaid
sequenceDiagram
  participant Tu
  participant CLI as aegis deploy
  participant Prova as Preview · 8111
  participant Prod as Produção · 8110
  Tu->>CLI: revisão do Git
  CLI->>CLI: testes sem rede e imagem nova
  CLI->>Prova: arranca com uma cópia dos dados
  Prova-->>CLI: HTTP, DNS e SQLite certos
  CLI->>Prod: para, copia as bases e troca
  Prod-->>CLI: responde
  Note over CLI,Prod: Se falhar, volta a versão anterior e a base dela
```

## Onde está cada coisa

| Pasta | Contém |
| --- | --- |
| `dashboard/dashboard` | Servidor Express e interface React |
| `dashboard/*.py` | Sondas dos sites, túneis e inventário Docker |
| `infrastructure/nexus`, `access`, `security` | Coletores da rede, dos acessos e do servidor |
| `infrastructure/recovery` | Backups e ensaios |
| `infrastructure/autonomy`, `fleet`, `extensions` | Recuperação aprovada, outras máquinas e coletores teus |
| `demo` | O sistema inteiro com dados inventados |
