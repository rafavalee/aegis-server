# Wi-Fi do servidor

A 30 de dezembro de 2026, às 20:37, a placa do ASUS largou o router, tentou voltar três vezes num segundo e desistiu. O servidor continuou a trabalhar sem rede e só voltou com um reboot, às 20:49.

```bash
bash infrastructure/wifi/install.sh ver
bash infrastructure/wifi/install.sh instalar   # não corta a ligação
bash infrastructure/wifi/install.sh ensaiar    # corta cerca de um minuto, com o servidor por perto
bash infrastructure/wifi/install.sh retirar
```

- `instalar` desliga a poupança de energia da placa e verifica a ligação ao router a cada minuto.
- Depois de duas falhas seguidas volta a ligar a placa. Se não chegar, recarrega o driver, com esperas de 3, 5, 10 e 15 minutos.
- `ensaiar` prova a recuperação na placa verdadeira. Se a ligação não voltar em 5 minutos, o servidor desfaz a opção do driver e reinicia.
- Se o servidor passar a sair por cabo, o vigia não faz nada.

O ensaio de 30 de dezembro correu na placa verdadeira: o driver foi recarregado e a ligação voltou sem reiniciar. Falta ver o vigia agir sozinho numa queda real.

Não protege de uma falha do router ou da internet. O cabo continua a ser a solução certa.
