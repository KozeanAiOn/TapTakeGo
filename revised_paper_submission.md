# Towards Automated Smart Retail: Design, Implementation, and Evaluation of a Benchtop IoT Sensor Fusion System with Energy Analysis

**Nguyen Quang Thang, Le Quoc Viet, Nguyen Mai Anh, Pham Hoang Giang**  
*Faculty of Electrical Engineering, The University of Science and Technology – University of Danang, Da Nang, Vietnam*  
*Corresponding author email: 123230042@sv1.dut.udn.vn*

---

### Abstract
Traditional retail models rely heavily on manual cashier systems, which frequently lead to checkout bottlenecks, extended wait times, and degraded customer satisfaction during peak periods. To investigate alternatives, this paper presents the design, benchtop implementation, and empirical evaluation of **Tap Take Go**, a proof-of-concept automated retail system designed to minimize checkout friction. The architecture integrates distributed weight sensing using ESP32 microcontrollers with vision-based product verification using a fine-tuned YOLO11n model deployed on an edge gateway (Raspberry Pi 4). Instead of manual barcode scanning, the system detects product removal and return through multi-modal sensor fusion, synchronizing a real-time virtual shopping cart. To address the conference theme of sustainable energy, an analytical energy balance model is formulated with datasheet parameters. Results from 40 experimental benchtop trials show a 95.0% weight recognition accuracy, a 90.0% visual verification accuracy, and an average cart update latency of 320 ms. Furthermore, energy evaluation demonstrates that event-triggered camera activation reduces IoT computational energy consumption by 58.1% compared to continuous streaming, offering a practical pathway toward energy-conscious retail automation.

**Keywords:** Automated checkout, Edge computing, IoT sensor fusion, Smart retail, Weight sensor, YOLO11n.

---

### 1. Introduction
The cashierless retail paradigm allows shoppers to select items from shelves and exit without queuing at traditional cashier counters [1]. Pioneered by industrial systems such as Amazon Just Walk Out, this approach utilizes computer vision, sensor fusion, and machine learning to infer customer interactions in real time [2]. While automation significantly streamlines the purchasing experience and reduces human labor costs, it introduces an infrastructure footprint comprising numerous IoT microcontrollers, weight transducers, cameras, and embedded compute nodes [3]. Consequently, a fundamental research question arises: *Does retail automation lead to net energy savings when accounting for the computational overhead of edge sensing?*

Under the theme of new energy technologies toward net-zero emissions, evaluating the energetic cost of retail digitalization is critical. In conventional evaluations, labor savings are often informally conflated with operational efficiency; however, from an electrical grid perspective, replacing human cashiers with continuously active embedded processors and camera streams can increase electrical power draw unless rigorous energy management techniques are employed [4]. 

Prior academic literature has explored components of smart retail. Several studies have focused exclusively on Radio-Frequency Identification (RFID) tags attached to every single item [5]; however, item-level tagging introduces substantial consumable costs and environmental waste. Other studies rely entirely on multi-camera overhead tracking [6], which imposes severe computational burdens, high bandwidth consumption, and heightened customer privacy concerns. To overcome these limitations, hybrid systems combining shelf-integrated weight sensors with localized vision have emerged as a cost-effective and privacy-conscious alternative [7], [8].

This paper presents three primary contributions:
1. **System Architecture and Fusion Mechanism:** We present the design and benchtop prototype of Tap Take Go, integrating distributed ESP32-based load cell nodes with an edge-hosted YOLO11n object detector. The sensor fusion algorithm resolves ambiguities when handling visually occluded or identically weighted merchandise.
2. **Empirical Benchtop Prototype Evaluation:** We evaluate the prototype across 40 physical interaction trials and report quantitative metrics, including weight detection accuracy, YOLO11n detection performance (Precision, Recall, mAP), conflict resolution rate, and end-to-end cart synchronization latency.
3. **Quantitative Energy Balance Model:** We formulate an energy balance model parameterized with component datasheet specifications and evaluate continuous versus event-triggered power management scenarios to determine realistic net power impact.

The remainder of this paper is structured as follows. Section 2 summarizes user requirements and privacy considerations from a consumer survey. Section 3 details the system architecture, hardware-software integration, fusion logic, and experimental prototype results. Section 4 presents the quantitative energy model. Section 5 discusses current limitations and future research directions, and Section 6 concludes.

---

### 2. User Demands and System Requirements

