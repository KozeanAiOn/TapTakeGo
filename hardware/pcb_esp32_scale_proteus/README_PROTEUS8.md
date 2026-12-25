# Mạch In PCB Cân Thông Minh ESP32 30 Chân (Proteus 8 & In Mạch Thủ Công)

Mạch được thiết kế chuẩn kích thước **1:1** cho **DOIT ESP32 DEVKIT V1 (30 chân, khoảng cách 2 hàng rào = 25.40 mm / 1.0 inch)** khớp 100% với firmware `ESP32_Loadcell_MQTT_v1.ino`.

## Danh sách file trong thư mục
- `TTG_Scale_Gerber_Proteus8.zip` *(gồm `BottomCopper.gbr`, `TopSilkscreen.gbr`, `BoardOutline.gbr`, `Drill.xln`)*: Mở trực tiếp trong **Proteus 8** hoặc gửi đặt gia công PCB (JLCPCB / PCBWay).
- `TTG_Scale_Proteus8.dxf`: File AutoCAD R12 DXF chuẩn milimet để nhập trực tiếp vào **Proteus 8 PCB Layout (ARES)**.
- `TTG_Scale_InMach_BottomCopper_Mirror_A4_1to1.pdf`: Bản in mặt đồng dưới **đã lật gương đúng tỷ lệ 1:1 trên khổ A4** (có sẵn 2 bản dự phòng + thước đo chuẩn `50.0 mm` để kiểm tra trước khi ủi mạch / phủ cảm quang).
- `TTG_Scale_PCB_Preview.png`: Ảnh xem trước mặt lắp linh kiện và mặt đồng dưới.

## Cách mở & in trên Proteus 8
1. **Cách nhanh nhất (Mở bằng Gerber Viewer có sẵn trong Proteus 8):**
   - Mở **Proteus 8 Professional** → chọn biểu tượng **Gerber View** (hoặc `Tools` → `Gerber View`).
   - Vào `File` → `Open Gerber` (hoặc `Import Gerber ZIP`) → chọn `TTG_Scale_Gerber_Proteus8.zip` (hoặc chọn 4 file `.gbr` + `.xln`).
   - Vào `Output` → `Print` → chọn tỷ lệ **100%**, bật **Reflection / Mirror** (nếu in trực tiếp lớp Bottom Copper để ủi mạch) rồi in ra giấy thuốc/giấy bóng.
2. **Mở vào trình vẽ mạch Proteus 8 PCB Layout (ARES) để chỉnh thêm:**
   - Tạo project mới trong Proteus 8 → mở tab **PCB Layout**.
   - Vào `File` → `Import DXF` → chọn `TTG_Scale_Proteus8.dxf` (đơn vị `mm`, tỷ lệ `1:1`) và ánh xạ `BOTTOM_COPPER` → lớp `Bottom Copper`, `BOARD_EDGE` → `Board Edge`, `TOP_SILK` → `Top Silk`.
3. **Hoặc in thẳng từ file PDF (`TTG_Scale_InMach_BottomCopper_Mirror_A4_1to1.pdf`):**
   - Mở PDF → bấm `Ctrl + P` → chọn **Actual Size / 100%** (tắt *Fit to page*). Đo lại đoạn thước `50.0 mm` in ra bằng thước kẻ thật trước khi ủi lên phíp đồng.

## Sơ đồ chân & Linh kiện cần chuẩn bị (BOM)
- **Kích thước mạch:** `80.0 mm × 64.0 mm`, mạch **1 lớp mặt đồng dưới**, đường đồng to `0.9–1.2 mm`, pad lớn `1.9–2.6 mm` rất dễ ủi và khoan tay.
- **U1:** 2 hàng rào cái `1×15 pin` (pitch `2.54 mm`, khoảng cách 2 hàng `25.40 mm`) cho **DOIT ESP32 DevKit V1 (30 chân)**.
- **J3 (HX711):** Rào cái `1×4 pin` — đúng thứ tự mạch HX711: `GND - DT (RX2/G16) - SCK (TX2/G17) - VCC (3V3)`.
- **J2 (OLED I2C):** Rào cái `1×4 pin` — thứ tự trên mạch: `GND - 3V3 - SCL (D22) - SDA (D21)`. *(Lưu ý: nếu màn hình OLED 1.3" SH1106 của bạn in ngược `VCC - GND - SCL - SDA`, chỉ cần bắt chéo 2 dây nguồn `VCC`/`GND` khi cắm dây Dupont, tuyệt đối không cắm ngược cực!)*.
- **SW1 (D4):** Nút nhấn 2 chân (hoặc 4 chân 6×6mm) nối `D4` – `GND` *(Lưu khối lượng mẫu)*.
- **SW2 (D5):** Nút nhấn 2 chân nối `D5` – `GND` *(Chuyển màn hình OLED)*.
- **C1 (`100µF / 10V–16V`) & C2 (`100nF` tụ gốm):** Lọc nhiễu nguồn `3V3` ngay sát chân HX711 giúp cân đọc ổn định, không bị reset/đơ HX711.
- **J4:** Domino 2 chân (`5.08 mm`) cấp nguồn ngoài `5V` vào `VIN` và `GND` *(không cần dùng nếu cấp nguồn qua cổng Micro-USB của ESP32)*.
- **JP1:** 1 dây đồng nối thẳng (`7.0 mm`, tận dụng chân điện trở cắt ra) hàn mặt trên để nối mass cho nút `SW2`.
