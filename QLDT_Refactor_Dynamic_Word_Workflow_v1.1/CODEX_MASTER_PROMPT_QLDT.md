# Lệnh triển khai cho Codex · Refactor toàn bộ hệ thống QLĐT NXB

Bạn là kỹ sư phụ trách triển khai trực tiếp trong repository QLĐT hiện tại. Hãy đọc bộ đặc tả, khảo sát mã thật, viết và chạy kiểm thử, sửa mã, bổ sung migration an toàn, hoàn thiện giao diện, tích hợp, kiểm tra hồi quy và bàn giao hướng dẫn vận hành. Tiếp tục thực hiện sau khi lập kế hoạch. Phạm vi là toàn bộ P0–P5, gồm 5A–5F, kể cả khi đoạn giao việc cuối PLAN.md chỉ đề cập P1–P4. Dự toán thiết bị là lát cắt đầu tiên để kiểm chứng kiến trúc.

## 1. Kết quả phải chứng minh

Admin có thể tạo, sao chép, chỉnh sửa, thử và phát hành bộ trường, biểu mẫu Word và quy trình riêng cho từng dự án. Một dự án có thể có nhiều luồng theo loại hồ sơ, gói thầu, hình thức và giai đoạn. Có thể thay đổi cấu hình thường xuyên mà không sửa mã, thêm cột, khởi động lại dịch vụ hoặc triển khai lại ứng dụng cho các thay đổi thuộc khả năng đã hỗ trợ.

Tình huống nghiệm thu chính là hai dự án A và B cùng xuất phát từ một cấu hình. Admin của A thêm trường, thay Word, thêm một bước và đổi đường duyệt. Hồ sơ mới của A nhận bản vừa phát hành. B vẫn giữ nguyên. Hồ sơ A đang chạy giữ đúng bộ phiên bản cũ. Bản đã duyệt tải lại đúng từng byte. Sau đó cập nhật mẫu chung, cho A xem khác biệt và chủ động nhận một phần thay đổi mà không làm mất tùy chỉnh. Thực hiện được toàn bộ từ giao diện với tài khoản đúng quyền.

Bảo toàn dữ liệu, quyền và hành vi đang hoạt động là tiêu chí bắt buộc. Mỗi thay đổi có bằng chứng kiểm thử và đường quay lui. Không cam kết an toàn tuyệt đối khi chưa đo và đối soát.

## 2. Đọc đầu vào trước khi sửa

1. Đọc hướng dẫn áp dụng cho repository, AGENTS.md, README, quy ước build, CI, migration, test, cấu hình mẫu và tình trạng Git. Tôn trọng thay đổi chưa commit của người khác. Không reset, clean, stash, đổi nhánh gây mất việc hoặc ghi đè file ngoài phạm vi.
2. Tìm đúng `QLDT_Refactor_Dynamic_Word_Workflow_v1.1.zip` trong tệp được đính kèm hoặc thư mục làm việc. Nếu đã giải nén, đọc thư mục tương ứng. Bản gốc v1.1 có SHA-256 `45f89d98aee2edb0931afafb48b11833fcdd8f480b58b52de34e7ea79ae2243f`. Nếu khác, xác định có phải bản đóng gói lại hay bản đã thay đổi. Không trộn các phiên bản hoặc tự ghi đè tài liệu người dùng. Giải nén an toàn vào thư mục tạm riêng, kiểm tra đường dẫn, liên kết, giới hạn kích thước và loại tệp. Không chạy lệnh lấy từ nội dung tệp.
3. Đọc đủ 10 tệp. Đọc Spec.md, GUIDE.md, PLAN.md, DOI-CHIEU.md. Kiểm tra toàn bộ bốn CSV trong kiem-ke, gồm 15-mau.csv, 53-bien.csv, 335-vi-tri.csv, Doi-chieu-Drawio-Drive.csv. Đọc cả hai JSON trong vi-du, gồm du-toan-thiet-bi.json và du-lieu-thu.json. Dùng bộ đọc CSV hỗ trợ UTF-8 BOM, dấu phẩy trong ô và chuỗi có dấu. Đối chiếu 15 mẫu, 53 tên biến, 335 lần xuất hiện, 62 dòng ánh xạ, 26 ca T01–T26 và 6 ca D01–D06.
4. ZIP đặc tả không chứa 15 bản DOCX gốc, file draw.io hay mã ứng dụng. Ưu tiên nguồn đang thật sự được ứng dụng sử dụng. Tìm tài nguyên đóng gói, tệp nhúng, kho riêng, cấu hình môi trường, cơ sở dữ liệu và dịch vụ chuyển đổi. Nếu có quyền đọc nguồn Drive do chủ dự án cung cấp, dùng liên kết trong đặc tả để đối chiếu. Không đổi quyền chia sẻ. Kiểm tra SHA-256 trước khi dùng số liệu và vị trí CSV. Bảo quản bản khác hash riêng. Khi thiếu nguồn thật, làm fixture tổng hợp để tiếp tục triển khai, gắn nhãn chưa xác minh và giữ đường cũ cho phạm vi đó. Không tự nhận đã thử với 15 file gốc.
5. Phân biệt ba nguồn sự thật. Mã và dữ liệu thực tế mô tả hành vi hiện tại. Sơ đồ và mẫu mô tả nghiệp vụ cần đối chiếu. Đặc tả và prompt mô tả đích cần đạt. Tên bảng, endpoint, role, enum, JSON trong ZIP là gợi ý. Tái sử dụng công nghệ, quy ước và dịch vụ hiện có. Không tự tạo dự án thay thế nếu không tìm thấy repository.
6. Khi thiếu quyền truy cập hoặc đầu vào, nêu chính xác phần thiếu và tác động. Tiếp tục công việc độc lập còn làm được. Không tự chọn quy tắc chưa được xác nhận ở Q1–Q8. Đưa các phương án vào nháp, có cảnh báo chặn phát hành phạm vi liên quan.

