# Kiểm thử và triển khai hệ thống đấu thầu

Ngày thực hiện: 18/11/2026 (Asia/Bangkok).

## Phạm vi đã được yêu cầu

- Dựng lại hệ thống Docker với cấu hình môi trường rõ ràng, kiểm tra bộ FileMau.
- Kiểm thử người dùng thực tế, phân quyền, thầu sách, dự toán/KHLCNT/LCNT/thanh toán thiết bị, chỉnh sửa bước đã hoàn thành.
- Sửa lỗi tái hiện được, kiểm tra trực tiếp qua domain và chuẩn bị production.

## Trạng thái đầu vào và nguyên nhân

- Có sáu dịch vụ đang chạy, cùng nhiều thay đổi mã chưa commit từ trước; giữ lại các thay đổi này.
- Chưa có `.env`: biến môi trường và khóa bí mật được ghi trực tiếp trong Docker Compose.
- Host có 43 DOCX trong FileMau nhưng bind mount của backend đang chạy rỗng. Tạo lại container cần thiết để nạp bộ mẫu mới.
- Một số tên/đường dẫn mẫu trong code không khớp tệp được cung cấp. Không có thư mục KHLCNT, hai phiếu trình ký, hoặc mẫu bảng tiến độ trong bộ đã cung cấp.
- Bucket MinIO ban đầu cho phép đọc công khai. Canary kiểm thử xác nhận HTTP200 khi không có chữ ký; sau sửa trả403, đường dẫn ký số vẫn200.

## Sao lưu trước thay đổi

`/home/nxb/backups/dauthau/20261117T183339Z/` gồm `database.sql`, `minio.tar.gz`, `FileMau.tar.gz`, `workspace-before.patch` và `compose-before.json`. Thư mục700, tệp600; không đưa vào Git. Dữ liệu hiện có được giữ lại khi dựng lại.

## Bằng chứng kiểm thử

- [Thầu sách](book-workflow.md)
- [Thầu thiết bị](device-workflow.md)
- [Phân quyền, realtime, FileMau, kho tài liệu](system-audit.md)
- `python3 scripts/test-deployment.py` xác nhận `.env`, cấu hình khóa, API health và mount FileMau.
- Kết quả cuối cùng và giới hạn truy cập domain sẽ được cập nhật sau khi chạy lại trên image mới.

## Domain và HTTPS

- Google8.8.8.8 và Cloudflare1.1.1.1: `dauthau.nxbctqg.net A 103.238.70.132`.
- DNS nội bộ của host (`192.168.7.10`) trả NXDOMAIN.
- HTTP domain từ ba điểm Internet trả200; TCP80 từ Việt Nam kết nối được.
- Canary `/.well-known/acme-challenge/deployment-probe` trên server192.168.7.55 trả200. Cùng URL từ hai điểm Internet trả404 và không có request tương ứng trong access log Nginx hiện tại.
- Let's Encrypt từ chối xác thực HTTP-01 vì nhận404. Chưa cấp được chứng chỉ; chưa bật cấu hình TLS. Cần xác định reverse proxy/NAT công cộng đang chuyển đến đâu. Không kết luận HTTP200 công cộng là bản dựng hiện tại.

## Kết quả trên bản triển khai sau sửa

Các bộ kiểm thử sau đã chạy lại qua Nginx trên image backend đã vá thư viện và frontend Next.js16/React19. Dữ liệu có nhãn TEST, mật khẩu ngẫu nhiên được giữ riêng trong thư mục backup.

| Phạm vi | Đạt/tổng | Bằng chứng JSON trong reports |
| --- | --- | --- |
| Thầu sách | 75/75 | `artifacts/books/results.json` |
| Thầu thiết bị và thanh toán | 96/96 | `artifacts/devices/results.json` |
| Tham dự thầu | 52/52 | `bid-workflow-results.json` |
| Hệ thống, phân quyền và realtime | 60/60 | `system-audit-results.json` |
| Chuỗi phê duyệt nhiều người | 18/18 | `dossier-chain-results.json` |
| OnlyOffice sửa và lưu thực tế | 7/7 | `onlyoffice-browser-results.json` |

