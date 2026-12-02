# Hướng Dẫn Camera AI Dual-Cam & Train Sản Phẩm Riêng — Tap Take Go

Tài liệu hướng dẫn vận hành hệ thống **Camera AI Giám Sát** (hỗ trợ 1 camera hoặc **Dual-Cam 2 camera kết hợp**), định danh khách hàng đa góc nhìn, chống báo giả khi chưa nhấc vật và tự huấn luyện nhận diện nước ngọt riêng trên GPU.

---

## 1. Kiến trúc Camera AI & các model sử dụng

Dịch vụ Camera AI chạy tại `server/scripts/camera_ai_service.py` (HTTP + MJPEG stream cổng `5001`, được Backend Node gọi và proxy qua `/api/ai/*`):

| Thành phần | File model | Vai trò |
| :--- | :--- | :--- |
| **Nhận diện sản phẩm** | `ai/models/products_best.pt` (hoặc fallback `ai/models/best.pt`) | Nhận diện các loại nước giải khát (lọc whitelist nhóm nước ngọt, bỏ qua nhãn nhiễu không liên quan) |
| **Theo dõi giữ vật & chống che** | `ProductOcclusionTracker` trong `camera_ai_service.py` | Giữ ổn định nhãn khi tay che một phần, lưu vị trí neo gốc (`anchor_box`) để nhận biết khi sản phẩm **bị nhấc/dịch chuyển** |
| **Dáng người & Cổ tay** | `ai/models/yolo11n-pose.pt` | Phát hiện người, trích xuất khung vai/áo để lấy đặc trưng dáng người và xác định tọa độ cổ tay (`keypoints 9, 10`) |
| **Định danh khách hàng (Re-ID)** | `ai/models/yolo26n-reid.onnx` + `CustomerIdentityManager` | Tạo và giữ mã khách hàng (`C001`, `C002`...) xuyên suốt theo dáng người, màu trang phục và đặc trưng Re-ID |
| **Neo khuôn mặt** | YuNet + SFace (`ai/models/face_models`) | Khóa định danh mạnh hơn khi khách nhìn thẳng hoặc quay mặt lại |

---

## 2. Chế độ Dual-Cam (2 Camera phối hợp)

Khi dùng **2 camera** (ví dụ: Webcam laptop + Camera điện thoại qua **Camo Studio**):

1. Mở Web **`http://localhost:5000`** $\rightarrow$ **Quản Trị** $\rightarrow$ **Camera AI Giám Sát**.
2. Tích bật **Dual-Cam (2 Camera)** trên thanh điều khiển:
   - **Cam Vật Phẩm (Cửa Sổ 1 — `source`):** Đặt hướng vào **kệ hàng / bàn trưng bày sản phẩm**. Camera này phát hiện sản phẩm, theo dõi vị trí neo và phát hiện bàn tay chạm/nhấc món.
   - **Cam Khách Hàng (Cửa Sổ 2 — `person_source`):** Đặt ở góc rộng nhìn **toàn thân/nửa thân khách hàng** đứng trước kệ. Camera này chạy định danh khách hàng (`C001`, `C002`...) qua luồng `/api/ai/video_feed_person`.
3. Bấm **Áp Dụng Cấu Hình** (hoặc **Khởi Động Camera AI**).
   - *Lưu ý về Camo Studio trên Windows:* `camera_ai_service.py` ưu tiên `CAP_MSMF` và tự bỏ qua luồng bị màn hình đen (`CAP_DSHOW`) để camera Camo lên hình bình thường. Nếu nguồn `0` và `1` bị đảo ngược giữa laptop và điện thoại, chỉ cần đổi số nguồn ở ô **Cam Vật Phẩm** và **Cam Khách Hàng** rồi bấm **Áp Dụng Cấu Hình**.

---

## 3. Liên kết tay cầm vật & chống báo giả

Trong thẻ **Liên Kết 2 Camera (Ai Chạm Món Gì)** bên phải Web Admin:

1. **Khóa liên kết theo khách đang có mặt:**
   - Khi Cam Khách Hàng chỉ đang thấy **1 khách** (ví dụ `C001`), mọi bàn tay trên Cam Kệ Hàng được gắn trực tiếp cho `C001` — không bị nhận nhầm sang các ID cũ không còn ở trước kệ.
   - Khi có **từ 2 khách trở lên**, hệ thống chỉ chấm điểm Re-ID trong nhóm khách đang đứng trước kệ (kèm fallback theo vị trí trái/phải).
