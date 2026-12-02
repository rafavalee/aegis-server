# AEGIS Sovereign

## Vistas

- **Overview** reúne as ligações aos módulos, o relevo animado e a telemetria disponível.
- **Vault** abre a instância privada do Nextcloud através do endereço Tailscale usado no projeto.
- **Shield** reúne o resumo, os gráficos, os rankings e as consultas recentes da integração Pi-hole.
- **Link** apresenta o ponto de entrada privado do Nextcloud. A lista de dispositivos e sessões Tailscale ainda requer uma integração.
- **Core** tem o relevo React Bits, as métricas Debian, o tempo desde o arranque e as sondas Nextcloud, MariaDB e DNS.
- **Ensaios** mantém a análise independente e correlacionada, com as leituras de evidência.

A interface usa React, TypeScript, Vite e o servidor Express existente. Os tokens e a composição Sovereign vivem em `dashboard/sovereign.css`. O símbolo topográfico da V6 reaparece na navegação e no favicon. O relevo React Bits no Overview e no Core tem uma alternativa estática e respeita a preferência de movimento reduzido. Os temas Obsidian, Porcelain e Sistema são guardados no navegador. A pesquisa abre com Ctrl+K ou ⌘+K, aceita setas e Enter e fecha com Escape.

## Executar no ASUS

Copia o pacote, extrai para uma pasta nova e corre `bash start-v7.1.sh`. O script usa o mesmo ficheiro de credencial de aplicação da V6, `~/.config/aegis/pihole.password`. Se a API do Pi-hole recusava essa credencial na V6, continua a ser necessário corrigi-la. Abre um túnel SSH para `127.0.0.1:8098` e acede ao painel pela porta local.

## Integrações por fazer

Navegação de ficheiros dentro de Vault, inventário e sessões Tailscale, Memories/Immich, Pulse/MQTT/ESP32, Edge, Intelligence, autenticação própria, notificações, administração e inventário Docker. A infraestrutura documentada no histórico inclui Redis, Portainer, restauro Nextcloud e Tailscale Serve. O seu estado atual precisa de medição ou confirmação específica antes de aparecer como estado do painel.

## Verificação

Cinco testes da lógica experimental, validação da sintaxe dos módulos Node e exercício do leitor de uptime com ficheiros de teste. A compilação Vite e as verificações visuais a 375, 390, 768, 1024, 1440 e 1920 px nos dois temas estão pendentes. O ambiente Windows não conseguiu resolver o registo npm e a instalação offline parou com EPERM em realpath. O acesso ao ASUS e os dados reais do Pi-hole continuam a depender da validação na tua sessão SSH.

