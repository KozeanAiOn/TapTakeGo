@echo off
title Tap Take Go - Chup & Train Model Nuoc Ngot (RTX 3050)
cd /d "%~dp0"

echo ====================================================================
echo   TAP TAKE GO - THU THAP ANH KE MICA & TRAIN AI (RTX 3050)
echo ====================================================================
echo   Luu y: Hay TAT cua so Camera AI dang chay truoc khi chup anh!
echo.
echo   Chon che do:
echo     [1] Cat anh ban hoc cu (sao luu) & chup bo anh MOI tren ke mica (Khuyen dung)
echo     [2] Chup bo sung them anh vao bo du lieu hien co
echo     [3] Train ngay tu bo anh da chup (khong mo camera)
echo.
set "MODE="
set /p MODE="Nhap 1/2/3 (Enter = 1): "
if "%MODE%"=="" set MODE=1

if "%MODE%"=="3" (
    .\ai\.venv\Scripts\python.exe ai\dataset_tools\drink_trainer.py --train --classes "Monster,Monster_Zero,Coca,Coca_Zero,Pepsi,Sting"
    pause
    exit /b 0
)

echo.
echo   Chon Camera chup ke hang:
echo     [1] Iriun Webcam (Mac dinh - Cam Ke Hang)
echo     [2] USB Webcam
set "CAM="
set /p CAM="Nhap 1/2 (Enter = 1): "
set "CAM_ARG=iriun"
if "%CAM%"=="2" set "CAM_ARG=usb"

echo.
echo   MEO CHUP DE AI NHAN CHUAN 100%% TRONG HOP MICA (chi mat ~2 phut):
echo     1. Khoanh SAT TUNG LON RIENG BIET (khong khoanh gom 2 lon / khong khoanh phan phan chieu duoi day mica)
echo     2. Chup du: 1 lon don, 2 lon Monster_Zero dung sat nhau, 3 lon cung luc, xoay mat truoc/mat sau/nghieng
echo     3. Chup 5-10 anh HOP MICA TRONG (nhan N) de AI khong nham anh den voi lon trang
echo     4. Nhan U de hoan tac ngay neu lo luu lech box -> Xong nhan T de Train (~1 phut)
echo ====================================================================
echo.

if "%MODE%"=="1" (
    .\ai\.venv\Scripts\python.exe ai\dataset_tools\drink_trainer.py --source %CAM_ARG% --fresh --classes "Monster,Monster_Zero,Coca,Coca_Zero,Pepsi,Sting"
) else (
    .\ai\.venv\Scripts\python.exe ai\dataset_tools\drink_trainer.py --source %CAM_ARG% --classes "Monster,Monster_Zero,Coca,Coca_Zero,Pepsi,Sting"
)
pause
