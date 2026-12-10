Write-Host "=== 1. WHERE AdminDashboard IS USED ===" -ForegroundColor Cyan
Get-ChildItem -Path ".\services\web\src" -Recurse -File | Select-String -Pattern "AdminDashboard" | Select-Object Path, LineNumber, Line

Write-Host "`n=== 2. MENU / ITEMS / ROUTES / APP ENTRY ===" -ForegroundColor Cyan
Get-ChildItem -Path ".\services\web\src" -Recurse -File | Select-String -Pattern "menu|Menu|items|route|Route|admin|dashboard|hash|pathname|useState" | Select-Object -First 60 Path, LineNumber, Line

Write-Host "`n=== 3. ALL FILES IN services\web\src ===" -ForegroundColor Cyan
Get-ChildItem -Path ".\services\web\src" -Recurse -File | Select-Object -ExpandProperty FullName
