# KẾ HOẠCH CON 1 — BÁO CÁO KTXH THEO MẪU KẾT QUẢ TỔNG HỢP

**Mã:** KTXH-PH1 / **Phiên bản:** V2.2 / **Trạng thái:** PLANNED_NOT_IMPLEMENTED  
**Ưu tiên:** HOÀN THÀNH SẢN PHẨM DÙNG ĐƯỢC TRƯỚC, KHÔNG CHỈ DỰNG DEMO.  
**Tài liệu chủ quản:** `docs/specs/KTXH_OFFLINE_MASTER_SPEC_V2_2_CURRENT.md`. Nếu có mâu thuẫn, theo Master V2.2; báo cáo vấn đề chứ không tự bỏ điều kiện dữ liệu.

## 1. Đầu ra và giới hạn

Đầu ra là **webapp thực sự chạy offline trên Chrome/Edge, mở `dist/index.html` trực tiếp bằng `file://`**, dùng bốn file tham chiếu trong `data/reference/`; tệp `Kết quả Tổng hợp chỉ tiêu KTXH 11 xã.xlsx` là **mẫu bố cục/chỉ tiêu, không phải tập xã mặc định**. Người sử dụng nhập ba file nguồn hoặc phục hồi bộ hồ sơ đã nhập; tạo số lượng phiên tùy ý, mỗi phiên chọn bất kỳ số lượng xã/phường/đặc khu nào. Giai đoạn 1 phải nhập được **đúng cấu trúc nguồn đã chốt**, không bắt buộc nhận dạng mọi Excel lạ. Tối ưu tốc độ có thể làm sau nhưng dữ liệu không được tính sai.

**Không có trong Phase 1:** bộ thiết kế hoàn toàn tùy ý cho hàng trăm nguồn mới, trình xây công thức đa bước bằng AST tùy ý, mapping wizard cho mọi thay đổi layout, dashboard nhiều biểu đồ và phân tích xu hướng liên kỳ; các nội dung này thuộc kế hoạch con 2. **Không được đẩy sang giai đoạn 2**: tính chuẩn, xử lý MISSING, ngày chốt, truy vết CalculationTrace, danh sách thiếu nguồn, cảnh báo M/I/D, multi-session, sao lưu/khôi phục, xuất báo cáo theo mẫu, bảo mật offline.

## 2. Dòng chỉ tiêu cố định gốc cần dựng được (14 dòng, sheet `RESULT_REFERENCE!Sheet1`)

| Dòng mẫu | Chỉ tiêu người dùng thấy (cho đổi tên) | Cách tạo từ nguồn, dạng dữ liệu | Quy tắc hiển thị |
|---:|---|---|---|
| 3 | Dự toán thu NSNN năm | REV C theo địa phương → tỷ đồng | Số, đơn vị tách khỏi giá trị |
| 4 | Tỷ lệ thu NSNN của từng địa phương so với dự toán | REV I/C × 100 | %; nếu C=0: không chia, giải trình |
| 5 | Trong đó: tỷ lệ thu tiền sử dụng đất | REV R/D × 100 | %; nếu D=0,R>0: phát sinh ngoài dự toán |
| 6 | Tỷ lệ thu không gồm tiền đất | REV W/E × 100 | %; không tính trùng các sắc thuế chi tiết |
| 7 | Kế hoạch vốn đầu tư công của từng địa phương sau điều chỉnh, bổ sung | DISB F theo địa phương → tỷ đồng | Số |
| 8 | So với mức vốn giao bình quân một địa phương | So F với `SUM(F của 114)/114` | Mốc tiền tuyệt đối, không AVERAGE tỷ lệ |
| 9 | Tỷ lệ giải ngân trung bình của 114 địa phương (nhãn quy ước; phạm vi tính động) | DISB `SUM(I13:I126)/SUM(F13:F126)` × 100 | 67,10% theo nguồn mẫu, không lấy 76% từ bảng gốc |
| 10 | Tỷ lệ giải ngân của địa phương | DISB I/F × 100 | %; chú thích Q/P nếu có |
| 11 | Nhận xét tỷ lệ giải ngân | So dòng 10 với mốc dòng 9 theo ngưỡng cấu hình | Cảnh báo sai khác phương pháp/ngày, có lý do |
| 12 | Kinh phí phân bổ GPMB cho từng địa phương | GPMB tổng G các dự án thuộc địa phương → tỷ đồng | Giữ nguyên tổng VND để tính |
| 13 | Diện tích phải GPMB của từng địa phương | GPMB tổng D các dự án thuộc địa phương → m² | Có thể chọn ha và định dạng |
| 14 | Tỷ lệ GPMB trung bình của 114 địa phương (nhãn quy ước) | GPMB `SUM(I dự án)/SUM(D dự án)` trên phạm vi nguồn hiện có | 72,13% trên 108 địa bàn, PARTIAL; **không ghi 70,8% của 114** |
| 15 | Tỷ lệ GPMB địa phương theo diện tích | GPMB `SUM(I dự án)/SUM(D dự án)` | **Phương pháp duy nhất được hiển thị**; không có lựa chọn bình quân tỷ lệ M |
| 16 | Đánh giá GPMB | So dòng 15 với mốc hợp lệ và phù hợp | Nếu thiếu thành phần hoặc khác phạm vi/ngày: chưa đủ cơ sở, không tự kết luận |

