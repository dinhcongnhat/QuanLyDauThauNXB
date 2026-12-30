# Kiến trúc quy trình động

## 1. Ý chính

Một mô-đun NestJS trong ứng dụng hiện có, không thêm dịch vụ mới. Cấu hình có ba lớp tách rời:

1. **Bản nháp** (`wf_workflows.draft`): sửa tự do, có số phiên bản để phát hiện hai người cùng sửa.
2. **Bản phát hành** (`wf_releases.manifest`): chứa đủ trường, bước, ánh xạ và SHA-256 của từng mẫu. Trigger CSDL chặn sửa và xóa.
3. **Áp dụng** (`wf_activations`): con trỏ từ một phạm vi tới một bản phát hành.

Hồ sơ (`wf_cases`) ghim `releaseId` lúc tạo. Đổi áp dụng chỉ ảnh hưởng hồ sơ mở sau đó.

## 2. Mã nguồn

| Phần | Vị trí trong `backend/src/workflow-engine` | Việc |
|---|---|---|
| Lõi | `core/` | Đường đi, điều kiện, giá trị, kiểm tra, hợp nhất. Không truy cập CSDL. Chạy thử và chạy thật cùng gọi `computePath` |
| Word | `docx/` | Đọc gói có giới hạn, quét biến theo đoạn, kết xuất, ghép phụ lục |
| Dịch vụ | `services/` | Quyền, kho tệp, cấu hình, hồ sơ, cầu nối hệ cũ, hộp thư đi |
| Bộ khởi tạo | `presets.ts` | 13 quy trình nháp cho P4 và 5A–5F, có câu hỏi Q1–Q8 đi kèm |
| API | `workflow.controller.ts` | `/api/v2/admin/*` cho cấu hình, `/api/v2/*` cho hồ sơ |

Giao diện: `frontend/src/app/dashboard/quan-ly/quy-trinh`, `ho-so-quy-trinh`, `mua-sam/duoi-100tr`, `mua-sam/tren-100tr` và `frontend/src/components/workflow`.

Menu, đường dẫn được mở và phần xem trước ở trang phân quyền cùng lấy từ `frontend/src/lib/access.ts`. Máy chủ vẫn kiểm tra quyền ở từng yêu cầu.

## 3. Chọn bản phát hành cho hồ sơ mới

Thứ tự: gói thầu → dự án → loại dự án → toàn không gian làm việc. Hệ thống dừng và nêu lý do khi:

- hai bản cùng hiệu lực ở một phạm vi (`ACTIVATION_AMBIGUOUS`);
- dự án bắt buộc dùng bản riêng nhưng bản đó hết hạn (`PROJECT_CONFIG_EXPIRED`), không rơi về bản chung;
- chưa có bản nào (`CONFIG_MISSING`).

## 4. Cờ mở tính năng

`ADMIN_UI`, `SIMULATION`, `SHADOW`, `CREATE`. Mặc định tắt, đặt theo không gian, dự án và loại hồ sơ. Phạm vi hẹp hơn thắng, dự án thắng loại hồ sơ. Quản trị viên luôn vào được khu vực cấu hình. `CREATE` chỉ chặn **tạo mới**; hồ sơ đang chạy vẫn xử lý được khi cờ tắt.

## 5. Nhất quán dữ liệu

| Rủi ro | Cách xử lý |
|---|---|
| Hai người lưu cùng lúc | `If-Match` với số phiên bản, người sau nhận 409 |
| Bấm hai lần, mạng gửi lại | `Idempotency-Key` gắn người và nội dung; trùng khóa trả kết quả cũ, khác nội dung trả 409 |
| Duyệt và thu hồi đồng thời | Đóng việc đang chờ trong cùng giao dịch, một lệnh thắng |
| Dựng văn bản chậm hơn lần sửa mới | Tệp gắn mã băm đầu vào, kết quả cũ không thay bản mới |
| Lỗi giữa chừng | Tệp mới bị bỏ, bản trước giữ nguyên |
| Gửi thông báo hai lần | Hộp thư đi cùng giao dịch, khóa dòng khi gửi, có khóa chống lặp |
| Sửa thẳng CSDL | Trigger chặn sửa bản phát hành, mẫu, phiên bản dữ liệu, bộ trình, lịch sử, liên kết và hồ sơ đã duyệt |
| Tệp trong kho bị thay | Kiểm tra SHA-256 mỗi lần tải |

## 6. Nối với hệ hiện hành

- Duyệt cuối dự toán hoặc KHLCNT ghi tờ trình và quyết định vào `documents` **trong cùng giao dịch**, kèm `wf_legacy_links`. Phân hệ cũ thấy quyết định như bình thường, và tải về đúng tệp đã duyệt.
- LCNT và thanh toán: khóa chung theo gói hoặc hợp đồng. Mở ở hệ này thì hệ kia bị chặn.
- Số chờ duyệt và kho văn bản gồm cả hai hệ.
- Khi quy trình mới đã ghi, hệ thống không tự thử lại bằng hệ cũ.

## 6a. Xem khi gõ

Máy chủ dựng đúng bộ sinh Word thật, bọc mỗi giá trị bằng ký tự đánh dấu riêng (`utils/field-marks.ts`), rồi đổi tệp thành các khối chữ kèm tên ô (`docx/live-preview.ts`). Giao diện tô sáng theo thuộc tính `data-fill` của ô đang nhập. Dấu chỉ có trong lượt xem, không lọt vào tệp lưu; `test-under-100m` kiểm tra điều này trên mọi mẫu trong `FileMau`.

## 6b. Sửa chữ trong tệp Word