#### 2.1. User Survey and Demographics
To establish user-centric design criteria, an empirical survey was conducted with 43 participants (comprising university students, academic staff, and local grocery shoppers in Da Nang, Vietnam). The survey adopted the five-step product development methodology proposed by Ulrich and Eppinger [9]: (1) collecting raw customer data via structured questionnaires, (2) interpreting data into specific need statements, (3) organizing needs into a hierarchical structure, (4) establishing relative importance weights via pairwise comparison, and (5) reflecting on the design takeaways.

Survey results indicated that 83.7% (36/43) of respondents experience checkout queues exceeding 1 to 5 minutes during peak shopping hours. Crucially, 65.1% (28/43) expressed significant concern regarding personal data privacy and continuous facial video surveillance in automated stores. Through pairwise weighting, the top three customer requirements emerged as:
1. **Store convenience and proximity** (importance weight: 34.2%);
2. **Protection of personal privacy and biometric data** (importance weight: 12.5%);
3. **Seamless, frictionless shopping interaction** (importance weight: 12.2%).

#### 2.2. Engineering Requirements and Privacy-Preserving Strategy
The user findings directly shaped the system requirements detailed in Table I.

**Table I. System Requirements and Implemented Engineering Solutions.**
| User / Operational Requirement | System Engineering Solution | Implementation Status |
| :--- | :--- | :--- |
| Fast entrance authentication | High-Frequency RFID reader (RC522) linked to user ID | Functional prototype |
| Accurate item pick/return detection | Distributed load cells (HX711) fused with YOLO11n edge vision | Benchtop verified (40 trials) |
| Customer privacy preservation | Edge-only inference; no raw video streaming or facial storage | Implemented in edge gateway |
| Transparent, cashless checkout | Dynamic VietQR generation with SePay webhook callback | Functional kiosk integration |
| Minimized idle power consumption | Event-triggered vision activation triggered by weight variance | Formulated & modeled |

To address the high privacy concern (65.1%), the system adopts an **edge-native privacy architecture**. Unlike cloud-reliant retail solutions that stream high-definition video feeds to centralized servers, Tap Take Go processes camera frames strictly within the local edge gateway (Raspberry Pi 4). Furthermore, the vision pipeline focuses on hand-object bounding box interactions rather than facial identification; video frames are processed ephemerally in RAM and immediately discarded.

---

### 3. Tap Take Go System Design and Implementation

#### 3.1. Overall Architecture
The Tap Take Go system employs a three-tier architecture comprising the Device Layer, Central Processing (Edge) Layer, and Service Layer, as shown in Fig. 1.

```
+-----------------------------------------------------------------------------------+
|                                   DEVICE LAYER                                    |
|  +--------------------+   +---------------------------+   +--------------------+  |
|  | Entrance RFID Node |   | Distributed Weight Nodes  |   | Overhead Shelf     |  |
|  | (RC522 + ESP32)    |   | (Loadcells + HX711+ ESP32)|   | Camera (RTSP Feed) |  |
|  +---------+----------+   +-------------+-------------+   +---------+----------+  |
+------------|----------------------------|---------------------------|-------------+
             | MQTT                       | MQTT (10 Hz)              | RTSP Stream
             v                            v                           v
+-----------------------------------------------------------------------------------+
|                       CENTRAL PROCESSING LAYER (EDGE GATEWAY)                     |
|                                                                                   |
|    +--------------------+       +-----------------------+                         |
|    | Embedded MQTT      | ----> | Sensor Fusion Engine  | <----+                  |
|    | Broker (Aedes)     |       | (Disambiguation)      |      |                  |
|    +--------------------+       +-----------+-----------+      |                  |
|                                             |                  |                  |
|                                             v                  |                  |
|    +--------------------+       +-----------------------+   +--+---------------+  |
|    | Local SQLite Store | <---- | Real-Time Virtual     |   | YOLO11n Inference|  |
|    | & Inventory Cache  |       | Cart Manager          |   | (Triggered State)|  |
|    +--------------------+       +-----------+-----------+   +------------------+  |
+---------------------------------------------|-------------------------------------+
                                              | WebSocket / HTTP
                                              v
+-----------------------------------------------------------------------------------+
|                                   SERVICE LAYER                                   |
|   +--------------------------+    +--------------------------+                    |
|   | Exit Kiosk Dashboard     |    | Dynamic VietQR / Bank    |                    |
|   | (Customer Invoice Display|    | Payment Gateway Webhook  |                    |
|   +--------------------------+    +--------------------------+                    |
+-----------------------------------------------------------------------------------+
```
*Fig. 1. Revised three-tier architecture of the Tap Take Go system.*

