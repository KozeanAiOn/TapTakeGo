@echo off
title Cai dat Tap Take Go - Smart Store
color 0b
echo ========================================================
echo       DANG CAI DAT HE THONG CHO TAP TAKE GO (MAY MOI)
echo ========================================================
echo.

:: 1. Kiem tra Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Chua cai dat Node.js!
    echo Vui long tai va cai dat Node.js tai: https://nodejs.org
    pause
    exit /b 1
)

:: 2. Cai dat thu vien Backend
echo 1/3. Dang cai dat thu vien Backend (Server)...
cd /d "%~dp0\server"
call npm install
if %errorlevel% neq 0 (
    echo [LOI] Khong the cai dat thu vien Server!
    pause
    exit /b %errorlevel%
)

:: 3. Cai dat thu vien Frontend & Build
echo.
echo 2/3. Dang cai dat thu vien Frontend (Client) va Build giao dien...
cd /d "%~dp0\client"
call npm install
if %errorlevel% neq 0 (
    echo [LOI] Khong the cai dat thu vien Client!
    pause
    exit /b %errorlevel%
)
call npm run build
if %errorlevel% neq 0 (
    echo [LOI] Build giao dien that bai!
    pause
    exit /b %errorlevel%
)

:: 4. Kiem tra & Cai dat moi truong Python AI
echo.
echo 3/3. Kiem tra moi truong Python cho Camera AI...
cd /d "%~dp0\ai"
if exist ".venv\Scripts\python.exe" (
    echo [OK] Da tim thay moi truong Python AI tai ai\.venv
) else (
    echo Chua co moi truong ai\.venv. Dang tim kiem Python tren he thong...
    where python >nul 2>nul
    if %errorlevel% equ 0 (
        echo Dang khoi tao moi truong ao ai\.venv...
        python -m venv .venv
        if exist ".venv\Scripts\python.exe" (
            echo Dang cai dat cac thu vien AI (YOLO, PyTorch, OpenCV, ONNX)...
            echo (Qua trinh nay co the mat 2-5 phut tuy toc do mang)...
            ".venv\Scripts\python.exe" -m pip install --upgrade pip
            ".venv\Scripts\python.exe" -m pip install -r requirements.txt
            echo [OK] Da cai dat xong moi truong AI!
        )
    ) else (
        echo [CHU Y] May chua cai Python. Neu muon dung tinh nang Camera AI,
        echo vui long cai dat Python 3.10+ (https://www.python.org) va chay lai file nay.
    )
)

echo.
echo ========================================================
echo   [THANH CONG] Da hoan tat cai dat he thong!
echo   Bay gio ban chi can nhap dup chuot vao:
echo   --^> "CHAY_HE_THONG.bat" de mo web va he thong!
echo ========================================================
echo.
pause
