# Nghiệm thu giao diện và dữ liệu mẫu QLĐT

Bản cập nhật đã triển khai trên máy chủ ứng dụng. Production giữ tài khoản admin hiện hữu và có thêm bốn tài khoản mẫu. Đã xóa 92 tài khoản cũ cùng dữ liệu có dấu hiệu kiểm thử đã đối chiếu. Hai dự án cũ ngoài nhóm tên `TEST_*` được chuyển quyền sở hữu về admin. Hai bản sao lưu PostgreSQL đã qua kiểm tra danh mục, trong đó có một bản trước khi tạo mẫu và một bản ngay trước khi dọn dữ liệu. Tệp mật khẩu tài khoản mẫu được lưu riêng với quyền 600.

## Dữ liệu mẫu

| Vai trò | Tên mẫu |
| --- | --- |
| Lập hồ sơ | Nguyễn Thùy Linh |
| Thẩm định | Phạm Quốc Anh |
| Phê duyệt | Trần Minh Huy |
| Nhà thầu | Lê Hoàng Nam |

- Một dự án sách có đặt sách, giấy đề nghị in, phân công số lượng, phiếu chỉ định cơ sở in, quyết định đặt sách, dự toán và kế hoạch lựa chọn nhà thầu.
- Một dự án thiết bị có dự toán, kế hoạch lựa chọn nhà thầu và ba gói tương ứng với chỉ định thầu, chào hàng cạnh tranh và đấu thầu rộng rãi. Mỗi gói có hồ sơ thanh toán tương ứng với tư vấn, phi tư vấn hoặc triển khai.
- Hai hồ sơ nhà thầu minh họa nhánh trúng thầu và không trúng thầu. Hồ sơ trúng thầu có hợp đồng.
- Một hồ sơ trình duyệt dự toán đi qua người thẩm định và người phê duyệt cuối.

## Kiểm thử

| Nhóm | Kết quả QA |
| --- | ---: |
| Thầu sách | 75/75 |
| Thầu thiết bị | 96/96 |
| Nhà thầu | 52/52 |
| Chuỗi trình duyệt | 18/18 |
| OnlyOffice | 7/7 |
| Kiểm tra hệ thống | 60/60 |

Production đạt 12/12 kiểm tra Playwright và 4/4 kiểm tra triển khai. Cả bốn tài khoản mẫu đăng nhập thành công. Kiểm thử trình duyệt xác nhận xem trước hai tệp DOCX trong hồ sơ thanh toán và hồ sơ nhà thầu với 0 sự kiện tải xuống. Nút tải riêng trong Kho văn bản đã tải thành công một tệp 154.624 byte trên QA.

Kiểm thử hồi quy theo các ảnh báo lỗi tập trung vào sáu trang quản trị và nghiệp vụ, tìm kiếm và phân quyền người dùng, ngày cũ trong LCNT, bố cục hẹp, và xem trước DOCX. Bảng người dùng hiển thị họ tên, email, phòng ban, chức vụ, vai trò, quyền phê duyệt và ngày tạo. Menu ba chấm mở được bằng phím Enter, đóng bằng Escape và gom các thao tác theo từng tài khoản.

Lệnh nạp dữ liệu mẫu nằm trong [scripts/seed-sample-workflows.py](../scripts/seed-sample-workflows.py). Lệnh kiểm thử giao diện nằm trong [scripts/test-interface-regressions.py](../scripts/test-interface-regressions.py). Kịch bản QA tạo dữ liệu trong một stack riêng.

## Hạ tầng

DNS công cộng trả `103.238.70.132` từ hai trình phân giải. Truy cập HTTP và HTTPS qua địa chỉ công cộng hết thời gian chờ từ môi trường kiểm thử. Nginx trên máy ứng dụng phản hồi health khi được gọi nội bộ với hostname của domain. Máy ứng dụng hiện lắng nghe cổng 80 và chưa bật TLS. Việc nghiệm thu truy cập Internet còn phụ thuộc đường chuyển tiếp đến máy ứng dụng.

Image frontend trước đợt giao diện có tag quay lui riêng. Backend có image mốc bảo mật, còn image chính xác ngay trước đợt triển khai giao diện hiện không có trong kho image cục bộ.