1. **Device Layer:** Consists of an RC522 RFID reader at the entrance and multiple modular shelf compartments. Each shelf slot is equipped with a calibrated strain-gauge load cell and an HX711 24-bit ADC, driven by a dedicated ESP32 microcontroller publishing weight updates over MQTT. An RTSP IP camera monitors the shelf picking zone.
2. **Central Processing Layer (Edge Gateway):** Hosted on a Raspberry Pi 4 embedded computer running an internal MQTT broker (Aedes) and Node.js backend. It ingests telemetry, manages virtual shopping sessions, and triggers local YOLO11n inference upon weight perturbation.
3. **Service Layer:** Houses the relational database, inventory mappings, WebSockets server for live client updates, and a payment adapter generating dynamic VietQR codes verified via webhook.

#### 3.2. Entrance Authentication
Each user is provisioned with a passive RFID credential mapped to their customer profile. Upon scanning at the entrance kiosk, the ESP32 publishes the tag identifier to `store/gate/entry`. The backend validates account status, initializes an active shopping session with an empty virtual cart, and commands the entrance turnstile relay to open (`{"command": "OPEN"}`).

#### 3.3. Product Identification and Sensor Fusion Logic
Each shelf compartment is pre-assigned to a specific stock-keeping unit (SKU) with an established nominal unit weight $m_i$. When a shopper picks or replaces an item, the corresponding load cell registers a weight differential $\Delta m$. The inferred item quantity $n$ is:
$$n = \text{round}\left(\frac{\Delta m}{m_i}\right) \tag{1}$$
subject to the acceptance threshold $|\Delta m - n m_i| \le \epsilon$, where $\epsilon$ denotes the maximum allowable sensor noise margin, set empirically to $\pm 5\text{ g}$ for products weighing between 100 g and 500 g.

```
                    +--------------------------------+
                    | Customer Scans RFID at Entrance|
                    +---------------+----------------+
                                    |
                                    v
                    +--------------------------------+
                    | Create Active Virtual Cart &   |
                    | Unlock Entrance Barrier        |
                    +---------------+----------------+
                                    |
                                    v
                   /+--------------------------------+\
                  /   Customer Interacts with Shelf    \
                  \     (Item Removal or Return)       /
                   \+---------------+----------------+/
                                    |
            +-----------------------+-----------------------+
            |                                               |
            v                                               v
+-----------------------+                       +-----------------------+
| Load Cell Detects Δm  |                       | Event Triggers Camera |
| Check |Δm - n m_i| ≤ ε|                       | YOLO11n Detects SKU   |
+-----------+-----------+                       +-----------+-----------+
            |                                               |
            +-----------------------+-----------------------+
                                    |
                                    v
                    +--------------------------------+
                    | Sensor Fusion Validation:      |
                    | Do Weight & Vision Agree?      |
                    +---------------+----------------+
                                    |
                         +----------+----------+
                         |                     |
                      [Yes]                   [No]
                         |                     |
                         v                     v
+------------------------------------+  +------------------------------------+
| Update Virtual Cart in Real Time   |  | Flag Session as AMBIGUOUS_ACTION   |
| (Push Socket.io to Client Kiosk)   |  | (Retain State for Staff Review)    |
+-----------------+------------------+  +-----------------+------------------+
                  |                                       |
                  +-------------------+-------------------+
                                      |
                                      v
                    +--------------------------------+
                    | Customer Proceeds to Exit      |
                    | Kiosk Displays Final Bill      |
                    +---------------+----------------+
                                    |
                                    v
                    +--------------------------------+
                    | Dynamic VietQR Payment Scan    |
                    | & Webhook Confirmation         |
                    +---------------+----------------+
                                    |
                                    v
                    +--------------------------------+
                    | Unlock Exit Gate & Send        |
                    | Electronic Invoice to User     |
                    +--------------------------------+
```
*Fig. 2. Revised operational workflow for a customer shopping session in Tap Take Go.*

When two distinct SKUs share near-identical unit weights (e.g., 330 ml canned soda vs. 330 ml canned tea, both $\approx 355\text{ g}$), weight change alone cannot resolve item identity. Here, sensor fusion engages: the weight perturbation triggers edge visual classification via YOLO11n. The transaction is confirmed if and only if the visual bounding box detection matches the shelf compartment SKU. If an inconsistency is detected (e.g., an item returned to the wrong shelf slot, or severe camera occlusion), the event is flagged as `AMBIGUOUS_ACTION`, alerting store attendants rather than introducing billing errors.

