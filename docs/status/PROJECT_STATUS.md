# CHECKPOINT — WebApp KTXH Offline (MASTER V2.2)

- **Ngày cập nhật:** 2026-11-24
- **Repository:** `cavoixanh638/KTXD-report` (Private)
- **Nhánh triển khai hiện tại:** `ai/november-source-report-fix-20261124` (kế thừa `gemini`; không merge main)
- **Tài liệu có hiệu lực:** [`MASTER V2.2`](../specs/KTXH_OFFLINE_MASTER_SPEC_V2_2_CURRENT.md), [`PH1`](../plans/PHASE_1_RESULT_TEMPLATE.md), [`PH2`](../plans/PHASE_2_EXTENSIBILITY.md).
- **Trạng thái tổng:** `MASTER_V2.2 / PH1_DOCUMENT_STUDIO_WYSIWYG_IMPLEMENTED / PH2_NOT_STARTED`.
- **Hệ thống Tài liệu Mới:**
  - `docs/README.md`: Mục lục & Bản đồ điều hướng tài liệu toàn hệ thống.
  - `docs/guides/USER_GUIDE.md`: Sổ tay hướng dẫn người dùng chi tiết (cán bộ, chuyên viên, lãnh đạo).
  - `docs/guides/DEVELOPER_GUIDE.md`: Sổ tay lập trình, kiến trúc mã nguồn, quy trình build và test.
  - `docs/design/DUAL_STUDIO_ARCHITECTURE.md`: Đặc tả kiến trúc Dual-Pane Studio (Phương án 5).
  - `docs/design/UI_UX_DESIGN_SYSTEM.md`: Chuẩn UI/UX Design System, Typography, Icon SVG nội bộ, phím tắt.
  - `docs/design/OPTIONS_COMPARISON.md`: Đánh giá 5 phương án thiết kế UI/UX và các tinh gọn đã chốt.
  - `docs/design/mockups/`: Lưu trữ ảnh demo 5 phương án và ảnh chụp thực tế màn hình app.
- **Dọn dẹp thư mục dự án:**
  - Xóa 4 tệp Excel trùng lặp ở thư mục gốc (`Báo cáo giải ngân 15.10 sửa(1).xlsx`, `Báo cáo thu 10 thang-19.10-BC (1)(1).xlsx`, `Kết quả Tổng hợp chỉ tiêu KTXH 11 xã.xlsx`, `Tổng hợp DA_26.12.26(1).xlsx`), chỉ giữ 4 tệp chuẩn trong `data/reference/`.
  - Xóa thư mục thừa `chatgpt/` và thư mục rỗng `docs/screenshots/`.
- **Bốn file nguồn tham chiếu (`data/reference/MANIFEST.json` — 4/4 SHA-256 PASS):**
  - `DISB_20261015`: `3ba33b3efd579499500d956c2580a170e84dd38b8d700fdfaaf9a361ea7cb38c` (114 địa phương, ngày chốt `2026-10-15`, sheet `Tổng hợp` index 5 `visible`, 7 sheet `hidden`).
  - `REV_10M_2026`: `b41227d1444c581e6f3b65d761fad8918b65aedfbd8114443e6dee9d4938356f` (113 địa phương, thiếu `Đặc khu Bạch Long Vĩ`, sheet `10T-19.10` `visible`, ngày chốt yêu cầu người dùng xác nhận).
  - `GPMB_20261026`: `d393c3c1f3f9c99c95cc3d0035eab3386ff3cab8e63e623eaa9c925103ef9e0f` (108 địa bàn, 422 dòng dự án, ngày chốt `2026-10-26`, thiếu 6 địa bàn: `Phường Lưu Kiếm, Phường Ái Quốc, Xã Hùng Thắng, Xã Thái Tân, Xã Tân Minh, Đặc khu Bạch Long Vĩ`; 3 dự án thiếu I tại dòng `107, 173, 365`; 12 dự án có cột M lệch `100*I/D > 0,1 điểm %`).
  - `RESULT_REFERENCE`: `bd19d2d910619d36dab5e3332ad9c8a491e3652b631e65b81e62bb23e6a4ec51` (Mẫu bố cục 14 dòng `Sheet1` dòng 3–16; không chọn sẵn 11 xã và không lấy mốc 76% hay 70,8% cũ).

## KẾ HOẠCH CON 1 — Trạng thái thực thi & Nghiệm thu Runtime

| Gói | Đầu ra | Module / Files thay đổi | Trạng thái | Bằng chứng thực chạy |
|---|---|---|---|---|
| **PH1-01** | Nhập 3 file theo profile cố định, fingerprint, chọn đúng visible sheet, xác minh SHA-256 và ngày chốt độc lập | `src/core/sourceReaders.ts`, `src/adapters/*.ts` | `PASS` | `T14, T19, T31, T39, T40` PASS trong `tests/ph1.spec.ts` |
| **PH1-02** | 14 dòng chỉ tiêu theo `RESULT_REFERENCE` (dòng 3–16), Decimal.js 40 chữ số, quy đổi đơn vị, benchmark tổng/tổng & quy tắc R04 mẫu số = 0 | `src/core/decimal.ts`, `src/core/indicators.ts`, `src/core/calculationTrace.ts` | `PASS` | `T01–T13, T53–T59` PASS (`DISB 114 = 67,10%`, `Vốn BQ = 136,41 tỷ`, `REV 113 = 111,30%`, `Thu đất năm = 136,12%`, `Thu đất kỳ = 202,71%`, `GPMB 108 = 72,13%`, `Hồng Châu GPMB = 30,09%`, `Kinh Môn GPMB = 84,51%`) |
| **PH1-03** | Kiểm toán nguồn thiếu có tên (`NO_LOCALITY_RECORD`, `FIELD_MISSING`, `PARTIAL_AGGREGATE`, `ZERO_VALID`) & cờ đối chiếu M/I/D dòng dự án GPMB | `src/core/coverage.ts`, `src/core/warnings.ts` | `PASS` | `T20, T21, T25–T30, T33–T38, T60–T63` PASS (12 warning M/I/D, 111 lượt cảnh báo/90 dòng dự án, 296 ô trống DISB trên 104 dòng đạt `PASS_WITH_MISSING_COMPONENTS`) |
| **PH1-04** | Chọn địa phương NFC có dấu (tìm kiếm không dấu), đa phiên độc lập (0 địa phương mặc định), tùy chỉnh bảng | `src/core/localities.ts`, `src/core/sessions.ts`, `src/backup/workspace.ts` | `PASS` | `T15, T16, T17, T24, T28, T51, T64` PASS (Phiên A 5 xã, Phiên B 7 phường, clone, ghim version dataset, checksum SHA-256 `.kxh.json`) |
| **PH1-05** | Hồ sơ giải trình phép tính `CalculationTrace` cho 100% ô tính và ô nguồn | `src/core/calculationTrace.ts`, `src/ui/cellInspector.ts` | `PASS` | `T41–T48` PASS (Quét 100% ô trong bảng 14 dòng đều có `traceId`, công thức, số hạng Decimal gốc, included/excluded, zeroDenominatorContributors, SHA-256) |
| **PH1-06** | WebApp Document Studio `dist/index.html` chạy trực tiếp qua `file://` Chrome/Edge tắt mạng, xuất XLSX 5 sheet (kiểm chứng `openpyxl`), in/PDF phân trang A4 ngang chuẩn văn bản hành chính | `src/app/main.ts`, `src/ui/reportStudio.ts`, `src/ui/reportGrid.ts`, `src/export/xlsx.ts`, `src/export/print.ts`, `src/styles/main.css`, `tools/build.mjs` | `PASS` | `T18, T22, T23, T32, T52, T65, T66` PASS; kiểm chứng bằng `openpyxl` và Microsoft Edge Headless (`docs/evidence/EDGE_HEADLESS_DOM_DUMP.html`, `docs/evidence/SCREENSHOT_STUDIO_APP.png`, `docs/evidence/BAO_CAO_KTXH_A4_PRINT.pdf`) |

## KẾT QUẢ KIỂM THỬ RUNTIME (`T01`–`T66` & STUDIO SUITE)

