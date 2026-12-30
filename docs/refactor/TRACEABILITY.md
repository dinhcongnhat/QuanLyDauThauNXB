# Yêu cầu, mã và kiểm thử

Tiền tố: `W` là `backend/src/workflow-engine`, `U` là `frontend/src/components/workflow`, `T` là `backend/scripts/workflow`. Lệnh và kết quả đầy đủ ở [TEST_REPORT.md](TEST_REPORT.md).

**Đạt** là có kiểm thử tự động đạt trên dữ liệu giả. **Đạt một phần** và **Chưa xác minh** có lý do đi kèm.

## 1. Khả năng

| Yêu cầu | Mã | Kiểm thử | Trạng thái |
|---|---|---|---|
| Tải, quét, so phiên bản mẫu Word | `W/docx/docx-package.ts`, `docx-template.ts`, `config.service.ts` | `T/test-engine`, `test-config` | Đạt |
| Quét mã độc | Chưa nối | Không có | **Chưa làm.** Máy chủ có script ClamAV chạy hằng ngày, chưa có dịch vụ quét lúc tải lên |
| Trường động, 16 kiểu | `W/core/values.ts`, `U/FieldsTab.tsx`, `ValueInput.tsx` | `test-engine`, `test-config` | Đạt một phần. Kiểu người dùng, đơn vị và hồ sơ liên quan đang nhập bằng chữ, chưa có ô chọn |
| Thiết kế bước, nhánh, điều kiện | `W/core/path.ts`, `conditions.ts`, `U/StepsTab.tsx`, `ConditionEditor.tsx` | `test-engine`, `test-ui` | Đạt |
| Danh sách và sơ đồ cùng dữ liệu | `U/StepsTab.tsx` | `test-ui` | Đạt. Đổi thứ tự bằng kéo thả, nút hoặc chọn vị trí |
| Tự nhận `{{biến}}` thành ô nhập, tạo quy trình từ tệp Word | `W/core/suggest.ts`, `U/TemplateFields.tsx`, `CreateFromWord.tsx` | `test-engine`, `test-config`, `test-ui-templates` | Đạt |
| Kiểm tra trước phát hành | `W/core/validate.ts` | `test-engine`, `test-estimate` | Đạt |
| Chạy thử cùng logic với chạy thật | `W/core/simulate.ts` gọi `path.ts` | `test-estimate` T07 | Đạt |
| Bản phát hành bất biến | `config.service.ts` `publish`, trigger trong migration | `test-estimate` | Đạt |
| Gán theo gói, dự án, loại dự án, toàn hệ thống | `config.service.ts` `activate`, `resolve` | `test-config` | Đạt. Chưa có phạm vi "nhóm dự án" |
| Nhận cập nhật từ bản chuẩn | `W/core/merge.ts`, `U/HistoryTab.tsx` | `test-config` V05 | Đạt |
| Nâng cấp hồ sơ có chọn lọc | `cases.service.ts` `plan`, `upgrade` | `test-config` V04 V08 | Đạt |
| Duyệt, thẩm định, trả, thu hồi | `cases.service.ts` `submit`, `decide`, `recall` | `test-estimate` | Đạt |
| Phân quyền trên máy chủ | `access.service.ts` | `test-estimate` T13 | Đạt |
| Chống lặp, chống ghi đè | `cases.service.ts` `claim`, `commit` | `test-estimate` T12 | Đạt |
| Thông báo không gửi lặp | `outbox.service.ts` | `test-estimate` T12 | Đạt |
| Nối với hệ hiện hành | `legacy.service.ts` | `test-estimate`, `test-downstream` | Đạt |
| Căn cứ gõ tay hoặc chọn từ thư viện | `frontend/src/components/LegalBasisField.tsx`, `backend/src/utils/docx-template-renderer.ts` | `test-under-100m`, `test-ui-two-flows` | Đạt |
| Xem văn bản ngay khi gõ, tô sáng chỗ in | `W/docx/live-preview.ts`, `backend/src/utils/field-marks.ts`, `frontend/src/components/LivePreview.tsx` | `test-under-100m`, `test-ui-two-flows` | Đạt |
| Chọn trên hay dưới 100 triệu lúc tạo dự án | `backend/src/project/project.service.ts`, `frontend/src/lib/procurement.ts` | `test-under-100m`, `test-ui-two-flows` | Đạt |
| Menu và đường dẫn theo vai trò, xem trước khi phân quyền | `frontend/src/lib/access.ts`, `quan-ly/phan-quyen` | `test-ui-roles` | Đạt |
| Quản trị viên sửa mẫu, bước, tệp đính kèm của cả hai luồng | `W/services/config.service.ts` `flows`, `enableFlow`, `applyWorkflow`; `U/Flows.tsx`, `StepsTab.tsx` | `test-admin-control`, `test-ui-control` | Đạt |
| Chọn tệp Word thấy ngay ô cần điền, sửa chữ trên tệp | `W/docx/docx-edit.ts`, `U/WordEditor.tsx` | `test-admin-control`, `test-ui-control` | Đạt. Chỉ sửa chữ, không sửa bảng và hình |
| Người lập sửa tay, thay tệp, thu hồi, trình lại, điều chỉnh | `cases.service.ts` `editFile`, `upload`, `recall`; `ho-so-quy-trinh/[id]` | `test-admin-control`, `test-ui-control` | Đạt |
| Quản lý hồ sơ theo dự án và giai đoạn | `backend/src/document-warehouse`, `kho-van-ban` | `test-admin-control`, `test-ui-roles` | Đạt |
| Nhật ký vận hành | `backend/src/operation-logs`, `nhat-ky-van-hanh` | `test-admin-control`, `test-ui-roles` | Đạt |
| So song song | `cases.service.ts` `shadow` | `test-config` | Đạt ở API. Chưa có màn hình |

