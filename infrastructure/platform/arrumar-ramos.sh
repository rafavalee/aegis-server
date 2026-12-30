#!/usr/bin/env bash
# Arruma os ramos locais do servidor: põe main igual ao GitHub e guarda num ficheiro os ramos de ensaio antigos.
# ver | executar      Nada muda no GitHub, no código em uso nem no dashboard.
# Ficam sempre o ramo atual e os dois ensaios mais recentes. Para recuperar um: git fetch FICHEIRO ensaio/NOME:ensaio/NOME
set -euo pipefail
G=${G:-$HOME/aegis-github}
KEEP=${KEEP:-$HOME/aegis/ramos}
[[ ${1:-ver} =~ ^(ver|executar)$ ]] || { echo 'ver | executar'; exit 2; }
g() { git -C "$G" "$@"; }
g fetch -q origin
now=$(g branch --show-current)
echo "Ramo atual: ${now:-nenhum}"
behind=$(g rev-list --count main..origin/main); ahead=$(g rev-list --count origin/main..main)
echo "main: $behind commits atrás do GitHub, $ahead à frente"
mapfile -t old < <(g for-each-ref --sort=-creatordate --format='%(refname:short)' refs/heads/ensaio | grep -vxF "${now:-.}" | tail -n +3)
echo "Ensaios antigos: ${#old[@]}"; (( ${#old[@]} == 0 )) || printf '  %s\n' "${old[@]}"
[[ ${1:-ver} == executar ]] || exit 0
if (( ahead )); then echo 'main tem commits só daqui: fica como está.'
elif [[ $now == main ]]; then g merge -q --ff-only origin/main; echo 'main atualizado.'
else g branch -q -f main origin/main; echo 'main atualizado.'; fi
(( ${#old[@]} )) || exit 0
mkdir -p "$KEEP"; chmod 700 "$KEEP"; F=$KEEP/ensaios-$(date +%Y%m%d-%H%M%S).bundle
g bundle create -q "$F" "${old[@]}"; chmod 600 "$F"
# Só apaga depois de confirmar que o ficheiro abre sozinho e tem cada ramo no commit certo.
T=$(mktemp -d); trap 'rm -rf -- "${T:?}"' EXIT
git init -q --bare "$T/r"; git -C "$T/r" fetch -q "$F" 'refs/heads/*:refs/heads/*'
for b in "${old[@]}"; do [[ $(git -C "$T/r" rev-parse "$b") == "$(g rev-parse "$b")" ]] || { echo "O ficheiro não tem $b. Nada foi apagado."; exit 1; }; done
g branch -q -D "${old[@]}"
echo "Guardados em $F e retirados daqui."
