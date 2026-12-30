# Hướng dẫn quản trị mẫu Word và quy trình

Dành cho quản trị viên và người được cấp quyền cấu hình. Không cần biết lập trình.

Vào **Quản lý hệ thống → Mẫu và quy trình**.

## Ba điều cần nhớ

1. **Sửa bản nháp không ảnh hưởng ai.** Thay đổi chỉ có hiệu lực sau khi *phát hành* rồi *đưa vào sử dụng*.
2. **Hồ sơ đang chạy giữ quy trình lúc nó được mở.** Chỉ hồ sơ mở sau đó dùng bản mới.
3. **Hồ sơ đã duyệt không đổi.** Tải lại luôn ra đúng tệp đã duyệt.

## Cách nhanh nhất: tạo từ mẫu Word của bạn

1. Trong Word, gõ biến vào chỗ cần điền, ví dụ `{{hoVaTen}}`, rồi lưu dạng `.docx`.
2. Trong **Mẫu và quy trình**, bấm **Tạo từ mẫu Word**, thả một hoặc nhiều tệp vào.
3. Đặt tên quy trình, chọn có bước thẩm định, phê duyệt hay không, rồi bấm **Tạo quy trình**.
4. Xem danh sách **Ô cần điền**, sửa nhãn, kiểu hoặc bỏ dấu **Bắt buộc** nếu cần.
5. Làm tiếp phần [Phát hành và áp dụng](#phát-hành-và-áp-dụng).

Mỗi tệp thành một bước nhập liệu. Muốn điền tất cả trên một màn hình thì đánh dấu lựa chọn đó lúc tạo. Biến trùng tên giữa các tệp chỉ phải điền một lần.

### Hệ thống tự nhận biến thế nào

| Trong Word | Người lập thấy |
|---|---|
| `{{hoVaTen}}`, `{{HoVaTen}}`, `{{ho_va_ten}}`, `{{Họ và tên}}` | Ô chữ **Họ và tên**. Cả bốn cách viết là một ô |
| `{{ngaySinh}}`, `{{tuNgay}}` | Ô chọn ngày |
| `{{soTien}}`, `{{donGia}}`, `{{giaTriHopDong}}` | Ô số tiền |
| `{{soTienBangChu}}` | Không phải điền, hệ thống đọc từ `{{soTien}}` |
| `ngày {{ngay}} tháng {{thang}} năm {{nam}}` | Một ô ngày |
| `{{noiDung}}`, `{{ghiChu}}`, `{{lyDo}}` | Ô nhiều dòng |
| `{{soLuong}}`, `{{soNgay}}` | Ô số nguyên |
| Hàng của bảng có `{{STT}}` | Bảng thêm được nhiều dòng, mỗi biến còn lại là một cột |
| Tên khác | Ô chữ |

Kiểu và nhãn chỉ là gợi ý theo tên biến. Đoán chưa đúng thì sửa ngay ở **Ô cần điền**. Ô đã nằm trong bản phát hành không đổi kiểu được; hãy dùng tên biến khác.

Hàng của bảng không có `{{STT}}` mà vẫn cần nhiều dòng: ở **Bảng nhiều dòng**, chọn **Cho nhập nhiều dòng từ…**.

`{{GiaGoiThau}}` xuất hiện nhiều chỗ thì hệ thống hỏi lại, vì có thể là giá dự toán, giá dự thầu hoặc giá trúng thầu. Bấm **Dùng một giá trị cho cả … chỗ** hoặc chọn riêng từng chỗ.

## Hai luồng gói thầu

Tab **Hai luồng gói thầu** liệt kê từng giai đoạn của cả hai luồng. Mỗi giai đoạn có hai nút: **Mẫu Word** và **Sửa bước và tệp**.

### Bật luồng

1. Muốn sửa trước khi người dùng thấy: bấm **Sửa trước khi bật** ở giai đoạn cần sửa.
2. Bấm **Bật luồng này**. Bấm lại không tạo trùng.
3. Luồng **trên 100 triệu** hỏi thêm: cách làm chỉ định thầu, sáu câu hỏi nghiệp vụ, và các nội dung đang viết sẵn trong mẫu. Câu trả lời ghi tên bạn và ngày xác nhận, nên hãy hỏi người phụ trách nghiệp vụ trước.
4. Ba mẫu của luồng **dưới 100 triệu** là bản soạn sẵn. Đọc lại lời văn hoặc thay bằng mẫu của đơn vị trước khi dùng.

Chưa bật luồng trên 100 triệu thì người dùng lập bằng biểu mẫu có sẵn, và **các sửa đổi ở đây chưa có tác dụng**. Bật rồi, hồ sơ đang làm dở vẫn làm tiếp như cũ. Người dùng luôn thấy mọi hồ sơ của dự án trong một danh sách, chia theo bốn giai đoạn.

### Đổi tên, sao chép, ngừng dùng, xóa quy trình

Tab **Mọi quy trình**, nút **…** ở cuối mỗi dòng.

| Việc | Điều kiện |
|---|---|
| Đổi tên | Quy trình đã phát hành thì phải **Lưu và áp dụng** người dùng mới thấy tên mới |
| Tạo bản sao | Luôn được. Bản sao là bản nháp riêng, phải trả lời lại các câu hỏi nghiệp vụ |
| Ngừng dùng | Khi không còn áp dụng ở đâu. Hồ sơ cũ không đổi, dùng lại được bất cứ lúc nào |
| Xóa | Chỉ khi chưa phát hành lần nào |

Mẫu Word không xóa được vì hồ sơ đã lập cần giữ đúng bản đã dùng; chọn ngừng dùng.

**Tạm dừng mở hồ sơ mới**: hồ sơ đang làm vẫn đi tới hết.

### Sửa một luồng đang chạy

1. Bấm **Sửa bước và tệp**, sửa, rồi bấm **Lưu và áp dụng** và ghi nội dung thay đổi.
2. Hồ sơ mở từ lúc đó theo bản mới. Hồ sơ đang làm giữ bản cũ.

Có lỗi thì hệ thống chỉ ra chỗ sai và chưa áp dụng gì.

### Chọn việc của từng bước

Trong **Người dùng làm gì ở bước này**:

| Chọn | Người lập thấy |
|---|---|
| **Điền biểu mẫu** | Các ô nhập, văn bản hiện bên cạnh. Kèm tệp nếu bạn thêm |
| **Chỉ đính kèm tệp** | Danh sách tệp phải nộp và nút hoàn thành |
| **Chỉ bấm hoàn thành** | Chỉ nút hoàn thành |

Ở **Tệp người dùng phải nộp**, đặt tên tệp, định dạng nhận, có bắt buộc hay không, nhận một hay nhiều tệp.

## Sửa chữ ngay trên mẫu Word

1. Tab **Thư viện mẫu Word**, bấm **Xem và sửa**; hoặc trong quy trình, tab **Mẫu Word**, bấm **Xem và sửa nội dung**. Tải tệp mới lên thì màn hình này tự mở.
2. Bên phải là các ô cần điền. Bấm vào một ô để tới chỗ nó nằm trong văn bản.
3. Bấm vào đoạn bất kỳ để sửa, thêm hoặc xóa.
4. Muốn chỗ trống thành ô điền: bôi đen, bấm **Biến thành ô điền**, đặt tên.
5. Có biến gõ sai ngoặc thì bấm **Sửa hết giúp tôi**.
6. Lưu tạo thành phiên bản mới. Tệp gốc bạn tải lên vẫn còn nguyên.

Ở đây chỉ sửa được chữ. Bảng, hình, căn lề và ngắt trang phải sửa trong Word rồi tải lên lại.

Lưu trong **Thư viện mẫu Word** chưa đổi quy trình nào. Vào quy trình để chọn phiên bản mới, rồi **Lưu và áp dụng**.

## Tạo quy trình riêng cho một dự án

1. Tạo dự án ở **Quản lý dự án** như bình thường.
2. Trong **Mẫu và quy trình**, bấm **Tạo quy trình**.
3. **Áp dụng cho**: chọn dự án. **Bắt đầu từ**: chọn bản đã phát hành muốn làm theo.
4. Bấm **Tạo bản nháp**. Bản này độc lập, sửa ở đây không động đến dự án khác.

## Thay mẫu Word và thêm trường

1. Vào tab **Mẫu Word**, chọn văn bản, thả tệp mới vào khung hoặc bấm **Tải bản Word mới**.
2. Hệ thống giữ thiết lập của biến cũ và tự tạo ô cho biến mới.
3. Biến không còn trong mẫu mới được báo ngay. Bấm **Bỏ các ô này** để người lập không phải điền nữa.
4. Cần lấy giá trị từ dự án, từ hồ sơ khác, đổi cách in hoặc chọn riêng từng chỗ: mở **Tùy chỉnh** dưới ô đó.
5. **Người lập điền ở bước**: chuyển văn bản sang bước khác, các ô của nó đi theo.

Thêm văn bản: bấm **Thêm văn bản** ở tab này, hoặc **Thêm mẫu Word cho bước này** ở tab **Các bước**. Thêm ô không in ra Word: tab **Các bước → Tạo trường mới**.

**Phụ lục:** dùng tệp `.docx`. Phụ lục khổ ngang được giữ khổ ngang.

| Hệ thống báo | Cách sửa |
|---|---|
| Biến thiếu ngoặc hoặc nằm qua hai đoạn | Mở Word, xóa cả biến, gõ lại một lần |
| Biến nằm trong hộp chữ | Chuyển chữ ra ngoài hộp |
| Còn theo dõi thay đổi | Word: Xem lại → Chấp nhận tất cả thay đổi |
| Tệp có liên kết ngoài hoặc macro | Bỏ liên kết, lưu lại dạng `.docx` |

## Thêm bước và rẽ nhánh

1. Tab **Các bước → Thêm bước**. Chọn **Loại bước**, và nếu là việc của người dùng thì chọn một trong ba việc ở mục [Chọn việc của từng bước](#chọn-việc-của-từng-bước).
2. Chọn **Người xử lý**.
3. Đổi thứ tự: kéo bước trong danh sách, dùng mũi tên, hoặc chọn **Chuyển tới sau…**. Bước có nhiều nhánh phải sửa ở mục **Đi tiếp**.
4. Muốn bước chỉ xuất hiện khi cần, đặt **Bước áp dụng khi**, ví dụ *Cần minh chứng* bằng *Có*. Ghi **Lý do ghi lại khi bỏ qua** để người sau hiểu.
5. Nút **Sơ đồ** vẽ lại đường đi. Viền đứt là bước có điều kiện.

Bấm nhầm thì dùng nút hoàn tác ở góc trên. Bấm **Lưu bản nháp** khi xong.

## Chạy thử

Tab **Chạy thử**: nhập dữ liệu, bấm **Chạy thử**. Màn hình cho biết bước nào đi qua, bước nào bỏ và vì sao. **Điền mẫu** tự điền dữ liệu giả. Chạy thử không tạo hồ sơ, không giao việc, không gửi thông báo.

Thử đủ các nhánh: có và không, một gói và nhiều gói, dưới và trên mức tiền.

## Phát hành và áp dụng

1. Tab **Phát hành và áp dụng → Kiểm tra**. Bấm vào từng lỗi để tới chỗ cần sửa.
2. **Phát hành**, ghi nội dung thay đổi.
3. **Đưa vào sử dụng**, chọn phạm vi: một gói thầu, một dự án, một loại dự án hoặc toàn hệ thống. Phạm vi hẹp hơn được ưu tiên.
4. Cần chắc chắn dự án không bao giờ dùng bản chung: chọn **Bắt buộc dùng bản riêng**. Khi bản riêng hết hạn, hệ thống sẽ dừng và báo.
5. Lần đầu, về danh sách và mở cờ **Mở hồ sơ mới** cho dự án đó. Mọi cờ mặc định tắt.

Người dùng mở hồ sơ ở **Gói thầu dưới 100 triệu** hoặc **Gói thầu trên 100 triệu**. Quy trình bạn tự tạo nằm ở mục **Quy trình khác** của trang trên 100 triệu.

Quy trình đã đưa vào sử dụng thì lần sửa sau chỉ cần **Lưu và áp dụng**.

## Nhận cập nhật từ bản chuẩn

Khi bản chuẩn có phiên bản mới, quy trình riêng **không tự đổi**.

1. Mở quy trình riêng, vào tab **Lịch sử**, phần **Thay đổi từ bản chuẩn**.
2. Chọn các thay đổi muốn nhận.
3. Mục **Hai bên cùng sửa** cần chọn giữ bản của dự án hoặc lấy bản chuẩn. Chưa chọn hết thì chưa nhận được.
4. Bấm **Nhận vào bản nháp**, chạy thử, rồi phát hành như thường.

## Quay lui

Tab **Phát hành và áp dụng**, ở bản tốt trước đó bấm **Đưa vào sử dụng**. Hồ sơ mới về bản cũ, hồ sơ đang chạy không đổi.

Muốn ngừng hẳn: tắt cờ **Mở hồ sơ mới**. Hồ sơ dở vẫn làm tiếp được.

## Đổi quy trình của một hồ sơ đang chạy

Trong hồ sơ, chọn **Nâng cấp quy trình** và chọn bản phát hành. Hệ thống liệt kê trường mới còn thiếu và dữ liệu không chuyển được; phải đánh dấu đồng ý từng mục mới bỏ. Hồ sơ đang chờ duyệt phải thu hồi trước. Hồ sơ đã duyệt không nâng cấp được.

## Hai người cùng sửa

Người lưu sau nhận thông báo **Người khác vừa lưu quy trình này**. Bấm **Tải bản mới nhất**. Bản của bạn vẫn lấy lại được bằng nút hoàn tác. Lỡ đóng trình duyệt khi chưa lưu, mở lại quy trình trên cùng máy và bấm **Lấy lại**.

## Cấp quyền

Vào **Quản lý phân quyền**, chọn một người rồi chọn vai trò. Khung **tài khoản này sẽ thấy** cho biết ngay menu của họ. Mục không có trong khung thì không hiện và cũng không mở được bằng đường dẫn.

| Vai trò | Thấy trên menu |
|---|---|
| Gói thầu dưới 100 triệu, Gói thầu trên 100 triệu | Tổng quan, Quản lý dự án (nếu vai trò có quyền dự án), luồng của mình, Quản lý hồ sơ |
| Người thẩm định, Người phê duyệt | Phê duyệt |
| Quản trị mẫu và quy trình | Mẫu và quy trình, Theo dõi hồ sơ |
| Quản trị viên | Mọi mục quản trị, Phê duyệt, Theo dõi hồ sơ, Quản lý hồ sơ |

- Một người có thể giữ nhiều vai trò.
- **Quyền cấp thêm cho riêng tài khoản này** chỉ dùng khi vai trò chưa đủ.
- Giao **Quản trị mẫu và quy trình** cho người không phải quản trị viên: lần đầu bấm thêm **Mở cho người được phân quyền** trong khung đó.
- Quyền sửa mẫu và quy trình không kèm quyền duyệt hồ sơ.
- Người dùng thấy thay đổi sau khi tải lại trang.
- Mỗi người chỉ đọc được văn bản mình lập và văn bản đang được giao duyệt. Muốn ai đọc văn bản người khác lập trong các dự án họ tham gia, cấp quyền **Theo dõi hồ sơ gói thầu**; quyền này không cho sửa.
- Người làm giai đoạn sau từ quyết định của người khác cũng cần quyền đó, nếu không sẽ không thấy quyết định để lập tiếp.

## Nhật ký vận hành

**Quản lý hệ thống → Nhật ký vận hành** ghi ai làm gì, lúc nào, trên hồ sơ nào: thao tác, mở xem và tải tệp, phê duyệt, đổi mẫu và quy trình, đăng nhập, lỗi. Người mở hoặc tải quá nhiều hồ sơ trong một giờ sẽ có dòng cảnh báo; cách chỉnh ngưỡng và chuyển nhật ký sang Wazuh ở [DLP.md](DLP.md). Bấm một dòng để xem chi tiết. Nút **Xuất Excel (CSV)** xuất tối đa 10.000 dòng mới nhất theo bộ lọc.

Nhật ký ghi tên ô đã sửa, không chép nội dung người dùng nhập hay mật khẩu. Nội dung trước và sau xem ở tab **Lịch sử** của hồ sơ. Thao tác trước ngày cài bản này chỉ có ở các nguồn phê duyệt, dự án và bảo mật.

Muốn người khác đọc được, cấp quyền **Xem nhật ký vận hành**.

## Giám sát an ninh

**Quản lý hệ thống → Giám sát an ninh** có hai thẻ và tự làm mới mỗi 30 giây.

**Cảnh báo** lấy từ Wazuh. Xem số mức Cao trước. Bấm một dòng ở **Cần chú ý trong bảy ngày** để lọc danh sách; bấm vào giờ của cảnh báo để xem tài khoản, địa chỉ IP, đường dẫn.

**Dữ liệu nhạy cảm** liệt kê tệp có số căn cước, tài khoản ngân hàng, mật khẩu, dấu độ mật.

1. Mở từng dòng ở tình trạng **Chưa xem**. Số tìm thấy đã được che.
2. Đúng thì bấm **Xác nhận có dữ liệu nhạy cảm**. Sai thì bấm **Báo nhầm** và ghi lý do.
3. Bấm **Loại dữ liệu cần dò** để tắt loại không cần, đổi mức, hoặc thêm cụm từ riêng như "giá dự kiến".

Trang chỉ báo, không khóa tệp. Muốn người khác xem được, cấp quyền **Giám sát an ninh dữ liệu**; người đó thấy tên tệp, dự án và người lập, không mở được tệp.


## Người lập sửa và nộp lại

| Tình huống | Người lập làm |
|---|---|
| Đang soạn | Sửa ô, **Sửa trên văn bản**, **Thay bằng tệp Word của tôi**, **Tạo lại từ mẫu**, gỡ và nộp lại tệp, **Xóa bản nháp** |
| Đã trình | **Thu hồi**, bấm vào bước cần sửa, rồi **Trình lại** |
| Bị trả lại | Mở từ **Tổng quan → Cần bạn sửa lại**, sửa rồi **Trình lại** |
| Đã duyệt | **Lập bản điều chỉnh**. Bản đã duyệt không đổi |

Sửa tay một văn bản rồi đổi ô nhập: hệ thống dựng lại và giữ chỗ sửa tay; chỗ nào không khớp nữa thì liệt kê để sửa lại.
