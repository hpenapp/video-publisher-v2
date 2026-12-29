@echo off
rem Arranca el Centro de publicación: comprueba Node y las dependencias, compila si falta y abre el navegador.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js. Instala Node 26 o superior desde https://nodejs.org y vuelve a abrir este archivo.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -p "process.versions.node.split('.')[0]"') do set MAYOR=%%v
if %MAYOR% LSS 26 (
  echo Se necesita Node 26 o superior y tienes la version %MAYOR%. Actualiza Node e intenta de nuevo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Faltan las dependencias. Abre una terminal aqui y ejecuta: npm ci
  pause
  exit /b 1
)

if not exist dist\web\index.html (
  echo Compilando la interfaz por primera vez...
  call npm run build
  if errorlevel 1 (
    echo La compilacion fallo. Revisa los mensajes de arriba.
    pause
    exit /b 1
  )
)

if "%VP_PUERTO%"=="" (set PUERTO=8790) else (set PUERTO=%VP_PUERTO%)
echo Abriendo http://127.0.0.1:%PUERTO% ... (cierra esta ventana o pulsa Ctrl+C para apagar)
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:%PUERTO%"
call npm run servidor

echo.
echo El servidor se detuvo.
pause
