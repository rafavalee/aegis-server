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
