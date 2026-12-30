# Báo cáo kiểm thử

Ngày 29/12/2026, trên mã chưa commit dựa trên `956543b`. Tất cả dùng CSDL, kho tệp và tài khoản giả cục bộ. **Các bộ này không chạy trên hệ thống thật; kiểm tra lúc triển khai ghi ở [MIGRATION.md](MIGRATION.md). Chưa có nghiệm thu của người dùng.**

## 1. Kết quả

| Bộ | Lệnh trong `backend/` | Kết quả |
|---|---|---|
| Lõi, Word | `npm run test:workflow:engine` | 20/20 |
| Dự toán qua API | `npm run test:workflow:estimate` | 25/25 |
| Cấu hình, phiên bản | `npm run test:workflow:config` | 13/13 |
| 5A–5F | `npm run test:workflow:downstream` | 11/11 |
| Nhận biến `{{}}` trên 50 mẫu thật | `npm run test:workflow:detect` | 9/9 |
| Hồ sơ chung, xóa nháp, quản lý quy trình, vai trò ngang hàng, cấu hình mở tệp | `npm run test:workflow:records` | 10/10 |
| Ai đọc được văn bản nào trên mọi đường đọc, nhật ký xem và tải, cảnh báo lấy hàng loạt | `npm run test:workflow:access` (cần LibreOffice) | 12/12 |
| Máy dò OpenDLP: mẫu Việt Nam, Word, PDF, tệp hỏng, tệp nén độc | `npm run test:workflow:dlp-engine` | 11/11 |
| Dò kho tệp, che số, báo nhầm, cảnh báo Wazuh đi trọn đường | `npm run test:workflow:data-protection` | 13/13 |
| Trình duyệt, trang Giám sát an ninh | `npm run test:workflow:ui-security` | 7/7 |
| Migration trên dữ liệu cũ | `npm run test:workflow:migration` | 4/4 |
| Bố cục bản in | `npm run test:workflow:layout` | 3/3 |
| Quản trị hai luồng, sửa mẫu, sửa tay, nhật ký | `npm run test:workflow:admin-control` | 10/10 |
| Trình duyệt | `npm run test:workflow:ui` | 11/11 |
| Trình duyệt, mẫu Word tự tải lên | `npm run test:workflow:ui-templates` | 7/7 |
| Gói thầu dưới 100 triệu, xem khi gõ, căn cứ gõ tay | `npm run test:workflow:under-100m` | 13/13 |
| Trình duyệt, đi trọn hai luồng | `npm run test:workflow:ui-two-flows` | Dưới 100 triệu 6/6, trên 100 triệu 7/7 |
| Trình duyệt, menu và quyền theo vai trò, Quản lý hồ sơ, Nhật ký | `npm run test:workflow:ui-roles` | 9/9 |
| Trình duyệt, quản trị viên sửa hai luồng, người lập sửa và nộp lại | `npm run test:workflow:ui-control` | 7/7 |
| Kiểu dữ liệu | `npx tsc --noEmit` ở `backend/` và `frontend/` | Không lỗi |
| Build giao diện | `next build --webpack` | Đạt |

Ca nào ứng với bộ nào: [TRACEABILITY.md](TRACEABILITY.md) mục 3.

### Script có từ trước

`device-workflow-docx`, `filemau-inventory`, `generated-document-refresh`, `book-legacy-approval`, `approval-chat-invariants`, `dossier-invariants`, `login-rate-limit`, `security-controls`, `tcvn-level2`, `docx-to-pdf-cache`: đạt cả 10.

Ghi chú: khi chạy 10 script cùng lúc, `book-legacy-approval` có một lần thoát mã 133 do Node 22.22.1 trên máy thử sập lúc khởi động (`V8_Fatal` khi nạp snapshot, trước khi mã kiểm thử chạy). Ba lần chạy lại đều đạt. Image chạy thật dùng Node 24.

## 2. Bố cục Word (T24)

