# Kiểm thử giao diện và hồ sơ QLĐT

## Hồ sơ mới trên máy chủ

- Thầu sách có một dự án in 600 bản *Cẩm nang xây dựng văn hóa đọc*. Hồ sơ gồm giấy đề nghị in, phân công và nhập số lượng, chỉ định cơ sở in, quyết định đặt sách, dự toán và kế hoạch lựa chọn nhà thầu.
- Thầu thiết bị có một dự án nâng cấp phòng số hóa xuất bản phẩm. Dự án có dự toán 900 triệu đồng, phụ lục khái toán, KHLCNT và ba gói lựa chọn nhà thầu. Các gói lần lượt dùng chỉ định thầu, chào hàng cạnh tranh và đấu thầu rộng rãi. Đã hoàn thành 32 bước lựa chọn nhà thầu và 21 bước thanh toán.
- Nhà thầu Lê Hoàng Nam có hai hồ sơ. Gói cung cấp máy quét sách khổ A2 trúng thầu, hoàn thành hợp đồng. Gói cung cấp máy chủ lưu trữ bản số không trúng thầu, hệ thống giữ bước hợp đồng ở trạng thái chưa bắt đầu. Cả hai hồ sơ xuất được ZIP.
- Một hồ sơ dự toán bảo quản bản in đã được trình qua người thẩm định và người phê duyệt cuối.

Dữ liệu mới dùng nhãn `KIỂM THỬ`. Dữ liệu bám các trường của biểu mẫu và dùng tệp đính kèm theo bước. Các bên, số hiệu và giá trị trong hồ sơ phục vụ kiểm thử.

Đã thay bộ hồ sơ `MẪU` của đợt trước sau khi xác nhận bộ mới đã hoàn thành. Đã xóa hai dự án mẫu, hồ sơ đặt sách, ba bộ lựa chọn nhà thầu, ba bộ thanh toán, hai hồ sơ dự thầu cùng các bản ghi trình duyệt liên quan. Năm tài khoản hiện tại và hai dự án cũ bên ngoài bộ mẫu được giữ. Bản sao lưu PostgreSQL trước đợt thay dữ liệu đã qua kiểm tra và được dùng để chạy thử giao dịch xóa trên một cơ sở dữ liệu riêng. Tệp gốc trong kho đối tượng được giữ để có thể phục hồi cùng cơ sở dữ liệu.

## Giao diện và kiểm thử

Dự toán sách và thiết bị, KHLCNT, Kho văn bản, Thư viện văn bản, danh sách người dùng, quản lý dự án và các cụm thao tác trong LCNT và nhà thầu dùng chung nút ba chấm. Các thao tác chính của biểu mẫu như Lưu thông tin vẫn hiển thị tại bước tương ứng. Đường dẫn KHLCNT cũ mở trang chọn loại thầu. Phụ lục khái toán có chế độ xem PDF ngay trong trang.

| Bộ hồi quy trên QA | Kết quả |
| --- | ---: |
| Thầu sách | 75/75 |
| Thầu thiết bị | 96/96 |
| Tham dự thầu | 52/52 |
| Chuỗi hồ sơ phê duyệt | 18/18 |

Bản trên máy chủ vượt qua kiểm tra tải trang ở 36 đường dẫn dashboard, 7 kiểm tra bố cục và bàn phím, 13 kiểm tra hồi quy Playwright có thao tác, và 4 kiểm tra triển khai. Bộ hồ sơ được tạo, cập nhật và phê duyệt qua API bằng tài khoản theo từng vai trò. Các kịch bản trình duyệt kiểm tra những màn hình và thao tác quan trọng. Đã xác nhận mở PDF phụ lục trong trang, xem DOCX qua OnlyOffice, tải DOCX theo thao tác riêng và xuất ZIP của hai hồ sơ thầu. Hai quyết định dự toán được mở lại, cập nhật và duyệt lại sau khi các bước phía sau đã hoàn thành.

- [Ảnh menu thao tác dự toán](artifacts/workflow-refresh-20261118/production/du-toan-thao-tac.png)
- [Ảnh xem trước phụ lục khái toán](artifacts/workflow-refresh-20261118/production/phu-luc-khai-toan.png)
- [Kết quả kiểm tra Playwright](artifacts/workflow-refresh-20261118/qldt-refresh-browser-prod.log)

Phiếu trình ký Word dành riêng cho dự toán và KHLCNT chưa có trong `FileMau`. Gói tải về có tệp lưu ý khi thiếu mẫu này. Lần nghiệm thu này sử dụng Nginx trên máy chủ ứng dụng và Chromium. Đường truy cập Internet qua domain chưa được nghiệm thu lại trong đợt này.
