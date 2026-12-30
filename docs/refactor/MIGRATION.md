# Triển khai và chuyển dữ liệu

> **Đã triển khai lên hệ thống thật ngày 29/12/2026, 22:30 giờ Việt Nam.** Trước đó đã khôi phục bản sao lưu vào nơi cô lập, nâng cấp thử và đối soát. Backend dừng 42 giây. Đối soát sau triển khai: chỉ `permissions`, `dynamic_roles`, `dynamic_role_permissions` có thêm dòng; mọi bảng và tệp khác không đổi. Mọi cờ quy trình mới còn tắt.
>
> - Bản sao lưu: `~/backups/dauthau/pre-deploy-20261229/daily/20261229-152948`, gồm CSDL, kho tệp, `FileMau`, cấu hình, số liệu đối soát. Thư mục này nằm ngoài lịch dọn tự động.
> - Ảnh mới: nhãn `refactor-20261229`. Ảnh cũ: nhãn `a05-20261222`, dùng để lùi theo [ROLLBACK.md](ROLLBACK.md) mục 2.
> - Lần triển khai sau phải kèm cả ba tệp `-f` và hai `--env-file` ở [DLP.md](DLP.md) mục 4.

## 1. Migration làm gì

Bốn migration trong `backend/prisma/migrations`:

- `20261229120000_add_under_100m_type` thêm giá trị `DUOI_100TR` vào kiểu `ProcurementType`. Không đổi dòng dữ liệu nào.
- `20261229180000_add_operation_logs` tạo bảng nhật ký, thêm hai quyền (`dossier:monitor`, `log:read`) và ba vai trò mới (thẩm định, phê duyệt, quản trị mẫu và quy trình). Không gán vai trò cho ai, không đổi quyền của vai trò đang có. Trigger trên bảng nhật ký từ chối sửa và xóa dòng.
- `20261230090000_add_data_protection` tạo ba bảng `dlp_items`, `dlp_scans`, `dlp_rules` và quyền `security:monitor`. Không gán quyền cho ai.
- `20261229090000_add_dynamic_workflow` tạo 17 bảng `wf_*`, chỉ mục và trigger, không sửa bảng cũ, không chuyển hồ sơ cũ. Khi khởi động, seed thêm bốn quyền cấu hình và chỉ gán cho vai trò động `admin`.

Đã thử trên CSDL có dữ liệu cũ (`test-migration.ts`): áp dụng, ngắt giữa chừng, chạy lại, chạy lần hai. Mọi dòng cũ và cấu trúc cột cũ không đổi; hai bảng `permissions` và `dynamic_roles` có thêm dòng mới.

**Image mới tự chạy migration khi khởi động.** Phải xong mục 2 trước khi thay image.

## 2. Trước khi triển khai

1. Chọn giờ không có người dùng, dừng backend để CSDL và kho tệp cùng một mốc.
2. Chạy `scripts/backup-dauthau.sh`.
3. **Tự kiểm tra bản sao lưu tệp.** Script vẫn báo thành công khi phần MinIO lỗi, và không sao lưu `FileMau/`:

   ```bash
   cd <thư mục bản sao lưu>
   sha256sum -c SHA256SUMS
   tar tzf minio_data.tar.gz | grep -c qldanxb    # phải lớn hơn 0
   tar czf FileMau.tar.gz -C <repo> FileMau
   ```

4. Khôi phục bản sao lưu ở một máy hoặc dự án Docker tách biệt, đối soát theo mục 3. Không có bước này thì chưa được coi là đã có bản sao lưu.
5. Chụp số liệu trước triển khai. Image chạy thật không có `ts-node`, nên dùng tầng `build` của Dockerfile:

   ```bash
   docker build --target build -t qldt-doi-soat backend
   docker run --rm --network <mạng của stack> --env-file <tệp biến môi trường> -v "$PWD":/ra \
     --entrypoint npx qldt-doi-soat ts-node -T scripts/workflow/reconcile.ts chup /ra/truoc.json
   ```

   Cần `DATABASE_URL`, `MINIO_ENDPOINT`, `MINIO_PORT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_BUCKET`. Công cụ chỉ đọc. Không đưa tệp kết quả vào Git.

## 3. Đối soát

