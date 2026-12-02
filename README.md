# TAP TAKE GO — CỬA HÀNG THÔNG MINH (SMART RETAILING STORE)

Hệ thống website, IoT và **Camera AI Vision** cho mô hình cửa hàng tiện lợi thông minh không người bán (**Tap Take Go** / **Grab & Go**).

---

## 🌟 TỔNG QUAN HỆ THỐNG

1. **Khách hàng quẹt thẻ RFID/QR tại cổng vào**:
   - ESP32 đọc thẻ RC522 -> Gửi về Backend -> Cổng vào mở chốt -> Khởi tạo phiên giỏ hàng ảo `Shopping`.
2. **Nhận diện khách & theo dõi tương tác kệ bằng Camera AI (1-Cam hoặc Dual-Cam)**:
   - **Camera Khách Hàng (Re-ID):** Định danh ổn định từng khách (`C001`, `C002`...) bằng **khuôn mặt (YuNet + SFace) + dáng người (`yolo11n-pose.pt`) + màu áo / Re-ID (`yolo26n-reid.onnx`)**, hỗ trợ gán tên thật trực tiếp trên Web Admin.
   - **Camera Kệ Hàng (Shelf AI):** Nhận diện sản phẩm nước ngọt (`products_best.pt` / `best.pt`), theo dõi vị trí neo sản phẩm và phát hiện cổ tay khi khách **nhấc / dịch chuyển / che khuất** sản phẩm thật (hạn chế báo giả khi chỉ đưa tay lướt qua).
3. **Cân tải trọng Loadcell HX711 trên kệ hàng**:
   - ESP32 đọc biến thiên trọng lượng từ HX711 và gửi MQTT lên topic `store/sensor/weight` (ví dụ `{"slot_id": "NODE_01", "weight_change": -390}`), Backend quy đổi số lượng món và cập nhật giỏ hàng real-time qua Socket.IO.
   - Đặt lại món lên kệ (`+390g`) $\rightarrow$ Giỏ hàng tự động trừ tương ứng.
4. **Thanh toán tại Kiosk Cửa Ra (Exit Kiosk)**:
   - Hiển thị chi tiết giỏ hàng, tổng tiền và tự động sinh mã **VietQR động** (chuẩn NAPAS / SePay) với nội dung `TTG <MÃ_ĐƠN>`.
5. **Xác nhận Webhook SePay & Mở cổng ra**:
   - Khi khách chuyển khoản thành công, Webhook SePay (`POST /api/webhook/payment`) báo về Backend $\rightarrow$ Kiosk xác nhận hoàn tất $\rightarrow$ Gửi lệnh MQTT mở chốt ra tại topic `store/gate/exit`.

---

## 🚀 CÁCH KHỞI ĐỘNG NHANH (WINDOWS)

1. **Cài đặt lần đầu (máy mới):**
   - Nhấp đúp **`CAI_DAT_LAN_DAU.bat`** để tự động `npm install` (`server/` & `client/`), build `client/dist/` và tạo môi trường Python ảo `ai/.venv`.
2. **Chạy toàn bộ hệ thống:**
   - Nhấp đúp **`CHAY_HE_THONG.bat`** để bật Backend Express (`port 5000`), MQTT Broker (`port 1883`), Socket.IO và tự mở trình duyệt tại **`http://localhost:5000`**.
3. **Các công cụ đi kèm ở thư mục gốc:**
   - **`CHAY_CAU_NOI_USB_CAN.bat`**: Khởi động cầu nối đọc cân ESP32 qua cổng USB Serial/COM (`tools/bridge-usb-scale.ps1`).
   - **`CHUP_VA_TRAIN_NUOC_NGOT.bat`**: Mở công cụ chụp ảnh nhanh và fine-tune model nhận diện nước ngọt riêng (`ai/dataset_tools/drink_trainer.py`) lên GPU CUDA, tự động xuất ra `ai/models/products_best.pt`.
   - **`PUSH_LEN_GITHUB.bat`**: Đẩy mã nguồn lên GitHub nhanh.

### Chạy thủ công qua Terminal
```bash
# Chạy Backend (phục vụ luôn Web UI đã build tại client/dist)
cd server
node src/index.js
```
*(Nếu phát triển giao diện Frontend React hot-reload, chạy `cd client && npm run dev` tại `http://localhost:5173` — proxy tự nối về port `5000`.)*

---

## 📱 4 GIAO DIỆN CHÍNH TRÊN WEB (`http://localhost:5000`)

| Giao diện | Tab | Chức năng chính |
| :--- | :--- | :--- |
| **🧪 Giả Lập IoT & Quy Trình** | `Giả Lập IoT` | Mô phỏng quẹt thẻ, nhấc/trả đồ trên kệ, bắn webhook ngân hàng, kiểm thử mở cổng mà chưa cần cắm mạch thật. |
| **📱 Khách Hàng** | `Khách Hàng` | Xem giỏ hàng ảo cập nhật trực tiếp, mã thẻ RFID và lịch sử đơn hàng. |
| **🖥️ Màn Hình Cửa Ra** | `Màn Hình Cửa Ra` | Màn hình Kiosk tại cổng ra: chi tiết hóa đơn, mã VietQR động và mở cổng khi tiền về. |
| **⚙️ Quản Trị** | `Quản Trị` | Dashboard doanh thu, quản lý sản phẩm & slot Loadcell, cổng USB RFID, cấu hình SePay/Ngân hàng và **Camera AI Giám Sát (Dual-Cam)**. |

---

