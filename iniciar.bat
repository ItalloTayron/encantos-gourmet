@echo off
title Encantos Gourmet - Servidor Local
echo ==================================================================
echo Iniciando Sistema Encantos Gourmet (Cardapio Digital e Admin CMS)
echo ==================================================================
start "" "http://localhost:3000"
"C:\Program Files\nodejs\node.exe" "%~dp0backend\src\server.js"
pause
