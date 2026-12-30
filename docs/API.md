# API do dashboard

Só na rede privada. Cada rota também responde em `/api/v1/…`: usa esse endereço em programas teus. Dentro da versão 1 podem aparecer campos novos, mas os que existem não mudam de significado. Os endereços sem versão são os da interface.

## Regras comuns

- Todas as rotas exigem sessão. Sem ela, a resposta é `401`. Sem permissão para a área, `403`.
- As contas de leitura só fazem `GET` nas áreas que lhes foram dadas. As rotas marcadas com **Principal** ficam reservadas à conta principal.
- Cada `POST` ou `PUT` precisa da origem certa, de `Content-Type: application/json` (exceto no Vault) e do cabeçalho `X-Aegis-Action` indicado.
- Quem altera envia a `revision` que leu. `409` quer dizer que mudou entretanto: lê outra vez e repete.
- `503` quer dizer que a fonte não respondeu. Nunca é um valor vazio disfarçado.
- Nenhuma resposta fica em cache. As datas são segundos Unix, exceto onde se indica o contrário.

## Sessão

| Rota | Função |
| --- | --- |
| `GET /login`, `POST /login`, `POST /logout` | Entrar e sair. Oito tentativas por minuto, no total |
| `GET /api/eu` | Conta atual e áreas |
| `GET /api/sessoes`, `POST /api/sessoes/terminar` | Sessões abertas e terminar as outras. Só a conta principal. `X-Aegis-Action: sessoes` |
| `GET /api/modulos` | Módulos desligados. As rotas deles respondem `404` |
| `GET /live` (WebSocket) | Estado do servidor ao vivo |

## Leitura

| Rota | Área | Devolve |
| --- | --- | --- |
| `/api/servidor` | core | Leitura atual do servidor |
| `/api/servidor/historico?range=1h\|24h\|7d` | core | Séries de CPU, memória, disco e temperatura |
| `/api/servidor/inventario` | core | Containers a correr, com versão, idade da imagem e reinícios |
| `/api/servidor/saude` | core | Cada recolha do AEGIS, a última leitura e se está atrasada |
| `/api/servidor/recovery`, `/api/servidor/drills` | core | Estado do backup e dos ensaios de restauro |
| `/api/atmosphere/24h`, `7d` ou `90d` | atmosphere | Médias do quarto |
| `/api/room-device` | atmosphere | Definições do ESP32 e confirmação |
| `/api/link/dispositivos` | link | Pares da tailnet |
| `/api/nexus/inventario` | link | Equipamentos, duplicados possíveis, eventos e contagens |
| `/api/nexus/rede` | link | Lista do Pi-hole, usada sem o coletor |
| `/api/pihole`, `/api/pihole/eventos` | pihole | Estatísticas DNS e bloqueios recentes |
| `/api/shield/incidents` | pihole | Incidentes, Docker, sites, túneis e acessos |
| `/api/servidor/frota` | core | Estado das outras máquinas |
| `/api/servidor/dashboard` | core | Memória, bases e tempo gasto por módulo |
| `/api/portal` | link | Aplicações, estado e ordem |
| `/api/shield/servidor` | pihole | Discos, contas, SSH, firewall, redes, versões e equipamento |
| `/api/shield/extensoes` | pihole | [Extensões](../infrastructure/extensions/README.md) |
| `/api/intelligence` | intel | Anomalias, diagnóstico e sugestões |
| `/api/intelligence/periodos` | intel | 7, 30 e 90 dias, padrões e disponibilidade |
| `/api/intelligence/servicos`, `/api/intelligence/trafego` | intel | Dependências com a origem provável e tempo a correr de cada container |
| `/api/intelligence/capacidade` | intel | Previsão de disco, bases de dados, Docker e discos |
| `/api/intelligence/metricas.csv` | intel | Médias por hora |
| `/api/intelligence/relatorios`, `/api/intelligence/relatorios/TIPO/DIA` | intel | Relatórios `diario`, `semanal` e `mensal`. Com `?ver=1`, uma página para ler ou imprimir |
| `/api/autonomy` | autonomy | Regras e decisões simuladas |
| `/api/autonomy/agenda` | autonomy | Calendário de manutenção e comparação entre versões |
| `/api/ensaios`, `/api/ensaios/ID` | ensaios | Ensaios de correlação |
| `/api/vault/pesquisa?q=`, `/api/vault/versoes/ID` | Principal | Procura por nome e versões de um ficheiro |
| `/api/vault/ficheiro?path=` | Principal | O ficheiro. `ver=1` mostra imagens, texto e PDF, `id` e `versao` pedem uma versão antiga |
| `/api/vault/ficheiros?path=`, `/api/vault/atividade`, `/api/vault/estado` | Principal | Nextcloud, só leitura |
| `/api/vault/etiquetas`, `/api/vault/etiquetas/:file`, `/api/vault/etiqueta/:id` | Principal | Etiquetas do Nextcloud, as de um ficheiro e os ficheiros de uma |
| `/api/contas`, `/api/alteracoes`, `/api/configuracao` | Principal | Contas de leitura, quem mudou o quê e a configuração exportada |
| `/api/avisos`, `/api/avisos/preferencias` | Principal | Central de avisos, manutenção e entregas |

## Escrita, só com a conta principal

| Rota | `X-Aegis-Action` | Corpo |
| --- | --- | --- |
| `POST /api/vault/pasta` | `vault` | `path`. Cria uma pasta nova |
| `POST /api/vault/etiquetas/:file` | `vault` | `add` com o nome, ou `remove` com o número |
| `POST /api/contas` | `contas` | `action, name, areas, apps, password`, mais `confirm` e `code` com a palavra-passe e o segundo fator da conta principal |
| `POST /api/configuracao` | `configuracao` | O ficheiro exportado por `GET /api/configuracao`. Ou muda tudo ou nada |
| `POST /api/vault/partilhas/:id` | `vault` | `{"until":"AAAA-MM-DD"}` dá um fim ao link público, `{"close":true}` fecha-o |
| `PUT /api/vault/ficheiro?path=` | `vault` | O ficheiro, como `application/octet-stream`, até 2 GiB. `409` se já existir |
| `POST /api/nexus/dispositivos/ID` | `nexus` | `revision, name, trust, track, same, alert, type` |
| `POST /api/shield/incidents/UID/actions` | `shield` | `kind, revision, text` |
| `POST /api/room-device` | não usa | `version, values`. Só em produção |
| `POST /api/autonomy/regras/ID` | `autonomy` | `revision, enabled, minutes, hours` |
| `POST /api/avisos/preferencias` | `avisos` | `revision, muted, quiet, suspended, off, services` |
| `POST /api/avisos/manutencao` | `avisos` | `minutes, note, start`, `stop: true` ou `cancel: ID` |
| `POST /api/portal` | `portal` | `revision, order, favourites` |
| `POST /api/avisos/vistos` | `avisos` | `at` |

Nenhuma rota executa comandos, reinicia serviços ou altera containers.
