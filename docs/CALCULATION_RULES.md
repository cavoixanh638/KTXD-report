# QUY TẮC TÍNH TOÁN VÀ TRUY VẾT DỮ LIỆU (CALCULATION RULES & TRACE)

> **Dự án:** KTXH Offline Report (`cavoixanh638/KTXD-report`)  
> **Tài liệu quy phạm chủ quản:** `docs/specs/KTXH_OFFLINE_MASTER_SPEC_V2_2_CURRENT.md` (§3, §3.4, §6, §6A, §6A.1..6A.4)  
> **Kế hoạch triển khai:** `docs/plans/PHASE_1_RESULT_TEMPLATE.md` (§2, §5, §6, §8)  
> **Các bài kiểm thử liên quan:** T01–T07, T41–T48, T53–T58, T59–T65  
> **Phiên bản:** V2.2 — Ban hành cho Cổng PH1 & PH2

---

## 1. Nguyên tắc cốt lõi: Tính Benchmark Tổng trên Tổng

### 1.1 Định nghĩa công thức chuẩn

Mọi tỷ lệ tổng gộp (Benchmark) trong toàn bộ hệ thống bắt buộc phải được tính toán theo phương pháp **Tổng tử số trên Tổng mẫu số** trong cùng phạm vi và kỳ báo cáo:

$$\text{Tỷ lệ Benchmark} = \frac{\sum_{i \in \text{Phạm vi}} \text{Tử số}_i}{\sum_{i \in \text{Phạm vi}} \text{Mẫu số}_i} \times 100$$

> **NGHIÊM CẤM:** Tuyệt đối không lấy trung bình cộng các tỷ lệ của từng địa phương:
> $$\text{Tỷ lệ Benchmark} \neq \frac{1}{N} \sum_{i=1}^{N} \text{Tỷ lệ}_i$$
> Việc lấy trung bình cộng tỷ lệ sẽ gây sai lệch nghiêm trọng về mặt thống kê và kinh tế do không tính đến quy mô vốn/ngân sách của từng đơn vị.

### 1.2 Các mốc so sánh chuẩn trong bộ dữ liệu tham chiếu

1. **Giải ngân đầu tư công (DISB):**
   - Mốc 114 địa phương: $\frac{\sum_{13}^{126} I}{\sum_{13}^{126} F} = \frac{10.434.921,777}{15.550.923,159} = \mathbf{67,10\%}$.
   - Mốc toàn thành phố: $I7 / F7 = \frac{31.833.882,636}{46.150.296,085} \approx 68,98\%$.
   - Mốc toàn thành phố loại trừ khoản ngoài kế hoạch (dòng 145): $\frac{31.833.882,636 - 251.163}{46.150.296,085} \approx 68,43\%$.
   - Mức vốn giao bình quân một địa phương: $\frac{\sum F_{114}}{114} = \frac{15.550.923,159}{114} \approx \mathbf{136,412\text{ tỷ đồng}}$.

2. **Thu ngân sách nhà nước (REV):**
   - Nguồn chỉ có dữ liệu của **113 địa phương** (thiếu Đặc khu Bạch Long Vĩ).
   - Tỷ lệ tổng thu so với dự toán năm: $\frac{\sum I}{\sum C} = \frac{28.550.929,455}{25.651.713} \approx \mathbf{111,30\%}$.
   - Tỷ lệ thu tiền đất so với dự toán năm: $\frac{\sum R}{\sum D} = \frac{9.777.655,455}{7.182.893} = \mathbf{136,12\%}$ (khớp ô $Y10$).
   - Tỷ lệ thu tiền đất so với kế hoạch kỳ 10 tháng: $\frac{\sum R}{\sum G} = \frac{9.777.655,455}{4.823.476} = \mathbf{202,71\%}$ (khớp ô $AB10$).
   - Tỷ lệ thu không gồm đất so với dự toán năm: $\frac{\sum W}{\sum E} = \frac{28.550.929,455 - 9.777.655,455}{25.651.713 - 7.182.893} = \frac{18.773.274}{18.468.820} \approx \mathbf{101,65\%}$ (khớp ô $Z10$).
   - Mốc REV trong hồ sơ giải trình phải ghi rõ phạm vi: *"113 địa phương có dữ liệu (thiếu Bạch Long Vĩ)"*. Nhãn bảng chính ghi 114 theo quy ước trình bày, không nâng phạm vi phép tính.

