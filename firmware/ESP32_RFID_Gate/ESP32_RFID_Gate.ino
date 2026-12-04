// TAP TAKE GO - ESP32 Dev Module + RC522 -> USB Serial JSON
// Giu nguyen chan hien tai: SDA=22, SCK=19, MOSI=23, MISO=25, RST=21
// Nguon RC522 bat buoc cam 3V3 (KHONG cam 5V/VIN)

#include <Arduino.h>
#include <SPI.h>
#include <MFRC522.h>

#define SS_PIN   22
#define SCK_PIN  19
#define MOSI_PIN 4
#define MISO_PIN 25
#define RST_PIN  21

const unsigned long SCAN_COOLDOWN_MS = 3000UL; // 3 giay chong quet trung lap
const byte MAX_RECENT_UIDS = 64;

MFRC522 rfid(SS_PIN, RST_PIN);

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

// ==================== BIT-BANG SOFTWARE SPI (~200 kHz) ====================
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
  softWriteReg(MFRC522::FIFOLevelReg, 0x80); // Flush FIFO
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
  pinMode(MISO_PIN, INPUT_PULLDOWN); // Giu muc 0 khi rut day, tranh nhieu ao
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
  softSetBitMask(MFRC522::BitFramingReg, 0x80); // StartSend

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

// ==================== HARDWARE + FALLBACK INIT ====================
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
  rfid.PCD_WriteRegister(MFRC522::FIFOLevelReg, 0x80); // Flush FIFO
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
    Serial.print("{\"status\":\"RFID_READY\",\"mode\":\"HW_SPI\",\"version\":\"0x");
    Serial.print(chipVersion, HEX);
    Serial.println("\"}");
    return true;
  }

  // 2) Fallback sang Software SPI cham & on dinh neu day cam bi nhieu
  SPI.end();
  hardResetRc522();
  byte swVer = 0;
  if (softPcdInit(swVer)) {
    useSoftSpi = true;
    ready = true;
    Serial.print("{\"status\":\"RFID_READY\",\"mode\":\"SW_SPI\",\"version\":\"0x");
    Serial.print(chipVersion, HEX);
    Serial.println("\"}");
    return true;
  }

  ready = false;
  Serial.print("{\"error\":\"RFID_CONNECTION_ERROR\",\"hw_ver\":\"0x");
  Serial.print(hwVer, HEX);
  Serial.print("\",\"sw_ver\":\"0x");
  Serial.print(swVer, HEX);
  Serial.println("\",\"pins\":\"3V3,GND,SDA22,SCK19,MOSI23,MISO25,RST21\"}");
  return false;
}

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

void setup() {
  Serial.begin(115200);
  delay(1200);
  Serial.println("{\"status\":\"ESP32_BOOT\",\"baud\":115200}");
  initRc522();
  lastRetryMs = millis();
}

void loop() {
  // Tu dong thu ket noi lai moi 3 giay neu RC522 bi long day
  if (!ready) {
    if (millis() - lastRetryMs >= 3000UL) {
      lastRetryMs = millis();
      initRc522();
    }
    delay(50);
    return;
  }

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

  String out = "{\"uid\":\"" + uid + "\",\"reader_id\":\"ENTRANCE_01\",\"event\":\"SCAN_OK\"}";
  Serial.println(out);
}
