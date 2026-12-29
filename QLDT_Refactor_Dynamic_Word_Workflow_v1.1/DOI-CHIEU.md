# Đối chiếu Draw.io với Word và cấu hình Admin

Ngày 29/12/2026 · [Mở sơ đồ](https://drive.google.com/file/d/1l28Pdtct69sbPIVKhBqIqWEThQsmGmnp/view) · [Mở thư mục](https://drive.google.com/drive/folders/1Aw2C2beI6I90y0bCDwAcxfmbMc3YEmV0) · [Tra từng bước và tệp](kiem-ke/Doi-chieu-Drawio-Drive.csv)

Đã kiểm tra lại 6 trang sơ đồ và duyệt đệ quy cả thư mục. Mã SHA-256 trên Drive khớp với bản phân tích của sơ đồ và 15 DOCX. Không thấy tệp mới. Bảng CSV có 62 dòng đối chiếu gồm điều kiện, bước, thành phần bổ sung và biến thể. Số dòng không phải số bước mà một hồ sơ phải đi qua.

## Quyết định quan trọng nhất

Admin cần chọn **loại thao tác trước khi chọn mẫu**. Một quy trình gồm cả tài liệu soạn, hồ sơ tham chiếu, chứng cứ đính kèm, xác nhận đã làm, điều kiện và phê duyệt. Nếu mỗi bước bắt tải Word thì ngay B-D02 và B-D03 đã không thể cấu hình đúng. Mỗi mẫu phải chỉ ra dữ liệu đầu vào nào được cung cấp bởi bước nào trên chính nhánh đó.

| Bước chỉ định trên sơ đồ | Đối chiếu thư mục HOPDONG | Cấu hình đề nghị |
|---|---|---|
| B-D01 Soạn dự thảo | Chưa thấy tệp mang tên dự thảo. HD05 là hợp đồng | Cần bản dự thảo được duyệt hoặc xác nhận HD05 có thể dùng ở chế độ nháp |
| B-D02 Gửi dự thảo | Không cần soạn thêm Word để lưu trạng thái | Ghi đã gửi, ngày giờ, người thao tác và bằng chứng nếu có |
| B-D03 Công văn đồng ý | HD02 là biên bản thương thảo, không tương đương công văn | Nhận tệp từ nhà thầu, kiểm tra đúng bên và lần lựa chọn |
| B-D04 Tờ trình kết quả | HD03 có biến ngày biên bản thương thảo | Cần thêm nguồn biên bản hoặc dùng phiên bản tờ trình phù hợp luồng dự thảo |
| B-D05 Quyết định kết quả | HD04 dùng cùng biến cho hai dòng giá | Chọn nguồn riêng cho từng dòng. Khóa kết quả đã duyệt |
| B-D06 Hợp đồng | HD05 mang nội dung tư vấn | Giới hạn loại gói phù hợp. Lưu bản đã ký riêng với bản dự thảo |

HD01 là thư mời thương thảo, HD02 là biên bản tương ứng. Giữ bộ này làm phương án nháp thứ hai cho đến khi chủ quy trình xác nhận. Không ghép tệp với bước theo tiền tố 1, 2, 3.

## Sáu trang cần xử lý thế nào

| Trang | Kết quả đọc | Ảnh hưởng tới cấu hình |
|---|---|---|
| 01 · Tổng quan | So sánh giá trị dự án với 100 triệu. Nhánh ngắn có 4 bước | Đúng 100 triệu đi luồng đầy đủ theo sơ đồ. Cần xác nhận trường giá trị, thời điểm chốt và phạm vi áp dụng |
| 02 · A | 1.1 → 1.2 → 2.1 → 2.3. Drive có thêm hai phiếu trình ký. Giao diện có báo cáo thẩm định trong bộ KHLCNT | Phiếu là thành phần có thể soạn trước tờ trình. Không suy ra bước 2.2 chỉ từ khoảng trống số thứ tự |
| 03 · B | Gói đã duyệt quyết định hình thức. Chỉ định có 6 bước. Hai hình thức cạnh tranh chia sẻ 13 thành phần | CHCT bỏ C04 và C10 theo ghi chú. ĐTRR có điều kiện riêng. Lưu thông tin mở thầu khi áp dụng giữa C06 và C07 |
| 04 · C | Chọn hợp đồng đã ký, chia 4 thành phần tư vấn, 5 phi tư vấn, 12 triển khai | Chỉ thấy 4 DOCX dành cho tư vấn. Cần xác nhận TV03 tương ứng 08A và TV04 là mẫu gộp. Không suy diễn 17 mẫu thiếu vì có cả tệp và nhật ký |
| Thanh toán dưới 100 triệu | Cả 34 nhãn nút theo thứ tự trong XML đều trùng trang C, gồm 21 thành phần. Ghi chú cho phép rút gọn | Chưa có danh sách bắt buộc riêng cho nhánh ngắn. Để nháp riêng cho đến khi có quyết định |
| 05 · Nhà thầu | Trượt kết thúc, trúng mới sang hợp đồng | Không gian và mẫu riêng. Không dùng hợp đồng của chủ đầu tư chỉ vì tên trùng |

## Ba kiểm tra trước khi biến sơ đồ thành cấu hình

1. **Kiểm tra cạnh.** Trang A có hai mũi tên “Không” lưu bằng tọa độ một phần hoặc toàn bộ. Cạnh `e10` có đích `r2` và thiếu ID nguồn. Cạnh `HxcMjwu0Hlc7zmaKOnnv-1` thiếu cả hai ID. Trong Admin phải chọn rõ nguồn và đích trả sửa. Đề xuất trả dự toán về 1.1 và kế hoạch về 2.1, có thể qua thẩm định theo vòng duyệt hiện hành. Không tự biến tọa độ thành quy tắc.
2. **Kiểm tra liên kết trang.** Trang B có hai nhãn “Hợp đồng → trang 07”. Tệp có 6 trang và hai nhãn đó không chứa liên kết đích trực tiếp. Cấu hình chuyển sang thanh toán theo sự kiện hợp đồng đủ điều kiện, không theo chỉ số trang.
3. **Kiểm tra nguồn biến trước khi phát hành.** Với mỗi đường đi đến bước sinh Word, tạo tập nguồn bắt buộc, kiểm tra kiểu, phạm vi gói và phiên bản. Nếu một nguồn chỉ có ở nhánh khác, chặn hoặc yêu cầu quy tắc thay thế có phê duyệt. Khi chạy thật kiểm tra lại dữ liệu cụ thể.

### Ca thử bổ sung cho đội triển khai

| Mã | Tình huống | Kết quả cần có |
|---|---|---|
| D01 | Chọn HD03 sau B-D03 và chỉ đính kèm công văn | Báo thiếu NgayBanHanhBienBanThuongThao. Không tự lấy ngày công văn |
| D02 | Chọn HD03 sau HD02 đã hoàn thành | Lấy đúng ngày của biên bản cùng lần chọn. Không dùng biên bản của lần trước |
| D03 | Chọn dự án 900 triệu gồm nhiều gói, trong đó có gói 80 triệu | Quy tắc tổng quan dùng giá dự án. Hình thức từng gói lấy từ KHLCNT được duyệt |
| D04 | Dùng KH02 có đoạn “04 gói thầu” cho kế hoạch ba gói khác hình thức | Cảnh báo nội dung cố định. Chưa phát hành đến khi sửa và kiểm tra lại cả bảng lẫn phần giải trình |
| D05 | Tạo luồng ngắn bằng cách sao chép trang thanh toán | Bắt chọn rõ thành phần áp dụng. Không biến toàn bộ nhãn thành trường bắt buộc |
| D06 | Dựng lại trang A có đường trả thiếu đích hoặc thiếu nguồn | Không cho phát hành, hiển thị cạnh cần sửa và trường còn thiếu |

Xem [Spec.md](Spec.md), [GUIDE.md](GUIDE.md) và [PLAN.md](PLAN.md) để triển khai. Những thay đổi trên là đề xuất, chưa áp dụng vào ứng dụng hoặc tài liệu Drive.