3. **Giải phóng mặt bằng (GPMB):**
   - Nguồn chỉ có dữ liệu của **108 địa bàn** (thiếu 6 địa bàn).
   - Tỷ lệ hoàn thành theo diện tích: $\frac{\sum I}{\sum D} = \frac{39.960.463,6}{55.398.165} \approx \mathbf{72,13\%}$.
   - Mốc GPMB phải gắn nhãn: *"108 địa bàn có dữ liệu, cờ PARTIAL_AGGREGATE do còn 3 dự án thiếu dữ liệu"*.

---

## 2. Quy tắc R04: Xử lý Mẫu số bằng 0 (Zero Denominator)

Quy tắc R04 phân định rạch ròi 3 bài toán độc lập:
1. Đọc và phân loại trạng thái dữ liệu nguồn (`ZERO` vs `MISSING` vs `FORMULA_ERROR`).
2. Đánh giá tỷ lệ của **một địa phương riêng lẻ**.
3. Tính tỷ lệ Benchmark cho **một tập hợp nhiều địa phương**.

### 2.1 Cấp địa phương riêng lẻ

Khi tính tỷ lệ $\frac{A_i}{B_i}$ tại dòng địa phương $i$:
- Nếu $B_i = 0$ (số 0 hợp lệ được ghi rõ trong nguồn) và $A_i > 0$:
  - Phép chia toán học không xác định.
  - Trạng thái trả về: `DENOMINATOR_ZERO`.
  - Hiển thị trên báo cáo:
    - Đối với so sánh năm: Chuỗi văn bản **"Phát sinh ngoài dự toán"**.
    - Đối với so sánh kỳ: Chuỗi văn bản **"Phát sinh ngoài kế hoạch"**.
  - **CẤM:** Không được gán là `0%`, không gán `Infinity%`, không báo lỗi `#DIV/0!`.
- Nếu $B_i = 0$ và $A_i = 0$: Hiển thị **"Không có cơ sở tính tỷ lệ"**.

### 2.2 Cấp tổng hợp Benchmark tập hợp

- **Điều kiện tham gia tổng gộp:** Dòng địa phương $i$ có cả tử số $A_i$ và mẫu số $B_i$ là số hợp lệ.
- **Dòng có $B_i = 0$ là HỢP LỆ:** Dòng có $B_i = 0$ và $A_i > 0$ **bắt buộc phải tham gia vào cả hai phép cộng tổng**:
  - Đóng góp vào tổng tử số: $+ A_i$ (toàn bộ số tiền thực tế phát sinh ngoài dự toán/kế hoạch).
  - Đóng góp vào tổng mẫu số: $+ 0$.
- Trạng thái `DENOMINATOR_ZERO` ở cấp dòng **tuyệt đối không phải lý do để đưa dòng đó vào danh sách loại trừ (`excludedRecordIds`)** của Benchmark.
- Phép kiểm tra mẫu số $= 0$ chỉ được thực hiện trên **tổng mẫu số sau khi gộp** $\sum B_i$:
  - Nếu $\sum B_i > 0$: Tính tỷ lệ bình thường $\frac{\sum A_i}{\sum B_i}$.
  - Nếu $\sum B_i = 0$: Trả về `DENOMINATOR_ZERO` cho cả nhóm (vẫn hiển thị tổng tiền thực thu $\sum A_i$).

### 2.3 Bằng chứng đối chứng dữ liệu thực tế (Test T53–T58)

Trong tệp `REV_10M_2026`, có các địa phương không được giao dự toán/kế hoạch thu đất nhưng thực tế vẫn phát sinh nguồn thu:

| Chỉ tiêu tỷ lệ | Công thức & Ô tổng nguồn | Danh sách dòng $B_i = 0, A_i > 0$ | Tổng thu $R$ nhóm $B_i=0$ | Tử số toàn nguồn $\sum R$ | Mẫu số toàn nguồn $\sum B$ | Tỷ lệ chuẩn xác | Tỷ lệ sai nếu loại dòng $B_i=0$ |
|---|:---:|---|---:|---:|---:|---:|---:|
| **Thu đất / Dự toán năm** (`REV_LAND_RATE_Y`) | $R / D$ (ô $Y10$) | D15, D26, D42, D57, D114 | **269.290 triệu** | 9.777.655,455 | 7.182.893 | **136,12%** | 132,38% (Sai do mất 269.290 triệu tử số) |
| **Thu đất / Kế hoạch 10 tháng** (`REV_LAND_RATE_P`) | $R / G$ (ô $AB10$) | G15, G26, G28, G42, G57, G114 | **304.790 triệu** | 9.777.655,455 | 4.823.476 | **202,71%** | 196,39% (Sai do mất 304.790 triệu tử số) |