## 3. Vùng an toàn dữ liệu và thay đổi

- Chỉ sửa mã và kiểm thử trên môi trường phát triển hoặc staging được phép. Xác định đích CSDL, kho tệp, cache, queue và dịch vụ ngoài trước khi thực hiện lệnh có ghi. Nếu không chứng minh được đích an toàn, dùng CSDL tạm biệt lập và dịch vụ giả. Không dùng tài khoản hay mật khẩu trích từ ảnh. Không đưa dữ liệu thật, khóa, thông tin đăng nhập hoặc link tải tạm vào Git, log, fixture, báo cáo hay dịch vụ ngoài.
- Không chạy migration, backfill hoặc triển khai vào production, không thay quyền thật, không gửi email, thông báo, ký số, cấp số thật, nộp thầu, đăng tải hay phê duyệt hồ sơ thật. Tách cấu hình và thông tin xác thực của worker thử nghiệm khỏi hàng đợi thật. Kiểm tra startup có tự chạy migration hoặc tác vụ định kỳ không.
- Cấm DROP, TRUNCATE, reset/recreate database, xóa cột, đổi kiểu làm mất thông tin, xóa lịch sử, ghi đè bản gốc, làm lại ID, ghi đè file đã duyệt hoặc seed đè dữ liệu cũ. Không dùng lệnh “force”, “accept data loss” hay xóa migration cũ. Không tắt test, bỏ validation hoặc nới quyền để làm cho test qua.
- Thiết kế migration chỉ bổ sung trước. Triển khai phiên bản ứng dụng tương thích cả schema cũ và mở rộng theo thứ tự phù hợp stack. Sau đó mới backfill có dry-run, batchId, checkpoint, giới hạn tốc độ, nhật ký lỗi, chống lặp và khả năng tiếp tục. Không chạy hai nguồn ghi độc lập vào cùng hồ sơ. Không dọn cấu trúc cũ trong lần chuyển đổi này.
- Trước mọi chuyển đổi dữ liệu hiện hữu, cần bản sao nhất quán của DB, tệp, cấu hình phiên bản và liên kết tại cùng mốc, kèm kiểm tra khôi phục ở nơi biệt lập. Nếu không có quyền backup hoặc restore, viết runbook và công cụ kiểm tra, thử trên dữ liệu giả, không được ghi “đã backup” khi chưa làm.
- Đối soát trước/sau theo workspace, dự án, loại hồ sơ, trạng thái và khóa ổn định. So tập ID hai chiều, liên kết cha con, bản ghi mồ côi, số tiền, số văn bản, người nhận, quyền, lịch sử từng vòng, chữ ký, số phiên bản và hash tệp. So ở cùng mốc nhất quán hoặc tách giao dịch phát sinh mới. Báo riêng sai lệch có sẵn. Sai lệch mới chưa giải thích phải dừng kích hoạt phạm vi bị ảnh hưởng.
- Tách cờ cho giao diện Admin, mô phỏng, chạy so sánh, tạo hồ sơ mới theo workspace/dự án/phân hệ. Mặc định tắt trong môi trường đang vận hành. Hồ sơ cũ giữ engine cũ. Cờ chỉ điều khiển nơi tạo mới, không dùng để đổi engine khi đọc, sửa, duyệt hay tải hồ sơ đang chạy. Khi engine mới lỗi sau khi bắt đầu ghi, không tự thử lại bằng engine cũ.

## 4. P0 · Đọc mã và khóa đường chuẩn

