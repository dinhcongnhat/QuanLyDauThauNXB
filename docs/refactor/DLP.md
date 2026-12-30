# Chống thất thoát dữ liệu và lưu nhật ký

Dành cho quản trị viên và người vận hành máy chủ. Cập nhật ngày 29/12/2026.

## 1. Các phần

| Phần | Việc | Nơi xem |
|---|---|---|
| Ứng dụng QLDT | Quyết định ai đọc được văn bản, ghi nhật ký mở và tải tệp | **Quản lý hệ thống → Nhật ký vận hành** |
| [Wazuh](https://github.com/wazuh/wazuh) 4.14.12 | Giữ bản sao nhật ký, phát cảnh báo theo luật, đọc cả nhật ký nginx | **Quản lý hệ thống → Giám sát an ninh**, thẻ Cảnh báo |
| OpenDLP bản tự phát triển (`deploy/opendlp/`) | Tìm số căn cước, tài khoản ngân hàng, thẻ, mật khẩu, dấu độ mật trong tệp và biểu mẫu | Cùng trang, thẻ Dữ liệu nhạy cảm |

[OpenDLP gốc](https://github.com/ezarko/opendlp) dừng từ 2014 và phần quản lý không an toàn: đưa mật khẩu máy đích vào lệnh shell, tắt kiểm tra khóa SSH. Ta chỉ giữ cách dò, viết lại thành một dịch vụ nhỏ và thêm mẫu Việt Nam. Chi tiết ở `deploy/opendlp/README.md`. Phần này theo giấy phép GPLv3: nếu giao chương trình cho đơn vị khác thì phải kèm mã nguồn của nó.

Chưa dùng Wazuh 5.0: bản 5.0.0 mới ra ngày 15/12/2026, bộ luật ở mục 5 chưa thử trên bản đó.

## 2. Ứng dụng đã làm gì

**Ai đọc được văn bản.** Người lập; người đang được giao duyệt và còn quyền duyệt; người có quyền **Theo dõi hồ sơ gói thầu** trong các dự án họ tham gia; quản trị viên. Chỉ là thành viên dự án thì không đọc được văn bản của người khác. Tệp gửi trong trao đổi của dự án vẫn chung cho thành viên.

**Nhật ký tệp.** Mỗi lần mở xem hoặc tải đều ghi người, giờ, địa chỉ IP, thiết bị, hồ sơ. Mở lại cùng một tệp trong 5 phút chỉ ghi một dòng. Lần bị từ chối quyền cũng được ghi. Cơ sở dữ liệu từ chối lệnh sửa và xóa trên bảng nhật ký; người giữ tài khoản quản trị cơ sở dữ liệu vẫn gỡ được chốt này, nên Wazuh giữ thêm một bản riêng.

**Trình xem.** Tắt tải, in và sao chép trong OnlyOffice khi chỉ xem. Muốn lấy tệp phải bấm nút tải của ứng dụng, nút này có ghi nhật ký.

**Lấy hàng loạt.** Chưa đặt gì thì ứng dụng dùng giá trị mặc định. Muốn đổi, đặt trong `.env` và chạy kèm `deploy/dlp/docker-compose.dlp.yml` như mục 4.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `DLP_ALERT_FILES_PER_HOUR` | 40 | Một người mở hoặc tải từ ngần này hồ sơ khác nhau trong một giờ thì ghi cảnh báo, mỗi giờ tối đa một lần. 0 là tắt |
| `DLP_BLOCK_FILES_PER_HOUR` | 0 (tắt) | Vượt ngưỡng thì tạm dừng mở và tải tệp, áp dụng cả quản trị viên. Nên xem cảnh báo vài tuần rồi mới đặt |

## 3. Dò dữ liệu nhạy cảm

- Dò mọi tệp trong kho và nội dung biểu mẫu đã nhập, trừ mẫu Word của quy trình. Lượt đầu dò tất cả, các lượt sau chỉ dò tệp mới hoặc vừa đổi. Tự chạy mỗi 60 phút.
- Hệ thống chỉ lưu loại dữ liệu, số chỗ và vài mẫu đã che, ví dụ `XXXXXXXXXX45`. Không lưu số đầy đủ.
- Ai mở hoặc tải tệp đã bị gắn cờ thì nhật ký ghi rõ loại dữ liệu và Wazuh phát cảnh báo.
- Đánh dấu **Báo nhầm** thì thôi cảnh báo cho tệp đó. Tệp có thêm dữ liệu khác thì phải xem lại.
- Đổi loại dữ liệu cần dò thì lượt sau dò lại toàn bộ.

Không đọc được ảnh, bản quét giấy, tệp có mật khẩu, tệp nén khác ZIP; những tệp này nằm ở mục **Tệp chưa đọc được**. Tệp trên 110 MB bị bỏ qua. Việc dò chỉ báo, không khóa hay xóa tệp.

## 4. Cài đặt

Cụm `qldt-dlp` chạy cùng máy, tách khỏi container của QLDT, dùng khoảng 2 GB RAM lúc nhàn rỗi và bị giới hạn tối đa 5,5 GB. Cụm đã được cài trên máy này ngày 29/12/2026. Bản ứng dụng có phần nối đã triển khai cùng ngày.

1. Dựng cụm (đã làm):

   ```bash
   ./deploy/dlp/setup.sh
   docker compose -f deploy/dlp/docker-compose.yml --env-file runtime/dlp/secrets.env up -d
   ```

   `setup.sh` sinh chứng chỉ và mật khẩu ngẫu nhiên vào `runtime/dlp/`. Thư mục này không vào Git; hãy sao lưu ở nơi an toàn. Chạy lại `setup.sh` thì giữ nguyên thứ đã có.
2. Triển khai ứng dụng theo [MIGRATION.md](MIGRATION.md), kèm tệp nối (đã làm):

   ```bash
   docker compose --env-file .env --env-file runtime/dlp/secrets.env \
     -f docker-compose.yml -f docker-compose.tls.yml -f deploy/dlp/docker-compose.dlp.yml up -d backend
   ```

   Các lần sau cũng phải đủ các tệp này. Thiếu tệp nối thì ứng dụng vẫn chạy, nhưng ngừng gửi nhật ký và ngừng dò.
3. Cấp quyền **Giám sát an ninh dữ liệu** cho người theo dõi. Quản trị viên có sẵn.
4. Thử: bấm **Dò ngay**, rồi mở một văn bản. Cảnh báo hiện trên trang trong khoảng một phút.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `OPENDLP_SCAN_MINUTES` | 60 | Số phút giữa hai lượt dò. 0 là chỉ dò khi bấm nút |
| `WAZUH_AGENT_BIND` | 127.0.0.1 | Đặt `0.0.0.0` khi muốn nối máy trạm qua cổng 1514, 1515. Phải mở tường lửa chỉ cho mạng nội bộ |

**Màn hình gốc của Wazuh.** Thêm `--profile dashboard` vào lệnh dựng cụm, rồi mở `https://127.0.0.1:5601` trên chính máy chủ. Tài khoản `admin`, mật khẩu là `WAZUH_ADMIN_PASSWORD` trong `runtime/dlp/secrets.env`. Cần thêm tới 1,5 GB RAM.

**Máy trạm.** Cài Wazuh agent 4.14.12, mật khẩu ghi danh là `WAZUH_ENROLL_PASSWORD`. Agent cho biết ai [cắm USB trên Windows](https://wazuh.com/blog/monitoring-usb-drives-in-windows-using-wazuh/).

**Dung lượng.** Ứng dụng không xóa tệp trong `runtime/audit-logs`, Wazuh cũng không tự xóa cảnh báo cũ. Hãy chốt thời hạn lưu, theo dõi ổ cứng và đặt lịch dọn.

**Cùng một máy.** Ai chiếm được quyền quản trị máy chủ thì xóa được cả nhật ký lẫn bản sao trong Wazuh. Nếu cần chống trường hợp này, chép `runtime/audit-logs` sang máy khác hằng ngày.

## 5. Bộ luật

| Luật | Mức | Khi nào |
|---|---|---|
| 100200 | 3 | Thao tác khác của hệ thống |
| 100201, 100202 | 3, 4 | Mở xem, tải tệp |
| 100203, 100204 | 5, 10 | Bị từ chối quyền; lặp lại 8 lần trong 5 phút |
| 100205 | 12 | Lấy nhiều hồ sơ trong một giờ |
| 100206, 100207 | 5, 10 | Đăng nhập sai; lặp lại 8 lần trong 5 phút |
| 100208 | 8 | Đổi phân quyền |
| 100209 | 10 | Bị chặn vì vượt ngưỡng |
| 100210, 100211 | 7, 12 | Lấy tệp có dữ liệu nhạy cảm; lặp lại 6 lần trong 10 phút |
| 100212 | 9 | OpenDLP tìm thấy dữ liệu nhạy cảm mới |

Trang quản trị xếp mức 10 trở lên là Cao, 7 đến 9 là Vừa, còn lại là Thấp. Sửa luật trong `deploy/dlp/config/qldt_rules.xml`, chạy lại `setup.sh`, rồi khởi động lại `wazuh.manager`.

Trang quản trị đọc Wazuh bằng tài khoản chỉ đọc, không sửa hay xóa được cảnh báo. Chưa thử agent trên máy trạm và chưa cấu hình gửi email cảnh báo.

## 6. Không ngăn được

- Chụp màn hình, chụp bằng điện thoại, chép tay.
- Tệp đã tải về máy thì ứng dụng không còn kiểm soát.
- Bản xem PDF mở trong trình duyệt vẫn lưu và in được; nhật ký chỉ ghi là đã mở xem.
- Liên kết tạm mà trình xem dùng để lấy tệp còn hiệu lực từ 1 đến 24 giờ. Ai có liên kết trong thời gian đó đều tải được.

Muốn chặn sao chép ra USB hoặc email cá nhân thì cần chính sách trên máy trạm (Group Policy hoặc phần mềm DLP thương mại).

## 7. Trước khi triển khai

Sau khi cài bản này, thành viên dự án không còn thấy văn bản của đồng nghiệp. Nếu mỗi giai đoạn do một người làm, người làm sau cần quyền **Theo dõi hồ sơ gói thầu** mới lập tiếp được từ quyết định của người trước. Câu lệnh chỉ đọc sau liệt kê số văn bản của người khác trong dự án của từng thành viên, để quyết định cấp quyền cho ai:

```sql
SELECT u.name, u.email, p.ten_du_an, count(*) AS van_ban_cua_nguoi_khac
FROM project_members m JOIN users u ON u.id = m.user_id JOIN projects p ON p.id = m.project_id
JOIN documents d ON d.project_id = p.id AND d.created_by <> u.id
WHERE u.role <> 'ADMIN' GROUP BY 1, 2, 3 ORDER BY 4 DESC;
```