Cho ẩn/hiện và thay thứ tự 14 dòng, tạo nhóm và sao chép/đổi nhãn chỉ tiêu, nhưng không đổi công thức nền một cách âm thầm. Không chép 11 tên xã và mốc 76%, 70,8% từ bảng mẫu làm dữ liệu mặc định.

## 3. Luồng sử dụng chính — bắt buộc có đủ từ bản đầu

1. **Mở app:** Trang quản lý phiên; có nút `Tạo báo cáo`. Phiên mới mở với **0 địa phương** và mẫu 14 dòng.
2. **Nhập nguồn:** Chọn DISB, REV, GPMB; xác minh SHA fixture khi chạy test; hiện tên tệp, sheet được nhận diện, đơn vị theo cột, phạm vi 114/113/108, và ngày chốt độc lập. Thu NSNN chưa chắc ngày chốt: yêu cầu nhập/xác nhận trước khi chính thức tính.
3. **Chọn đơn vị:** Lọc xã/phường/đặc khu, tìm không dấu chỉ trong tìm kiếm, chọn N bất kỳ; ghép dữ liệu theo tên NFC chính xác có dấu + loại; phân biệt Cẩm Giang / Cẩm Giàng, Hưng Đạo / Trần Hưng Đạo.
4. **Bảng kết quả:** Cột trái STT/Chỉ tiêu ghim, địa phương ở các cột ngang, cuộn khi nhiều xã; số tiền, %, diện tích có đơn vị nhất quán; tất cả dòng 3–16 theo mẫu có thể hiển thị; người dùng tùy chỉnh trong mục 4.
5. **Chi tiết ô:** Bấm ô, mở `CalculationTrace` nêu công thức, tử/mẫu, danh sách dự án hoặc nguồn địa phương, số gốc, quy đổi, làm tròn, ngày và file/sheet/cell, bản ghi bị bỏ và lý do; phép tính không có trace là FAIL.
6. **Cảnh báo và ghi chú:** Chỉ báo cờ liên quan xã đang chọn; Q của DISB giữ nguyên văn, tỷ lệ điều chỉnh nếu có chỉ là ghi chú/chưa xác minh; M GPMB **chỉ dùng để đối chiếu I/D theo từng dòng dự án**, không tạo tỷ lệ trung bình dự án.
7. **Lưu phiên:** Có 5 xã ở A, 7 phường ở B; đổi phiên/nhân bản/đặt tên; export file backup toàn workspace, restore từ file; không coi lưu trình duyệt là backup bền vững.
8. **Xuất:** XLSX có ô số thực, kiểu tiền/%/diện tích, tối thiểu trình bày giống bảng mẫu; in/lưu PDF bằng trình duyệt, phân trang, ngày chốt/coverage/ghi chú/cảnh báo; file xuất kèm audit phép tính và thông tin nguồn theo quy định Master.

## 4. Tùy chỉnh bắt buộc trong giai đoạn 1

- Tên phiên, mô tả, danh sách/thứ tự địa phương; tạo, nhân bản, chuyển, xóa có xác nhận; không giới hạn cố định N=11.
- Tiêu đề chính, tên/nhóm/thứ tự dòng; ẩn/hiện dòng và nhóm; chọn đơn vị tỷ đồng/triệu đồng, m²/ha và số chữ số; định dạng dấu phân cách; font/cỡ chữ, chiều rộng cột, căn lề, màu nhóm, màu trạng thái; lưu trong session.
- Mốc so sánh đúng nghiệp vụ (114 nếu đủ, 113/108 nếu không đủ ghi rõ `tham khảo`, city-total nếu có nguồn đúng và người dùng xác nhận); ngưỡng nhận xét và từ ngữ `cao hơn`, `thấp hơn`, `chưa đủ cơ sở` có thể sửa.
- Cho phép sử dụng lại hoặc nhân bản chỉ tiêu hiện có với cùng bộ công thức đã kiểm chứng; **không cần** bộ AST công thức tự do ở giai đoạn 1. Người dùng không thể đổi nhãn phạm vi 108/113 thành 114 hoặc tắt truy vết.
- Có thể xuất chỉ địa phương và chỉ tiêu đang chọn, phục hồi đúng cấu hình sau khi đóng trình duyệt và mở backup.

## 5. GPMB — chỉ một phương pháp tỷ lệ, riêng cờ đối chiếu cột M

- Mọi tỷ lệ GPMB dùng tổng I (diện tích đã GPMB *đã ghi nhận*) / tổng D (diện tích phải GPMB) × 100. Giữ D của dự án có I trống, không đóng góp vào tổng I đã ghi nhận và gắn PARTIAL_AGGREGATE; **không** tự biến I trống thành 0 đã xác nhận.
- Chỉ xét **dòng dự án** có A là STT số, `D>0` và I, M là số hợp lệ. `expected_pct=100*I/D`, `difference_pp=source_M-expected_pct`. Nếu `abs(difference_pp)>0,1` điểm phần trăm → `WARNING_MISMATCH`; nếu lệch nhỏ → INFO tùy ngưỡng; thiếu I/M → `MISSING_COMPONENT`, D<=0/không hợp lệ → `UNCOMPUTABLE`, không tính tỷ lệ so sánh. Không so sánh M ở dòng tổng xã với I/D vì dòng đó mang ý nghĩa khác.
- Trên 422 dự án mẫu có 12 dự án sai khác >0,1 điểm phần trăm; cung cấp danh sách dự án, địa phương, sheet, dòng, M, I, D, tỷ lệ tính lại và chênh lệch. Không tự sửa ô M. Không hiển thị bất kỳ dòng hoặc tùy chọn `Bình quân tỷ lệ dự án` nào trên bảng báo cáo, bảng mốc chuẩn hay tệp xuất.

