@echo off
title Encantos Gourmet - Servidor
echo ==================================================================
echo Iniciando Sistema Encantos Gourmet (Cardapio Digital e Admin CMS)
echo ==================================================================
start "" "https://encantos-gourmet-api.onrender.com"
"C:\Program Files\nodejs\node.exe" "%~dp0backend\src\server.js"
pause
