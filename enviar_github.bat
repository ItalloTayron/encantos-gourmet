@echo off
chcp 65001 >nul
title Enviar Encantos Gourmet para o GitHub
cd /d "%~dp0"

echo ========================================================
echo   Enviando projeto Encantos Gourmet para o GitHub...
echo   Repositorio: https://github.com/ItalloTayron/encantos-gourmet.git
echo ========================================================
echo.
echo Se abrir uma janela do GitHub, clique em "Sign in with your browser"
echo para autorizar o envio na sua conta ItalloTayron.
echo.

"C:\Program Files\Git\cmd\git.exe" add .
"C:\Program Files\Git\cmd\git.exe" commit -m "chore: atualizacao do projeto Encantos Gourmet" 2>nul
"C:\Program Files\Git\cmd\git.exe" branch -M main
"C:\Program Files\Git\cmd\git.exe" push -u origin main

echo.
if %ERRORLEVEL% EQU 0 (
    echo ========================================================
    echo   SUCESSO! Projeto enviado para o GitHub com sucesso!
    echo   Acesse: https://github.com/ItalloTayron/encantos-gourmet
    echo ========================================================
) else (
    echo ========================================================
    echo   O envio nao foi concluido. Verifique o login do GitHub.
    echo ========================================================
)
echo.
pause
