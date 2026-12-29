# Nexus · inventário da rede

O coletor lê, a cada minuto, os vizinhos que o Debian já conhece por ARP e NDP. Não envia nada à rede e corre sem root nem capacidades.

```bash
cd ~/aegis-github/infrastructure/nexus
bash install.sh install              # coletor passivo
bash install.sh import ~/router.csv  # lista copiada do router
bash install.sh status
bash install.sh remove               # rollback do coletor
```

O CSV começa por `nome,mac,ip,ligacao`. Guarda-o fora do repositório e apaga-o depois de importar.

## Descoberta ativa, opcional

```bash
sudo apt install nmap
bash install.sh scan-on              # mostra a rede e pede confirmação
bash install.sh scan-off
```

De 15 em 15 minutos, pergunta com `nmap -sn` quem está presente na /24 de casa. Não analisa portas. Pede os nomes apenas ao router e corta deles o que repita o MAC. Guarda a rede e a referência do router confirmadas em `scan-on` e recusa correr se mudarem. Usa apenas na tua própria rede.

## Limites

- Sem a descoberta ativa, só aparece quem comunica com o servidor.
- Uma entrada antiga identifica um equipamento, mas não prova que está ligado.
- Um MAC privado que mude aparece como equipamento novo.
- Se o servidor mudar de placa ou de router, corre `scan-on` outra vez.
- A chave em `/var/lib/aegis-nexus/key` liga cada referência ao equipamento. Entra no backup do estado depois de correr `sudo bash infrastructure/recovery/state/install.sh`. Sem ela, o inventário recomeça.
