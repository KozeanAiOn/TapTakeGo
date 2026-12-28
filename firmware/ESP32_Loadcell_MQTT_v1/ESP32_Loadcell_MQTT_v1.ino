/*
 * ==============================================================================
 *  TAP TAKE GO - FIRMWARE CÂN LOADCELL HX711 (PHIÊN BẢN v1 - CỐ ĐỊNH WIFI)
 * ==============================================================================
 *  - Dành cho mô hình: MỖI CÂN SỬ DỤNG 1 CON ESP32 ĐỘC LẬP
 *  - Giao tiếp: WiFi + MQTT (Broker tích hợp sẵn trong Tap Take Go Server ở cổng 1883)
 *  - ĐẶC ĐIỂM BẢN v1: Cấu hình WiFi SSID, Pass và IP MQTT được viết cố định trong code.
 *  - Tích hợp 2 Nút bấm phần cứng:
 *      + Nút D4 (GPIO 4): Lưu khối lượng mẫu của 1 vật thể (Unit Weight).
 *      + Nút D5 (GPIO 5): Chuyển đổi qua lại giữa Màn hình 1 và Màn hình 2.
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
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ESPmDNS.h>
#include <PubSubClient.h>
#include <HX711.h>
#include <Preferences.h>

// ==============================================================================
// 1. CẤU HÌNH THÔNG SỐ (CHỈNH SỬA TẠI ĐÂY)
// ==============================================================================

// [QUAN TRỌNG] Đặt mã vị trí cân: "KH1_1" (Cân 1), "KH1_2" (Cân 2), "KH1_3" (Cân 3)
const char* SLOT_ID = "KH1_2";

// Cấu hình mạng WiFi
const char* WIFI_SSID     = "Minh Hien";    // <-- Tên WiFi của bạn
const char* WIFI_PASSWORD = "Khongbiet";    // <-- Mật khẩu WiFi của bạn

// Địa chỉ IP mặc định của Raspberry Pi (cổng 1883) + tự dò IP mới khi dùng 4G Hotspot!
const char* MQTT_SERVER     = "192.168.1.184"; // IP mạng nhà mặc định
const char* MQTT_MDNS_HOST  = "taptakego";     // Lớp 2: tự dò taptakego.local trong mạng LAN/4G
const char* WEB_HEALTH_URL  = "https://taptakego.tail9f43b5.ts.net/api/health"; // Lớp 3: hỏi trực tiếp Pi IP Wi-Fi 4G hiện tại
const int   MQTT_PORT       = 1883;
const char* MQTT_TOPIC      = "store/sensor/weight";
const char* MQTT_CMD_PREFIX = "store/sensor/cmd/";
const char* MQTT_ACK_TOPIC  = "store/sensor/ack";

// Chân nối mạch HX711
const int HX711_DT_PIN  = 16;
const int HX711_SCK_PIN = 17;

// Chân 2 Nút bấm (D4 và D5 trên ESP32 DevKit)
const int BTN_SAVE_PIN  = 4;  // Nút D4: Lưu khối lượng mẫu đơn vị
const int BTN_MODE_PIN  = 5;  // Nút D5: Chuyển đổi Màn hình (Khối lượng <-> Số lượng)

// Màn hình OLED 128x64 (I2C SDA=21, SCL=22)
#define USE_OLED true

// Thông số lọc, ổn định & tự chống trôi
const float DEFAULT_CAL_FACTOR  = 420.0f; // Hệ số hiệu chuẩn mặc định
const float DEFAULT_UNIT_WEIGHT = 48.0f;  // Khối lượng mẫu 1 món mặc định (g)
const float ZERO_BAND           = 1.0f;   // Dưới 1g hiển thị là 0.0g
const float STABLE_BAND         = 1.5f;   // Dao động < 1.5g coi như cân đã ổn định
const float TOLERANCE_PERCENT   = 10.0f;  // Ngưỡng sai số cho phép: 10%
const float AUTO_ZERO_MAX_DRIFT = 6.0f;   // Tự kéo về 0g nếu cân trống trôi nhẹ <= 6g
const unsigned long AUTO_ZERO_HOLD_MS = 4500UL; // Ổn định 4.5s mới tự khử trôi nhẹ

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

// Bộ đệm kiểm tra độ ổn định (cửa sổ 6 mẫu ~ 400ms) + lọc trung vị 3 mẫu chặn xung nhiễu HX711
const uint8_t WIN_SIZE = 6;
float winSamples[WIN_SIZE];
uint8_t winIdx = 0;
uint8_t winCount = 0;
float medBuf[3] = {0.0f, 0.0f, 0.0f};
uint8_t medIdx = 0;
uint8_t medCount = 0;

// Bộ đệm thời gian gửi dữ liệu & tự chống trôi điểm 0
unsigned long lastSampleTime = 0;
unsigned long lastSendTime   = 0;
unsigned long lastMqttRetry  = 0;
unsigned long lastCloudLookupMs = 0;
unsigned long driftStartMs   = 0;
unsigned long lastCmdMs      = 0;
int mqttFailCount = 0;
bool mdnsStarted = false;
String activeMqttHost = "";
float lastSentWeight = -9999.0f;
bool  lastSentStable = false;

static inline float median3(float a, float b, float c) {
  if (a > b) { float t = a; a = b; b = t; }
  if (b > c) { float t = b; b = c; c = t; }
  if (a > b) { float t = a; a = b; b = t; }
  return b;
}

// Trạng thái nút bấm chống dội (Debounce)
bool lastBtnSave = HIGH;
bool lastBtnMode = HIGH;
unsigned long lastDebounceSave = 0;
unsigned long lastDebounceMode = 0;

// ==============================================================================
// 3. HÀM TÍNH SỐ LƯỢNG VÀ KIỂM TRA SAI SỐ 10%
// ==============================================================================
// Kiểm tra sai lệch khối lượng:
// NGUYÊN TẮC: Độ lệch tổng (diff) KHÔNG ĐƯỢC VƯỢT QUÁ sai số tối đa của 1 món mẫu (10% unitWeight).
// Điều này ngăn chặn triệt để tình trạng: 1 lon đúng (392g) + 1 lon sai (327g) bị chia đôi
// làm giảm phần trăm sai số xuống 8% và lọt lưới!
void evaluatePieces(float weight, float unitW, int &outPcs, bool &outError, float &outErrPercent) {
  outPcs = 0;
  outError = false;
  outErrPercent = 0.0f;

  if (weight < ZERO_BAND || unitW < 1.0f) {
    return; // Cân trống -> Không lỗi
  }

  // Số lượng món ước tính gần nhất
  int k = (int)round(weight / unitW);

  if (k <= 0) {
    // Có vật đặt lên nhưng quá nhẹ so với mẫu (chưa đủ 0.5 món)
    outError = true;
    outErrPercent = ((unitW - weight) / unitW) * 100.0f;
    return;
  }

  float expected = k * unitW;
  float diff = fabs(weight - expected);

  // Sai số tối đa cho phép của 1 món mẫu (ví dụ 10% của 392g = 39.2g)
  float maxAllowedDiff = unitW * (TOLERANCE_PERCENT / 100.0f);

  // Tính phần trăm lệch so với 1 món mẫu
  outErrPercent = (diff / unitW) * 100.0f;

  // Nếu độ lệch tổng vượt quá sai số cho phép của 1 món -> CÓ VẬT BỊ LỆCH/SAI LOẠI!
  if (diff > maxAllowedDiff) {
    outError = true;
    outPcs = 0; // Đánh dấu không hợp lệ
  } else {
    outError = false;
    outPcs = k;
  }
}

// ==============================================================================
// 4. HIỂN THỊ OLED: MÀN HÌNH 1 & MÀN HÌNH 2
// ==============================================================================
#if USE_OLED
void updateOLED() {
  u8g2.clearBuffer();

  float dispW = (fabs(currentWeight) < ZERO_BAND) ? 0.0f : currentWeight;
  int pcs = 0;
  bool hasError = false;
  float errPercent = 0.0f;
  evaluatePieces(dispW, unitWeight, pcs, hasError, errPercent);

  // --- TRƯỜNG HỢP 1: ĐANG HIỆN THÔNG BÁO VỪA LƯU MẪU (TOAST) ---
  if (millis() < toastExpire) {
    u8g2.setFont(u8g2_font_6x10_tr);
    u8g2.drawStr(12, 14, ">>> THONG BAO <<<");
    u8g2.drawHLine(0, 18, 128);

    u8g2.setFont(u8g2_font_7x14B_tr);
    int tw = u8g2.getStrWidth(toastTitle.c_str());
    u8g2.drawStr((128 - tw) / 2, 36, toastTitle.c_str());

    u8g2.setFont(u8g2_font_logisoso16_tr);
    int dw = u8g2.getStrWidth(toastDetail.c_str());
    u8g2.drawStr((128 - dw) / 2, 58, toastDetail.c_str());

    u8g2.sendBuffer();
    return;
  }

  // --- NẾU LỖI CẢM BIẾN ---
  if (!hxReady) {
    u8g2.setFont(u8g2_font_6x10_tr);
    u8g2.drawStr(0, 10, SLOT_ID);
    u8g2.drawStr(10, 40, "-- LOI HX711 --");
    u8g2.sendBuffer();
    return;
  }

  // ==========================================================
  // MÀN HÌNH 1: KHỐI LƯỢNG TỔNG (TOTAL WEIGHT)
  // ==========================================================
  if (screenMode == 0) {
    // Dòng 1: Tiêu đề
    u8g2.setFont(u8g2_font_6x10_tr);
    char header[32];
    snprintf(header, sizeof(header), "%s | K.LUONG TONG", SLOT_ID);
    u8g2.drawStr(0, 10, header);
    u8g2.drawStr(110, 10, mqttClient.connected() ? "OK" : "!");
    u8g2.drawHLine(0, 13, 128);

    // Dòng 2: Số cân lớn ở giữa (hiển thị số nguyên)
    char wStr[16];
    snprintf(wStr, sizeof(wStr), "%d", (int)roundf(dispW));
    u8g2.setFont(u8g2_font_logisoso20_tr);
    int w = u8g2.getStrWidth(wStr);
    u8g2.drawStr(98 - w, 44, wStr);
    u8g2.setFont(u8g2_font_7x14B_tr);
    u8g2.drawStr(104, 42, "g");

    // Dòng 3: Trạng thái & cảnh báo nếu lệch
    u8g2.setFont(u8g2_font_5x8_tr);
    char footer[36];
    if (hasError) {
      snprintf(footer, sizeof(footer), "!LECH MAU %.0f%%! | D5:Xem", errPercent);
    } else {
      snprintf(footer, sizeof(footer), "%s | D5:Xem Pcs", isStable ? "[ON DINH]" : "[DAO DONG]");
    }
    u8g2.drawStr(0, 60, footer);
  }
  // ==========================================================
  // MÀN HÌNH 2: SỐ LƯỢNG DỰA TRÊN KHỐI LƯỢNG LƯU (PCS)
  // ==========================================================
  else {
    // NẾU BỊ LỆCH > 10%: HIỂN THỊ CẢNH BÁO LỖI RÕ RÀNG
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
    }
    // NẾU HỢP LỆ (LỆCH <= 10%): HIỂN THỊ SỐ LƯỢNG BÌNH THƯỜNG
    else {
      u8g2.setFont(u8g2_font_6x10_tr);
      char header[32];
      snprintf(header, sizeof(header), "%s | SO LUONG", SLOT_ID);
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
      snprintf(detail, sizeof(detail), "T:%dg | Mau:%dg", (int)roundf(dispW), (int)roundf(unitWeight));
      u8g2.drawStr(0, 60, detail);
    }
  }

  u8g2.sendBuffer();
}
#endif

// ==============================================================================
// 4. XỬ LÝ 2 NÚT BẤM D4 VÀ D5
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
      // Khi nhấn nút xuống (LOW)
      if (btnSaveState == LOW) {
        float curW = (fabs(currentWeight) < ZERO_BAND) ? 0.0f : currentWeight;
        if (curW >= 2.0f) {
          unitWeight = curW;
          prefs.putFloat("unit_w", unitWeight);
          Serial.printf(">> [BTN D4] Da luu khoi luong mau moi: %dg\n", (int)roundf(unitWeight));

          toastTitle = "DA LUU MAU:";
          toastDetail = String((int)roundf(unitWeight)) + " g";
          toastExpire = now + 1800; // Hiện thông báo 1.8 giây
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

  // --- NÚT D5: CHUYỂN ĐỔI MÀN HÌNH (WEIGHT <-> PCS) ---
  int readMode = digitalRead(BTN_MODE_PIN);
  if (readMode != lastBtnMode) {
    lastDebounceMode = now;
  }
  if ((now - lastDebounceMode) > 40) {
    static int btnModeState = HIGH;
    if (readMode != btnModeState) {
      btnModeState = readMode;
      // Khi nhấn nút xuống (LOW)
      if (btnModeState == LOW) {
        screenMode = (screenMode == 0) ? 1 : 0;
        Serial.printf(">> [BTN D5] Chuyen man hinh sang Mode %d (%s)\n",
                      screenMode, screenMode == 0 ? "KHOI LUONG" : "SO LUONG PCS");
      }
    }
  }
  lastBtnMode = readMode;
}

// ==============================================================================
// 5. KẾT NỐI WIFI VÀ MQTT
// ==============================================================================
void setupWiFi() {
  Serial.print("Connecting to WiFi: ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

bool isValidIpv4Str(const String& ip) {
  IPAddress parsed;
  if (!parsed.fromString(ip)) return false;
  if (parsed[0] == 0 || parsed[0] == 127 || parsed[0] == 255) return false;
  return true;
}

bool fetchPiLanIpFromHealth(String& outIp) {
  if (WiFi.status() != WL_CONNECTED) return false;
  WiFiClientSecure secureClient;
  secureClient.setInsecure();
  HTTPClient http;
  if (!http.begin(secureClient, WEB_HEALTH_URL)) return false;
  http.setTimeout(3500);
  int code = http.GET();
  bool ok = false;
  if (code == 200) {
    String body = http.getString();
    int idx = body.indexOf("\"lan_ip\"");
    if (idx >= 0) {
      int colon = body.indexOf(':', idx);
      int q1 = body.indexOf('"', colon + 1);
      int q2 = (q1 >= 0) ? body.indexOf('"', q1 + 1) : -1;
      if (q1 >= 0 && q2 > q1) {
        String candidate = body.substring(q1 + 1, q2);
        candidate.trim();
        if (isValidIpv4Str(candidate)) {
          outIp = candidate;
          ok = true;
        }
      }
    }
  }
  http.end();
  return ok;
}

void resolveMqttHost() {
  if (!mdnsStarted && WiFi.status() == WL_CONNECTED) {
    String hostTag = String("ttg-scale-") + SLOT_ID;
    hostTag.toLowerCase();
    mdnsStarted = MDNS.begin(hostTag.c_str());
  }

  // Lớp 1 (lần đầu): thử IP thành công gần nhất lưu trong Flash (hoặc mặc định MQTT_SERVER)
  if (mqttFailCount == 0) {
    if (!isValidIpv4Str(activeMqttHost)) activeMqttHost = String(MQTT_SERVER);
    mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
    return;
  }

  // Lớp 2: tự dò taptakego.local qua mDNS trong mạng LAN / 4G Hotspot
  if (mdnsStarted && MQTT_MDNS_HOST && strlen(MQTT_MDNS_HOST) > 0) {
    IPAddress mdnsIp = MDNS.queryHost(MQTT_MDNS_HOST, 900);
    if (mdnsIp[0] != 0 && mdnsIp[0] != 255) {
      activeMqttHost = mdnsIp.toString();
      Serial.printf("[mDNS] Tim thay %s.local tai IP: %s\n", MQTT_MDNS_HOST, activeMqttHost.c_str());
      mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
      return;
    }
  }

  // Lớp 3 (chống chặn mDNS trên 4G Hotspot): hỏi trực tiếp Pi qua HTTPS /api/health (tối đa mỗi 10s khi offline)
  unsigned long now = millis();
  if (mqttFailCount >= 2 && (lastCloudLookupMs == 0 || (now - lastCloudLookupMs) >= 10000UL)) {
    lastCloudLookupMs = now;
    String discoveredIp = "";
    if (fetchPiLanIpFromHealth(discoveredIp)) {
      activeMqttHost = discoveredIp;
      Serial.printf("[AUTO-IP] Nhan IP LAN moi cua Raspberry Pi tu Web: %s\n", activeMqttHost.c_str());
      mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
      return;
    }
  }

  // Fallback xen kẽ lại IP mặc định nhà (192.168.1.184) phòng trường hợp vừa chuyển từ 4G về lại Wi-Fi nhà
  if (mqttFailCount % 4 == 3) {
    activeMqttHost = String(MQTT_SERVER);
  }
  mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
}

void ensureMQTTConnected() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (mqttClient.connected()) return;

  unsigned long now = millis();
  unsigned long retryGap = (mqttFailCount >= 4) ? 5000UL : 2500UL;
  if (now - lastMqttRetry < retryGap) return;
  lastMqttRetry = now;

  resolveMqttHost();

  String clientId = String("TTG_Scale_") + SLOT_ID + "_" + String(random(0xffff), HEX);
  Serial.printf("[MQTT] Connecting to broker %s:%d as %s...\n", activeMqttHost.c_str(), MQTT_PORT, clientId.c_str());

  if (mqttClient.connect(clientId.c_str())) {
    mqttFailCount = 0;
    if (isValidIpv4Str(activeMqttHost) && prefs.getString("mqtt_ip", "") != activeMqttHost) {
      prefs.putString("mqtt_ip", activeMqttHost);
    }
    Serial.printf("[MQTT] Connected to %s:%d! Ready to stream real-time data.\n", activeMqttHost.c_str(), MQTT_PORT);
    String cmdTopic = String(MQTT_CMD_PREFIX) + SLOT_ID;
    mqttClient.subscribe(cmdTopic.c_str());
    mqttClient.subscribe("store/sensor/cmd/ALL");
    Serial.printf("[MQTT] Subscribed remote commands: %s & store/sensor/cmd/ALL\n", cmdTopic.c_str());
  } else {
    mqttFailCount++;
    Serial.printf("[MQTT] Connection failed to %s:%d, rc=%d. Retry soon.\n", activeMqttHost.c_str(), MQTT_PORT, mqttClient.state());
  }
}

// ==============================================================================
// 6. GỬI DỮ LIỆU CÂN & PHẢN HỒI LỆNH LÊN MQTT (< 50ms)
// ==============================================================================
void publishWeightData(float weight, bool stable) {
  float dispW = (fabs(weight) < ZERO_BAND) ? 0.0f : weight;
  int pcs = 0;
  bool hasError = false;
  float errPercent = 0.0f;
  evaluatePieces(dispW, unitWeight, pcs, hasError, errPercent);

  int roundedW = (int)roundf(dispW);
  char payload[220];
  if (hasError) {
    snprintf(payload, sizeof(payload),
             "{\"slot_id\":\"%s\",\"weight\":%d,\"pcs\":0,\"factor\":%.2f,\"unit_weight\":%.1f,\"error\":\"weight_mismatch\",\"diff_pct\":%.1f,\"stable\":%s}",
             SLOT_ID, roundedW, calFactor, unitWeight, errPercent, stable ? "true" : "false");
  } else {
    snprintf(payload, sizeof(payload),
             "{\"slot_id\":\"%s\",\"weight\":%d,\"pcs\":%d,\"factor\":%.2f,\"unit_weight\":%.1f,\"stable\":%s}",
             SLOT_ID, roundedW, pcs, calFactor, unitWeight, stable ? "true" : "false");
  }

  lastSentWeight = dispW;
  lastSentStable = stable;
  lastSendTime   = millis();

  if (mqttClient.connected()) {
    mqttClient.publish(MQTT_TOPIC, payload);
    Serial.print(">> [MQTT OUT] ");
    Serial.println(payload);
  } else {
    // Khi chưa có Wi-Fi/MQTT vẫn xuất JSON ra USB Serial để Web Serial đọc được
    Serial.println(payload);
  }

  if (hasError && stable) {
    Serial.printf(">> [CANH BAO] Khoi luong %dg LECH %.1f%% so voi mau %dg (Vuot nguong 10%%)!\n",
                  roundedW, errPercent, (int)roundf(unitWeight));
  }
}

void publishCommandAck(const char* cmdText, bool ok, const char* eventName, const char* message) {
  if (!mqttClient.connected()) return;
  char payload[384];
  snprintf(
    payload,
    sizeof(payload),
    "{\"slot_id\":\"%s\",\"cmd\":\"%s\",\"ok\":%s,\"event\":\"%s\",\"factor\":%.2f,\"weight\":%.1f,\"unit_weight\":%.1f,\"message\":\"%s\"}",
    SLOT_ID,
    cmdText ? cmdText : "",
    ok ? "true" : "false",
    eventName ? eventName : "ack",
    calFactor,
    currentWeight,
    unitWeight,
    message ? message : ""
  );
  mqttClient.publish(MQTT_ACK_TOPIC, payload);
  Serial.print(">> [MQTT ACK] ");
  Serial.println(payload);
}

void showOledToast(const String& title, const String& detail, unsigned long durationMs = 1800) {
  toastTitle = title;
  toastDetail = detail;
  toastExpire = millis() + durationMs;
}

// ==============================================================================
// 7. XỬ LÝ LỆNH HIỆU CHUẨN CHUNG (Hỗ trợ CẢ USB Serial 115200 & Web MQTT từ xa!)
// ==============================================================================
void executeScaleCommand(String cmd, const char* source = "SERIAL") {
  cmd.trim();
  if (cmd.length() == 0) return;

  // Hỗ trợ nhận chuỗi JSON từ Web MQTT: {"cmd":"c 391"} hoặc {"action":"calibrate","grams":391}
  if (cmd.startsWith("{")) {
    int cmdKeyIdx = cmd.indexOf("\"cmd\"");
    if (cmdKeyIdx >= 0) {
      int colon = cmd.indexOf(':', cmdKeyIdx);
      int q1 = cmd.indexOf('"', colon + 1);
      int q2 = cmd.indexOf('"', q1 + 1);
      if (q1 >= 0 && q2 > q1) {
        cmd = cmd.substring(q1 + 1, q2);
        cmd.trim();
      }
    } else if (cmd.indexOf("\"tare\"") >= 0) {
      cmd = "t";
    } else if (cmd.indexOf("\"hxreset\"") >= 0 || cmd.indexOf("\"reinit\"") >= 0) {
      cmd = "hxreset";
    } else if (cmd.indexOf("\"reboot\"") >= 0 || cmd.indexOf("\"restart\"") >= 0) {
      cmd = "reboot";
    } else if (cmd.indexOf("\"reset\"") >= 0) {
      cmd = "r";
    } else if (cmd.indexOf("\"info\"") >= 0) {
      cmd = "i";
    } else if (cmd.indexOf("\"fix_drift\"") >= 0 || cmd.indexOf("\"set_weight\"") >= 0) {
      int gIdx = cmd.indexOf("\"grams\"");
      if (gIdx >= 0) {
        int colon = cmd.indexOf(':', gIdx);
        float g = cmd.substring(colon + 1).toFloat();
        if (g >= 0) cmd = String("w ") + String(g, 2);
      }
    } else if (cmd.indexOf("\"calibrate\"") >= 0) {
      int gIdx = cmd.indexOf("\"grams\"");
      if (gIdx >= 0) {
        int colon = cmd.indexOf(':', gIdx);
        float g = cmd.substring(colon + 1).toFloat();
        if (g > 0) cmd = String("c ") + String(g, 2);
      }
    } else if (cmd.indexOf("\"set_factor\"") >= 0) {
      int fIdx = cmd.indexOf("\"factor\"");
      if (fIdx >= 0) {
        int colon = cmd.indexOf(':', fIdx);
        float f = cmd.substring(colon + 1).toFloat();
        if (fabs(f) >= 50.0f) cmd = String("cal ") + String(f, 2);
      }
    } else if (cmd.indexOf("\"set_unit\"") >= 0) {
      int gIdx = cmd.indexOf("\"grams\"");
      if (gIdx >= 0) {
        int colon = cmd.indexOf(':', gIdx);
        float g = cmd.substring(colon + 1).toFloat();
        if (g > 0) cmd = String("u ") + String(g, 2);
      }
    }
  }

  Serial.printf(">> [CMD %s] %s\n", source, cmd.c_str());
  lastCmdMs = millis();
  driftStartMs = 0;

  if (cmd == "t" || cmd == "TARE" || cmd == "tare" || cmd == "t1" || cmd == "t2" || cmd == "t3") {
    // Trừ bì (về 0g)
    if (hxReady) {
      scale.wait_ready_timeout(600);
      scale.tare(8);
      currentWeight = 0.0f;
      winCount = 0;
      medCount = 0;
      isStable = true;
      showOledToast("DA TRU BI:", "0 g", 1600);
      Serial.printf("{\"event\":\"tare_ok\",\"slot_id\":\"%s\"}\n", SLOT_ID);
      publishWeightData(0.0f, true);
      publishCommandAck(cmd.c_str(), true, "tare_ok", "Da tru bi can ve 0g thanh cong!");
    } else {
      Serial.println("{\"error\":\"hx711_not_ready\"}");
      publishCommandAck(cmd.c_str(), false, "hx711_not_ready", "Cam bien HX711 chua san sang! Kiem tra day noi.");
    }
  } else if (cmd == "hxreset" || cmd == "reinit") {
    // Reset mềm chip HX711 (power_down -> power_up) + trừ bì về 0g mà không ngắt Wi-Fi/MQTT
    scale.power_down();
    delay(120);
    scale.power_up();
    delay(120);
    scale.set_scale(calFactor);
    if (scale.wait_ready_timeout(1200)) {
      hxReady = true;
      scale.tare(8);
      currentWeight = 0.0f;
      winCount = 0;
      medCount = 0;
      isStable = true;
      showOledToast("RESET HX711:", "0 g OK", 1800);
      Serial.printf("{\"event\":\"hxreset_ok\",\"slot_id\":\"%s\"}\n", SLOT_ID);
      publishWeightData(0.0f, true);
      publishCommandAck(cmd.c_str(), true, "hxreset_ok", "Da reset chip HX711 va tru bi ve 0g thanh cong!");
    } else {
      hxReady = false;
      showOledToast("LOI HX711!", "Kiem tra day", 2000);
      Serial.println("{\"error\":\"hx711_not_ready\"}");
      publishCommandAck(cmd.c_str(), false, "hx711_not_ready", "Reset HX711 xong nhung cam bien chua phan hoi! Hay kiem tra day noi.");
    }
  } else if (cmd.startsWith("w ") || cmd.startsWith("W ") || cmd.startsWith("fix ")) {
    // Khử trôi KHÔNG CẦN nhấc hàng: dịch chuyển điểm 0 (Offset) để số cân hiện đúng targetGrams, giữ nguyên calFactor!
    int spaceIdx = cmd.indexOf(' ');
    float targetGrams = cmd.substring(spaceIdx + 1).toFloat();
    if (targetGrams >= 0.0f && targetGrams <= 50000.0f && hxReady && fabs(calFactor) >= 50.0f) {
      float driftGrams = currentWeight - targetGrams;
      long offsetDelta = (long)roundf(driftGrams * calFactor);
      scale.set_offset(scale.get_offset() + offsetDelta);
      currentWeight = targetGrams;
      winCount = 0;
      medCount = 0;
      isStable = true;
      showOledToast("DA KHU TROI:", String((int)roundf(targetGrams)) + " g", 1800);
      Serial.printf("{\"event\":\"offset_fixed\",\"slot_id\":\"%s\",\"drift\":%.1f,\"weight\":%.1f}\n", SLOT_ID, driftGrams, targetGrams);
      publishWeightData(targetGrams, true);
      char msgBuf[140];
      snprintf(msgBuf, sizeof(msgBuf), "Da khu troi %.1fg -> khoa moc ve %.1fg (giu nguyen he so %.2f).", driftGrams, targetGrams, calFactor);
      publishCommandAck(cmd.c_str(), true, "offset_fixed", msgBuf);
    } else if (!hxReady) {
      publishCommandAck(cmd.c_str(), false, "hx711_not_ready", "Cam bien HX711 chua san sang!");
    } else {
      publishCommandAck(cmd.c_str(), false, "invalid_param", "Khoi luong muc tieu phai tu 0g den 50.000g!");
    }
  } else if (cmd == "reboot" || cmd == "restart") {
    // Khởi động lại hẳn bo ESP32 từ xa (tương đương bấm nút EN / rút điện cắm lại)
    showOledToast("KHOI DONG LAI", "ESP32...", 2000);
    #if USE_OLED
    updateOLED();
    #endif
    Serial.printf("{\"event\":\"rebooting\",\"slot_id\":\"%s\"}\n", SLOT_ID);
    publishCommandAck(cmd.c_str(), true, "rebooting", "ESP32 dang khoi dong lai tu xa (cho 3-5 giay de ket noi lai Wi-Fi)...");
    for (int i = 0; i < 6; i++) {
      if (mqttClient.connected()) mqttClient.loop();
      delay(50);
    }
    ESP.restart();
  } else if (cmd.startsWith("c ") || cmd.startsWith("C ") || cmd.startsWith("c1 ") || cmd.startsWith("c2 ") || cmd.startsWith("c3 ")) {
    // Hiệu chuẩn thông minh: c 391, c 48, c 500...
    int spaceIdx = cmd.indexOf(' ');
    float knownGrams = cmd.substring(spaceIdx + 1).toFloat();
    if (knownGrams > 0.0f && hxReady) {
      float calculatedFactor = 0.0f;

      // ƯU TIÊN 1: Nếu trên bàn cân đang có vật hiển thị (>= 5g) và calFactor hợp lệ,
      // tính trực tiếp theo tỷ lệ co giãn để đưa về đúng knownGrams ngay lập tức!
      if (fabs(currentWeight) >= 5.0f && fabs(calFactor) >= 50.0f) {
        calculatedFactor = calFactor * (currentWeight / knownGrams);
        Serial.printf(">> [CALIB RATIO] Cu: %.1fg (factor %.2f) -> Moi: %.1fg => Factor moi: %.2f\n",
                      currentWeight, calFactor, knownGrams, calculatedFactor);
      } else {
        // ƯU TIÊN 2: Đọc trực tiếp ADC từ cảm biến với 5 mẫu để tính chính xác
        scale.wait_ready_timeout(800);
        float rawVal = scale.get_value(5);
        calculatedFactor = rawVal / knownGrams;
      }

      if (fabs(calculatedFactor) < 50.0f || isnan(calculatedFactor) || isinf(calculatedFactor)) {
        Serial.println("{\"error\":\"He so khong hop le! Hay nhac vat ra -> go 't' -> dat vat len -> go 'c <gram>'\"}");
        showOledToast("LOI HIEU CHUAN!", "Dat vat len!", 1800);
        publishCommandAck(cmd.c_str(), false, "calib_error", "He so khong hop le! Hay nhac vat ra -> Tru bi 0g -> Dat vat mau len -> Bam Hieu chinh.");
        return;
      }

      calFactor = calculatedFactor;
      scale.set_scale(calFactor);
      prefs.putFloat("cal", calFactor);

      // Tự động cập nhật luôn Khối lượng mẫu đơn vị để tắt cảnh báo lệch mẫu 10%
      unitWeight = knownGrams;
      prefs.putFloat("unit_w", unitWeight);

      currentWeight = knownGrams;
      winCount = 0;
      isStable = true;
      showOledToast("DA HIEU CHUAN:", String((int)roundf(knownGrams)) + " g", 2000);
      Serial.printf("{\"event\":\"calib_ok\",\"slot_id\":\"%s\",\"factor\":%.2f,\"weight\":%.1f}\n", SLOT_ID, calFactor, knownGrams);
      publishWeightData(knownGrams, true);

      char msgBuf[128];
      snprintf(msgBuf, sizeof(msgBuf), "Hieu chuan %.1fg thanh cong! He so moi: %.2f", knownGrams, calFactor);
      publishCommandAck(cmd.c_str(), true, "calib_ok", msgBuf);
    } else if (!hxReady) {
      Serial.println("{\"error\":\"hx711_not_ready\"}");
      publishCommandAck(cmd.c_str(), false, "hx711_not_ready", "Cam bien HX711 chua san sang!");
    } else {
      Serial.println("{\"error\":\"invalid_weight_parameter\"}");
      publishCommandAck(cmd.c_str(), false, "invalid_param", "Khoi luong mau phai lon hon 0g!");
    }
  } else if (cmd.startsWith("cal ") || cmd.startsWith("factor ")) {
    // Đặt thẳng hệ số hiệu chuẩn: ví dụ "cal 423.0" hoặc "cal -423.0"
    int spaceIdx = cmd.indexOf(' ');
    float newFac = cmd.substring(spaceIdx + 1).toFloat();
    if (fabs(newFac) >= 50.0f) {
      calFactor = newFac;
      scale.set_scale(calFactor);
      prefs.putFloat("cal", calFactor);
      winCount = 0;
      showOledToast("HE SO MOI:", String(calFactor, 1), 1800);
      Serial.printf("{\"event\":\"cal_factor_set\",\"factor\":%.2f}\n", calFactor);
      char msgBuf[96];
      snprintf(msgBuf, sizeof(msgBuf), "Da dat he so hieu chuan: %.2f", calFactor);
      publishCommandAck(cmd.c_str(), true, "cal_factor_set", msgBuf);
    } else {
      publishCommandAck(cmd.c_str(), false, "invalid_factor", "He so hieu chuan phai co tri tuyet doi >= 50.");
    }
  } else if (cmd.startsWith("u ") || cmd.startsWith("unit ")) {
    // Đặt khối lượng mẫu: ví dụ "u 391"
    int spaceIdx = cmd.indexOf(' ');
    float newUnit = cmd.substring(spaceIdx + 1).toFloat();
    if (newUnit > 0.0f) {
      unitWeight = newUnit;
      prefs.putFloat("unit_w", unitWeight);
      showOledToast("DA LUU MAU:", String((int)roundf(unitWeight)) + " g", 1600);
      Serial.printf("{\"event\":\"unit_weight_updated\",\"unit_weight\":%.1f}\n", unitWeight);
      char msgBuf[96];
      snprintf(msgBuf, sizeof(msgBuf), "Da luu khoi luong mau 1 mon: %.1fg", unitWeight);
      publishCommandAck(cmd.c_str(), true, "unit_weight_updated", msgBuf);
    } else {
      publishCommandAck(cmd.c_str(), false, "invalid_param", "Khoi luong mau phai > 0g.");
    }
  } else if (cmd == "r" || cmd == "reset") {
    // Reset về mặc định 420.0
    calFactor = DEFAULT_CAL_FACTOR;
    scale.set_scale(calFactor);
    prefs.putFloat("cal", calFactor);
    currentWeight = 0.0f;
    winCount = 0;
    showOledToast("RESET HE SO:", "420.0", 1600);
    Serial.println("{\"event\":\"reset_calib_default\",\"factor\":420.0}");
    publishWeightData(0.0f, true);
    publishCommandAck(cmd.c_str(), true, "reset_calib_default", "Da dat lai he so hieu chuan ve mac dinh 420.0.");
  } else if (cmd == "i" || cmd == "info") {
    // In thông tin trạng thái
    Serial.printf("[INFO] Slot: %s | Weight: %dg | UnitWeight: %dg | Mode: %s | Factor: %.2f | WiFi: %s | MQTT: %s\n",
                  SLOT_ID, (int)roundf(currentWeight), (int)roundf(unitWeight), screenMode == 0 ? "K.LUONG" : "SO LUONG", calFactor,
                  WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "DISCONNECTED",
                  mqttClient.connected() ? "CONNECTED" : "OFFLINE");
    publishCommandAck("i", true, "info", "ESP32 san sang.");
  } else {
    publishCommandAck(cmd.c_str(), false, "unknown_cmd", "Lenh khong ho tro. Dung: t, hxreset, w <g>, reboot, c <g>, cal <he_so>, u <g>, r");
  }
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String msg;
  msg.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    msg += (char)payload[i];
  }
  executeScaleCommand(msg, "MQTT");
}

void handleSerialCommands() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  executeScaleCommand(cmd, "SERIAL");
}

// ==============================================================================
// 8. KHỞI TẠO (SETUP)
// ==============================================================================
void setup() {
  Serial.begin(115200);
  delay(150);

  Serial.println("\n========================================================");
  Serial.printf("  TAP TAKE GO - LOADCELL SCALE SENSOR: %s\n", SLOT_ID);
  Serial.println("  NUT D4 (GPIO 4): Luu khoi luong mau 1 mon");
  Serial.println("  NUT D5 (GPIO 5): Chuyen doi Man hinh 1 <-> Man hinh 2");
  Serial.println("========================================================");

  // 1. Cấu hình chân 2 nút bấm (Kéo trở lên nội bộ INPUT_PULLUP)
  pinMode(BTN_SAVE_PIN, INPUT_PULLUP);
  pinMode(BTN_MODE_PIN, INPUT_PULLUP);

  // 2. Khởi tạo OLED nếu dùng
#if USE_OLED
  Wire.begin(21, 22);
  Wire.setClock(400000);
  u8g2.begin();
#endif

  // 3. Khởi tạo bộ nhớ EEPROM lưu hệ số hiệu chuẩn, khối lượng mẫu & IP Pi gần nhất
  prefs.begin("ttg_scale", false);
  calFactor  = prefs.getFloat("cal", DEFAULT_CAL_FACTOR);
  unitWeight = prefs.getFloat("unit_w", DEFAULT_UNIT_WEIGHT);
  activeMqttHost = prefs.getString("mqtt_ip", MQTT_SERVER);
  if (!isValidIpv4Str(activeMqttHost)) activeMqttHost = String(MQTT_SERVER);
  Serial.printf("[INIT] CalFactor: %.2f | UnitWeight: %.1fg | LastMQTT: %s\n", calFactor, unitWeight, activeMqttHost.c_str());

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

  // 5. Kết nối WiFi & MQTT (tự dò IP Pi qua mDNS + Web /api/health khi đổi sang 4G Hotspot)
  setupWiFi();
  mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
  mqttClient.setCallback(mqttCallback);
  mqttClient.setBufferSize(512);
  mqttClient.setSocketTimeout(2); // 2 giay (an toan cho ca ESP32 Core 2.x & 3.x)
  mqttClient.setKeepAlive(20);
}

// ==============================================================================
// 9. VÒNG LẶP CHÍNH (LOOP)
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

  // 4. Đọc cảm biến trọng lượng mỗi 70ms (có lọc trung vị 3 mẫu chặn xung nhiễu & tự khử trôi nhẹ khi cân trống)
  if (hxReady && scale.is_ready() && (now - lastSampleTime >= 70)) {
    lastSampleTime = now;

    float raw = scale.get_units(1);
    if (!isnan(raw) && !isinf(raw) && fabs(raw) < 60000.0f) {
      medBuf[medIdx] = raw;
      medIdx = (medIdx + 1) % 3;
      if (medCount < 3) medCount++;
      float filtered = (medCount >= 3) ? median3(medBuf[0], medBuf[1], medBuf[2]) : raw;

      float diff = filtered - currentWeight;
      if (fabs(diff) > 15.0f) {
        currentWeight = filtered;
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

      // Tự khử trôi nhẹ (±0.8g .. ±6.0g) khi cân trống ổn định liên tục >= 4.5s
      if (isStable && unitWeight >= 20.0f && fabs(calFactor) >= 50.0f &&
          (now - lastCmdMs > 5000UL) &&
          fabs(currentWeight) >= 0.8f && fabs(currentWeight) <= AUTO_ZERO_MAX_DRIFT) {
        if (driftStartMs == 0) {
          driftStartMs = now;
        } else if (now - driftStartMs >= AUTO_ZERO_HOLD_MS) {
          long offsetDelta = (long)roundf(currentWeight * calFactor);
          scale.set_offset(scale.get_offset() + offsetDelta);
          Serial.printf(">> [AUTO-ZERO] Tu dong khu troi nhe %.1fg -> 0.0g\n", currentWeight);
          currentWeight = 0.0f;
          winCount = 0;
          medCount = 0;
          driftStartMs = 0;
          publishWeightData(0.0f, true);
        }
      } else {
        driftStartMs = 0;
      }
    }
  }

  // 5. Quyết định gửi MQTT lên máy chủ Web
  bool weightMoved   = fabs(currentWeight - lastSentWeight) >= 0.5f;
  bool stableChanged = (isStable != lastSentStable);
  bool heartbeatDue  = (now - lastSendTime >= 3000);

  if ((weightMoved || stableChanged) && (now - lastSendTime >= 80) || heartbeatDue) {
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