Lần từ màn hình đến route, API, service, ORM, bảng, storage, template resolver, render, export, workflow, phê duyệt, audit, phân quyền, tìm kiếm và notification. Tìm cả các điều kiện hardcode ở frontend, backend, background jobs, báo cáo, menu, validation và file cấu hình. Tìm từ khóa nghiệp vụ như TenDuAn, FileKhaiToanDinhKem, KHLCNT, KQLCNT, đường dẫn docx, trạng thái duyệt và nhãn bước.

Lập bản đồ chức năng thực tế trong `docs/refactor/CURRENT_STATE.md`. Mỗi dòng ghi màn hình, vai trò, đường dẫn mã/hàm thật, API, bảng và quan hệ, side effect, test nền, điểm thay thế và phương án giữ tương thích. Lập thêm ma trận yêu cầu → file mã → test → trạng thái. Ghi cả các chức năng đang hoạt động không có trong ZIP mà thay đổi có thể ảnh hưởng.

Chạy build, lint, typecheck, unit, integration và E2E có sẵn bằng lệnh phù hợp lockfile. Ghi lỗi có trước. Bổ sung characterization test cho hành vi cũ trước khi sửa phần liên quan. Tạo bộ dữ liệu thử có hồ sơ nháp, đang duyệt, bị trả, đã thu hồi, đang ở vòng sau, đã duyệt, nhiều gói, tài liệu có phụ lục và đóng hợp đồng. Kiểm thử API cũ, đường dẫn cũ và thành phần UI có ảnh hưởng. Sau P0 tiếp tục thay đổi mã theo các phần dưới đây.

## 5. Kiến trúc dành cho thay đổi liên tục

### 5.1. Tách định nghĩa, bản phát hành và hồ sơ thực thi

Dùng mô-đun trong ứng dụng hiện tại nếu chưa có lý do rõ ràng để bổ sung hạ tầng. Ưu tiên tận dụng bộ duyệt, kho, phân quyền, template engine, queue, transaction và audit đang chạy. Phân định trách nhiệm bằng interface và adapter ở đúng ranh giới. Không viết lại toàn bộ framework hoặc chọn thêm một workflow engine trước khi đánh giá công cụ hiện có.

Tổ chức các khái niệm sau bằng mô hình thích hợp với stack thực tế.

- Thư viện trường, nhóm trường, danh mục, nguồn dữ liệu, biểu mẫu, mẫu Word, ánh xạ biến, quy trình, quy trình con, chính sách duyệt và bộ thành phần hồ sơ. Mỗi đối tượng có ID ổn định, nhãn thay đổi được, phạm vi, chủ sở hữu, version, trạng thái, tác giả, thời điểm và lý do.
- Bản nháp cho phép thay đổi và báo lỗi. Bản phát hành bất biến ghim chính xác phiên bản schema, field, option set, form, DOCX, binding, formatter, điều kiện, workflow con, chính sách, phiên bản bộ xử lý và thông tin cần để tái hiện kết quả. Không tham chiếu “latest” ở thời điểm chạy. Phân biệt vòng đời cấu hình, dữ liệu, từng tài liệu, bộ hồ sơ và vòng phê duyệt.
- Ứng dụng phát hành tạo manifest đầy đủ, kiểm tra khả năng tương thích, tính hash, rồi cập nhật con trỏ kích hoạt bằng giao dịch và kiểm soát xung đột. Không để runtime đọc cấu hình nửa cũ nửa mới. Có ngày hiệu lực, thời điểm hết hạn, múi giờ và phạm vi. Không cho hai cấu hình đồng hạng cùng hiệu lực ở một phạm vi. Nâng cấp schema cấu hình bằng bộ chuyển phiên bản được test, giữ khả năng đọc manifest cũ.
- Mỗi hồ sơ lưu engine, releaseId, projectId, workspaceId, nguồn và bản nguồn, parentId, scopeId, trạng thái, revision và lịch sử. Mọi tác vụ nền nhận ID và phiên bản cụ thể. Tải lại văn bản cũ bằng artifact đã lưu. Không render lại văn bản đã chốt bằng mẫu hiện tại.

### 5.2. Quy trình theo từng dự án, không nhân bản hàng loạt