- 41 mẫu hợp lệ trong `FileMau`: điền giá trị cùng độ rộng, chuyển PDF bằng LibreOffice trước và sau. 27 mẫu gõ đúng: chữ từng trang, số trang và khổ giấy trùng hết. 14 mẫu gõ lệch dấu ngoặc: toàn bộ chữ (bỏ qua dấu ngoặc), số trang và khổ giấy trùng; một mẫu dời điểm ngắt trang vì bớt ngoặc thừa.
- Nhận biến: 1967 chỗ khớp cách đếm độc lập. 48 mẫu in thử có mọi giá trị đúng vị trí. Hai mẫu bị chặn vì ngoặc mập mờ: `ChiDinhThau/Hợp đồng.docx`, `GoiThauPhiTuVan/Mẫu 08A.docx`.
- Tờ trình 60 gói sang trang đúng, đủ dòng, đầu trang lặp lại.
- Phụ lục khổ ngang ghép vào văn bản khổ dọc giữ đúng khổ, trang ký vẫn khổ dọc.

**Chưa mở bằng Microsoft Word.** Trước khi mở thử, in ba văn bản dự toán có phụ lục từ Word và kiểm tra: ngắt trang, bảng nhiều trang, vị trí chữ ký, phông chữ, đánh số trang.

## 3. Hiệu năng

Cùng dữ liệu giả (20 dự án, 200 văn bản), cùng máy, đo qua HTTP. Lệnh: `npx ts-node -T scripts/workflow/measure.ts`.

| Việc | Trước: trung vị / p95 (ms) | Sau: trung vị / p95 (ms) | Thao tác CSDL trước → sau |
|---|---|---|---|
| Số việc chờ duyệt | 15,5 / 19,8 | 16,1 / 19,5 | 9 → 10 |
| Kho văn bản | 45,6 / 50,8 | 53,0 / 63,0 | 9 → 11 |
| Dựng Word quyết định dự toán | 34,5 / 51,4 | 35,6 / 40,5 | 6 → 7 |

| Quy trình mới, 100 hồ sơ | Trung vị (ms) | p95 (ms) | Thao tác CSDL |
|---|---|---|---|
| Danh sách | 34,0 | 41,5 | 11 |
| Mở một hồ sơ | 27,6 | 32,4 | 13 |
| Lưu ba gói, gồm một lần đọc | 63,8 | 86,6 | 29 |
| Xem thử tờ trình có phụ lục | 39,0 | 45,5 | 12 |

Mỗi số từ 20 đến 40 lượt tuần tự, một lần đo. Chưa đo nhiều người dùng đồng thời hoặc dữ liệu cỡ thật. Kho văn bản chậm thêm khoảng 7 ms do đọc thêm nguồn mới.

### Mở tệp bằng OnlyOffice

Đo trên OnlyOffice thử, tệp mẫu thật 3,9 MB, cùng máy. Số trên hệ thống thật sẽ khác.

| Tình huống | Trước | Sau |
|---|---|---|
| Đường truyền 20 Mbps, lần đầu trong trình duyệt | 6,8 giây | 3,0 giây khi đã tải sẵn ở nền, 5,8 giây khi chưa kịp |
| Đường truyền 20 Mbps, các lần sau | 2,5 giây | 1,9 giây |
| Số yêu cầu tải mỗi lần mở | 273 | 83 |
| OnlyOffice sẵn sàng sau khi khởi động lại | khoảng 3 phút | 6 giây |

Tải sẵn chạy một lần mỗi phiên trình duyệt, khoảng 15 MB. Màn hình sửa bộ hồ sơ trình duyệt vẫn dùng trình soạn thảo đầy đủ. Phải dựng lại image OnlyOffice và triển khai thì mới có tác dụng.

## 4. Lỗi tìm thấy và đã sửa trong lúc kiểm thử