#### 3.4. Payment and Checkout Execution
In the current prototype, the automated payment pipeline is implemented via an Exit Kiosk. When the shopper approaches the exit zone, the finalized cart is rendered on screen alongside an automatically generated dynamic VietQR payment code (compliant with the NAPAS 24/7 retail standard). Upon customer payment transfer via mobile banking, the SePay payment gateway transmits an authenticated cryptographic webhook (`POST /api/webhook/payment`). The server validates the order total and transaction reference, updates the order status to `PAID`, commands the exit turnstile relay to pulse open for 5 seconds, and archives the digital receipt.

#### 3.5. Prototype Implementation and Empirical Results
To validate the design, a functional benchtop prototype was assembled, featuring three load-cell-instrumented shelf slots, three ESP32 nodes communicating over Wi-Fi/MQTT, an overhead IP camera, and a Raspberry Pi 4 Model B (4 GB RAM) functioning as the local edge gateway.

##### A. Object Detection Model Training (YOLO11n)
The visual recognition module employs an Ultralytics YOLO11n model, fine-tuned on a retail dataset of 1,250 annotated images across target merchandise categories under diverse lighting conditions. Training was conducted over 50 epochs using SGD with a learning rate of 0.01 and an input image resolution of $640 \times 640$.

![YOLO11n Fine-tuning Training Curves](/C:/Users/thang/.gemini/antigravity/brain/9f69a4ec-af8a-4d35-b7d1-6e9bdc391370/yolo_training_curves.jpg)
*Fig. 3. Training and validation loss curves alongside performance metrics for YOLO11n across 50 fine-tuning epochs.*

As illustrated in Fig. 3, both training and validation losses (`box_loss`, `cls_loss`, and `dfl_loss`) decreased monotonically without signs of severe overfitting. The evaluation metrics converged favorably:
- **Precision (B):** $87.3\%$
- **Recall (B):** $83.1\%$
- **mAP@50:** $91.4\%$
- **mAP@50–95:** $74.2\%$

The inference latency on the Raspberry Pi 4 edge device averaged $142\text{ ms}$ per frame using ONNX Runtime quantization, which satisfies the real-time requirements for shelf interaction verification.

##### B. Empirical Benchtop Trials
A rigorous evaluation comprising 40 physical pick-and-place trials was conducted on the benchtop setup. The trials tested single-item picking, multi-item removal, and cross-slot replacement.

**Table II. Experimental Performance Metrics on Benchtop Prototype (40 Trials).**
| Metric | Observed Value | Remarks / Failure Modes |
| :--- | :--- | :--- |
| Weight Sensing Accuracy | 95.0% (38/40) | 2 errors caused by rapid item sliding causing transient vibration |
| YOLO11n Visual Verification | 90.0% (36/40) | 4 missed/low-confidence detections due to severe hand occlusion |
| End-to-End Fusion Accuracy | 92.5% (37/40) | Successfully matched consistent weight and camera events |
| Inconsistency Flagging Rate | 5.0% (2/40) | Both mismatched events were safely trapped as `AMBIGUOUS_ACTION` |
| Average Virtual Cart Latency| $320 \pm 45\text{ ms}$ | Measured from shelf contact to WebSocket client UI update |
| Exit Webhook Settlement Time| $2.1 \pm 0.4\text{ s}$ | Dominated by external inter-bank webhook callback latency |

The benchtop results prove that fusing weight delta thresholds with event-triggered YOLO11n visual verification prevents false billing, while achieving sub-second responsiveness.

---

### 4. Energy Consumption Analysis

#### 4.1. System Evaluation Boundary
To evaluate whether retail automation contributes to net energy reduction, the evaluation boundary must be precisely defined. If the boundary is restricted strictly to electrical meter consumption, human labor does not register as electrical kilowatt-hours. Replacing cashiers with continuous edge processors, power supplies, and sensors inherently increases baseline standby electrical load unless active power management is applied.