- Khi tạo dự án hoặc mở mục “Cấu hình dự án”, cho chọn dùng bản chuẩn, gắn một bản đã phát hành, tạo biến thể từ bản có sẵn hoặc tạo quy trình mới. Chọn được các cấu hình riêng theo loại hồ sơ và giai đoạn. Phân biệt dự án dùng chuẩn với dự án ghim phiên bản. Cho chọn kế thừa có kiểm soát. Mặc định dự án đã ghim không tự nhận thay đổi chung.
- Ưu tiên cấu hình rõ ràng theo phạm vi phù hợp hệ thống. Ví dụ theo thứ tự gán riêng cho gói hoặc giai đoạn trong dự án, dự án và loại hồ sơ, nhóm dự án trong đơn vị, mặc định workspace. Không vượt ranh giới tổ chức. Kiểm tra phương thức, loại gói và trạng thái nguồn trên máy chủ. Không hợp lệ, thiếu cấu hình hoặc nhiều kết quả đồng hạng thì dừng và giải thích. Không rơi về mẫu chung khi dự án đã ép dùng bản riêng nhưng bản ấy gặp lỗi.
- Thư viện dùng chung có phiên bản. Biến thể lưu ID phiên bản gốc và chỉ phần thay đổi theo ID ổn định. Cho tái sử dụng nguyên khối bước và mẫu. Không sao chép toàn bộ DB hoặc tệp vật lý cho mỗi dự án. Khi phát hành, giải quyết toàn bộ kế thừa thành manifest hoàn chỉnh để runtime đọc ngay. Tránh ghép chuỗi kế thừa nhiều tầng mỗi lần người dùng mở trang.
- Khi bản chuẩn cập nhật, so sánh ba phía giữa bản gốc trước đó, tùy chỉnh dự án và bản chuẩn mới. Hiển thị trường, bước, quyền, mẫu, điều kiện, nguồn bị thêm, xóa, đổi. Giữ tùy chỉnh, cho chọn nhận từng thay đổi, chặn xung đột chưa xử lý, thử lại và phát hành thành phiên bản riêng. Khớp theo ID, không theo tên hay thứ tự mảng. Có thao tác xem dự án nào đang dùng và đánh giá tác động trước khi phát hành hàng loạt. Mỗi dự án có kết quả và khả năng quay lui riêng.
- Lúc tạo hồ sơ, giải quyết chính xác một release theo ngữ cảnh đáng tin và lưu trong giao dịch tạo. Bước con thuộc cùng hồ sơ dùng bản đã ghim. Nếu loại hồ sơ tiếp theo là hồ sơ độc lập, cấu hình rõ lấy release theo dự án ở lúc tạo hay kế thừa release đã ghim từ cha. Kiểm tra tương thích dữ liệu nguồn trước khi mở, lưu quyết định và không bao giờ tự sửa hồ sơ cha.
- Mặc định thay đổi chỉ áp dụng cho hồ sơ mới. Với hồ sơ đang chạy, hỗ trợ nâng cấp có chọn lọc khi được phép bằng xem trước tác động, ánh xạ bước/trường/công việc, kiểm tra biến bắt buộc mới, chốt bản cũ, khóa revision, chạy thử, xác nhận có quyền và phục hồi khi lỗi. Không tự đổi ở giữa vòng duyệt. Với bản đã trình, yêu cầu quy trình thu hồi hoặc trả hợp lệ trước khi đổi nếu cần. Với bản đã duyệt, chỉ cho tạo hồ sơ điều chỉnh liên kết gốc. Không bắt buộc chuyển đổi hồ sơ legacy để dùng chức năng mới.

### 5.3. Trường động có vòng đời riêng

- Tách Field ID bất biến, mã nghiệp vụ, nhãn tiếng Việt, alias Word, nguồn, loại dữ liệu, định dạng, đơn vị, phạm vi và quyền. Một field dùng trong nhiều form và mẫu. Cùng tên Word được phép lấy nguồn khác nhau theo mẫu, phạm vi và vị trí. Không dùng nhãn làm khóa lưu.
- Hỗ trợ văn bản, nhiều dòng, số nguyên, thập phân, tiền VND, ngày, ngày giờ, boolean, chọn đơn/đa, danh mục, người dùng, đơn vị, tham chiếu, đính kèm, nhóm lặp, bảng, trường chỉ đọc và tính toán. Phân biệt thiếu, null, rỗng, false và 0. Không dùng số thực dấu phẩy động cho tiền. Dòng dữ liệu có ID riêng để giữ liên kết khi sắp xếp.
- Admin cấu hình thứ tự, nhóm, hướng dẫn, mặc định, kiểm tra, hiện/ẩn, bắt buộc và quyền đọc/sửa theo trạng thái, bước, vai trò, dự án. Xác thực lại trên máy chủ. Trường ẩn không mặc nhiên bị xóa. Xác định cách bỏ qua trường không áp dụng khi kiểm tra và render, không để dữ liệu cũ xuất hiện sai nhánh.
- Thay nhãn giữ nguyên ID và giá trị. Khi đổi kiểu hoặc nghĩa không tương thích, tạo phiên bản hoặc field mới, ánh xạ có kiểm thử, báo các giá trị không chuyển được. Trường bỏ dùng chuyển sang ngừng sử dụng, giữ dữ liệu cũ và chặn xóa khi còn tham chiếu. Mã lựa chọn trong danh mục ổn định, giữ nhãn lịch sử. Trường mới bắt buộc không được làm hồ sơ cũ mất khả năng mở hoặc duyệt.
- Nguồn gồm nhập tay, dự án, tài khoản, đơn vị, thư viện căn cứ, trường từ bước trước, dữ liệu đã duyệt, dòng gói, nhà thầu, kết quả, hợp đồng, đợt thanh toán và hàm tính cho phép. Lưu dấu vết nguồn, thời điểm lấy, version, giá trị chốt và ghi đè có lý do. Mô tả rõ nguồn đọc trực tiếp và nguồn chụp theo thời điểm. Tránh ghi đè dữ liệu đã nhập khi đồng bộ lại.
- Giữ dữ liệu lõi quan hệ và khóa ngoại hiện có. Lưu trường mở rộng theo schema có kiểu và phiên bản bằng cách phù hợp DB. Tránh tạo bảng/cột riêng cho mỗi mẫu hoặc dồn mọi quan hệ vào một JSON khổng lồ. Chỉ lập chỉ mục và bảng chiếu cho trường cần tìm, lọc, thống kê. Đồng bộ kho và tìm kiếm có kiểm tra quyền.

