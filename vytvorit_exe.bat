@echo off
rem Sestaví samostatný soubor exe\Potrebna-vybavenost.exe pro sdílení.
rem Exe v sobě nese aplikaci, po spuštění ji otevře v prohlížeči. Internet je potřeba pro mapové podklady.
setlocal
chcp 65001 >nul
cd /d "%~dp0" || goto :error

echo [1/4] Kontrola Pythonu...
where python >nul 2>&1 || (
  echo Python neni dostupny v PATH. Nainstalujte ho z https://www.python.org/ a spustte znovu.
  goto :error
)

echo [2/4] Priprava nastroje PyInstaller (jen poprve trva dele)...
if not exist "exe\build-venv\Scripts\python.exe" (
  python -m venv "exe\build-venv" || goto :error
)
"exe\build-venv\Scripts\python.exe" -m pip install --quiet --upgrade pyinstaller || goto :error

echo [3/4] Kopirovani souboru aplikace (bez podkladu pro vypocty a pracovnich souboru)...
if exist "exe\build\app" rmdir /s /q "exe\build\app"
robocopy . "exe\build\app" /E /NFL /NDL /NJH /NJS /NP ^
  /XD .git .vscode .claude exe graphify-out _REPORT_CLAUDE_JEN_KE_CTENI_NEPLNIT __pycache__ registries tests venv .venv node_modules ^
  /XF chat.json *.py *.pyc *.bat *.md *.log *.tmp .gitignore .graphifyignore "Dalsi postup.txt" BSP_polozky_navrh.txt ^
      "BSP_uplne_zneni_po_1_novele_2026_11_05.pdf" "Popis návodu.pdf" "RTS Speciální stavby.pdf" parameter_source_audit_final.csv ^
      Skoly.csv SkolyAMista.csv export.gpx spatial-report.json spatial-map.html inline-verify-*.js district_capacity_validation_*.json
if errorlevel 8 goto :error

echo [4/4] Sestavovani exe (muze trvat nekolik minut)...
"exe\build-venv\Scripts\python.exe" -m PyInstaller --noconfirm --onefile --console ^
  --name "Potrebna-vybavenost" --distpath "exe" --workpath "exe\build\pyinstaller" --specpath "exe\build" ^
  --add-data "%CD%\exe\build\app;app" "exe\spoustec.py" || goto :error

echo.
echo Hotovo: exe\Potrebna-vybavenost.exe
echo Tento jeden soubor muzete poslat dal. Po spusteni otevre aplikaci v prohlizeci.
pause
exit /b 0

:error
echo.
echo Sestaveni se nepodarilo. Zprava o chybe je vyse.
pause
exit /b 1
