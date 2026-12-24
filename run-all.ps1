Set-Location "d:\fileconvterbymano-main"
$env:PATH = [System.Environment]::GetEnvironmentVariable("PATH","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("PATH","User")

$npm = "C:\Program Files\nodejs\npm.cmd"
$npx = "C:\Program Files\nodejs\npx.cmd"

Write-Host "=== npm install ===" -ForegroundColor Cyan
& $npm install
if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: npm install" -ForegroundColor Red; exit 1 }

Write-Host "=== npm run typecheck ===" -ForegroundColor Cyan
& $npm run typecheck
if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: typecheck" -ForegroundColor Red; exit 1 }

Write-Host "=== npm run lint ===" -ForegroundColor Cyan
& $npm run lint
if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: lint" -ForegroundColor Red; exit 1 }

Write-Host "=== npm run build ===" -ForegroundColor Cyan
& $npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: build" -ForegroundColor Red; exit 1 }

Write-Host "=== npx playwright install chromium ===" -ForegroundColor Cyan
& $npx playwright install chromium
if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: playwright install" -ForegroundColor Red; exit 1 }

Write-Host "=== npm run test:e2e ===" -ForegroundColor Cyan
& $npm run test:e2e
if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: test:e2e" -ForegroundColor Red; exit 1 }

Write-Host "=== ALL STEPS PASSED ===" -ForegroundColor Green
