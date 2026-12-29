# Hướng dẫn cấu hình và tích hợp

[Bản đối chiếu 6 trang Draw.io và 15 mẫu Word](DOI-CHIEU.md) · [Tra cứu 62 dòng theo bước](kiem-ke/Doi-chieu-Drawio-Drive.csv)

Đây là cách sử dụng **sau khi triển khai** các màn hình trong [Spec.md](Spec.md). Trên hệ thống đã khảo sát, “Thư viện văn bản” cung cấp căn cứ pháp lý. Tạo mục “Mẫu Word” riêng để quản trị tệp và “Quy trình” để gắn tệp vào các bước.

## 1. Đi từ một biến Word tới một trường trên màn hình

1. Trên bản sao DOCX, nhập `Người lập hồ sơ: {{HoVaTen}}`. Có thể lặp lại biến tại ô ký tên. Lưu dạng DOCX, xử lý hết thay đổi theo dõi. Dùng tên mới không dấu, không khoảng trắng, không dấu chấm.
2. Mở **Quản lý hệ thống → Mẫu Word → Thêm mẫu**. Đặt mã thử `PHIEU_DEMO`, chọn không gian Chủ đầu tư, tải file. Khi quét xong, danh sách phải báo một tên biến và hai vị trí nếu đã nhập hai lần.
3. Chọn biến, đặt nhãn “Họ và tên người lập”. Chọn một trong hai chế độ dưới đây. Xem trước cả hai vị trí và lưu nháp.

| Mục đích | Cấu hình |
|---|---|
| Người lập chính là người được ghi tên | Nguồn “Người lập hồ sơ → Họ tên”, chốt khi lập, chỉ đọc. Người thẩm định mở lại vẫn thấy tên người lập |
| Lập hộ một người khác | Nguồn “Nhập tay”, kiểu chữ, bắt buộc, người lập được sửa ở bước soạn và sửa lại. Nếu có danh bạ, ưu tiên chọn ID rồi lưu tên hiển thị |

4. Nếu hai vị trí có nghĩa khác nhau, đổi một chỗ thành `{{NguoiKy}}` và gắn riêng. Với mẫu cũ chưa sửa được, dùng ánh xạ theo vị trí đã xác nhận. Không suy đoán từ nhãn trùng.
5. Chọn **Xem thử**, nhập “Nguyễn Thị Ánh & Đỗ An” bằng dữ liệu giả. Kiểm tra dấu, căn giữa, xuống dòng và cả hai vị trí. Bỏ trống trường bắt buộc phải thấy lỗi ngay tại trường.
6. Mở **Quy trình → Nhân bản thành nháp**, chọn bước soạn, gắn phiên bản mẫu và trường vừa tạo. Đặt điều kiện hoàn tất, người nhận và đích khi trả. Chạy mô phỏng, kiểm tra lại bộ duyệt rồi phát hành cho phạm vi thử. Chỉ tải mẫu lên chưa làm thay đổi hồ sơ.

Ví dụ khai báo trường dùng nguồn nội bộ. Tên khóa dưới đây là quy ước đề xuất.

```json
{
  "key": "HoVaTen",
  "label": "Họ và tên người lập",
  "type": "text",
  "required": true,
  "source": {"kind": "snapshot", "ref": "dossier.authorName", "when": "CREATE"},
  "editableAt": [],
  "format": "plainText"
}
```

## 2. Dựng thử trọn bộ dự toán thiết bị

Dùng [cấu hình mẫu](vi-du/du-toan-thiet-bi.json) cùng [dữ liệu giả](vi-du/du-lieu-thu.json). Hai tệp là ví dụ cho đội phát triển, chưa phải định dạng import của ứng dụng cũ. Mã vai trò là bí danh, cần ánh xạ sang ID hiện hành. `DEMO-ANNEX-V1` phải được thay bằng tệp thử hợp lệ khi kiểm thử ghép. `document` là phần tử tương ứng trong `documents`, `row` là dòng đang lặp.

### Chuẩn bị mẫu

Vào [danh sách tệp](kiem-ke/15-mau.csv) và dùng cột liên kết của DT01–DT03. Chỉ tải bản sao vào môi trường thử. Lưu nguyên bản kèm mã băm và ghi rõ bản nào sẽ dùng. Nếu mã băm thay đổi, quét lại vị trí thay vì sử dụng tọa độ cũ.