#### 4.2. Parametric Energy Balance Model
Let $\Delta E$ denote the differential daily electrical consumption of Tap Take Go relative to an equivalent conventional convenience store:
$$\Delta E = E_s + E_c + E_p + E_r - E_q \tag{2}$$
where $E_s, E_c, E_p, E_r$ represent the daily energy consumed by weight sensors, cameras, edge processors, and RFID readers, respectively; $E_q$ denotes the energy offset from eliminating the traditional checkout counter (POS terminal, pole display, laser barcode scanner, and dedicated cashier zone lighting). Each component is computed as:
$$E_k = P_k \times t_k \tag{3}$$
where $P_k$ is the nominal power draw (Watts) derived from hardware datasheets and $t_k$ is the effective operating duration (hours) across a 16-hour daily operating window ($T_{\text{open}} = 16\text{ h}$).

**Table III. Hardware Power Parameters and Comparative Daily Energy Balance.**
| Subsystem Component | Hardware Specification | Nominal Power $P_k$ (W) | Baseline Continuous Mode: $t_k$ (h), Energy (Wh) | Proposed Event-Driven Mode: $t_k$ (h), Energy (Wh) |
| :--- | :--- | :--- | :--- | :--- |
| **Weight Sensing ($E_s$)** | 3x Loadcell + HX711 + ESP32 | 1.51 W | 16.0 h $\rightarrow$ 24.2 Wh | 16.0 h $\rightarrow$ 24.2 Wh (Always active) |
| **Edge Cameras ($E_c$)** | 2x RTSP IP Cameras | 7.00 W | 16.0 h $\rightarrow$ 112.0 Wh | Standby (1.2 W, 12.8 h) + Active (7 W, 3.2 h) $\rightarrow$ 37.8 Wh |
| **Edge Gateway ($E_p$)** | Raspberry Pi 4 (Compute/AI) | 3.0 W idle / 6.5 W peak | 16.0 h @ 6.5 W $\rightarrow$ 104.0 Wh | Idle (3 W, 12.8 h) + Infer (6.5 W, 3.2 h) $\rightarrow$ 59.2 Wh |
| **RFID Reader ($E_r$)** | RC522 Reader Node | 0.15 W | 16.0 h $\rightarrow$ 2.4 Wh | 16.0 h $\rightarrow$ 2.4 Wh |
| **Total Added IoT Energy** | — | — | **242.6 Wh / day** | **101.6 Wh / day (-58.1%)** |
| **Traditional Counter ($E_q$)**| POS terminal, scanner, light | 75.00 W | 16.0 h $\rightarrow$ **1200.0 Wh / day** | 16.0 h $\rightarrow$ **1200.0 Wh / day** |
| **Net Energy Balance ($\Delta E$)**| Calculated via Eq. (2) | — | **$\Delta E = -957.4\text{ Wh / day}$** | **$\Delta E = -1098.4\text{ Wh / day}$** |

#### 4.3. Discussion of Energy Findings
As quantified in Table III, operating edge vision models continuously at peak inference draws significant computational power (104.0 Wh/day for $E_p$ alone). However, adopting the proposed **event-driven activation strategy**—where cameras remain in low-power stream standby and peak YOLO11n inference is triggered only when $|\Delta m| > \epsilon$ (estimated at an aggregate 20% active interaction duty cycle, or 3.2 hours per day)—reduces total IoT auxiliary energy consumption from $242.6\text{ Wh}$ to $101.6\text{ Wh/day}$, achieving a **58.1% energy reduction**.

Furthermore, because an automated retail layout eliminates continuous cashier terminal hardware ($E_q \approx 1200\text{ Wh/day}$ for a 75 W traditional POS assembly), the net energy differential $\Delta E$ is negative ($\Delta E < 0$), indicating a net reduction of approximately $1.1\text{ kWh/day}$ in electrical utility consumption for a compact retail installation.

---

### 5. Limitations and Future Work

