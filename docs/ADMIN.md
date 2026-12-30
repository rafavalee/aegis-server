# Manual de administração

## Todos os dias

O resumo do Telegram e o relatório das 7h dizem se há algo para ver. No dashboard, começa por **Avisos** e **Shield, Overview**.

| Quero | Onde |
| --- | --- |
| Saber se está tudo bem | `aegis doctor` ou Shield, Overview |
| Perceber uma falha | Intelligence, Diagnóstico assistido |
| Ver o que mudou na rede de casa | Link, Nexus |
| Confirmar os backups | Core, Recovery |
| Rever firewall, contas e versões | Shield, Servidor |
| Encontrar um equipamento ou incidente | `Ctrl+K` |

## Antes de mexer no servidor

1. Avisos, Preferências, **Manutenção**. Podes marcá-la com antecedência. Os avisos que não são urgentes esperam e os incidentes ficam marcados.
2. `aegis backup` e, se fores mexer em dados, confirma a data da última cópia em Core.
3. Mantém uma segunda sessão SSH aberta quando mudares rede, SSH ou firewall.
4. No fim, `aegis verify 5` e termina a manutenção.

## Comandos

| Comando | Faz |
| --- | --- |
| `aegis status` | Versão ativa e reserva |
| `aegis doctor` | Verifica o dashboard, os coletores e os backups |
| `aegis deploy REVISÃO` | Testa, valida uma preview e troca. Repõe a anterior se falhar |
| `aegis verify 5` | Observa cinco minutos e diz MANTER, REVER ou REPOR |
| `aegis rollback --confirm` | Volta à versão anterior e à base de dados dela |
| `aegis backup` | Copia as bases do dashboard |
| `aegis cleanup` | Retira versões antigas geridas pela CLI |
| `aegis logs`, `aegis history` | Registo do container e histórico de operações |

Depois de um rollback, os nomes, notas e classificações feitos na versão retirada não aparecem.

## Todos os meses

- Autonomy, Calendário de manutenção: faz o que estiver em **Está na altura**.
- Intelligence, Capacidade: vê o crescimento das bases e o estado dos discos.
- Shield, Servidor: vê os pontos em **Rever** e a idade das imagens e das credenciais.
- Instala as atualizações do Debian durante uma manutenção. Reinicia se o resumo o pedir.
- `sudo python3 -I infrastructure/recovery/drills/atmosphere.py` confirma que o backup ainda se consegue repor.
- O ensaio de todas as cópias corre sozinho no dia 2. Para o fazer já: `bash infrastructure/recovery/drills/install.sh agora`. O resultado aparece em Core.
- `bash infrastructure/platform/atualizar.sh corrigir CONTAINER` aplica as correções do Alpine ou do Debian quando a imagem publicada ainda não as traz.
- `bash infrastructure/wifi/install.sh ver` mostra o estado do Wi-Fi do servidor, a última queda e o que o vigia fez.
- No PC: `powershell -ExecutionPolicy Bypass -File copiar.ps1` traz as cópias cifradas, e com `-Verificar` volta a ler todas. O ficheiro está em `infrastructure/recovery/pc`.
- `sudo python3 -I infrastructure/security/isolamento.py` confirma que nenhum container chega à base de outro projeto.
- `bash infrastructure/platform/arrumar-ramos.sh ver` mostra se o `main` do servidor está atrasado e que ramos de ensaio se podem guardar.
- `bash infrastructure/platform/limites.sh ver` mostra a memória de cada container e o teto. Repete `aplicar` depois de atualizar imagens.
- Confirma que existe uma cópia recente no PC.

## Adaptar a outra instalação

Antes de instalar, troca os nomes dos três sites e dos containers que os servem. O comando muda o dashboard, os coletores e os avisos de uma vez:

```bash
python3 infrastructure/platform/personalizar.py              # mostra o que está
python3 infrastructure/platform/personalizar.py --sites exemplo.pt loja.exemplo.pt outro.pt --containers site-web loja-web outro-web
```

São sempre três, em duas zonas do Cloudflare: o primeiro e o terceiro. O segundo é um endereço protegido, em que se espera um 404. As aplicações do portal e o túnel SSH mudam-se em `dashboard/dashboard/site.mjs`. Em Preferências, desliga as páginas que não usas. O backup da Chérie é próprio deste servidor: não o instales.

## Publicar uma versão

Depois de validada no servidor: `git tag -a v14.9 -m 'V14 estável' && git push origin v14.9`. O GitHub repete os testes e cria um rascunho de release. Só fica público quando o aprovares.

## Atualizar uma aplicação

Uma de cada vez, com cópia recente. Lê as notas da versão nova.

```bash
cd PASTA_DA_APLICACAO
sudo docker compose pull
sudo docker compose up -d
sudo docker compose ps
```

O Nextcloud só pode subir uma versão principal de cada vez. As bases de dados não devem mudar de versão principal desta forma: exigem exportar e importar.

## Atualizar o AEGIS

```bash
cd ~/aegis-github && git fetch origin && git log --oneline HEAD..origin/main
git checkout main && git merge --ff-only origin/main
bash infrastructure/deployment/AEGIS-Install.sh   # só se a CLI mudou
aegis deploy HEAD && aegis verify 5
```

Os coletores não fazem parte do deploy. O [verificador](../infrastructure/platform/README.md) e a auditoria dizem quais são diferentes do Git, e o `CHANGELOG.md` diz quando é preciso reinstalar um.

## Desinstalar

Guarda primeiro uma cópia fora do servidor. Isto retira só o AEGIS: Nextcloud, Pi-hole, Chérie e os dados deles não são tocados.

1. Backups: `systemctl list-timers 'aegis-*' 'cherie-*'`. Decide quais queres manter. Sem eles, o servidor deixa de ter cópias.
2. Coletores com instalador: `bash infrastructure/nexus/install.sh remove`, `bash infrastructure/security/install-posture.sh remove`.
3. Restantes: `sudo systemctl disable --now NOME.timer` para `aegis-notify`, `aegis-access`, `aegis-edge`, `aegis-perimeter`, `aegis-shield-docker` e `aegis-drill-status`.
4. Acesso: `sudo tailscale serve --https=8452 off`.
5. Dashboard: `sudo docker ps -a --filter label=dev.rafaelvale.aegis.managed`, e depois `sudo docker stop` e `sudo docker rm` de cada um.
6. Só depois de confirmares a cópia: `~/aegis-deployment`, `~/.config/aegis`, `/etc/aegis-*`, `/var/lib/aegis-*` e `/usr/local/lib/aegis-*`.
7. Revoga os tokens do Telegram e do Cloudflare e a palavra-passe de aplicação do Nextcloud.

As palavras-passe de recuperação em `/etc/aegis-recovery` são precisas para abrir cópias antigas. Não as apagues sem outra cópia.