## 6. Thông tin nguồn thiếu — bắt buộc báo tên, không chỉ số lượng

- Danh mục kiểm tra trong bộ fixture là 114 địa phương từ DISB; đây là **baseline tham chiếu trong bộ mẫu**, không tự nhận là danh mục pháp lý vĩnh viễn cho mọi kỳ.
- REV 113: thiếu bản ghi của **Đặc khu Bạch Long Vĩ**.
- GPMB 108: thiếu bản ghi của **Phường Lưu Kiếm, Phường Ái Quốc, Xã Hùng Thắng, Xã Thái Tân, Xã Tân Minh, Đặc khu Bạch Long Vĩ**.
- DISB 114: không thiếu địa phương ở cấp bản ghi, nhưng vẫn có ô thành phần trống. GPMB có dự án thiếu kết quả I tại dòng 107 (Kinh Môn), 173 (Tân Hưng), 365 (Kiến Hưng) — **khác** với địa phương hoàn toàn không có bản ghi.
- UI Import hiển thị bảng `Địa phương | Nguồn | Tình trạng | Trường/dòng thiếu | Lý do có thể khẳng định | Thời điểm`; báo cáo đang chọn chỉ liệt kê thiếu liên quan phiên; khi xuất có phụ lục nguồn thiếu. Quy ước: `NO_LOCALITY_RECORD` (không có dòng trong file), `FIELD_MISSING` (có dòng nhưng ô trống), `PARTIAL_AGGREGATE` (có dự án nhưng thiếu thành phần), `ZERO_VALID`, `ERROR`, `DATE_UNVERIFIED`, `UNMATCHED`. Không suy luận 'không có dự án' từ 'không có bản ghi'.
- Tỷ lệ benchmark được tính theo tổng/tổng trên **phạm vi có dữ liệu**, ghi N được tính, N kỳ vọng, tên các địa phương không có nguồn, các dòng bị bỏ và vì sao; không bù 0, không đổi tên 113/108 thành 114.

## 7. Cấu trúc module tối thiểu và quy tắc khóa đầu ra

`src/core/sourceReaders.ts` (ba profile cố định, chọn sheet đúng); `src/core/localities.ts` (ID, matching), `src/core/coverage.ts`, `src/core/indicators.ts`, `src/core/decimal.ts`, `src/core/calculationTrace.ts`, `src/core/warnings.ts`, `src/core/sessions.ts`, `src/ui/reportGrid.ts`, `src/ui/cellInspector.ts`, `src/export/xlsx.ts`, `src/export/print.ts`, `src/backup/workspace.ts` (đặt tên tương đương được chấp nhận, nhưng phải tách trách nhiệm). Mọi con số dùng chung một engine cho UI và tệp xuất; không nhúng ô sai thành dữ liệu cố định trong source code.

Ở đầu vào, tệp Excel không được phép chạy VBA, macro hoặc external link; chuỗi trong ô phải escape; không dùng `eval`. `dist/index.html` tự chứa thư viện offline; runtime cấm yêu cầu Internet. Thông tin dữ liệu thuộc quyền người dùng, không tự gửi ra ngoài.

## 8. Bàn giao, kiểm thử và tiêu chí PASS — cổng PH1

| Mã | Công việc | Có thể nghiệm thu khi |
|---|---|---|
| PH1-01 | Đọc 4 workbook cố định và fingerprint + phiên bản nguồn | SHA nguồn đúng; chọn đúng visible sheet; ngày chốt yêu cầu xác nhận; import không sửa Excel |
| PH1-02 | 14 dòng mẫu + Decimal/units + benchmark | Tính đủ từng dòng 3–16 từ nguồn; thu 113, giải ngân 114, GPMB 108; tử/mẫu và mốc đúng |
| PH1-03 | QC GPMB + tình trạng nguồn thiếu | 12 sai khác M/I/D được đánh dấu; thiếu REV 1, GPMB 6; 3 dự án I trống là PARTIAL, không tự thành 0 |
| PH1-04 | Chọn đơn vị/multi-session/tùy chỉnh | Phiên A 5 xã + phiên B 7 phường, không mặc định xã, đổi nhãn/bố cục/ngưỡng, chuyển/backup/restore không mất |
| PH1-05 | Xem CalculationTrace mọi ô | Từ từng kết quả giải trình được các bản ghi tham gia, số hạng, loại trừ, nguyên nhân, thời điểm, đơn vị |
| PH1-06 | Báo cáo hoàn chỉnh offline | In/PDF, XLSX đúng numeric/style mẫu, phụ lục nguồn thiếu/audit; tắt mạng mở bằng `file://` Chrome/Edge vẫn chạy |