- **Lệnh kiểm thử:** `npm run typecheck; npm test; npm run build` (kèm kiểm chứng Edge Headless CDP trên `file:///.../dist/index.html`)
- **Bộ kiểm thử runtime tại checkpoint 14/11 (lịch sử):** 3 test suites, **43/43 tests PASS** (`tests/ph1.spec.ts` 18 tests, `tests/studio.spec.ts` 24 tests, `tests/export-evidence.spec.ts` 1 test).
- **Tinh chỉnh giao diện, tìm kiếm và công thức tính đã hoàn thiện:**
  1. Loại bỏ hoàn toàn khối cơ quan chủ quản (Sở KH&ĐT), quốc hiệu tiêu ngữ và dòng ngày chốt số liệu meta ở đầu trang báo cáo.
  2. Loại bỏ phụ đề và huy hiệu phiên ở đầu báo cáo; căn giữa tiêu đề chính `TÌNH HÌNH THỰC HIỆN MỘT SỐ CHỈ TIÊU KINH TẾ - XÃ HỘI CỦA CÁC ĐỊA PHƯƠNG`.
  3. Loại bỏ các dòng ghi chú phụ/dòng mẫu dưới tên chỉ tiêu trong các bảng.
  4. Loại bỏ phần chân trang: ghi chú phương pháp tính & dữ liệu nguồn (Master V2.2 & R06) và khối chữ ký (Người lập biểu, Thủ trưởng đơn vị), chỉ giữ đánh số trang gọn gàng.
  5. Đổi tên chỉ tiêu `DISB_PLAN`: "Kế hoạch vốn đầu tư công sau điều chỉnh" $\to$ **"Kế hoạch vốn đầu tư công sau NQ điều chỉnh, bổ sung của HĐND"** (đã bổ sung cơ chế di chuyển `migrateLegacySessionLabels` tự động cập nhật ngay lập tức các phiên cũ lưu trong `localStorage`).
  6. Đổi tên chỉ tiêu `DISB_COMPARISON_LABEL`: "Nhận xét tỷ lệ giải ngân" $\to$ **"Kết quả giải ngân so với tỷ lệ trung bình"**.
  7. Đổi tên chỉ tiêu `GPMB_COMPARISON_LABEL`: "Đánh giá GPMB" $\to$ **"Kết quả GPMB so với tỷ lệ trung bình"**.
  8. Đổi tên chỉ tiêu `REV_RATE_Y`: **"Tỷ lệ thu NSNN so với dự toán (đến ngày 19/10/2026)"**.
  9. Đổi tên chỉ tiêu `DISB_BENCHMARK_RATE`: **"Tỷ lệ giải ngân chung của các địa phương (đến ngày 15/10/2026)"**.
  10. Đổi tên chỉ tiêu `GPMB_BENCHMARK_AREA_RATE`: **"Tỷ lệ GPMB trung bình của các địa phương (đến ngày 26/10/2026)"** (hiển thị sạch `72,13%`, không còn chuỗi cảnh báo).
  11. Đổi tên chỉ tiêu `GPMB_AREA_RATE`: **"Tỷ lệ GPMB của từng địa phương"**.
  12. Lược bỏ dòng "So với mức vốn giao bình quân một địa phương" khỏi bảng báo cáo Document Studio và bản in.
  13. Kế hoạch vốn đầu tư công sau điều chỉnh (`DISB_PLAN`) tự động tính và hiển thị số tăng/giảm/giữ nguyên so với kế hoạch ban đầu (Cột F so với Cột C, ví dụ Xã Kiến Thụy: `2101,33 tỷ (tăng 38,25 tỷ)`, Xã Hồng Châu: `35,68 tỷ (giữ nguyên)`).
  14. Tất cả các cụm từ "(đến ngày...)" trên tiêu đề chỉ tiêu đều được in đậm tự động.
  15. Các số gốc Decimal chưa làm tròn trên popover và inspector hiển thị tối đa 4 chữ số sau dấu thập phân.
  16. Các chỉ tiêu có đơn vị tỷ đồng hiển thị kèm chữ `tỷ` ngay bên cạnh số liệu (`formatReportCellValue`).
  17. Sửa triệt để lỗi nhảy con trỏ tìm kiếm địa phương: lọc danh sách in-place không tải lại toàn trang và tự động bảo lưu focus/selectionRange của ô nhập liệu.
  18. Xóa nhãn phân loại thừa (`Xã`, `Phường`, `Đặc khu`) ở tiêu đề cột khi tên đã có chữ Xã/Phường; xóa cột `Loại` ở bố cục bảng dọc.
  19. So sánh tỷ lệ GPMB trực tiếp với mốc trung bình 108 địa bàn: loại bỏ giới hạn "Chưa đủ cơ sở đánh giá", tính trực tiếp độ lệch điểm phần trăm.
  20. Chuẩn hóa kết quả so sánh giải ngân và GPMB: đổi dấu +/- thành dấu >/<, hiển thị rõ mức độ `cao hơn (>X,XX%)`, `thấp hơn (<X,XX%)` hoặc `tương đương (0,00%)` (ví dụ: `thấp hơn (<47,05%)`, `cao hơn (>25,99%)`).
  21. Các dòng chỉ tiêu không có số thứ tự (dòng phụ con) được định dạng chữ nghiêng (`font-style: italic;`) và không in đậm (`font-weight: normal;`).
  22. Riêng GPMB ghi nhận mặc định 6 địa bàn (`Phường Lưu Kiếm, Phường Ái Quốc, Xã Hùng Thắng, Xã Thái Tân, Xã Tân Minh, Đặc khu Bạch Long Vĩ`) không có số liệu nguồn, và hiển thị rõ ràng trên ô báo cáo là **"Không có nhiệm vụ GPMB"** thay vì "Chưa có số liệu" hay để trống.
  23. Tự động bổ sung đơn vị diện tích (`m2` hoặc `ha` theo cài đặt phiên) vào giá trị diện tích GPMB (ví dụ: `550.046 m2`).
  24. Thêm dòng chữ nhỏ in nghiêng ngay dưới tiêu đề báo cáo chính (tùy chỉnh nội dung, bật/tắt hiển thị linh hoạt trong form cài đặt tiêu đề).
  25. **Đồng bộ tuyệt đối giữa giao diện WebApp trực tiếp và bản in/PDF (WYSIWYG)**:
      - Thiết lập `table-layout: fixed`, padding lề giấy `8mm 10mm` chuẩn xác trên cả WebApp và `@page print`, cố định cột STT (30px) và Chỉ tiêu (240px), phân bổ đều tuyệt đối độ rộng các cột địa phương.
      - Loại bỏ nút bút chì `✎` lộ diện trên tiêu đề ở trạng thái bình thường (chỉ hiện mờ khi hover để bấm sửa, ẩn hoàn toàn khi in).
      - Loại bỏ các biểu tượng cảnh báo `⚠` và ghi chú `📝` chen ngang giữa nội dung ô tính trong bảng Document Studio. Chuyển sang chấm chỉ báo tinh tế ở góc ô và mở chi tiết khi nhấp chuột (Cell Inspector), giữ cho bảng xem trước trên web luôn phẳng, sạch, đúng chuẩn văn bản hành chính như bản in ra giấy.
      - **Sửa triệt để lỗi chữ tràn ô (Wrap text & zero-bleed)**: thiết lập `box-sizing: border-box; overflow: hidden; white-space: normal; word-wrap: break-word; overflow-wrap: break-word;` cho toàn bộ các ô trong bảng, đảm bảo căn giữa chữ, ngắt dòng êm ái và tuyệt đối không bao giờ tràn qua viền sang ô khác.
  26. **Phương án 3 — Quản lý & hiển thị các dự án GPMB chưa hoàn thành (Option 3)**:
      - **Dòng trong Bảng tổng hợp:**
        - **Dòng STT 8:** Đổi tên thành **"Số dự án chưa hoàn thành GPMB"** (có STT 8, in đậm, người dùng có thể nhấp ✎ để sửa nhãn). Ô tương ứng từng địa phương hiển thị:
          - 6 địa bàn không có số liệu GPMB: `"Không có nhiệm vụ GPMB"`.
          - Địa phương có toàn bộ dự án đã xong 100% (ví dụ Xã An Phú): `"Đã hoàn thành"`.
          - Địa phương có dự án chưa xong: hiển thị số lượng cụ thể (ví dụ Xã Nam Sách: `"4 dự án"`, Xã Trần Phú: `"2 dự án"`, Xã Hợp Tiến: `"1 dự án"`).
        - **Dòng con ngay dưới dòng 8:** Không có STT, tiêu đề in nghiêng **"Tên dự án chưa hoàn thành GPMB"**; các dự án được liệt kê trực tiếp trong ô ứng với từng xã theo đúng định dạng `tên dự án - tỷ lệ hoàn thành - hạn hoàn thành` (nhiều dự án được đánh số `1. ...`, `2. ...` xuống dòng rõ ràng, có nút ✎ trên web để sửa nhanh).
      - **Nút hiện lại Bảng phụ lục chi tiết:** Khi người dùng bấm ẩn bảng chi tiết dự án, hệ thống giữ nút **`👁 Hiện bảng chi tiết danh mục dự án GPMB (X dự án)`** ngay tại vị trí phụ lục và trong bảng Cài đặt tiêu đề, giúp người dùng bật/tắt bảng linh hoạt bất kỳ lúc nào.
      - **Bảng phụ lục danh mục dự án chưa hoàn thành:** Hiển thị trực tiếp ngay dưới Bảng tổng hợp (trên Web, bản in A4 và tệp xuất XLSX) với đúng 5 cột theo yêu cầu: `STT | Địa phương | Tên dự án | Tỷ lệ hoàn thành | Hạn hoàn thành` (và nút thao tác trên Web). Tuyệt đối không hiển thị các cột diện tích, kinh phí thừa. Tự động lấy hạn hoàn thành từ Cột H file nguồn GPMB.
      - **Khả năng chỉnh sửa chủ động:** Bấm nút `✎ Sửa` trên từng dự án để sửa Tên dự án, Tỷ lệ hoàn thành, Hạn hoàn thành, hoặc đánh dấu Ẩn dự án; có nút `+ Thêm dự án` để thêm dự án mới và nút `Khôi phục mặc định`. Dữ liệu chỉnh sửa được lưu kiên định vào cấu hình phiên (`session.settings.projectOverrides` và `session.settings.customProjects`) và sao lưu nguyên vẹn trong `.kxh.json`.
      - **Bảo toàn tính độc lập (Non-interference):** Giữ nguyên vẹn 100% 14 dòng chỉ tiêu gốc (`TEMPLATE_14_ROWS_DEFAULT`), các mốc benchmark và không làm thay đổi hay xê dịch bất kỳ cột, dòng không liên quan nào khi nạp thêm dữ liệu khác.
  22. **In ấn & Xuất PDF chuẩn văn bản hành chính:** Loại bỏ hoàn toàn ký hiệu cảnh báo ⚠, biểu tượng ghi chú 📝, thông tin số trang ("Trang 1 / 1") và các bảng phụ lục (Coverage Audit, Trace, M-mismatch) khi in; bản in và xuất PDF chỉ in đúng 1 trang Báo cáo tổng hợp sạch sẽ, chuẩn xác.
  23. **Sắp xếp thứ tự địa phương linh hoạt:** Mặc định đưa các địa phương được chọn lên đầu danh sách (`SELECTED_FIRST`); bổ sung thanh công cụ sắp xếp thứ tự cột báo cáo (nút di chuyển ▲/▼, sắp xếp A→Z, Z→A, đảo ngược và gỡ bỏ ✕ trực tiếp).
  24. **Giao diện Nhập nguồn thu gọn (Compact One-Screen):** Thiết kế lại thanh kéo thả compact và hiển thị 3 nguồn dữ liệu (DISB, REV, GPMB) theo dạng lưới 3 cột ngang (`.card-grid-3`), gom gọn kiểm toán nguồn thiếu dạng pills giúp toàn bộ trang hiển thị trọn vẹn trên 1 màn hình không cần cuộn; khắc phục lỗi thanh cuộn cho khu vực làm việc trung tâm.
  25. **Loại bỏ hiển thị số trang:** Đã gỡ bỏ toàn bộ dòng chữ "Trang 1 / 1" ở cuối báo cáo trong cả giao diện Document Studio lẫn bản in theo yêu cầu.
  26. **Bộ đọc tự động GPMB Bảng phẳng CSDL (`GPMB_FLAT`):** Hỗ trợ nhận diện và nạp trực tiếp cả tệp `.xlsx` và `.csv` dạng bảng phẳng (flat table) có cột định danh `Phường xã`, tự động nhận dạng các cột diện tích (`Tổng DT GPMB`, `DT đã thu hồi`), tiền phân bổ và tỷ lệ để gom nhóm theo địa bàn và tính toán đúng công thức `SUM(I)/SUM(D)`.
  27. **Điều chỉnh ngày chốt số liệu & Tự động đồng bộ báo cáo:** Cho phép người dùng chỉnh sửa trực tiếp ngày chốt của cả 3 nguồn (DISB, REV, GPMB) trong thẻ dữ liệu nguồn; hệ thống tự động cập nhật ngày chốt vào các tiêu đề chỉ tiêu tương ứng trong bảng báo cáo A4, bản in và bản xuất Excel (`(đến ngày DD/MM/YYYY)`).
  28. **Bổ sung Dòng 9 — Dự án theo NQ 11 có khó khăn, vướng mắc:**
      - Thêm dòng chính STT 9: tiêu đề mặc định **"Dự án theo NQ 11 trên địa bàn xã có khó khăn, vướng mắc"** (có nút ✎ để người dùng chủ động đổi tên dòng và nút `+ Thêm` toàn cục).
      - Mô hình nhập liệu và hiển thị theo mẫu dòng 8: ô tương ứng mỗi địa phương hiển thị danh sách dự án với 3 thông tin quan trọng `Tên dự án - Nội dung khó khăn, vướng mắc / Tiến độ - Hạn hoàn thành` (chi tiết đến tháng, ví dụ `Hạn tháng 11/2026`). Nếu địa phương chưa có dự án NQ 11, hiển thị dấu `-` cùng nút `+ Thêm` nhanh tiện lợi.
      - Có hộp thoại popup thêm mới và chỉnh sửa/xóa dự án NQ 11 linh hoạt.
      - Cỡ chữ phần chi tiết dự án (bộ nút `[-A]` / `[+A]` và thanh trượt cỡ chữ trong form Cài đặt tiêu đề) áp dụng đồng bộ cho cả dòng 8 và dòng 9.
      - Khi bật tùy chọn tách trang (`Tách riêng từ dòng 8 sang trang khác`), cả dòng 8 (kèm dòng con) và dòng 9 cùng được chuyển sang Trang 2 gọn gàng, vừa khít khổ A4 ngang.
      - Đồng bộ hiển thị 100% trên Web Studio, bản in A4 (`window.print()`) và tệp xuất Excel (Sheet 1).
  29. **Hiển thị tỷ lệ tổng số dự án dòng 8:** Bổ sung hiển thị rõ `X/Y dự án chưa hoàn thành` (ví dụ: `2/4 dự án chưa hoàn thành`, `4/4 dự án chưa hoàn thành`, hoặc `Hoàn thành 1/1 dự án` khi 100% dự án đã hoàn thành).
  30. **Hạn hoàn thành chi tiết đến tháng:** Chuẩn hóa toàn bộ thời hạn hoàn thành của các dự án GPMB và NQ 11 chi tiết đến tháng (ví dụ: `Hạn tháng 11/2026`, chuyển đổi từ "Trong năm 2026" hoặc ngày cụ thể).
  31. **Tùy chỉnh độ rộng cột Chỉ tiêu & Tự động chia đều cột xã:** Cho phép tùy chỉnh chiều rộng cột `Chỉ tiêu / Kết quả thực hiện` (mặc định 240px, có thể tăng/giảm từ 160px–600px). Chiều rộng cột STT giữ nguyên (30px), phần chiều rộng thừa hoặc thiếu sẽ tự động phân bổ đều về các cột của các xã/phường.
  32. **Căn giữa tiêu đề báo cáo:** Khi tùy chọn ẩn dòng chữ nhỏ in nghiêng dưới tiêu đề, hệ thống tự động ẩn hoàn toàn phần ghi chú và căn giữa tuyệt đối tiêu đề báo cáo chính.
  33. **Căn lề trên (Top Align) đồng bộ cho Dòng 8, Dòng con dưới Dòng 8 và Dòng 9:** Khắc phục lỗi trùng thuộc tính `style` HTML trong `reportStudio.ts`, đồng bộ `vertical-align: top` trên toàn bộ cột (STT, Chỉ tiêu, các xã/phường) ở cả Web Studio (`main.css`), bản in (`print.ts`) và tệp Excel (`xlsx.ts`, `vertical="top"`).
  34. **Hỗ trợ mẫu Giải ngân Vốn phân cấp cấp xã (`DISB_PHAN_CAP_XA_V1`) & bỏ phần so sánh đầu năm khi nguồn thiếu cột trước điều chỉnh:** Tự động nhận diện bảng 12 cột (`A–L`, dòng `8–121`, ngày chốt từ `A1`, tổng KHV ở cột `C`, giải ngân ở cột `G`, tỷ lệ ở `K`, ghi chú QĐ 4581 ở `L`, kiểm tra cân đối `C=D+E+F` và `G=H+I+J`); tự động bỏ ghi chú so sánh `(tăng/giảm/giữ nguyên)` trên dòng `DISB_PLAN` (STT 3) khi nguồn không có cột trước ĐC hoặc khi tắt tùy chọn `showDisbPlanAdjustmentComparison`, đồng bộ cập nhật động mốc chuẩn (`79,43%`) và ngày chốt trên giao diện, Studio, In và XLSX.
  35. **Khắc phục triệt để lỗi treo khởi tạo `file://` khi `indexedDB.open` bị treo/chặn hoặc cache cũ hỏng (`storage.ts`, `sessions.ts`, `main.ts`, `build.mjs`):** Đặt timeout (`600ms` mở DB, `1000ms` transaction) và bắt `onblocked` + đóng kết nối DB sau khi xong; thêm cơ chế lưu dự phòng phiên nhẹ (`KTXH_OFFLINE_SESSIONS_COMPACT_V2_2`) trong `localStorage`; bổ sung `sanitizeWorkspace` tự vá dữ liệu cache/phiên cũ thiếu trường, bọc `try/catch` toàn bộ `initWorkspace()` bao gồm cả `this.render()`, tự nạp bù từng nguồn nhúng bị thiếu, và gắn watchdog + nút khôi phục cache trên `#app`.
  36. **Hỗ trợ chuẩn mẫu Giải ngân Vốn phân cấp cấp xã 15 cột (`DISB_PHAN_CAP_XA_V2`) & khôi phục so sánh vốn đầu năm (`types.ts`, `sourceReaders.ts`, `coverage.ts`, `calculationTrace.ts`, `reportGrid.ts`, `cellInspector.ts`, `main.ts`):** Phân tách dứt khoát giữa mẫu 12 cột không có KHV đầu năm (`DISB_PHAN_CAP_XA_V1`, `A–L`) và mẫu 15 cột có đủ KHV đầu năm (`C–E`), KHV sau điều chỉnh (`F–I`), giải ngân (`J–M`), tỷ lệ (`N`), ghi chú QĐ 4581 (`O`, `DISB_PHAN_CAP_XA_V2`, kiểm tra cân đối `C=D+E`, `F=G+H+I`, `J=K+L+M`); khôi phục tự động ghi chú so sánh `(tăng/giảm/giữ nguyên)` trên Dòng 3 (`DISB_PLAN`), đồng bộ nhãn ngày chốt `(đến ngày 08/11/2026)` trên Dòng 4 (`DISB_BENCHMARK_RATE`) và mốc chuẩn `79,43%` trên Studio, In/PDF và XLSX.
  37. **Bổ sung tùy chọn hiển thị dòng Tỷ lệ thu NSNN chung (`REV_BENCHMARK_RATE` / `showRevBenchmarkRow`, `types.ts`, `indicators.ts`, `sessions.ts`, `calculationTrace.ts`, `main.ts`):** Mặc định giữ nguyên 14 dòng mẫu chuẩn (`TEMPLATE_14_ROWS_DEFAULT`); khi người dùng bật tùy chọn ở panel *Tiêu đề* hoặc tab *Mốc chuẩn & Chỉ tiêu*, tự động chèn dòng tỷ lệ hoàn thành thu NSNN chung (`SUM(thu) / SUM(dự toán)`, `111,30%` trên bộ mẫu `113/114`, ghi nhận thiếu `Đặc khu Bạch Long Vĩ` trong `CalculationTrace`, không ghi 114) ngay trước `REV_RATE_Y`, đồng bộ Studio, In/PDF, XLSX và `CalculationTrace`.
  38. **Chuẩn hóa tiêu đề các chỉ tiêu theo mẫu báo cáo mới & tự động chuyển STT 2 khi bật Tỷ lệ thu NSNN chung (`indicators.ts`, `sessions.ts`, `calculationTrace.ts`, `main.ts`):** Cập nhật nhãn mặc định và di chuyển nhãn phiên cũ (`migrateLegacySessionLabels`) sang các tiêu đề chuẩn mới (`Dự toán thu NSNN giao từng địa phương tại QĐ 5055`, `Tỷ lệ thu NSNN chung của các địa phương (đến ngày ...)`, `Tỷ lệ thu NSNN của từng xã so với dự toán (đến ngày ...)`, `Kế hoạch vốn đầu tư công sau điều chỉnh, bổ sung`, `Tỷ lệ giải ngân của từng địa phương`, `Kinh phí phân bổ GPMB cho từng xã`, `Diện tích phải GPMB của từng xã`); đồng thời khi bật `showRevBenchmarkRow`, dòng `REV_BENCHMARK_RATE` tự động nhận STT `2` (in đậm `.doc-row-primary`) và dòng `REV_RATE_Y` chuyển sang không có STT (in nghiêng `.doc-row-sub`) đồng thời lược bỏ phần `(đến ngày ...)` để tránh lặp ngày chốt, đồng bộ trên Web Studio, In/PDF và XLSX mà không làm biến đổi cấu hình gốc trong `session.templateRows`.
  39. **Đồng bộ định dạng xuất Excel (`.xlsx`) sát giao diện Webapp (`xlsx.ts`, `sourceReaders.ts`):** Đồng bộ tỷ lệ độ rộng cột (`STT=6`, `Chỉ tiêu` theo `indicatorColumnWidthPx`, cột địa phương co giãn theo cấu hình và khổ trang A4/A3), tự động tính chiều cao từng dòng (`ht`/`customHeight`) theo chữ xuống dòng và cỡ chữ dự án (`uncompletedProjectsFontSizePt`), phân biệt kiểu chữ đậm cho dòng có STT và in nghiêng cho dòng con, căn giữa tiêu đề & số liệu, căn trên (`vertical="top"`) nền trắng cho Dòng 8 và Dòng 9, định dạng rich-text giữ nguyên Tiêu đề (đậm) + Phụ đề (nghiêng) trên Hàng 1 và định dạng số giữ nguyên giá trị số thực kèm đơn vị (`tỷ`, `m2`, `%`) để tính toán Excel trực tiếp.
  40. **Bỏ chọn ô bằng phím `Esc` & giải thích phương pháp tự tìm ô Excel nguồn (`cellInspector.ts`, `main.ts`, `main.css`):** Khi đang chọn ô trên bảng báo cáo (kể cả khi đã đóng popup chỉ còn viền xanh `.doc-cell-active` hoặc đang mở panel Truy vết), nhấn `Esc` (hoặc nút `×` khi không ghim panel) sẽ xóa sạch trạng thái chọn `activeTraceId` và bỏ focus để nhìn bảng báo cáo rõ ràng; đồng thời khi bấm vào bất kỳ ô nào, cả popup nổi và hồ sơ giải trình `CalculationTrace` đều hiển thị chi tiết phương pháp tự động nhận diện sheet/mẫu (`DISB_V1`/`DISB_PHAN_CAP_XA_V1`/`DISB_PHAN_CAP_XA_V2`, `REV_V1`, `GPMB_V1`/`GPMB_FLAT`), dò dòng địa phương hoặc gom nhóm dự án theo Unicode NFC và ánh xạ chính xác cột/ô giá trị nguồn.
  41. **Khắc phục lỗi Trang 1 bản in/PDF chỉ hiện tiêu đề còn cả bảng bị đẩy sang Trang 2 (`main.css`, `print.ts`):** Loại bỏ `page-break-inside: avoid` khỏi `.print-page-chunk`, `.print-table` và `.doc-appendix-projects` (giữ `break-inside: auto` cho bảng cùng `thead { display: table-header-group }` để lặp tiêu đề cột khi sang trang), bổ sung `break-after: avoid` cho `.print-title-center`, đặt lại `min-height: 0 !important; height: auto !important; overflow: visible !important` trên `html, body` trong `@media print`, và xuất quy tắc `@page` động theo khổ giấy/hướng in của phiên.
  42. **Thiết kế lại giao diện vỏ điều khiển theo Phương án 5 (Dual-Pane Live Studio) & Cô lập hoàn toàn nguồn dữ liệu theo từng phiên (`types.ts`, `sessions.ts`, `icons.ts`, `reportStudio.ts`, `main.ts`, `main.css`):**
      - Thay vỏ điều khiển 7 tab cũ bằng giao diện 2 cột trực tiếp: thanh trên sáng 48px (nút bật/tắt sidebar duy nhất `#btn-toggle-sidebar`, chuyển/sửa tên/tạo/nhân bản/xóa phiên qua `renameReportSession`, sao lưu/khôi phục `.kxh.json`, In/PDF, Xuất Excel) + thanh điều khiển trái 332px có thể thu gọn về 0px gồm 3 khối accordion (*1. Nguồn dữ liệu phiên*, *2. Địa phương chọn*, *3. Tùy chỉnh bảng gọn*) cập nhật trực tiếp lên tờ A4 bên phải.
      - Loại bỏ 6 trường không sử dụng (`Cơ quan cấp trên`, `Đơn vị ban hành`, `Căn lề tiêu đề`, `Cỡ chữ tiêu đề`, `In hoa toàn bộ tiêu đề`, `Hiển thị khu vực chữ ký`), bỏ dải nút chọn mẫu thừa (`5 xã / 7 phường / 11 xã / Tất cả / Về 0`), gộp sắp xếp thứ tự cột (`1..N` và `▲`/`▼`) trực tiếp vào dòng tích chọn địa phương (loại bỏ danh sách chip trùng lặp và bỏ nhãn loại thừa khi tên đã có tiền tố `Xã`/`Phường`/`Đặc khu`), thay toàn bộ emoji vỏ điều khiển bằng SVG inline offline (`src/ui/icons.ts`), bổ sung `:focus-visible` và giữ nguyên `.a4-paper-sheet` Times New Roman cùng `@media print`.
      - Cô lập nguồn dữ liệu theo từng phiên: nạp file Excel / chọn nguồn trong kho / nạp bộ tham chiếu / sửa ngày chốt chỉ áp dụng cho phiên đang mở (`rebindSessionDataset`, `clearSessionDatasetBinding`, `updateDatasetAsOfDateForSession`, `getSessionLocalitiesBaseline`), hỗ trợ tạo phiên trống chưa gắn nguồn (`allowEmptySources`) hoặc kế thừa chính xác nguồn đang mở (`exactBindings`). Đồng bộ live Right Drawer `Cảnh báo`/`Truy vết` và liên thông nút `Kiểm toán nguồn`, hợp nhất ô xác nhận ngày chốt `REV` không bị lặp, bổ sung nút `×` xóa nhanh ô tìm kiếm và làm sạch code/DOM thừa từ kiến trúc 7 tab cũ.
      - Kiểm chứng đầy đủ bằng **43/43 tests PASS** (bổ sung test 23 & 24 trong `tests/studio.spec.ts`) và chạy thử E2E thực tế bằng Microsoft Edge Headless trên `dist/index.html` (`0` boot errors, `0` runtime errors).
