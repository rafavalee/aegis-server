# Demonstração

O dashboard completo no teu PC, com dados inventados. Não precisa de servidor, Docker, Pi-hole nem Nextcloud.

```bash
cd dashboard && npm ci && npm run build && cd ..
node demo/start.mjs
```

Abre `http://localhost:8460` no Chrome, Edge ou Firefox e entra com a palavra-passe que aparece no terminal. `Ctrl+C` termina e apaga tudo.

| Ficheiro | Função |
| --- | --- |
| `data.mjs` | Dados fictícios e repetíveis. Usa endereços reservados para documentação |
| `services.mjs` | Pi-hole, Nextcloud e coletor do Atmosphere falsos, só em `127.0.0.1` |
| `start.mjs` | Prepara uma pasta temporária e arranca o servidor verdadeiro do dashboard |
| `smoke.mjs` | Testes de integração. Correm também no GitHub Actions |
| `load.mjs` | Carga controlada, só contra a demonstração |

Recusa correr num computador com o AEGIS instalado, porque usaria as mesmas portas. O controlo do ESP32 e o Telegram ficam desligados. A demonstração retira a política de segurança de conteúdos, por correr em HTTP local.

## Carga medida

30 de dezembro de 2026, numa máquina de desenvolvimento, não no servidor.

| Clientes | Pedidos por segundo | Falhas | Mediana mais lenta | Memória |
| ---: | ---: | ---: | --- | ---: |
| 1 | 255 | 0 | 11 ms, períodos | 231 MiB |
| 10 | 316 | 0 | 67 ms, análise | 257 MiB |

O container do dashboard tem um limite de 384 MiB. O servidor é mais lento do que a máquina deste teste.
