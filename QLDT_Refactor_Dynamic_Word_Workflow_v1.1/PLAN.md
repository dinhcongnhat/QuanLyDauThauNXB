# Kế hoạch chuyển đổi QLĐT theo từng phân hệ

[Bản đối chiếu 6 trang Draw.io và 15 mẫu Word](DOI-CHIEU.md) · [Tra cứu 62 dòng theo bước](kiem-ke/Doi-chieu-Drawio-Drive.csv)

**Mốc đầu tiên** — Admin tự thay ba mẫu dự toán thiết bị, tạo trường mới và chỉnh đường duyệt trên môi trường thử. Người lập chạy được một bộ ba gói từ phiếu đến quyết định, thẩm định trả bổ sung, duyệt cuối chốt bộ, kho lưu đúng bản, KHLCNT cũ vẫn nhận quyết định nguồn. Chỉ sau khi đạt mốc này mới mở rộng.

Đọc [đặc tả](Spec.md) và [hướng dẫn](GUIDE.md). Các giai đoạn dưới đây là thứ tự phụ thuộc. Chưa ước tính ngày công khi chưa biết codebase, mức tái sử dụng và bộ kiểm thử sẵn có.

## 1. Những quyết định cần chốt với chủ nghiệp vụ

| ID | Cần chốt | Xử lý khi chưa chốt |
|---|---|---|
| Q1 | Giá trị dự án nào làm căn cứ phân luồng, thời điểm chốt, áp dụng ra sao cho sách và khi điều chỉnh | Chỉ mô phỏng mốc 100 triệu. Giữ định tuyến hiện có cho luồng chưa duyệt |
| Q2 | Nhánh dưới 100 triệu cần chứng từ thanh toán nào trong hai trang draw.io | Không sao chép toàn bộ danh mục sang nhánh ngắn |
| Q3 | Chỉ định dùng thư mời và thương thảo, gửi dự thảo và công văn đồng ý, hay kết hợp theo trường hợp nào | Giữ hai nháp. Không dùng HD01–02 thay D01–03. Xác nhận nguồn ngày thương thảo của HD03 |
| Q4 | Khi nào được duyệt trực tiếp, ai được sửa và thu hồi, trường nào phải trình lại, báo cáo thẩm định nào bắt buộc | Giữ chính sách cũ, chưa cho tự bỏ bước. Dùng dữ liệu giả để thử từng đường |
| Q5 | KH02 là toàn văn hay phần ghép, xử lý “04 gói”, phương thức viết sẵn và các nội dung ký cố định ra sao | Chặn phát hành KH02 cho đến khi đối chiếu bản chuẩn |
| Q6 | Định dạng phụ lục chấp nhận, ghép vào DOCX hay xuất kèm, cách cấp số và hậu tố | Truy vết cách làm cũ, lấy bộ kết quả mẫu đã xác nhận |
| Q7 | Các nguồn giá, thanh toán nhiều kỳ, thuế, TV03 so với 08A, điều kiện coi hợp đồng đã ký | Không tự tính theo hằng số trong DOCX. Chưa mở nhánh thanh toán mới |
| Q8 | Mẫu còn thiếu cho sách, cạnh tranh, phi tư vấn, triển khai, nhà thầu và luồng rút gọn | Giữ đường cũ cho phần chưa đủ nguồn. Phân biệt tệp do người dùng tải và mẫu hệ thống phải sinh |

Q1–Q8 không cản trở kiểm kê mã và làm thử độc lập. Trước mở thật phải có người chịu trách nhiệm, quyết định, ngày và phạm vi cho từng mục liên quan.

## 2. Backlog triển khai

### P0 · Lập đường chuẩn hiện tại

**Phụ trách** — trưởng nhóm kỹ thuật, QA và nghiệp vụ. **Đầu vào** — repository, cấu hình mẫu đã loại bí mật và staging có dữ liệu thử.