- **Bằng chứng JSON xuất tự động từ runtime:** [`docs/data_checks/PH1_ACCEPTANCE_EVIDENCE_20261109.json`](../data_checks/PH1_ACCEPTANCE_EVIDENCE_20261109.json) (chứa bảng đối chiếu 14 dòng cho Phiên A 5 xã và Phiên B 7 phường cùng trạng thái từng mã `T01`–`T66`).
- **Minh chứng Microsoft Edge Headless Offline (`file://`):**
  - [`docs/evidence/EDGE_HEADLESS_DOM_DUMP.html`](../evidence/EDGE_HEADLESS_DOM_DUMP.html) (2.04 MB DOM dump xác nhận khởi chạy JS & Document Studio hoàn chỉnh).
  - [`docs/evidence/SCREENSHOT_STUDIO_APP.png`](../evidence/SCREENSHOT_STUDIO_APP.png) (Ảnh chụp giao diện Document Studio A4 ngang).
  - [`docs/evidence/BAO_CAO_KTXH_A4_PRINT.pdf`](../evidence/BAO_CAO_KTXH_A4_PRINT.pdf) (Bản in PDF A4 ngang thực tế chuẩn văn bản hành chính).
- **Tổng hợp 66 mã kiểm thử:**
  - **PASS thực chạy trong PH1:** **64/66 mã** (`T01`–`T48`, `T51`–`T66`; trong đó `T19` và `T31` đã PASS phần xử lý `#VALUE! C7`, nhận diện theo fingerprint khi đổi tên file và phát hiện `BLOCKER_MAPPING_REQUIRED` khi đổi cột).
  - **DEFERRED_BY_SCOPE sang PH2 (ghi nhận minh bạch theo `T66` và §14.2, không ghi PASS giả):**
    - `T49`: Kịch bản loại trừ theo ghi chú Q có xác nhận tử/mẫu đa kỳ (trong PH1 đã gắn nhãn `UNVERIFIED_NOTE` và chặn tự động thay tỷ lệ `I/F`).
    - `T50`: Trình soạn công thức tùy chỉnh AST tự do (thuộc `PH2-02`; trong PH1 đã khóa cứng công thức kiểm chứng và cấm `eval`).
    - Phần giao diện `Mapping Wizard` tương tác động khi đổi vị trí cột của `T19`/`T31` (thuộc `PH2-01`).