> **Chi tiết các địa phương phát sinh ngoài dự toán/kế hoạch thu đất:**
> - Dòng 15: Huyện Tiên Lãng ($R = 218.436$ triệu đồng, $D = 0, G = 0$)
> - Dòng 26: Phường Việt Khê ($R = 10.932$ triệu đồng, $D = 0, G = 0$)
> - Dòng 28: Xã An Khánh ($R = 35.500$ triệu đồng, $D = 100.000, G = 0$ $\rightarrow$ phát sinh ngoài kế hoạch kỳ)
> - Dòng 42: Xã Vĩnh Thuận ($R = 18.704$ triệu đồng, $D = 0, G = 0$)
> - Dòng 57: Xã Hồng An ($R = 18.921$ triệu đồng, $D = 0, G = 0$)
> - Dòng 114: Xã Hùng Thắng ($R = 2.297$ triệu đồng, $D = 0, G = 0$)

Tất cả các dòng trên phải xuất hiện trong mảng `zeroDenominatorContributors` của `CalculationTrace`.

---

## 3. Quy tắc Cân đối ngang DISB (`PASS_WITH_MISSING_COMPONENTS`)

### 3.1 Ba đẳng thức cân đối

Nguồn giải ngân `DISB_20261015` có 3 mối quan hệ cân đối cấu trúc giữa cột tổng và các cột thành phần:
1. $F = G + H$ (Kế hoạch vốn sau điều chỉnh = Khối TP + Khối xã)
2. $I = J + K$ (Giải ngân tổng số = Khối TP + Khối xã)
3. $I = L + M + N$ (Giải ngân tổng số = Xây lắp/tư vấn/QLDA + Bồi thường GPMB + Khác)

### 3.2 Quy tắc xử lý 296 ô trống

- Bảng tính gốc có 296 ô để trống (null) tại các cột $G$ (67), $J$ (67), $M$ (60), $N$ (102) nằm rải rác trên 104 dòng địa phương.
- Trong bảng số liệu báo cáo: Giữ nguyên trạng thái `MISSING`, hiển thị *"Chưa có số liệu"*. Tuyệt đối không tự ý điền số 0.
- **Khi thực hiện kiểm tra cân đối nội bộ (Identity Check):**
  - Cho phép coi các ô `MISSING` như phần tử trung hòa phép cộng (giá trị 0) **có kiểm soát**.
  - **Điều kiện để được công nhận cân đối:**
    1. Ô tổng ($F$ hoặc $I$) là số hợp lệ.
    2. Có ít nhất một cột thành phần là số hợp lệ.
    3. Không có bất kỳ cột thành phần nào bị lỗi công thức (`FORMULA_ERROR`) hoặc không thể đọc số (`INVALID`).
    4. Tổng các thành phần số đã ghi nhận khớp với ô tổng trong dung sai sai số $|\Delta| \le 10^{-5}$ triệu đồng.
  - Khi thỏa mãn cả 4 điều kiện: Trả về trạng thái **`PASS_WITH_MISSING_COMPONENTS`** kèm danh sách địa chỉ các ô thiếu.
  - Nếu tất cả thành phần đều trống hoặc tổng không khớp: Gắn trạng thái `FAIL`.
  - Giá trị suy diễn này **chỉ dùng cho kiểm tra cân đối, không được dùng làm số liệu báo cáo hoặc tham gia phép chia**.

---

## 4. Quy tắc `PARTIAL_AGGREGATE` của GPMB

### 4.1 Phương pháp tỷ lệ duy nhất

- Tỷ lệ hoàn thành giải phóng mặt bằng của một địa bàn hoặc một nhóm dự án **chỉ được phép tính theo một phương pháp duy nhất**:
  $$\text{Tỷ lệ GPMB} = \frac{\sum I_{\text{dự án đã ghi nhận}}}{\sum D_{\text{dự án phải GPMB}}} \times 100$$
- **Tuyệt đối không sử dụng bình quân tỷ lệ dự án $M$**: Cột $M$ trên dòng tổng địa bàn trong file cũ (ví dụ ô M105 Kinh Môn = 100% trong khi diện tích thực chỉ đạt 84,51%) là minh chứng của phương pháp tính sai trong quá khứ, không được dùng làm số liệu báo cáo.

### 4.2 Xử lý 3 dự án thiếu dữ liệu kết quả $I$

- Ba dòng dự án:
  - Dòng 107 (Phường Kinh Môn): $D = 5.050\text{ m}²$
  - Dòng 173 (Phường Tân Hưng): $D = 1.190\text{ m}²$
  - Dòng 365 (Xã Kiến Hưng): $D = 5.219\text{ m}²$
  - Tổng diện tích phải GPMB: $11.459\text{ m}²$.