- [ ] Tìm theo tên 15 tệp, `{{TenDuAn}}`, `{{FileKhaiToanDinhKem}}`, đuôi docx, bộ nén XML, lệnh chuyển PDF, endpoint tải và preview. Kiểm tra cả file đóng gói, tài nguyên nhúng, cơ sở dữ liệu, kho tệp và tác vụ nền.
- [ ] Lập bảng truy vết từng màn hình đến route, handler, service, bảng, khóa lưu tệp, hàm render, quyền, trạng thái và kiểm thử. Phân biệt mẫu thực tế trong bản chạy với Drive bằng hash. Đọc sai khác trước khi chọn nguồn chuẩn.
- [ ] Theo dấu thao tác tạo phiếu, sửa gói, dựng DT02, hoàn thành DT03, tập hợp bộ, duyệt, lưu kho và mở KHLCNT. Xác định nơi cấp số, phụ lục, vai trò động, phân công, lịch sử, thông báo và cập nhật tìm kiếm.
- [ ] Lấy bản thử một gói và ba gói, có hoàn trả và gửi lại. Chốt kết quả DOCX để so sánh, trạng thái, thời gian, dung lượng và số truy vấn. Kiểm tra vì sao danh sách ghi có ba LCNT nhưng trang chi tiết vẫn hiện nút tạo.
- [ ] Ghi tổng số hồ sơ, bản tài liệu, quan hệ, file thiếu, lịch sử cũ, hash tệp đã duyệt và quyền theo không gian. Kiểm tra phục hồi trên bản sao.

**Qua cổng khi** có bản đồ mã thực tế, báo cáo khác biệt, test hồi quy đường cũ chạy được và bộ mẫu chuẩn được nghiệp vụ chọn. Không xóa mẫu cũ.

### P1 · Tách điểm tích hợp và lưu phiên bản

**Phụ trách** — backend, dữ liệu, vận hành. **Phụ thuộc** — P0.

- [ ] Bọc bộ lấy mẫu và kết xuất cũ sau giao diện chung. Bổ sung trường phân biệt legacy/dynamic hoặc bảng liên kết, mặc định mọi hồ sơ hiện tại là legacy.
- [ ] Thêm bảng cấu hình, bản phát hành, ánh xạ, phiên bản dữ liệu và quan hệ còn thiếu theo Spec. Migration chỉ bổ sung, không đổi nghĩa cột cũ. Tạo khóa duy nhất và chỉ mục phục vụ phân trang.
- [ ] Tạo vùng lưu riêng cho tệp cách ly, mẫu, preview tạm và bản chốt. Cấu hình giới hạn và quyền. Tạo bản thử của adapter thư viện, kho, duyệt và nguồn KHLCNT.
- [ ] Đặt cờ riêng theo không gian và loại hồ sơ cho giao diện quản trị, so sánh nền và tạo hồ sơ động. Ghi engine cùng release tại lúc tạo.

**Qua cổng khi** mọi cờ tắt cho cùng kết quả cũ, tệp cũ tải đúng hash và có thể triển khai lùi ứng dụng theo phương án tương thích dữ liệu mới.

### P2 · Quét Word, gắn dữ liệu và tạo tài liệu

**Phụ trách** — backend tài liệu, frontend quản trị, QA. **Phụ thuộc** — P1.

- [ ] Xây luồng tải, quét, phát hiện lỗi theo vị trí, chấp nhận alias rõ ràng. Tạo giao diện so sánh phiên bản và chọn trường từ nguồn được cấp phép.
- [ ] Dựng form theo kiểu, validation hai phía, trường tính phụ thuộc, lặp hàng và đoạn, định dạng tên, số, ngày, căn cứ. Bổ sung kiểm tra dữ liệu cố định cần nghiệp vụ xem.
- [ ] Dùng cùng bản phân tích cho xem thử và kết xuất. Tích hợp bộ ghép phụ lục, quản lý tác vụ, xử lý lỗi, thử lại, chống kết quả cũ về trễ.
- [ ] Quét 15 tệp ở chế độ nháp. So sánh [danh mục](kiem-ke/15-mau.csv) theo hash trước khi áp dụng kỳ vọng 53/335. Chỉ nhập mẫu có chọn lọc vào kho thật sau nghiệm thu.

