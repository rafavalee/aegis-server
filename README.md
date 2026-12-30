![Banner do AEGIS com a marca original e um relevo topográfico violeta](docs/assets/hero.svg)

# AEGIS

**Quando três sites falham ao mesmo tempo, é uma avaria ou são três?**

O AEGIS vigia um servidor doméstico, guarda cada incidente e propõe a causa provável, com provas a favor e contra. Corre num portátil ASUS reutilizado, com 8 GB de RAM.

[Experimentar](#experimentar-em-5-minutos) · [Testes](#o-que-foi-testado) · [Arquitetura](#como-funciona) · [Repositório](#o-que-está-onde) · [Nota técnica](relatorio/README.md) · [Documentação](#documentação)

![Página inicial do AEGIS com o relevo, os módulos e a telemetria do servidor](docs/assets/screenshots/overview-v14.webp)

## Experimentar em 5 minutos

Só precisas de [Node.js 24](https://nodejs.org). Não precisa de servidor e os dados são inventados. A primeira compilação usa a internet.

```bash
cd dashboard
npm ci
npm run build
cd ..
node demo/start.mjs
```

Abre `http://localhost:8460` e entra com a palavra-passe que aparece no terminal. `Ctrl+C` termina e apaga tudo.

## O que foi testado

| Caso | Como repetir, a partir da raiz | Resultado |
| --- | --- | --- |
| **Normal** | `node --no-warnings demo/smoke.mjs` | 25 verificações de integração certas, com serviços simulados |
| **Falha** | `node dashboard/experiment.mjs` | Três incidentes separados passam a dois com a correlação |
| **Limite** | `node --test dashboard/experiment.test.mjs` | **A correlação errou:** juntou duas causas independentes. [Ensaio e dados](experiments/overlap/README.md) |
| **Recuperação** | [Registo do ensaio no servidor](experiments/autonomy/README.md) | Site parado de propósito e recuperado em 17 min 24 s, com aprovação humana |

Todos os testes do dashboard: `npm test`, dentro de `dashboard/`. O GitHub corre-os, com os de Python, a cada commit.

**A decisão central.** Avisar por serviço gera ruído. Correlacionar reduz o ruído, mas pode esconder uma segunda falha. O AEGIS guarda os incidentes um a um e apresenta a correlação como hipótese.

**Um caso real.** A 30 de dezembro de 2026 a placa Wi-Fi do servidor perdeu o router e três sites ficaram inacessíveis. O servidor continuou a medir, e o diagnóstico apontou a ligação à Internet ou o túnel partilhado. O acesso só voltou com um reinício manual. [Evidência](docs/STATUS.md)

## Como funciona

![Arquitetura do AEGIS: acesso privado, servidor Debian com Docker, sondas, SQLite e sensor ESP32](docs/assets/architecture.svg)

Um incidente percorre quatro ficheiros:

1. [`dashboard/edge.py`](dashboard/edge.py) testa os sites e escreve um relatório.
2. [`shield-store.mjs`](dashboard/dashboard/shield-store.mjs) aplica as regras e guarda o incidente em SQLite.
3. [`diagnose.mjs`](dashboard/dashboard/diagnose.mjs) agrupa incidentes próximos e ordena as causas possíveis.
4. [`Diagnoses.tsx`](dashboard/dashboard/Diagnoses.tsx) mostra a hipótese, as provas e como verificar.

O dashboard só se abre pela rede privada. Não tem acesso ao Docker e não executa recuperações: propõe, e uma pessoa aprova no terminal.

## Módulos

| Módulo | Função |
| --- | --- |
| **Core** | CPU, memória, disco, temperatura, containers e ensaios de restauro |
| **Shield** | Incidentes de DNS, sites, túneis, Docker, cópias e acessos |
| **Intelligence** | Diagnóstico assistido, valores fora do habitual e relatórios. Só estatística e regras |
| **Link e Nexus** | Portal de aplicações e mapa dos equipamentos da rede |
| **Autonomy** | Propõe recuperações, com limites e aprovação humana |
| **Atmosphere** | Temperatura, humidade e luz relativa de um ESP32, por MQTT com TLS |
| **Vault** | Ficheiros do Nextcloud. As fotografias ficam no Immich |

| Mapa da rede, com dados de exemplo | Leituras do quarto |
| --- | --- |
| ![Mapa Nexus com equipamentos inventados à volta do router](docs/assets/screenshots/nexus-demo-v14.webp) | ![Atmosphere com temperatura, humidade e luz](docs/assets/screenshots/atmosphere-v14.webp) |

## O que está onde

| Pasta | Conteúdo |
| --- | --- |
| [`dashboard/`](dashboard) | Interface React, API Express, regras, diagnóstico e testes |
| [`demo/`](demo/README.md) | Demonstração com dados fictícios e testes de integração |
| [`experiments/`](experiments) | Ensaios com causas conhecidas, dados e resultados |
| [`infrastructure/`](infrastructure) | Coletores, instaladores, cópias, segurança e firmware do ESP32 |
| [`relatorio/`](relatorio/README.md) | Nota técnica de TAC M2 em LaTeX |
| [`docs/`](docs) | Estado, arquitetura, API, segurança e recuperação |
| [`scripts/`](scripts) | Sondas do servidor |
| [`history/`](history) | Versões antigas, fora dos testes atuais |

**Reutilizado:** Debian, Docker, Nextcloud, MariaDB, Redis, Pi-hole, Portainer, Immich, Tailscale, Cloudflare, Mosquitto, React, Express e React Bits. **Desenvolvido aqui:** o dashboard, a API, os coletores, as regras, o diagnóstico, o firmware, as ferramentas de instalação e recuperação, e os ensaios.

## Limites conhecidos

- O caso em que a correlação errou foi ensaiado uma vez. Não há taxas de erro.
- As cópias estão num PC da mesma casa. Falta reconstruir todos os serviços noutra máquina.
- O servidor ainda depende do Wi-Fi. Há um vigia que repõe a ligação, ensaiado mas ainda não visto a agir sozinho.
- É um protótipo de investigação, não uma versão final.

## Documentação

| Tema | Documentos |
| --- | --- |
| Estado e evidência | [Estado](docs/STATUS.md) · [Roadmap](ROADMAP.md) · [Alterações](CHANGELOG.md) |
| Perceber | [Plataforma em detalhe](docs/PLATFORM.md) · [Arquitetura](docs/ARCHITECTURE.md) · [Regras do Shield](docs/SHIELD.md) · [API](docs/API.md) |
| Instalar e operar | [Instalação](infrastructure/platform/README.md) · [Administração](docs/ADMIN.md) · [Comandos](docs/DEPLOYMENT.md) |
| Segurança e recuperação | [Segurança](SECURITY.md) · [Privacidade](docs/PRIVACY.md) · [Manual de recuperação](docs/RECOVERY-MANUAL.md) · [Resposta a incidentes](docs/INCIDENT-RESPONSE.md) |

## Autor

**Rafael Sousa Vale** · Licenciatura em Informática, Universidade da Maia · Tópicos Avançados da Computação, M2.

Ainda sem licença, de propósito: o código pode ser lido, mas não reutilizado. Será aberto quando o projeto estiver estável.
