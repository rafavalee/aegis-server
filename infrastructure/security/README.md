# Segundo fator no dashboard

Opcional. Depois de ligado, o login pede a palavra-passe e um código de 6 dígitos de uma app de autenticação.

```bash
cd ~/aegis-github/infrastructure/security
python3 -I -B mfa.py ligar      # mostra a chave só no terminal
python3 -I -B mfa.py estado
python3 -I -B mfa.py desligar   # recuperação, por SSH ou na consola do servidor
```

- Se perderes o telemóvel, desliga por SSH e volta a ligar.
- O segredo fica na segunda linha de `~/.config/aegis/aegis.hash`, incluído nos backups.
- Só liga quando a versão ativa e a reserva suportam o código, para o `aegis rollback` continuar a funcionar.
- Antes de repor uma versão anterior a esta funcionalidade, desliga o segundo fator.

# Contas só de leitura

A conta principal não muda. As outras só veem as áreas que escolheres e nunca alteram nada.

```bash
python3 -I -B contas.py criar ana atmosphere,core
python3 -I -B contas.py listar
python3 -I -B contas.py areas ana atmosphere
python3 -I -B contas.py palavra-passe ana
python3 -I -B contas.py remover ana
```

- Áreas: `core` (inclui o Overview), `atmosphere`, `link`, `pihole` (Shield), `intel`, `autonomy` e `ensaios`. O Vault fica só para a conta principal, porque usa a tua credencial do Nextcloud.
- `link` mostra quem está em casa. `pihole`, `intel` e `autonomy` mostram incidentes. O `pihole` mostra também domínios visitados.
- O login só mostra o campo da conta quando existe pelo menos uma. Vazio, entra a principal.
- As contas ficam na base do dashboard. Seguem nos deploys. Um rollback volta à lista que existia nessa versão: confirma com `listar`.
- Quem usa a conta precisa também de acesso à tua rede Tailscale.

# Gateway das partilhas

`partilhas.sh` tira o gateway público da rede onde estão a base e o Redis do Nextcloud. Fica com uma rede só para ele e para o Nextcloud.

```bash
bash partilhas.sh ver
bash partilhas.sh aplicar
bash partilhas.sh repor
```

- Só avança se os dois containers puderem ser recriados sem trazer outras mudanças atrás.
- Compara o ficheiro de cada partilha antes e depois. Se for diferente, ou se a ligação SSH cair a meio, repõe as redes sozinho.
- O Nextcloud e as partilhas param alguns segundos.
