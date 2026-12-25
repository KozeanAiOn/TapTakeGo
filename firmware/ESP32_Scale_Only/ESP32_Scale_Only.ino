/*
 * ==============================================================================
 *  TAP TAKE GO - FIRMWARE CHỈ CHẠY CÂN ĐỘC LẬP (ESP32 + HX711 THUẦN)
 * ==============================================================================
 *  - Chạy hoàn toàn độc lập: KHÔNG cần WiFi, KHÔNG cần MQTT, KHÔNG cần OLED/nút bấm.
 *  - Dùng đúng sơ đồ chân HX711 của dự án TapTakeGo:
 *      + HX711 DT  -> GPIO 16
 *      + HX711 SCK -> GPIO 17
 *      + HX711 VCC -> 3V3 (hoặc 5V tùy mạch)
 *      + HX711 GND -> GND
 *  - Xem số cân và hiệu chuẩn trực tiếp qua Arduino Serial Monitor (115200 baud).
 *  - Hệ số hiệu chuẩn được lưu vĩnh viễn trong bộ nhớ Flash ESP32 (Preferences),
 *    dùng chung namespace "ttg_scale" với bản MQTT nên không mất hiệu chuẩn.
 *
 *  THƯ VIỆN CẦN CÀI TRONG ARDUINO IDE:
 *    - HX711 Arduino Library (tác giả: Bogdan Necula)
 * ==============================================================================
 */

#include <Arduino.h>
#include <HX711.h>
#include <Preferences.h>
#include <math.h>

// ==============================================================================
// 1. CẤU HÌNH CHÂN & THÔNG SỐ CÂN
// ==============================================================================
const int HX711_DT_PIN  = 16;
const int HX711_SCK_PIN = 17;

const float DEFAULT_CAL_FACTOR = 420.0f; // Hệ số hiệu chuẩn mặc định
const float ZERO_BAND          = 1.0f;   // Trong khoảng ±1.0g hiển thị 0.0g
const float STABLE_BAND        = 1.5f;   // Dao động < 1.5g coi là ổn định

const unsigned long SAMPLE_INTERVAL_MS = 80;   // Chu kỳ đọc cảm biến (ms)
const unsigned long PRINT_INTERVAL_MS  = 300;  // Chu kỳ in ra Serial Monitor (ms)
const unsigned long RETRY_INTERVAL_MS  = 2000; // Chu kỳ kiểm tra lại khi mất HX711

// ==============================================================================
// 2. BIẾN TOÀN CỤC
// ==============================================================================
HX711 scale;
Preferences prefs;

float calFactor     = DEFAULT_CAL_FACTOR;
bool  hxReady       = false;
bool  showRaw       = false;

float currentWeight = 0.0f;
long  lastRawDelta  = 0;
bool  isStable      = false;

// Cửa sổ kiểm tra độ ổn định (6 mẫu liên tiếp)
const uint8_t WIN_SIZE = 6;
float   winSamples[WIN_SIZE];
uint8_t winIdx   = 0;
uint8_t winCount = 0;

unsigned long lastSampleTime = 0;
unsigned long lastPrintTime  = 0;
unsigned long lastRetryTime  = 0;

// ==============================================================================
// 3. HÀM HỖ TRỢ
// ==============================================================================
void resetStabilityWindow() {
  winIdx   = 0;
  winCount = 0;
  isStable = false;
}

void printHelp() {
  Serial.println("\n================ HUONG DAN LENH SERIAL (115200) ================");
  Serial.println("  t            : Tru bi (dua can ve 0.0 g)");
  Serial.println("  c <gram>     : Hieu chuan bang vat mau (VD: dat 500g -> go 'c 500')");
  Serial.println("  cal <he_so>  : Dat truc tiep he so hieu chuan (VD: 'cal 420.5')");
  Serial.println("  r            : Reset he so hieu chuan ve mac dinh (420.0)");
  Serial.println("  raw          : Bat / tat hien thi gia tri ADC tho");
  Serial.println("  i            : Xem thong tin cau hinh hien tai");
  Serial.println("  h            : Hien lai bang lenh nay");
  Serial.println("================================================================\n");
}

void doTare() {
  if (!hxReady) {
    Serial.println("[LOI] HX711 chua san sang. Hay kiem tra day noi DT=16, SCK=17.");
    return;
  }
  if (scale.wait_ready_timeout(1000)) {
    scale.tare(10);
    currentWeight  = 0.0f;
    lastRawDelta   = 0;
    lastSampleTime = millis();
    resetStabilityWindow();
    Serial.println("[OK] Da tru bi (Tare) ve 0.0 g.");
  } else {
    Serial.println("[LOI] HX711 khong phan hoi khi tru bi.");
  }
}

