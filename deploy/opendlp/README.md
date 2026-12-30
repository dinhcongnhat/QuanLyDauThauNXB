# Máy dò dữ liệu nhạy cảm (OpenDLP)

Phát triển từ [OpenDLP 0.5.1](https://github.com/ezarko/opendlp) của Andrew Gavin, giấy phép GPLv3 (tệp `LICENSE`). Đây là chương trình riêng, ứng dụng QLDT chỉ gọi qua HTTP.

## Giữ lại từ bản gốc

Cách dò từng mẫu PCRE, kiểm tra số thẻ bằng Luhn, đọc bên trong tệp ZIP, che dữ liệu tìm thấy, bộ mẫu số thẻ.

## Bỏ đi

- Giao diện web, MySQL, việc cài agent qua Samba và `winexe`, SSH và Metasploit. Phần này lưu mật khẩu máy đích, ghép mật khẩu vào lệnh shell và tắt kiểm tra khóa SSH.
- Mẫu số an sinh xã hội của Mỹ: chuỗi 9 chữ số bất kỳ, gây báo nhầm.

## Thay đổi

- Nhận tệp qua `POST /scan`, trả JSON. Không lưu tệp hay kết quả.
- Đọc chữ trong Word, Excel, PowerPoint sau khi bỏ thẻ XML, vì Word cắt một số thành nhiều đoạn. Thêm PDF có chữ.
- Thêm mẫu Việt Nam: căn cước, chứng minh thư, hộ chiếu, tài khoản, mã số thuế, bảo hiểm xã hội, thẻ nội địa, dấu độ mật.
- Sửa lỗi cờ "là số thẻ" không được đặt lại giữa các mẫu, làm bỏ sót kết quả của mẫu đứng sau.
- Mỗi tệp dò trong một tiến trình con, tối đa 45 giây.

## Không đọc được

Ảnh, PDF quét từ giấy, tệp có mật khẩu, tệp nén khác ZIP. Tệp `.doc`, `.xls` đời cũ chỉ dò được phần không dấu. Kết quả báo `readable: false` khi không đọc được chữ nào.

Sửa `patterns.conf` rồi dựng lại ảnh để đổi bộ mẫu gốc. Mẫu thêm riêng thì nhập trên trang **Giám sát an ninh**.
