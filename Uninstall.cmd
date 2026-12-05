@echo off
node "%~dp0forest-no-nudity.cjs" uninstall "%~1"
if errorlevel 1 echo Restoration stopped. Keep the .forest-no-nudity.original files beside the game assets.
pause