Tổng **308/308** ca workflow/API/trình duyệt; thêm **4/4** kiểm tra triển khai. Kiểm tra FileMau **43/43** tệp hợp lệ và ánh xạ sinh tài liệu thành công; bộ sinh tài liệu riêng xuất **41 DOCX**, xác nhận2 phiếu trình ký thiếu trả404 rõ ràng và1bước tiến độ chỉ nhận tệp đính kèm. Có kiểm tra nội dung số văn bản, số hợp đồng, giá bìa và thông tin xuất bản, không chỉ kiểm tra HTTP200.

OnlyOffice: trình soạn thảo thật đã tải xong, gõ sửa bằng bàn phím, callback tạo revision, DOCX tải lại chứa chính xác chuỗi vừa gõ; 7/7 kiểm tra. Hai lỗi đã sửa là callback HTTP201 thay vì200 và thiếu đối tượng customization gây lỗi khởi tạo trình soạn thảo.

Chuỗi phê duyệt18/18: người lập → người thẩm định → người duyệt cuối; người trung gian không được duyệt cuối; chặn vòng lặp và phiên bản cũ; từ chối → trả người lập → sửa → trình lại → duyệt; trạng thái quyết định nghiệp vụ được đồng bộ, lịch sử lưu đầy đủ.

## Thư viện và giới hạn phát hành

- Backend trước sửa:29 cảnh báo ở phụ thuộc chạy thực tế, gồm17 cao và2 nghiêm trọng. Sau cập nhật bcrypt6, adm-zip0.6.1, multer2.5 và các phiên bản phụ thuộc được khóa: **0cao/0nghiêm trọng, còn9 mức trung bình**. Xem `backend-dependency-audit-after.json`; không tuyên bố đã kiểm toán bảo mật toàn diện. Một số cảnh báo còn lại yêu cầu nâng major NestJS/MinIO và cần đợt tương thích riêng.
- Frontend khóa ở Next.js16.4.6, React19, PDF.js5.5.207 và các phiên bản vá: **0cảnh báo phụ thuộc chạy thực tế** tại thời điểm kiểm tra. React19 yêu cầu sửa kiểu RefObject/JSX và khởi tạo useRef; PDF.js chuyển sang ESM worker. Các image dùng npm ci và package-lock để tái lập.
- Không có bản gốc KHLCNT, hai phiếu trình ký, bảng tiến độ cung cấp trong bộ43tệp: KHLCNT dùng bộ sinh sẵn có và có thông báo BUILTIN; phiếu trình ký thiếu được ghi rõ trong bundle; tiến độ nhận tệp người dùng. Chưa thể xác nhận đúng bố cục bản gốc cho các mẫu chưa được cung cấp.
- **Chưa đủ điều kiện công bố production qua domain**: DNS công cộng đúng IP nhưng endpoint/API và HTTP-01 từ Internet chưa tới bản Nginx này. Máy chủ nội bộ192.168.7.55; cần chỉnh router/reverse proxy cho80/443 và DNS nội bộ192.168.7.10. Chưa cấp được chứng chỉ thật; không bật HTTPS giả, không tự sửa hosts để che lỗi DNS.
- Không thực hiện kiểm thử tải lớn, xâm nhập độc lập hoặc đối chiếu pháp lý nội dung hồ sơ. Các ca trên xác nhận những tình huống cụ thể được ghi trong JSON.

## Kiểm tra bổ sung

- PDF/OCR thực tế **3/3**: workerESM trả200, chạy nhận dạng tiếng Việt, điền biểu mẫu, không lỗiJavaScript. Chưa lưu văn bản thử vào thư viện; dữ liệu OCR phải được người dùng đối chiếu trước khi lưu.
- Kiểm tra lại domain từ2điểm Internet vẫn trả404 tại `/api/health`, trong khi Nginx của máy này trả200 và databaseOK. Bằng chứng công cộng: https://check-host.net/check-report/58911188k705 .
- Mật khẩu tài khoản quản trị hiện có được giữ nguyên. `SEED_ADMIN_PASSWORD` chỉ dùng để khởi tạo email chưa tồn tại; không nhầm đây là thao tác đặt lại mật khẩu tài khoản đã có.