void printInfo() {
  float dispW = (fabs(currentWeight) < ZERO_BAND) ? 0.0f : currentWeight;
  Serial.println("\n-------------------- THONG TIN CAN --------------------");
  Serial.printf("  Trang thai HX711 : %s (DT=GPIO %d, SCK=GPIO %d)\n",
                hxReady ? "SAN SANG" : "CHUA KET NOI", HX711_DT_PIN, HX711_SCK_PIN);
  Serial.printf("  Khoi luong       : %.1f g (%s)\n", dispW, isStable ? "ON DINH" : "DAO DONG");
  Serial.printf("  He so hieu chuan : %.2f\n", calFactor);
  Serial.printf("  Offset (Tare)    : %ld\n", scale.get_offset());
  Serial.printf("  Hien thi Raw ADC : %s\n", showRaw ? "BAT" : "TAT");
  Serial.println("-------------------------------------------------------\n");
}

// ==============================================================================
// 4. XỬ LÝ LỆNH NHẬP TỪ SERIAL MONITOR
// ==============================================================================
void handleSerialCommands() {
  if (!Serial.available()) return;

  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.length() == 0) return;

  String cmdLower = cmd;
  cmdLower.toLowerCase();

  if (cmdLower == "t" || cmdLower == "tare") {
    doTare();
  }
  else if (cmdLower.startsWith("c ")) {
    float knownGrams = cmd.substring(2).toFloat();
    if (knownGrams <= 0.0f) {
      Serial.println("[LOI] Khoi luong mau phai > 0. Vi du: c 390");
      return;
    }
    if (!hxReady || !scale.wait_ready_timeout(1000)) {
      Serial.println("[LOI] HX711 chua san sang de hieu chuan.");
      return;
    }

    // Đọc trung bình 5 mẫu ADC thô (đã trừ offset) để tính chính xác hệ số
    double rawVal = scale.get_value(5);
    float newFactor = (float)(rawVal / (double)knownGrams);

    if (isnan(newFactor) || isinf(newFactor) || fabs(newFactor) < 1.0f) {
      Serial.println("[LOI] Gia tri doc duoc qua nho! Quy trinh dung:");
      Serial.println("      1) Bo het vat khoi can -> go 't'");
      Serial.println("      2) Dat vat mau len can -> go 'c <so_gram>' (VD: c 390)");
      return;
    }

    float oldFactor = calFactor;
    calFactor = newFactor;
    scale.set_scale(calFactor);
    prefs.putFloat("cal", calFactor);

    currentWeight  = knownGrams;
    lastRawDelta   = (long)round(rawVal);
    lastSampleTime = millis();
    resetStabilityWindow();

    Serial.printf("[OK] Hieu chuan thanh cong! Factor: %.2f -> %.2f (Vat mau: %.1f g)\n",
                  oldFactor, calFactor, knownGrams);
  }
  else if (cmdLower.startsWith("cal ") || cmdLower.startsWith("factor ")) {
    int spaceIdx = cmd.indexOf(' ');
    float newFac = cmd.substring(spaceIdx + 1).toFloat();
    if (isnan(newFac) || isinf(newFac) || fabs(newFac) < 1.0f) {
      Serial.println("[LOI] He so khong hop le (|he_so| phai >= 1.0). Vi du: cal 420.0");
      return;
    }
    calFactor = newFac;
    scale.set_scale(calFactor);
    prefs.putFloat("cal", calFactor);
    resetStabilityWindow();
    Serial.printf("[OK] Da cap nhat he so hieu chuan: %.2f\n", calFactor);
  }
  else if (cmdLower == "r" || cmdLower == "reset") {
    calFactor = DEFAULT_CAL_FACTOR;
    scale.set_scale(calFactor);
    prefs.putFloat("cal", calFactor);
    resetStabilityWindow();
    Serial.printf("[OK] Da reset he so hieu chuan ve mac dinh: %.2f\n", calFactor);
  }
  else if (cmdLower == "raw") {
    showRaw = !showRaw;
    Serial.printf("[OK] Hien thi gia tri ADC tho: %s\n", showRaw ? "BAT" : "TAT");
  }
  else if (cmdLower == "i" || cmdLower == "info") {
    printInfo();
  }
  else if (cmdLower == "h" || cmdLower == "help" || cmdLower == "?") {
    printHelp();
  }
  else {
    Serial.printf("[?] Lenh khong hop le: '%s'. Go 'h' de xem huong dan.\n", cmd.c_str());
  }
}

