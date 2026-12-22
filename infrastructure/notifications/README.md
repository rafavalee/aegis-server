# AEGIS Shield V11.7

Para o servidor Debian com CLI 1.1.0 e coletor Edge V11.6. Na raiz do projeto
executar `bash infrastructure/notifications/install.sh check`. Após o deploy
da V11.7, usar o mesmo comando com uma das opções abaixo.

- `enable` pede o token do bot e o chat ID sem eco. Ativa mensagens reais,
  incluindo os incidentes ativos na primeira leitura. Recusa a configuração
  antiga de Telegram HTTP. Se estiver ativa, guardar as credenciais e usar
  `bash dashboard/install-v116.sh telegram-off` antes de migrar.
- `test-message` envia um teste real sem incrementar o contador automático.
- `status` mostra o temporizador e o diário. O painel atualiza a cada recolha.
- `disable` desativa os envios e apaga a credencial. Conserva a deduplicação.

O temporizador consulta a produção aproximadamente uma vez por minuto.
O auxiliar privilegiado locate.sh usa Docker só para identificar a única
release em execução e a montagem de histórico. A aplicação não recebe
o socket. O serviço Python corre como aegis e compara o ID com a CLI.
O token reside em /etc/aegis-notify/bot e entra via LoadCredential.
A pré-visualização pode mostrar o estado da produção, mas não publica eventos.

São enviados domínio público ou categoria, referência de incidente, prioridade
e hora UTC. Mudanças Docker usam referências abreviadas. Notas, IPs de clientes,
nomes de containers e dados brutos não integram as mensagens. Um encerramento
significa que o Shield encerrou o episódio. Não garante que o serviço foi
recuperado, por exemplo se um container desapareceu do inventário.

Estado em /var/lib/aegis-notify/outbox.sqlite. Só uma aceitação pela API
confirma o envio. Falhas voltam a ser avaliadas na próxima leitura.
Uma resposta perdida pode causar repetição. Limite de 20 eventos por ciclo.
Mudanças Docker abrangem a última hora após a ativação e as 50 alterações
guardadas. Episódios que abram e fechem entre leituras podem não ser enviados.
Sem alertas durante paragem do servidor ou após rollback para V11.6.
