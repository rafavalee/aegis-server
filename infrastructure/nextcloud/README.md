# Nextcloud: calendário, contactos e notas

São aplicações do próprio Nextcloud: não há containers, portas nem palavras-passe novas. Os dados ficam na mesma base e na mesma pasta que já entram no backup do Nextcloud.

**Estado:** preparado. Ainda não instalado no servidor.

```bash
cd ~/aegis-github/infrastructure/nextcloud
bash apps.sh ver
bash apps.sh instalar   # guarda a base antes
bash apps.sh repor      # desliga, sem apagar dados
```

## Ligar o telemóvel

Com o Tailscale ligado. No Nextcloud, em Definições pessoais, Segurança, cria uma palavra-passe de aplicação **só para o telemóvel**. Se o perderes, revogas essa.

| Sistema | Como |
| --- | --- |
| iPhone | Definições, Calendário, Contas, Adicionar conta, Outra, **Conta CalDAV**. Repete em Contactos com **Conta CardDAV** |
| Android | Aplicação DAVx⁵ (gratuita no F-Droid), entrar com endereço e utilizador |
| Notas | Aplicação Nextcloud Notes, nos dois |

Servidor: `https://aegis-server.TAILNET.ts.net`. Se não encontrar nada, usa o caminho completo, `https://aegis-server.TAILNET.ts.net/remote.php/dav/`.

## Confirmar

1. Cria um evento no telemóvel e vê-o no browser. Faz o contrário com um contacto.
2. No dia seguinte, confirma que o backup do Nextcloud terminou bem.
3. Antes de confiares nele para tudo, exporta os contactos atuais do telemóvel para um ficheiro.

A sincronização só acontece com o Tailscale ligado. O telemóvel guarda uma cópia e continua a funcionar sem ele.