## KẾ HOẠCH CON 2 — Chờ mở khóa sau khi chủ dự án nghiệm thu Gate PH1

| Gói | Đầu ra | Trạng thái |
|---|---|---|
| PH2-01 | Mapping wizard tương tác động cho file/layout mới, hidden sheet nâng cao | `DEFERRED_BY_SCOPE (PH2)` |
| PH2-02 | Công thức AST tự do, template linh hoạt (`T50`) | `DEFERRED_BY_SCOPE (PH2)` |
| PH2-03 | Nhiều kỳ/phiên bản, so sánh có điều kiện | `DEFERRED_BY_SCOPE (PH2)` |
| PH2-04 | Bộ mẫu mở rộng, chọn hiển thị nâng cao | `DEFERRED_BY_SCOPE (PH2)` |
| PH2-05 | QC/trace nâng cao, kịch bản ghi chú Q có xác nhận tử/mẫu (`T49`) | `DEFERRED_BY_SCOPE (PH2)` |
| PH2-06 | Xuất nâng cao, hồi quy tất cả T01–T66 100% PASS, nghiệm thu PH2 | `DEFERRED_BY_SCOPE (PH2)` |


## 2026-11-24 — nhánh sửa yêu cầu báo cáo tháng 11 (tách từ `gemini`)