2. **Không kích hoạt giả chỉ vì đưa tay ngang hitbox:**
   - Hệ thống lọc điểm cổ tay có độ tự tin `>= 0.55` (tránh các điểm cổ tay đoán mò dưới bàn).
   - Nếu tay chỉ đưa ngang hoặc đứng gần ô sản phẩm mà lon nước vẫn đứng yên tại vị trí neo gốc (`anchor_box`) và không bị che khuất: chỉ hiện nhãn phụ `Tay Khach C001 (gan ...)` trên khung hình, **không ghi `Có cầm`**.
   - Hệ thống chỉ xác nhận **`Có cầm`** khi cổ tay chạm vùng sản phẩm **kèm dấu hiệu thật**: sản phẩm **nhấc lên (`>= 10%` chiều cao) / dịch chuyển (`>= 16%`)** khỏi vị trí neo, **hoặc bị tay che khuất/lấy đi liên tục (`>= 3` lần mất liên tiếp, `>= 0.25s`)** và giữ chạm ổn định (`>= 2` lần nhận diện tay qua `>= 0.35s`).
3. **Hiển thị gọn 1 lần:**
   - Mỗi món đang cầm chỉ hiện **1 dòng duy nhất** kèm nhãn **`Có cầm`** (không lặp dòng liên tục mỗi giây).
   - Khi bạn đặt đồ xuống / rời tay khoảng `1.8s`, dòng đó tự xóa khỏi danh sách.

---

## 4. Các nút điều khiển khách hàng trên Web Admin

- **Đặt tên:** Bấm **Đặt tên** bên cạnh `C001` để đổi nhãn thành tên khách thật (ví dụ `Thắng`). Tên này sẽ đồng bộ cả lên khung hình video và thẻ **Liên Kết 2 Camera**.
- **Làm mới ID:** Bấm **Làm mới ID** ở góc phải thẻ **Trạng Thái Khách Hàng Trước Kệ** để xóa các ID cũ phát sinh lúc test (`C002`, `C003`...), xóa bộ nhớ khuôn mặt tạm và lịch sử chạm món để bắt đầu đếm lại từ `C001`.

---

## 5. Tự chụp & Train model nhận diện nước ngọt riêng

Khi cần bổ sung lon nước mới hoặc cải thiện độ chính xác dưới góc camera/ánh sáng tại quầy của bạn:

1. Trên Web Admin, bấm **Dừng Camera AI** (tránh xung đột quyền mở camera).
2. Nhấp đúp file **`CHUP_VA_TRAIN_NUOC_NGOT.bat`** ở thư mục gốc (chạy `ai/dataset_tools/drink_trainer.py`).
   - Mặc định mở nguồn `--source 1` với danh sách lớp `"Monster,Monster_Zero,Coca,Coca_Zero,Pepsi,Sting"`. Có thể sửa file `.bat` nếu đổi `--source` hoặc tên món.
3. Thao tác nhanh trong cửa sổ chụp:
   - **Kéo chuột trái:** Khoanh vùng lon nước cần gắn nhãn.
   - **Phím `1..6`:** Chọn loại nước tương ứng (`1: Monster`, `2: Monster_Zero`, `3: Coca`, `4: Coca_Zero`, `5: Pepsi`, `6: Sting`).
   - **Phím `A`:** Tự động gợi ý khung từ model cũ để chỉnh nhanh.
   - **Phím `S` hoặc `Space`:** Lưu 1 ảnh (nên xoay lon nhiều góc, dựng cạnh nhau hoặc xếp gần tay).
   - **Phím `B`:** Chụp liên tiếp 20 ảnh (giữ nguyên khung và di chuyển nhẹ/che tay để tăng độ bền).
   - **Phím `N`:** Lưu ảnh nền trống (không có lon) để giảm nhận nhầm bàn/ghế.
   - **Phím `T`:** Bắt đầu fine-tune trên GPU CUDA (`products_best.pt`) và tự động cập nhật model vào `ai/models/products_best.pt`.
4. Sau khi train xong, đóng cửa sổ tool và bật lại **Khởi Động Camera AI** trên Web Admin.
