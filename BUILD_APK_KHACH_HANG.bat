@echo off
title Build APK Khach Hang - Tap Take Go
echo ====================================================================
echo   TAP TAKE GO - BUILD FILE APK KHACH HANG
echo ====================================================================
cd /d "%~dp0"

set "JAVA_HOME=D:\Android\jdk21"
set "ANDROID_HOME=D:\Android\Sdk"
set "GRADLE_USER_HOME=D:\Android\gradle_cache"

echo 1/3. Building Web Client...
cd /d "%~dp0\client"
call npm run build
if %errorlevel% neq 0 (
    echo [LOI] Build client that bai!
    pause
    exit /b %errorlevel%
)

echo 2/3. Syncing Capacitor Android...
call npx cap sync android
if %errorlevel% neq 0 (
    echo [LOI] Capacitor sync that bai!
    pause
    exit /b %errorlevel%
)

echo 3/3. Building APK voi Gradle (JDK 21)...
cd /d "%~dp0\client\android"
call gradlew.bat assembleDebug --no-daemon
if %errorlevel% neq 0 (
    echo [LOI] Gradle build APK that bai!
    pause
    exit /b %errorlevel%
)

copy /Y "%~dp0\client\android\app\build\outputs\apk\debug\app-debug.apk" "%~dp0\TapTakeGo-KhachHang.apk" >nul
echo.
echo ====================================================================
echo   [THANH CONG] Da xuat file APK tai:
echo   %cd%\..\..\..\TapTakeGo-KhachHang.apk
echo ====================================================================
pause