- **Nguyên tắc xử lý:**
  - Giữ nguyên diện tích phải GPMB $D$ trong mẫu số gộp.
  - Tại ô $I$ của dự án: Giữ trạng thái `MISSING`, không đóng góp vào tử số gộp, **không tự biến $I$ thành 0**.
  - Tỷ lệ gộp của địa bàn (hoặc benchmark toàn bộ) được gắn trạng thái chất lượng **`PARTIAL_AGGREGATE`**.
  - Nhãn hiển thị bắt buộc: *"Tỷ lệ theo diện tích đã ghi nhận, còn dự án thiếu dữ liệu"*.
  - Hệ thống không tự động đưa ra kết luận đánh giá hoàn thành đối với các địa phương mang cờ `PARTIAL_AGGREGATE`, trừ khi người dùng chủ động phê duyệt kèm lý do xác nhận.

---

## 5. Cấu trúc Hồ sơ phép tính (`CalculationTrace`)

Mọi con số hiển thị trên giao diện hoặc xuất ra tệp XLSX/PDF đều phải thuộc một trong hai loại:
1. **`SOURCE_VALUE` (Giá trị đọc trực tiếp từ nguồn):** Chứa thông tin xuất xứ tệp, sheet, ô, mã băm SHA-256, kiểu ô, công thức Excel gốc và ngày chốt.
2. **`CALCULATED` (Giá trị tính toán):** Bắt buộc phải có một hồ sơ `CalculationTrace` hoàn chỉnh theo giao diện TypeScript sau (`src/core/types.ts`):

```typescript
export interface CalculationTrace {
  traceId: string;              // Mã truy vết duy nhất: dataset + session + indicator + locality
  indicatorId: string;          // Mã chỉ tiêu (ví dụ: REV_LAND_RATE_Y)
  indicatorLabel?: string;      // Nhãn chỉ tiêu hiển thị
  localityId?: string;          // Mã địa phương (nếu tính theo địa phương)
  localityName?: string;        // Tên địa phương
  resultKind: 'SOURCE_VALUE' | 'CALCULATED';
  
  result: {
    exactDecimal: string | null;  // Giá trị số học chính xác dạng chuỗi Decimal
    displayedText: string;        // Chuỗi hiển thị trên bảng báo cáo (ví dụ: "136,12%")
    canonicalUnit: string;        // Đơn vị chuẩn nội bộ (ví dụ: "fraction", "billion_vnd")
    displayUnit: string;          // Đơn vị hiển thị (ví dụ: "%", "tỷ đồng")
    state: ValueState;            // VALUE | ZERO | MISSING | DENOMINATOR_ZERO...
  };
  
  formula: {
    formulaId: string;            // Mã công thức quy chuẩn (ví dụ: "SUM_I_DIV_SUM_D")
    formulaVersion: string;       // Phiên bản công thức (ví dụ: "2.2.0")
    readableExpression: string;   // Biểu thức dễ đọc (ví dụ: "SUM(I) / SUM(D) * 100")
    method: string;               // Tên phương pháp (ví dụ: "AREA_WEIGHTED_RATIO")
    roundingPolicy: string;       // Chính sách làm tròn (ví dụ: "ROUND_HALF_UP_2_DECIMALS")
    tolerancePolicy: string;      // Dung sai so sánh (ví dụ: "0.00001")
  };
  
  scope: {
    type: string;                 // LOCALITY | BENCHMARK_FULL | BENCHMARK_AVAILABLE
    sourceDatasetIds: string[];   // Danh sách ID nguồn tham chiếu
    selectedLocalityIds: string[];// Danh sách địa phương trong phạm vi tính
    expectedCount?: number;       // Số lượng địa phương kỳ vọng (114)
    asOfDates: string[];          // Danh sách ngày chốt dữ liệu
  };
  
  operands: Array<{
    role: string;                 // "NUMERATOR" | "DENOMINATOR" | "COMPONENT"
    fieldId: string;              // Mã trường (ví dụ: "actual_land_revenue")
    exactValue: string | null;    // Giá trị Decimal
    unit: string;                 // Đơn vị
    state: ValueState;            // Trạng thái
    sources: SourceCellRef[];     // Danh sách ô nguồn cấu thành
  }>;
  
  population: {
    eligibleCount: number;        // Số bản ghi đủ điều kiện
    includedCount: number;        // Số bản ghi thực tế được cộng
    excludedCount: number;        // Số bản ghi bị loại
    missingCount: number;         // Số bản ghi thiếu nguồn
    includedRecordIds: string[];  // Danh sách ID bản ghi được tính
    excludedRecordIds: string[];  // Danh sách ID bản ghi bị loại
  };
  
  coverageDetails: CoverageDetail[]; // Chi tiết trạng thái nguồn của từng địa phương
  
  exclusions: Array<{
    recordId: string;
    affectedOperand: string;
    reasonCode: ExclusionReason;  // Lý do loại trừ chuẩn hóa
    explanation: string;          // Diễn giải chi tiết lý do loại
    sourceCell?: string;
  }>;
  
  zeroDenominatorContributors?: Array<{
    recordId: string;
    localityName?: string;
    numeratorFieldId: string;
    denominatorFieldId: string;
    numeratorExactDecimal: string;
    denominatorExactDecimal: '0';
    numeratorSource: SourceCellRef;
    denominatorSource: SourceCellRef;
  }>;
  
  steps: Array<{
    operation: string;            // Tên bước (READ, SUM, DIV, CONVERT_UNIT, ROUND)
    inputs: string[];             // Đầu vào
    output: string | null;        // Đầu ra
    reason: string;               // Lý do thực hiện
  }>;
  
  quality: {
    status: CalculationQuality;   // COMPLETE | PARTIAL_AGGREGATE | DENOMINATOR_ZERO...
    warningIds: string[];         // Danh sách mã cảnh báo QA
    approvedByUser?: boolean;     // Người dùng đã phê duyệt thủ công hay chưa
  };
  
  sourceRefs: SourceCellRef[];    // Danh sách tham chiếu ô nguồn trực tiếp
  createdAt: string;              // Thời điểm tính toán ISO 8601
  engineVersion: string;          // Phiên bản engine tính toán
  datasetHashes: string[];        // Danh sách SHA-256 của các tệp nguồn
}
```