`docx/docx-edit.ts` sửa từng đoạn theo mã `word/document.xml#12`, so theo từ để chữ không đổi giữ nguyên định dạng, các phần khác của tệp giữ nguyên từng byte. Mẫu sửa xong thành phiên bản mới (`origin = EDIT`). Văn bản của hồ sơ lưu dấu vết từng chỗ sửa; dựng lại từ biểu mẫu thì áp lại dấu vết, chỗ nào chữ gốc đã đổi thì trả về cho người lập. Khung xem trước áp cùng dấu vết, hoặc hiện chính tệp đã thay, nên người duyệt đọc đúng văn bản được trình.

## 6c. Nhật ký vận hành

Bảng `operation_logs` ghi mọi yêu cầu làm thay đổi dữ liệu, mở xem và tải tệp, bị từ chối quyền và lỗi máy chủ. Trigger từ chối `UPDATE` và `DELETE` trên bảng này. Màn hình gộp bảng này với nhật ký dự án, hồ sơ, phê duyệt, cấu hình và bảo mật khi đọc, không chép dữ liệu. Chỉ lưu tên ô, không lưu nội dung. Ghi sau khi đã trả lời nên lỗi ghi không làm hỏng thao tác. Chưa có dọn tự động. `LeakGuard` (`backend/src/operation-logs/leak-guard.ts`) nhận ra lượt xem và tải, cảnh báo lấy hàng loạt, xuất JSON cho Wazuh: [DLP.md](DLP.md).

## 6d. Giám sát an ninh

Mã ở `backend/src/data-protection/`. `OpenDlpService` gửi từng tệp cho dịch vụ OpenDLP qua HTTP, lưu kết quả đã che vào `dlp_items`, lượt dò vào `dlp_scans`, tùy chỉnh mẫu vào `dlp_rules`. Khóa dò lại là phiên bản tệp cộng mã băm bộ mẫu. `WazuhService` đọc cảnh báo từ kho Wazuh qua TLS bằng tài khoản chỉ đọc. Hai dịch vụ nằm trong mạng Docker `qldt-dlp` không ra được Internet. Không đặt `OPENDLP_URL` hoặc `WAZUH_INDEXER_URL` thì phần tương ứng tắt, ứng dụng vẫn chạy bình thường.

`LeakGuard` ghi nhật ký ra `qldt-YYYY-MM-DD.json` và tạo sẵn tệp của ngày hôm sau, vì Wazuh chỉ đọc phần ghi sau lúc nó thấy tệp.

## 7. Quyền

| Quyền | Cho phép |
|---|---|
| `template:manage` | Tải và phân tích mẫu Word |
| `workflow:design` | Sửa mọi bản nháp |
| `workflow:design-project` | Sửa quy trình của dự án mình làm chủ |
| `workflow:publish` | Phát hành, áp dụng, đổi cờ, bật và tạm dừng luồng, ghi quyết định nghiệp vụ |
| `dossier:monitor` | Đọc văn bản do người khác lập và mở màn hình Theo dõi hồ sơ, trong các dự án mình tham gia |
| `log:read` | Đọc nhật ký vận hành |
| `security:monitor` | Xem cảnh báo Wazuh, kết quả OpenDLP; chỉnh loại dữ liệu cần dò |

Quy tắc đọc văn bản nằm ở một chỗ, `backend/src/auth/document-access.ts`: người lập, người đang được giao duyệt, người có `dossier:monitor` trong dự án của mình, quản trị viên. Mọi đường đọc mới phải dùng lớp này; hồ sơ quy trình mới dùng `WorkflowAccess.caseScope` cùng quy tắc.

Các quyền này không kèm quyền duyệt hồ sơ. Quyền duyệt vẫn là `approval:review` và `approval:final`, kiểm tra lại ở mỗi thao tác. Người lập mặc định không tự duyệt được. Người ngoài phạm vi nhận 404 thay vì 403 để không lộ hồ sơ tồn tại.

## 8. Lỗi trả về

`{ code, message, fieldKey?, issues? }`. 404 không thấy, 403 thiếu quyền hoặc cờ tắt, 409 xung đột, 422 dữ liệu hoặc cấu hình chưa hợp lệ. `message` là tiếng Việt, hiển thị thẳng cho người dùng.

## 9. Quyết định đã chọn

| Quyết định | Lý do |
|---|---|
| Không dùng workflow engine ngoài | Phân quyền, duyệt và kho đã có; quy mô vừa một mô-đun |
| Manifest đầy đủ thay vì kế thừa lúc chạy | Hồ sơ cũ luôn dựng lại được, không phụ thuộc bản chuẩn đang sửa |
| Trường mở rộng lưu JSON theo schema có phiên bản | Thêm trường không cần migration |
| Tiền là số nguyên đồng | Tránh sai số |
| Vùng chưa hỗ trợ (hộp chữ, theo dõi thay đổi, mã trường) báo lỗi | Không bỏ sót âm thầm |
| Câu hỏi Q1–Q8 chặn phát hành | Không tự đoán quy tắc nghiệp vụ |

## 10. Giới hạn hiện tại

- Chưa quét mã độc lúc tải lên.
- Kiểu người dùng, đơn vị, hồ sơ liên quan nhập bằng chữ.
- Phụ lục phải là DOCX. Có biểu đồ, SmartArt hoặc chú thích thì hệ thống từ chối và nêu lý do. Phụ lục khác khổ không ghép được vào ô bảng.
- So song song chỉ gọi qua API.
- Danh sách bước cứng của hệ cũ vẫn còn. Chỉ gỡ khi không còn hồ sơ phụ thuộc.