**Qua cổng khi** DT01–03 đạt thử một và nhiều gói, không mất định dạng hay tệp kèm. Không cho phát hành biến mơ hồ hoặc ép in giá trị trống.

### P3 · Thiết kế quy trình và phê duyệt

**Phụ trách** — frontend, backend nghiệp vụ, QA phân quyền. **Phụ thuộc** — P1, tích hợp với P2.

- [ ] Tạo trình sửa bước, nhánh, thành phần bộ và người nhận. Hỗ trợ xem đường đi và lỗi trước khi công bố. Không mã hóa riêng điều kiện theo tên file hay nhãn bước.
- [ ] Xây bộ thực thi, giải quyết quyền, điều kiện và điều phối vòng duyệt. Ưu tiên lưu cùng bộ duyệt hiện tại qua adapter để hộp việc cũ hiển thị cả hai loại.
- [ ] Thêm đồng bộ phiên bản, lưu snapshot và khóa chống thao tác lặp. Phân quyền tệp theo tài nguyên. Cấp sự kiện cho kho, thông báo và nghiệp vụ sau duyệt.
- [ ] Đảm bảo quy trình con dùng phiên bản đã ghim. Không dùng phiên bản mới nhất khi mở lại hồ sơ. Chặn xóa bản được tham chiếu.

**Qua cổng khi** mô phỏng không ghi dữ liệu nghiệp vụ. Thử cả duyệt trực tiếp và qua thẩm định, trả lại, sửa giới hạn, thu hồi, gửi lại, duyệt đồng thời và thay quyền giữa chừng.

### P4 · Thí điểm trọn vòng dự toán thiết bị

**Phụ trách** — chủ sản phẩm, QA, vận hành. **Phụ thuộc** — P2–3, chốt quy tắc áp dụng cho dự toán.

1. Dựng [bản nháp tham khảo](vi-du/du-toan-thiet-bi.json) và [dữ liệu thử](vi-du/du-lieu-thu.json). Kiểm tra các mã nguồn, thành phần bắt buộc, ID vai trò và tệp phụ lục.
2. Chạy so sánh cùng dữ liệu đã làm sạch. Đường cũ là nguồn chính. Bộ mới chỉ tạo kết quả tạm, không cấp thêm số, tạo việc, gửi thông báo, đưa vào kho hoặc mở kế hoạch.
3. So nội dung chuẩn hóa theo đoạn, vị trí bảng, tổng tiền, ngày, trang ký, khổ giấy, ngắt trang, số trang và phụ lục. Không chỉ so byte hai DOCX tạo mới. Riêng file đã lưu trước chuyển đổi phải giữ nguyên byte.
4. Mở cho nhóm thử theo dự án, chỉ áp dụng hồ sơ mới. Chạy hết danh sách nghiệm thu. Kiểm tra UI cũ tiếp nhận quyết định mới qua adapter. Ghi cả trường hợp chủ động quay lui.
5. Biên bản chấp nhận gồm mã release, dữ liệu thử, báo cáo khác biệt, ảnh đã loại dữ liệu riêng, lỗi tồn, người duyệt và phạm vi mở.

**Qua cổng khi** tất cả kiểm thử bắt buộc trong phạm vi đã đạt, không sai quyền, nhầm nguồn, mất hồ sơ, tạo trùng hay sai số. Bất kỳ sai lệch nghiêm trọng nào đều dừng mở rộng.

### P5 · Mở rộng có kiểm soát