---

## 6. Trình kiểm tra Trace trực tiếp (Trace Inspector)

Khi người dùng nhấn vào bất kỳ ô nào trên Bảng báo cáo 14 dòng:
1. Panel **Trace Inspector** ở cạnh phải màn hình lập tức hiển thị toàn bộ hồ sơ `CalculationTrace` của ô đó.
2. Trình bày rõ ràng:
   - Biểu thức công thức và cách tính toán.
   - Tử số, Mẫu số và giá trị Decimal trước khi làm tròn.
   - Bảng kê các ô nguồn Excel (Tệp, Sheet, Địa chỉ ô, Giá trị gốc, Ngày chốt).
   - Danh sách các địa phương tham gia tính toán và danh sách địa phương bị loại trừ (nêu rõ từng nguyên nhân).
   - Danh sách các địa phương phát sinh thu ngoài kế hoạch/dự toán (`zeroDenominatorContributors`).
   - Nút sao chép nội dung Trace dưới định dạng JSON phục vụ kiểm toán và lưu trữ độc lập.

## 24/11/2026 — Công thức theo vai trò nguồn

Công thức tiền đất và không đất phải dùng trường `actual_land_revenue`, `actual_nonland_revenue` từ header mapping; tháng 10 lần lượt R/W, tháng 11 lần lượt S/X. Mẫu tháng 11: tỷ lệ năm I/C, S/D, X/E; tỷ lệ kỳ I/F, S/G, X/H. Các chỉ số trên là tỷ số (×100 khi hiển thị %). `REV_REALIZED` = actual_total_revenue / 1.000 (triệu sang tỷ). Giải ngân = disbursed_total / adjusted_total_plan (I/F ở tổng hợp tháng 11; J/F ở phân cấp V2). Benchmark REV/GPMB giữ tổng/tổng toàn phạm vi đủ điều kiện, không dùng AVERAGE, không suy ngược số tiền từ tỷ lệ hiển thị. GPMB = SUM(I ghi nhận)/SUM(D), không thay đổi. Ba benchmark REV/DISB/GPMB dùng một ô gộp và một trace chung; số liệu gốc, cảnh báo, included/excluded, mẫu số 0, thiếu I và kiểm toán vẫn như quy tắc MASTER. Các trị số ví dụ tháng 10 ở trên chỉ là fixture lịch sử.

### Tên chỉ tiêu cập nhật cuối ngày 24/11/2026

Theo bảng bảy nhãn chuẩn tại MASTER mục cập nhật PH1. Từ `trung bình` trong tiêu đề REV/DISB/GPMB chỉ là tên trình bày, không đổi công thức tổng/tổng; ngày chốt lấy đúng nguồn của phiên, nhãn bảng chính ghi 114 địa phương theo quy ước; phạm vi phép tính và độ phủ thực tiếp tục lấy từ dữ liệu. Ba benchmark REV/DISB/GPMB vẫn gộp ô; không đổi CalculationTrace hay số liệu.