## 📡 TÍCH HỢP PHẦN CỨNG IOT & MQTT

Backend tích hợp sẵn **MQTT Broker (Aedes)** tại cổng **`1883`**:

- **Cổng vào (`store/gate/entry`)**: ESP32 + RC522 gửi `{"rfid_card_id": "RFID_88A1B2"}`; Server phản hồi `{"command": "OPEN", "user_id": "...", "card_id": "..."}`.
- **Cân tải trọng kệ (`store/sensor/weight`)**: ESP32 + HX711 gửi `{"slot_id": "NODE_01", "weight_change": -390}`.
- **Cổng ra (`store/gate/exit`)**: Server gửi `{"command": "OPEN", "order_code": "TTG1234", "duration_ms": 5000}`.

---

## 📚 TÀI LIỆU HƯỚNG DẪN CHI TIẾT

- **[Hướng Dẫn Cài Đặt Trên Máy Mới](docs/guides/HUONG_DAN_CAI_DAT_MAY_MOI.md)**
- **[Hướng Dẫn Camera AI, Dual-Cam & Train Nước Ngọt](docs/guides/HUONG_DAN_CAMERA_AI_DUAL_CAM.md)**
- **[Hướng Dẫn Đấu Nối Phần Cứng IoT](docs/guides/HUONG_DAN_KET_NOI_PHAN_CUNG_IOT.md)**
- **[Hướng Dẫn Cài Đặt Cổng Vào RFID RC522](docs/guides/HUONG_DAN_CAI_DAT_RFID_GATE.md)**
- **[Hướng Dẫn WiFiManager Cho Cân ESP32](docs/guides/HUONG_DAN_CAI_DAT_WIFIMANAGER_ESP32.md)**
- **[Hướng Dẫn Triển Khai Lên Server / Tailscale](docs/guides/HUONG_DAN_DEPLOY_LEN_SERVER.md)**
- **[Tài Liệu & Hồ Sơ Khoa Học SF2026](docs/README.md)**
- **[Tài Liệu Module AI (`ai/README.md`)](ai/README.md)**

---

## 📂 CẤU TRÚC THƯ MỤC DỰ ÁN

```text
TapTakeGo/
├── ai/                               # Module AI Vision, Pose, Re-ID & Dataset Tools
│   ├── models/                       # Model AI: products_best.pt, best.pt, yolo11n-pose.pt, yolo11n.pt, yolo26n-reid.onnx
│   ├── tracking/                     # Định danh khách hàng (CustomerIdentityManager, FaceFeatures, shelf tracking)
│   └── dataset_tools/                # drink_trainer.py & các script chuẩn bị dữ liệu YOLO
├── client/                           # Web Frontend (React + Vite + Tailwind CSS)
│   ├── dist/                         # Bản build tĩnh được Backend phục vụ trực tiếp ở port 5000
│   └── src/                          # Mã nguồn giao diện (AdminPortal, CustomerPortal, ExitKiosk...)
├── server/                           # Backend Node.js Express + MQTT Broker (1883) + Socket.IO
│   ├── data/                         # Cơ sở dữ liệu JSON cục bộ
│   ├── scripts/                      # Dịch vụ Camera AI HTTP/MJPEG (camera_ai_service.py, port 5001)
│   └── src/                          # API Routes (bao gồm aiRoutes.js), MQTT & Business Services
├── firmware/                         # Code nạp ESP32 (Arduino C++)
│   ├── ESP32_Loadcell_MQTT_v1/       # Code Loadcell HX711 (Wi-Fi + OLED hiển thị gam)
│   └── ESP32_RFID_Gate/              # Code đầu đọc RFID RC522 điều khiển chốt cổng
├── tools/                            # Cầu nối USB Serial -> Web (bridge-usb-scale.ps1)
├── docs/                             # Tài liệu hướng dẫn vận hành & hồ sơ nghiên cứu
│   ├── guides/                       # Hướng dẫn cài đặt, Camera AI Dual-Cam, phần cứng IoT, deploy
│   └── research_paper/               # Bài báo khoa học SF2026, Slide & Rebuttal
├── CAI_DAT_LAN_DAU.bat               # Cài đặt thư viện Node, build Web và tạo môi trường Python ai/.venv
├── CHAY_HE_THONG.bat                 # Khởi động Server (5000), MQTT (1883) và mở trình duyệt
├── CHAY_CAU_NOI_USB_CAN.bat          # Chạy cầu nối USB COM cho cân Loadcell
├── CHUP_VA_TRAIN_NUOC_NGOT.bat       # Chụp ảnh & train model nước ngọt riêng trên GPU
└── PUSH_LEN_GITHUB.bat               # Đồng bộ mã nguồn lên GitHub
```

---

## 💳 TÍCH HỢP WEBHOOK THANH TOÁN SEPAY

1. Đăng ký tài khoản tại [SePay.vn](https://sepay.vn).
2. Vào **Cấu hình Webhooks** trên SePay:
   - **URL Webhook:** `https://<domain_cua_ban>/api/webhook/payment`
   - **Phương thức:** `POST`
3. Mở Web Admin $\rightarrow$ **Quản Trị $\rightarrow$ Cài Đặt Ngân Hàng**: điền Mã ngân hàng, Số tài khoản, Chủ tài khoản và API Secret Token từ SePay.
4. Khi khách chuyển khoản đúng cú pháp `TTG <MÃ_ĐƠN>`, SePay gửi webhook về hệ thống để xác nhận thanh toán và mở cổng ra tự động.