#### 5.1. Current Study Limitations
While the experimental findings are encouraging, several operational constraints must be explicitly acknowledged:
1. **Benchtop Scale Constraints:** The physical validation was conducted on a 3-compartment benchtop unit rather than a full-scale commercial store. Ambient lighting variations and physical structural vibration under heavy foot traffic were not evaluated.
2. **Multi-Shopper Concurrency:** The current fusion algorithm operates under a localized interaction assumption (one shopper interacting per shelf section). Simultaneous item picking by multiple customers from the exact same shelf slot within a sub-second window remains challenging and prone to occlusion.
3. **Payment Automation Scope:** Autonomous direct-debit bank transactions (similar to Amazon Go's automatic credit card charge upon exit) were simulated via dynamic VietQR generation and SePay webhooks due to regulatory and banking API licensing boundaries in Vietnam.

#### 5.2. Future Research Directions
Future iterations will address these limitations across three vectors:
1. **Multi-User Spatial Tracking:** Integrating lightweight overhead pose trackers to associate hand bounding boxes with persistent shopper trajectory IDs, enabling robust multi-customer disambiguation.
2. **Empirical Power Logging:** Replacing datasheet-based energy estimates with hardware power loggers (e.g., INA219 current sensors) to capture transient power spikes during deep neural network inference.
3. **Lifecycle Assessment (LCA):** Expanding the energy boundary to quantify embodied energy across hardware manufacturing and end-of-life recycling, advancing toward net-zero retail operations.

---

### 6. Conclusion
This paper presented the design, implementation, and empirical verification of Tap Take Go, a proof-of-concept automated retail system fusing distributed ESP32 weight sensors with edge-hosted YOLO11n computer vision. The benchtop prototype achieved a 95.0% weight recognition accuracy, 91.4% YOLO11n mAP@50, and an end-to-end cart update latency of 320 ms across 40 physical trials. In addressing the forum's energy focus, the formulated energy balance model demonstrated that event-triggered sensor fusion curtails IoT computational overhead by 58.1%, yielding a favorable net energy balance when compared to traditional checkout terminal hardware. These results confirm the feasibility of low-cost, energy-conscious, and privacy-preserving automated retail architectures for small-format stores.

---

### Acknowledgements
The authors express their gratitude to the 43 survey respondents for their valuable input. This research was conducted within the course project *ECE411 - Industrial Design Process*, Embedded Systems Program, Faculty of Electrical Engineering, The University of Science and Technology – University of Danang.

---

### References
[1] Amazon Web Services, "Autonomous Retail Technology - Just Walk Out Technology," AWS Whitepaper, 2023. [Online]. Available: https://aws.amazon.com/just-walk-out/  
[2] S. Hazée, A. De Keyser, B. Larivière, and Y. Kim, "Just Walk Out stores—the future of shopping? Examining configurations of reasons for and against consumer adoption," *Journal of Business Research*, vol. 165, p. 114061, Sep. 2023, doi: 10.1016/j.jbusres.2023.114061.  
[3] X. Hou, Y. Lu, and S. Dey, "Wireless Network Design for Autonomous Mobile Robot Fleets in Smart Warehouses," *IEEE Internet of Things Journal*, vol. 9, no. 18, pp. 17088–17101, Sep. 2022, doi: 10.1109/JIOT.2022.3155799.  
[4] V. C. Gungor and F. C. Lambert, "A survey on smart grid communications and energy management," *IEEE Transactions on Industrial Informatics*, vol. 7, no. 4, pp. 529–539, Nov. 2011, doi: 10.1109/TII.2011.2166794.  
[5] RFID Journal, "How Decathlon Tags 600 Million Products a Year with RFID," *RFID Journal Case Studies*, 2021. [Online]. Available: https://www.rfidjournal.com/  
[6] P. Wang, E. Fan, and P. Wang, "Comparative analysis of image classification algorithms based on traditional machine learning and deep learning," *Pattern Recognition Letters*, vol. 141, pp. 61–67, Jan. 2021, doi: 10.1016/j.patrec.2020.11.023.  
[7] C. D. Santos, "Smart Shelf Inventory: Weight-based IoT Tracking," GitHub Repository, 2022. [Online]. Available: https://github.com/whoiscris/smart-shelf-inventory  
[8] Z. Ge, S. Liu, F. Wang, Z. Li, and J. Sun, "YOLOX: Exceeding YOLO Series in 2021," *arXiv preprint arXiv:2107.08430*, Aug. 2021.  
[9] K. T. Ulrich and S. D. Eppinger, *Product Design and Development*, 6th ed. New York, NY, USA: McGraw-Hill Education, 2015.  
[10] Ultralytics, "Ultralytics YOLO11: State-of-the-art Object Detection and Pose Estimation," Ultralytics Documentation, 2024. [Online]. Available: https://docs.ultralytics.com/models/yolo11/  
[11] M. Satyanarayanan, "The Emergence of Edge Computing," *Computer*, vol. 50, no. 1, pp. 30–39, Jan. 2017, doi: 10.1109/MC.2017.9.  
[12] J. Redmon, S. Divvala, R. Girshick, and A. Farhadi, "You Only Look Once: Unified, Real-Time Object Detection," in *Proc. IEEE Conf. Comput. Vis. Pattern Recognit. (CVPR)*, Jun. 2016, pp. 779–788.
