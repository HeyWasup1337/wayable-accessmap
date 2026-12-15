@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==============================================
echo   Wayable: локальный сервер http://localhost:8000
echo   НЕ закрывайте это окно, пока пользуетесь сайтом.
echo ==============================================

python --version >nul 2>nul
if not errorlevel 1 (
  start "" http://localhost:8000
  python -m http.server 8000
  goto :end
)
py --version >nul 2>nul
if not errorlevel 1 (
  start "" http://localhost:8000
  py -m http.server 8000
  goto :end
)
node --version >nul 2>nul
if not errorlevel 1 (
  start "" http://localhost:8000
  npx --yes http-server -p 8000 -c-1
  goto :end
)
echo.
echo Не найден ни Python, ни Node.js.
echo Установите Python с https://www.python.org/downloads/
echo (при установке поставьте галочку "Add python.exe to PATH"),
echo затем снова запустите start.bat.
echo Пока можно открыть index.html двойным кликом.
:end
pause