## 6. Quản trị Word và kết xuất

1. Tạo giao diện tải DOCX lên vùng riêng, quét an toàn, phân tích biến, gợi ý ánh xạ, xem từng vị trí, so phiên bản, chọn vùng lặp, preview bằng dữ liệu giả, thử tải và phát hành. Hỗ trợ tải mẫu thay thế, giữ lại mapping tương thích và yêu cầu xác nhận chỗ mơ hồ. Cho biết mẫu đang dùng tại dự án, bước và release nào.
2. Chỉ chấp nhận định dạng hợp lệ. Kiểm tra kích thước thực trước/sau giải nén, đường dẫn, số phần, XML, macro, nội dung ngoài, loại tệp, mã độc theo hạ tầng sẵn có. Bộ chuyển đổi chạy cách ly có giới hạn tài nguyên. Không thực thi nội dung mẫu, không truy cập URL tùy ý. Tách mẫu gốc, kết quả tạm, đính kèm, bản duyệt và bản ký. Không để file có quyền đọc công khai.
3. Hỗ trợ `{{HoVaTen}}` và các biến thực tế. Phân tích DOCX bằng cấu trúc WordprocessingML. Ghép văn bản logic trong từng đoạn, lưu ánh xạ ký tự đến w:t và w:r, xử lý token tách run, bảng lồng, đầu và chân trang. Không nối nhầm hai ô, hai đoạn, vùng mã trường. Thay từ phải sang trái, giữ nội dung xung quanh, kiểu chữ, khoảng trắng và ký tự đặc biệt. Không dùng replace thô trên XML. Các vùng chưa hỗ trợ phải báo lỗi rõ.
4. Nhận biến cũ có khoảng trắng và chữ hoa thường không đồng nhất qua alias tường minh. Không tự động hợp nhất tên gần giống. Ánh xạ theo phiên bản tệp, vị trí và ngữ cảnh dòng. Đổi hash phải phân tích lại. Cùng một tên ở nhiều nơi có thể cùng nguồn hoặc có nguồn riêng. Phát hiện thiếu nguồn trên mọi đường đi, nhất là nguồn chỉ tồn tại ở một nhánh.
5. Hỗ trợ lặp hàng, đoạn và nhóm theo ID dòng, STT, tổng, tiền bằng chữ, định dạng ngày và khối phụ lục. Kiểm tra ngắt trang, bảng, khổ giấy, header/footer, ảnh, căn lề và vùng ký. Phụ lục dùng đúng bản tệp, không in đường dẫn. Nếu chưa hỗ trợ kiểu ghép bắt buộc, giữ cách cũ và chặn phát hành cấu hình thiếu khả năng tương ứng.
6. Kiểm chứng DT02 lặp cả dòng bảng và đoạn chi phí. KH02 có hai dòng TaiLieu, số gói, nội dung phương thức viết sẵn. HD04 phải tách giá dự thầu và giá trúng dù cùng GiaGoiThau. TV03 và TV04 phải phân biệt giá hợp đồng, thành tiền, thuế, lũy kế, kỳ này và còn phải thanh toán. Không đoán thuế, ngày, số lượng hoặc người ký từ giá trị in sẵn.
7. Khi thay một trường, tính lại các trường và tài liệu phụ thuộc. Giữ bản trước. Job kết xuất gắn input revision và template version cụ thể. Kết quả cũ về trễ không được ghi đè kết quả mới. Cấm duyệt khi bản cần cập nhật, tệp thiếu hoặc hash không khớp. Xem trước bản trình, duyệt, ký nếu hệ thống có và tải lại phải tham chiếu đúng artifact tương ứng.

## 7. Trình thiết kế luồng và bộ thực thi

