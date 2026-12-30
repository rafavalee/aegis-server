# Recuperação controlada

O dashboard continua sem conseguir executar nada: só propõe. Este programa corre no terminal, como root, e faz **uma ação de cada vez, depois de a aprovares**.

**Estado:** instalado, sem nada autorizado por omissão. Recuperou um site verdadeiro a 30 de dezembro de 2026. O ensaio completo está em `experiments/autonomy`.

## O que o impede de fazer estragos

- Começa **sem nada autorizado**. Cada alvo entra à mão numa lista que só root pode alterar.
- Não corre o comando escrito na proposta. A ação é fixa e o alvo sai da lista.
- Bases de dados, Tailscale e o próprio dashboard são recusados mesmo que os ponhas na lista.
- Tens de escrever o nome exato do alvo, num terminal. Não há modo automático.
- Se o incidente acabar enquanto decides, não faz nada.
- Duas tentativas por alvo em 24 horas.
- Só diz que recuperou se o serviço ficar de pé cerca de 20 segundos, sem reinícios e com a sua verificação interna positiva.

## Instalar

```bash
cd ~/aegis-github/infrastructure/autonomy
sudo bash install.sh instalar
sudo bash install.sh autorizar site NOME_DO_CONTAINER
```

| Regra | Alvo |
| --- | --- |
| `site` | Containers dos sites, um comando por cada |
| `tunnel` | Container do túnel Cloudflare |
| `dns` | Container do Pi-hole |
| `collector` | `aegis-nexus.timer` |
| `backup` | `cherie-backup.service` |

## Usar

```bash
sudo aegis-agir                  # o que está autorizado e as propostas atuais
sudo aegis-agir executar site
sudo aegis-agir registo
```

Reiniciar um site corta-o durante segundos. Começa por um container sem importância.

**Se não recuperar**, não insiste. Um reinício não se desfaz: vê os registos com `sudo docker logs --tail 50 NOME`.

`sudo bash install.sh desligar` retira todas as autorizações.
