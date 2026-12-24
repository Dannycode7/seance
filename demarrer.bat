@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Installez d abord Node.js 22.13 ou plus recent : https://nodejs.org & pause & exit /b)
node --disable-warning=ExperimentalWarning server.js
pause