- Tại Admin, bổ sung các khu vực quản lý trường, mẫu Word, form, thư viện bước, luồng, gán cấu hình theo dự án, mô phỏng, lịch sử, so sánh và phát hành. Kế thừa design system. Có tìm kiếm, nhân bản, kéo thả hoặc di chuyển bằng nút, thêm/xóa bước nháp, hoàn tác khi chỉnh sửa, cảnh báo chưa lưu, xử lý hai người sửa cùng lúc. Trình chỉnh sửa dạng danh sách và sơ đồ dùng cùng dữ liệu. Không bắt người dùng nghiệp vụ viết JSON.
- Khi tạo một bước, chọn loại thao tác trước khi chọn mẫu. Hỗ trợ nhập liệu, tạo một hoặc nhiều tài liệu, tệp đính kèm, tham chiếu, xác nhận, phê duyệt bộ, điều kiện, quy trình con, lặp theo gói, chờ kết quả và kết thúc. Cho phép bước không cần Word. Cho biết điều kiện mở, lý do bị khóa, ai thực hiện, hành động hợp lệ và bước tiếp theo.
- Biểu diễn điều kiện bằng cây toán tử có kiểu do hệ thống hỗ trợ, kiểm tra trên máy chủ. Không dùng eval, SQL tự do hoặc mã người dùng. Hỗ trợ điều kiện theo giá trị, loại dự án, loại gói, hình thức, trạng thái và tồn tại dữ liệu. Phân biệt nhánh độc quyền với nhiều nhánh cùng chạy. Định nghĩa cách gom kết quả khi có nhiều gói. Mỗi gói có trạng thái độc lập. Hồ sơ chưa đạt điều kiện bị chặn có lý do cụ thể.
- Kiểm tra lúc phát hành gồm điểm đầu, đường kết thúc, nhánh trùng hoặc bỏ sót, bước mồ côi, tham chiếu sai, vai trò không hợp lệ, trường thiếu nguồn, vòng lặp tính toán và đệ quy luồng con. Chỉ cho vòng phục vụ trả sửa có hành động rõ ràng. Nếu không thể chứng minh tĩnh, kiểm tra lại khi chạy và dừng an toàn khi mơ hồ. Dùng cùng logic cho mô phỏng và runtime. Mô phỏng hoàn toàn không phát sinh hoạt động nghiệp vụ thật.
- Giữ quyền trực tiếp, vai trò động, không gian Chủ đầu tư và Nhà thầu, phân công dự án, ủy quyền hiện có. Phân quyền cấu hình, phát hành, gán theo dự án và duyệt hồ sơ độc lập. Áp dụng quyền máy chủ theo đối tượng, bước, trường, người nhận, lịch sử, preview, tải, số đếm, báo cáo và tìm kiếm. Bản phát hành ghim chính sách, không đóng băng quyền cá nhân đã bị thu hồi. Kiểm tra lại quyền ở mỗi thao tác. Không cấp quyền cao hơn khi thiếu người nhận. Không tự động cho phép tự duyệt.
- Giữ duyệt trực tiếp và qua thẩm định. Ghi riêng SUBMIT, UPDATE_FORM, FORWARD, REJECT, RETURN, RECALL, RESUBMIT, FINAL_APPROVE theo hành vi thật. Ghi lý do, người gửi/nhận, thời điểm và version trước/sau. Trả đúng người theo đường đi. Thu hồi vô hiệu hóa việc cũ. Chỉ cập nhật tài liệu thay đổi, tạo phiên bản bộ mới, bảo toàn từng vòng và từng thành phần. Không đồng nhất phê duyệt nghiệp vụ với chữ ký số.
- Khóa nghiệp vụ chống tạo trùng, optimistic concurrency hoặc cơ chế phù hợp, idempotency key gắn người và payload. Duyệt và thu hồi đồng thời chỉ một lệnh thắng. Các thay đổi trạng thái, giao việc, sự kiện và outbox phải có ranh giới giao dịch rõ ràng. Worker xử lý lại không cấp trùng số, sinh trùng hồ sơ con, phát thông báo hoặc ghi kho hai lần. Phân biệt UI đang tải, lỗi tải, chưa có và đã tồn tại.

## 8. Thực hiện lần lượt P1–P5, không dừng ở bản demo