| Đợt | Trọng tâm | Bằng chứng để bật |
|---|---|---|
| 5A | KH01–03, báo cáo và quyết định nguồn | Một quyết định nhiều gói, bộ nguồn chỉ đọc và kế hoạch có nhiều hình thức in đúng |
| 5B | Chỉ định thầu và hợp đồng | Chốt Q3, phân biệt giá, minh chứng gửi, kết quả hợp lệ, hợp đồng đúng lần chọn |
| 5C | CHCT, ĐTRR | Chốt các điểm bỏ qua, bằng chứng công khai, đóng/mở thầu, hủy và làm lại. Mỗi gói có trạng thái riêng |
| 5D | Thanh toán tư vấn, sau đó phi tư vấn và triển khai | Có mẫu hoặc bước tệp hợp lệ, đúng đợt và nghĩa từng giá. Không thanh lý sớm |
| 5E | Đặt sách, kế thừa dữ liệu sách và nhánh rút gọn | Chốt Q1–2. Không bỏ GDN, PCDI và quyết định nguồn khi bắt buộc |
| 5F | Không gian nhà thầu | Trúng mở hợp đồng, trượt kết thúc, không lẫn quyền với chủ đầu tư |

Mỗi đợt lặp lại P4 theo phân hệ. Chỉ gỡ mã hardcode sau khi kiểm kê xác nhận không còn hồ sơ chạy phụ thuộc, đường đọc lịch sử hoạt động, tệp gốc phục hồi được và đã qua thời hạn quay lui do đội vận hành chọn.

## 3. Chuyển dữ liệu và quay lui

**Nhập mẫu có thể chạy lại**

1. Chạy dry-run. Ghép mã nguồn cũ, mã mẫu và SHA-256. Cùng khóa và hash thì bỏ qua. Cùng mã khác hash thì tạo đề nghị phiên bản mới. Không tự phát hành.
2. Mỗi đợt có batch ID, bảng ánh xạ, số dự kiến, số ghi, bỏ qua, lỗi và checksum. Chạy lại không sinh bản sao. Tệp thiếu được ghi ngoại lệ, không thay bằng tài liệu mới dựng lại.
3. Hồ sơ đang chạy giữ engine cũ. Hồ sơ đã duyệt giữ nguyên bản tệp, số, người duyệt, thời điểm, lịch sử và quan hệ nguồn. Nếu cần tra cứu chung, lập chỉ mục tham chiếu chỉ đọc có kiểm soát quyền.
4. Chuyển hồ sơ đang chạy chỉ là dự án riêng khi có yêu cầu. Xác định ánh xạ bước, bộ, vòng, người nhận, khóa ghi ngắn, đối soát từng hồ sơ và có điểm phục hồi. Không tự chuyển hàng loạt.

**Kịch bản quay lui**

| Sự cố | Thao tác ngay | Đối soát trước mở lại |
|---|---|---|
| Sai mẫu hoặc điều kiện mới | Ngưng tạo mới trong phạm vi, kích hoạt release tốt trước đó. Nếu chưa có, chuyển tạo mới về legacy | Liệt kê caseId dùng bản lỗi, bản nháp, đang duyệt và đã chốt. Khắc phục theo từng nhóm |
| Lỗi engine hoặc hàng đợi | Tạm khóa hành động bị ảnh hưởng, giữ yêu cầu và sự kiện chưa xử lý. Tiếp tục phục vụ hồ sơ cũ bằng hệ tương thích | Đếm job treo, chạy lại theo ID, đối soát không cấp số hoặc gửi lặp |
| Sai quyền hoặc sai số | Ngừng phát hành, hạn chế truy cập đầu ra lỗi, giữ bằng chứng và báo đầu mối xử lý | Kiểm tra phạm vi ảnh hưởng, quyền tải, hash và số liệu. Bản đã duyệt cần quy trình điều chỉnh riêng |
| Phiên bản ứng dụng trước không đọc được hồ sơ mới | Giữ bộ đọc và bộ xử lý tương thích cho hồ sơ dynamic. Tắt tạo mới, không hạ schema phá dữ liệu | Thử tải cả hai loại, xử lý tiếp hồ sơ đang chạy và phục hồi trên bản sao |

