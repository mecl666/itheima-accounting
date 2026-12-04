@echo off
chcp 65001 >nul
title 黑马记账
cd /d "%~dp0"

rem 清除这个变量：如果系统里存在 ELECTRON_RUN_AS_NODE，
rem Electron 会被降级成普通 Node 进程，导致窗口打不开
set ELECTRON_RUN_AS_NODE=

echo 正在启动黑马记账...
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0"
exit