- Người dùng phát hiện 109/114 địa phương và hai tỷ lệ thu đất/không đất sai vì ánh xạ cột mẫu tháng 10. Đã thêm nhận diện cấu trúc tổng hợp giải ngân tháng 11 và ánh xạ REV theo ngữ nghĩa tiêu đề; chặn schema không rõ thay vì suy đoán. Không commit hai workbook mới do chưa được phép; chỉ thêm fixture tổng hợp giả lập.
- A4 ngang 11 địa phương, co cột có giới hạn, xuất/in cùng quy tắc; tùy chọn `showRevRealizedRow` mặc định tắt, dòng số 2 lấy thực thu lũy kế và đánh lại số thứ tự trên cả ba đầu ra. Dữ liệu cũ có nguy cơ phải nhập lại, không âm thầm sửa giá trị nguồn.
- Bằng chứng kiểm thử nhánh trước chỉnh sửa ô gộp: SHA `2a4606ad652dc1b3c89514ed99fa209f096e4523`, [workflow 45323195268](https://github.com/cavoixanh638/KTXD-report/actions/runs/45323195268) SUCCESS. Không coi là PASS cho SHA mới.

### 24/11/2026 — Cập nhật bảng và tài liệu hệ thống

- Mã thay đổi: `b4288a96dcfb55e72e632d19bd9c56cea6cf7295`, nhánh `ai/november-source-report-fix-20261124`.
- Files: src/core/indicators.ts, src/ui/reportStudio.ts, src/ui/reportGrid.ts, src/export/print.ts, src/export/xlsx.ts, tests/studio.spec.ts; đồng bộ MASTER, PH1, SOURCE_MAPPINGS, CALCULATION_RULES, DATA_DICTIONARY, TEST_CASES, hướng dẫn, design, manifest và AGENTS.
- Gộp 2 benchmark REV/GPMB (colspan nhóm, rowspan Studio dọc, merge Excel). Bỏ footer nguồn trên bảng chính; sheet 2 giữ metadata phạm vi động, không xóa audit. Kiểm thử mới NOV_FIX_03.
- [CI 45343442429](https://github.com/cavoixanh638/KTXD-report/actions/runs/45343442429): SUCCESS (job 138272250471): 4/4 workbook SHA/ZIP PASS, typecheck PASS, build PASS, 3/3 suites và 46/46 tests PASS, artifact dist/index.html đã được upload. Bằng chứng chỉ áp dụng SHA mã `b4288a96dcfb55e72e632d19bd9c56cea6cf7295`; commit tài liệu `278932808c8ab7d2acdb4212d30ed58a0823f798` không đổi runtime. Windows Chrome/Edge in thực tế: NOT_RUN. Không đổi dữ liệu tham chiếu/SHA workbook; không đưa tệp tháng 11 vào repo.
- PH2 không bắt đầu; nghiệm thu chính thức PH1 vẫn cần chủ dự án kiểm tra.

### 24/11/2026 — Chốt bảy tên chỉ tiêu và đồng bộ tài liệu

- Nhánh `ai/november-source-report-fix-20261124`; SHA mã nguồn đã kiểm thử `ee22c0a29d997d4ccd6861bad7997ec845168d90`. Đổi tên bảy chỉ tiêu theo MASTER mục 3; migration phiên cũ, giữ nhãn tùy chỉnh, ngày và độ phủ động; không sửa công thức. Files runtime: indicators.ts, sessions.ts, calculationTrace.ts, main.ts, tests/studio.spec.ts.
- [CI 45344789386](https://github.com/cavoixanh638/KTXD-report/actions/runs/45344789386), job 138276626023: **47/47 tests PASS**, 3/3 suites, typecheck/build PASS, 4/4 source workbooks SHA/ZIP PASS; artifact `KTXH-offline-November-fix` ID 14897019361 đã upload. NOV_FIX_04 kiểm thử nhãn và ba đầu ra, không xác nhận độ phủ của file tháng 11 thực tế (fixture metadata mô phỏng).
- Đồng bộ MASTER/PH1, checksum manifest, từ điển, quy tắc tính, test cases, hướng dẫn, UI/UX, AGENTS và mục lục. Các checkpoint, review và bằng chứng cũ giữ nguyên tính lịch sử. Commit tài liệu nối tiếp SHA trên không thay đổi runtime; không kế thừa PASS cho thay đổi runtime về sau.
- Windows Chrome/Edge in trực tiếp và nghiệm thu với workbook tháng 11 thực tế: NOT_RUN trong lần CI này. Không đổi/commit thêm workbook. PH2 chưa bắt đầu, chưa merge main.

### Điều chỉnh trình bày tỷ lệ trung bình (yêu cầu tiếp theo của chủ dự án)

- SHA runtime: `c29a056c815421cd02a56a2e5e3cebcc25e586c8`, nhánh `ai/november-source-report-fix-20261124`. Ba nhãn benchmark mặc định cố định 114 địa phương, ngày chốt động; migration tự sửa nhãn cũ theo độ phủ. Độ phủ thực tế vẫn lưu ở trace/nguồn/audit, không đổi công thức. Tăng cỡ chữ giá trị benchmark 10% (web, PDF), 11 pt (XLSX). Giữ nguyên ô gộp REV/GPMB và tiêu đề/cỡ chữ khác.
- CI [45442571960](https://github.com/cavoixanh638/KTXD-report/actions/runs/45442571960): 47/47 tests PASS; 3/3 suites, typecheck/build PASS, 4/4 source workbooks PASS. Job 138617443634. Artifact 14943004728. NOV_FIX_04 đã được mở rộng để kiểm tra nhãn cố định, độ phủ audit, style font, các đầu ra. In thực tế Windows: NOT_RUN; workbook tháng 11 thực tế chưa nghiệm thu trong CI. Không merge main.

### Bổ sung gộp DISB và bản phân phối chạy sẵn

- Bổ sung `DISB_BENCHMARK_RATE` vào `isSharedReportIndicator` để cả ba tỷ lệ trung bình dùng ô gộp trên Studio/grid, bản in, XLSX; cập nhật NOV_FIX_03/04 cho 1/9/11/12 địa phương, dọc/ngang, giá trị và trace chung, font, audit.
- Theo dõi duy nhất `dist/index.html` trong Git. CI hiện tại publish HTML sau kiểm thử; không tự tạo vòng lặp hoặc force-push. Đã kiểm chứng GitHub Actions publish thành công; xem bằng chứng tiếp theo. Windows thực tế NOT_RUN; không merge main.

#### Bằng chứng 25/11/2026

- SHA triển khai và kiểm thử: `25f27edf7aeda0acfb95c0751b33620a3dbdd740`; [CI 45584135248](https://github.com/cavoixanh638/KTXD-report/actions/runs/45584135248), job 139101284007: SUCCESS, 47/47 tests PASS, 3/3 suites, typecheck/build PASS, 4/4 workbook PASS.
- GitHub Actions đã push commit `f8f2f98b215c161fe682962650437983c6b6deb4` chỉ chứa `dist/index.html`; kiểm chứng file tồn tại trong tree, kích thước 2.295.061 byte, Git blob `12c1a67a7c6f4d84d0442dad5c1e775850258a11`, SHA-256 từ build log `1689d28108f231a1cab4f15ed8119cfca7bc417a9ba6ae1ed0a10fdbdb845c6b`. Artifact 15007133001. Không cần npm khi clone/pull nhánh phân phối. Chỉ commit tài liệu sau bản chạy không thay đổi runtime.
- Trạng thái: CI_PASS_OFFLINE_BUNDLE_PUBLISHED; Windows/Edge in trực tiếp và nghiệm thu dữ liệu tháng 11 của người dùng NOT_RUN. Chưa merge main. Nếu người dùng có bản HTML local bị sửa, sao lưu rồi bỏ thay đổi local riêng tệp đó trước khi pull; không xóa hồ sơ phiên hoặc workbook cá nhân.

### Chuẩn hóa nhãn kinh phí GPMB của phiên cũ

- Nhãn chuẩn đã có trong MASTER và template. Bổ sung alias chính xác `Kinh phí phân bổ GPMB cho từng phường` trong `normalizeLocalityReportLabel` cho GPMB_BUDGET, không thay đổi phép tính hoặc dữ liệu. Kiểm thử NOV_FIX_04 mở rộng kiểm tra nhãn phiên cũ và ba đầu ra; giữ nhãn tùy chỉnh khác.
- CI [45586482726](https://github.com/cavoixanh638/KTXD-report/actions/runs/45586482726), SHA `c1ad458304c4ab167fc86663b786cc29ed8afc31`: SUCCESS; 47/47 test PASS, 4/4 workbook PASS, typecheck/build PASS. HTML tự publish tại `0339b9fdcd8203bf3fdb4afc7243543f3bfd8f3a`, SHA-256 `cccb9be41332273a0de0ac8bcb200cf28f72811dde563a2dcfec60f25014b702`. Đã kiểm tra tree có file `dist/index.html` (2.295.223 byte). Windows in trực tiếp: NOT_RUN. Chỉ cần Pull origin, không chạy npm.

### Nạp 3 file mới nhất (25/11/2026)

Nút Nạp 3 file mới nhất chọn độc lập DISB/REV/GPMB trong kho dataset của workspace theo ngày chốt hợp lệ đã xác nhận; không quét ổ đĩa. DISB giữ phạm vi tổng vốn hoặc phân cấp của phiên hiện tại; nếu chưa có DISB mặc định tổng vốn. Loại nguồn sai mapping, ngày chưa xác minh, lỗi BLOCKER hoặc ERROR trường tính chính; không loại chỉ vì thiếu vài địa phương. Ưu tiên nguồn thực tế; chỉ dùng mẫu SHA gốc nếu chưa có nguồn thực tế tương thích. Cùng ngày và chưa có metadata phiên bản chính thức, chọn nội dung khác SHA được nhập lần đầu gần nhất, cảnh báo nhiều bản; nhập lại cùng SHA không làm mới thứ hạng. Cùng SHA có ngày chốt xác nhận mâu thuẫn thì không tự chọn. Tên file không quyết định ngày chốt. Preview tên file, ngày, độ phủ, phạm vi, nguồn mẫu/cảnh báo; chỉ nạp khi đủ ba nguồn và người dùng xác nhận. Không thay dữ liệu các phiên khác. Tạo phiên mới có tùy chọn 3 nguồn mới nhất; không thay đổi mặc định dùng nguồn phiên đang mở. Ngày chốt DISB/GPMB không còn fallback tháng 10/tên file; nguồn cũ có bằng chứng A1 không đủ phải xác nhận tại Khối 1. Không tự suy ngày từ hạn dự án CSV.

- Mã: latestSources.ts, sourceReaders.ts, sessions.ts, main.ts, CSS, NOV_FIX_05. CI và publish HTML: PENDING.

- CI đầu tiên của `a3860a578bb49eba58ef39b7df0894cf991666d3`: [45595093052](https://github.com/cavoixanh638/KTXD-report/actions/runs/45595093052) SUCCESS, 48/48 PASS, 4/4 workbook PASS, HTML `9e567b96a925772d55c591ed6d226cd7fae9486a`. Bổ sung gia cố trùng SHA/ngày xác nhận và đồng bộ MASTER/PH1, checksum. CI gia cố [45595464837](https://github.com/cavoixanh638/KTXD-report/actions/runs/45595464837) tại `0fc745421ed72bb592094759308b28358dee2586`: SUCCESS, 48/48 tests PASS (NOV_FIX_05 bao gồm trùng SHA và xác nhận ngày), 3/3 suites, 4/4 workbook PASS, typecheck/build PASS.

- HTML tự publish tại `25234ec65f98f93f72e5c62ddbc4f7950b9f2be2`; tree xác nhận `dist/index.html` 2.307.605 byte, SHA-256 `91ed08fddd008e9a9727bd5c6ac2ae2e3b50be6e248fbd80394211319f7419ae`, artifact 15012891402. MASTER/PH1 và hướng dẫn đồng bộ. Người dùng chỉ Pull origin và mở lại HTML. Nghiệm thu thao tác trực tiếp trên Windows và bộ nguồn riêng của người dùng: NOT_RUN; không có metadata phiên bản điều chỉnh chính thức nên dùng ngày chốt + first-import/SHA, cảnh báo khi cùng ngày. Chưa merge main.

### Source Schema Guard V1 (đang kiểm thử)

Kiểm tra đầy đủ vai trò tiêu đề profile DISB/GPMB phân nhóm; REV và GPMB phẳng ánh xạ theo tiêu đề duy nhất. Lưu số cột có nội dung, header fingerprint, map, đơn vị, kiểm tra chéo và lịch sử nguồn đã xác minh cùng năm/phạm vi. Không dùng % biến động cố định, không đoán cột; chặn cấu trúc không xác minh, cảnh báo nguồn cần đối chiếu, giữ phiên cũ. Bỏ giới hạn GPMB 422 dự án. Bản cũ chưa có guard cần nhập lại gốc (trừ fixture SHA/sheet chính xác). NOV_FIX_06/07, CI PENDING. Không thêm workbook thực tế vào repo đang public.

- CI guard đợt 1 `03f5688c1da1ae99589ffe634397ec78bc0abe57`: [45642877918](https://github.com/cavoixanh638/KTXD-report/actions/runs/45642877918), SUCCESS 50/50; HTML `49d0f83d5854af997d9f0c67103adb529ca07a7f`. Tiếp tục remap GPMB phân nhóm theo vai trò, kiểm tra tổng địa bàn, recheck lịch sử khi xác nhận ngày, và corpus test riêng. Repo API xác nhận public; không thêm file thật mới. CI đợt 2 đã đạt; xem bằng chứng dưới đây.

- CI cuối [45643547137](https://github.com/cavoixanh638/KTXD-report/actions/runs/45643547137) tại `c50d1f947dc6d8a617edd62aa1d65c0de7733fc4`: SUCCESS, 53/53 tests, 4/4 suites, 4/4 original workbooks, corpus 3 nguồn + 1 mẫu kết quả, typecheck/build PASS. HTML publish `c52f0274016880fa09563a2afe7dee46e40c21b5` (tree có `dist/index.html`, 2348897 byte, blob `a8946ff07af4003163174c20ed40cc7c89af02f2`, SHA-256 `be9a588d5d42f977aa80e1701d84af6833c35a5e8a0fdd732753c46e3370e7e1`), artifact 15037135540. MASTER/PH1, hướng dẫn và quy tắc lưu mẫu đồng bộ. Lưu ý: DISB vẫn fail-closed khi đổi bố cục chính chưa có profile; Wizard tùy ý chưa triển khai. Windows thao tác/in thực tế, bộ nguồn tháng 11 chưa truy cập, chưa nghiệm thu. Repo public đã xác minh; bốn file cũ nguyên vẹn, không thêm file thật mới. Không merge main.

### Hoàn thiện ánh xạ giải ngân & kho mẫu (25/11/2026)

Chủ dự án xác nhận repo Public và cho phép lưu mẫu nguồn của dự án. Giữ nguyên 4 workbook hiện hữu; rà soát cả 5 nhánh chỉ có 4 file đó. Đã tìm được metadata của 5 Excel nguồn khác trong thư viện, nhưng đọc/materialize bị từ chối vì không có đường dẫn raw bytes được cấp quyền. Danh sách `pendingOriginals` trong SOURCE_CORPUS.json; không lưu tên giả, không lấy file kết quả xuất làm nguồn. 
Nâng cấp resolver DISB theo nhóm tiêu đề duy nhất, thành phần cùng phạm vi, địa chỉ thực, hỗ trợ chèn cột và đảo thành phần rõ nghĩa ở bốn profile. Không tự đoán khi đảo phá nhóm hoặc thiếu/trùng vai trò. Trace dùng cột và dòng thực; kiểm tra cả tỷ lệ vốn đầu năm mẫu compact. CI lần đầu xem bên dưới.

- CI đầu `c98593ec4f854c007be7401222982f2cebfaf6a4`: [45645499084](https://github.com/cavoixanh638/KTXD-report/actions/runs/45645499084), 52/53 PASS; NOV_FIX_05 sai metadata fixture do copy layout DISB khác profile, gate từ chối đúng; không publish HTML. Đã chỉnh fixture và thêm test reject scope mismatch. Gia cố REV nhận diện cả cột định danh và tiêu đề nhóm tỷ lệ, bỏ giới hạn 100 cột; nhận diện đơn vị ĐVT/mâu thuẫn nhiều đơn vị, cảnh báo hệ số sai đơn vị ở chỉ tiêu neo (không ngưỡng % biến động), tránh tự chọn khi workbook có nhiều loại nguồn. CI mới đã đạt; xem bằng chứng tiếp theo.

- CI cuối [45645990437](https://github.com/cavoixanh638/KTXD-report/actions/runs/45645990437), implementation SHA `2fcd2403684c2d2dc55dc90ad813debaf2af51ae`: SUCCESS, **53/53 PASS**, 4/4 suites, 4/4 original workbook PASS, 3/3 nguồn corpus; typecheck/build PASS. HTML tự publish `1fc79a2a105f0b787d1e73fc06abf3f87a4ef8da`, `dist/index.html` 2355134 byte, blob `f7285b38a5f32436cf668f7c4c1a2d7b919a2bf8`, SHA-256 `ed242a2a999f1e29b007d7689525340d7e3d3a67453c684e879292691dcccc21`, artifact 15037817410. Tài liệu MASTER/PH1 và quy tắc Public đã đồng bộ. Còn 5 tệp mẫu pending vì thư viện từ chối raw bytes (không phải do Public); chưa nghiệm thu thao tác Windows và file tháng 11 thật. Không merge main. Người dùng chỉ Fetch/Pull và mở HTML.

### 03/12/2026 — Khôi phục nhận diện 30/11 và mốc đầu năm cố định 24/11

Yêu cầu mới: DISB_TOTAL_LOCALITY_V3 giữ F/G/H là kế hoạch cuối cùng sau điều chỉnh, C/D/E là vốn trước điều chỉnh tháng 9, không phải đầu năm. I/J/K thực hiện, L đối chiếu tỷ lệ thực I/F, M loại trừ khách quan lưu riêng. Mốc so sánh đầu năm của kỳ 30/11–31/12/2026 lấy **chỉ** từ dataset giải ngân xác minh đúng 24/11/2026 cùng phạm vi, header đầu năm rõ nghĩa; ghim ID riêng phiên, không dùng tháng 10/22/11/C của V3. Số hiện hành và bình quân vốn vẫn từ nguồn hiện hành; chênh lệch ngoặc = kế hoạch cuối cùng trừ initial_total_plan của địa phương cùng ID ở mốc 24/11. Thiếu mốc/ô hoặc nhiều phiên bản chưa chọn thì không tính chênh lệch; hiện cảnh báo và giữ số cuối cùng. Nút nạp mốc riêng không đổi nguồn hiện hành. Trace lưu cả hai file/ô/ngày/SHA. File 30/11 tìm thấy metadata nhưng không mở được trong lượt này; chưa tìm thấy workbook giải ngân 24/11, không gán nhầm file 22/11. Dùng fixture V3 đã được kiểm thử trước rollback và fixture 24/11 mô phỏng, không ghi nhận là file gốc. CI đợt đầu đã đạt.

- CI đợt đầu [47047460953](https://github.com/cavoixanh638/KTXD-report/actions/runs/47047460953): 55/55 PASS; HTML `2c092c0`. Bổ sung nguồn mốc vào sheet phạm vi/nhật ký XLSX, giới hạn chính sách đúng 30/11–31/12/2026, test không áp dụng mốc 2026 cho năm 2027. CI cuối đã đạt.

- CI cuối [47047653162](https://github.com/cavoixanh638/KTXD-report/actions/runs/47047653162), implementation `e7b40f55565e1660f39f430d0292381c756b848e`: SUCCESS, 55/55 tests, 4/4 suites, 4/4 workbook nguyên bản, corpus 3 nguồn, typecheck/build PASS. HTML publish `c2d6ed588f18115fbb09899cbc630977cac6759b`, 2370898 byte, blob `4b71cb721af1b22bddd0c4954404017ad581efe2`, SHA-256 `0bd2b667ab928fba9cc5afa18c365ac68235de2156bc71c6d48d80a24b44465e`, artifact 15691096976. MASTER/PH1 và hướng dẫn đồng bộ. File 30/11 gốc không mở được, file giải ngân 24/11 chưa tìm thấy; cần nạp đúng file và nghiệm thu thực tế. Không merge main. Không chạy lại npm ở máy người dùng.

### 03/12/2026 — Chủ dự án chốt thay mốc đầu năm 24/11 bằng 22/11

- Đọc trực tiếp workbook `Báo cáo giải ngân 22.11 xã phường(1).xlsx`, 984930 byte, SHA-256 `5336851d0dadfaa32fab4316893095fc2183058f4858db7cd258d4b677d76ae2`, Git blob `2aedd9fdcbca1d66543eb2ba5fbce298affcad41`. Sheet Tổng hợp: A1 xác nhận ngày 22/11/2026, C4:C5 kế hoạch vốn năm/tổng số, L4 tỷ lệ giao đầu năm, F4 kế hoạch sau điều chỉnh. C8:C121 có đủ 114 giá trị, tổng 15126519.937658732680 triệu đồng. Lưu bản trích độc lập tại `docs/data_checks/DISB_INITIAL_PLAN_20261122.csv`; **chưa lưu được byte Excel gốc**, không phải workbook đã đăng ký corpus. File 30/11 và các nguồn còn thiếu vẫn pending.
- Mốc 22/11 thay chính sách 24/11; tên key lưu session giữ vì tương thích. Không đổi kế hoạch cuối cùng, giải ngân, tỷ lệ và benchmark hiện hành. Bổ sung test migration pin 24/11 cũ. CI mới: chưa xác nhận; HTML đã phát hành trước đó chưa có chính sách mới.

### 03/12/2026 — Lưu workbook 22/11 nguyên bản

- Giải quyết trở ngại truyền file bằng Base64 đánh số đoạn, giải mã trực tiếp khi tạo blob Git. Blob xác minh trùng byte gốc: `2aedd9fdcbca1d66543eb2ba5fbce298affcad41`; SHA-256 gốc `5336851d0dadfaa32fab4316893095fc2183058f4858db7cd258d4b677d76ae2`; 984930 byte, ZIP hợp lệ, 12 sheet (11 ẩn). Lưu `data/reference/corpus/DISB_20261122_5336851d_Báo cáo giải ngân 22.11 xã phường(1).xlsx`, không lưu bản Base64 trùng lặp. SOURCE_CORPUS có thêm DISB_20261122; 4 file tham chiếu ban đầu giữ nguyên. Thêm kiểm thử mốc trên file thật, so sánh 114 giá trị độc lập với CSV audit. Các file không có byte vẫn pending. Repo public theo xác nhận chủ dự án. CI lần này chưa xác nhận.
- Trước cập nhật corpus, CI cho chính sách 22/11 tại [47055701279](https://github.com/cavoixanh638/KTXD-report/actions/runs/47055701279) đã SUCCESS, HTML `ad2f6078bffc825eb4b76abf2071de6aed0425d3`; lần kiểm thử mới tách biệt.

### 04/12/2026 — Bổ sung workbook thu NSNN 23/11 nguyên bản

- CI của commit `a066895cccb8f67d858a6df2081a21b3ad35af4d` đã SUCCESS ([47073037132](https://github.com/cavoixanh638/KTXD-report/actions/runs/47073037132)), bao gồm kiểm thử mốc vốn 22/11 thật.
- Lưu `data/reference/corpus/REV_20261123_abff05cf_Bc thu xa den 23.11-bc - (bỏ khách quan)(1).xlsx`, 150349 byte, SHA-256 `abff05cfe5042b0ffcceca76014f083a1c4f853d03c90bbdddedc22d1da3b75a`, Git blob `c5802f13288e1bb47906151dd16e0f98e10d38c8` trùng nguyên bản, kiểm tra ZIP hợp lệ. Sheet `LK den 23.11`: 113 địa phương, ngày chốt 23/11/2026, đơn vị triệu đồng. Ánh xạ theo header C/D/E, F/G/H, I/S/X; không dùng R/W như mẫu tháng 10. Golden values đọc từ giá trị cache Excel gốc, không refresh link ngoài. Bổ sung `REV_20261123` trong SOURCE_CORPUS.json. Giữ nguyên các file cũ; 6 workbook gồm 5 nguồn và 1 mẫu kết quả. Không sửa logic app. CI cho corpus mới chưa xác nhận.


### 04/12/2026 — Dòng 1 tổng dự toán thu NSNN / bình quân 114 địa phương

- Đã đối chiếu trực tiếp workbook REV_20261123: sheet LK den 23.11, C10 = 25651713 triệu đồng, 113 dòng chi tiết cộng đúng tổng. Mẫu số cố định 114; bình quân 225015.026315789... triệu. Không quy thiếu Bạch Long Vĩ thành 0.
- Thêm chỉ tiêu REV_BUDGET_SUMMARY đầu template, tính toán/trace, migrate phiên, gộp ô, đánh lại STT thực tế và kiểm thử Studio/in/XLSX. Không sửa workbook gốc hoặc các chỉ tiêu còn lại. CI của gói mới đang chờ xác nhận; CI trước đó 47259718110 đã SUCCESS.


### 04/12/2026 — Dự toán giao thu năm cố định và cảnh báo nguồn mới

- Bản dòng tổng/bình quân trước đã SUCCESS CI 47295220170, phát hành HTML `574d0c7d887f9a75aeee7464d9d991f0079a522a`.
- Cố định mốc dự toán thu năm 2026 từ workbook REV tháng 10 đã kiểm tra SHA; nguồn thu kỳ mới độc lập. Cảnh báo từng trường/chênh lệch/thiếu dữ liệu, cả nguồn tổng và địa phương ngoài nhóm đang chọn, trong Khối 1, panel cảnh báo và sheet audit XLSX. Tỷ lệ năm dùng thu thực tế hiện hành và mẫu số mốc; tỷ lệ kỳ vẫn dùng nguồn hiện hành. Bổ sung test dữ liệu thật tháng 10/23-11, thay đổi mô phỏng bù trừ, năm khác, trace và xuất file. CI của gói mới chưa xác nhận.


### 04/12/2026 — Ba tỷ lệ thu lấy trực tiếp từ nguồn

- Gói cố định dự toán năm trước đó đã SUCCESS CI [47306645756](https://github.com/cavoixanh638/KTXD-report/actions/runs/47306645756), HTML `bd33d3293a25a3d56894134975323f16ac7fb7a2`.
- Theo quyết định chủ dự án, ba tỷ lệ cá thể năm đọc trực tiếp từ REV hiện hành, phép tính chỉ audit. Thêm test nguồn thật 23/11, giữ nguyên tỷ lệ nguồn khi khác phép chia, không tính bù khi trống/lỗi, giữ số 0 hợp lệ, kiểm tra nguồn thiếu tử số và benchmark không bị đổi. Cập nhật inspector, cảnh báo và XLSX audit. CI mới chưa xác nhận; không thay file nguồn.

- CI đầu `47320070936`: typecheck/build/corpus/PH1 PASS; 58/60 test PASS. Hai kỳ vọng cũ được cập nhật: nhóm tỷ lệ không rõ nghĩa phải hiển thị thiếu và cảnh báo (thay vì tự tính bù), thêm đối chứng fixture đã xác minh nhóm và dịch cột AA/AB/AC; mô tả dự toán ghi tên cột động lấy từ địa chỉ ô thật. Chạy lại CI trước khi publish.

### 10/12/2026 — REV nhận diện linh hoạt và dự toán điều chỉnh QĐ 5203

- Lưu nguyên bản 30/11 và 10/12; 113 địa phương khớp, 13 tăng, 9 giảm, 91 giữ nguyên. Tổng C10 25651713 → 25651712.9975 triệu (giảm đúng 2500 đồng). Mốc 30/11 chỉ so sánh, dự toán và benchmark dùng nguồn hiện hành. Cột kỳ tùy chọn, bỏ nhóm khách quan, ngày chốt A3/F8. Bump mapping V4, reparse cùng hash 30/11 nhúng offline, dữ liệu cũ khác hash thiếu tỷ lệ cần nạp lại Excel. Không đổi file gốc, DISB, GPMB. Kiểm thử DEC10_REV_COMPARE và corpus mới; CI chưa xác nhận.

- CI `48507197053`: xác minh 8 workbook gốc, typecheck/build, PH1, source-corpus (7/7) và DEC10_REV_COMPARE PASS; 60/62 tests PASS. Sửa tương thích nhãn phiên chưa gắn nguồn và giới hạn màu tăng/giảm vào dự toán REV (giữ kiểu DISB cũ). Bổ sung kiểm tra SHA/ngày mốc ngay tại phép so sánh. Chạy lại toàn bộ CI.

### 10/12/2026 — DISB một nhóm kế hoạch và phụ lục phạm vi hẹp

- File thật 12 địa phương có một nhóm kế hoạch vốn C, giải ngân I, tỷ lệ O (hàng 4), ghi chú P; C không phải vốn giao đầu năm. Thêm nhận diện DISB_TOTAL_SINGLE_PLAN theo header, optional cột phụ, tỷ lệ nguồn, ghi chú; không bắt số cột/số địa phương; giữ từ chối nếu tổng/phạm vi/đơn vị mơ hồ. Tỷ lệ I/C; tổng/tổng phạm vi 12, không nhãn 114. Không tự thay nguồn đầy đủ bằng phụ lục phạm vi hẹp; nguồn thiếu địa phương/ô số không biến thành 0 hoặc crash. Lưu nguyên workbook và đăng ký hồi quy DEC10_DISB_SINGLE. CI chưa xác nhận.

- CI `48519132054`: nguyên bản SHA, TypeScript, build, corpus 8/8 và DEC10_DISB_SINGLE PASS; 63/64 tests PASS. Một kiểm thử cũ yêu cầu nguyên văn 'Chưa có số liệu' cho ô trống; giữ lại cách hiển thị đó, phân biệt ô công thức lỗi và giá trị không hợp lệ, chạy lại toàn bộ.


### 10/12/2026 — DEC10_BENCHMARK_COVERAGE (quy phạm mới, thay quy định hiển thị mốc một phần/nhãn 114 cố định)

- Phạm vi độc lập theo danh mục 114 địa phương DISB ngày 22/11/2026: thu NSNN đủ đúng 113 địa phương (các nguồn đã kiểm chứng thiếu Đặc khu Bạch Long Vĩ), hoặc đủ cả 114 nếu nguồn có; giải ngân ĐTC đủ đúng 114; GPMB theo danh mục 108 địa phương kiểm chứng từ file chủ dự án gửi 10/12/2026. GPMB chấp nhận địa phương phát sinh thêm trong danh mục 114, nhưng không dùng địa phương thêm để bù địa phương chuẩn bị thiếu. Mẫu tháng 10 dùng danh mục lịch sử theo SHA gốc. Không coi số dòng hoặc số địa phương được chọn là phạm vi chuẩn.
- File GPMB bao-cao-gpmb-all (8).xlsx: 462 dòng dự án, 108 địa phương, 6 dự án thiếu số liệu diện tích đã thu hồi cột S và tỷ lệ cột T. Dữ liệu kiểm chứng tại `docs/data_checks/GPMB_COVERAGE_UPLOAD_20261210.json`. Không tự suy ngày chốt từ ngày gửi hoặc hạn dự án. 108 địa phương có bản ghi không đồng nghĩa nguồn đã đủ mọi toán hạng.
- Chỉ hiển thị/tính mốc so sánh chung nếu đúng danh mục, không trùng bản ghi, đủ tất cả tử số và mẫu số dùng cho phép tính. Số 0 hợp lệ không phải ô trống. Không dùng nguồn kỳ cũ hoặc tự tính mốc từ phụ lục nhóm nhỏ; tùy chọn chấp nhận so sánh một phần không được vượt qua gate. Mốc tỷ lệ = tổng tử số / tổng mẫu số; giữ mốc nội bộ kiểm toán tách biệt với benchmark báo cáo.
- Khi thiếu phạm vi hoặc toán hạng: ẩn dòng mốc chung, nhận xét/chênh lệch và bình quân vốn tương ứng; giữ số cá thể và so sánh dự toán trước/sau điều chỉnh, ngày chốt, STT liên tục. Dòng tổng dự toán thu NSNN giữ mẫu số hành chính 114 theo quyết định trước, chỉ tính khi đủ phạm vi dự toán đã xác minh và không lệch tổng nguồn/chi tiết. Nhãn mốc tỷ lệ ghi đúng số địa phương thực sự tham gia. Khi đầy đủ, tự hiện lại theo cấu hình phiên. Studio, in/PDF, XLSX cùng engine; cảnh báo trên màn hình và sheet audit, không thêm footer nguồn vào bảng chính.
- Dữ liệu GPMB thuộc địa phương không có bản ghi trong phụ lục thiếu phạm vi hiển thị thiếu nguồn, không suy diễn là không có nhiệm vụ. Không sửa số nguồn hoặc dữ liệu các phiên.

- CI [48563757598](https://github.com/cavoixanh638/KTXD-report/actions/runs/48563757598) tại implementation `eb0622d8acfeaea64eeb692ee090f83c37418f99`: SUCCESS, 65/65 tests PASS, 4/4 suites, typecheck/build PASS, 4/4 workbook gốc PASS, corpus 8 nguồn đăng ký PASS. Job 149212782523, artifact 16413872287.
- Bản HTML đã phát hành `56fde31f96901eaab39eed219e42041e90664f4b`, blob `c1b246aa2421878302481dcc47ec861b61084146`, 2668223 byte, SHA-256 `fb4215a48118fc4ad6a74f09d8f02c7f0b637650580889ec8e3cc719dea9d08a`. Không merge main. Nghiệm thu trực tiếp Windows/PDF vật lý NOT_RUN. File GPMB mới được đọc toàn bộ và lưu audit, chưa lưu nguyên byte workbook mới vào corpus; test hồi quy dùng fixture synthetic và các nguồn thật đã đăng ký.


### 10/12/2026 — Phân biệt ghi chú điều kiện so sánh với lỗi nguồn; sửa bố cục A4

- Khắc phục việc đặt khối ghi chú độ phủ vào `a4-canvas-viewport` (flex ngang khiến giấy A4 bị đẩy sang bên). Ghi chú thu gọn `report-comparison-note` nằm ngay dưới toolbar, ngoài vùng cuộn/giấy A4; có Chi tiết mở/đóng và không xuất vào báo cáo in.
- Tách thiếu phạm vi, dòng thiếu số liệu và dòng chứa số liệu không hợp lệ; mỗi dòng bị tính một lần, ưu tiên phân loại không hợp lệ nếu có cả hai. GPMB đếm dòng dự án, REV/DISB đếm dòng địa phương. Đủ 109/109 có thể hợp lệ về danh mục, nếu thêm một địa phương so với danh mục 108 đã kiểm chứng. Không đổi điều kiện chặn so sánh. Trạng thái `REPORT_BENCHMARK_COVERAGE` là INFO, không tính vào nút Cảnh báo lỗi chất lượng; ghi chú vẫn truy cập được trong panel, audit XLSX và trace. Các lỗi dữ liệu thực tiếp tục hiển thị riêng.
- CI [48577497080](https://github.com/cavoixanh638/KTXD-report/actions/runs/48577497080): 65/65 tests PASS, 4/4 suites, typecheck/build PASS, kiểm tra nguồn và phát hành PASS. Implementation `e87b156414d458d47c444f6cc6fb7f415d4b65b8`; HTML `26cd61884dac5a981e7feabb7856b1a474ab3591`; blob `05350c1d2f61e832de20e178098fcd5046922e60`, 2672298 bytes, SHA256 `0992679d3d9040b7be5870e92c3ec9a229d2199dd1adb7bed3592ca25a919068`. Kiểm thử bổ sung xác nhận ghi chú nằm ngoài A4, phân biệt missing/invalid và nguồn đủ phạm vi nhưng thiếu toán hạng. Chưa xác minh bố cục trực tiếp trên máy Windows của chủ dự án.


### 10/12/2026 — Tổng dự toán thu NSNN không so sánh với kỳ trước

- Theo yêu cầu chủ dự án, dòng `REV_BUDGET_SUMMARY` chỉ hiển thị tổng dự toán hiện hành và bình quân = tổng/114. Không dùng mốc 30/11 cho dòng tổng, không ghi ngoặc tăng/giảm/giữ nguyên/thiếu mốc, không gắn cảnh báo hoặc trace so sánh kỳ trước vào dòng này. Bỏ so sánh tổng giữa hai kỳ ở audit; vẫn đối chiếu tổng với chi tiết cùng nguồn hiện hành và giữ điều kiện đủ phạm vi. Giữ nguyên so sánh dự toán từng địa phương với 30/11, không sửa dữ liệu gốc hoặc các chỉ tiêu khác.
- Kiểm thử DEC10_REV_COMPARE trên hai workbook thật; xác nhận kết quả hiển thị/print/XLSX và trace chỉ dùng nguồn hiện hành cho dòng tổng, độc lập có/không có mốc so sánh; nhận xét cá thể giữ nguyên. CI [48578650188](https://github.com/cavoixanh638/KTXD-report/actions/runs/48578650188) SUCCESS, 65/65 tests PASS, 4/4 suites, typecheck/build/nguồn/phát hành PASS. Implementation `589f66ec6219bf3f43bbc74dac2357ac02ca841c`; HTML `03a5ae7ecae5c555bd22ff4e4071c769ff03b3bd`; SHA256 `873ca16634ff56139550775fe5df470020720426060cb22a05e5be781d8cac92`. Chưa kiểm tra trực tiếp trên máy Windows của chủ dự án.

### 10/12/2026 — Làm tròn dòng tổng dự toán NSNN

- Dòng REV_BUDGET_SUMMARY hiển thị tổng hiện hành và bình quân /114, cả hai làm tròn HALF_UP đến hàng đơn vị (0 chữ số thập phân) theo đơn vị tiền đang chọn. Dữ liệu gốc, phép chia, đối chiếu tổng/chi tiết và trace exactDecimal giữ nguyên; không thay đổi độ chính xác của các dòng khác. Không so sánh tổng với kỳ trước. Ví dụ tỷ đồng: 25.652 tỷ đồng; bình quân 225 tỷ đồng/địa phương. Kiểm thử cả triệu đồng, web/in/XLSX và giá trị chính xác trước làm tròn.
- CI [48581201029](https://github.com/cavoixanh638/KTXD-report/actions/runs/48581201029) SUCCESS; 65/65 tests, 4/4 suites, typecheck/build/nguồn/phát hành PASS. Implementation `9bea9a7c4751d7d0f4742b4a21f059a2bd02550f`; HTML `2169cda0524a6b85dba957863d2ef7bef7ef955c`; SHA256 `64adcd614ffd9cca71eac37f7540ad5f91d2caaf9a28f6af7883df0e76dd19a8`. Windows visual check NOT_RUN.

### 17/12/2026 — Sửa mẫu số GPMB bảng phẳng
- Gốc triển khai: `3db00a7ae08c1bbfc4a8fcff428d9f9313668793`. Phạm vi: adapter phẳng, chặn nguồn cũ, truy vết chỉ tiêu và kiểm thử độc lập. Giữ nguyên Excel đầu vào, phần thu/giải ngân và profile GPMB phân nhóm.
- Hai nguồn đối chiếu cục bộ: 446 và 462 dự án, lần lượt 109 và 108 địa phương; 439/439 và 456/456 dòng đủ căn cứ khớp S/J với T đến 0,005 điểm %. Trường Tân 7.903/7.903 m² = 100%. Cả hai tệp còn ô thiếu tiến độ; không bật mốc chung. Không đưa hai workbook người dùng vào thay đổi Git.
- Cổng kiểm soát đề xuất: xác nhận file/sheet/ô, kỳ và phạm vi; tính độc lập dựa trên nguồn, ưu tiên dòng phân biệt mẫu số; đối soát số trong báo cáo chính, Excel, In/PDF và hồ sơ giải trình; tách lỗi chặn, cảnh báo nguồn và thiếu thông tin. Không suy diễn số liệu ngoài nguồn.
- Typecheck, build, xác minh corpus và 70/70 bài kiểm thử đạt cục bộ. Không tự gộp hoặc xác nhận thay người dùng trên Windows.

- Chạy lại bản HTML trên ba bộ nguồn tháng 10, 11, 12 ở cấp máy tính toán, Studio/HTML in và Excel. GPMB phân nhóm Hồng Châu 30,09% giữ nguyên. Ái Quốc không có dòng GPMB trong hai nguồn phẳng, hiển thị “Không có nhiệm vụ GPMB” theo quy ước đã xác nhận; trace ghi thiếu bản ghi, không gán 0%. Tệp DISB 12 địa phương không dùng làm mốc chung.
- Đối chiếu độc lập Excel cũ: 240/240 tỷ lệ DISB so vốn hiện hành tại 22/11, 30/11 và phụ lục 12 địa phương; 1.336/1.336 tỷ lệ REV có đủ tử, mẫu, tỷ lệ nguồn ở bốn bộ. Ô tỷ lệ thu tiền sử dụng đất V42 (Xã Vĩnh Thuận, 10/12) để trống trong Excel nguồn dù có dự toán; không tự điền thay.

### 17/12/2026 — Hai tùy chọn so sánh số giao bằng Excel gốc
- Phát triển từ bản phát hành GPMB `a19d4d367c120608d89b5c84186577b537c202fa` (CI [50024295364](https://github.com/cavoixanh638/KTXD-report/actions/runs/50024295364)). Kiểm tra typecheck, corpus gốc, build và 71/71 test cục bộ. Nguồn gốc chỉ làm mốc trong phiên và không chuyển nguồn hiện hành.
- Chạy bản HTML với nguồn thật: thu Hưng Đạo 10/12 so Excel 30/11 cột C tăng 118,365 tỷ; giải ngân Ái Quốc F12 ngày 30/11 so F10 ngày 22/11 giữ nguyên; Nhị Chiểu tăng 65,736702 tỷ. Bật/tắt không đổi giá trị gốc của chỉ tiêu, tỷ lệ và tổng dự toán. Đối chiếu Studio, HTML in, nội dung Excel và bộ cũ tháng 10, 11, 12. Không đưa workbook ngoài corpus vào Git. Chưa thử trực tiếp trên Windows của người dùng.
