@echo off
setlocal

echo === PlanLine Windows .exe Build ===

if not exist node_modules (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo npm install failed. Make sure Node.js 20+ is installed.
    pause
    exit /b 1
  )
)

echo Building web bundle and Windows .exe...
call npm run build:win
if errorlevel 1 (
  echo Windows build failed.
  pause
  exit /b 1
)

echo.
echo Build complete! Your .exe files are in the "release" folder.
pause
