@echo off
chcp 65001 >nul
rem 공개본용으로 새로 씀
rem 보조 계정 B 의 claude 를 새 창으로 엽니다. 처음 한 번 /login 으로 로그인합니다.
set "CLAUDE_CONFIG_DIR=%~dp0.claude-b"
if not "%BOARD_CONFIG_B%"=="" set "CLAUDE_CONFIG_DIR=%BOARD_CONFIG_B%"
title 보조 계정 B
claude
