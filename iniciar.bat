@echo off
chcp 65001 >nul
title PACE
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Necesitas instalar Node.js 20 o superior: https://nodejs.org
  pause
  exit /b 1
)

if not exist ".env" (
  echo [ERROR] No existe el archivo .env. Copia .env.example a .env y rellénalo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Instalando dependencias ^(solo la primera vez, puede tardar unos minutos^)...
  call npm install
  if errorlevel 1 (
    echo [ERROR] Falló la instalación.
    pause
    exit /b 1
  )
)

echo.
echo  PACE arrancando en http://localhost:8080
echo  Diagnostico:       http://localhost:8080/api/health
echo  Para parar: Ctrl + C
echo.
start "" http://localhost:8080
call npm run dev
pause
