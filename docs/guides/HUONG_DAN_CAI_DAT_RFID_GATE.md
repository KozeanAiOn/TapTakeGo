# Hướng Dẫn Cài Đặt & Kết Nối Cổng Vào RFID (TAP GATE RFID)

Tài liệu hướng dẫn nạp chương trình vi điều khiển ESP32 và kết nối mô-đun đọc thẻ RFID RC522 với hệ thống cửa hàng thông minh **Tap Take Go**.

---

## 🔌 1. Sơ đồ chân cắm phần cứng (ESP32 Dev Module + RC522)

> ⚠️ **CẢNH BÁO NGUỒN ĐIỆN**: Mô-đun RFID RC522 hoạt động ở mức điện áp **3.3V**. Tuyệt đối **KHÔNG** cấp nguồn 5V vào chân VCC của RC522 để tránh làm cháy chip đọc thẻ.

| Chân trên RC522 | Chân cắm trên ESP32 | Chức năng | Ghi chú |
| :--- | :--- | :--- | :--- |
| **3.3V (VCC)** | **3V3** | Nguồn dương | Nguồn cấp 3.3V chuẩn |
| **RST** | **GPIO 21** | Reset chân ngắt | Điều khiển reset mô-đun |
| **GND** | **GND** | Nguồn âm (Mass) | Nối chung đất |
| **MISO** | **GPIO 25** | SPI MISO | Dữ liệu từ Slave về Master |
| **MOSI** | **GPIO 23** | SPI MOSI | Dữ liệu từ Master sang Slave |
| **SCK** | **GPIO 19** | SPI SCK | Xung nhịp SPI |
| **SDA (SS)** | **GPIO 22** | SPI Chip Select | Chọn chip RC522 |

---

## 💻 2. Hướng dẫn nạp Code (Firmware)

1. Mở phần mềm **Arduino IDE**.
2. Cài đặt thư viện: Vào **Library Manager** (Ctrl+Shift+I) $\rightarrow$ Tìm kiếm `MFRC522` của tác giả **GithubCommunity** và bấm **Install**.
3. Mở file mã nguồn:
   ```
   firmware/ESP32_RFID_Gate/ESP32_RFID_Gate.ino
   ```
4. Chọn Bo mạch: **Tools -> Board -> ESP32 Arduino -> ESP32 Dev Module**.
5. Cắm cáp USB nối ESP32 với máy tính, chọn đúng cổng COM trong **Tools -> Port**.
6. Bấm nút **Upload** (Mũi tên sang phải) để nạp code vào ESP32.

---

## 📡 3. Danh sách 5 thẻ RFID mẫu mặc định trong hệ thống

Hệ thống đã nạp sẵn 5 thẻ mẫu dành cho khách hàng kiểm thử:

| STT | Mã Thẻ (UID Hex) | Mã Khách Hàng | Tên Hiển Thị |
| :---: | :---: | :---: | :---: |
| 1 | `4F BC 4B 41` | `C001` | Khách hàng 001 |
| 2 | `A8 7C 78 41` | `C002` | Khách hàng 002 |
| 3 | `48 75 4B 41` | `C003` | Khách hàng 003 |
| 4 | `4E 88 78 41` | `C004` | Khách hàng 004 |
| 5 | `9A 8A 77 41` | `C005` | Khách hàng 005 |

*Thời gian chờ chống quẹt lặp (Anti-bounce cooldown): 30 giây cho cùng 1 thẻ.*

---

## 🚀 4. Kết nối trực tiếp với Web Tap Take Go

Sau khi nạp firmware, bạn có thể kết nối ngay với Web qua 2 cách:

### Cách 1: Web Serial API trực tiếp trên trình duyệt (Khuyên dùng)
1. Cắm cáp USB của ESP32 vào máy tính.
2. Mở trình duyệt Chrome/Edge truy cập: **`http://localhost:5000`**.
3. Đăng nhập quyền Admin $\rightarrow$ Vào tab **Cổng Vào RFID (RFID Gate)**.
4. Bấm nút **"Kết Nối Cổng USB RFID"** $\rightarrow$ Chọn cổng COM của ESP32 $\rightarrow$ Bấm **Connect**.
5. Quẹt thẻ thật: Trình duyệt sẽ nhận diện ngay lập tức, hiển thị trạng thái `ACCESS_GRANTED`, mở cổng và tạo giỏ hàng shopping cho khách!

### Cách 2: Giao tiếp qua MQTT không dây (Wi-Fi)
ESP32 có thể gửi bản tin MQTT lên topic `store/gate/entry` với payload:
```json
{ "rfid_card_id": "4F BC 4B 41" }
```
Máy chủ Tap Take Go sẽ tự động kích hoạt phiên mua sắm và gửi lệnh mở cổng trở lại.