| Lỗi | Phát hiện bởi |
|---|---|
| Bấm Hoàn thành bước khi còn thiếu một ô thì form hiện trống dù dữ liệu đã lưu | Trình duyệt |
| Phụ lục khổ ngang bị ép về khổ dọc | Bố cục |
| Người ngoài dự án có quyền chức năng vẫn mở và tải được văn bản (có từ trước) | Rà mã, xác nhận trên bản thử |
| Wazuh bỏ qua dòng ghi trước khi nó thấy tệp nhật ký mới, nên mỗi ngày mất vài dòng đầu. Ứng dụng giờ tạo sẵn tệp của ngày mai | Wazuh 4.14.12 |
| Luật Wazuh dùng tên trường `status`, `action` nên không nạp được | Wazuh 4.14.12 |
| Cột của bảng hiện sai thứ tự vì PostgreSQL không giữ thứ tự khóa JSON | Trình duyệt |
| Hoàn tác một lần kéo bước bỏ luôn nhãn vừa sửa trước đó | Trình duyệt |
| Văn bản chưa thuộc bước nào thì ô tạo từ biến không hiện ở đâu | Đọc mã |
| Năm in ra "2.027" | Đọc mã |
| Cảnh báo "chưa gắn nguồn" còn hiện sau khi hệ thống đã tự gắn | Xem ảnh màn hình |
| Dữ liệu chạy thử không có trường vừa thêm | Trình duyệt |
| Số tiền có nhóm đầu một chữ số đọc thừa chữ "Lẻ" ("Lẻ một tỷ năm trăm triệu"), có từ trước | Xem ảnh màn hình |
| Căn cứ đã chọn không in ra ba mẫu Chỉ định thầu; mẫu CHCT, ĐTRR in "Căn cứ Căn cứ…" dồn một đoạn, có từ trước | Trình duyệt |
| Ô căn cứ ở lựa chọn nhà thầu và thanh toán xóa dòng trống và dấu cách nên không gõ tay được, có từ trước | Trình duyệt |
| Hình thức lựa chọn nhà thầu gõ tự do, tới khi quyết định đã duyệt mới báo sai, có từ trước | Trình duyệt |
| Gửi duyệt quyết định lựa chọn nhà thầu khi chưa lưu thì người duyệt nhận nội dung cũ, có từ trước | Đọc mã |
| Tải tệp hoặc đổi bước làm mất chữ vừa gõ chưa lưu, có từ trước | Đọc mã |
| Khung xem trước trôi mất khi cuộn; thanh nút che ô đang nhập | Trình duyệt |
| Người duyệt đọc khung xem trước thấy bản dựng từ mẫu dù người lập đã sửa tay hoặc thay tệp | Xem ảnh màn hình |
| Hộp thêm bước: chọn "Chỉ đính kèm tệp" không ăn vì trùng tên nhóm với biểu mẫu phía sau | Trình duyệt |
| Trang phân quyền không hiện lại vai trò đã gán, bấm lưu có thể gỡ mất vai trò, có từ trước | Đọc mã |
| Mở việc phê duyệt từ liên kết thì mất nút Thu hồi, có từ trước | Đọc mã |
| Thu hồi xong màn hình không chỉ cách sửa bước đã xong | Xem ảnh màn hình |
| Dự án dưới 100 triệu vẫn tạo được dự toán, KHLCNT của luồng kia | `test-under-100m` |

## 5. Chưa kiểm thử

| Mục | Lý do | Cần gì |
|---|---|---|
| Ba mẫu Word của gói dưới 100 triệu | Do người viết mã soạn, chưa có mẫu của đơn vị | Pháp chế hoặc nghiệp vụ duyệt lời văn |
| T01, và DT01–TV04 bản gốc | Không có 15 tệp gốc trong repository | 15 tệp đúng SHA-256 trong `15-mau.csv` |
| Bản in bằng Microsoft Word | Máy thử không có Word | Người kiểm tra theo mục 2 |
| Quét mã độc khi tải lên | Chưa có dịch vụ quét | Quyết định hạ tầng |
| Năm vai trò với tài khoản QA thật | Chỉ dùng tài khoản giả | Staging |
| Khôi phục từ bản sao lưu thật | Không được phép dùng dữ liệu thật | Đội vận hành |
| Tải đồng thời | Chưa làm | Staging |
| Luồng trên 100 triệu bằng quy trình mới, từ KHLCNT tới thanh toán, trên trình duyệt | Mới bấm thử bật luồng và mở dự toán; các giai đoạn sau kiểm qua API (`test-downstream`) | Chạy thử trên staging với người dùng |
| Wazuh agent trên máy trạm, email cảnh báo | Chưa thử | Máy trạm Windows, máy chủ thư |
| Bảng nhật ký khi có hàng triệu dòng | Chưa đo | Staging |