Bộ test gốc T01–T58 dùng lại, với T05/T35/T45 được sửa theo Master V2.2; các ca mới T59–T66 nằm ở Master. **Không tự công bố PH1 DONE** khi chỉ có giao diện hoặc số liệu copy từ bảng mẫu. Báo cáo nghiệm thu PH1 cần bảng đối chiếu 14 dòng, số liệu 5/7 địa phương, bằng chứng QA xuất và log runtime; các bài test đòi mapping động hay formula editor tự do chuyển kiểm ở PH2 và ghi rõ `DEFERRED_BY_SCOPE`, không ghi PASS giả. Mọi lỗi tính toán, thiếu nguồn, mốc sai phạm vi, trace thiếu, mất session, offline không chạy đều là `BLOCKER` của PH1.

**Điều kiện chuyển PH2:** người dùng đã có sản phẩm theo mẫu và bằng chứng nghiệm thu PH1 trên commit SHA cụ thể; PH2 phát triển trên nền PH1, không dựng lại các phần đã PASS trừ khi thay đổi có ảnh hưởng và kiểm chứng hồi quy.

## 24/11/2026 — Điều chỉnh PH1 đã chốt

Tuân thủ mục **Cập nhật quy phạm PH1 ngày 24/11/2026** trong MASTER hiện hành. Không dùng mô tả R/W và dòng 13–126 của file tháng 10 làm mặc định cho file tháng 11. PH1 hỗ trợ REV nhận diện tiêu đề ngữ nghĩa, DISB_TOTAL_LOCALITY_V2, ngày chốt độc lập, dòng Kết quả thu NSNN tùy chọn mặc định ẩn/đánh lại STT, A4 ngang tối đa 11 địa phương/cụm, ô gộp ba benchmark REV/DISB/GPMB và bỏ footer nguồn bảng chính. Các sheet kiểm toán và trace vẫn bắt buộc. Các test NOV_FIX_01…03 bổ sung cho T01–T66; nghiệm thu theo SHA mới, không kế thừa PASS cũ. Mẫu 14 dòng là cơ sở, tùy chọn có thể tăng/giảm dòng hiển thị. Không triển khai PH2 trong đợt này.

### Nhãn chỉ tiêu cập nhật 24/11/2026

| Mã chỉ tiêu | Nhãn chuẩn trên bảng chính (114 địa phương) |
|---|---|
| `REV_BENCHMARK_RATE` | Tỷ lệ thu NSNN trung bình của 114 địa phương (đến ngày 23/11/2026) |
| `REV_RATE_Y` | Tỷ lệ thu NSNN của từng địa phương so với dự toán |
| `DISB_PLAN` | Kế hoạch vốn đầu tư công của từng địa phương sau điều chỉnh, bổ sung |
| `DISB_BENCHMARK_RATE` | Tỷ lệ giải ngân trung bình của 114 địa phương (đến ngày 22/11/2026) |
| `GPMB_BUDGET` | Kinh phí phân bổ GPMB cho từng địa phương |
| `GPMB_AREA_PLAN` | Diện tích phải GPMB của từng địa phương |
| `GPMB_BENCHMARK_AREA_RATE` | Tỷ lệ GPMB trung bình của 114 địa phương (đến ngày 24/11/2026) |

Ngày chốt là dữ liệu động theo nguồn của phiên, không cố định các ngày minh họa. Theo yêu cầu trình bày mới nhất của chủ dự án, cả ba nhãn benchmark mặc định ghi cố định `trung bình của 114 địa phương`, không ghi `113/114 địa phương có dữ liệu` hoặc `108/114 địa phương có dữ liệu` trên bảng chính. Đây là tên quy ước của chỉ tiêu trên báo cáo, không phải xác nhận nguồn đủ dữ liệu; độ phủ thực tế, tên đơn vị thiếu, phạm vi tính toán và cảnh báo vẫn lưu đầy đủ trong quản lý nguồn, CalculationTrace và các sheet kiểm toán. Phương pháp vẫn tổng/tổng, không AVERAGE tỷ lệ; mọi cảnh báo chất lượng và trace vẫn giữ nguyên. Khi bật REV_BENCHMARK_RATE, REV_RATE_Y là dòng con không lặp ngày; khi không bật, dòng tỷ lệ từng địa phương giữ ngày chốt như trước. Chỉ di chuyển các tên mặc định/nhãn cũ đã nhận diện; bảo toàn nhãn riêng do người dùng đặt.

Chỉ tăng cỡ chữ giá trị của ba tỷ lệ trung bình REV/DISB/GPMB: Studio/grid và bản in/PDF dùng `1.1em` (tăng 10% so với số liệu thông thường), Excel dùng 11 pt thay vì 10 pt, định dạng phần trăm và căn giữa giữ nguyên. Không tăng cỡ chữ nhãn chỉ tiêu hoặc giá trị của từng địa phương; gộp cả ba benchmark REV/DISB/GPMB. Nhãn mặc định cũ theo độ phủ được tự chuyển sang mẫu 114; giữ tên riêng của người dùng.

### Bổ sung phân phối và gộp benchmark

Ba chỉ tiêu tỷ lệ trung bình REV/DISB/GPMB đều gộp toàn bộ cột địa phương trong mỗi nhóm/trang ngang, gộp hàng trong Studio dọc và merge ô giá trị trong Excel. Mỗi nhóm/trang chỉ hiển thị một kết quả, căn giữa; giữ cỡ chữ lớn hơn 10% (Excel 11 pt), trace chung, công thức và phạm vi nguồn. Không gộp chỉ tiêu riêng từng địa phương.

