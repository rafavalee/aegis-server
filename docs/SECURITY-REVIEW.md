# Revisão de segurança · 30 de dezembro de 2026

Feita sobre o código, com testes automáticos e um browser com dados inventados. O estado do servidor é verificado à parte, pela auditoria. Não substitui um teste por outra pessoa.

| Área | O que foi verificado | Resultado |
| --- | --- | --- |
| Entrada | Palavra-passe com scrypt, comparação em tempo constante, 8 tentativas por minuto, segundo fator sem repetição de códigos | Sem falhas |
| Sessões | 32 bytes aleatórios, cookie `__Host-`, `Secure`, `HttpOnly` e `SameSite=Strict`, 12 horas | Faltava ver e terminar as outras. Acrescentado |
| Permissões | Uma rota nova fica fechada às contas de leitura até ser atribuída. Um teste percorre todas as rotas | Sem falhas |
| Pedidos que alteram | Origem, tipo de conteúdo e cabeçalho próprio em todos | Sem falhas |
| Vault | Caminhos com `..`, nomes hostis, HTML e tipos trocados. O que vem do Nextcloud nunca corre como página | Sem falhas |
| Envio no Vault | Origem, tamanho, nomes hostis, substituição de ficheiros e ligações cortadas a meio | Só cria ficheiros novos |
| Dados exportados | O CSV do Nexus neutraliza nomes que uma folha de cálculo executaria. Os relatórios escapam HTML. O Telegram não recebe nomes nem dados do quarto | Sem falhas |
| Dependências | `npm audit`: 0 vulnerabilidades conhecidas nesta data | CI passa a verificar |

## Limites aceites

- Quem tiver a sessão principal aberta lê os ficheiros do Vault. O segundo fator e a lista de sessões reduzem o risco, não o eliminam.
- O limite de tentativas é global: alguém na tailnet pode atrasar a tua entrada um minuto de cada vez. O SSH não é afetado.
- As sessões vivem em memória. Um deploy obriga a entrar outra vez.
- O registo de entradas não diz a conta.

## Por fazer

Triagem das imagens Docker com `infrastructure/security/images.sh`, contas das bases de dados com `infrastructure/security/bases.py`, e revisão por outra pessoa antes de uma release pública.
