// TAP GATE - ESP32 Dev Module + RC522 -> USB Serial JSON
// Pin mapping THUC TE cua ban: SDA22 SCK19 MOSI23 MISO25 RST21
// Gia dinh RC522 RST noi GPIO21, RC522 nguon 3V3 (KHONG 5V)
#include <SPI.h>
#include <MFRC522.h>
#define SS_PIN 22
#define SCK_PIN 19
#define MOSI_PIN 23
#define MISO_PIN 25
#define RST_PIN 21
MFRC522 rfid(SS_PIN, RST_PIN);
const char *uids[]={"4F BC 4B 41","A8 7C 78 41","48 75 4B 41","4E 88 78 41","9A 8A 77 41"};
const char *ids[]={"C001","C002","C003","C004","C005"};
const unsigned long SCAN_COOLDOWN_MS = 30000UL;
// Save recent scan timestamps separately for each UID (including unknown cards).
// 64 entries are sufficient for the five test cards and normal demo traffic.
// If all slots are occupied by UIDs scanned in the last 30 seconds, reject a new scan
// rather than evicting an active cooldown and accidentally allowing repeat scans.
const byte MAX_RECENT_UIDS = 64;
struct RecentScan { String uid; unsigned long timestamp; bool used; };
RecentScan recent[MAX_RECENT_UIDS];
bool ready = false;

bool acceptUID(const String& uid) {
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
String getUID(){String s="";for(byte i=0;i<rfid.uid.size;i++){if(i)s+=' ';if(rfid.uid.uidByte[i]<16)s+='0';s+=String(rfid.uid.uidByte[i],HEX);}s.toUpperCase();return s;}
void setup(){Serial.begin(115200);delay(400);SPI.begin(SCK_PIN,MISO_PIN,MOSI_PIN,SS_PIN);rfid.PCD_Init();delay(100);byte v=rfid.PCD_ReadRegister(MFRC522::VersionReg);ready=(v!=0x00&&v!=0xFF);if(!ready)Serial.println("{\"error\":\"RFID_CONNECTION_ERROR\"}");}
void loop(){
  if (!ready) return;
  // Read every presented card; only skip if THAT SAME UID was scanned < 30 seconds ago.
  // Different cards can pass one after another immediately.
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  String uid=getUID();
  rfid.PICC_HaltA();rfid.PCD_StopCrypto1();
  if (!acceptUID(uid)) return;
  int idx=-1;for(int i=0;i<5;i++)if(uid==uids[i]){idx=i;break;}
  String out="{\"uid\":\""+uid+"\",\"reader_id\":\"ENTRANCE_01\",\"event\":\""+String(idx>=0?"ACCESS_GRANTED":"ACCESS_DENIED")+"\",\"customer_id\":";
  if(idx>=0)out+="\""+String(ids[idx])+"\"";else out+="null";
  out+="}";Serial.println(out);
}
