# Hướng Dẫn Cài Đặt & Chạy Lại Hệ Thống Trên Máy Tính Mới

Tài liệu hướng dẫn từng bước để cài đặt và khởi chạy toàn bộ hệ thống **Tap Take Go** (Web, IoT ESP32 và Camera AI GPU) trên một máy tính Windows mới.

---

## 🛠️ BƯỚC 1: Cài đặt các phần mềm nền tảng bắt buộc

1. **Node.js (Bản LTS - Khuyên dùng v20 hoặc v22):**
   - Tải tại: [https://nodejs.org](https://nodejs.org) và cài đặt mặc định.
2. **Git:**
   - Tải tại: [https://git-scm.com](https://git-scm.com)
3. **Python 3.10 – 3.12 (64-bit, cần cho Camera AI):**
   - Tải tại: [https://www.python.org/downloads/](https://www.python.org/downloads/)
   - ⚠️ **Quan trọng:** Tích chọn ô **`Add Python to PATH`** ở màn hình cài đặt đầu tiên.
4. **Driver USB-to-UART CP210x (nếu cắm mạch ESP32 qua cổng USB):**
   - Nếu Windows nhận thiếu driver cổng COM cho ESP32, cài đặt **Silicon Labs CP210x Universal Windows Driver**.
5. **Camo Studio (nếu dùng điện thoại làm Camera thứ 2 qua USB/Wi-Fi):**
   - Cài **Camo Studio** trên máy tính và ứng dụng **Camo** trên điện thoại để có thêm nguồn camera chất lượng cao bên cạnh webcam laptop.

---

## 📥 BƯỚC 2: Tải dự án về máy mới

Mở **PowerShell / Command Prompt** và chạy:
```bash
git clone https://github.com/KozeanAiOn/TapTakeGo.git
cd TapTakeGo
```

---

## ⚡ BƯỚC 3: Cài đặt tự động (1 Click)

Nhấp đúp chuột vào file **`CAI_DAT_LAN_DAU.bat`** ở thư mục gốc. Script sẽ tự thực hiện:
1. Cài đặt thư viện Backend (`server/npm install`).
2. Cài đặt thư viện Frontend & build bản Web tĩnh (`client/npm install && npm run build`).
3. Khởi tạo môi trường ảo Python `ai/.venv` và cài các gói trong `ai/requirements.txt`.

### Kích hoạt tăng tốc GPU NVIDIA (Khuyên dùng nếu có card RTX, ví dụ RTX 3050)
Mặc định `pip install torch` có thể cài bản CPU chạy khá chậm. Để Camera AI và Train đạt tốc độ cao trên GPU CUDA:
```cmd
.\ai\.venv\Scripts\python.exe -m pip install --upgrade torch torchvision --index-url https://download.pytorch.org/whl/cu128
.\ai\.venv\Scripts\python.exe -m pip install onnx onnxruntime-gpu
```
Kiểm tra nhanh GPU đã nhận chưa:
```cmd
.\ai\.venv\Scripts\python.exe -c "import torch; print('CUDA:', torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"
```

---

## 🚀 BƯỚC 4: Khởi động hệ thống

1. Nhấp đúp chuột vào **`CHAY_HE_THONG.bat`**.
2. Server Express (cổng `5000`), MQTT Broker (cổng `1883`) và Socket.IO sẽ khởi động cùng lúc và mở trình duyệt tại **`http://localhost:5000`**.
3. Vào tab **Quản Trị $\rightarrow$ Camera AI Giám Sát** để bật Camera AI (xem chi tiết cách thiết lập 1-Cam / 2-Cam trong [HUONG_DAN_CAMERA_AI_DUAL_CAM.md](HUONG_DAN_CAMERA_AI_DUAL_CAM.md)).

---

## 🔌 BƯỚC 5: Kết nối phần cứng IoT (Khi demo thực tế)

1. **Cân tải trọng Loadcell (ESP32 + HX711):**
   - **Qua Wi-Fi/MQTT:** Nạp firmware `firmware/ESP32_Loadcell_MQTT_v1`; ESP32 tự kết nối Broker ở cổng `1883`.
   - **Qua cáp USB:** Nhấp đúp **`CHAY_CAU_NOI_USB_CAN.bat`** rồi nhập cổng COM và mã slot (ví dụ `COM3`, `KH1_1`).
2. **Cổng quẹt thẻ RFID (ESP32 + RC522):**
   - Cắm USB ESP32 RFID $\rightarrow$ Mở Web **Quản Trị $\rightarrow$ Cổng Vào RFID** $\rightarrow$ bấm **Kết Nối Cổng USB RFID**.
