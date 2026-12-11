# Publie une nouvelle version sur le dépôt GitHub SknIADetector existant :
# remplace le code par celui de l'archive standard, met à jour la page (docs/), puis crée la release.
# À lancer après outils/paquet.js et outils/windows.js.
$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot
$version = (Get-Content "$racine\package.json" -Raw | ConvertFrom-Json).version
$zip = "$racine\site\SknIADetector-$version.zip"
$zipWin = "$racine\site\SknIADetector-$version-windows.zip"
foreach ($f in $zip, $zipWin) { if (-not (Test-Path $f)) { throw "Archive absente : $f" } }

gh auth status | Out-Null
$login = gh api user --jq .login
$id = gh api user --jq .id
$depot = Join-Path $env:TEMP 'SknIADetector-maj'
if (Test-Path $depot) { Remove-Item -Recurse -Force $depot }
gh repo clone "$login/SknIADetector" $depot -- --depth 1
if ($LASTEXITCODE) { throw 'clonage impossible' }

# Tout retirer sauf .git, puis déposer la nouvelle version.
Get-ChildItem $depot -Force | Where-Object { $_.Name -ne '.git' } | Remove-Item -Recurse -Force
$tmp = Join-Path $env:TEMP 'SknIADetector-maj-zip'
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
Expand-Archive $zip $tmp
Get-ChildItem "$tmp\SknIADetector" -Force | Move-Item -Destination $depot
Remove-Item -Recurse -Force $tmp
New-Item -ItemType Directory "$depot\docs" | Out-Null
(Get-Content "$racine\site\index.html" -Raw).Replace('href="SknIADetector-', "href=`"https://github.com/$login/SknIADetector/releases/download/v$version/SknIADetector-") | Set-Content "$depot\docs\index.html" -NoNewline -Encoding utf8
@"
node_modules/
rapports/*
!rapports/.garder
corpus/*
!corpus/.garder
test/tmp/
modeles/
data/modeles/
data/etat-maj.json
data/index-corpus.json
data/index-semantique.json
evaluation/donnees/humains.json
evaluation/donnees/theses-bilingues.json
"@ | Set-Content "$depot\.gitignore" -Encoding utf8

Set-Location $depot
git config user.name $login
git config user.email "$id+$login@users.noreply.github.com"
git add -A
$notes = Get-Content "$racine\outils\notes-version.txt" -Raw -Encoding utf8
git commit -q -m "SknIADetector $version" -m $notes -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push origin HEAD
if ($LASTEXITCODE) { throw 'envoi impossible' }
gh release create "v$version" $zip $zipWin --repo "$login/SknIADetector" --title "SknIADetector $version" --notes $notes
if ($LASTEXITCODE) { throw 'release impossible' }
Write-Host "Depot : https://github.com/$login/SknIADetector"
Write-Host "Page  : https://$login.github.io/SknIADetector/"