Bản chạy duy nhất `dist/index.html` được theo dõi trực tiếp trong Git; người dùng clone hoặc Fetch/Pull origin nhánh phân phối rồi mở file bằng Chrome/Edge, không cần cài Node.js, npm, chạy build hoặc mở server. GitHub Actions hiện có trên nhánh `ai/november-source-report-fix-20261124` (và `main` sau khi được merge) chạy xác minh 4 nguồn tham chiếu, typecheck, build, test và chỉ sau khi đạt mới commit riêng file HTML đã build bằng GITHUB_TOKEN. Không force-push; bot push không kích hoạt lại CI. Các nhánh khác chỉ phân phối sau khi được hợp nhất hoặc build có chủ đích. Không commit `node_modules`, các tệp nguồn người dùng nhập hay đầu ra khác. HTML chỉ nhúng ba workbook tham chiếu đã được cho phép; không đưa dữ liệu phiên cá nhân vào repo. Nếu CI thất bại hoặc push bị từ chối, chưa công bố bản mới là sẵn sàng. Bản build thủ công chỉ dành cho phát triển.

### Bổ sung 25/11/2026: Nạp 3 file mới nhất

Tuân thủ mục 5 MASTER: bộ chọn latest theo ngày chốt đáng tin, phạm vi DISB, SHA/thời điểm nhập lần đầu để phân định cùng ngày, fallback mẫu có điều kiện và preview xác nhận đủ ba nguồn. Không tự cập nhật các phiên khác; giữ ngày xác nhận khi nhập lại cùng nội dung/mapping. Bổ sung NOV_FIX_05.

### Bổ sung PH1 — Source Schema Guard V1 và corpus nguồn

Áp dụng MASTER mục 6–7. Đây là gate tính đúng dữ liệu của PH1, không chờ PH2; DISB/REV/GPMB remap theo tiêu đề và nhóm rõ nghĩa, bố cục không xác minh được bị từ chối, nguồn chưa xác minh không được lập/xuất báo cáo. NOV_FIX_06/07 + source-corpus.spec.ts. Lưu mẫu nguồn gốc được chủ dự án cung cấp theo manifest trên repo Public đã được xác nhận; không tự upload từ webapp offline.

Bổ sung MASTER mục 8: DISB remap bốn profile; REV remap định danh, nhóm tỷ lệ; cảnh báo xung đột đơn vị và hệ số đổi đơn vị; test NOV_FIX_01/02/05/06/07 mở rộng. Chưa đưa 5 file pending vào corpus vì chưa có raw bytes.

### 03/12/2026 — Nguồn giải ngân 30/11 và mốc 22/11

Áp dụng MASTER mục 9. DISB_TOTAL_LOCALITY_V3: kế hoạch cuối cùng F, thực hiện I, tỷ lệ I/F; C chỉ là vốn trước kỳ điều chỉnh tháng 9. So sánh đầu năm dùng duy nhất mốc đã xác minh 22/11/2026, cùng phạm vi, ghim riêng phiên. Không ghim kế hoạch cuối cùng vào nguồn cũ. Khi thiếu mốc, vẫn hiển thị kế hoạch cuối cùng nhưng bỏ chênh lệch. NOV30_DISB và NOV30_INITIAL22 kiểm thử cả hai nguồn và các đầu ra.


### 04/12/2026 — Dòng tổng dự toán thu NSNN đầu bảng

Bổ sung chỉ tiêu `REV_BUDGET_SUMMARY` đứng đầu bảng, mặc định hiện, có thể đổi nhãn và ẩn/hiện. Lấy tổng dự toán năm từ trường `annual_total_budget` (cột theo ánh xạ tiêu đề REV) của dòng TỔNG SỐ khối địa phương đã nhận diện; đối chiếu với tổng các dòng địa phương hợp lệ, không cộng trùng dòng tổng. Nếu thiếu dòng tổng hợp lệ, cộng các dòng địa phương có số hợp lệ và lưu độ phủ; nếu tổng nguồn khác tổng chi tiết, giữ tổng nguồn và cảnh báo trong trace. Không coi ô/bản ghi thiếu là 0. Bình quân = tổng / 114, luôn dùng mẫu số 114 bất kể độ phủ hay số địa phương đang chọn. Đổi đơn vị và làm tròn theo tùy chọn tiền tệ; thể hiện cả tổng và bình quân trong một ô chung, gộp ngang/dọc, In/PDF/XLSX. Trace lưu tổng gốc, nguồn ô, tổng đối chiếu, số chia 114 và độ phủ thực. File 23/11: C10 = 25.651.713 triệu, 113 dòng chi tiết cộng đúng bằng C10; bình quân = 225.015,026315789... triệu. Không thay các chỉ tiêu tỷ lệ hoặc nguồn hiện hành. Thêm ID hàng ổn định 32, không đổi ID hàng cũ; migrate phiên cũ, giữ nhãn và trạng thái ẩn/hiện. Đánh STT liên tiếp theo dòng chính thực tế hiện ra, dòng phụ không đánh số, các dòng GPMB bổ sung ở cuối tự tăng/giảm.