### Kiểm tra đối chiếu, không sửa công thức nghiệp vụ

Source schema guard kiểm tra REV cân đối tổng/tiền đất/trừ tiền đất, sáu tỷ lệ nguồn nếu có; DISB identity và tỷ lệ; GPMB tỷ lệ và tổng theo địa bàn; tổng chi tiết khi cùng phạm vi/đủ toán hạng. Chỉ là QA, không ghi đè số nguồn hoặc thay đổi SUM/SUM. Lịch sử không dùng % biến động cố định; chọn kỳ trước đã xác minh, cùng năm/phạm vi và đối tượng, kiểm tra neo, dấu giảm lũy kế, Spearman. Độ phủ thực vẫn được lưu như cũ.

Kiểm tra bổ sung tỷ lệ DISB compact theo vốn đầu năm, REV tỷ lệ nguồn chỉ khi nhóm dự toán/kế hoạch kỳ rõ. Đối chiếu lịch sử dấu hiệu đổi đơn vị theo hệ số gần đúng 100/1.000/1.000.000 và nghịch đảo ở nhiều đối tượng có chỉ tiêu neo; chỉ cảnh báo xác minh, không ngưỡng % chênh lệch kỳ, không thay đổi SUM/SUM.

### Kế hoạch cuối cùng và chênh lệch đầu năm (03/12/2026)

DISB_PLAN = adjusted_total_plan của nguồn DISB hiện hành, mẫu 30/11 là F; ngoặc = adjusted_total_plan hiện hành trừ initial_total_plan của file mốc 22/11/2026 cùng locality ID và phạm vi, từ 30/11–31/12/2026. Quy đổi triệu/tỷ theo tùy chọn, không dùng C (trước kỳ điều chỉnh tháng 9). MISSING/INVALID/không có mốc => không hiện chênh lệch, vẫn hiện giá trị hiện hành. DISB_RATE = I/F, benchmark = SUM(I)/SUM(F). Vốn bình quân dùng F hiện hành. Không thay công thức nghiệp vụ khác.


### 04/12/2026 — Tổng dự toán và bình quân thu

Bổ sung chỉ tiêu `REV_BUDGET_SUMMARY` đứng đầu bảng, mặc định hiện, có thể đổi nhãn và ẩn/hiện. Lấy tổng dự toán năm từ trường `annual_total_budget` (cột theo ánh xạ tiêu đề REV) của dòng TỔNG SỐ khối địa phương đã nhận diện; đối chiếu với tổng các dòng địa phương hợp lệ, không cộng trùng dòng tổng. Nếu thiếu dòng tổng hợp lệ, cộng các dòng địa phương có số hợp lệ và lưu độ phủ; nếu tổng nguồn khác tổng chi tiết, giữ tổng nguồn và cảnh báo trong trace. Không coi ô/bản ghi thiếu là 0. Bình quân = tổng / 114, luôn dùng mẫu số 114 bất kể độ phủ hay số địa phương đang chọn. Đổi đơn vị và làm tròn theo tùy chọn tiền tệ; thể hiện cả tổng và bình quân trong một ô chung, gộp ngang/dọc, In/PDF/XLSX. Trace lưu tổng gốc, nguồn ô, tổng đối chiếu, số chia 114 và độ phủ thực. File 23/11: C10 = 25.651.713 triệu, 113 dòng chi tiết cộng đúng bằng C10; bình quân = 225.015,026315789... triệu. Không thay các chỉ tiêu tỷ lệ hoặc nguồn hiện hành. Thêm ID hàng ổn định 32, không đổi ID hàng cũ; migrate phiên cũ, giữ nhãn và trạng thái ẩn/hiện. Đánh STT liên tiếp theo dòng chính thực tế hiện ra, dòng phụ không đánh số, các dòng GPMB bổ sung ở cuối tự tăng/giảm.


### 04/12/2026 — Tỷ lệ thu năm cấp địa phương từ nguồn

