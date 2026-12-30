# Quay lui

**Cách đúng là tắt cờ hoặc áp dụng lại bản cũ, không lùi ứng dụng.** Không hạ cấu trúc CSDL trong mọi trường hợp.

## 1. Chọn cách xử lý

| Sự cố | Làm ngay | Hồ sơ đang chạy |
|---|---|---|
| Mẫu hoặc điều kiện mới sai | Trong tab **Phát hành và áp dụng**, chọn **Đưa vào sử dụng** ở bản tốt trước đó | Giữ bản đã mở. Cần đổi thì dùng **Nâng cấp quy trình** từng hồ sơ |
| Chưa có bản tốt nào | Tắt cờ **Mở hồ sơ mới** | Xử lý tiếp bình thường |
| Lỗi bộ xử lý, dựng văn bản, hàng đợi | Tắt cờ **Mở hồ sơ mới** | Người dùng thử lại sau; tệp lỗi không vào bộ trình |
| Sai quyền hoặc sai số | Tắt cờ, thu quyền liên quan, giữ nguyên bằng chứng | Hồ sơ đã duyệt chỉ sửa bằng hồ sơ điều chỉnh |

Tắt cờ có hiệu lực ngay, không cần khởi động lại. Hồ sơ đã mở bằng quy trình mới tiếp tục ở quy trình mới; không chuyển ngược sang hệ cũ.

Tắt cả luồng: **Mẫu và quy trình → Tạm dừng mở hồ sơ mới**. Luồng trên 100 triệu khi đó quay về biểu mẫu có sẵn cho hồ sơ mới.

Đã thử: áp dụng lại v1 khi có hồ sơ v2 đang chạy (T23, V09) và tắt cờ khi có hồ sơ dở (T25).

## 2. Nếu buộc phải lùi image backend

Đã thử mã `956543b` trên CSDL đã nâng cấp:

| Kiểm tra | Kết quả |
|---|---|
| Khởi động, `migrate deploy` | Chạy được, không có lỗi |
| Xem danh sách văn bản, kho | Chạy được |
| **Tải quyết định do quy trình mới duyệt** | **Tệp bị dựng lại từ mẫu, khác tệp đã duyệt** |
| Hồ sơ quy trình mới | Không mở được, dữ liệu vẫn còn |

Giá trị `DUOI_100TR` của kiểu `ProcurementType` không gỡ ra được và không cần gỡ. Mã `956543b` không biết giá trị này, nên màn hình dự án của bản cũ có thể lỗi khi đã có dự án dưới 100 triệu. Kiểm tra bằng `SELECT count(*) FROM projects WHERE procurement_type = 'DUOI_100TR';`. Khác 0 thì không lùi image.

Vì vậy:

- Chưa có hồ sơ nào duyệt bằng quy trình mới: lùi image được. Kiểm tra bằng `SELECT count(*) FROM wf_legacy_links;` phải bằng 0.
- Đã có: không lùi. Tắt cờ và sửa lỗi trên bản mới. Nếu vẫn phải lùi, thông báo không tải các văn bản có trong `wf_legacy_links` cho tới khi trở lại bản mới. Tệp gốc vẫn còn trong kho.

## 3. Liệt kê hồ sơ bị ảnh hưởng

```sql
SELECT c.id, c.title, c.status, c.project_id, c.created_at
FROM wf_cases c JOIN wf_releases r ON r.id = c.release_id
WHERE r.id = '<bản bị lỗi>' ORDER BY c.status, c.created_at;
```

| Trạng thái | Cách khắc phục |
|---|---|
| Đang thực hiện, Cần sửa lại | **Nâng cấp quy trình** sang bản tốt. Màn hình báo trước dữ liệu không chuyển được |
| Chờ duyệt | Người lập **Thu hồi**, rồi nâng cấp và trình lại |
| Hoàn tất | Không sửa. Mở hồ sơ điều chỉnh có lý do, liên kết bản gốc |

## 4. Hàng đợi thông báo

```sql
SELECT kind, attempts, last_error, count(*) FROM wf_outbox WHERE processed_at IS NULL GROUP BY 1, 2, 3;
```

Hệ thống tự thử lại tối đa 10 lần, giãn dần. Mỗi sự kiện có khóa chống lặp nên không gửi hai lần. Không xóa dòng trong bảng này.

## 5. Khôi phục từ bản sao lưu

Chỉ dùng khi mất dữ liệu thật và có người chịu trách nhiệm quyết định, vì sẽ mất mọi thao tác sau mốc sao lưu. Khôi phục CSDL và kho tệp **cùng một mốc** vào nơi tách biệt, đối soát theo [MIGRATION.md](MIGRATION.md) mục 3, rồi mới chuyển hệ thống sang. Không khôi phục đè lên hệ thống đang chạy.