### 04/12/2026 — Dự toán giao thu năm cố định

Dự toán giao thu NSNN năm là số cố định trong năm theo yêu cầu chủ dự án. Năm 2026 ưu tiên workbook tham chiếu REV tháng 10 đã xác minh SHA-256; không lấy cột C/D/E của file kỳ mới ghi đè mốc. Phiên dùng riêng REV_ANNUAL_BUDGET cho tổng dự toán, bình quân /114, dự toán từng địa phương và mẫu số tỷ lệ thu so dự toán năm (tổng thu/tiền đất/không gồm tiền đất). Số thực thu và kế hoạch kỳ lấy REV hiện hành. Đối chiếu từng giá trị C/D/E và tổng theo ánh xạ ngữ nghĩa, cùng năm, cùng định danh; phát cảnh báo mọi khác biệt hoặc thiếu dữ liệu, ghi rõ số mốc/số mới, chênh lệch, địa phương, file/ô, kể cả địa phương không được chọn. Không tự sửa workbook, không lấy số mới thay dữ liệu mốc còn thiếu, không mặc định 0. Nếu chưa có mốc hợp lệ, cảnh báo và chỉ dùng dự toán nguồn đang gắn; không dùng mốc 2026 cho năm khác. Năm khác dùng nguồn cùng năm đã xác minh, ghim phiên; không tự đổi mốc vì cập nhật nguồn. Trace và Excel audit ghi cả nguồn số thu hiện hành và nguồn dự toán năm. Mẫu 2026 cũ có 113 dòng chi tiết; tổng 25.651.713 triệu, bình quân chia 114; giữ độ phủ thực.


### 04/12/2026 — Dùng tỷ lệ thu chính thức

Ba chỉ tiêu tỷ lệ thu so dự toán năm từng địa phương (`REV_RATE_Y`, `REV_LAND_RATE_Y`, `REV_NONLAND_RATE_Y`) lấy trực tiếp tỷ lệ chính thức đã lưu trong REV hiện hành (`source_rate_total_y`, `source_rate_land_y`, `source_rate_nonland_y`) theo nhóm tiêu đề đã xác minh, không dùng tỷ lệ tự chia thay thế. Mẫu 23/11/2026: Y/Z/AA; mẫu tháng 10: X/Y/Z. Giá trị Excel dạng ratio được nhân 100 khi trình bày %, XLSX giữ ratio gốc dạng số. Kiểm tra riêng với thực thu/dự toán của cùng file và thực thu/dự toán mốc năm nếu khác nguồn. Cảnh báo khi chênh quá 0,005 điểm phần trăm (nửa đơn vị làm tròn 2 chữ số), thiếu tỷ lệ, lỗi hoặc không đủ toán hạng kiểm tra; lưu số nguồn, số đối chiếu, file/sheet/ô và địa phương. Không sửa workbook, không tự tính bù hoặc coi ô trống/lỗi là 0. Nếu không có tỷ lệ số và dự toán cùng file bằng 0, giữ chú thích R04 'Phát sinh ngoài dự toán' hoặc 'Không có cơ sở tính tỷ lệ'; không hiển thị tỷ lệ số tự suy diễn, ghi cảnh báo nếu ô nguồn lỗi/không hợp lệ. Nếu có tỷ lệ số hợp lệ, giữ nguyên số nguồn kể cả khi kiểm tra mẫu số cho thấy bất thường. Tổng dự toán/bình quân /114 và dự toán từng địa phương vẫn từ mốc năm; thực thu kỳ mới vẫn đọc nguồn mới; benchmark REV và các benchmark khác vẫn SUM(tử)/SUM(mẫu) trên phạm vi cùng có dữ liệu, REV dùng dự toán năm cố định. Không bình quân cộng tỷ lệ nguồn. Các tỷ lệ kỳ không nằm trong ba chỉ tiêu này và logic DISB/GPMB/STT giữ nguyên. Trace SOURCE_VALUE chỉ rõ ô tỷ lệ nguồn, phép chia chỉ là bước audit; cảnh báo tại Khối 1, ô chỉ tiêu, panel và sheet kiểm toán XLSX. Áp dụng đồng bộ Studio, In/PDF, XLSX.


### 10/12/2026 — REV V4 và so sánh dự toán 30/11

