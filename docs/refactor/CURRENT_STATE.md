# Hiện trạng hệ thống trước khi thay đổi

Khảo sát trên commit `956543b`. Mọi đường dẫn tính từ gốc repository. API có tiền tố `/api`.

## 1. Bản đồ chức năng

| Màn hình | Quyền | Mã xử lý | API chính | Bảng | Tác động kèm theo | Kiểm thử nền | Điểm nối | Cách giữ tương thích |
|---|---|---|---|---|---|---|---|---|
| `du-an` Dự án | `feature:projects`, thành viên dự án | `project.service.ts` | `projects` | `projects`, `project_members`, `project_logs` | Nhật ký dự án, phòng trao đổi | `test-approval-chat-invariants` | Kiểm tra trước khi xóa dự án | Đếm thêm hồ sơ và quy trình mới |
| `mua-sam/*/du-toan` Dự toán | `budget:create` | `documents.service.ts`: `createDuToanBatch`, `generateDocx`, `generateDocumentBundle`; `dutoan-docx-generator.ts` | `documents/create-du-toan-batch`, `documents/:id/download*`, `documents/:id/khai-toan-attachment` | `documents` (TT_DUTOAN, QD_DUTOAN) | Ghép khái toán, OnlyOffice | `test-device-workflow-docx`, `test-generated-document-refresh` | Lúc phê duyệt cuối, quy trình mới ghi TT và QĐ vào `documents` | Văn bản có liên kết trả đúng tệp đã duyệt, chặn sửa lại |
| `mua-sam/*/khlcnt` KHLCNT | `plan:create` | `documents.service.ts`; `khlcnt-docx-generator.ts` | `documents` | `documents` (TT_KHLCNT, QD_KHLCNT) | Lấy gói từ quyết định dự toán | `test-device-workflow-docx` | Đọc quyết định dự toán đã duyệt của cả hai hệ | Cùng bảng nguồn, cùng ID gói |
| `mua-sam/sach/dat-sach` Đặt sách | `datsach:*` | `dat-sach.service.ts`: GDN, PCDI, QĐ | `dat-sach/*` | `dat_sach_projects` và bảng con | Phân công nhập số lượng, duyệt từng phiếu | `test-book-legacy-approval` | Điều kiện "đã xong Đặt sách" trước dự toán sách | Nhận bước Đặt sách hoàn tất ở một trong hai hệ |
| `lua-chon-nha-thau` LCNT và `hop-dong` | `lcnt:create`, `lcnt:approve` | `contractor-selection.service.ts`: `createSelection`, `completeStep`; `getSteps` dòng 153–205 khai báo cứng các bước | `contractor-selection/*` | `contractor_selections` và bảng bước | Duyệt từng bước, chọn loại gói | `test-filemau-inventory` | `createSelection` | Khóa chung: một gói chỉ mở ở một hệ |
| `thanh-toan` Thanh toán | `payment:create` | `payment.service.ts`: `createPayment`, `completeStep`; danh sách bước cứng trong `payment-docx-generator.ts` | `payment/*` | `payments`, `payment_steps` | Tìm theo số hợp đồng | `test-filemau-inventory` | `createPayment` | Khóa chung theo hợp đồng |
| `nha-thau/tham-du-dau-thau` | Tài khoản nhà thầu | `bid-participation.service.ts`, `BID_STEPS` dòng 11 | `bid-participation/*` | `bid_participations`, `bid_steps` | Trượt kết thúc ở bước 6 | `test-filemau-inventory` | Không đổi mã | Chạy độc lập, không gian CONTRACTOR riêng |
| `phe-duyet` Phê duyệt | `approval:review`, `approval:final` | `approvals.service.ts`, `approval-dossiers.service.ts`: `submit`, `forward`, `recall`, `reject`, `returnToPreviousSender` | `approvals/*`, `approval-dossiers/*`, `approval-requests/*` | `approval_requests`, `approval_dossiers`, `approval_dossier_items`, `approval_dossier_revisions` | Số chờ duyệt, thông báo, OnlyOffice | `test-dossier-invariants`, `test-approval-chat-invariants` | Số đếm và danh sách chờ | Cộng việc của quy trình mới vào số đếm, thêm khối riêng trên trang |
| `kho-van-ban` Kho | Thành viên dự án | `document-warehouse.service.ts`: `search` | `document-warehouse` | Đọc mọi phân hệ | Không ghi | Không có trước đợt này | `search` | Thêm nguồn `WORKFLOW_FILE`, bỏ tệp đã có liên kết để không hiện hai lần |
| Thông báo | Người nhận | `notification.service.ts` | `notifications/*`, WebSocket | `notifications` | Đẩy trình duyệt | `test-security-controls` | `emitApprovalCount` | Cộng việc của quy trình mới |
| `quan-ly/*` Quản trị | ADMIN | `users.service.ts`, `rbac/*` | `users`, `rbac` | `users`, `dynamic_roles`, `permissions` | Xóa người dùng | `test-tcvn-level2`, `test-login-rate-limit` | Bốn quyền mới, kiểm tra trước khi xóa người dùng | Chỉ vai trò `admin` nhận quyền mới |

Đường dẫn màn hình tính từ `frontend/src/app/dashboard/`, mã xử lý tính từ `backend/src/`.

## 2. Mẫu Word

- Nguồn đang chạy: `FileMau/` (43 tệp, không nằm trong Git), dự phòng là `backend/templates/`. Đường dẫn đọc từ `FILEMAU_PATH`.
- **Không tệp nào trong repository khớp 15 mã SHA-256 của `15-mau.csv`.** Mọi kết quả với DT01–DT03 dùng mẫu tự tạo hoặc mẫu trong `FileMau`.
- Bộ thay biến cũ (`docx-template-renderer.ts`) bỏ qua biến gõ lỗi. Bộ quét mới báo lỗi và chặn phát hành. Trong 43 tệp, 26 tệp dùng được ngay, 16 tệp không có biến hoặc có biến gõ lỗi, 1 tệp (`GoiThauTrienKhai/Nhật ký giám sát triển khai.docx`) bị từ chối vì có liên kết ngoài.

## 3. Hành vi sẵn có cần biết khi vận hành

- `backend/docker-entrypoint.sh` **tự chạy migration và seed mỗi lần container khởi động**. Triển khai image mới đồng nghĩa với chạy migration.
- `scripts/backup-dauthau.sh` đặt `|| true` ở bước sao lưu MinIO, nên vẫn báo thành công khi phần tệp lỗi. Script cũng không sao lưu `FileMau/`. Chưa sửa trong đợt này; [MIGRATION.md](MIGRATION.md) có bước kiểm tra thay thế.
- Hàm ghép khái toán cũ bỏ khổ giấy của phụ lục. Hệ cũ giữ nguyên; quy trình mới dùng `docx/annex.ts` để giữ đúng khổ.
- Script nền `test-device-workflow-docx` ghi đè hai tệp có trong Git ở `testflow/`. Khôi phục bằng `git checkout -- testflow/` sau khi chạy.
