#!/usr/bin/env bash
# Instala uma versão do dashboard e observa-a. Só volta atrás sozinho se o autorizares neste comando.
# Uso: bash implantar.sh REVISÃO [MINUTOS]                    recomenda, não repõe
#      bash implantar.sh REVISÃO [MINUTOS] --repor-se-falhar  repõe a versão anterior se a verificação disser REPOR
set -euo pipefail
REV=${1:?Indica a revisão}; shift
MIN=5; AUTO=
for x in "$@"; do case $x in --repor-se-falhar) AUTO=1;; [1-9]|[1-5][0-9]) MIN=$x;; *) echo "Opção desconhecida: $x"; exit 2;; esac; done
state() { python3 -I -c 'import json,os,sys;v=json.load(open(os.path.expanduser("~/aegis-deployment/state.json")));print(v[sys.argv[1]] or "")' "$1"; }
old=$(state active)
aegis doctor || { echo 'O servidor já tinha avisos. Nada foi instalado.'; exit 1; }
aegis deploy "$REV"
new=$(state active)
[[ $new != "$old" ]] || { echo 'A versão ativa não mudou. Não há nada a observar.'; exit 1; }
code=0; aegis verify "$MIN" || code=$?
case $code in
0) echo 'A nova versão fica.';;
3) echo 'A nova versão fica, com pontos a rever.';;
4)
  [[ $AUTO ]] || { echo 'A verificação recomenda voltar atrás: aegis rollback --confirm'; exit 4; }
  # Se alguém mexeu entretanto, já não se sabe para onde se voltaria.
  [[ $(state active) == "$new" && $(state previous) == "$old" ]] || { echo 'A versão ativa mudou durante a observação. Não reponho sozinho.'; exit 4; }
  echo 'A verificação falhou e autorizaste a reposição.'
  aegis rollback --confirm && aegis doctor && echo 'Versão anterior reposta.'
  exit 4;;
*) echo "A verificação terminou com o código $code. Não reponho sem certeza."; exit "$code";;
esac
