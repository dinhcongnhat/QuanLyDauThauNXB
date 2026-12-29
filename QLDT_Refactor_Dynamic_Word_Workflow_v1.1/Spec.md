# Đặc tả refactor QLĐT NXB

[Bản đối chiếu 6 trang Draw.io và 15 mẫu Word](DOI-CHIEU.md) · [Tra cứu 62 dòng theo bước](kiem-ke/Doi-chieu-Drawio-Drive.csv)
## Mẫu Word và quy trình do Admin cấu hình

Bản đề xuất 1.1 · Khảo sát ngày 29/12/2026 · Dành cho chủ sản phẩm, lập trình viên và kiểm thử viên

**Quyết định kiến trúc đề xuất** — Giữ ứng dụng và các phân hệ hiện hành. Thêm một kho phiên bản mẫu, một trình thiết kế quy trình và một bộ thực thi chung trong ứng dụng. Chuyển từng loại hồ sơ qua bộ thực thi mới bằng cờ tính năng. Thử trước với dự toán thiết bị do đã có đủ ba mẫu, dữ liệu nhiều gói và lịch sử duyệt cần bảo toàn.

**Tiêu chí đầu ra** — Trên môi trường thử, Admin tự thêm một DOCX có `{{HoVaTen}}`, chọn nguồn, đặt quyền sửa, thêm bước vào một nhánh, xem thử hai đường duyệt và phát hành. Người lập mở hồ sơ mới thấy ngay thay đổi. Hồ sơ đã mở dùng cấu hình cũ và vẫn tải được đúng tệp cũ. Không sửa mã, thêm cột riêng hay triển khai lại cho thay đổi này.

Đọc tiếp [GUIDE.md](GUIDE.md) để cấu hình thử và [PLAN.md](PLAN.md) để chia việc. Danh mục thực tế ở [15 mẫu](kiem-ke/15-mau.csv), [53 biến](kiem-ke/53-bien.csv) và [335 vị trí](kiem-ke/335-vi-tri.csv). Các mã DT, KH, HD và TV do tài liệu này đặt theo thứ tự tệp trong từng thư mục.

## 1. Cơ sở khảo sát và giới hạn