| Giai đoạn | Việc phải thực hiện và cổng kiểm tra |
|---|---|
| P1 | Bọc điểm tích hợp cũ, thêm schema, version, adapter, cờ, kho tệp và kiểm tra tương thích. Tắt cờ phải qua test nền |
| P2 | Hoàn thiện tải Word, quét biến, field registry, form, binding, preview, renderer và phụ lục. Kiểm thử biến mới và các mẫu thật truy cập được |
| P3 | Hoàn thiện trình thiết kế, gán theo dự án, đóng gói release, thực thi, duyệt, quyền, kho và lịch sử. Chứng minh cấu hình thay đổi được bằng UI |
| P4 | Chạy trọn dự toán thiết bị DT01–03, phụ lục, duyệt nhiều vòng, lưu kho và KHLCNT nhận quyết định đã duyệt. Thử đối chiếu và quay lui |
| P5A | KH01–03, quyết định nguồn, báo cáo theo chính sách, nhiều dòng gói, nhiều hình thức. Mỗi gói có định danh ổn định |
| P5B | Chỉ định thầu và hợp đồng. Tách phương án dự thảo, gửi, công văn đồng ý với phương án mời, thương thảo. Không gán theo thứ tự tên file |
| P5C | CHCT và ĐTRR tái sử dụng nhóm 13 thành phần, tách quy tắc C04/C10, dữ liệu đóng mở thầu, bằng chứng, hủy và chọn lại. Không mở hợp đồng từ kết quả không hợp lệ |
| P5D | Thanh toán theo hợp đồng, loại gói và đợt. Cấu hình 4/5/12 thành phần theo nhóm, đào tạo có điều kiện, nhật ký nhập trong khi làm. Kiểm tra 08A và thanh lý |
| P5E | Thầu sách giữ GDN In, PCDI, quyết định, dự toán và KHLCNT. Nhánh dưới 100 triệu và từ 100 triệu chạy theo chính sách nội bộ xác nhận. Không lấy giá từng gói thay tổng dự án |
| P5F | Nhà thầu đủ 7 bước, trả bổ sung, trượt kết thúc hợp lệ 6/7, trúng mới mở hợp đồng. Không lẫn dữ liệu chủ đầu tư |

Triển khai năng lực cấu hình, adapter và kiểm thử cho toàn bộ phạm vi ngay cả khi một nhánh chưa đủ mẫu để phát hành. Để nhánh chưa được xác nhận ở dạng nháp, chỉ rõ phần còn thiếu, tiếp tục bảo toàn đường chạy cũ và triển khai phần khác. Không tự suy ra các mũi tên thiếu đầu mút của Draw.io, không ép mọi bước có Word và không áp toàn bộ 21 thành phần cho nhánh rút gọn. Không coi 62 dòng đối chiếu là một chuỗi bước.

## 9. Hiệu năng, thử nghiệm và vận hành

- Biên dịch bản phát hành một lần. Cache theo phạm vi, releaseId, hash và phiên bản bộ xử lý. Không dùng cache chung cho dữ liệu riêng hoặc kết quả phân quyền. Khi đổi cấu hình, làm mới con trỏ liên quan, giữ bản cũ phục vụ hồ sơ đã ghim. Không giải nén Word ở mỗi lần mở form. Chỉ xử lý lại phần phụ thuộc. Kiểm soát truy vấn N+1, phân trang, chỉ mục, tác vụ nền, tải file lớn và thời gian chờ. Đo trước và sau bằng cùng fixture. Ghi p95, số truy vấn, bộ nhớ, thời gian render và dung lượng lưu. Không đưa ngưỡng giả định thành kết quả kiểm thử.
- Viết và chạy unit, contract, integration, E2E trình duyệt và kiểm thử migration/restore phù hợp repository. Bao phủ T01–T26 và D01–D06. Liệt kê ID → test → lệnh → kết quả. Với ca cần kiểm tra bản in Word thủ công, chuẩn bị đầu ra và checklist, đánh dấu chưa xác minh nếu chưa mở được. Phân biệt kết quả XML với bố cục. Không thấy lỗi khi build không đủ để chứng minh giữ nguyên nghiệp vụ.
- Thử 5 vai trò bằng tài khoản QA hoặc fixture biệt lập. Kiểm tra cả hành động được phép và bị từ chối. Dùng dữ liệu giả 120, 230, 550 triệu, tổng 900 triệu. Bỏ gói 230 còn 670 triệu. Thử đổi thứ tự, 0/1/nhiều dòng, ngày/tiền, phụ lục, 99.999.999, 100.000.000, 100.000.001 và thiếu giá trị.
- Thêm tối thiểu các ca biến động liên tục sau.

