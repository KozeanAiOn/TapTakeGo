# AI Vision & Smart Shelf Module — Tap Take Go

Thư mục chứa toàn bộ mô hình AI (YOLOv11), script theo dõi khách hàng (Customer Tracking), nhận diện hành vi tương tác với kệ hàng (Shelf Interaction Detection), và công cụ xử lý dataset.

---

## 📁 Cấu trúc thư mục

```
ai/
├── models/                     # Các mô hình AI đã huấn luyện tối ưu nhất
│   ├── best.pt                 # Mô hình nhận diện sản phẩm (YOLO11n Fine-tuned)
│   ├── yolo11n.pt              # Mô hình nhận diện người / khách hàng
│   ├── yolo11n-pose.pt         # Mô hình ước tính tư thế (Pose Estimation)
│   ├── yolo26n-reid.onnx       # Mô hình định danh khách hàng (Re-ID)
│   └── face_models/            # Mô hình khuôn mặt OpenCV (YuNet + SFace)
│
├── tracking/                   # Script chạy theo dõi khách hàng và tương tác kệ
│   ├── track_customers.py      # Bộ theo dõi khách hàng và phát hiện tương tác
│   ├── shelf_actions.py        # Logic xác định hành vi lấy / trả sản phẩm
│   ├── shelf_runtime.py        # Adapter kết nối Pose + Product detection
│   ├── customer_identity.py    # Quản lý danh tính khách hàng
│   ├── face_customer_identity.py # Định danh khách hàng bằng khuôn mặt
│   ├── session_manager.py      # Quản lý phiên mua sắm theo thời gian thực
│   ├── botsort_shelf.yaml      # Cấu hình tracker cho sản phẩm trên kệ
│   ├── botsort_reid.yaml       # Cấu hình Re-ID tracker
│   ├── run_shelf.cmd           # Chạy nhanh nhận diện kệ hàng với Camera Camo
│   └── run_customers.cmd       # Chạy nhanh theo dõi khách hàng
│
└── dataset_tools/              # Công cụ chuẩn bị dữ liệu và huấn luyện
    ├── prepare_vnproducts_yolo.py
    ├── merge_coca_yolo.py
    └── check_classes.py
```

---

## 🚀 Hướng dẫn khởi chạy

### 1. Camera AI tích hợp Web
Hệ thống Web (`server/`) sẽ tự động gọi dịch vụ Camera AI qua script `server/scripts/camera_ai_service.py` khi quản trị viên bật trên giao diện Web Admin. Mô hình sẽ được nạp tự động từ `ai/models/best.pt`.

### 2. Chạy độc lập qua dòng lệnh
Sử dụng môi trường Python (yêu cầu `ultralytics`, `opencv-python`, `torch`):
```cmd
cd tracking
run_shelf.cmd --source 3 --device 0
```
*(Thay `--source 3` bằng số cổng camera hoặc webcam máy tính)*
