# AEGIS · Traz para este PC as cópias cifradas do servidor, confirma-as e guarda um histórico próprio.
#   .\copiar.ps1             traz, confirma e aplica a retenção
#   .\copiar.ps1 -Verificar  volta a ler tudo o que já está guardado, incluindo as cópias antigas da Chérie e da infraestrutura
#   .\copiar.ps1 -Agendar    repete todos os dias às 20:30, com a tua conta e só com sessão iniciada
param([string]$Servidor = 'aegis@aegis-server', [string]$Raiz = (Join-Path $HOME 'AEGIS-Backups'), [int]$Dias = 7, [int]$Semanas = 4, [switch]$Verificar, [switch]$Agendar)
$ErrorActionPreference = 'Stop'
$Origem = '/var/lib/aegis-pc/para-o-pc'
$Destino = Join-Path $Raiz 'Servidor'
function Parar($texto) { Write-Host "PAROU: $texto"; exit 1 }
function Recibo($ficheiro) { @(Get-Content $ficheiro | Where-Object { $_ -match '^([0-9a-f]{64})\s+\*?([A-Za-z0-9._-]+)$' } | ForEach-Object { [pscustomobject]@{ Soma = $Matches[1]; Nome = $Matches[2] } }) }
function Certo($pasta, $linha) { $f = Join-Path $pasta $linha.Nome; (Test-Path -LiteralPath $f) -and ((Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLower() -eq $linha.Soma) }

if ($Verificar) {
  $certas = 0; $erradas = 0; $sem = 0
  foreach ($r in Get-ChildItem $Raiz -Recurse -File -Filter 'SHA256SUMS') { foreach ($l in Recibo $r.FullName) { if (Certo $r.DirectoryName $l) { $certas++ } else { $erradas++; Write-Host "ERRADA  $($r.Directory.Name)/$($l.Nome)" } } }
  # As cópias antigas têm a soma num ficheiro ao lado, só com o número.
  foreach ($a in Get-ChildItem $Raiz -Recurse -File -Filter '*.tar.gz') {
    $lado = @("$($a.FullName).sha256", ($a.FullName -replace '\.tar\.gz$', '.sha256')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $lado) { $sem++; continue }
    $soma = ([regex]'[0-9a-fA-F]{64}').Match((Get-Content -LiteralPath $lado -Raw)).Value.ToLower()
    if ($soma -and (Get-FileHash -LiteralPath $a.FullName -Algorithm SHA256).Hash.ToLower() -eq $soma) { $certas++ } else { $erradas++; Write-Host "ERRADA  $($a.Name)" }
  }
  Write-Host "Cópias certas: $certas. Erradas: $erradas. Sem recibo ao lado: $sem."
  if ($erradas) { exit 1 } else { exit 0 }
}
if ($Agendar) {
  $acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`""
  Register-ScheduledTask -TaskName 'AEGIS Copias do servidor' -Action $acao -Trigger (New-ScheduledTaskTrigger -Daily -At '20:30') -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable) -Force | Out-Null
  Write-Host 'Agendado para as 20:30, todos os dias.'; exit 0
}
New-Item -ItemType Directory -Force $Destino | Out-Null
$novo = Join-Path $Destino ('.a-receber-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $novo | Out-Null
try {
  & scp -q -o BatchMode=yes "${Servidor}:$Origem/SHA256SUMS" $novo
  if ($LASTEXITCODE) { Parar 'Não cheguei ao servidor, ou ainda não há cópias prontas.' }
  $lista = Recibo (Join-Path $novo 'SHA256SUMS')
  if (-not $lista) { Parar 'O recibo veio vazio.' }
  foreach ($l in $lista) {
    & scp -q -o BatchMode=yes "${Servidor}:$Origem/$($l.Nome)" $novo
    if ($LASTEXITCODE) { Parar "A cópia $($l.Nome) não chegou." }
    if (-not (Certo $novo $l)) { Parar "A cópia $($l.Nome) chegou diferente. Nada do que já tinhas mudou." }
    Write-Host "Recebida e igual: $($l.Nome)"
  }
  $nome = Get-Date -Format 'yyyy-MM-dd'
  $pasta = Join-Path $Destino $nome
  if (Test-Path $pasta) { Rename-Item $pasta ($nome + '-anterior-' + (Get-Date -Format 'HHmmss')) }
  Rename-Item $novo $nome
} finally { if (Test-Path $novo) { Remove-Item -Recurse -Force -LiteralPath $novo } }

# A retenção é do PC: apagar uma cópia no servidor não apaga as daqui. Só mexe em pastas com data feitas por este programa.
$todas = @(Get-ChildItem $Destino -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}$' } | Sort-Object Name -Descending)
$ficam = @($todas | Select-Object -First $Dias | ForEach-Object Name)
$ficam += @($todas | Group-Object { $d = [datetime]::ParseExact($_.Name, 'yyyy-MM-dd', $null); $d.AddDays(-(([int]$d.DayOfWeek + 6) % 7)).ToString('yyyy-MM-dd') } | Sort-Object Name -Descending | Select-Object -First $Semanas | ForEach-Object { ($_.Group | Sort-Object Name -Descending)[0].Name })
foreach ($p in $todas) { if ($ficam -notcontains $p.Name) { Remove-Item -Recurse -Force -LiteralPath $p.FullName; Write-Host "Expirou: $($p.Name)" } }
foreach ($p in Get-ChildItem $Destino -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}-anterior-\d{6}$' }) { Remove-Item -Recurse -Force -LiteralPath $p.FullName }
Write-Host "COPIADO. $(@($ficam | Select-Object -Unique).Count) dias guardados em $Destino."
