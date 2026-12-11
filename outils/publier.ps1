# Publie SknIADetector sur GitHub : dépôt public SknIADetector, page de présentation sur GitHub Pages (dossier docs/).
$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot
$version = (Get-Content "$racine\package.json" -Raw | ConvertFrom-Json).version
$zip = "$racine\site\SknIADetector-$version.zip"
$zipWin = "$racine\site\SknIADetector-$version-windows.zip"
$depot = Join-Path $env:TEMP 'SknIADetector-depot'

gh auth status | Out-Null
$login = gh api user --jq .login
$id = gh api user --jq .id
Write-Host "Compte GitHub : $login"

if (Test-Path $depot) { Remove-Item -Recurse -Force $depot }
New-Item -ItemType Directory $depot | Out-Null
Expand-Archive $zip $depot
Get-ChildItem "$depot\SknIADetector" -Force | Move-Item -Destination $depot
Remove-Item "$depot\SknIADetector"
New-Item -ItemType Directory "$depot\docs" | Out-Null
# Les archives vont dans une « release » GitHub (la version Windows dépasse la taille conseillée pour un dépôt) ; la page pointe vers elles.
(Get-Content "$racine\site\index.html" -Raw).Replace('href="SknIADetector-', "href=`"https://github.com/$login/SknIADetector/releases/download/v$version/SknIADetector-") | Set-Content "$depot\docs\index.html" -NoNewline -Encoding utf8
@"
node_modules/
rapports/*
!rapports/.garder
corpus/*
!corpus/.garder
test/tmp/
data/etat-maj.json
data/index-corpus.json
evaluation/donnees/humains.json
"@ | Set-Content "$depot\.gitignore" -Encoding utf8

Set-Location $depot
git init -b main | Out-Null
# Adresse « noreply » de GitHub : l'adresse e-mail personnelle n'apparaît pas dans l'historique public.
git config user.name $login
git config user.email "$id+$login@users.noreply.github.com"
git add -A
git commit -q -m "SknIADetector $version" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
gh repo create SknIADetector --public --source . --push --description "Detecteur local de similitude et de marques d'ecriture IA pour memoires et theses (seuil CAMES 20 %)"
gh release create "v$version" $zip $zipWin --repo "$login/SknIADetector" --title "SknIADetector $version" --notes "Version Windows sans installation : SknIADetector-$version-windows.zip. Version standard (Node.js 20+) : SknIADetector-$version.zip."
gh api -X POST "repos/$login/SknIADetector/pages" -f "source[branch]=main" -f "source[path]=/docs" | Out-Null
Write-Host ""
Write-Host "Depot : https://github.com/$login/SknIADetector"
Write-Host "Page  : https://$login.github.io/SknIADetector/ (en ligne apres une a deux minutes)"
