@echo off
setlocal
cd /d "%~dp0"
set "SHELF_PYTHON=%~dp0..\.venv\Scripts\python.exe"
if not exist "%SHELF_PYTHON%" set "SHELF_PYTHON=C:\yolo_shelf\.venv\Scripts\python.exe"
if not exist "%SHELF_PYTHON%" (
    echo Missing Python: %SHELF_PYTHON%
    exit /b 1
)
set "SHELF_DEPS=%USERPROFILE%\Documents\ChatGPT\Yolo11n\.deps"
if exist "%SHELF_DEPS%\onnxruntime\__init__.py" set "PYTHONPATH=%SHELF_DEPS%;%PYTHONPATH%"
set "YOLO_AUTOINSTALL=false"
if exist "%~dp0..\models\products_best.pt" (
    set "PROD_WEIGHTS=%~dp0..\models\products_best.pt"
) else (
    set "PROD_WEIGHTS=C:\yolo_shelf\Shelf_AI_v5_camera_fix_05\models\products_best.pt"
)
"%SHELF_PYTHON%" -B "%~dp0track_customers.py" --shelf --device 0 --source 0 --imgsz 640 --product-imgsz 960 --product-weights "%PROD_WEIGHTS%" %*
exit /b %ERRORLEVEL%
