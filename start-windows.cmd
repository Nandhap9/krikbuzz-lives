@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv
  if errorlevel 1 goto fail
)
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto fail
echo Open http://127.0.0.1:8000/ in a browser after startup.
".venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws websockets-sansio
if errorlevel 1 goto fail
exit /b 0
:fail
echo Startup failed. Check Python 3.12, internet access and the error above.
pause
exit /b 1
