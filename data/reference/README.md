# Tệp Excel nguồn đã bàn giao cho AI triển khai

**Quyền truy cập:** Repository GitHub `cavoixanh638/KTXD-report` ở chế độ **Public** theo xác nhận của chủ dự án ngày 25/11/2026. Bốn file gốc đã lưu từ 09/11/2026 phải giữ nguyên byte. Mẫu nguồn gốc khác thuộc phạm vi dự án được phép bổ sung theo `SOURCE_CORPUS.json` và `corpus/README.md`; không đưa dữ liệu ngoài phạm vi, bí mật, thông tin cá nhân hoặc backup phiên lên GitHub.

## Tệp gốc

- [`Báo cáo giải ngân 15.10 sửa(1).xlsx`](Báo%20cáo%20giải%20ngân%2015.10%20sửa(1).xlsx) — `DISB_20261015`, SHA-256 `3ba33b3efd579499500d956c2580a170e84dd38b8d700fdfaaf9a361ea7cb38c`
- [`Bc thu 10 thang-19.10-BC (1)(1).xlsx`](Bc%20thu%2010%20thang-19.10-BC%20(1)(1).xlsx) — `REV_10M_2026`, SHA-256 `b41227d1444c581e6f3b65d761fad8918b65aedfbd8114443e6dee9d4938356f`
- [`PL01_Tổng hợp DA_26.12.26(1).xlsx`](PL01_Tổng%20hợp%20DA_26.12.26(1).xlsx) — `GPMB_20261026`, SHA-256 `d393c3c1f3f9c99c95cc3d0035eab3386ff3cab8e63e623eaa9c925103ef9e0f`
- [`Kết quả Tổng hợp chỉ tiêu KTXH 11 xã.xlsx`](Kết%20quả%20Tổng%20hợp%20chỉ%20tiêu%20KTXH%2011%20xã.xlsx) — `RESULT_REFERENCE`, SHA-256 `bd19d2d910619d36dab5e3332ad9c8a491e3652b631e65b81e62bb23e6a4ec51`

## Hướng dẫn cho AI

1. Đọc [Master V2.2](../../docs/specs/KTXH_OFFLINE_MASTER_SPEC_V2_2_CURRENT.md), mục 2 và các adapter; giữ nguyên cả tệp Excel trong thư mục này.
2. Chạy `python tools/verify_reference_files.py` từ thư mục gốc. **Phải PASS 4/4**, kiểm tra toàn bộ byte và ZIP/container của XLSX.
3. Nạp qua `data/reference/<tên file gốc>`; không đổi tên, chuyển đổi `.csv` hoặc lưu lại bằng thư viện Excel. Xác nhận SHA-256 trong `MANIFEST.json` trước khi chạy kiểm thử.
4. Trường hợp mẫu nguồn gốc mới được cung cấp: lưu riêng trong corpus, ghi SHA/manifest, golden values được kiểm chứng trực tiếp, không ghi đè fixture. Không tự upload từ app.
5. `RESULT_REFERENCE` là mẫu định dạng/tiêu chí, **không phải số liệu chuẩn cho công thức**. Các tài liệu thu/giải ngân/GPMB có kỳ và phạm vi khác nhau, xem đặc tả.
6. Repo Public được chủ dự án xác nhận; chỉ công bố đúng mẫu đã được cho phép. Không đưa bí mật, dữ liệu ngoài phạm vi hoặc bản sao lưu phiên vào log CI/dịch vụ ngoài.

## Bổ sung 03/12/2026

- `DISB_20261122`: [Báo cáo giải ngân 22.11 xã phường(1).xlsx](corpus/DISB_20261122_5336851d_B%C3%A1o%20c%C3%A1o%20gi%E1%BA%A3i%20ng%C3%A2n%2022.11%20x%C3%A3%20ph%C6%B0%E1%BB%9Dng(1).xlsx) — 984930 byte, 12 sheet (11 ẩn), SHA-256 `5336851d0dadfaa32fab4316893095fc2183058f4858db7cd258d4b677d76ae2`, Git blob `2aedd9fdcbca1d66543eb2ba5fbce298affcad41`. File gốc nguyên byte, lưu sau khi truyền Base64 và giải mã; không phải CSV chuyển đổi. Đăng ký hồi quy trong `SOURCE_CORPUS.json`, chỉ dùng kiểm thử; không tự nhúng dữ liệu mới vào HTML. Các nguồn chưa có byte vẫn ghi `pendingOriginals`.

## Bổ sung 04/12/2026

- `REV_20261123`: [Bc thu xa den 23.11-bc - (bỏ khách quan)(1).xlsx](corpus/REV_20261123_abff05cf_Bc%20thu%20xa%20den%2023.11-bc%20-%20(b%E1%BB%8F%20kh%C3%A1ch%20quan)(1).xlsx) — 150349 byte, 4 sheet (3 ẩn), SHA-256 `abff05cfe5042b0ffcceca76014f083a1c4f853d03c90bbdddedc22d1da3b75a`, Git blob `c5802f13288e1bb47906151dd16e0f98e10d38c8`. File Excel nguyên byte; sheet `LK den 23.11`, 113 địa phương, ĐVT triệu đồng, ngày chốt 23/11/2026. C/D/E dự toán năm, F/G/H kế hoạch 11 tháng, I thực hiện tổng thu, S thu tiền sử dụng đất, X thu trừ tiền sử dụng đất. Đã đăng ký kiểm thử hồi quy theo cột và golden values độc lập; không nhúng vào HTML. Giữ link ngoài có sẵn trong workbook, không truy cập/làm mới link đó.

## Bổ sung 10/12/2026

- REV_20261130: `data/reference/corpus/REV_20261130_405f90cd_Bc thu xa den 30.11-bc..xlsx`, SHA-256 `405f90cd74c0eac2ca2f2ce754ed22b296f6abfeb96572eeaef24776881d3ac8`; mốc so sánh dự toán. Tỷ lệ thực hiện X/Y/Z; bỏ nhóm yếu tố khách quan AH:AM.
- REV_20261210: `data/reference/corpus/REV_20261210_aa313ad8_Bc thu xa den 10.12-bc.xlsx`, SHA-256 `aa313ad8581ea186a40a75c32d4cf9b75fc9453b8213fbf0a3fa04726cefe432`; không có kế hoạch kỳ, tỷ lệ thực hiện U/V/W, không dùng AB:AD. Cả hai 113 địa phương, 4 sheet, nguyên byte.

## Bổ sung 10/12/2026 — Phụ lục giải ngân 12 địa phương

- `DISB_20261210_12`: `data/reference/corpus/DISB_20261210_12_dfef64c0_Phụ lục giải ngân đầu tư công 12 địa phương.xlsx`, 1.663.210 byte, 12 sheet (11 ẩn), SHA-256 `dfef64c0a31a3e677128e889aa05962b8a1bfa988f92ef1792020fe592f871ce`, Git blob `0998f68f33c03f5c4bd88ffae89bec1b9534ad10`. Sheet Tổng hợp: C/I/O, dòng 8–19. Tổng kế hoạch 908773.859989289705 triệu, giải ngân 835677.03047880103 triệu; tỷ lệ 91.95654356614635% chỉ trên 12 địa phương. Không nhúng workbook vào HTML.