Đã đăng nhập riêng năm tài khoản tại [QLĐT](https://dauthau.nxbctqg.net/login), xem các màn hình dưới đây rồi đăng xuất. Đã đọc cả sáu trang [sơ đồ gốc](https://drive.google.com/file/d/1l28Pdtct69sbPIVKhBqIqWEThQsmGmnp/view) và phân tích cấu trúc XML của toàn bộ DOCX trong [thư mục nguồn](https://drive.google.com/drive/folders/1Aw2C2beI6I90y0bCDwAcxfmbMc3YEmV0). Số liệu là ảnh chụp tại thời điểm khảo sát.

| Vai trò | Dấu vết trên giao diện | Điều cần bảo toàn |
|---|---|---|
| Quản trị | 5 tài khoản, 7 vai trò hoạt động, 37 quyền. Có quyền trực tiếp, vai trò động và thư viện căn cứ. Chưa thấy mục cấu hình mẫu hoặc luồng trong menu quản trị | Gắn quyền mới vào hệ thống hiện có. Tách căn cứ pháp lý, mẫu gốc và kho kết quả |
| Lập hồ sơ | 4 dự án, kho có 19 mục gồm 6 dự toán, 3 kế hoạch, 10 LCNT. Thầu sách khóa dự toán trước khi hoàn thành Đặt sách. Thiết bị có quyết định nguồn 100 triệu và 900 triệu | Giữ lọc dự án, dữ liệu gói, nguồn tham chiếu và tìm kiếm kho |
| Thẩm định | Mục Đã xử lý có dự toán nhiều vòng. Bộ v16 gồm phiếu v6, tờ trình v3, quyết định v3 và phụ lục v3. Lịch sử có sửa phiếu, chuyển tiếp, thu hồi, trả và gửi lại | Phiên bản bộ độc lập từng thành phần. Cho sửa có giới hạn theo bước |
| Phê duyệt cuối | Có lần từ chối và duyệt. Bộ KHLCNT v6 hiển thị quyết định dự toán nguồn, phiếu, tờ trình, báo cáo thẩm định và quyết định. Bộ KQLCNT v3 chỉ hiện quyết định v1. Có xem trước và tải DOCX | Thành phần bộ cấu hình theo loại. Duyệt trực tiếp hoặc qua thẩm định theo chính sách |
| Nhà thầu | Hai hồ sơ, một trượt ở 6/7, một trúng ở 7/7, một hợp đồng. Đã mở tiến trình hồ sơ trúng | Tách không gian, quyền và dữ liệu của nhà thầu. Trượt là kết thúc hợp lệ |

**Giới hạn** — Chưa có mã nguồn, cấu trúc CSDL, hợp đồng API hay kho mẫu đang đóng gói cùng ứng dụng. Việc gắn mẫu trong code là mô tả của chủ hệ thống. Các tên bảng, API và quyền bên dưới là đề xuất. Chưa thử hành động ghi, duyệt, thu hồi, ký hay tải tệp từ hệ thống. Hai hàng đợi duyệt đang trống. Chưa có hồ sơ thanh toán ở màn hình người lập. Chưa xác minh quyền phía máy chủ chỉ từ menu.

**Điểm cần tái hiện ở staging** — Danh sách LCNT ghi ba quy trình, nhưng khi mở quyết định lại thấy cả ba nút tạo. Không suy ra thiếu dữ liệu. Kiểm tra truy vấn, bộ lọc và thời điểm tải trước khi bật tạo mới. Tách trạng thái đang tải, lỗi, chưa có và đã có. Chặn tạo trùng tại CSDL. Một số trang mở riêng dưới Admin quay về tổng quan, cần kiểm tra điều kiện không gian và quyền khi tích hợp.

## 2. Những khác biệt quyết định thiết kế

| Nguồn | Kết quả kiểm tra | Quy tắc thiết kế |
|---|---|---|
| DU TOAN | 3 mẫu, 48 vị trí, 2 vị trí bị tách run | DT01 phiếu, DT02 tờ trình, DT03 quyết định. Phụ lục là tài nguyên có phiên bản |
| KHLCNT | 3 mẫu, 66 vị trí, 3 tách run | KH01 phiếu, KH02 tờ trình, KH03 quyết định. Bổ sung tham chiếu nguồn và chỗ gắn báo cáo |
| CHI DINH THAU/HOPDONG | 5 mẫu, 113 vị trí, 48 tách run | HD01 thư mời, HD02 biên bản thương thảo, HD03 tờ trình kết quả, HD04 quyết định, HD05 hợp đồng |
| THANHTOAN/GoiThauTuVan | 4 mẫu, 108 vị trí, 22 tách run | TV01 bàn giao, TV02 nghiệm thu, TV03 bảng giá trị, TV04 nghiệm thu và thanh lý. Xác nhận TV03 có đúng bản 08A được dùng |
| Tổng | 15 tệp, 53 tên nguyên văn, 335 lần xuất hiện. 75 trong bảng và 75 qua nhiều run là hai phép đếm độc lập | Quét cả đoạn và bảng, gắn được theo vị trí. Không có HoVaTen trong 15 tệp, dùng biến này để thử khả năng mở rộng |

**Rủi ro nội dung cần xử lý trước phát hành**

- KH02 mở đầu phần thân bằng bảng, sau đó tới mục giải trình. Có chữ “04 gói thầu”, nội dung chỉ định rút gọn và trọn gói. Kiểm tra đây là phần ghép hay toàn văn. Không dùng nguyên trạng để in kế hoạch hỗn hợp. KH03 có chỗ `{{NgayBanHanh}}của` thiếu khoảng trắng.
- HD04 có hai dòng giá khác nghĩa và nguồn vốn cố định năm 2026. HD05 và một số biên bản có người ký, số ủy quyền và hậu tố số hợp đồng viết sẵn. Soát trước khi tái dùng.
- TV01 ghi 04 bản, bên A 03 và bên B 0. TV03 ghi sẵn năm 2026, thuế 8%, số lượng 1 và lũy kế 0. TV04 dùng chung biến cho giá trị hợp đồng, quyết toán và còn phải trả. Gắn cờ, giao nghiệp vụ sửa bản nháp. Không tự sửa tài liệu nguồn hay suy ra quy định thuế.
- Cùng một ngày có nơi đi sau từ “ngày”, nơi cần in đủ “ngày … tháng … năm …”. Cấu hình định dạng tại vị trí, lưu giá trị ngày độc lập văn bản hiển thị.

## 3. Phạm vi cấu hình và kiến trúc

| Admin tự thay đổi được | Cần lập trình khi có khả năng mới |
|---|---|
| Tạo loại hồ sơ, đổi mẫu, thêm trường nhập, chọn nguồn được cấp phép, đặt quy tắc hiển thị, vị trí lặp, bắt buộc, biểu thức tính trong danh sách hỗ trợ | Thêm bộ kết nối ngoài, kiểu điều khiển mới, hàm mới, tích hợp ký số hoặc ghép định dạng mới |
| Đổi thứ tự, nhánh, bước, thành phần bộ, người xử lý, điều kiện và chính sách duyệt trong quyền được giao | Thay đổi ràng buộc dữ liệu lõi hoặc cơ chế phân quyền, thêm loại tác vụ có hiệu ứng mới |

Tách bốn trách nhiệm trong cùng ứng dụng. **Quản trị cấu hình** lưu nháp và phát hành. **Dịch vụ dữ liệu** đọc qua các bộ kết nối nghiệp vụ được phép. **Bộ thực thi** quyết định bước, quyền và điều kiện giao dịch. **Bộ tạo tài liệu** xử lý tệp ở tiến trình cách ly, trả kết quả về kho và bộ duyệt. Dùng hàng đợi hiện có nếu phù hợp. Chưa cần thay nền tảng hay tách thành nhiều dịch vụ triển khai riêng.

### Màn hình đề xuất tại Quản lý hệ thống

1. **Mẫu Word** — tìm theo mã, nhóm, trạng thái, phiên bản và luồng đang dùng. Tải tệp, quét biến, xem vị trí, so sánh bản, tải mẫu và thử kết xuất.
2. **Trường dữ liệu** — mã ổn định, nhãn, kiểu, phạm vi, nguồn, kiểm tra, định dạng, giá trị mẫu giả, quyền đọc và sửa. Hiển thị các mẫu và bước bị ảnh hưởng.
3. **Quy trình** — cây bước sắp xếp được và sơ đồ nhánh đọc từ cùng một cấu hình. Chọn bước để đặt điều kiện, tác vụ, vai trò, biểu mẫu, tệp và đường hoàn trả. Cho nhân bản luồng hoặc nhóm bước. Lưu nháp khi còn lỗi cấu hình.
4. **Kiểm thử và phát hành** — chọn bộ dữ liệu giả, xem nhánh chạy, người nhận, biến còn thiếu, DOCX và bản so sánh với cấu hình đang áp dụng. Ghi người phát hành, lý do, thời điểm và phạm vi. Có chức năng kích hoạt lại bản cũ cho hồ sơ mới.

Giữ các đường dẫn nghiệp vụ. Thay danh sách bước cố định bằng dữ liệu trả về cho hồ sơ hiện tại. Người dùng thấy bước đang làm, bước bị khóa kèm lý do, nguồn giá trị, ghi chú, lịch sử và tác vụ được phép. “Thư viện văn bản” tiếp tục cấp căn cứ. “Kho văn bản” nhận tài liệu đầu ra và tệp đính kèm theo quyền.

## 4. Mô hình dữ liệu logic

Tên có thể đổi theo quy ước repository. Ưu tiên mở rộng thực thể sẵn có nếu chúng đã bảo đảm các bất biến tương ứng.

| Thực thể | Dữ liệu chính và ràng buộc |
|---|---|
| template, template_version | Mã duy nhất theo tổ chức. Phiên bản có số, khóa tệp riêng, SHA-256, trạng thái quét, kết quả phân tích, phiên bản parser, tác giả. Unique(template_id, version) |
| field_definition_version | Khóa logic, kiểu, đường dẫn nguồn cho phép, validation, định dạng, phân loại dữ liệu, nhãn. Chốt định nghĩa theo bản phát hành |
| binding | template_version_id, occurrence_id hoặc tên mặc định, scope, field_id, formatter, repeat_region, alias. Không chồng hai quy tắc cùng độ ưu tiên |
| workflow_version | Mã, số phiên bản, đồ thị bước, điều kiện có kiểu, thành phần bộ, nguồn, chính sách duyệt, schemaVersion. Nội dung bất biến sau phát hành |
| release, active_release | Chốt workflow_version, phiên bản mẫu, trường, bảng ánh xạ, nhánh con và cấu hình bộ kết xuất. Một bản hiệu lực cho mỗi phạm vi tại một thời điểm |
| case_instance | workspace_id, project_id hoặc bid_id, release_id, parent_id, scope_type, scope_id, status, lock_version. Phân biệt legacy và dynamic |
| step_instance, assignment | Lần chạy, mã bước, số vòng, người/nhóm nhận, trạng thái, hạn, nguyên nhân bỏ qua. Mỗi tác vụ chỉ hoàn tất một lần |
| selection_attempt, contract_ref, payment_cycle | Khóa gói nguồn + số lần lựa chọn, ID hợp đồng + số đợt. Chỉ một lần đang hoạt động trên một gói theo chính sách mặc định |
| data_revision | Giá trị có kiểu, nguồn và phiên bản nguồn, ID dòng ổn định, trường đã ghi đè, người sửa và lý do. Lưu tiền bằng số nguyên đồng, số lượng bằng decimal |
| document_revision, artifact | Theo tài liệu logic, phiên bản mẫu, data_revision, tệp, hash, bộ kết xuất, trạng thái, phiên bản trước. Đính kèm và tham chiếu là loại riêng |
| bundle_revision, bundle_item | Danh sách có thứ tự của chính xác các document_revision hoặc bản nguồn, required, hash, chủ thể và phiên bản bộ |
| approval_round, action_event | Người gửi, người được giao, người thao tác, từ/đến, bundle_revision, ghi chú, thời điểm, event_id, quan hệ vòng trước. Chỉ ghi nối tiếp |
| legacy_link, outbox, command_log | Liên kết ID cũ duy nhất theo loại và phạm vi. Gửi tác vụ nền sau commit. Khóa chống xử lý lặp và hash yêu cầu |

**Không tạo một bảng cho mỗi Word.** Giữ khóa dự án, gói, quyết định, hợp đồng và quan hệ cần truy vấn ở mô hình nghiệp vụ. Dùng JSON có schema cho dữ liệu mở rộng. Lập chỉ mục theo không gian, dự án, trạng thái, người nhận, ID nguồn và số văn bản. Chỉ lập chỉ mục nội dung được phép tìm.

**Bốn lớp phiên bản** — Cấu hình phát hành ghim các mẫu và quy trình. Mỗi tài liệu có lịch sử riêng. Mỗi lần ghép hay thay đổi bộ tạo một bản bộ mới. Mỗi lần trình tạo vòng xử lý liên kết đúng bản bộ. Khi chỉ sửa phiếu v6, tạo phiếu v7, giữ tham chiếu các v3 không bị ảnh hưởng. Nếu trường chung đổi, đánh dấu mọi tài liệu phụ thuộc cần kết xuất lại. Cấm duyệt khi còn bản cũ chưa cập nhật.

## 5. Hợp đồng của bộ mẫu Word

### Nhận và phân tích

- Nhận DOCX. Kiểm tra loại thực, cấu trúc gói, giới hạn dung lượng trước và sau giải nén, số tệp, đường dẫn, phần XML, thời gian và bộ nhớ. Từ chối gói mã hóa, macro, thực thể ngoài, nội dung thực thi hoặc quan hệ ngoài không cho phép. Quét mã độc trước khi cho xem. Cách ly tệp lỗi, không công khai đường dẫn. Bộ chuyển đổi không có mạng và không chạy macro.
- Phân tích thân, bảng lồng, đầu và chân trang. Với hộp chữ, chú thích, trường tự động và sửa đổi theo dõi, báo rõ vị trí nếu chưa hỗ trợ. Không lờ biến trong vùng chưa hỗ trợ. Không nối qua đoạn, ô, ngắt dòng hay mã trường. Bản đầu yêu cầu chấp nhận hoặc bỏ thay đổi theo dõi trước khi tải.
- Tên mới theo `[A-Za-z][A-Za-z0-9_]{0,79}` giữa hai cặp ngoặc. Chế độ nhập mẫu cũ giữ nguyên tên, cho khai báo alias tường minh. So trùng sau chuẩn hóa Unicode và cảnh báo khác hoa thường. Không xóa khoảng trắng bên trong một cách hàng loạt. Không chạy biểu thức trong Word.
- Lưu vị trí theo hash tệp, part, đoạn, tọa độ bảng, chỉ số ký tự và số lần. Đổi file phải quét lại. Gợi ý khớp theo tên và ngữ cảnh, bắt buộc xác nhận lại chỗ mơ hồ hoặc vùng lặp đã dịch. Không dùng số đoạn của v1 cho v2.

### Kết xuất không làm mất định dạng

1. Duyệt từng vùng văn bản hợp lệ. Ghép các nút `w:t` của cùng đoạn về chuỗi logic và lưu ánh xạ ký tự tới nút cùng offset. Một run là đoạn chữ Word lưu cùng định dạng.
2. Tìm token kể cả khi ngoặc và tên ở các run khác nhau. Báo lỗi ngoặc thiếu, tên trống, tên chưa gắn hoặc vùng lặp sai. Giải quyết theo vị trí cụ thể trước, tên trong phạm vi sau. Nếu chưa duy nhất thì dừng.
3. Nhân bản hàng hoặc đoạn mẫu theo ID dòng ổn định trước khi thay giá trị. Lặp đúng vùng, giữ tiêu đề, ô gộp và tổng ở ngoài. Chặn vùng cắt qua ô gộp dọc chưa hỗ trợ. Đánh lại số thứ tự và ID nội bộ cần duy nhất.
4. Thay từ phải sang trái trên offset gốc. Giữ tiền tố, hậu tố và kiểu của ký tự đầu biến. Xóa đúng phần token ở các nút còn lại. Dùng API XML cho ký tự đặc biệt, khoảng trắng và xuống dòng. Không phân tích lại giá trị do người dùng nhập như mã mẫu.
5. Kiểm tra đủ vị trí đã giải quyết, tệp mở lại hợp lệ và dữ liệu đầu vào còn đúng revision. Lưu bản kết xuất, hash và cấu hình. Preview tạm có dấu nháp. Khi duyệt và tải lại dùng cùng artifact đã chốt, không dựng lại từ mẫu mới.

**Thử cục bộ đã làm** — Dùng giá trị giả tiếng Việt chứa dấu & và ngoặc nhọn góc để thay theo offset trong XML thân của 15 mẫu. Đọc lại XML và đối chiếu văn bản từng đoạn, khớp 335/335 vị trí. Đây là thử nghiệm chuỗi và XML. Cần thử bố cục Word/PDF, ghép phụ lục, dòng lặp và tích hợp thật trong PLAN.

### Nguồn và quy tắc dữ liệu

Nguồn cho phép gồm nhập tay, dự án, người dùng/đơn vị, căn cứ, bản đã duyệt, dòng gói, kết quả, hợp đồng, sản phẩm, đợt thanh toán, đính kèm và hàm tính đã đăng ký. Không cho nhập SQL, JavaScript, đường dẫn hệ thống hoặc URL tùy ý. Đồ thị trường tính phải không có chu trình. Phân biệt giá trị 0, chuỗi rỗng và chưa có dữ liệu.

Giá trị đã duyệt là ảnh chụp chỉ đọc. Cập nhật danh mục không làm đổi hồ sơ cũ. Đồng bộ lại ở bản nháp cần xem khác biệt, ghi lý do, tạo revision và kiểm tra lại tài liệu liên quan. Không biến người đăng nhập hiện tại thành người soạn khi duyệt hay tải lại.

**Phụ lục khái toán** — DT02 và DT03 cùng có `{{FileKhaiToanDinhKem}}`. Lưu ID phiên bản tệp. Cấu hình chế độ ghép có hỗ trợ hoặc đính kèm riêng đã được nghiệp vụ chấp thuận. Nếu yêu cầu ghép mà chưa có bộ xử lý đúng loại, chặn phát hành hoặc trình. Không in đường dẫn tệp. Kiểm thử ngắt trang, khổ giấy, header/footer, hình và đánh số. Không tự thay tệp đính kèm bằng tên file.

## 6. Quy trình và điều kiện chuyển bước

**Đơn vị chạy** — Dự án có nhiều bộ dự toán. Một quyết định dự toán đã duyệt cấp dữ liệu cho kế hoạch. Từng gói trong quyết định KHLCNT có ID riêng và có thể có nhiều lần lựa chọn kế tiếp. Hợp đồng liên kết kết quả hợp lệ. Hồ sơ thanh toán theo hợp đồng và đợt. Không định tuyến bằng tên gói hoặc chuỗi số hợp đồng. Không bắt gói 1 phải xong mới cho làm gói 2 nếu không có ràng buộc được cấu hình.

```mermaid
flowchart TD
    A["Dự án chủ đầu tư"] --> B{"Giá trị dự án"}
    B -->|Dưới 100 triệu| C["Tờ trình và quyết định rút gọn"]
    C --> D["Hợp đồng rút gọn"]
    D --> E["Thanh toán rút gọn"]
    B -->|Từ 100 triệu| F["Dự toán và quyết định"]
    F --> G["KHLCNT được duyệt"]
    G --> H["Mỗi gói mở một luồng riêng"]
    H --> I{"Hình thức đã duyệt"}
    I --> J["Chỉ định thầu"]
    I --> K["Chào hàng cạnh tranh"]
    I --> L["Đấu thầu rộng rãi"]
    J --> M["Kết quả hợp lệ và hợp đồng đã ký"]
    K --> M
    L --> M
    M --> N["Thanh toán theo loại gói"]
```

Sơ đồ trên thể hiện chính sách giá trị trong draw.io. Khi áp dụng cho sách phải ghép điều kiện Đặt sách của ứng dụng. Chưa bật nhánh rút gọn mặc định. Mốc 100 triệu là quy tắc nội bộ trong tài liệu nguồn, không phải kết luận pháp lý. Dùng `project.routingAmountVnd` đã xác nhận, không tự lấy từng giá gói hoặc giá trúng. Nếu chưa có giá trị đáng tin ở lúc khởi tạo, để trạng thái chờ phân loại. Không tự chọn nhánh. Khi giá trị thay đổi qua ngưỡng, yêu cầu lập lại quyết định phân luồng có dấu vết.

### Cấu trúc thiết kế

Mỗi bước có mã ổn định, loại, phạm vi, tên, vai trò, nguồn giao việc, trường được đọc/sửa, mẫu hoặc tệp, đầu vào bắt buộc, điều kiện hoàn tất, hành động và đích. Hỗ trợ bước biểu mẫu, tạo Word, tham chiếu, tải minh chứng, xác nhận thủ công, duyệt bộ, rẽ nhánh, chạy cho từng phần tử, kết thúc. Một bước có thể tạo nhiều tài liệu, một bộ duyệt có thể chứa tài liệu từ nhiều bước.

Điều kiện là cây dữ liệu có kiểu với `all/any/not/eq/in/lt/gte/exists`. Dùng giá trị máy chủ. Khi phát hành, kiểm tra một điểm đầu, có đường kết thúc, không có bước mồ côi, cạnh thiếu đích hay điều kiện mâu thuẫn. Ngoại lệ quay lại chỉ qua hành động sửa có ghi vòng. Nếu không đủ dữ liệu hoặc nhiều nhánh đồng thời đúng, dừng và hiển thị lỗi. Không tự đi theo nhánh đầu tiên. Lưu phiên bản quy tắc, giá trị đối chiếu và lý do bỏ qua.

### Danh mục luồng khởi tạo theo nguồn

| Mã đề xuất | Các bước và điều kiện |
|---|---|
| BOOK | GDN In → PCDI → quyết định đặt sách. Chỉ mở dự toán sách khi đủ đầu ra hợp lệ. Chuyển nguồn sang dự toán rồi KHLCNT. Giữ luồng cũ khi chưa có mẫu tương ứng |
| SHORT | Tờ trình → quyết định → hợp đồng → hồ sơ thanh toán. Sơ đồ có một trang thanh toán dưới 100 triệu lặp danh mục đầy đủ nhưng ghi chú cho phép rút gọn. Chờ duyệt danh sách bắt buộc riêng |
| A-DT | DT01 tạo danh sách gói → DT02 bổ sung dự toán, căn cứ, giá và phụ lục → DT03 kế thừa tờ trình hoàn thành → duyệt bộ. Hoàn thành soạn khác với phê duyệt cuối |
| A-KH | Tham chiếu bản DT03 đã duyệt → KH01 người soạn và thủ trưởng → KH02 chi tiết từng gói → báo cáo thẩm định theo cấu hình → KH03 quyết định → duyệt bộ. Không tự suy ra bước 2.2 bắt buộc từ đánh số draw.io |
| B-D theo sơ đồ | D01 dự thảo hợp đồng → D02 ghi đã gửi kèm thời điểm → D03 công văn đồng ý đính kèm → D04 tờ trình kết quả → D05 quyết định kết quả → D06 hợp đồng. Không tự gửi ra ngoài |
| B-D theo bộ Word | HD01 mời → HD02 thương thảo → HD03 trình kết quả → HD04 quyết định → HD05 hợp đồng. Giữ dạng nháp riêng. HD03 cần ngày biên bản thương thảo nên không gán vào D04 khi thiếu nguồn này |
| B-C | Theo bảng chi tiết bên dưới. CHCT và ĐTRR dùng chung cấu trúc, tách điều kiện, phiên bản và từng lần lựa chọn |
| C-TV | TV01 bàn giao → TV02 nghiệm thu → TV03 bảng giá trị → TV04 nghiệm thu và thanh lý. Chỉ khởi tạo khi hợp đồng đúng trạng thái và loại gói phù hợp |
| C-PTV | Bàn giao dịch vụ → nghiệm thu dịch vụ → đính kèm vận hành thử → 08A → thanh lý |
| C-TK | Tiến độ cung cấp → kiểm tra điều kiện → năng lực → vật tư → nghiệm thu cài đặt → vận hành thử → đào tạo nếu có → nghiệm thu tổng thể → nhật ký triển khai → nhật ký giám sát → 08A → thanh lý. Cho ghi nhật ký trong khi thực hiện, chỉ tập hợp ở cuối |
| BID | Thông tin gói và HSMT → HSDT đính kèm → tờ trình xin ý kiến → quyết định duyệt HSDT → bằng chứng đã nộp → kết quả → hợp đồng khi trúng. Trả sửa về HSDT hoặc tờ trình. Trượt kết thúc 6/7, không mở hợp đồng |

**Chi tiết B-C theo trang 03**

| Mã | Thành phần | Điều kiện |
|---|---|---|
| C01–02 | Thông tin tổ chuyên gia, tổ thẩm định và sản phẩm HSMT | Tệp theo từng thành phần |
| C03–05 | Tờ trình HSMT, báo cáo thẩm định HSMT, quyết định HSMT | CHCT bỏ C04 theo chú thích. ĐTRR áp dụng C04 thì cần báo cáo đạt, bỏ phải ghi lý do |
| C06 | Bằng chứng đăng tải HSMT | PDF. Trước C07 lưu mã TBMT, giờ đóng/mở và biên bản mở thầu khi áp dụng |
| C07–08 | Báo cáo đánh giá HSDT, biên bản đối chiếu | Tệp đính kèm |
| C09–11 | Tờ trình kết quả, báo cáo thẩm định kết quả, quyết định lựa chọn | CHCT bỏ C10 theo chú thích. ĐTRR kiểm tra yêu cầu C10 theo bản phát hành |
| C12–13 | Bằng chứng công khai kết quả, hợp đồng | Chỉ mở khi kết quả hợp lệ. Không tự đăng lên hệ thống khác |

Trường hợp hủy, không có nhà thầu hoặc không đạt phải có lý do và quyền. Cho trả sửa hoặc đóng lần chọn. Lần mới cần quyết định cho phép, ID mới và liên kết lần trước. Không tạo hợp đồng từ lần thất bại. Không tự coi gói “thiết bị” là “triển khai” nếu chưa có ánh xạ loại gói.

## 7. Phê duyệt, phân quyền và nhất quán

### Máy trạng thái đề xuất cho một bộ

| Trạng thái đầu | Hành động | Điều kiện và kết quả |
|---|---|---|
| Nháp hoặc cần sửa | SUBMIT / RESUBMIT | Đủ thành phần đúng phiên bản, tạo vòng mới. Đến thẩm định hoặc duyệt cuối theo chính sách đã chốt |
| Chờ thẩm định | UPDATE_FORM | Chỉ trường được giao. Tạo revision, tính lại phụ thuộc và lưu khác biệt. Trường trọng yếu phải trả người lập nếu chính sách yêu cầu |
| Chờ thẩm định | FORWARD | Người đang nhận xác nhận bộ mới nhất hợp lệ, chuyển người duyệt cuối |
| Chờ duyệt cuối | REJECT | Bắt buộc lý do. Trả về thẩm định nếu có trung gian, nếu trực tiếp thì về người lập. Giữ kết quả từ chối của vòng này |
| Chờ thẩm định hoặc được trả về thẩm định | RETURN | Trả người lập kèm lý do. Nếu cho sửa tại thẩm định, cần vòng chuyển lại theo chính sách |
| Đang chờ xử lý | RECALL | Người có quyền thu hồi theo chính sách, kể cả sau chuyển tiếp nếu cho phép. Hủy việc đang mở, bản cũ chỉ đọc |
| Chờ duyệt cuối | FINAL_APPROVE | Kiểm tra người nhận, quyền, phiên bản bộ và hash. Đóng vòng, khóa bộ, phát sự kiện mở bước kế |
| Đã duyệt | Điều chỉnh | Tạo hồ sơ điều chỉnh liên kết bản gốc nếu được phép. Không sửa bản đã chốt |

Quy tắc giao việc dựa trên vai trò động đang hiệu lực, người quản lý, nhóm dự án hoặc người được chỉ định trong tập người hợp lệ. Không có người hợp lệ thì báo lỗi và cho điều phối lại có nhật ký. Lưu người nhận thực tế khi giao, kiểm tra lại quyền khi thao tác. Mặc định không cho tự duyệt hồ sơ mình lập. Quyền cấu hình không mặc nhiên cấp quyền phê duyệt. Việc duyệt nghiệp vụ không tự tạo chữ ký số.

| Phạm vi | Quyền đề xuất để ánh xạ sang quyền có sẵn |
|---|---|
| Quản trị | template.manage, workflow.design, release.publish, release.rollback. Có thể tách người soạn cấu hình và người phát hành |
| Lập hồ sơ | case.create, field.edit theo bước, submit, recall, resubmit, tải theo phạm vi |
| Thẩm định | review.read, editAllowedFields, forward, return theo phân công |
| Duyệt cuối | bundle.read, reject, finalApprove theo phân công |
| Nhà thầu | bid.manage, bid.contract.read trong không gian được cấp. Đổi giao diện không tự thêm quyền |

Máy chủ lấy danh tính từ phiên. Quyền thực tế là giao của quyền hệ thống, không gian, đối tượng, phân công, bước, trường và hành động. Áp dụng cùng kiểm tra cho tìm kiếm, số đếm, preview, download, file tạm và lịch sử. Mặc định từ chối khi thiếu căn cứ cấp quyền. Ẩn dữ liệu nhạy cảm trong log, mẫu thử và kết quả tìm kiếm.

### Giao dịch chuyển bước

1. Kiểm tra phiên và phạm vi. Tìm yêu cầu trùng theo người, tài nguyên và Idempotency-Key. Cùng khóa khác nội dung trả 409. Cùng nội dung trả kết quả trước nếu còn quyền xem.
2. Khóa hồ sơ hoặc dùng kiểm soát phiên bản lạc quan. Kiểm tra lại revision, người nhận, trạng thái, điều kiện và tính đầy đủ của bộ. Thao tác thua khi duyệt và thu hồi đồng thời phải nhận 409, không ghi sự kiện thứ hai.
3. Trong cùng giao dịch lưu trạng thái, vòng, sự kiện, assignment và outbox. Tác vụ nền chống lặp bằng ID sự kiện. Khi kết xuất bất đồng bộ, dùng trạng thái PREPARING. Chỉ chuyển sang sẵn sàng khi đúng phiên bản, mọi tệp hợp lệ và còn quyền.
4. Nếu kết xuất lỗi, giữ bản trước, hiển thị lý do và cho chạy lại cùng đầu vào. Nếu bản mới hơn đã tồn tại, không đưa kết quả cũ lên làm bản hiện hành. Không ghi đè tệp và không gửi thông báo trùng.

## 8. API mục tiêu

Đường dẫn minh họa dưới tiền tố `/api/v2`. Sau khi đọc mã, giữ quy ước và lớp xác thực của hệ thống. Các lệnh thay đổi cần khóa chống lặp. Lệnh cập nhật cần `If-Match` hoặc expectedRevision tương đương.

| Phương thức và đường dẫn | Đầu vào → kết quả |
|---|---|
| POST /admin/templates/{id}/versions | multipart DOCX → 202, versionId, scanJobId |
| GET /admin/template-versions/{id}/analysis | trạng thái, SHA-256, vị trí, lỗi, vùng lặp gợi ý |
| PUT /admin/template-versions/{id}/bindings | fieldRef, scope, formatter, alias, repeat → lỗi theo vị trí hoặc bản nháp mới |
| POST /admin/template-versions/{id}/preview | fixtureId, dữ liệu giả → jobId và tệp tạm có hạn |
| POST /admin/workflows và PUT /admin/workflows/{id}/draft | mã, đồ thị, chính sách → draftId, revision |
| POST /admin/workflows/{id}/validate và /simulate | bản nháp, bộ dữ liệu → lỗi, đường đi, tác vụ, giải thích nhánh. Không tạo hồ sơ |
| POST /admin/releases và POST /admin/releases/{id}/activate | bản nháp đã kiểm tra, phạm vi, lý do → bản bất biến và con trỏ hiệu lực. Dùng activate cho bản cũ khi quay lui |
| POST /cases | workspace, loại, ID nguồn → máy chủ chọn bản phát hành, trả caseId và revision |
| GET /cases/{id}/current | bước, schema trường, giá trị theo quyền, lý do khóa, hành động, revision |
| PATCH /cases/{id}/data | sửa theo fieldId và rowId → giá trị tính lại, danh sách tài liệu cần dựng lại |
| POST /cases/{id}/render và GET /jobs/{id} | revision, stepKey → trạng thái, lỗi, artifactId theo quyền |
| POST /cases/{id}/actions | action, stepKey, bundleRevisionId, note, recipientId nếu cho chọn → trạng thái và revision mới |
| GET /cases/{id}/history và GET /artifacts/{id}/download | sự kiện theo quyền và đúng tệp đã lưu |

Ví dụ lệnh chuyển thẩm định sang duyệt cuối trên hồ sơ minh họa

```http
POST /api/v2/cases/DEMO-01/actions
If-Match: "17"
Idempotency-Key: demo-01-forward-r17
Content-Type: application/json

{"action":"FORWARD","stepKey":"REVIEW","bundleRevisionId":"B16","note":"Đã đối chiếu ba gói và phụ lục."}
```

Trả 200 kèm `{"revision":18,"state":"PENDING_FINAL","bundleRevisionId":"B16"}` khi thành công. Trả 403 nếu thiếu quyền, 404 nếu tài nguyên không thuộc phạm vi được biết, 409 nếu dữ liệu cũ, 422 nếu điều kiện nghiệp vụ sai. Lỗi có `code, message, stepKey, fieldKey, occurrenceId, correlationId` khi phù hợp. Không trả stack trace. Ví dụ `BINDING_AMBIGUOUS` nêu HD04-016 và đề nghị chọn trường giá trúng.

## 9. Hồ sơ nguồn và tài liệu kỹ thuật

Các chính sách theo sơ đồ là đầu vào nghiệp vụ cần chủ quy trình duyệt trước khi áp dụng. Tài liệu này không thẩm định quy định đấu thầu. Đối chiếu kỹ thuật tại [Microsoft Learn về WordprocessingML](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document), [OWASP về tải tệp](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html), [kiểm tra quyền](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) và [xử lý XML](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html).
