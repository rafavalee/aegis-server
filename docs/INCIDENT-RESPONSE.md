# Resposta a incidentes

Perdeste o acesso? Vai a [Perdi o acesso](ACCESS-RECOVERY.md).

Primeiro limitar o dano, depois perceber, e só no fim corrigir. Regista a hora de cada passo.

## Quando agir já

| Sinal | Primeiro passo |
| --- | --- |
| Entrada SSH ou no dashboard que não reconheces | Isolar o acesso, abaixo |
| Dispositivo desconhecido na tailnet | Remove-o na consola do Tailscale |
| Credencial num sítio público | Revoga-a no serviço de origem. Apagar o texto não chega |
| Ficheiros cifrados ou a desaparecer | Desliga o servidor da rede. Não ligues o disco de cópias |
| Site público a servir conteúdo estranho | Para só o container desse site |

## 1. Isolar

```bash
who; last -n 20                                   # quem está ou esteve ligado
sudo docker stop NOME_DO_CONTAINER                # só o serviço afetado
sudo tailscale serve --https=8452 off             # fecha o dashboard, mantém o SSH
```

Se desconfiares do próprio servidor, usa a consola física e desliga a rede. Não reinicies antes de recolher: perdes o que está em memória.

## 2. Guardar provas

```bash
umask 077; D=~/incidente-$(date +%Y%m%d-%H%M); mkdir "$D"
sudo journalctl --since "2 days ago" --no-pager > "$D/diario.txt"
sudo docker ps -a > "$D/containers.txt"
sudo ss -tupn > "$D/ligacoes.txt"
sudo python3 -I ~/aegis-github/infrastructure/platform/audit.py --rapida
```

O diário pode ter dados pessoais. Não o partilhes sem rever. As cópias anteriores ao incidente são provas e pontos de restauro: impede a limpeza com `sudo systemctl stop aegis-infrastructure-backup.timer aegis-cherie-backup.timer`.

## 3. Avaliar

O que foi acedido, desde quando e por onde. Compara com Shield, Access e com a linha temporal do Nexus. Se houver dados de clientes da Chérie envolvidos, regista-o logo: pode ser obrigatório avisar a CNPD, em regra até 72 horas depois de saberes, e as pessoas afetadas. Confirma com quem te possa aconselhar.

## 4. Recuperar

1. Troca as credenciais afetadas pela ordem de [CREDENTIALS.md](CREDENTIALS.md).
2. Se o sistema foi comprometido, instala de raiz com o [manual de recuperação](RECOVERY-MANUAL.md). Limpar por cima não dá garantias.
3. Usa uma cópia anterior ao incidente. Uma cópia recente pode trazer o problema.
4. Volta a ligar os backups e os acessos, um de cada vez.

## 5. Aprender

Escreve em poucas linhas: o que aconteceu, quando se notou, o que funcionou, o que falhou e uma alteração concreta. Marca o incidente no Shield como confirmado ou falso positivo.
