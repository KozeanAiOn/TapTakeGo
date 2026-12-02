# AI Vision & Smart Shelf Module — Tap Take Go

Thư mục chứa các mô hình AI (`YOLOv11` + `Pose` + `Re-ID`), module định danh khách hàng (`ai/tracking/`) và công cụ thu thập dữ liệu / huấn luyện nước ngọt (`ai/dataset_tools/`).

---

## 📁 Cấu trúc thư mục

```text
ai/
├── models/                       # Các mô hình AI chính dùng trong hệ thống
│   ├── products_best.pt          # Model nhận diện nước ngọt fine-tuned (ưu tiên load trước)
│   ├── best.pt                   # Model sản phẩm tổng quát (fallback nếu chưa có products_best.pt)
│   ├── yolo11n-pose.pt           # Model phát hiện người, khung xương & cổ tay (Pose Estimation)
│   ├── yolo11n.pt                # Model phát hiện người (fallback nếu thiếu pose)
│   ├── yolo26n-reid.onnx         # Model trích xuất vector đặc trưng Re-ID định danh khách
│   └── face_models/              # (Tùy chọn) YuNet + SFace để tăng neo khuôn mặt
│
├── tracking/                     # Module định danh & theo dõi khách hàng
│   ├── customer_identity.py      # CustomerIdentityManager (Re-ID đa góc, giữ ID ổn định)
│   ├── face_features.py          # Trích xuất đặc trưng khuôn mặt YuNet + SFace
│   ├── track_customers.py        # Script theo dõi khách độc lập
│   ├── shelf_actions.py          # Logic hành vi tương tác kệ độc lập
│   └── ...
│
└── dataset_tools/                # Công cụ chuẩn bị dữ liệu & tự train nhanh
    ├── drink_trainer.py          # Tool GUI chụp ảnh, gắn nhãn và fine-tune model nước ngọt lên GPU
    ├── check_classes.py          # Kiểm tra danh sách class trong model YOLO
    └── ...
```

---

## 🚀 Cách sử dụng

### 1. Chạy tích hợp Web Admin (Khuyên dùng)
Backend Node (`server/src/routes/aiRoutes.js`) tự khởi chạy dịch vụ `server/scripts/camera_ai_service.py` (cổng `5001`) bằng môi trường ảo `ai/.venv`:
- Hỗ trợ **1 Camera** hoặc **Dual-Cam (2 Camera)**:
  - Cam Kệ Hàng phát hiện sản phẩm + cổ tay + kiểm tra nhấc/dịch chuyển hoặc che khuất thật.
  - Cam Khách Hàng theo dõi và định danh khách (`C001`, `C002`...) bằng Pose + áo/Re-ID + khuôn mặt.
- Hỗ trợ tăng tốc **CUDA FP16** (`torch` + `onnxruntime-gpu`) khi máy có GPU NVIDIA.

### 2. Chụp thêm mẫu & Fine-tune nước ngọt riêng
Từ thư mục gốc dự án, dừng Camera AI trên Web rồi chạy:
```cmd
CHUP_VA_TRAIN_NUOC_NGOT.bat
```
hoặc chạy trực tiếp:
```cmd
.\ai\.venv\Scripts\python.exe ai\dataset_tools\drink_trainer.py --source 1 --classes "Monster,Monster_Zero,Coca,Coca_Zero,Pepsi,Sting"
```

### 3. Chạy thử nghiệm script tracking độc lập
```cmd
.\ai\.venv\Scripts\python.exe ai\tracking\track_customers.py --source 0
```
*(Xem chi tiết cấu hình 2 camera và xử lý lỗi trong [docs/guides/HUONG_DAN_CAMERA_AI_DUAL_CAM.md](../docs/guides/HUONG_DAN_CAMERA_AI_DUAL_CAM.md))*
