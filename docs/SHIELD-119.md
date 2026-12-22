# AEGIS V11.9 · Consolidação do Shield

Base de instalação V11.8.1 com CLI 1.1.0, Edge, Access e Telegram já configurados.
O instalador externo tem os modos check, preview, audit, deploy e deploy --daily.
A preview usa uma cópia SQLite e mostra o estado da central de produção.
O deploy prepara um snapshot, encerra a preview, valida a aplicação e depois
atualiza o emissor no servidor. Os dois componentes têm ciclos independentes.

## O que medir

O histórico começa na primeira leitura desta versão. A tabela shield_days no
shield.sqlite guarda até 30 dias UTC, incluindo hoje, em linhas agregadas.
A atualização do histórico e do registo de incidentes usa uma transação.
As datas indicam quando o Shield observou a transição. Urgentes inclui entradas
e agravamentos para prioridade alta. O pico mede incidentes ativos simultâneos.
Um intervalo de cinco minutos conta uma vez. Conta como parcial se alguma
verificação falhar nesse intervalo. Intervalos sem recolha não contam como êxito.
Dias sem dados ficam vazios. O histórico da preview não passa para produção.
O JSON da Overview inclui métricas e horas de recolha, sem notas ou nomes de pares.

Em Incidentes, classificar os encerrados após investigação. A última revisão
prevalece, até seis por episódio. A proporção de falsos positivos usa apenas
os classificados entre os 20 encerrados guardados. A classificação não suprime
novos avisos. Identificar tendências requer observação real ao longo do tempo.

## Verificações e alertas

As 11 verificações acompanham a qualidade dos dados e não provam a disponibilidade
de todos os serviços. A auditoria Docker usa o inventário declarado. Uma raiz
com escrita, socket, utilizador, política de reinício ou rede host justificam
revisão consoante a função. Não altera containers, permissões nem limites.
O modo audit recolhe ainda informação de recursos, timers e utilização de disco.

O emissor deteta fontes incompletas e ausência do relatório de produção durante
pelo menos três minutos observados. Uma pausa superior a 150 segundos reinicia
a espera de avisos ainda não enviados. Também comunica o regresso dos dados.
A central não consegue avisar da sua própria paragem, da perda de rede nem de
um servidor desligado. O painel indica a idade da leitura do Telegram.

A central adia entradas com nomes exatos de previews da CLI por 180 segundos.
Se observar entrada e saída em menos de 180 segundos, omite ambos os avisos
de ciclo de vida. O nome é uma heurística. O inventário conserva os eventos.
As alterações de configuração e alertas de risco continuam independentes.

## Operação após a instalação

Usar bash infrastructure/notifications/v119.sh seguido de uma opção.

- status consulta o temporizador e os últimos registos.
- daily-on autoriza o envio para o chat já configurado. No primeiro ciclo após
  as 08:00 UTC envia os números do dia UTC anterior, se existirem observações.
  Não inclui notas, nomes ou endereços. Não recupera dias anteriores em atraso.
  O emissor memoriza a aceitação pela API. Uma resposta perdida pode causar
  repetição. O dia de instalação pode estar incompleto.
- daily-off desativa apenas o resumo.
- restore repõe o emissor anterior e desativa o resumo. Para reverter também o
  dashboard usar aegis rollback --confirm sabendo que se retoma a base anterior.
  Fazer aegis backup antes de reverter para preservar as alterações recentes.

## Validação de campo

Confirmar em ambos os temas a navegação por teclado, 7 e 30 dias, o JSON,
as referências Docker e as horas UTC. Verificar o relatório após dois ciclos.
Em ambiente isolado, confirmar avisos e recuperações com dados sintéticos.
Verificar a primeira entrega diária no chat. Validar o consumo com várias
amostras antes de alterar limites. Não publicar os relatórios privados.