| Bước | Admin cấu hình | Người lập nhìn thấy |
|---|---|---|
| SLIP · DT01 | `TenDuAn` từ dự án. Tạo danh sách `packages[]` với ID dòng và tên. `TenCacGoiThau` ghép các tên theo thứ tự | Chọn dự án, nhập một hoặc nhiều tên gói, không phải gõ lại tên dự án |
| PROPOSAL · DT02 | Thêm giá, ghi chú từng gói, năm, nguồn vốn, thuyết minh, mục tiêu, ngày, căn cứ, khái toán. Số tờ trình là metadata nếu mẫu không có token | Chỉnh giá trong bảng. Tổng tiền và các đoạn chi phí cập nhật đồng thời |
| DECISION · DT03 | Yêu cầu DT02 hoàn thành. Số, ngày quyết định riêng. Kế thừa tên dự án, gói, căn cứ và cùng bản khái toán | Xem lại nội dung, bổ sung số và ngày, xem trước cả bộ |
| REVIEW → FINAL | Gán thẩm định, duyệt cuối. Cấu hình thu hồi, trả, từ chối và gửi lại. Người thu hồi là người có quyền trên bộ, không đồng nhất với người đang giữ tác vụ | Mỗi vai trò thấy đúng việc và nút được phép |
| DONE | Khóa bản đã duyệt và tạo tham chiếu nguồn KHLCNT | Tra cứu kho, mở kế hoạch từ đúng quyết định |

### Đánh dấu vùng lặp

- Trên DT02 chọn dòng thứ hai của bảng thứ hai, gắn `packages`. Đặt ô đầu là STT tự tăng. Ba ô còn lại lần lượt lấy tên, giá và ghi chú theo dòng. Giữ dòng tổng ở ngoài.
- Trong phần đề xuất của DT02, chọn toàn bộ đoạn có “Chi phí” chứa vị trí `DT02-018` và lặp chính danh sách trên. Nếu chỉ lặp bảng thì phần diễn giải có thể thiếu hai gói.
- Với ba gói giả, bảng phải có ba dòng dữ liệu và ba đoạn chi phí. Tổng 120.000.000 + 230.000.000 + 550.000.000 = **900.000.000 đồng**. Bỏ gói thứ hai còn 670.000.000 đồng. Hoàn tác và đổi thứ tự để kiểm tra mỗi giá vẫn đi cùng đúng ID.
- Khi chuyển sang KHLCNT, lấy bản đã duyệt. Tại KH02 kiểm tra bảng 1 hàng 3, KH03 bảng 3 hàng 3. KH02 bảng 4 có hai hàng `TaiLieu` mẫu. Chuẩn hóa thành một hàng lặp hoặc khai báo thay cả hai hàng bằng một vùng trước khi nhân bản. Thử 0, 1 và 3 tài liệu.
- TV01 và TV02 có hàng sản phẩm ở bảng 1 hàng 2. Lặp tên, đơn vị, số lượng và hình thức theo sản phẩm. Hãy xác định cách hiển thị khi tên sản phẩm còn xuất hiện ngoài bảng.

### Gắn luồng duyệt

1. Tạo nhánh có thẩm định theo JSON. Cấu hình người lập gửi bộ, thẩm định chuyển tiếp, duyệt cuối từ chối về thẩm định, thẩm định trả lại người lập. Gửi lại tạo vòng mới. Thử thêm tình huống người lập thu hồi sau chuyển tiếp.
2. Nhân bản thành nhánh trực tiếp nếu nghiệp vụ cho phép. Đổi đích SUBMIT và RESUBMIT sang FINAL, REJECT về FIX, bỏ REVIEW và quy tắc buộc RETURN sau REJECT. Xóa bước không tới được. Không cho người lập tự chọn bỏ qua khi chưa có chính sách.
3. Sau khi duyệt DT03, tạo hồ sơ kế hoạch từ ID quyết định. Gắn KH01–03, tham chiếu quyết định nguồn và báo cáo thẩm định nếu áp dụng. Từng gói nhận hình thức ở kế hoạch, không mặc định từ tên gói. Sau duyệt KH03, bộ dữ liệu thử cho ba phạm vi LCNT độc lập.
4. Để thử thêm một bước động, nhân bản bản đã phát hành, thêm bước tải minh chứng sau PROPOSAL, yêu cầu một PDF khi `estimate.needsEvidence = true`. Khai báo trường boolean trước, chỉ cho sửa ở PROPOSAL, bắt buộc chọn có/không. Nhánh có đi qua minh chứng, nhánh không đến DECISION. Gắn minh chứng vào bộ khi áp dụng. Hồ sơ mở trước thay đổi phải tiếp tục đúng phiên bản cũ.

## 3. Sửa các điểm dễ nhầm trong mẫu cũ

Mở [bảng biến](kiem-ke/53-bien.csv) để xem nguồn đề xuất, sau đó lọc [bảng vị trí](kiem-ke/335-vi-tri.csv) theo mã mẫu và tên nguyên văn. Chỉ số đoạn tính từ 1 trong từng phần XML, bao gồm đoạn trống. T/R/C là bảng, hàng, ô vật lý, có thể khác cột nhìn thấy khi gộp ô. ID lần xuất hiện chỉ có giá trị với đúng hash trong danh mục.