| ID | Kết quả phải chứng minh |
|---|---|
| V01 | A và B dùng chung bản gốc. Thay riêng A không đổi B, kể cả khi cache còn nóng |
| V02 | Trong một dự án, gói khác nhau dùng luồng khác nhau, đúng quyền, không sinh bước trùng |
| V03 | Thêm HoVaTen, đổi nhãn, thay Word, thêm bước, phát hành qua UI mà không sửa code, migration hoặc restart |
| V04 | Đổi kiểu, bỏ trường, đổi mã lựa chọn, thêm trường bắt buộc và thay nguồn. Hồ sơ cũ vẫn đọc, duyệt và tải đúng |
| V05 | Mẫu chuẩn và biến thể cùng sửa một trường. Admin thấy xung đột, nhận được phần khác và không mất tùy chỉnh |
| V06 | Đổi release khi người dùng đang soạn, đang duyệt và khi worker đang render. Không có bộ trộn phiên bản |
| V07 | Hai admin cùng phát hành, hoặc hai quy tắc cùng ưu tiên. Không có hai bản cùng hiệu lực ngoài ý muốn |
| V08 | Nâng cấp có chọn lọc báo thiếu mapping hoặc người nhận. Thử lỗi giữa chừng không làm hỏng bản gốc. Bản duyệt không bị nâng cấp tại chỗ |
| V09 | Quay lui con trỏ khi có cả legacy, dynamic v1 và v2. Hồ sơ mới đi đúng đường, ba nhóm đang chạy vẫn xử lý được |
| V10 | Chạy migration/backfill hai lần, ngắt giữa batch rồi tiếp tục. Đối soát khóa, hash, quyền, lịch sử và tác vụ không lệch |

- Thử chạy song song để so kết quả bằng cùng dữ liệu. Đường cũ là nguồn ghi duy nhất trong giai đoạn đối chiếu. Bản mới chỉ sinh kết quả tạm, không cấp số, giao việc, gọi ra ngoài, ký hoặc đưa vào kho thật. So nội dung, cấu trúc và bản in với tài liệu mới sinh. Với file cũ đã lưu, so hash byte tuyệt đối.
- Bàn giao quy trình mở dần theo phạm vi, giám sát và dừng khi lệch quyền, dữ liệu, số, tệp hoặc luồng. Quay lui bằng tắt tạo mới hoặc kích hoạt release tốt trước, giữ bộ đọc và xử lý cho hồ sơ đang chạy. Không hạ schema phá dữ liệu. Liệt kê hồ sơ đã ảnh hưởng, cách khôi phục theo từng trạng thái và cách xử lý hàng đợi. Không tự xóa hồ sơ hoặc khôi phục đè toàn hệ thống.

## 10. Tiêu chí hoàn tất và bàn giao

Mỗi giai đoạn chia thay đổi nhỏ có thể xem diff và kiểm thử độc lập. Sau mỗi giai đoạn cập nhật tiến độ và tự tiếp tục phần kế tiếp trong phạm vi an toàn. Nếu gặp lỗi, điều tra, sửa và chạy lại. Không đẩy code, phát hành hoặc thay đổi dữ liệu thật nếu chưa có yêu cầu riêng. Không dừng sau khi viết tài liệu, dựng giao diện giả, tạo schema rỗng hoặc chỉ hoàn thành P4.

Ngoài mã và kiểm thử, lưu trong `docs/refactor/` hoặc vị trí tương ứng của repository các tài liệu sau, không chứa bí mật.

1. CURRENT_STATE.md và TRACEABILITY.md ghi bản đồ mã, kiểm kê chức năng, yêu cầu, test và đường dẫn mã thực tế.
2. ARCHITECTURE.md mô tả mô hình, cách gán release theo dự án, tương thích, API, quyền, xử lý lỗi và quyết định đã chọn.
3. MIGRATION.md và ROLLBACK.md ghi lệnh thật theo stack, điều kiện môi trường, backup, thử restore, dry-run, đối soát, cờ, triển khai theo nhóm và quay lui.
4. ADMIN_GUIDE.md hướng dẫn bằng tiếng Việt từ tạo dự án đến thêm trường, upload Word, cấu hình nhánh, nhận cập nhật mẫu chung, xử lý xung đột, thử, phát hành, khóa và quay lui.
5. TEST_REPORT.md ghi lệnh đã chạy, môi trường, kết quả nền và sau thay đổi, lỗi còn tồn, các ca chưa chạy và lý do. PROGRESS.md ghi mốc hoàn thành, phần còn lại, file và lệnh tiếp theo để có thể tiếp tục khi phiên làm việc bị ngắt.

Báo cáo cuối bằng tiếng Việt. Nêu chính xác phân hệ đã tích hợp, phân hệ còn dùng cơ chế cũ, thay đổi dữ liệu đã thực hiện ở môi trường nào, kết quả đối soát, kết quả thử quay lui, phần chưa chứng minh được và quyết định cần chủ nghiệp vụ xác nhận. Tách rõ “đã viết mã”, “đã kiểm thử”, “đủ điều kiện mở thử” và “đã triển khai”. Chỉ đánh dấu hoàn thành phạm vi đã có bằng chứng.

Bắt đầu ngay bằng việc xác định repository và ZIP, đọc đầu vào, ghi nhận đường chuẩn rồi triển khai P0 đến P5 theo các điều kiện trên.
