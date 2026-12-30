# Contribuir

O AEGIS nasceu para um servidor específico. Propostas pequenas e verificáveis são as mais fáceis de aceitar.

## Preparar

```bash
cd dashboard && npm ci && npm test && npm run build && cd ..
node demo/smoke.mjs     # integração, com dados inventados
node demo/start.mjs     # para ver no browser
```

Precisas de Node 24 e Python 3.13. Os testes em Python correm em cada pasta com `python3 -B -m unittest`. Alguns precisam de `openssl`, `mosquitto`, `restic` ou `g++` e são ignorados sem eles.

## Regras

- **O dashboard não executa nada.** Sem socket do Docker, sem systemd, sem comandos. O que precisa de privilégios fica num coletor pequeno que publica JSON.
- **Falta de dados não é ausência.** Uma fonte parada mostra "sem dados", nunca zero, desligado ou saudável.
- **Nada de segredos nem dados verdadeiros** no Git, nos testes ou nas capturas. Usa os endereços `192.0.2.0/24` e domínios `.invalid`.
- **Dados de pessoas** são opcionais, curtos e explicados no ecrã.
- **O Atmosphere não usa o Telegram.**
- Uma regra nova precisa de um teste que a dispara e de outro em que não deve disparar.
- Uma rota nova tem de entrar em `accounts.mjs` e em `docs/API.md`. Há testes que o confirmam.
- Interface em português de Portugal, com frases curtas.

## Enviar

1. Um assunto por pedido, com o motivo e a forma de testar.
2. `npm test`, a integração e os testes Python sem falhas.
3. Atualiza o `CHANGELOG.md`. Diz se é preciso reinstalar um coletor e como se volta atrás.
4. Não digas que está validado no servidor se só correu em testes.

Problemas de segurança: contacta o autor em privado, como diz o [SECURITY.md](SECURITY.md).
