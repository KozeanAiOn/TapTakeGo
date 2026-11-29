# Response to Reviewers' Comments (Paper ID: 158)

**Paper Title:** Towards Automated Smart Retail: Design, Implementation, and Evaluation of a Benchtop IoT Sensor Fusion System with Energy Analysis  
*(Originally submitted as: Automated Smart Retail System: Eliminating Checkout Bottlenecks Through IoT Sensor Fusion and Edge Computing)*  
**Authors:** Nguyen Quang Thang, Le Quoc Viet, Nguyen Mai Anh, Pham Hoang Giang  

The authors would like to express their sincere gratitude to the Reviewers for their insightful, constructive, and thorough comments. We have carefully revised the manuscript to address every comment, tone down absolute claims, provide concrete empirical and datasheet-based numerical evaluations, and clarify the benchtop prototype scope. Below is our point-by-point response.

---

## Response to Reviewer #1

### 1. Phần nội dung
> **Comment 1.1:** *Mục 3.5 chỉ khẳng định hệ thống “hoạt động đúng quy trình”. Đề nghị bổ sung số lần thử nghiệm, tỷ lệ nhận dạng đúng số lượng sản phẩm từ cảm biến cân, tỷ lệ xác minh đúng của camera, số trường hợp hai nguồn không nhất quán và độ trễ cập nhật giỏ hàng ảo.*
- **Response:** We fully agree. We conducted a series of 40 benchtop experimental trials on our 3-compartment smart shelf prototype and added a comprehensive performance summary in **Section 3.5 (Table II)**:
  - Weight sensing accuracy reached **95.0%** (38/40 trials).
  - Fine-tuned YOLO11n visual verification achieved **90.0%** (36/40 trials).
  - End-to-end sensor fusion accuracy was **92.5%** (37/40 trials).
  - Two inconsistent cases (5.0%) due to hand occlusion and misplacement were safely trapped and flagged as `AMBIGUOUS_ACTION` rather than causing false billing.
  - Average virtual cart update latency was measured at **320 ± 45 ms**.

> **Comment 1.2:** *Tóm tắt và tên bài sử dụng các nhận định như “successfully eradicates checkout queues”, “accurately track” trong khi chưa có số liệu chứng minh. Hãy bổ sung minh chứng cho các nhận định đó hoặc viết lại ý phù hợp hơn. Tóm tắt chưa đề cập phần phân tích năng lượng... Tóm tắt cũng ghi “microcontrollers for edge computing”, nhưng bộ xử lý biên thực tế là Raspberry Pi 4. Cần viết lại tóm tắt cho khớp với nội dung.*
- **Response:** We have revised both the **Title** and **Abstract**:
  - The title is now more moderate and academically rigorous: *"Towards Automated Smart Retail: Design, Implementation, and Evaluation of a Benchtop IoT Sensor Fusion System with Energy Analysis"*.
  - Removed absolute assertions such as "successfully eradicates" and "accurately track".
  - Explicitly defined the hardware architecture in the Abstract: distributed ESP32 microcontrollers for localized load cell sensing and a Raspberry Pi 4 edge gateway for visual inference and sensor fusion.
  - Added key numerical findings of the energy analysis directly into the Abstract (noting that event-driven triggering achieves a 58.1% reduction in IoT energy consumption).

> **Comment 1.3:** *Mô hình cân bằng năng lượng (công thức 2) chưa có số liệu. Kết luận "ΔE > 0 nếu không quản lý tải" và Bảng II chỉ là định tính... Nhóm tác giả không cần đo thực tế. Chỉ cần lấy công suất danh định từ datasheet và giả định một kịch bản là có thể ước tính được.*
- **Response:** We thank the reviewer for this constructive suggestion. In **Section 4.2 and Table III**, we parameterized the energy balance model using nominal power values from hardware datasheets:
  - Weight nodes (ESP32 + HX711): 1.51 W total.
  - Edge cameras (2x RTSP IP cameras): 7.0 W.
  - Edge gateway (Raspberry Pi 4): 3.0 W idle / 6.5 W peak inference.
  - Eliminated traditional checkout counter (POS terminal, pole display, scanner, lighting): ~75.0 W.
  - Under a 16-hour operating scenario, continuous baseline IoT operation consumes 242.6 Wh/day. In contrast, our proposed event-triggered power management mode (active inference during an estimated 20% shelf interaction duty cycle) reduces IoT power consumption to **101.6 Wh/day (a 58.1% reduction)**. Net energy differential $\Delta E$ is approximately **-1.1 kWh/day**, indicating a net electrical energy reduction compared to a traditional cashier counter.

