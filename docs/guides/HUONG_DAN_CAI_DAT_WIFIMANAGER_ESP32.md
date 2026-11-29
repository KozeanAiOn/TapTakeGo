# HƯỚNG DẪN CẤU HÌNH WIFI TỰ ĐỘNG CHO CÂN ESP32 (WIFIMANAGER)

> **Giải pháp tối ưu khi di chuyển nhiều nơi:** Bạn không cần phải mở máy tính nạp lại code mỗi lần đổi mạng Wi-Fi (quán cafe, trường học, hội thảo, nhà riêng...). ESP32 sẽ tự phát Wi-Fi để bạn dùng điện thoại cài đặt Wi-Fi và IP máy tính trong 30 giây!

---

## 1. Cài đặt thư viện trên Arduino IDE (Chỉ làm 1 lần duy nhất)

Trước khi nạp firmware mới vào ESP32, hãy đảm bảo bạn đã cài thư viện **WiFiManager**:

1. Mở **Arduino IDE**.
2. Vào **Tools** $\rightarrow$ **Manage Libraries...** (hoặc phím tắt `Ctrl + Shift + I`).
3. Trong ô tìm kiếm, gõ: `WiFiManager`
4. Tìm thư viện có tên **WiFiManager** của tác giả **tzapu** $\rightarrow$ Bấm **Install**.
*(Các thư viện khác của cân như `PubSubClient`, `HX711`, `U8g2` vẫn giữ nguyên như cũ).*

---

## 2. Nạp Firmware vào ESP32

1. Mở file firmware:
   `firmware/ESP32_Loadcell_MQTT_v2/ESP32_Loadcell_MQTT_v2.ino`
2. Chọn đúng Board: **ESP32 Dev Module** (hoặc board ESP32 bạn đang dùng).
3. Chọn đúng cổng COM và bấm nút **Upload** (Mũi tên sang phải).

---

## 3. Cách sử dụng khi mang cân đến địa điểm mới

### Trường hợp 1: Tự động phát Wi-Fi khi không có mạng quen thuộc
Khi bạn bật nguồn cân ở một nơi mới (hoặc Wi-Fi cũ bị tắt), ESP32 không tìm thấy mạng cũ sẽ **tự động chuyển sang chế độ cấu hình**.
Màn hình OLED trên cân sẽ hiển thị:
```text
+----------------------+
|   [ CAI DAT WIFI ]   |
|----------------------|
| Ket noi WiFi:        |
| TTG_Scale_KH1_1      |
| IP: 192.168.4.1      |
| (Pass: 12345678)     |
+----------------------+
```

### Trường hợp 2: Chủ động đổi mạng Wi-Fi bất kỳ lúc nào
Nếu cân đang kết nối mạng cũ mà bạn muốn đổi sang mạng mới hoặc đổi IP máy tính:
- **Nhấn và GIỮ NÚT D5 TRONG 3 GIÂY.**
- Cân sẽ phát tiếng báo trên Serial và màn hình OLED lập tức chuyển sang chế độ Cài Đặt WiFi.

---

## 4. Các bước cài đặt trên Điện thoại / Laptop (30 Giây)

1. **Kết nối Wi-Fi của Cân:**
   - Dùng điện thoại (hoặc laptop), vào phần cài đặt Wi-Fi.
   - Tìm và bấm kết nối vào mạng có tên: `TTG_Scale_<Mã_Kệ>` (Ví dụ: `TTG_Scale_KH1_1`).
   - Mật khẩu Wi-Fi mặc định: **`12345678`**

2. **Mở trang cấu hình:**
   - Hầu hết điện thoại (iPhone, Android) sẽ tự động hiện thông báo pop-up đăng nhập vào mạng. Bạn chỉ cần bấm vào thông báo.
   - Nếu không tự mở, hãy mở trình duyệt Chrome/Safari và truy cập địa chỉ IP: **`192.168.4.1`**

3. **Nhập thông tin mạng:**
   - Bấm vào mục **Configure WiFi**.
   - Chọn tên mạng Wi-Fi tại nơi bạn đang đứng và nhập **Mật khẩu Wi-Fi**.
   - Tại ô **IP May Tinh Server (MQTT Broker)**: Nhập địa chỉ IP của máy tính đang chạy phần mềm Tap Take Go.
     *(Để xem IP máy tính: Mở CMD gõ `ipconfig` xem dòng `IPv4 Address`, ví dụ `192.168.1.15` hoặc `192.168.137.1` nếu dùng Hotspot).*
   - Tại ô **Ma Vi Tri Can (Slot ID)**: Nhập mã vị trí kệ (mặc định là `KH1_1`).

4. **Lưu lại:**
   - Bấm **Save**.
   - ESP32 sẽ tự động lưu tất cả thông tin vào bộ nhớ Flash vĩnh viễn (kể cả khi bạn rút điện ra cắm lại vẫn nhớ).
   - ESP32 sẽ tự khởi động lại, kết nối vào Wi-Fi mới và tự kết nối trực tiếp đến phần mềm Tap Take Go trên máy tính!

---

## 5. Bảng tóm tắt chức năng 2 Nút Bấm Phần Cứng

| Nút bấm | Thao tác | Chức năng |
| :--- | :--- | :--- |
| **Nút D4** (GPIO 4) | Nhấn 1 lần | **Lưu khối lượng mẫu (Unit Weight)** cho sản phẩm đang đặt trên cân. |
| **Nút D5** (GPIO 5) | **Nhấn nhanh** (< 3s) | **Chuyển đổi màn hình OLED**:<br>• Màn hình 1: Khối lượng tổng (g)<br>• Màn hình 2: Số lượng món (PCS) & Cảnh báo lệch khối lượng. |
| **Nút D5** (GPIO 5) | **Nhấn giữ 3 giây** | **Kích hoạt chế độ Cài Đặt WiFi (WiFiManager Portal)** để đổi Wi-Fi và IP máy tính. |
