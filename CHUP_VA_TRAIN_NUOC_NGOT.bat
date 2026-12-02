@echo off
title Tap Take Go - Chup & Train Model Nuoc Ngot (RTX 3050)
echo ====================================================================
echo   TAP TAKE GO - THU THAP ANH & TRAIN MODEL NUOC NGOT RIENG
echo ====================================================================
echo   Luu y: Hay bam "Dung Camera AI" tren Web Admin truoc khi chay!
echo.
echo   Phim tat trong cua so Camera:
echo     - Keo chuot       : Khoanh khung quanh lon nuoc
echo     - Phim 1..6       : Chon loai nuoc (Monster, Monster_Zero, Coca...)
echo     - Phim A          : Tu dong goi y khung tu model cu
echo     - Phim S / Space  : Luu 1 anh (cho lon xep chong / dung canh / xoay goc)
echo     - Phim B          : Chup 20 anh lien tiep (giu khung, dua tay che/cham)
echo     - Phim N          : Luu anh nen trong (ban phim/ban khong co lon)
echo     - Phim T          : Bat dau Train tren RTX 3050 va cap nhat Web!
echo ====================================================================
echo.
cd /d "%~dp0"
.\ai\.venv\Scripts\python.exe ai\dataset_tools\drink_trainer.py --source 1 --classes "Monster,Monster_Zero,Coca,Coca_Zero,Pepsi,Sting"
pause