```bash
cd backend
npx ts-node -T scripts/workflow/reconcile.ts chup truoc.json
npx ts-node -T scripts/workflow/reconcile.ts chup sau.json
npx ts-node -T scripts/workflow/reconcile.ts so truoc.json sau.json
```

Lệnh `chup` ghi số dòng và mã băm từng bảng, phân bố trạng thái, danh mục tệp, rồi tải mọi tệp của quy trình mới để kiểm tra SHA-256. Lệnh `so` trả mã thoát 1 khi có khác biệt ở dữ liệu có từ trước. Sau lần triển khai đầu, chỉ `permissions`, `dynamic_roles`, `dynamic_role_permissions`, `operation_logs` và bảng phiên đăng nhập được phép khác. Khác biệt nào không giải thích được thì dừng, chưa mở cờ.

## 4. Diễn tập khôi phục đã làm

Trên dữ liệu giả ngày 29/12/2026: `pg_dump -Fc` và bản tar của ổ MinIO, khôi phục sang CSDL và kho khác, đối soát trùng 53 bảng, 500 dòng, 108 tệp. Khi cố ý sửa một dòng và một tệp ở bản khôi phục, công cụ báo đúng cả hai.

## 5. Nếu migration bị ngắt

PostgreSQL hoàn tác toàn bộ tệp migration, không để lại bảng dở. Prisma ghi nhận thất bại và chặn lần chạy sau:

```bash
npx prisma migrate resolve --rolled-back 20261229090000_add_dynamic_workflow
npx prisma migrate deploy
```

Tìm nguyên nhân trước khi chạy lại. Không dùng `migrate reset`, `db push --accept-data-loss` hoặc xóa thư mục migration.

## 6. Sau khi triển khai

1. Chụp `sau.json` và so như mục 3.
2. Thử hệ hiện hành khi mọi cờ còn tắt: mở dự toán cũ, tải văn bản đã duyệt, xem hộp việc, kho và thông báo.
3. Vào **Quản lý hệ thống → Mẫu và quy trình → Nhập bộ khởi tạo**, chọn **Xem trước** để xem trước kết quả. Chạy lại không tạo trùng, không ghi đè.
4. Muốn dùng luồng dưới 100 triệu: bấm **Bật luồng này** ở **Mẫu và quy trình**, sau khi đã duyệt ba mẫu Word. Trước đó, lựa chọn này bị khóa khi tạo dự án.
5. **Kiểm tra menu của từng người.** Bản này ẩn mục mà tài khoản không có quyền: người lập không còn thấy **Phê duyệt**, việc bị trả lại nằm ở **Tổng quan**. Mở **Quản lý phân quyền**, xem khung **tài khoản này sẽ thấy** của từng nhóm người dùng rồi gán vai trò còn thiếu.
6. Theo dõi dung lượng bảng `operation_logs`; chưa có dọn tự động. Muốn dọn phải tạm tắt trigger `operation_logs_no_change` bằng tài khoản quản trị cơ sở dữ liệu.
7. Trước khi mở lại cho người dùng, cấp quyền Theo dõi hồ sơ gói thầu cho người cần đọc văn bản của đồng nghiệp ([DLP.md](DLP.md) mục 7).
8. Muốn nối Wazuh và OpenDLP thì kèm tệp `deploy/dlp/docker-compose.dlp.yml` theo [DLP.md](DLP.md) mục 4. Lượt dò đầu đọc toàn bộ kho tệp, nên chạy ngoài giờ làm việc.
9. Mở dần theo mục 7.

## 7. Mở dần

| Bước | Phạm vi | Điều kiện đi tiếp |
|---|---|---|
| 1 | Chỉ quản trị viên soạn nháp và chạy thử | Phát hành được bản dự toán, đã chốt Q4 và Q6 |
| 2 | Cờ **Mở hồ sơ mới** cho một dự án thử, loại Dự toán | Một hồ sơ đi hết thẩm định, trả lại, duyệt; KHLCNT cũ nhận quyết định; đối soát không có bất thường |
| 3 | Thêm hai, ba dự án | Hai tuần không có sai số, sai quyền, mất tệp |
| 4 | Loại hồ sơ kế tiếp | Đã chốt câu hỏi tương ứng, lặp lại bước 2 |

Dừng mở rộng ngay khi có lệch quyền, số tiền, số văn bản, tệp hoặc luồng. Xem [ROLLBACK.md](ROLLBACK.md).
