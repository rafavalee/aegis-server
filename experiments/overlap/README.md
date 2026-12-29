# Ensaio sobreposto · 3 de dezembro de 2026

Duas causas conhecidas na cópia de teste `aegis-restore`: a MariaDB parada e uma falha HTTP 500
injetada por um proxy de laboratório (`overlap-http-fixture.mjs`). A falha é verificada antes do
ensaio, retirada e reinjetada logo após a paragem da MariaDB.

| | Incidentes |
|---|---:|
| Causas conhecidas | 2 |
| Estratégia independente | 2 |
| Estratégia correlacionada | 1 |

A estratégia correlacionada agrupou as duas causas. O analisador trata qualquer HTTP 500 do
Nextcloud como possível sintoma de dependência.

## Limites

Um único ensaio, com falha simulada e injetada quase em simultâneo com a paragem. Não permite
estimar uma taxa de agrupamentos errados. Depois de retirada a falha injetada, a observação 10
ainda devolveu 500 enquanto a MariaDB arrancava.

`trace-20261203.json` contém as observações e o registo de intervenções. `dashboard/experiment.test.mjs`
reproduz o resultado. Os scripts esperam ficar ao lado de `dashboard/analisar-ensaio.mjs` no
ambiente preparado; rever antes de executar.