Ba chỉ tiêu tỷ lệ thu so dự toán năm từng địa phương (`REV_RATE_Y`, `REV_LAND_RATE_Y`, `REV_NONLAND_RATE_Y`) lấy trực tiếp tỷ lệ chính thức đã lưu trong REV hiện hành (`source_rate_total_y`, `source_rate_land_y`, `source_rate_nonland_y`) theo nhóm tiêu đề đã xác minh, không dùng tỷ lệ tự chia thay thế. Mẫu 23/11/2026: Y/Z/AA; mẫu tháng 10: X/Y/Z. Giá trị Excel dạng ratio được nhân 100 khi trình bày %, XLSX giữ ratio gốc dạng số. Kiểm tra riêng với thực thu/dự toán của cùng file và thực thu/dự toán mốc năm nếu khác nguồn. Cảnh báo khi chênh quá 0,005 điểm phần trăm (nửa đơn vị làm tròn 2 chữ số), thiếu tỷ lệ, lỗi hoặc không đủ toán hạng kiểm tra; lưu số nguồn, số đối chiếu, file/sheet/ô và địa phương. Không sửa workbook, không tự tính bù hoặc coi ô trống/lỗi là 0. Nếu không có tỷ lệ số và dự toán cùng file bằng 0, giữ chú thích R04 'Phát sinh ngoài dự toán' hoặc 'Không có cơ sở tính tỷ lệ'; không hiển thị tỷ lệ số tự suy diễn, ghi cảnh báo nếu ô nguồn lỗi/không hợp lệ. Nếu có tỷ lệ số hợp lệ, giữ nguyên số nguồn kể cả khi kiểm tra mẫu số cho thấy bất thường. Tổng dự toán/bình quân /114 và dự toán từng địa phương vẫn từ mốc năm; thực thu kỳ mới vẫn đọc nguồn mới; benchmark REV và các benchmark khác vẫn SUM(tử)/SUM(mẫu) trên phạm vi cùng có dữ liệu, REV dùng dự toán năm cố định. Không bình quân cộng tỷ lệ nguồn. Các tỷ lệ kỳ không nằm trong ba chỉ tiêu này và logic DISB/GPMB/STT giữ nguyên. Trace SOURCE_VALUE chỉ rõ ô tỷ lệ nguồn, phép chia chỉ là bước audit; cảnh báo tại Khối 1, ô chỉ tiêu, panel và sheet kiểm toán XLSX. Áp dụng đồng bộ Studio, In/PDF, XLSX.


### 10/12/2026 — Dự toán hiện hành và mốc so sánh

Theo quyết định chủ dự án 10/12/2026, REV không yêu cầu số cột/tên sheet/số nhóm tỷ lệ giống mẫu. Chỉ nhận diện duy nhất cột định danh, tổng dự toán và tổng thực thu làm mốc ngữ nghĩa; các trường phụ (kế hoạch kỳ, thành phần tiền đất/trừ đất, nhóm tỷ lệ) là tùy chọn, thiếu hoặc không xác minh được thì cảnh báo riêng, không đoán cột, không tự tính bù tỷ lệ. Tách nhóm tỷ lệ thực hiện thông thường theo tiêu đề khỏi nhóm có xem xét yếu tố khách quan; nhóm kỳ có thể không tồn tại. Nhận diện ngày chốt cụ thể từ tiêu đề báo cáo hoặc tiêu đề thực thu; nếu hai ngày mâu thuẫn thì yêu cầu xác nhận. REV V4 thay V3 khi nhập lại cùng hash; bộ 30/11 nguyên bản nhúng offline làm mốc và sửa cache trùng hash không đổi ID/phiên; các bản khác thiếu tỷ lệ phải nạp lại đúng Excel gốc. Giữ nguyên các nguồn đã lưu. Dự toán giao hiện tại, tổng và bình quân /114, benchmark tổng thực thu/tổng dự toán đều dùng REV của phiên (không dùng dự toán tháng 10 hoặc mốc 30/11 để tính chỉ tiêu hiện hành). Chỉ dùng workbook 30/11 đúng SHA-256 405f90cd74c0eac2ca2f2ce754ed22b296f6abfeb96572eeaef24776881d3ac8 để so sánh cùng địa phương, từ 30/11 đến hết 2026. Dự toán từng địa phương: số chính kèm đơn vị, ngoặc (tăng X tỷ), (giảm X tỷ), (giữ nguyên), hoặc (chưa có số liệu so sánh); khi chênh lệch nhỏ hơn độ làm tròn, đổi sang đồng để tránh tăng/giảm 0. Dòng Tổng dự toán giao thu NSNN cho 114 địa phương chỉ hiển thị tổng dự toán hiện hành và bình quân = tổng/114; riêng dòng này làm tròn HALF_UP đến hàng đơn vị của đơn vị tiền đang chọn (0 chữ số thập phân), giữ nguyên độ chính xác dữ liệu gốc, phép chia và trace; không so sánh với dự toán kỳ trước, không ghi tăng/giảm/giữ nguyên hoặc thiếu mốc, không sinh cảnh báo chênh lệch dự toán kỳ trước cho dòng tổng. Vẫn kiểm tra tổng và chi tiết cùng nguồn; giữ nguyên so sánh dự toán của từng địa phương. Đối chiếu chính xác trước làm tròn. Tên mặc định theo nguồn QĐ 5203 là 'Dự toán thu NSNN sau điều chỉnh theo QĐ 5203 ngày 04/12/2026'; nhãn tự đặt giữ nguyên, nguồn lịch sử giữ đúng QĐ. Ba tỷ lệ năm cá thể vẫn đọc trực tiếp nguồn mới; phép chia chỉ kiểm tra cùng file. File 30/11 dùng I/R/W và X/Y/Z; file 10/12 dùng F/O/T và U/V/W. Không dùng nhóm khách quan AH:AM hoặc AB:AD. File 10/12 không có kế hoạch kỳ; 113 bản ghi, 13 tăng, 9 giảm, 91 giữ nguyên, C10 25651713 → 25651712.9975 triệu (giảm 2500 đồng). Kiểm thử cả hai workbook nguyên bản, ánh xạ dịch cột, thay thế cache, mất mốc, benchmark, tổng và Excel/in. Giữ nguyên DISB/GPMB, STT, nguồn gốc. Đây là quy định ưu tiên hơn mục 10–12 nếu mâu thuẫn.