| Mẫu và tên gốc | Cách xử lý |
|---|---|
| TV01, TV02 · `{{DonViSanPham GoiThau}}` | Chấp nhận alias cũ cho `DonViSanPhamGoiThau` |
| TV01, TV02 · `{{HinhThucSanPham GoiThau}}` | Chấp nhận alias cũ cho `HinhThucSanPhamGoiThau` |
| KH03 · `{{ThoiGian LuaChonNhaThau}}` | Gắn `ThoiGianLuaChonNhaThau` sau khi xác nhận đơn vị và nghĩa so với KH02 |
| TV01–04 · `{{NgayBanHanhHopdong}}` | Gợi ý `NgayBanHanhHopDong`. Xác nhận ngày ký có phải ngày cần in |
| HD04-015 và HD04-016 | Ưu tiên đổi lần lượt thành `GiaDuThau` và `GiaTrungThau`. Thử hai giá khác nhau. Nếu giữ tệp, ánh xạ hai vị trí riêng |
| TV03-004, 012, 014, 015 | Lần lượt đối chiếu giá ký, tổng bảng, đề nghị kỳ này và thanh toán trực tiếp. Không nhập một giá cho mọi kỳ |
| TV04-039, 040, 041 | Tách giá hợp đồng, giá trị quyết toán và còn phải thanh toán |
| `SoVanBan`, `SoHieuVanBan`, `SoHopDong` | Phân biệt số, ký hiệu và chuỗi đầy đủ. Kiểm tra dấu gạch nối đơn hoặc đôi đã có trong Word |
| `GiaGoiThauBangChu` | Lấy đúng trường số theo vị trí. Kiểm tra mẫu đã có “đồng” hay “./.” trước khi định dạng |

## 4. Phát hành và xử lý sự cố

**Danh sách trước phát hành**

- [ ] Tất cả vị trí được gắn nguồn hoặc có quy tắc bỏ trống rõ ràng. Không còn dữ liệu cố định sai người, năm, thuế, số lượng hoặc phương thức.
- [ ] Đã mở DOCX kết quả và so với mẫu ở chế độ in. Kiểm tra bảng, trang cuối, khu vực ký và phụ lục. Có bản thử dài và nhiều dòng.
- [ ] Mọi nhánh có người nhận hợp lệ và đích xử lý khi trả. Mô phỏng không tạo thông báo thật. Có kết quả thử từ hai vai trò khác nhau.
- [ ] Chọn phạm vi, ngày hiệu lực, lý do, người phát hành và bản có thể quay lui. So sánh số hồ sơ mới chịu ảnh hưởng. Không chuyển hồ sơ đang chạy.
- [ ] Thử tạo mới, xử lý hồ sơ cũ, tìm trong kho và tải lại bản đã duyệt. Tắt thử nghiệm nếu quyền hoặc số liệu sai.

| Triệu chứng | Cách khoanh vùng |
|---|---|
| Thiếu biến dù nhìn thấy trong Word | Kiểm tra phần XML, run bị chia, ngoặc thiếu, alias, hộp chữ hoặc nội dung theo dõi sửa |
| Bảng đúng, đoạn dưới sai | Kiểm tra vòng lặp đoạn riêng và trường nào đang dùng ngữ cảnh dòng |
| Duyệt bị báo bản cũ | Mở bản mới nhất, so khác biệt rồi quyết định lại. Không gửi lại tự động với revision mới |
| Chưa mở KHLCNT hoặc thanh toán | Xem trạng thái duyệt của bản nguồn hoặc tình trạng ký của hợp đồng, ID liên kết và phạm vi quyền |
| Phát hành nhầm | Tạm dừng tạo mới theo phạm vi, kích hoạt lại bản tốt. Khoanh hồ sơ đã mở trên bản lỗi, lập phương án riêng theo PLAN |
| Xuất tệp lỗi | Xem mã lỗi theo job, kiểm tra phụ lục và nguồn. Sửa nguyên nhân, chạy lại đúng revision. Không thay bản đã duyệt |

## 5. Điểm tích hợp dành cho lập trình viên

Bắt đầu bằng cách lần theo một thao tác xuất DT02 hiện tại từ giao diện đến nơi đọc file, dữ liệu gói, ghép phụ lục, lưu kho và duyệt. Ghi lại hàm, bảng, route thật và test hiện có. Tạo các giao diện nội bộ tương đương `TemplateResolver`, `DataProvider`, `DocumentRenderer`, `WorkflowRunner`, `ApprovalAdapter` và `ArchiveAdapter`. Tên là gợi ý. Dùng triển khai cũ cho hồ sơ cũ. Chọn bộ thực thi một lần khi khởi tạo, không đọc cờ để chuyển bộ thực thi giữa vòng duyệt.

Ví dụ mã giả cho một lần mở hồ sơ

```text
authorize(actor, workspace, source, "create")
existing = findByBusinessKeyAndRequest(workspace, source, requestKey)
if existing exists then return authorizedView(existing)
release = resolveActiveRelease(workspace, caseType, verifiedScope, effectiveAt)
if scope is legacy then return createLegacyCase(source, requestKey)
if release is missing then stop("RELEASE_MISSING")
snapshot = captureAuthorizedSource(source, expectedSourceRevision)
route = evaluateExactlyOneBranch(release, snapshot)
commitCaseOnce(release.id, source.id, snapshot, route, requestKey)
```

Thử theo từng giai đoạn trong [PLAN.md](PLAN.md). Không đưa ảnh tài khoản vào repository, dữ liệu demo, log hay prompt giao việc.
