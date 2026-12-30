#!/usr/bin/env bash
# Procura vulnerabilidades conhecidas nas imagens em uso. Só lê. Guarda o detalhe em ~/aegis-imagens.
# O Trivy nunca recebe o socket do Docker nem a rede durante a análise: cada imagem é exportada para um ficheiro.
# Versão fixa de propósito: em março de 2026 foram publicadas imagens adulteradas com as etiquetas 0.69.4, 0.69.5, 0.69.6 e latest.
set -euo pipefail
TOOL=${TRIVY_IMAGE:-aquasec/trivy:0.69.3}
[[ $TOOL =~ :0\.69\.[456]$ || $TOOL =~ :latest$ || $TOOL != *:* ]] && { echo 'Essa versão do Trivy não é aceite.'; exit 1; }
[[ $(id -un) == aegis ]] || { echo 'Executa como aegis.'; exit 1; }
sudo -v
free=$(df --output=avail -B1G /var/tmp | tail -1)
(( free >= 8 )) || { echo 'São precisos 8 GiB livres.'; exit 1; }
D=(sudo docker)
OUT=$HOME/aegis-imagens/$(date +%Y%m%d-%H%M)
umask 077
mkdir -p "$OUT"
WORK=$(mktemp -d /var/tmp/aegis-imagens.XXXXXX)
trap 'rm -rf -- "$WORK"' EXIT
mkdir "$WORK/cache"
box=(run --rm --cap-drop ALL --security-opt no-new-privileges:true --user "$(id -u):$(id -g)" --memory 2g -e HOME=/tmp -e TMPDIR=/cache --tmpfs /tmp:rw,size=1500m -v "$WORK/cache:/cache")
"${D[@]}" pull --quiet "$TOOL" >/dev/null
echo 'A transferir a base de vulnerabilidades. Pode demorar alguns minutos.'
"${D[@]}" "${box[@]}" "$TOOL" image --quiet --cache-dir /cache --download-db-only
"${D[@]}" "${box[@]}" "$TOOL" image --quiet --cache-dir /cache --download-java-db-only || echo 'Sem a base Java: esses pacotes ficam de fora.'
"${D[@]}" ps --format '{{.Image}}' | sort -u | while read -r image; do
  name=$(tr -c 'A-Za-z0-9._\n-' _ <<<"$image")
  sudo docker save "$image" | cat >"$WORK/image.tar"
  if "${D[@]}" "${box[@]}" --network none -v "$WORK/image.tar:/image.tar:ro" "$TOOL" image --quiet --cache-dir /cache --offline-scan --skip-db-update --skip-java-db-update \
      --scanners vuln --severity HIGH,CRITICAL --format json --input /image.tar </dev/null >"$OUT/$name.json"; then
    python3 -I - "$OUT/$name.json" "$image" <<'PY'
import json, sys
found = {}
for r in json.load(open(sys.argv[1])).get('Results') or []:
    for v in r.get('Vulnerabilities') or []:
        found[(v['VulnerabilityID'], v['PkgName'])] = (v['Severity'], bool(v.get('FixedVersion')))
n = lambda s, f=None: sum(1 for a, b in found.values() if a == s and (f is None or b == f))
print(f"{sys.argv[2]}: críticas {n('CRITICAL')} ({n('CRITICAL', True)} com correção) · altas {n('HIGH')} ({n('HIGH', True)} com correção)")
PY
  else
    echo "$image: análise falhou"
  fi
done | tee "$OUT/resumo.txt"
echo "Detalhe em $OUT. Começa pelas críticas com correção: normalmente basta atualizar a imagem, depois de uma cópia."
echo 'Uma vulnerabilidade listada não prova que seja explorável neste servidor.'