Theo quyết định chủ dự án 10/12/2026, REV không yêu cầu số cột/tên sheet/số nhóm tỷ lệ giống mẫu. Chỉ nhận diện duy nhất cột định danh, tổng dự toán và tổng thực thu làm mốc ngữ nghĩa; các trường phụ (kế hoạch kỳ, thành phần tiền đất/trừ đất, nhóm tỷ lệ) là tùy chọn, thiếu hoặc không xác minh được thì cảnh báo riêng, không đoán cột, không tự tính bù tỷ lệ. Tách nhóm tỷ lệ thực hiện thông thường theo tiêu đề khỏi nhóm có xem xét yếu tố khách quan; nhóm kỳ có thể không tồn tại. Nhận diện ngày chốt cụ thể từ tiêu đề báo cáo hoặc tiêu đề thực thu; nếu hai ngày mâu thuẫn thì yêu cầu xác nhận. REV V4 thay V3 khi nhập lại cùng hash; bộ 30/11 nguyên bản nhúng offline làm mốc và sửa cache trùng hash không đổi ID/phiên; các bản khác thiếu tỷ lệ phải nạp lại đúng Excel gốc. Giữ nguyên các nguồn đã lưu. Dự toán giao hiện tại, tổng và bình quân /114, benchmark tổng thực thu/tổng dự toán đều dùng REV của phiên (không dùng dự toán tháng 10 hoặc mốc 30/11 để tính chỉ tiêu hiện hành). Chỉ dùng workbook 30/11 đúng SHA-256 405f90cd74c0eac2ca2f2ce754ed22b296f6abfeb96572eeaef24776881d3ac8 để so sánh cùng địa phương, từ 30/11 đến hết 2026. Dự toán từng địa phương: số chính kèm đơn vị, ngoặc (tăng X tỷ), (giảm X tỷ), (giữ nguyên), hoặc (chưa có số liệu so sánh); khi chênh lệch nhỏ hơn độ làm tròn, đổi sang đồng để tránh tăng/giảm 0. Dòng Tổng dự toán giao thu NSNN cho 114 địa phương chỉ hiển thị tổng dự toán hiện hành và bình quân = tổng/114; riêng dòng này làm tròn HALF_UP đến hàng đơn vị của đơn vị tiền đang chọn (0 chữ số thập phân), giữ nguyên độ chính xác dữ liệu gốc, phép chia và trace; không so sánh với dự toán kỳ trước, không ghi tăng/giảm/giữ nguyên hoặc thiếu mốc, không sinh cảnh báo chênh lệch dự toán kỳ trước cho dòng tổng. Vẫn kiểm tra tổng và chi tiết cùng nguồn; giữ nguyên so sánh dự toán của từng địa phương. Đối chiếu chính xác trước làm tròn. Tên mặc định theo nguồn QĐ 5203 là 'Dự toán thu NSNN sau điều chỉnh theo QĐ 5203 ngày 04/12/2026'; nhãn tự đặt giữ nguyên, nguồn lịch sử giữ đúng QĐ. Ba tỷ lệ năm cá thể vẫn đọc trực tiếp nguồn mới; phép chia chỉ kiểm tra cùng file. File 30/11 dùng I/R/W và X/Y/Z; file 10/12 dùng F/O/T và U/V/W. Không dùng nhóm khách quan AH:AM hoặc AB:AD. File 10/12 không có kế hoạch kỳ; 113 bản ghi, 13 tăng, 9 giảm, 91 giữ nguyên, C10 25651713 → 25651712.9975 triệu (giảm 2500 đồng). Kiểm thử cả hai workbook nguyên bản, ánh xạ dịch cột, thay thế cache, mất mốc, benchmark, tổng và Excel/in. Giữ nguyên DISB/GPMB, STT, nguồn gốc. Đây là quy định ưu tiên hơn mục 10–12 nếu mâu thuẫn.


### 10/12/2026 — DISB single-plan appendix

Bổ sung `DISB_TOTAL_SINGLE_PLAN`: nhận diện duy nhất nhóm kế hoạch vốn hiện hành (không phải vốn đầu năm/trước điều chỉnh) và nhóm giải ngân cùng phạm vi tổng vốn. Ánh xạ tổng số theo header nhiều hàng, không dùng số cột cố định, không buộc đủ 114 dòng, không bắt nhóm kế hoạch thứ hai, cột tỷ lệ nằm ở tiêu đề trên hoặc dưới; cột thành phần, tỷ lệ và ghi chú tùy chọn. Cần chứng cứ ngữ nghĩa về tổng vốn (khối TP và phân cấp xã hoặc ghi rõ tổng vốn) và đơn vị; không suy diễn từ số tiền, không nhập mơ hồ tổng/phạm vi/đơn vị hoặc trùng địa phương. Chỉ bỏ qua cột phụ không xác minh, không lấy tỷ lệ yếu tố khách quan. Kiểm tra cân đối khi đủ cột thành phần, giữ ô thiếu/lỗi độc lập. Một nhóm kế hoạch là adjusted_total_plan, tuyệt đối không gán initial_total_plan; so sánh với mốc 22/11 đúng quy tắc mục 9 nếu có, thiếu mốc chỉ bỏ ghi chú tăng/giảm. Tỷ lệ cá thể = giải ngân/tổng vốn hiện hành, đối chiếu tỷ lệ nguồn nếu có; không tự gán 0 khi thiếu bản ghi hoặc toán hạng, không chia 0. Phụ lục một nhóm kế hoạch có ít hơn 114 địa phương: giữ dữ liệu đầy đủ khác trong kho, không tự thay nguồn đầy đủ/khác nhóm khi nạp 3 nguồn mới nhất; chỉ thay nguồn của phiên khi người dùng trực tiếp nạp. Giữ danh bạ địa phương đã có; chỉ các địa phương trong file có kết quả DISB, không điền từ kỳ khác. Benchmark = SUM(giải ngân)/SUM(kế hoạch) của các địa phương có cặp số hợp lệ, nhãn mặc định ghi số địa phương có dữ liệu, trace ghi độ phủ /114 và PARTIAL_AGGREGATE, không coi phụ lục là toàn thành phố. Các mẫu DISB cũ và quy tắc REV/GPMB không thay đổi. Mẫu thật 10/12 gồm 12 địa phương (sheet Tổng hợp, 11 sheet ẩn), C/D/E/F/G/H kế hoạch; I/J/K/L/M/N giải ngân; O tỷ lệ thường ở hàng 4; P ghi chú. Dòng 8–19, không có subtotal số. Tổng vốn 908773.859989289705 triệu, giải ngân 835677.03047880103 triệu, tỷ lệ 91.95654356614635%. Kiểm thử `DEC10_DISB_SINGLE` bằng file gốc, fixture dịch cột/thiếu cột phụ, trường hợp mơ hồ đơn vị/tổng, thiếu địa phương, phạm vi benchmark, không tự thay nguồn đầy đủ, xuất Excel/in.