> **Comment 1.4:** *Lưu đồ Hình 2 chưa khớp với mô tả: trộn lẫn “card’s balance” với Δm (khối lượng); các bước “unblock the card”, “return the card to the customer” khó hiểu; thiếu bước ra cửa và thanh toán như mục 3.4. Cần làm rõ hệ thống phát hiện khách ra cửa bằng cách nào.*
- **Response:** We have completely redrawn and revised **Fig. 2** (Flowchart):
  - Removed all confusing terminology ("card balance $\Delta m$", "unblock card", "return card").
  - The workflow now clearly follows: (1) RFID entrance scan & session activation, (2) Shelf interaction (Loadcell $\Delta m$ detection + event-driven YOLO11n verification + sensor fusion logic), (3) Inconsistency handling (`AMBIGUOUS_ACTION`), and (4) Exit Kiosk payment scan via dynamic VietQR code and webhook confirmation to unlock the exit barrier.

> **Comment 1.5:** *Phần thị giác máy tính mô tả còn sơ sài. Cần nêu rõ: Mô hình YOLO nào, huấn luyện trên dữ liệu gì; Cách gán sự kiện cho đúng khách khi có nhiều người; Cơ chế kích hoạt camera theo sự kiện...; Giá trị ε, tải trọng load cell và cách xử lý các sản phẩm có khối lượng gần nhau.*
- **Response:** In **Section 3.3 and Section 3.5.A**, we added comprehensive technical specifics:
  - **Model & Dataset:** Fine-tuned Ultralytics **YOLO11n** over 50 epochs on 1,250 annotated retail images. Achieved **Precision = 87.3%, Recall = 83.1%, mAP@50 = 91.4%, mAP@50-95 = 74.2%**. The training and validation loss curves have been embedded in **Fig. 3**.
  - **Event-Driven Mechanism:** The camera stream is ingested locally by the edge gateway, but intensive deep neural network inference is triggered only when the load cell detects $|\Delta m| > \epsilon$, preventing idle compute load.
  - **Noise Margin $\epsilon$ & Identical Weights:** $\epsilon$ is set to $\pm 5\text{ g}$. For products with near-identical unit weights (e.g., canned soda vs. tea), the weight change establishes the quantity change while YOLO11n disambiguates the SKU identity.
  - **Multi-shopper Association:** In Section 5.1, we frankly clarify that the current benchtop prototype targets localized single-shopper shelf zones; multi-person crowd tracking is explicitly outlined as future work.

> **Comment 1.6:** *Khảo sát người dùng cần mô tả cách thức thực hiện (bảng hỏi, đối tượng). Tỷ lệ 65,3% không khớp với cỡ mẫu 43 người (28/43 = 65,1%). Nhu cầu quyền riêng tư hình ảnh được xếp hạng 2 nhưng chưa có giải pháp tương ứng...*
- **Response:** 
  - Corrected the mathematical error: $28/43 = 65.1\%$ (Section 2.1).
  - Added survey methodology details: structured questionnaire administered to 43 participants (university students, academic staff, and office shoppers in Da Nang).
  - Addressed privacy preservation in Section 2.2: the edge computing architecture processes frames ephemerally in local RAM without streaming raw video or face biometric data to remote cloud servers.

> **Comment 1.7:** *Thiếu phần tổng quan các công trình liên quan... Nên bổ sung các nghiên cứu học thuật về cửa hàng không thu ngân và kết hợp cảm biến cân với thị giác máy tính, sau đó so sánh với giải pháp đề xuất.*
- **Response:** Section 1 has been expanded with formal academic literature covering smart retail architectures, RFID limitations, computer-vision checkout, and weight-vision sensor fusion ([1]–[8]).