Theo dõi số lỗi quét và dựng tài liệu, thời gian p95, số lần 409, việc quá hạn hoặc không có người nhận, số bản lệch và trùng sự kiện. So với số đo P0. Thiết lập ngưỡng hiệu năng sau khi có đường chuẩn. Không ghi nội dung hồ sơ, mật khẩu hay URL tải riêng vào log.

## 4. Ma trận nghiệm thu trên staging

Đây là **các ca cần chạy**, chưa phải kết quả UAT. Mỗi ca ghi build, release, vai trò, dữ liệu, kết quả và bằng chứng. Chạy T01–T16, T22–T25 trước khi mở thí điểm nếu thuộc phạm vi. Các ca còn lại là điều kiện trước khi bật nhánh tương ứng.

| ID | Thao tác | Kết quả phải có |
|---|---|---|
| T01 | Quét đúng 15 hash gốc | 53 tên thô, 335 vị trí, 75 qua nhiều run, 75 trong bảng. Có đủ 3 tên chứa khoảng trắng |
| T02 | Thêm HoVaTen hai chỗ, tách ngoặc qua run, thử tiếng Việt và ký tự XML | Một trường, hai giá trị đúng. Không hỏng định dạng xung quanh |
| T03 | Thử thiếu ngoặc, trùng alias, thiếu nguồn, header/footer, hộp chữ không hỗ trợ | Báo đúng vị trí. Chỉ vùng được hỗ trợ mới kết xuất, chặn bỏ sót âm thầm |
| T04 | Tải tệp sai loại, vượt giới hạn hoặc còn nội dung không cho phép | Cách ly, không mở preview, không tạo bản hiệu lực |
| T05 | DT02 có 0, 1, 3 gói rồi đổi thứ tự | 0 gói bị chặn theo cấu hình. Ba dòng và đoạn theo đúng ID, tổng 900 triệu. Loại P2 còn 670 triệu |
| T06 | Thiếu khái toán rồi gắn đúng tệp và phiên bản | Chặn khi bắt buộc. DT02 và DT03 dùng đúng nguồn, không in URL, không lệch trang ký |
| T07 | Chạy mô phỏng và thử cạnh sai, vòng lặp tự do, hai nhánh cùng đúng, thiếu người nhận | Không có dữ liệu thật, lỗi rõ, không phát hành cấu hình sai |
| T08 | Thêm bước minh chứng theo boolean trong GUIDE và phát hành v2 | Không deploy. Hồ sơ v1 giữ luồng cũ. V2 yêu cầu PDF chỉ khi điều kiện đúng |
| T09 | Người lập gửi, thẩm định sửa trường được phép rồi chuyển | Lưu bản mới, chặn sửa ngoài quyền. Không thay đổi bản đã gửi trước đó |
| T10 | Chuyển tiếp → thu hồi → gửi lại → từ chối → trả → sửa → gửi lại → duyệt | Giữ từng vòng và lý do, hủy việc cũ, kết thúc đúng người và bộ |
| T11 | Nhánh trực tiếp từ chối rồi trình lại | Trả đúng người lập. Không phát sinh nhiệm vụ thẩm định |
| T12 | Hai người thao tác cùng revision, sau đó gửi lại cùng request key | Chỉ một chuyển trạng thái. Xung đột 409, yêu cầu lặp trả kết quả cũ, không nhân đôi thông báo |
| T13 | Đổi vai trò sau giao, thử tự duyệt, xem kho và tải khác phạm vi bằng tài khoản QA | Máy chủ từ chối, không lộ tiêu đề, số đếm hoặc file ngoài quyền |
| T14 | Xuất lỗi, sửa dữ liệu rồi để job cũ hoàn thành muộn | Không thay đầu ra mới, có thể thử lại, không đưa bản lỗi vào bộ |
| T15 | Tạo quyết định mới đã duyệt rồi mở từ KHLCNT cũ | Tìm được đúng bản nguồn, gói và căn cứ. Chưa duyệt thì không được chọn |
| T16 | Đổi tên người dùng, mẫu và căn cứ sau phê duyệt | Tải lại cùng hash, không đổi người ký hoặc nguồn, lịch sử đầy đủ |
| T17 | Giá trị 99.999.999, 100.000.000, 100.000.001 và null | Theo chính sách mô phỏng lần lượt ngắn, đầy đủ, đầy đủ và chờ dữ liệu |
| T18 | Kế hoạch ba hình thức, mở LCNT đồng thời, hủy một lần chọn | Ba phạm vi độc lập, chống tạo trùng, giữ hai gói khác, không sinh hợp đồng từ lần hủy |
| T19 | Chạy CHCT và ĐTRR với C04/C10 khác nhau, thiếu biên bản mở thầu khi áp dụng | Bỏ đúng bước theo cấu hình và lý do. Chặn thiếu bằng chứng bắt buộc |
| T20 | HD04 có hai giá khác nhau, TV03 có kỳ trước, TV04 còn phải thanh toán khác giá ký | In từng giá đúng nghĩa, số bằng chữ khớp, không lấy giá dự toán làm giá thanh toán |
| T21 | Kiểm tra 4/5/12 thành phần thanh toán, tắt đào tạo và thử hai đợt | Đúng loại gói, lưu lý do bỏ, nhật ký ghi sớm, không lẫn đợt, chặn khi chưa ký |
| T22 | Chạy nhập lại hai lần, đối chiếu ID và hash | Không nhân đôi, báo rõ file thiếu, mọi liên kết cũ còn đọc được |
| T23 | Kích hoạt bản cũ khi đang có hồ sơ v2 | Hồ sơ mới về bản tốt, hồ sơ v2 có đường xử lý riêng, không mất bản chốt |
| T24 | So bản in dài, bảng nhiều trang, phụ lục khác khổ, file tải đã duyệt | Kiểm tra bằng Word và bộ preview mục tiêu, không mất chữ, sai khổ hoặc lệch trang ký |
| T25 | Tắt mọi cờ khi sách và nhà thầu còn dùng hệ cũ | Đường cũ vẫn khóa đúng bước Đặt sách, trượt không tạo hợp đồng, trúng có hợp đồng |
| T26 | Bật sách và nhà thầu sau khi đủ mẫu | Kế thừa GDN và PCDI, kết thúc 6/7 hoặc 7/7 đúng kết quả, phân tách không gian |

## 5. Chỉ dẫn giao việc cho Codex trong repository

> Đọc Spec.md, GUIDE.md và PLAN.md cùng các CSV, JSON đi kèm. Thực hiện P0 trước. Tìm đúng mã xuất dự toán thiết bị, cấp số, dữ liệu gói, duyệt bộ, phụ lục, kho và quyết định nguồn. Lập bảng đường dẫn mã thật, mô tả điểm khác với giả định và chạy test nền. Bám công nghệ hiện có. Thực hiện P1–P4 theo từng thay đổi nhỏ có test, migration bổ sung và cờ mặc định tắt. Không nhúng bí mật, dùng dữ liệu thử và ID vai trò đã ánh xạ. Không tự suy diễn nguồn giá hay quy tắc chưa chốt. Giữ hồ sơ cũ hoạt động, không sửa bản đã duyệt. Sau mỗi giai đoạn báo file đã đổi, lệnh test thật, kết quả, giới hạn và cách quay lui. Chỉ bật trên staging theo phạm vi được giao.
