/*
 * ==============================================================================
 *  TAP TAKE GO - FIRMWARE CONG RFID RC522 KHONG DAY (VSPI + WIFI MQTT + HTTPS)
 * ==============================================================================
 *  - Chay doc lap tren 1 con ESP32 rieng biet, chi can cap nguon 5V (sac dien thoai
 *    hoac pin du phong) - KHONG CAN cam cap USB vao Raspberry Pi hay Laptop!
 *  - Tu dong ket noi len Web Tap Take Go qua Wi-Fi theo 2 lop:
 *      1) UU TIEN (Cung mang Wi-Fi voi Raspberry Pi): MQTT Broker 192.168.1.184:1883
 *         (tu dong tim them taptakego.local qua mDNS neu IP Pi thay doi), toc do < 30ms.
 *      2) DU PHONG (Khi mang ra ngoai / dung Wi-Fi khac / 4G): Tu dong gui truc tiep
 *         qua HTTPS toi https://taptakego.tail9f43b5.ts.net/api/gate/scan
 *         (chi can dien DEVICE_API_KEY trung voi muc Cai dat tren Web Admin).
 *  - Van in JSON ra USB Serial (115200 baud) de debug / du phong khi mat Wi-Fi.
 *
 *  SO DO CAM DAY RC522 -> ESP32 (CHUAN VSPI DANG HOAT DONG):
 *   - 3.3V -> 3V3   (BAT BUOC 3V3, KHONG CAM 5V/VIN)
 *   - GND  -> GND
 *   - SDA  -> GPIO 5  (D5 / SS)
 *   - SCK  -> GPIO 18 (D18)
 *   - MOSI -> GPIO 23 (D23)
 *   - MISO -> GPIO 19 (D19)
 *   - RST  -> GPIO 22 (D22)
 *   - IRQ  -> De trong
 * ==============================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <SPI.h>
#include <MFRC522.h>

// ==============================================================================
// 1. CAU HINH WIFI, MQTT (LAN PI) & WEB HTTPS (INTERNET)
// ==============================================================================
const char* DEVICE_ID           = "RFID_GATE_01";
const char* WIFI_SSID           = "Minh Hien";     // <-- Ten WiFi cua ban
const char* WIFI_PASSWORD       = "Khongbiet";     // <-- Mat khau WiFi cua ban

// IP mang LAN cua Raspberry Pi dang chay Tap Take Go Server (cong 1883)
// (Chu y: 192.168.1.184 la IP Raspberry Pi; KHONG dung IP Laptop neu Web chay tren Pi)
const char* MQTT_SERVER         = "192.168.1.184";
const char* MQTT_MDNS_HOST      = "taptakego";     // Tu dong do taptakego.local neu IP Pi doi
const int   MQTT_PORT           = 1883;

// Link Web Tap Take Go cong khai (du phong tu dong khi dung Wi-Fi khac / 4G Hotspot)
const char* WEB_SERVER_URL      = "https://taptakego.tail9f43b5.ts.net";
// Dien giong o "Device API Key" trong Web Admin -> Cai dat neu muon quet the qua mang khac/4G.
// (Neu dung cung Wi-Fi voi Raspberry Pi qua MQTT 192.168.1.184 thi co the de trong "")
const char* DEVICE_API_KEY      = "";

const char* MQTT_RFID_TOPIC     = "store/gate/rfid";
const char* MQTT_STATUS_TOPIC   = "store/gate/status";
const char* MQTT_FEEDBACK_TOPIC = "store/gate/feedback";
const char* MQTT_EXIT_TOPIC     = "store/gate/exit";

// ==============================================================================
// 2. CAU HINH CHAN RC522 (VSPI) & LED BAO TRANG THAI
// ==============================================================================
#define SS_PIN   5
#define SCK_PIN  18
#define MOSI_PIN 23
#define MISO_PIN 19
#define RST_PIN  22
#define LED_PIN  2   // LED xanh co san tren board ESP32 DevKit

const unsigned long SCAN_COOLDOWN_MS    = 3000UL;  // 3 giay chong quet trung lap
const unsigned long HEARTBEAT_INTERVAL  = 15000UL; // Gui trang thai online moi 15 giay
const byte MAX_RECENT_UIDS = 64;

MFRC522 rfid(SS_PIN, RST_PIN);
Preferences prefs;
WiFiClient espClient;
PubSubClient mqttClient(espClient);

struct RecentScan {
  String uid;
  unsigned long timestamp;
  bool used;
};
RecentScan recent[MAX_RECENT_UIDS];

bool ready = false;
bool useSoftSpi = false;
byte chipVersion = 0;
unsigned long lastRetryMs = 0;
unsigned long lastMqttRetryMs = 0;
unsigned long lastHeartbeatMs = 0;
unsigned long lastHttpHeartbeatMs = 0;
unsigned long lastWifiLogMs = 0;
unsigned long lastCloudLookupMs = 0;
bool wifiWasConnected = false;
bool mdnsStarted = false;
int mqttFailCount = 0;
String activeMqttHost = "";

// ==============================================================================
// 3. LED BAO HIEU NHANH (KHONG LAM TRE QUET THE)
// ==============================================================================
void blinkLed(int times, int onMs = 90, int offMs = 70) {
  for (int i = 0; i < times; i++) {
    digitalWrite(LED_PIN, HIGH);
    delay(onMs);
    digitalWrite(LED_PIN, LOW);
    if (i + 1 < times) delay(offMs);
  }
}

void handleFeedbackMessage(const String &msg) {
  // Nhay LED bao ket qua tu Server:
  // - The hop le (ENTRY / EXIT / EXIT_CHECKOUT): nhay 1 lan dai
  // - The chua dang ky (UNREGISTERED): nhay nhanh 3 lan
  if (msg.indexOf("\"UNREGISTERED\"") >= 0 || msg.indexOf("\"unregistered\":true") >= 0 || msg.indexOf("\"ok\":false") >= 0) {
    blinkLed(3, 60, 60);
  } else if (msg.indexOf("\"ENTRY\"") >= 0 || msg.indexOf("\"EXIT\"") >= 0 || msg.indexOf("\"EXIT_CHECKOUT\"") >= 0 || msg.indexOf("\"ok\":true") >= 0) {
    blinkLed(1, 220, 0);
  }
}

// ==============================================================================
// 4. BIT-BANG SOFTWARE SPI (~200 kHz) DU PHONG KHI DAY CAM BI NHIEU
// ==============================================================================
static inline byte softSpiTransfer(byte data) {
  byte rx = 0;
  for (int i = 7; i >= 0; i--) {
    digitalWrite(MOSI_PIN, (data & (1 << i)) ? HIGH : LOW);
    delayMicroseconds(2);
    digitalWrite(SCK_PIN, HIGH);
    delayMicroseconds(2);
    if (digitalRead(MISO_PIN)) rx |= (1 << i);
    digitalWrite(SCK_PIN, LOW);
    delayMicroseconds(1);
  }
  return rx;
}

byte softReadReg(byte reg) {
  digitalWrite(SS_PIN, LOW);
  softSpiTransfer(0x80 | (reg & 0x7E));
  byte val = softSpiTransfer(0x00);
  digitalWrite(SS_PIN, HIGH);
  return val;
}

void softWriteReg(byte reg, byte val) {
  digitalWrite(SS_PIN, LOW);
  softSpiTransfer(reg & 0x7E);
  softSpiTransfer(val);
  digitalWrite(SS_PIN, HIGH);
}

void softSetBitMask(byte reg, byte mask) {
  softWriteReg(reg, softReadReg(reg) | mask);
}

void softClearBitMask(byte reg, byte mask) {
  softWriteReg(reg, softReadReg(reg) & (~mask));
}

bool verifySoftChip() {
  byte v1 = softReadReg(MFRC522::VersionReg);
  byte v2 = softReadReg(MFRC522::VersionReg);
  if (v1 == 0x00 || v1 == 0xFF || v1 != v2) return false;

  // Kiem tra FIFO thuc te: chong nhieu chan MISO tha noi (khong cam module)
  softWriteReg(MFRC522::CommandReg, MFRC522::PCD_Idle);
  softWriteReg(MFRC522::FIFOLevelReg, 0x80);
  softWriteReg(MFRC522::FIFODataReg, 0xAA);
  softWriteReg(MFRC522::FIFODataReg, 0x55);
  if (softReadReg(MFRC522::FIFOLevelReg) != 2) return false;
  byte b1 = softReadReg(MFRC522::FIFODataReg);
  byte b2 = softReadReg(MFRC522::FIFODataReg);
  if (b1 != 0xAA || b2 != 0x55) return false;
  if (softReadReg(MFRC522::FIFOLevelReg) != 0) return false;
  return true;
}

bool softPcdInit(byte &verOut) {
  pinMode(SCK_PIN, OUTPUT);
  pinMode(MOSI_PIN, OUTPUT);
  pinMode(MISO_PIN, INPUT_PULLDOWN);
  pinMode(SS_PIN, OUTPUT);
  digitalWrite(SCK_PIN, LOW);
  digitalWrite(SS_PIN, HIGH);

  softWriteReg(MFRC522::CommandReg, MFRC522::PCD_SoftReset);
  delay(50);
  verOut = softReadReg(MFRC522::VersionReg);
  if (!verifySoftChip()) return false;

  softWriteReg(MFRC522::TxModeReg, 0x00);
  softWriteReg(MFRC522::RxModeReg, 0x00);
  softWriteReg(MFRC522::ModWidthReg, 0x26);
  softWriteReg(MFRC522::TModeReg, 0x80);
  softWriteReg(MFRC522::TPrescalerReg, 0xA9);
  softWriteReg(MFRC522::TReloadRegH, 0x03);
  softWriteReg(MFRC522::TReloadRegL, 0xE8);
  softWriteReg(MFRC522::TxASKReg, 0x40);
  softWriteReg(MFRC522::ModeReg, 0x3D);
  softWriteReg(MFRC522::RFCfgReg, 0x70); // Max antenna gain
  softSetBitMask(MFRC522::TxControlReg, 0x03);
  chipVersion = verOut;
  return true;
}

bool softTransceive(byte *sendData, byte sendLen, byte *backData, byte *backLen, byte validBits = 0) {
  softWriteReg(MFRC522::CommandReg, MFRC522::PCD_Idle);
  softWriteReg(MFRC522::ComIrqReg, 0x7F);
  softWriteReg(MFRC522::FIFOLevelReg, 0x80);
  for (byte i = 0; i < sendLen; i++) {
    softWriteReg(MFRC522::FIFODataReg, sendData[i]);
  }
  softWriteReg(MFRC522::BitFramingReg, validBits & 0x07);
  softWriteReg(MFRC522::CommandReg, MFRC522::PCD_Transceive);
  softSetBitMask(MFRC522::BitFramingReg, 0x80);

  unsigned long t0 = millis();
  while (millis() - t0 < 40) {
    byte n = softReadReg(MFRC522::ComIrqReg);
    if (n & 0x30) break;
    if (n & 0x01) return false;
  }
  softClearBitMask(MFRC522::BitFramingReg, 0x80);
  byte err = softReadReg(MFRC522::ErrorReg);
  if (err & 0x13) return false;

  byte len = softReadReg(MFRC522::FIFOLevelReg);
  if (len == 0 || len > *backLen) return false;
  for (byte i = 0; i < len; i++) {
    backData[i] = softReadReg(MFRC522::FIFODataReg);
  }
  *backLen = len;
  return true;
}

bool softReadUid(String &uidOut) {
  byte reqa = 0x26;
  byte atqa[4] = {0};
  byte atqaLen = sizeof(atqa);
  softClearBitMask(MFRC522::CollReg, 0x80);
  if (!softTransceive(&reqa, 1, atqa, &atqaLen, 7) || atqaLen != 2) {
    return false;
  }

  byte antiCol[2] = {0x93, 0x20};
  byte resp[10] = {0};
  byte respLen = sizeof(resp);
  if (!softTransceive(antiCol, 2, resp, &respLen, 0) || respLen < 5) {
    return false;
  }

  byte bcc = resp[0] ^ resp[1] ^ resp[2] ^ resp[3];
  if (bcc != resp[4]) return false;

  // Halt PICC
  byte haltCmd[4] = {0x50, 0x00, 0x57, 0xCD};
  byte dummy[4] = {0};
  byte dummyLen = sizeof(dummy);
  softTransceive(haltCmd, 4, dummy, &dummyLen, 0);

  uidOut = "";
  for (byte i = 0; i < 4; i++) {
    if (i > 0) uidOut += ' ';
    if (resp[i] < 0x10) uidOut += '0';
    uidOut += String(resp[i], HEX);
  }
  uidOut.toUpperCase();
  return true;
}

// ==============================================================================
// 5. KHOI TAO RC522 (HARDWARE SPI -> TU DONG FALLBACK SOFTWARE SPI)
// ==============================================================================
void hardResetRc522() {
  pinMode(SS_PIN, OUTPUT);
  digitalWrite(SS_PIN, HIGH);
  pinMode(RST_PIN, OUTPUT);
  digitalWrite(RST_PIN, LOW);
  delay(30);
  digitalWrite(RST_PIN, HIGH);
  delay(60);
}

bool verifyHwChip() {
  byte v1 = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  byte v2 = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  if (v1 == 0x00 || v1 == 0xFF || v1 != v2) return false;

  rfid.PCD_WriteRegister(MFRC522::CommandReg, MFRC522::PCD_Idle);
  rfid.PCD_WriteRegister(MFRC522::FIFOLevelReg, 0x80);
  rfid.PCD_WriteRegister(MFRC522::FIFODataReg, 0xAA);
  rfid.PCD_WriteRegister(MFRC522::FIFODataReg, 0x55);
  if (rfid.PCD_ReadRegister(MFRC522::FIFOLevelReg) != 2) return false;
  byte b1 = rfid.PCD_ReadRegister(MFRC522::FIFODataReg);
  byte b2 = rfid.PCD_ReadRegister(MFRC522::FIFODataReg);
  if (b1 != 0xAA || b2 != 0x55) return false;
  if (rfid.PCD_ReadRegister(MFRC522::FIFOLevelReg) != 0) return false;
  return true;
}

bool initRc522() {
  hardResetRc522();

  // 1) Thu Hardware SPI voi SS = -1 de tranh xung dot ESP32 Core 3.x
  SPI.end();
  SPI.begin(SCK_PIN, MISO_PIN, MOSI_PIN, -1);
  rfid.PCD_Init(SS_PIN, RST_PIN);
  delay(20);
  byte hwVer = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  if (verifyHwChip()) {
    rfid.PCD_SetAntennaGain(MFRC522::RxGain_max);
    useSoftSpi = false;
    chipVersion = hwVer;
    ready = true;
    Serial.printf("{\"status\":\"RFID_READY\",\"mode\":\"HW_SPI\",\"version\":\"0x%02X\"}\n", chipVersion);
    return true;
  }

  // 2) Fallback sang Software SPI cham & on dinh neu day cam bi nhieu
  SPI.end();
  hardResetRc522();
  byte swVer = 0;
  if (softPcdInit(swVer)) {
    useSoftSpi = true;
    ready = true;
    Serial.printf("{\"status\":\"RFID_READY\",\"mode\":\"SW_SPI\",\"version\":\"0x%02X\"}\n", chipVersion);
    return true;
  }

  ready = false;
  Serial.printf(
    "{\"error\":\"RFID_CONNECTION_ERROR\",\"hw_ver\":\"0x%02X\",\"sw_ver\":\"0x%02X\",\"pins\":\"3V3,GND,SDA%d,SCK%d,MOSI%d,MISO%d,RST%d\"}\n",
    hwVer, swVer, SS_PIN, SCK_PIN, MOSI_PIN, MISO_PIN, RST_PIN
  );
  return false;
}

// ==============================================================================
// 6. WIFI + MQTT (LAN PI) + HTTPS FALLBACK (INTERNET / 4G HOTSPOT)
// ==============================================================================
String buildStatusJson(bool isOnline, const char* transportMode) {
  char payload[260];
  String ipStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("0.0.0.0");
  const char* spiMode = ready ? (useSoftSpi ? "SW_SPI" : "HW_SPI") : "DISCONNECTED";
  snprintf(
    payload,
    sizeof(payload),
    "{\"device_id\":\"%s\",\"online\":%s,\"rfid_ready\":%s,\"mode\":\"%s_%s\",\"version\":\"0x%02X\",\"ip\":\"%s\",\"rssi\":%ld}",
    DEVICE_ID,
    isOnline ? "true" : "false",
    ready ? "true" : "false",
    transportMode,
    spiMode,
    chipVersion,
    ipStr.c_str(),
    (long)WiFi.RSSI()
  );
  return String(payload);
}

void publishStatus(bool isOnline = true) {
  if (!mqttClient.connected()) return;
  String payload = buildStatusJson(isOnline, "MQTT");
  mqttClient.publish(MQTT_STATUS_TOPIC, payload.c_str());
  lastHeartbeatMs = millis();
}

bool sendHttpsPost(const String &endpointPath, const String &jsonBody, String &responseOut) {
  if (WiFi.status() != WL_CONNECTED) return false;
  if (!WEB_SERVER_URL || strlen(WEB_SERVER_URL) < 8) return false;

  WiFiClientSecure secureClient;
  secureClient.setInsecure();

  HTTPClient http;
  String url = String(WEB_SERVER_URL) + endpointPath;
  if (!http.begin(secureClient, url)) {
    return false;
  }
  http.setTimeout(4500);
  http.addHeader("Content-Type", "application/json");
  if (DEVICE_API_KEY && strlen(DEVICE_API_KEY) > 0) {
    http.addHeader("X-Device-Key", DEVICE_API_KEY);
  }

  int code = http.POST(jsonBody);
  if (code > 0) {
    responseOut = http.getString();
    Serial.printf(">> [HTTPS %s] HTTP %d -> %s\n", endpointPath.c_str(), code, responseOut.c_str());
  } else {
    Serial.printf("!! [HTTPS %s] Loi ket noi (%d): %s\n", endpointPath.c_str(), code, http.errorToString(code).c_str());
  }
  http.end();
  return (code >= 200 && code < 500 && code != 401 && code != 403);
}

void publishHttpsHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (!DEVICE_API_KEY || strlen(DEVICE_API_KEY) == 0) return;
  String resp = "";
  String payload = buildStatusJson(true, "HTTPS");
  sendHttpsPost("/api/gate/reader-status", payload, resp);
  lastHttpHeartbeatMs = millis();
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String msg;
  msg.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    msg += (char)payload[i];
  }
  Serial.printf("<< [MQTT IN %s] %s\n", topic, msg.c_str());
  if (String(topic) == MQTT_EXIT_TOPIC && msg.indexOf("\"OPEN\"") >= 0) {
    Serial.println(">> [CONG RA] DA THANH TOAN THANH CONG -> MO CONG RA!");
    blinkLed(2, 350, 120);
    return;
  }
  handleFeedbackMessage(msg);
}

void setupWiFi() {
  Serial.printf("[WiFi] Dang ket noi toi: %s ...\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

bool isValidIpv4Str(const String &ip) {
  IPAddress parsed;
  if (!parsed.fromString(ip)) return false;
  if (parsed[0] == 0 || parsed[0] == 127 || parsed[0] == 255) return false;
  return true;
}

bool fetchPiLanIpFromHealth(String &outIp) {
  if (WiFi.status() != WL_CONNECTED) return false;
  if (!WEB_SERVER_URL || strlen(WEB_SERVER_URL) < 8) return false;
  WiFiClientSecure secureClient;
  secureClient.setInsecure();
  HTTPClient http;
  String url = String(WEB_SERVER_URL) + "/api/health";
  if (!http.begin(secureClient, url)) return false;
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
  // 1) Lan dau: thu IP thanh cong gan nhat luu trong Flash (hoac MQTT_SERVER)
  if (mqttFailCount == 0) {
    if (!isValidIpv4Str(activeMqttHost)) activeMqttHost = String(MQTT_SERVER);
    mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
    return;
  }

  // 2) Thu do tim taptakego.local qua mDNS trong mang LAN / 4G Hotspot
  if (mdnsStarted && MQTT_MDNS_HOST && strlen(MQTT_MDNS_HOST) > 0) {
    IPAddress mdnsIp = MDNS.queryHost(MQTT_MDNS_HOST, 900);
    if (mdnsIp[0] != 0 && mdnsIp[0] != 255) {
      activeMqttHost = mdnsIp.toString();
      Serial.printf("[mDNS] Tim thay %s.local tai IP: %s\n", MQTT_MDNS_HOST, activeMqttHost.c_str());
      mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
      return;
    }
  }

  // 3) Neu dien thoai 4G chan mDNS: hoi truc tiep Pi qua HTTPS /api/health (toi da moi 10s khi offline)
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

  if (mqttFailCount % 4 == 3) {
    activeMqttHost = String(MQTT_SERVER);
  }
  mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
}

void ensureWiFiAndMQTT() {
  unsigned long now = millis();

  if (WiFi.status() != WL_CONNECTED) {
    if (wifiWasConnected) {
      wifiWasConnected = false;
      Serial.println("[WiFi] Mat ket noi! Dang tu dong ket noi lai...");
    }
    if (now - lastWifiLogMs >= 5000UL) {
      lastWifiLogMs = now;
      Serial.printf("[WiFi] Dang cho ket noi toi %s...\n", WIFI_SSID);
    }
    return;
  }

  if (!wifiWasConnected) {
    wifiWasConnected = true;
    mqttFailCount = 0;
    Serial.printf("[WiFi] Da ket noi! IP ESP32 RFID: %s (RSSI: %ld dBm)\n",
                  WiFi.localIP().toString().c_str(), (long)WiFi.RSSI());
    if (!mdnsStarted) {
      mdnsStarted = MDNS.begin("ttg-rfid-gate");
    }
  }

  if (mqttClient.connected()) {
    mqttClient.loop();
    if (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL) {
      publishStatus(true);
    }
    return;
  }

  // Neu LAN MQTT chua noi duoc, van giu heartbeat qua HTTPS (khi co DEVICE_API_KEY)
  if (mqttFailCount >= 2 && (now - lastHttpHeartbeatMs >= HEARTBEAT_INTERVAL)) {
    publishHttpsHeartbeat();
  }

  // Tang chu ky thu lai MQTT khi o mang ngoai de khong gay lag vong lap quet the
  unsigned long retryInterval = (mqttFailCount >= 3) ? 10000UL : 3000UL;
  if (now - lastMqttRetryMs < retryInterval) return;
  lastMqttRetryMs = now;

  resolveMqttHost();

  String clientId = String("TTG_RFID_") + DEVICE_ID + "_" + String(random(0xffff), HEX);
  char willPayload[96];
  snprintf(willPayload, sizeof(willPayload), "{\"device_id\":\"%s\",\"online\":false}", DEVICE_ID);

  Serial.printf("[MQTT] Dang ket noi Broker %s:%d ...\n", activeMqttHost.c_str(), MQTT_PORT);
  if (mqttClient.connect(clientId.c_str(), MQTT_STATUS_TOPIC, 0, false, willPayload)) {
    mqttFailCount = 0;
    if (isValidIpv4Str(activeMqttHost) && prefs.getString("mqtt_ip", "") != activeMqttHost) {
      prefs.putString("mqtt_ip", activeMqttHost);
    }
    Serial.printf("[MQTT] Da ket noi thanh cong %s:%d! San sang gui the RFID khong day len Web.\n",
                  activeMqttHost.c_str(), MQTT_PORT);
    mqttClient.subscribe(MQTT_FEEDBACK_TOPIC);
    mqttClient.subscribe(MQTT_EXIT_TOPIC);
    publishStatus(true);
    blinkLed(2, 70, 70);
  } else {
    mqttFailCount++;
    Serial.printf("[MQTT] Chua noi duoc %s:%d (rc=%d). ", activeMqttHost.c_str(), MQTT_PORT, mqttClient.state());
    if (DEVICE_API_KEY && strlen(DEVICE_API_KEY) > 0) {
      Serial.println("Se tu dong gui the qua Web HTTPS!");
    } else {
      Serial.println("Kiem tra IP Raspberry Pi (192.168.1.184) cung mang Wi-Fi.");
    }
  }
}

// ==============================================================================
// 7. CHONG QUET TRUNG LAP & DINH DANG MA UID
// ==============================================================================
bool acceptUID(const String &uid) {
  const unsigned long now = millis();
  int freeSlot = -1;
  for (int i = 0; i < MAX_RECENT_UIDS; ++i) {
    if (recent[i].used && recent[i].uid == uid) {
      if ((unsigned long)(now - recent[i].timestamp) < SCAN_COOLDOWN_MS) return false;
      recent[i].timestamp = now;
      return true;
    }
    if (!recent[i].used || (unsigned long)(now - recent[i].timestamp) >= SCAN_COOLDOWN_MS) {
      if (freeSlot < 0) freeSlot = i;
    }
  }
  if (freeSlot < 0) return false;
  recent[freeSlot].uid = uid;
  recent[freeSlot].timestamp = now;
  recent[freeSlot].used = true;
  return true;
}

String formatHwUID() {
  String s = "";
  for (byte i = 0; i < rfid.uid.size; i++) {
    if (i > 0) s += ' ';
    if (rfid.uid.uidByte[i] < 0x10) s += '0';
    s += String(rfid.uid.uidByte[i], HEX);
  }
  s.toUpperCase();
  return s;
}

// ==============================================================================
// 8. SETUP & LOOP
// ==============================================================================
void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  delay(800);

  Serial.println("\n========================================================");
  Serial.printf("  TAP TAKE GO - ESP32 RFID GATE (VSPI + WIFI): %s\n", DEVICE_ID);
  Serial.printf("  RC522 Pins: SDA=%d SCK=%d MOSI=%d MISO=%d RST=%d (3V3)\n",
                SS_PIN, SCK_PIN, MOSI_PIN, MISO_PIN, RST_PIN);
  Serial.printf("  MQTT LAN: %s:%d | Web HTTPS: %s\n", MQTT_SERVER, MQTT_PORT, WEB_SERVER_URL);
  Serial.println("========================================================");

  initRc522();
  lastRetryMs = millis();

  prefs.begin("ttg_rfid", false);
  setupWiFi();
  activeMqttHost = prefs.getString("mqtt_ip", MQTT_SERVER);
  if (!isValidIpv4Str(activeMqttHost)) activeMqttHost = String(MQTT_SERVER);
  mqttClient.setServer(activeMqttHost.c_str(), MQTT_PORT);
  mqttClient.setCallback(mqttCallback);
  mqttClient.setBufferSize(512);
  mqttClient.setSocketTimeout(3); // Don vi giay trong PubSubClient (tranh loi 1ms tren ESP32 Core 3.x)
  mqttClient.setKeepAlive(20);
}

void loop() {
  // 1. Duy tri WiFi & MQTT lien tuc (khong chan viec quet the)
  ensureWiFiAndMQTT();

  // 2. Tu dong thu ket noi lai RC522 moi 3 giay neu long day
  if (!ready) {
    if (millis() - lastRetryMs >= 3000UL) {
      lastRetryMs = millis();
      if (initRc522()) {
        publishStatus(true);
      }
    }
    delay(40);
    return;
  }

  // 3. Doc the RFID
  String uid = "";
  bool gotCard = false;

  if (!useSoftSpi) {
    if (rfid.PICC_IsNewCardPresent() && rfid.PICC_ReadCardSerial()) {
      uid = formatHwUID();
      rfid.PICC_HaltA();
      rfid.PCD_StopCrypto1();
      gotCard = (uid.length() > 0);
    }
  } else {
    gotCard = softReadUid(uid);
    delay(30);
  }

  if (!gotCard || !acceptUID(uid)) return;

  // 4. Gui ma the len Web (Uu tien 1: MQTT LAN -> Uu tien 2: HTTPS Internet -> Du phong: USB Serial)
  String ipStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("");

  if (mqttClient.connected()) {
    char mqttPayload[200];
    snprintf(
      mqttPayload,
      sizeof(mqttPayload),
      "{\"uid\":\"%s\",\"device_id\":\"%s\",\"reader_id\":\"%s\",\"ip\":\"%s\",\"event\":\"SCAN_OK\"}",
      uid.c_str(),
      DEVICE_ID,
      DEVICE_ID,
      ipStr.c_str()
    );
    mqttClient.publish(MQTT_RFID_TOPIC, mqttPayload);
    Serial.print(">> [MQTT OUT] ");
    Serial.println(mqttPayload);
    blinkLed(1, 80, 0);
    return;
  }

  char httpPayload[240];
  snprintf(
    httpPayload,
    sizeof(httpPayload),
    "{\"uid\":\"%s\",\"device_id\":\"%s\",\"reader_id\":\"%s\",\"source\":\"WIFI_HTTP\",\"mode\":\"HTTPS\",\"ip\":\"%s\",\"event\":\"SCAN_OK\"}",
    uid.c_str(),
    DEVICE_ID,
    DEVICE_ID,
    ipStr.c_str()
  );

  if (WiFi.status() == WL_CONNECTED) {
    String resp = "";
    if (sendHttpsPost("/api/gate/scan", String(httpPayload), resp)) {
      handleFeedbackMessage(resp);
      return;
    }
  }

  // Fallback USB Serial neu chua noi duoc mang
  Serial.println(httpPayload);
  blinkLed(2, 40, 40);
}
