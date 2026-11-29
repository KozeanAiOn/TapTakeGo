@echo off
cd /d "%~dp0"
set "SHELF_PYTHON=%~dp0..\.venv\Scripts\python.exe"
if not exist "%SHELF_PYTHON%" set "SHELF_PYTHON=C:\yolo_shelf\.venv\Scripts\python.exe"
if not exist "%SHELF_PYTHON%" (
    echo Khong tim thay Python tai %SHELF_PYTHON%
    pause
    exit /b 1
)
"%SHELF_PYTHON%" track_customers.py %*
if errorlevel 1 echo Neu camera den: kiem tra hinh truc tiep trong Camo va ket noi dien thoai.
pause