## 2. Theo giai đoạn

| Giai đoạn | Mã | Đủ điều kiện mở thử? |
|---|---|---|
| P0 | [CURRENT_STATE.md](CURRENT_STATE.md) | Không áp dụng |
| P1, P2, P3 | Xong | Có, trên môi trường thử |
| P4 dự toán thiết bị | Xong | Có, trên môi trường thử, sau khi chốt Q4, Q6 và chạy T01 với tệp gốc |
| 5A KHLCNT | Xong | Chưa. Chờ Q4, Q5 |
| 5B Chỉ định thầu | Xong, hai phương án | Chưa. Chờ Q3, Q7 |
| 5C CHCT, ĐTRR | Xong | Chưa. Chờ Q4, Q8 |
| 5D Thanh toán | Xong | Chưa. Chờ Q7 |
| 5E Gói thầu dưới 100 triệu (thay Thầu sách) | Xong | Có, trên môi trường thử, sau khi duyệt ba mẫu Word. Q1 đã chốt; Q2 còn chờ danh mục chứng từ |
| 5F Nhà thầu | Xong | Chưa. Chờ Q8 |

## 3. Ca nghiệm thu

| ID | Kiểm thử | Trạng thái |
|---|---|---|
| T01 | Không chạy được | **Chưa xác minh.** Không có 15 tệp gốc |
| T02, T03 | `test-engine` | Đạt |
| T04 | `test-engine`, `test-config` | Đạt, trừ quét mã độc |
| T05 | `test-engine`, `test-estimate` | Đạt |
| T06 | `test-estimate`, `test-layout` | Đạt |
| T07 | `test-engine`, `test-estimate` | Đạt |
| T08 | `test-config`, `test-ui` | Đạt |
| T09–T16 | `test-estimate` (T15 thêm `test-downstream`) | Đạt |
| T17 | `test-engine` | Đạt |
| T18, T19 | `test-downstream`, `test-engine` | Đạt |
| T20, T21 | `test-engine`, `test-downstream` | Đạt |
| T22, T23 | `test-config` | Đạt |
| T24 | `test-layout` | **Đạt một phần.** Đã so bằng LibreOffice, chưa mở bằng Microsoft Word |
| T25 | `test-estimate`, script nền | Đạt phần sách. Phần nhà thầu dựa vào việc mã cũ không đổi và script nền |
| T26 | `test-downstream`, `test-engine` | Đạt với mẫu tự tạo |
| D01, D02, D04, D05, D06 | `test-engine` | Đạt |
| D03 | `test-engine` | Đạt |
| V01, V03 | `test-config`, `test-ui` | Đạt |
| V02 | `test-downstream` | Đạt |
| V04, V05, V07, V08, V09 | `test-config` (V07 thêm `test-ui`) | Đạt |
| V06 | `test-config` T08, T23; `test-estimate` T14 | Đạt. Hồ sơ đang soạn, đang duyệt và lần dựng dở đều giữ bản đã ghim |
| V10 | `test-migration`, `test-config` T22, diễn tập khôi phục | Đạt trên dữ liệu giả |
