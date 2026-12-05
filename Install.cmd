@echo off
node "%~dp0forest-no-nudity.cjs" install "%~1"
if errorlevel 1 echo Installation stopped. Use Uninstall.cmd to restore any files already patched.
pause
