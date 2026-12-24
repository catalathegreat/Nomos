@echo off
chcp 65001 >nul
title Zorby Map Yedekten Geri Yukle
cd /d "%~dp0"
rem Gezgin zip icindeki dosyayi tek basina gecici bir klasore acar: oteki dosyalar yoktur, Node sorulmadan soylenir
if not exist "tools\yedek.mjs" goto zipten
rem SPEC-v23: yedekten geri yukleme (tools\yedek.mjs). Paket kurulumu istemez, yalniz Node gerekir.
where node >nul 2>nul
if errorlevel 1 goto nonode
rem Node var ama surumu eski olabilir (tools\node-surumu.cjs, package.json engines ile ayni kural).
rem "call": node bazi kurulumlarda .cmd kisayoludur; call olmadan bu dosyaya geri donulmez
call node tools\node-surumu.cjs
if errorlevel 1 goto oldnode
call node tools\yedek.mjs %*
pause
exit /b 0

:zipten
echo.
echo   Once zip dosyasini bir klasore cikarin (sag tik, "Tumunu ayikla"), sonra o klasordeki
echo   "Zorby Map Yedekten Geri Yukle" dosyasina cift tiklayin. Zip'in icinden acilmaz.
echo   Extract the zip file to a folder first (right-click, "Extract All"), then double-click
echo   "Zorby Map Yedekten Geri Yukle" in that folder. It does not run from inside the zip.
pause
exit /b 1

:oldnode
echo.
echo   Zorby Map icin daha yeni bir Node.js gerekiyor.
echo   Zorby Map needs a newer Node.js.
goto install

:nonode
echo.
echo   Zorby Map icin Node.js gerekiyor; bu bilgisayarda yok.
echo   Zorby Map needs Node.js, which is not on this computer.

:install
echo.
choice /c EYHN /n /m "  Simdi kurulsun mu? / Install it now? [E/Y = evet/yes, H/N = hayir/no] "
if errorlevel 3 goto manual
winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
if errorlevel 1 goto manual
echo.
echo   Node.js kuruldu. Bu pencereyi kapatip "Zorby Map Yedekten Geri Yukle" dosyasina yeniden cift tiklayin.
echo   Node.js is installed. Close this window and double-click "Zorby Map Yedekten Geri Yukle" again.
pause
exit /b 0

:manual
echo.
echo   Node.js'i https://nodejs.org adresinden (LTS surumu) kurun, sonra bu dosyaya yeniden cift tiklayin.
echo   Install Node.js (LTS) from https://nodejs.org, then double-click this file again.
rem ZORBY_NO_BROWSER: tarayici acilmaz (deneme kosusu; tools\baslat.mjs ile ayni)
if not defined ZORBY_NO_BROWSER start "" https://nodejs.org
pause
exit /b 1
