# AEGIS V11.6 Intelligence

## Pré-visualização com CLI 1.1.0

A partir da raiz do repositório, confirma as alterações num commit e executa
`aegis preview`. O painel aceita relatórios V11.5.5 com métricas em falta.
Para obter as novas métricas, executa `bash dashboard/install-v116.sh install`.
Esta operação substitui o coletor partilhado pelo serviço aegis-edge no servidor.
Mantém os IDs e o token Analytics atuais. Guarda a primeira versão anterior em
/usr/local/lib/aegis-shield/edge-pre-v116.py e valida uma recolha.
A CLI gere apenas o dashboard. Não lança esta instalação durante o deploy.

Para consultar a pré-visualização, se a porta 8453 estiver livre, usa
`sudo tailscale serve --bg --https=8453 http://127.0.0.1:8111`.
Confirma os três serviços, os gráficos e o JSON diário em Shield → Perimeter.
Remove a rota que criaste com `sudo tailscale serve --https=8453 off`
e fecha com `aegis close`. Após validação, usa `aegis deploy` e `aegis doctor`.
Para repor o coletor usa `bash dashboard/install-v116.sh restore`.
As tabelas adicionais permanecem no SQLite. A reversão do dashboard é separada.

## Interpretação

- Uma observação por intervalo de cinco minutos. A disponibilidade usa as
  observações com código, incluindo 0 para falha de ligação. Os tempos usam
  apenas respostas esperadas. O 404 da raiz do gateway não testa ficheiros.
- A comparação de tráfego exige uma recolha correspondente 24 horas antes.
  A correlação de falhas com o túnel partilhado indica uma hipótese a investigar.
- Países por serviço com base em estimativas Cloudflare. A consulta é independente
  e pode ficar indisponível. Mapa local simplificado a partir de Natural Earth,
  domínio público. Eventos de segurança amostrados por zona, até 1000 registos.
- Amostras retidas sete dias. O último dia UTC encerrado é exportável em JSON.
  Até 30 dias na tabela reports. Dias com falhas de recolha podem estar incompletos.
  Sem amostra correspondente à meia-noite, os totais Cloudflare ficam nulos.

## Telegram opcional

Executa `bash dashboard/install-v116.sh telegram-on` no terminal do servidor.
Os dois valores são pedidos sem eco e ficam em /etc/aegis-edge/telegram com
permissões 0600. A opção ativa envios reais na próxima recolha, incluindo
falhas já em curso. Duas falhas HTTP consecutivas do mesmo serviço geram
um aviso. Uma resposta esperada posterior gera a recuperação. Só são enviados
nomes dos serviços e estados. A deduplicação é local. Um erro de entrega pode
causar nova tentativa. O estado ligado não garante entrega.
Usa `bash dashboard/install-v116.sh telegram-off` para retirar a configuração
e apagar a credencial, inclusive antes de repor o coletor.
