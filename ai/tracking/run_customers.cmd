@echo off
cd /d "%~dp0"
if not exist "C:\yolo_shelf\.venv\Scripts\python.exe" (
    echo Khong tim thay Python tai C:\yolo_shelf\.venv\Scripts\python.exe
    pause
    exit /b 1
)
"C:\yolo_shelf\.venv\Scripts\python.exe" track_customers.py %*
if errorlevel 1 echo Neu camera den: kiem tra hinh truc tiep trong Camo va ket noi dien thoai.
pause
