@echo off
title Push Tap Take Go len GitHub
color 0b
echo ========================================================
echo       TAP TAKE GO - DONG BO DU LIEU LEN GITHUB
echo ========================================================
echo.
cd /d "%~dp0"

echo 1. Kiem tra trang thai thay doi file (Git Status):
echo --------------------------------------------------------
git status -s
echo --------------------------------------------------------
echo.

set /p COMMIT_MSG="Nhap ghi chu commit (nhan Enter de dung mac dinh: Cap nhat he thong): "
if "%COMMIT_MSG%"=="" set COMMIT_MSG=Cap nhat he thong Tap Take Go - Tinh gon kien truc

echo.
echo 2. Dang them toan bo file vao Git (git add -A)...
git add -A

echo.
echo 3. Dang tao ban commit (git commit)...
git commit -m "%COMMIT_MSG%"

echo.
echo 4. Dang day ma nguon len GitHub (git push origin main)...
git push origin main

if %errorlevel% equ 0 (
    echo.
    echo ========================================================
    echo   [THANH CONG] Da day toan bo ma nguon len GitHub!
    echo   Repository: https://github.com/KozeanAiOn/TapTakeGo.git
    echo ========================================================
) else (
    echo.
    echo ========================================================
    echo   [THAT BAI] Co loi xay ra khi push len GitHub!
    echo   Vui long kiem tra lai ket noi mang hoac xung dot code.
    echo ========================================================
)
echo.
pause