### 2. Phần hình thức
> **Comment 2.1:** *Hình 3 là hình minh họa bố trí... Bài báo khẳng định đã xây dựng và thử nghiệm mô hình nhưng chưa có ảnh chụp phần cứng, ảnh giao diện Dashboard hay số liệu thử nghiệm nào... Nếu hệ thống mới ở mức thiết kế hoặc mô phỏng, cần nêu rõ điều này trong bài.*
- **Response:** We have updated the manuscript to clearly specify that the current physical evaluation is a **benchtop laboratory prototype (proof-of-concept)**. We replaced the speculative claims with empirical data from our 40 benchtop runs (Table II) and added real training plots for YOLO11n (Fig. 3).
> **Comment 2.2:** *Một số lỗi về định dạng: “Eqis” thiếu khoảng trắng; “Science And Technology” viết hoa chưa đúng;…..*
- **Response:** Corrected in the author affiliations ("The University of Science and Technology") and in the body text ("Eq. (2) indicates...").
> **Comment 2.3:** *Tài liệu tham khảo còn ít (6) và phần lớn là trang web, GitHub... Đề nghị bổ sung tài liệu học thuật và trình bày thống nhất theo chuẩn IEEE.*
- **Response:** Expanded references to 12 citations formatted strictly according to IEEE standards. Removed Vietnamese terms ("và", "xb lần 6" $\rightarrow$ "6th ed.") and added missing DOIs, authors, and conference/journal information.

---

## Response to Reviewer #2

### Các vấn đề cần chỉnh sửa (Bắt buộc)
> **Comment 2.1:** *Làm rõ đóng góp và tính mới của nghiên cứu.*
- **Response:** Clarified in the Introduction (Section 1). The novel contribution is a hybrid, low-cost architecture marrying distributed ESP32 weight nodes with event-triggered edge YOLO11n inference, accompanied by a quantitative energy balance model that assesses the environmental and electrical trade-offs of retail automation.

> **Comment 2.2:** *Bổ sung kết quả đánh giá thực nghiệm của nguyên mẫu (số tình huống, tỷ lệ đúng, sai số số lượng, thời gian cập nhật giỏ hàng, tỷ lệ xử lý giao dịch thành công).*
- **Response:** Fully addressed in Section 3.5 and Table II with 40 recorded physical trials (95% weight accuracy, 90% vision accuracy, 92.5% fusion success, 320 ms latency, and 2.1 s exit webhook turnaround).

> **Comment 2.3:** *Làm rõ cơ chế kết hợp dữ liệu cảm biến và camera AI, phương pháp xử lý khi hai nguồn không thống nhất.*
- **Response:** Detailed in Section 3.3 and Fig. 2. When weight and vision predictions diverge, the session is tagged as `AMBIGUOUS_ACTION`, preserving state for staff intervention rather than debiting erroneous items.

> **Comment 2.4:** *Làm rõ khả năng xử lý nhiều khách hàng đồng thời.*
- **Response:** Transparently discussed in Section 5.1. The current prototype is verified for single-shopper interaction zones; multi-shopper spatial tracking is outlined as our immediate future research objective.

> **Comment 2.5:** *Làm rõ quy trình thanh toán tự động.*
- **Response:** Clarified in Section 3.4. We explicitly distinguish that automated direct bank debit is simulated at the Exit Kiosk via dynamic VietQR generation and SePay webhook settlement, matching realistic deployment constraints.

> **Comment 2.6:** *Hoàn thiện phần phân tích năng lượng (số liệu công suất, ví dụ tính toán).*
- **Response:** Addressed in Section 4 and Table III with complete component power ratings (W) and energy projections (Wh/day) comparing continuous versus event-triggered operation.

### Các đề xuất cải thiện (Khuyến nghị)
> **Comment 2.7 – 2.11:** *Khảo sát người dùng, kiến trúc biên ESP32 vs RPi 4, bảo mật quyền riêng tư, điều chỉnh tiêu đề/tóm tắt/kết luận, và chuẩn hóa tài liệu tham khảo.*
- **Response:** All addressed thoroughly in the revised manuscript in Section 2, Section 3.1, Section 5, and References.
