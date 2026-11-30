/*
 * ==============================================================================
 *  TAP TAKE GO - FIRMWARE CÂN LOADCELL HX711 (PHIÊN BẢN v2 - WIFIMANAGER PORTAL)
 * ==============================================================================
 *  - Dành cho mô hình: MỖI CÂN SỬ DỤNG 1 CON ESP32 ĐỘC LẬP
 *  - Giao tiếp: WiFi + MQTT (Broker tích hợp sẵn trong Tap Take Go Server ở cổng 1883)
 *  - CẤU HÌNH WIFI TỰ ĐỘNG (WIFIMANAGER CAPTIVE PORTAL):
 *      + Khi đến nơi mới hoặc mất mạng: ESP32 tự phát WiFi "TTG_Scale_Config_AP"
 *      + Dùng điện thoại kết nối vào WiFi đó -> Mở web nhập WiFi, Mật khẩu và IP Máy tính!
 *      + Nhấn GIỮ NÚT D5 TRONG 3 GIÂY bất cứ lúc nào để chủ động đổi WiFi/IP máy tính!
 *  - Tích hợp 2 Nút bấm phần cứng:
 *      + Nút D4 (GPIO 4): Lưu khối lượng mẫu của 1 vật thể (Unit Weight).
 *      + Nút D5 (GPIO 5): 
 *          * Nhấn nhanh: Chuyển đổi qua lại giữa Màn hình 1 (Khối lượng) và Màn hình 2 (Số lượng PCS).
 *          * Nhấn giữ 3s: Bật chế độ Cấu Hình WiFi / IP Máy Tính (WiFiManager Portal).
 *  - 2 Chế độ hiển thị OLED:
 *      + Màn hình 1: Hiển thị Khối lượng tổng (g).
 *      + Màn hình 2: Hiển thị Số lượng món (PCS) tính từ khối lượng mẫu đã lưu.
 *
 *  ĐẤU DÂY NÚT BẤM (Chuẩn INPUT_PULLUP, không cần trở ngoài):
 *   - Nút D4: 1 chân vào GPIO 4, chân còn lại vào GND
 *   - Nút D5: 1 chân vào GPIO 5, chân còn lại vào GND
 * ==============================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <HX711.h>
#include <Preferences.h>
#include <WiFiManager.h> // Thư viện WiFiManager by tzapu (Cài trong Library Manager)

// ==============================================================================
// 1. CẤU HÌNH THÔNG SỐ MẶC ĐỊNH (LƯU VÀO FLASH PREFERENCES)
// ==============================================================================

// Cấu hình mạng mặc định (dùng khi chưa cài đặt qua Web Portal)
const char* DEFAULT_SLOT_ID     = "KH1_1";
const char* DEFAULT_MQTT_SERVER = "192.168.1.179"; // IP LAN may tinh server hien tai
const int   MQTT_PORT           = 1883;
const char* MQTT_TOPIC          = "store/sensor/weight";

// Biến lưu cấu hình động (tải từ bộ nhớ Flash)
char slot_id[16]     = "KH1_1";
char mqtt_server[40] = "192.168.137.1";
bool shouldSaveConfig = false;

// Chân nối mạch HX711
const int HX711_DT_PIN  = 16;
const int HX711_SCK_PIN = 17;

// Chân 2 Nút bấm (D4 và D5 trên ESP32 DevKit)
const int BTN_SAVE_PIN  = 4;  // Nút D4: Lưu khối lượng mẫu đơn vị
const int BTN_MODE_PIN  = 5;  // Nút D5: Nhấn nhanh đổi màn hình | Nhấn giữ 3s bật WiFiManager

// Màn hình OLED 128x64 (I2C SDA=21, SCL=22)
#define USE_OLED true

// Thông số lọc và ổn định
const float DEFAULT_CAL_FACTOR  = 420.0f; // Hệ số hiệu chuẩn mặc định
const float DEFAULT_UNIT_WEIGHT = 48.0f;  // Khối lượng mẫu 1 món mặc định (g)
const float ZERO_BAND           = 1.0f;   // Dưới 1g hiển thị là 0.0g
const float STABLE_BAND         = 1.5f;   // Dao động < 1.5g coi như cân đã ổn định
const float TOLERANCE_PERCENT   = 10.0f;  // Ngưỡng sai số cho phép: 10%

// ==============================================================================
// 2. KHỞI TẠO ĐỐI TƯỢNG VÀ BIẾN TOÀN CỤC
// ==============================================================================
#if USE_OLED
#include <Wire.h>
#include <U8g2lib.h>
// Dùng SH1106 hoặc SSD1306 tuỳ loại màn hình của bạn
U8G2_SH1106_128X64_NONAME_F_HW_I2C u8g2(U8G2_R0, U8X8_PIN_NONE);
#endif

HX711 scale;
Preferences prefs;
WiFiClient espClient;
PubSubClient mqttClient(espClient);

float calFactor  = DEFAULT_CAL_FACTOR;
float unitWeight = DEFAULT_UNIT_WEIGHT; // Khối lượng của 1 món được lưu
bool  hxReady    = false;

// Trạng thái cân hiện tại
float currentWeight = 0.0f;
bool  isStable      = true;

// Chế độ màn hình: 0 = Khối lượng tổng, 1 = Số lượng (PCS)
int screenMode = 0;

// Thông báo tạm thời (Toast) khi vừa bấm nút lưu D4
String toastTitle = "";
String toastDetail = "";
unsigned long toastExpire = 0;

// Bộ đệm kiểm tra độ ổn định (cửa sổ 6 mẫu ~ 400ms)
const uint8_t WIN_SIZE = 6;
float winSamples[WIN_SIZE];
uint8_t winIdx = 0;
uint8_t winCount = 0;

// Bộ đệm thời gian gửi dữ liệu
unsigned long lastSampleTime = 0;
unsigned long lastSendTime   = 0;
unsigned long lastMqttRetry  = 0;
float lastSentWeight = -9999.0f;
bool  lastSentStable = false;

// Trạng thái nút bấm chống dội & đo thời gian nhấn giữ
bool lastBtnSave = HIGH;
bool lastBtnMode = HIGH;
unsigned long btnModePressStart = 0;
bool btnModeHolding = false;
unsigned long lastDebounceSave = 0;
unsigned long lastDebounceMode = 0;

// Callback khi người dùng bấm Save trên Web Portal của WiFiManager
void saveConfigCallback() {
  Serial.println("[CONFIG] Nguoi dung da bam Save tren Web Portal!");
  shouldSaveConfig = true;
}

// ==============================================================================
// 3. HÀM TÍNH SỐ LƯỢNG VÀ KIỂM TRA SAI SỐ 10%
// ==============================================================================
void evaluatePieces(float weight, float unitW, int &outPcs, bool &outError, float &outErrPercent) {
  outPcs = 0;
  outError = false;
  outErrPercent = 0.0f;

  if (weight < ZERO_BAND || unitW < 1.0f) {
    return;
  }

  int estPcs = (int)round(weight / unitW);
  if (estPcs < 1) estPcs = 1;

  float expectedW = (float)estPcs * unitW;
  float totalDiff = fabs(weight - expectedW);
  float maxAllowedDiff = unitW * (TOLERANCE_PERCENT / 100.0f);

  outErrPercent = (totalDiff / unitW) * 100.0f;

  if (totalDiff > maxAllowedDiff) {
    outError = true;
    outPcs = 0;
  } else {
    outError = false;
    outPcs = estPcs;
  }
}

// ==============================================================================
// 4. HIỂN THỊ MÀN HÌNH OLED
// ==============================================================================
#if USE_OLED
void showPortalOLED(const char* apName, const char* ipStr) {
  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_7x14B_tr);
  u8g2.drawStr(6, 14, "[ CAI DAT WIFI ]");
  u8g2.drawHLine(0, 17, 128);

  u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr(0, 31, "Ket noi WiFi:");
  u8g2.setFont(u8g2_font_7x14B_tr);
  u8g2.drawStr(0, 46, apName);

  u8g2.setFont(u8g2_font_5x8_tr);
  char ipBuf[36];
  snprintf(ipBuf, sizeof(ipBuf), "IP: %s (Pass: 12345678)", ipStr);
  u8g2.drawStr(0, 60, ipBuf);
  u8g2.sendBuffer();
}

void updateOLED() {
  u8g2.clearBuffer();

  // NẾU CÓ THÔNG BÁO TẠM THỜI (TOAST): ƯU TIÊN HIỂN THỊ
  if (millis() < toastExpire) {
    u8g2.setFont(u8g2_font_7x14B_tr);
    u8g2.drawStr(12, 22, toastTitle.c_str());
    u8g2.setFont(u8g2_font_logisoso20_tr);
    u8g2.drawStr(16, 52, toastDetail.c_str());
    u8g2.sendBuffer();
    return;
  }

  float dispW = (fabs(currentWeight) < ZERO_BAND) ? 0.0f : currentWeight;
  int pcs = 0;
  bool hasError = false;
  float errPercent = 0.0f;
  evaluatePieces(dispW, unitWeight, pcs, hasError, errPercent);

  // MÀN HÌNH 1: KHỐI LƯỢNG TỔNG
  if (screenMode == 0) {
    u8g2.setFont(u8g2_font_6x10_tr);
    char header[32];
    snprintf(header, sizeof(header), "%s | K.LUONG TONG", slot_id);
    u8g2.drawStr(0, 10, header);
    u8g2.drawStr(110, 10, mqttClient.connected() ? "OK" : "!");
    u8g2.drawHLine(0, 13, 128);

    char wStr[16];
    snprintf(wStr, sizeof(wStr), "%.1f", dispW);
    u8g2.setFont(u8g2_font_logisoso20_tr);
    int w = u8g2.getStrWidth(wStr);
    u8g2.drawStr(98 - w, 44, wStr);
    u8g2.setFont(u8g2_font_7x14B_tr);
    u8g2.drawStr(104, 42, "g");

    u8g2.setFont(u8g2_font_5x8_tr);
    char footer[36];
    if (hasError) {
      snprintf(footer, sizeof(footer), "!LECH MAU %.0f%%! | D5:Xem", errPercent);
    } else {
      snprintf(footer, sizeof(footer), "%s | D5:Xem Pcs", isStable ? "[ON DINH]" : "[DAO DONG]");
    }
    u8g2.drawStr(0, 60, footer);
  }
  // MÀN HÌNH 2: SỐ LƯỢNG (PCS)
  else {
    if (hasError) {
      u8g2.setFont(u8g2_font_6x10_tr);
      u8g2.drawStr(2, 10, "! CANH BAO LECH K.L !");
      u8g2.drawHLine(0, 13, 128);

      u8g2.setFont(u8g2_font_7x14B_tr);
      u8g2.drawStr(16, 31, "SAI LOAI VAT!");

      char errBuf[32];
      snprintf(errBuf, sizeof(errBuf), "Lech: %.0f%% (>10%%)", errPercent);
      u8g2.setFont(u8g2_font_6x10_tr);
      u8g2.drawStr(10, 46, errBuf);

      char cmpBuf[32];
      snprintf(cmpBuf, sizeof(cmpBuf), "Do:%.0fg != Mau:%.0fg", dispW, unitWeight);
      u8g2.setFont(u8g2_font_5x8_tr);
      u8g2.drawStr(4, 61, cmpBuf);
    } else {
      u8g2.setFont(u8g2_font_6x10_tr);
      char header[32];
      snprintf(header, sizeof(header), "%s | SO LUONG", slot_id);
      u8g2.drawStr(0, 10, header);
      u8g2.drawStr(110, 10, mqttClient.connected() ? "OK" : "!");
      u8g2.drawHLine(0, 13, 128);

      char pcsStr[16];
      snprintf(pcsStr, sizeof(pcsStr), "%d", pcs);
      u8g2.setFont(u8g2_font_logisoso24_tr);
      int pw = u8g2.getStrWidth(pcsStr);
      u8g2.drawStr(70 - pw, 46, pcsStr);

      u8g2.setFont(u8g2_font_7x14B_tr);
      u8g2.drawStr(76, 42, "mon");

      u8g2.setFont(u8g2_font_5x8_tr);
      char detail[36];
      snprintf(detail, sizeof(detail), "T:%.0fg | Mau:%.1fg", dispW, unitWeight);
      u8g2.drawStr(0, 60, detail);
    }
  }

  u8g2.sendBuffer();
}
#endif

// ==============================================================================
// 5. KÍCH HOẠT CHẾ ĐỘ CẤU HÌNH WIFIMANAGER (WEB CAPTIVE PORTAL)
// ==============================================================================
void triggerWiFiConfigPortal() {
  Serial.println("\n[PORTAL] Kich hoat che do Web Portal cau hinh WiFi & IP...");

  String apName = String("TTG_Scale_") + slot_id;

#if USE_OLED
  showPortalOLED(apName.c_str(), "192.168.4.1");
#endif

  WiFiManager wm;
  wm.setSaveConfigCallback(saveConfigCallback);

  // Thêm 2 tham số tuỳ chỉnh vào trang Web: IP máy tính & Mã vị trí cân
  WiFiManagerParameter custom_mqtt_server("server", "IP May Tinh Server (MQTT Broker)", mqtt_server, 40);
  WiFiManagerParameter custom_slot_id("slot", "Ma Vi Tri Can (Slot ID)", slot_id, 16);

  wm.addParameter(&custom_mqtt_server);
  wm.addParameter(&custom_slot_id);

  // Chờ tối đa 3 phút (180s), nếu không ai cấu hình thì tự khởi động lại
  wm.setConfigPortalTimeout(180);

  if (wm.startConfigPortal(apName.c_str(), "12345678")) {
    if (shouldSaveConfig) {
      strncpy(mqtt_server, custom_mqtt_server.getValue(), sizeof(mqtt_server));
      strncpy(slot_id, custom_slot_id.getValue(), sizeof(slot_id));
      prefs.putString("mqtt_ip", mqtt_server);
      prefs.putString("slot_id", slot_id);
      Serial.printf("[CONFIG] Da luu vao Flash: MQTT=%s | Slot=%s\n", mqtt_server, slot_id);
    }
    Serial.println("[CONFIG] Cau hinh thanh cong! Khoi dong lai...");
    delay(1000);
    ESP.restart();
  } else {
    Serial.println("[PORTAL] Het gio cho, khoi dong lai...");
    delay(500);
    ESP.restart();
  }
}

// ==============================================================================
// 6. XỬ LÝ 2 NÚT BẤM D4 VÀ D5
// ==============================================================================
void handleButtons() {
  unsigned long now = millis();

  // --- NÚT D4: LƯU KHỐI LƯỢNG MẪU (UNIT WEIGHT) ---
  int readSave = digitalRead(BTN_SAVE_PIN);
  if (readSave != lastBtnSave) {
    lastDebounceSave = now;
  }
  if ((now - lastDebounceSave) > 40) {
    static int btnSaveState = HIGH;
    if (readSave != btnSaveState) {
      btnSaveState = readSave;
      if (btnSaveState == LOW) {
        float curW = (fabs(currentWeight) < ZERO_BAND) ? 0.0f : currentWeight;
        if (curW >= 2.0f) {
          unitWeight = curW;
          prefs.putFloat("unit_w", unitWeight);
          Serial.printf(">> [BTN D4] Da luu khoi luong mau moi: %.1fg\n", unitWeight);

          toastTitle = "DA LUU MAU:";
          toastDetail = String(unitWeight, 1) + " g";
          toastExpire = now + 1800;
        } else {
          Serial.println(">> [BTN D4] Can dang trong (<= 1g), khong the luu!");
          toastTitle = "CAN DANG TRONG!";
          toastDetail = "Dat vat len!";
          toastExpire = now + 1500;
        }
      }
    }
  }
  lastBtnSave = readSave;

  // --- NÚT D5: NHẤN NHANH ĐỔI MÀN HÌNH | NHẤN GIỮ 3S VÀO WIFIMANAGER ---
  int readMode = digitalRead(BTN_MODE_PIN);
  if (readMode != lastBtnMode) {
    lastDebounceMode = now;
  }
  if ((now - lastDebounceMode) > 40) {
    static int btnModeState = HIGH;
    if (readMode != btnModeState) {
      btnModeState = readMode;

      // Nút vừa được nhấn xuống
      if (btnModeState == LOW) {
        btnModePressStart = now;
        btnModeHolding = true;
      } 
      // Nút vừa được nhả ra
      else {
        if (btnModeHolding) {
          unsigned long holdDuration = now - btnModePressStart;
          btnModeHolding = false;

          // Nếu nhả ra trước 3s -> Chuyển màn hình bình thường
          if (holdDuration < 3000) {
            screenMode = (screenMode == 0) ? 1 : 0;
            Serial.printf(">> [BTN D5] Chuyen man hinh sang Mode %d (%s)\n",
                          screenMode, screenMode == 0 ? "KHOI LUONG" : "SO LUONG PCS");
          }
        }
      }
    }
  }

  // Kiểm tra nếu đang giữ nút D5 liên tục trên 3 giây -> Kích hoạt WiFiManager!
  if (btnModeHolding && (now - btnModePressStart >= 3000)) {
    btnModeHolding = false;
    Serial.println("\n>> [BTN D5] PHAT HIEN NHAN GIU 3S! Chuyen sang che do Cai Dat WiFi...");
    triggerWiFiConfigPortal();
  }

  lastBtnMode = readMode;
}

// ==============================================================================
// 7. KẾT NỐI WIFI VÀ MQTT
// ==============================================================================
void setupWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);

  Serial.println("[WIFI] Dang ket noi WiFi da luu...");

#if USE_OLED
  u8g2.clearBuffer();
  u8g2.setFont(u8g2_font_7x14B_tr);
  u8g2.drawStr(12, 16, "[ TAP TAKE GO ]");
  u8g2.drawHLine(0, 20, 128);
  u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr(0, 36, "Dang ket noi WiFi...");
  u8g2.setFont(u8g2_font_5x8_tr);
  u8g2.drawStr(0, 52, "Giu nut D5 3s de");
  u8g2.drawStr(0, 62, "doi WiFi / IP may tinh");
  u8g2.sendBuffer();
#endif

  WiFiManager wm;
  wm.setSaveConfigCallback(saveConfigCallback);

  WiFiManagerParameter custom_mqtt_server("server", "IP May Tinh Server (MQTT Broker)", mqtt_server, 40);
  WiFiManagerParameter custom_slot_id("slot", "Ma Vi Tri Can (Slot ID)", slot_id, 16);

  wm.addParameter(&custom_mqtt_server);
  wm.addParameter(&custom_slot_id);

  // Nếu mất mạng hoặc WiFi lạ, bật AP trong 120s cho người dùng cài đặt
  wm.setConfigPortalTimeout(120);

  String apName = String("TTG_Scale_") + slot_id;
  bool connected = wm.autoConnect(apName.c_str(), "12345678");

  if (!connected) {
    Serial.println("[WIFI] Khong ket noi duoc WiFi. Chay tiep o che do offline/USB...");
  } else {
    Serial.printf("[WIFI] Da ket noi thanh cong! IP ESP32: %s\n", WiFi.localIP().toString().c_str());
  }

  if (shouldSaveConfig) {
    strncpy(mqtt_server, custom_mqtt_server.getValue(), sizeof(mqtt_server));
    strncpy(slot_id, custom_slot_id.getValue(), sizeof(slot_id));
    prefs.putString("mqtt_ip", mqtt_server);
    prefs.putString("slot_id", slot_id);
    Serial.printf("[CONFIG] Da luu cau hinh vao Flash: MQTT=%s | Slot=%s\n", mqtt_server, slot_id);
  }
}

void ensureMQTTConnected() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (mqttClient.connected()) return;

  unsigned long now = millis();
  if (now - lastMqttRetry < 5000) return;
  lastMqttRetry = now;

  String clientId = String("TTG_Scale_") + slot_id + "_" + String(random(0xffff), HEX);
  Serial.printf("[MQTT] Connecting to broker %s:%d as %s...\n", mqtt_server, MQTT_PORT, clientId.c_str());

  if (mqttClient.connect(clientId.c_str())) {
    Serial.println("[MQTT] Connected successfully! Ready to stream real-time data.");
  } else {
    Serial.printf("[MQTT] Connection failed, rc=%d. Will retry in 2s.\n", mqttClient.state());
  }
}

// ==============================================================================
// 8. GỬI DỮ LIỆU CÂN LÊN MQTT (< 50ms)
// ==============================================================================
void publishWeightData(float weight, bool stable) {
  if (!mqttClient.connected()) return;

  float dispW = (fabs(weight) < ZERO_BAND) ? 0.0f : weight;
  int pcs = 0;
  bool hasError = false;
  float errPercent = 0.0f;
  evaluatePieces(dispW, unitWeight, pcs, hasError, errPercent);

  char payload[160];
  if (hasError) {
    snprintf(payload, sizeof(payload),
             "{\"slot_id\":\"%s\",\"weight\":%.1f,\"pcs\":0,\"error\":\"weight_mismatch\",\"diff_pct\":%.1f,\"stable\":%s}",
             slot_id, dispW, errPercent, stable ? "true" : "false");
  } else {
    snprintf(payload, sizeof(payload),
             "{\"slot_id\":\"%s\",\"weight\":%.1f,\"pcs\":%d,\"stable\":%s}",
             slot_id, dispW, pcs, stable ? "true" : "false");
  }

  mqttClient.publish(MQTT_TOPIC, payload);
  lastSentWeight = dispW;
  lastSentStable = stable;
  lastSendTime   = millis();

  Serial.print(">> [MQTT OUT] ");
  Serial.println(payload);
  if (hasError && stable) {
    Serial.printf(">> [CANH BAO] Khoi luong %.1fg LECH %.1f%% so voi mau %.1fg (Vuot nguong 10%%)!\n",
                  dispW, errPercent, unitWeight);
  }
}

// ==============================================================================
// 9. LỆNH SERIAL HIỆU CHUẨN (Gõ qua Serial Monitor 115200 baud)
// ==============================================================================
void handleSerialCommands() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.length() == 0) return;

  if (cmd == "t" || cmd == "TARE" || cmd == "t1" || cmd == "t2" || cmd == "t3") {
    if (hxReady) {
      scale.wait_ready_timeout(500);
      scale.tare(5);
      currentWeight = 0;
      winCount = 0;
      Serial.printf("{\"event\":\"tare_ok\",\"slot_id\":\"%s\"}\n", slot_id);
      publishWeightData(0.0f, true);
    } else {
      Serial.println("{\"error\":\"hx711_not_ready\"}");
    }
  } else if (cmd.startsWith("c ") || cmd.startsWith("c1 ") || cmd.startsWith("c2 ") || cmd.startsWith("c3 ")) {
    int spaceIdx = cmd.indexOf(' ');
    float knownGrams = cmd.substring(spaceIdx + 1).toFloat();
    if (knownGrams > 0 && hxReady) {
      float calculatedFactor = 0.0f;
      if (fabs(currentWeight) >= 5.0f && calFactor >= 50.0f) {
        calculatedFactor = calFactor * (currentWeight / knownGrams);
      } else {
        scale.set_scale(1.0f);
        scale.wait_ready_timeout(500);
        float rawVal = scale.get_units(10);
        calculatedFactor = rawVal / knownGrams;
      }

      if (fabs(calculatedFactor) > 5.0f) {
        calFactor = fabs(calculatedFactor);
        scale.set_scale(calFactor);
        prefs.putFloat("cal", calFactor);
        currentWeight = knownGrams;
        Serial.printf("{\"event\":\"cal_ok\",\"slot_id\":\"%s\",\"cal\":%.2f,\"weight\":%.1f}\n",
                      slot_id, calFactor, knownGrams);
        publishWeightData(knownGrams, true);
      } else {
        Serial.println("{\"error\":\"cal_failed_value_too_small\"}");
      }
    }
  } else if (cmd == "r" || cmd == "RESET" || cmd == "WIFI_CONFIG" || cmd == "wifi" || cmd == "portal") {
    // Lệnh gõ qua USB Serial để mở cấu hình WiFi
    triggerWiFiConfigPortal();
  } else if (cmd.startsWith("ip ")) {
    String newIp = cmd.substring(3);
    newIp.trim();
    if (newIp.length() > 6) {
      strncpy(mqtt_server, newIp.c_str(), sizeof(mqtt_server));
      prefs.putString("mqtt_ip", mqtt_server);
      Serial.printf("[CONFIG] Da cap nhat IP MQTT qua Serial: %s. Dang ket noi lai...\n", mqtt_server);
      mqttClient.disconnect();
      mqttClient.setServer(mqtt_server, MQTT_PORT);
      ensureMQTTConnected();
    }
  }
}

// ==============================================================================
// 10. KHỞI TẠO (SETUP)
// ==============================================================================
void setup() {
  Serial.begin(115200);
  delay(150);

  // 1. Cấu hình chân 2 nút bấm
  pinMode(BTN_SAVE_PIN, INPUT_PULLUP);
  pinMode(BTN_MODE_PIN, INPUT_PULLUP);

  // 2. Khởi tạo OLED nếu dùng
#if USE_OLED
  Wire.begin(21, 22);
  Wire.setClock(400000);
  u8g2.begin();
#endif

  // 3. Khởi tạo bộ nhớ EEPROM lưu hệ số hiệu chuẩn, IP và Slot ID
  prefs.begin("ttg_scale", false);
  calFactor  = prefs.getFloat("cal", DEFAULT_CAL_FACTOR);
  unitWeight = prefs.getFloat("unit_w", DEFAULT_UNIT_WEIGHT);

  String savedMqtt = prefs.getString("mqtt_ip", DEFAULT_MQTT_SERVER);
  String savedSlot = prefs.getString("slot_id", DEFAULT_SLOT_ID);
  strncpy(mqtt_server, savedMqtt.c_str(), sizeof(mqtt_server));
  strncpy(slot_id, savedSlot.c_str(), sizeof(slot_id));

  Serial.println("\n========================================================");
  Serial.printf("  TAP TAKE GO - LOADCELL SCALE SENSOR: %s\n", slot_id);
  Serial.printf("  MQTT SERVER IP: %s\n", mqtt_server);
  Serial.println("  NUT D4 (GPIO 4): Luu khoi luong mau 1 mon");
  Serial.println("  NUT D5 (GPIO 5): Nhan nhanh doi man hinh | GIU 3S CAI WIFI");
  Serial.println("========================================================");

  // 4. Khởi tạo chân HX711
  pinMode(HX711_SCK_PIN, OUTPUT);
  digitalWrite(HX711_SCK_PIN, LOW);
  pinMode(HX711_DT_PIN, INPUT_PULLUP);

  scale.begin(HX711_DT_PIN, HX711_SCK_PIN);
  scale.set_scale(calFactor);
  delay(100);

  if (scale.wait_ready_timeout(1000)) {
    hxReady = true;
    scale.tare(5);
    Serial.println("[HX711] Sensor READY and Tared ✓");
  } else {
    Serial.println("[HX711] Sensor NOT DETECTED! Please check wiring.");
  }

  // 5. Kết nối WiFi qua WiFiManager (Tự phát AP nếu chưa có mạng)
  setupWiFi();

  // 6. Cấu hình MQTT
  mqttClient.setServer(mqtt_server, MQTT_PORT);
  mqttClient.setBufferSize(256);
  espClient.setTimeout(1); // Tránh nghẽn CPU khi chưa kết nối được máy chủ
}

// ==============================================================================
// 11. VÒNG LẶP CHÍNH (LOOP)
// ==============================================================================
void loop() {
  unsigned long now = millis();

  // 1. Duy trì kết nối MQTT nền
  if (WiFi.status() == WL_CONNECTED) {
    if (!mqttClient.connected()) {
      ensureMQTTConnected();
    } else {
      mqttClient.loop();
    }
  }

  // 2. Quét trạng thái 2 nút bấm D4 & D5
  handleButtons();

  // 3. Xử lý lệnh cấu hình qua cổng USB Serial
  handleSerialCommands();

  // 4. Đọc cảm biến trọng lượng mỗi 70ms
  if (hxReady && scale.is_ready() && (now - lastSampleTime >= 70)) {
    lastSampleTime = now;

    float raw = scale.get_units(1);
    if (!isnan(raw) && !isinf(raw)) {
      float diff = raw - currentWeight;
      if (fabs(diff) > 15.0f) {
        currentWeight = raw;
      } else {
        currentWeight += 0.35f * diff;
      }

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

  // 5. Quyết định gửi MQTT lên máy chủ Web
  bool weightMoved   = fabs(currentWeight - lastSentWeight) >= 0.5f;
  bool stableChanged = (isStable != lastSentStable);
  bool heartbeatDue  = (now - lastSendTime >= 3000);

  if (((weightMoved || stableChanged) && (now - lastSendTime >= 80)) || heartbeatDue) {
    publishWeightData(currentWeight, isStable);
  }

  // 6. Cập nhật OLED mỗi 120ms
#if USE_OLED
  static unsigned long lastOled = 0;
  if (now - lastOled >= 120) {
    lastOled = now;
    updateOLED();
  }
#endif
}
