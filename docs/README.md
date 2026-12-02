# Tài Liệu Dự Án — Tap Take Go

Thư mục tổng hợp toàn bộ hướng dẫn cài đặt, vận hành kỹ thuật (IoT, Camera AI Dual-Cam, Deploy) và hồ sơ nghiên cứu khoa học.

---

## 📁 Cấu trúc thư mục

### 1. `guides/` — Hướng dẫn cài đặt, AI & Kết nối phần cứng
- **[HUONG_DAN_CAI_DAT_MAY_MOI.md](guides/HUONG_DAN_CAI_DAT_MAY_MOI.md)**: Hướng dẫn từng bước cài Node.js, Python, GPU CUDA, driver CP210x, Camo Studio và chạy hệ thống trên máy tính mới.
- **[HUONG_DAN_CAMERA_AI_DUAL_CAM.md](guides/HUONG_DAN_CAMERA_AI_DUAL_CAM.md)**: Hướng dẫn dùng Camera AI 1-Cam & 2-Cam (Dual-Cam), định danh khách hàng (`C001`, gán tên, làm mới ID), cơ chế xác nhận nhấc/cầm vật thật và cách tự chụp/train thêm mẫu nước ngọt (`CHUP_VA_TRAIN_NUOC_NGOT.bat`).
- **[HUONG_DAN_KET_NOI_PHAN_CUNG_IOT.md](guides/HUONG_DAN_KET_NOI_PHAN_CUNG_IOT.md)**: Sơ đồ đấu dây chân ESP32, đầu đọc thẻ RFID RC522, Loadcell + HX711 và khóa điện từ Relay.
- **[HUONG_DAN_CAI_DAT_RFID_GATE.md](guides/HUONG_DAN_CAI_DAT_RFID_GATE.md)**: Hướng dẫn cấu hình và nạp firmware cổng vào RFID RC522.
- **[HUONG_DAN_CAI_DAT_WIFIMANAGER_ESP32.md](guides/HUONG_DAN_CAI_DAT_WIFIMANAGER_ESP32.md)**: Hướng dẫn cấu hình Wi-Fi động cho cân ESP32 bản `v2` bằng điện thoại (không cần nạp lại code).
- **[HUONG_DAN_DEPLOY_LEN_SERVER.md](guides/HUONG_DAN_DEPLOY_LEN_SERVER.md)**: Hướng dẫn đưa web lên Internet qua Tailscale Funnel, LocalTunnel hoặc Server/VPS.

### 2. `research_paper/` — Hồ sơ nghiên cứu khoa học & Báo cáo
- **`SF2026_Automated_Smart_Retail_System_Full_Paper_FINAL.docx` / `.pdf`**: Bản toàn văn bài báo khoa học SF2026.
- **`Tap_Take_Go_Slide_Presentation.pptx` / `.pdf`**: Slide thuyết trình đề tài.
- **`Response_to_Reviewers_FINAL.docx` / `.pdf`**: Bản phản hồi ý kiến phản biện (Rebuttal).
- **`Tap_Take_Go_Technical_Metrics.csv`**: Dữ liệu đo lường kỹ thuật thực nghiệm.
- **`datasheets/`**: Datasheet các linh kiện vi điều khiển ESP32 và chip chuyển đổi ADC HX711.