## 6. Dựng lại môi trường thử

Chỉ dùng CSDL có chữ `test` trong tên và chạy trên `127.0.0.1`; bộ kiểm thử từ chối nơi khác, vì nó **xóa và tạo lại** các CSDL `wftest_*`.

```bash
docker run -d --name wftest-pg --tmpfs /var/lib/postgresql/data:uid=70,gid=70 -p 127.0.0.1:55432:5432 \
  -e POSTGRES_PASSWORD=wftest -e POSTGRES_DB=wftest postgres:16-alpine
docker run -d --name wftest-minio --tmpfs /data:mode=1777 -p 127.0.0.1:59000:9000 \
  -e MINIO_ROOT_USER=wftest -e MINIO_ROOT_PASSWORD=wftest-only <image MinIO của stack> server /data

export WF_TEST_DATABASE_URL=postgresql://postgres:wftest@127.0.0.1:55432/wftest
export WF_TEST_MINIO_PORT=59000 WF_TEST_MINIO_KEY=wftest WF_TEST_MINIO_SECRET=wftest-only
cd backend && npm run test:workflow:engine
```

Các bộ dùng CSDL riêng nên chạy song song được. `layout` và `docx-to-pdf-cache` cần lệnh `libreoffice` trong `PATH`. `filemau-inventory` cần `FILEMAU_PATH` trỏ tới `FileMau`.

Kiểm thử trình duyệt cần thêm hai tiến trình:

```bash
# 1. Backend thử, ghi thông tin phiên vào tệp
WF_TEST_PORT=4555 WF_UI_SESSION=/tmp/wf-ui.json npx ts-node -T scripts/workflow/serve-ui.ts
# 2. Giao diện, build với BACKEND_INTERNAL_URL=http://127.0.0.1:4555, chạy ở cổng 3555
# 3. Kiểm thử, cần playwright-core và Chromium headless
WF_UI_URL=http://127.0.0.1:3555 WF_UI_SESSION=/tmp/wf-ui.json PLAYWRIGHT_CORE=<đường dẫn playwright-core> \
  WF_UI_CHROMIUM=<đường dẫn chrome-headless-shell> npm run test:workflow:ui
# Các bộ sau dùng cùng biến môi trường
npm run test:workflow:ui-templates
WF_UI_ONLY=duoi npm run test:workflow:ui-two-flows
npm run test:workflow:ui-roles
# Khởi động lại serve-ui.ts với WF_UI_PLAIN=1 (chưa bật luồng nào) cho hai lệnh sau, theo đúng thứ tự
WF_UI_ONLY=tren npm run test:workflow:ui-two-flows
npm run test:workflow:ui-control
```

`dlp-engine` cần một máy dò không đặt mã:

```bash
docker run -d --name wftest-dlp --read-only --tmpfs /tmp --cap-drop ALL -p 127.0.0.1:58090:8090 qldt-opendlp:0.5.1-qldt.1
OPENDLP_URL=http://127.0.0.1:58090 npm run test:workflow:dlp-engine
```

`data-protection` và `ui-security` cần một cụm Wazuh riêng, **không dùng cụm thật** vì cảnh báo thử sẽ lẫn vào. Dựng với `DLP_STATE`, `QLDT_AUDIT_LOGS`, `QLDT_NGINX_LOGS` trỏ tới thư mục tạm, `DLP_PROJECT` và `DLP_NETWORK` là `wftest-dlp`, cổng `WAZUH_AGENT_PORT`, `WAZUH_ENROLL_PORT` khác. Đặt `OPENDLP_URL`, `WAZUH_INDEXER_URL` theo địa chỉ container, `WAZUH_CA_FILE` là `certs/root-ca.pem` của cụm thử, `WF_TEST_FEED_DIR` là thư mục nhật ký thử (với `serve-ui.ts` thì đặt `OPERATION_LOG_DIR`). Xong thì `docker compose … down -v` đúng cụm thử.

Khởi động lại `serve-ui.ts` trước mỗi lần chạy vì kiểm thử thay đổi dữ liệu. Xong thì `docker rm -f wftest-pg wftest-minio`.
