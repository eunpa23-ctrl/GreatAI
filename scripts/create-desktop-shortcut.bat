@echo off
chcp 65001 >nul
set "ROOT=%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -Command "$r=(Resolve-Path '%ROOT%').Path; $d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut($d+'\GreatAI.lnk'); $s.TargetPath=$r+'\scripts\start.bat'; $s.WorkingDirectory=$r; $s.Description='GreatAI 실행'; $s.Save(); Write-Host ('바로가기 생성됨: '+$d+'\GreatAI.lnk')"
pause
