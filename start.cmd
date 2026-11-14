@echo off
rem Double-click to start Bifrost on Windows. Extra options are passed on, for example: start.cmd --share
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Bifrost needs Node.js. Install it from https://nodejs.org and double-click this file again.
  pause
  exit /b 1
)
call npm start -- %*
if errorlevel 1 pause