### 10/12/2026 — DEC10_BENCHMARK_COVERAGE (quy phạm mới, thay quy định hiển thị mốc một phần/nhãn 114 cố định)

- Phạm vi độc lập theo danh mục 114 địa phương DISB ngày 22/11/2026: thu NSNN đủ đúng 113 địa phương (các nguồn đã kiểm chứng thiếu Đặc khu Bạch Long Vĩ), hoặc đủ cả 114 nếu nguồn có; giải ngân ĐTC đủ đúng 114; GPMB theo danh mục 108 địa phương kiểm chứng từ file chủ dự án gửi 10/12/2026. GPMB chấp nhận địa phương phát sinh thêm trong danh mục 114, nhưng không dùng địa phương thêm để bù địa phương chuẩn bị thiếu. Mẫu tháng 10 dùng danh mục lịch sử theo SHA gốc. Không coi số dòng hoặc số địa phương được chọn là phạm vi chuẩn.
- File GPMB bao-cao-gpmb-all (8).xlsx: 462 dòng dự án, 108 địa phương, 6 dự án thiếu số liệu diện tích đã thu hồi cột S và tỷ lệ cột T. Dữ liệu kiểm chứng tại `docs/data_checks/GPMB_COVERAGE_UPLOAD_20261210.json`. Không tự suy ngày chốt từ ngày gửi hoặc hạn dự án. 108 địa phương có bản ghi không đồng nghĩa nguồn đã đủ mọi toán hạng.
- Chỉ hiển thị/tính mốc so sánh chung nếu đúng danh mục, không trùng bản ghi, đủ tất cả tử số và mẫu số dùng cho phép tính. Số 0 hợp lệ không phải ô trống. Không dùng nguồn kỳ cũ hoặc tự tính mốc từ phụ lục nhóm nhỏ; tùy chọn chấp nhận so sánh một phần không được vượt qua gate. Mốc tỷ lệ = tổng tử số / tổng mẫu số; giữ mốc nội bộ kiểm toán tách biệt với benchmark báo cáo.
- Khi thiếu phạm vi hoặc toán hạng: ẩn dòng mốc chung, nhận xét/chênh lệch và bình quân vốn tương ứng; giữ số cá thể và so sánh dự toán trước/sau điều chỉnh, ngày chốt, STT liên tục. Dòng tổng dự toán thu NSNN giữ mẫu số hành chính 114 theo quyết định trước, chỉ tính khi đủ phạm vi dự toán đã xác minh và không lệch tổng nguồn/chi tiết. Nhãn mốc tỷ lệ ghi đúng số địa phương thực sự tham gia. Khi đầy đủ, tự hiện lại theo cấu hình phiên. Studio, in/PDF, XLSX cùng engine; cảnh báo trên màn hình và sheet audit, không thêm footer nguồn vào bảng chính.
- Dữ liệu GPMB thuộc địa phương không có bản ghi trong phụ lục thiếu phạm vi hiển thị thiếu nguồn, không suy diễn là không có nhiệm vụ. Không sửa số nguồn hoặc dữ liệu các phiên.

### 17/12/2026 — Bật/tắt so sánh số giao theo phiên
- Khối 3 có hai tùy chọn độc lập: so sánh dự toán giao thu NSNN và kế hoạch vốn đầu tư công. Mặc định tắt. Bật nhưng chưa nạp nguồn gốc: nhắc nhập ở Khối 1 và ghi chưa có số liệu so sánh, không tính chênh lệch.
- Nạp Excel gốc riêng tại đúng ô so sánh. Cùng năm, đúng phạm vi và ghép theo địa phương; có thể cùng ngày nhưng phải khác nội dung với file hiện hành. Một cột giao thì lấy cột đó. Nếu có thêm cột sau điều chỉnh, lấy cột sau điều chỉnh khi xác định duy nhất theo tiêu đề, không dùng vị trí cột hay tên file. Nếu mơ hồ thì chặn; Excel gốc có thể chỉ chứa số giao, không bắt buộc có số thực hiện hoặc giải ngân. Nếu chưa rõ đơn vị hoặc phạm vi vốn, xác nhận từ hồ sơ trước khi sử dụng.
- Giữ nguyên chỉ tiêu hiện hành, tỷ lệ thực hiện, và dòng tổng/bình quân dự toán thu. File gốc chỉ bổ sung phần tăng/giảm/giữ nguyên hoặc ghi thiếu. Bản in và XLSX lấy cùng kết quả; nhật ký lưu file, sheet, ô và hai mốc ngày; không coi thiếu là 0.
