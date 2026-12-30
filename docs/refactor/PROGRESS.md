# Tiến độ

Cập nhật 29/12/2026.

| Mức | Phạm vi |
|---|---|
| Đã viết mã | P0–P4, 5A–5F |
| Đã kiểm thử trên dữ liệu giả | P1–P4, 5A–5F. Kết quả ở [TEST_REPORT.md](TEST_REPORT.md) |
| Đủ điều kiện mở thử trên staging | P1–P4 (dự toán thiết bị), sau khi chốt Q4 và Q6, chạy T01 với tệp gốc và xem bản in Word |
| Đã triển khai | Chưa có gì. Chưa commit, chưa đẩy mã, chưa chạm CSDL thật |

Hiện mọi phân hệ vẫn chạy bằng cơ chế cũ, vì mọi cờ mặc định tắt.

## Quyết định cần chủ nghiệp vụ

Trả lời trong hộp **Bật luồng này**, hoặc trong tab **Thiết lập** của từng quy trình. Người trả lời được ghi tên. Chưa trả lời thì hệ thống chặn phát hành.

| Mã | Câu hỏi | Chặn |
|---|---|---|
| Q4 | Khi nào được duyệt trực tiếp, ai được sửa và thu hồi, trường nào phải trình lại | **Dự toán**, KHLCNT, CHCT, ĐTRR |
| Q6 | Định dạng phụ lục, ghép hay kèm riêng, cách cấp số | **Dự toán** |
| Q5 | Tờ trình KHLCNT và các nội dung viết sẵn như "04 gói thầu" | KHLCNT |
| Q3 | Chỉ định thầu theo dự thảo và công văn, hay thư mời và thương thảo | Chỉ định thầu |
| Q7 | Nguồn từng loại giá, thuế, nhiều kỳ, bản 08A, khi nào coi là đã ký | Chỉ định thầu, thanh toán |
| Q2 | Chứng từ thanh toán bắt buộc của gói dưới 100 triệu. Hiện chỉ cần hợp đồng đã ký và ít nhất một chứng từ | Không chặn, cần chốt trước khi dùng thật |
| Q8 | Bộ mẫu còn thiếu | CHCT, ĐTRR, sách, nhà thầu |

Đã chốt Q1 ngày 29/12/2026: người lập chọn trên hoặc dưới 100 triệu khi tạo dự án. Gói đúng 100 triệu đi luồng trên.

## Hai luồng đang có

| Luồng | Thay cho | Đường đi | Bật thế nào |
|---|---|---|---|
| Gói thầu dưới 100 triệu | Thầu sách | Tờ trình → Quyết định → Phê duyệt → Hợp đồng → Thanh toán | Quản trị viên bấm **Bật luồng này** ở **Mẫu và quy trình** |
| Gói thầu trên 100 triệu | Thầu thiết bị | Dự toán → KHLCNT → Lựa chọn nhà thầu → Thanh toán | Chưa bật: lập bằng biểu mẫu có sẵn, không sửa được mẫu và bước. Hồ sơ của cả hai cách nằm chung một danh sách. Quản trị viên bấm **Bật luồng này**, trả lời Q3–Q8 và xem nội dung viết sẵn thì chuyển sang quy trình sửa được |

Không tạo mới được dự án Thầu sách. Dự án cũ vẫn mở và xem được.

## Việc còn lại

1. Nhận 15 tệp Word gốc, kiểm tra SHA-256, chạy T01, gắn vào quy trình dự toán.
2. Duyệt lời văn ba mẫu ở `backend/templates/GoiThauDuoi100Trieu`. Sửa mẫu `ChiDinhThau`: Tờ trình viết sẵn mã số thuế 0107532751; Hợp đồng để Bên B in tên đại diện chủ đầu tư, Điều 5 ghi tên dự án khác. Mẫu tư vấn *Biên bản bàn giao sản phẩm* viết sẵn ngày, tên đơn vị và số hợp đồng của một dự án khác. Lỗi gõ ngoặc quanh biến thì hệ thống tự sửa thành phiên bản mới khi bật luồng.
3. Sửa 16 mẫu `FileMau` không có biến hoặc có biến gõ lỗi, và 1 mẫu có liên kết ngoài. Danh sách in ra khi chạy `npm run test:workflow:layout`.
4. Dựng staging, làm theo [MIGRATION.md](MIGRATION.md).
5. Sửa `scripts/backup-dauthau.sh` để báo lỗi khi sao lưu MinIO thất bại.
6. Chọn dịch vụ quét mã độc khi tải lên.
7. Làm ô chọn cho kiểu người dùng, đơn vị, hồ sơ liên quan; màn hình cho so song song.
8. Gỡ danh sách bước cứng của hệ cũ khi không còn hồ sơ phụ thuộc.
9. Quyết định ai được cấp quyền **Theo dõi hồ sơ gói thầu**: thành viên dự án không còn đọc được văn bản của đồng nghiệp. Câu lệnh liệt kê ở [DLP.md](DLP.md) mục 7.
10. Cụm Wazuh và OpenDLP đã cài trên máy chủ này ngày 29/12/2026. Bản ứng dụng mới đã triển khai cùng ngày. Còn phải chốt thời hạn lưu nhật ký.

Đã xong ngày 29/12/2026: lỗ hổng cho người ngoài dự án đọc văn bản qua `/documents/*` và các đường đọc khác.

## Tiếp tục từ đâu

Mã ở `backend/src/workflow-engine` và `frontend/src/components/workflow`. Dựng môi trường thử theo [TEST_REPORT.md](TEST_REPORT.md) mục 6, chạy các bộ `test:workflow:*` để xác nhận nền trước khi sửa.
