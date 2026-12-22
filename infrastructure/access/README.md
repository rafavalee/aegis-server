# AEGIS V11.8 · Access

Requer CLI 1.1.0, Edge V11.6 e Telegram V11.7.1. O painel continua a usar
a autenticação existente. Não altera o firewall, o SSH, a política do Tailscale
nem os limites de autenticação. Não envia mensagens durante os testes locais.

A partir da raiz, executar `bash infrastructure/access/install.sh install` para
instalar o coletor no servidor. Verificar a preview. Antes de promover a versão
usar a opção `relay` para atualizar apenas o processo das notificações na próxima
execução, sem voltar a escrever o token. Usar `status` para validar, `peers` para
identificar os dispositivos localmente e `disable` para parar o temporizador.
O ficheiro anterior do emissor fica em /usr/local/lib/aegis-notify/notify.pre118.
O rollback da CLI afeta apenas o dashboard. Após um rollback a V11.7.1 pode
continuar a usar o emissor novo. A paragem da recolha não apaga o histórico.

## Cobertura e privacidade

- A cada minuto uma unidade como aegis recebe o grupo suplementar systemd-journal
  só durante o serviço. Este grupo pode ler todo o diário do sistema. O coletor
  consulta os últimos 5000 registos em 24 h com _COMM de SSH ou sudo, filtra
  _UID=0 para SSH e reconhece padrões OpenSSH e PAM. Para sudo aceita o
  UID do invocador e valida o executável quando presente. Sem executável,
  aceita apenas root ou transporte syslog, indicando as aberturas sem
  confirmação no painel. Estas observações não provam a identidade do autor. Só envia contagens e os últimos 100
  eventos classificados para /var/lib/aegis-edge/public/access.json. Logs
  ausentes, rodados, traduções e outros formatos reduzem a cobertura.
  Uma autorização de chave SSH recusada pode contar como falha mesmo que a
  tentativa seguinte tenha sucesso. As contagens são globais por serviço.
- Dashboard guarda até 2048 eventos em shield.sqlite. Limpeza após sete dias
  na próxima inserção. São mostrados até 100 eventos web das últimas 24 h.
  A expiração é observada na limpeza das sessões. O arranque reinicia as
  sessões em memória. Os 429 são agregados a um registo por minuto e não
  contam como palavra-passe incorreta. A preview tem histórico próprio.
- Dispositivos são pares visíveis, excluindo o servidor. Referências derivadas
  do ID estável com HMAC local. Estado em /var/lib/aegis-access/seen.json.
  A primeira recolha válida cria a referência inicial. Pares ausentes há mais
  de 30 dias podem ser considerados novos no regresso. O histórico mostra até
  100 novos pares em 24 h. Os avisos expiram uma hora após a deteção com
  leitura válida. O desaparecimento de dados deixa o incidente por confirmar.
- Os avisos por cinco falhas em dez minutos são independentes para SSH e web.
  A central V11.7.1 envia os incidentes observados em produção e os respetivos
  encerramentos. Não envia notas, endereços, comandos, nomes ou IDs de sessões.
  O funcionamento depende do servidor e dos ciclos de observação.


V11.8.1 mostra o nome simples declarado pelo par no painel autenticado e
no relatório local de acesso. Não o grava no histórico de pares nem o
envia para Telegram. Os quatro caracteres finais ajudam a distinguir
nomes repetidos. A referência completa continua disponível. No inventário
Docker, a referência curta é calculada a partir do nome, tal como no
Telegram. Não é um identificador único de uma instância.
