# Hướng Dẫn Cài Đặt & Chạy Lại Hệ Thống Trên Máy Tính Mới

Tài liệu hướng dẫn từng bước để tải về và khởi chạy hệ thống **Tap Take Go** khi chuyển sang một máy tính mới.

---

## 🛠️ BƯỚC 1: Cài đặt các phần mềm nền tảng bắt buộc

Trước khi chạy dự án, hãy cài đặt 3 phần mềm sau trên máy mới (nếu chưa có):

1. **Node.js (Bản LTS - Khuyên dùng v20 hoặc v22)**:
   * Tải tại: [https://nodejs.org](https://nodejs.org)
   * Cài đặt mặc định (Next -> Next -> Finish).
2. **Git**:
   * Tải tại: [https://git-scm.com](https://git-scm.com)
3. **Python (Bản 3.10 trở lên, 64-bit - Cần thiết nếu dùng Camera AI)**:
   * Tải tại: [https://www.python.org/downloads/](https://www.python.org/downloads/)
   * ⚠️ **Lưu ý quan trọng**: Khi cài Python, nhớ tích chọn ô **`Add Python to PATH`** ở màn hình đầu tiên!

---

## 📥 BƯỚC 2: Tải dự án về máy mới

Mở **Terminal / PowerShell / Command Prompt** và chạy lệnh:
```bash
git clone https://github.com/KozeanAiOn/TapTakeGo.git
cd TapTakeGo
```
*(Hoặc tải file ZIP từ GitHub về và giải nén ra thư mục bất kỳ)*

---

## ⚡ BƯỚC 3: Cài đặt tự động (Chỉ 1 Click)

Trong thư mục dự án vừa tải về:
* **Nhấp đúp chuột vào file**: **`CAI_DAT_LAN_DAU.bat`**
* File script này sẽ tự động làm hết mọi thứ:
  1. Cài đặt các thư viện Backend Server (`npm install`).
  2. Cài đặt các thư viện Frontend Client & Build giao diện Web (`npm run build`).
  3. Tự động khởi tạo môi trường Python ảo `ai/.venv` và cài đặt các thư viện AI (`YOLOv11`, `PyTorch`, `OpenCV`, `ONNX`).

---

## 🚀 BƯỚC 4: Khởi động hệ thống

Sau khi cài đặt xong:
* **Nhấp đúp chuột vào file**: **`CHAY_HE_THONG.bat`**
* Máy chủ Web, API và MQTT Broker sẽ tự động bật lên và trình duyệt sẽ tự động mở trang chủ tại địa chỉ:
  👉 **`http://localhost:5000`**

---

## 🔌 BƯỚC 5: Kết nối phần cứng (Khi demo thực tế)

1. **Cân tải trọng Loadcell**:
   * Nếu dùng sóng Wi-Fi/MQTT: Bật nguồn ESP32, nó sẽ tự động kết nối vào broker IP máy tính ở cổng `1883`.
   * Nếu cắm cáp USB trực tiếp vào máy tính: Nhấp đúp chuột vào file **`CHAY_CAU_NOI_USB_CAN.bat`** và chọn cổng COM.
2. **Cổng quẹt thẻ RFID**:
   * Cắm cáp USB nối ESP32 RFID vào máy tính.
   * Mở Web Admin $\rightarrow$ Tab **Cổng Vào RFID** $\rightarrow$ Bấm nút **Kết Nối Cổng USB RFID** để nhận thẻ.