### 10/12/2026 — DISB một nhóm vốn

Bổ sung `DISB_TOTAL_SINGLE_PLAN`: nhận diện duy nhất nhóm kế hoạch vốn hiện hành (không phải vốn đầu năm/trước điều chỉnh) và nhóm giải ngân cùng phạm vi tổng vốn. Ánh xạ tổng số theo header nhiều hàng, không dùng số cột cố định, không buộc đủ 114 dòng, không bắt nhóm kế hoạch thứ hai, cột tỷ lệ nằm ở tiêu đề trên hoặc dưới; cột thành phần, tỷ lệ và ghi chú tùy chọn. Cần chứng cứ ngữ nghĩa về tổng vốn (khối TP và phân cấp xã hoặc ghi rõ tổng vốn) và đơn vị; không suy diễn từ số tiền, không nhập mơ hồ tổng/phạm vi/đơn vị hoặc trùng địa phương. Chỉ bỏ qua cột phụ không xác minh, không lấy tỷ lệ yếu tố khách quan. Kiểm tra cân đối khi đủ cột thành phần, giữ ô thiếu/lỗi độc lập. Một nhóm kế hoạch là adjusted_total_plan, tuyệt đối không gán initial_total_plan; so sánh với mốc 22/11 đúng quy tắc mục 9 nếu có, thiếu mốc chỉ bỏ ghi chú tăng/giảm. Tỷ lệ cá thể = giải ngân/tổng vốn hiện hành, đối chiếu tỷ lệ nguồn nếu có; không tự gán 0 khi thiếu bản ghi hoặc toán hạng, không chia 0. Phụ lục một nhóm kế hoạch có ít hơn 114 địa phương: giữ dữ liệu đầy đủ khác trong kho, không tự thay nguồn đầy đủ/khác nhóm khi nạp 3 nguồn mới nhất; chỉ thay nguồn của phiên khi người dùng trực tiếp nạp. Giữ danh bạ địa phương đã có; chỉ các địa phương trong file có kết quả DISB, không điền từ kỳ khác. Benchmark = SUM(giải ngân)/SUM(kế hoạch) của các địa phương có cặp số hợp lệ, nhãn mặc định ghi số địa phương có dữ liệu, trace ghi độ phủ /114 và PARTIAL_AGGREGATE, không coi phụ lục là toàn thành phố. Các mẫu DISB cũ và quy tắc REV/GPMB không thay đổi. Mẫu thật 10/12 gồm 12 địa phương (sheet Tổng hợp, 11 sheet ẩn), C/D/E/F/G/H kế hoạch; I/J/K/L/M/N giải ngân; O tỷ lệ thường ở hàng 4; P ghi chú. Dòng 8–19, không có subtotal số. Tổng vốn 908773.859989289705 triệu, giải ngân 835677.03047880103 triệu, tỷ lệ 91.95654356614635%. Kiểm thử `DEC10_DISB_SINGLE` bằng file gốc, fixture dịch cột/thiếu cột phụ, trường hợp mơ hồ đơn vị/tổng, thiếu địa phương, phạm vi benchmark, không tự thay nguồn đầy đủ, xuất Excel/in.