// ==============================================================================
// 5. KHỞI TẠO (SETUP)
// ==============================================================================
void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50); // Phan hoi nhanh ke ca khi Serial Monitor de "No line ending"
  delay(200);

  Serial.println("\n================================================================");
  Serial.println("       ESP32 LOADCELL HX711 - CHE DO CHI CHAY CAN DOC LAP");
  Serial.println("================================================================");

  // Đọc hệ số hiệu chuẩn đã lưu trong Flash
  prefs.begin("ttg_scale", false);
  calFactor = prefs.getFloat("cal", DEFAULT_CAL_FACTOR);
  if (isnan(calFactor) || isinf(calFactor) || fabs(calFactor) < 1.0f) {
    calFactor = DEFAULT_CAL_FACTOR;
  }
  Serial.printf("[INIT] He so hieu chuan da luu: %.2f\n", calFactor);

  // Khởi tạo mạch HX711
  pinMode(HX711_SCK_PIN, OUTPUT);
  digitalWrite(HX711_SCK_PIN, LOW);
  pinMode(HX711_DT_PIN, INPUT_PULLUP);

  scale.begin(HX711_DT_PIN, HX711_SCK_PIN);
  scale.set_scale(calFactor);
  delay(100);

  if (scale.wait_ready_timeout(1000)) {
    hxReady = true;
    scale.tare(10);
    lastSampleTime = millis();
    Serial.println("[HX711] San sang & da tru bi ve 0.0 g!");
  } else {
    hxReady = false;
    Serial.println("[HX711] KHONG TIM THAY CAM BIEN! Kiem tra day DT=16, SCK=17, VCC, GND.");
  }

  printHelp();
}

// ==============================================================================
// 6. VÒNG LẶP CHÍNH (LOOP)
// ==============================================================================
void loop() {
  // 1. Xử lý lệnh điều khiển qua Serial Monitor
  handleSerialCommands();

  unsigned long now = millis();

  // 2. Tự động kết nối lại nếu lúc đầu chưa nhận HX711
  if (!hxReady) {
    if (now - lastRetryTime >= RETRY_INTERVAL_MS) {
      lastRetryTime = now;
      if (scale.is_ready()) {
        hxReady = true;
        scale.set_scale(calFactor);
        scale.tare(10);
        lastSampleTime = now;
        resetStabilityWindow();
        Serial.println("[HX711] Da nhan cam bien & tru bi ve 0.0 g!");
      } else {
        Serial.println("[HX711] Dang cho tin hieu tu cam bien (DT=16, SCK=17)...");
      }
    }
    return;
  }

  // 3. Đọc cảm biến trọng lượng
  if (scale.is_ready() && (now - lastSampleTime >= SAMPLE_INTERVAL_MS)) {
    lastSampleTime = now;

    double rawDelta = scale.get_value(1);
    float reading = (float)(rawDelta / (double)calFactor);

    if (!isnan(reading) && !isinf(reading)) {
      lastRawDelta = (long)round(rawDelta);

      // Lọc mượt chống nhiễu nhưng vẫn phản ứng nhanh khi đặt/nhấc vật
      float diff = reading - currentWeight;
      if (fabs(diff) > 15.0f) {
        currentWeight = reading;
      } else {
        currentWeight += 0.35f * diff;
      }

      // Kiểm tra độ ổn định qua cửa sổ WIN_SIZE mẫu
      winSamples[winIdx] = currentWeight;
      winIdx = (winIdx + 1) % WIN_SIZE;
      if (winCount < WIN_SIZE) winCount++;

      float minVal = winSamples[0];
      float maxVal = winSamples[0];
      for (uint8_t i = 1; i < winCount; i++) {
        if (winSamples[i] < minVal) minVal = winSamples[i];
        if (winSamples[i] > maxVal) maxVal = winSamples[i];
      }
      isStable = (winCount >= 4) && ((maxVal - minVal) < STABLE_BAND);
    }
  }

  // 4. In kết quả ra Serial Monitor
  if (now - lastPrintTime >= PRINT_INTERVAL_MS) {
    lastPrintTime = now;

    if (now - lastSampleTime >= 3000) {
      isStable = false;
      Serial.println("[CANH BAO] Mat tin hieu HX711 (>3s)! Kiem tra day DT=16, SCK=17.");
      return;
    }

    float dispW = (fabs(currentWeight) < ZERO_BAND) ? 0.0f : currentWeight;

    if (showRaw) {
      Serial.printf("Can nang: %7.1f g  |  Raw: %9ld  |  Factor: %.2f  [%s]\n",
                    dispW, lastRawDelta, calFactor, isStable ? "ON DINH" : "DAO DONG");
    } else {
      Serial.printf("Can nang: %7.1f g  [%s]\n",
                    dispW, isStable ? "ON DINH" : "DAO DONG");
    }
  }
}
