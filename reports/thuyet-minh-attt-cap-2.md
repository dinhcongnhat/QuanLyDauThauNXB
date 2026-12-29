# THUYẾT MINH GIẢI PHÁP BẢO ĐẢM AN TOÀN HỆ THỐNG THÔNG TIN CẤP ĐỘ 2

> **Hệ thống:** Quản lý Dự án Đầu tư, Đấu thầu & Đặt sách (`DauThauNXB` — `https://dauthau.nxbctqg.net`, máy chủ `dauthaunxb` / `192.168.7.55` / Tailscale `100.117.203.20`)  
> **Tiêu chuẩn áp dụng:** TCVN 14423:2026 — Mục 4 (*Yêu cầu cơ bản đối với hệ thống thông tin cấp độ 2*, `4.1` → `4.15.2.3`)  
> **Ngày rà quét trực tiếp:** 17/12/2026 *(rà quét trực tiếp máy chủ, container, CSDL và mã nguồn đang vận hành)*

## MỤC LỤC

- [4.1. Quản lý rủi ro an ninh mạng](#41-quản-lý-rủi-ro-an-ninh-mạng)
- [4.2. Quản lý tài sản phần cứng](#42-quản-lý-tài-sản-phần-cứng)
  - [4.2.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần cứng](#4221-thiết-lập-và-duy-trì-hệ-thống-quản-lý-danh-mục-tài-sản-phần-cứng)
  - [4.2.2.2 Xử lý các tài sản phần cứng chưa được quản lý](#4222-xử-lý-các-tài-sản-phần-cứng-chưa-được-quản-lý)
  - [4.2.2.3 Xử lý các tài sản phần cứng khi chuyển giao](#4223-xử-lý-các-tài-sản-phần-cứng-khi-chuyển-giao)
- [4.3. Quản lý tài sản phần mềm](#43-quản-lý-tài-sản-phần-mềm)
  - [4.3.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần mềm](#4321-thiết-lập-và-duy-trì-hệ-thống-quản-lý-danh-mục-tài-sản-phần-mềm)
  - [4.3.2.2 Xử lý các tài sản phần mềm trái phép](#4322-xử-lý-các-tài-sản-phần-mềm-trái-phép)
  - [4.3.2.3 Phát triển phần mềm thuê khoán](#4323-phát-triển-phần-mềm-thuê-khoán)
- [4.4. Quản lý tài sản thông tin](#44-quản-lý-tài-sản-thông-tin)
  - [4.4.2.1 Thiết lập và duy trì quy định quản lý tài sản thông tin](#4421-thiết-lập-và-duy-trì-quy-định-quản-lý-tài-sản-thông-tin)
  - [4.4.2.2 Thiết lập và duy trì bản danh sách tài sản thông tin](#4422-thiết-lập-và-duy-trì-bản-danh-sách-tài-sản-thông-tin)
  - [4.4.2.3 Xây dựng danh sách kiểm soát truy cập tài sản thông tin](#4423-xây-dựng-danh-sách-kiểm-soát-truy-cập-tài-sản-thông-tin)
  - [4.4.2.4 Mã hóa dữ liệu](#4424-mã-hóa-dữ-liệu)
- [4.5. Cấu hình an toàn cho phần cứng và phần mềm](#45-cấu-hình-an-toàn-cho-phần-cứng-và-phần-mềm)
  - [4.5.2.1 Thiết lập và duy trì quy định, quy trình cấu hình an toàn cho tài sản phần cứng và phần mềm](#4521-thiết-lập-và-duy-trì-quy-định-quy-trình-cấu-hình-an-toàn-cho-tài-sản-phần-cứng-và-phần-mềm)
  - [4.5.2.2 Cấu hình tự động khóa phiên làm việc trên các tài sản phần cứng và phần mềm](#4522-cấu-hình-tự-động-khóa-phiên-làm-việc-trên-các-tài-sản-phần-cứng-và-phần-mềm)
- [4.6. Quản lý tài khoản và quyền truy cập tài khoản của người dùng](#46-quản-lý-tài-khoản-và-quyền-truy-cập-tài-khoản-của-người-dùng)
  - [4.6.2.1 Thiết lập và duy trì hệ thống quản lý tài khoản](#4621-thiết-lập-và-duy-trì-hệ-thống-quản-lý-tài-khoản)
  - [4.6.2.2 Xây dựng và tuân thủ quy định sử dụng mật khẩu](#4622-xây-dựng-và-tuân-thủ-quy-định-sử-dụng-mật-khẩu)
  - [4.6.2.3 Xây dựng và tuân thủ quy định quản lý tài khoản](#4623-xây-dựng-và-tuân-thủ-quy-định-quản-lý-tài-khoản)
  - [4.6.2.4 Xây dựng và tuân thủ quy định quản lý truy cập](#4624-xây-dựng-và-tuân-thủ-quy-định-quản-lý-truy-cập)
- [4.7. Quản lý lỗ hổng bảo mật](#47-quản-lý-lỗ-hổng-bảo-mật)
  - [4.7.2.1 Có quy trình quản lý lỗ hổng bảo mật](#4721-có-quy-trình-quản-lý-lỗ-hổng-bảo-mật)
  - [4.7.2.2 Có quy trình quản lý bản vá](#4722-có-quy-trình-quản-lý-bản-vá)
- [4.8. Quản lý nhật ký an ninh mạng](#48-quản-lý-nhật-ký-an-ninh-mạng)
  - [4.8.2.1 Thiết lập quy trình quản lý nhật ký an ninh mạng](#4821-thiết-lập-quy-trình-quản-lý-nhật-ký-an-ninh-mạng)
- [4.9. Bảo vệ cho trình duyệt web, dịch vụ thư điện tử](#49-bảo-vệ-cho-trình-duyệt-web-dịch-vụ-thư-điện-tử)
  - [4.9.2.1 Quản lý trình duyệt web và dịch vụ thư điện tử](#4921-quản-lý-trình-duyệt-web-và-dịch-vụ-thư-điện-tử)
  - [4.9.2.2 Sử dụng dịch vụ lọc tên miền](#4922-sử-dụng-dịch-vụ-lọc-tên-miền)
- [4.10. Phòng chống phần mềm độc hại](#410-phòng-chống-phần-mềm-độc-hại)
  - [4.10.2.1 Triển khai và duy trì phần mềm, giải pháp phòng chống mã độc](#41021-triển-khai-và-duy-trì-phần-mềm-giải-pháp-phòng-chống-mã-độc)
  - [4.10.2.2 Thực hiện phòng, chống mã độc đối với các thiết bị lưu trữ ngoài](#41022-thực-hiện-phòng-chống-mã-độc-đối-với-các-thiết-bị-lưu-trữ-ngoài)
- [4.11. Sao lưu và khôi phục dữ liệu](#411-sao-lưu-và-khôi-phục-dữ-liệu)
  - [4.11.2.1 Xây dựng và tuân thủ quy định sao lưu, khôi phục dữ liệu](#41121-xây-dựng-và-tuân-thủ-quy-định-sao-lưu-khôi-phục-dữ-liệu)
  - [4.11.2.2 Thực hiện sao lưu dữ liệu tự động](#41122-thực-hiện-sao-lưu-dữ-liệu-tự-động)
  - [4.11.2.3 Bảo vệ bản sao lưu dữ liệu](#41123-bảo-vệ-bản-sao-lưu-dữ-liệu)
  - [4.11.2.4 Thiết lập và duy trì hạ tầng lưu trữ tách biệt cho bản sao lưu dữ liệu](#41124-thiết-lập-và-duy-trì-hạ-tầng-lưu-trữ-tách-biệt-cho-bản-sao-lưu-dữ-liệu)
- [4.12. Quản lý hạ tầng mạng](#412-quản-lý-hạ-tầng-mạng)
  - [4.12.2.1 Thiết lập, duy trì các sơ đồ kiến trúc hệ thống mạng và kiến trúc mạng an toàn](#41221-thiết-lập-duy-trì-các-sơ-đồ-kiến-trúc-hệ-thống-mạng-và-kiến-trúc-mạng-an-toàn)
  - [4.12.2.2 Quản lý an toàn cơ sở hạ tầng mạng](#41222-quản-lý-an-toàn-cơ-sở-hạ-tầng-mạng)
  - [4.12.2.3 Kiểm thử và nghiệm thu hệ thống](#41223-kiểm-thử-và-nghiệm-thu-hệ-thống)
  - [4.12.2.4 Kiểm soát truy cập](#41224-kiểm-soát-truy-cập)
  - [4.12.2.5 Xây dựng và áp dụng chính sách quản lý truy cập từ xa](#41225-xây-dựng-và-áp-dụng-chính-sách-quản-lý-truy-cập-từ-xa)
- [4.13. Nhân sự vận hành, quản trị hệ thống, bảo vệ an ninh mạng](#413-nhân-sự-vận-hành-quản-trị-hệ-thống-bảo-vệ-an-ninh-mạng)
  - [4.13.2.1 Có bộ phận phụ trách về vận hành, quản trị hệ thống và bảo vệ an ninh mạng](#41321-có-bộ-phận-phụ-trách-về-vận-hành-quản-trị-hệ-thống-và-bảo-vệ-an-ninh-mạng)
  - [4.13.2.2 Thiết lập và duy trì chương trình đào tạo tổng quan để nâng cao nhận thức an ninh mạng cho cán bộ, nhân viên](#41322-thiết-lập-và-duy-trì-chương-trình-đào-tạo-tổng-quan-để-nâng-cao-nhận-thức-an-ninh-mạng-cho-cán-bộ-nhân-viên)
- [4.14. Quản lý nhà cung cấp sản phẩm, dịch vụ](#414-quản-lý-nhà-cung-cấp-sản-phẩm-dịch-vụ)
- [4.15. Quản trị ứng phó sự cố an ninh mạng](#415-quản-trị-ứng-phó-sự-cố-an-ninh-mạng)
  - [4.15.2.1 Thành lập lực lượng ứng phó sự cố an ninh mạng](#41521-thành-lập-lực-lượng-ứng-phó-sự-cố-an-ninh-mạng)
  - [4.15.2.2 Thiết lập và duy trì quy trình nội bộ để báo cáo sự cố an ninh mạng](#41522-thiết-lập-và-duy-trì-quy-trình-nội-bộ-để-báo-cáo-sự-cố-an-ninh-mạng)
  - [4.15.2.3 Thiết lập và duy trì quy trình ứng phó sự cố an ninh mạng](#41523-thiết-lập-và-duy-trì-quy-trình-ứng-phó-sự-cố-an-ninh-mạng)

---

## 4.1. Quản lý rủi ro an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định, quy trình quản lý rủi ro an ninh mạng. Trong đó, yêu cầu thực hiện quản lý rủi ro an ninh mạng bao gồm tối thiểu các bước: xác định, phân tích, đánh giá và xử lý rủi ro an ninh mạng. | **Có** | Hệ thống Quản lý Dự án Đầu tư, Đấu thầu & Đặt sách (DauThauNXB — https://dauthau.nxbctqg.net) áp dụng quy trình quản lý rủi ro đủ 04 bước: xác định tài sản và điểm yếu (kiểm tra mã nguồn, quét ảnh container, đánh giá A05 ngày 11/12/2026, rà soát TCVN 14423:2026 ngày 17/12/2026); phân tích khả năng × tác động; xếp ưu tiên xử lý; triển khai khắc phục và nghiệm thu lại.<br>Các rủi ro đã xử lý và kiểm chứng trực tiếp trên hệ thống: lỗ hổng ảnh container (Alpine 3.25/Chainguard/OnlyOffice 10.0.0.1), SSRF OnlyOffice & nén tệp DOCX độc hại, lộ tệp MinIO ẩn danh, chiếm phiên JWT sau đổi mật khẩu (session_version cho cả HTTP và Socket.IO); đồng thời đợt vá ngày 17/12/2026 đã triển khai trực tiếp mật khẩu mạnh + lịch sử 05 mật khẩu + hạn 60 ngày ADMIN, tự khóa phiên nhàn rỗi 05/15 phút, khóa lũy tiến + mở khóa khẩn cấp, tự vô hiệu hóa sau 45 ngày không hoạt động, xác thực 2 lớp MFA TOTP (RFC 6238), bảng nhật ký security_audit_logs 05/06 trường lưu 365 ngày, lưu nhật ký Nginx & journald ≥ 35 ngày, đồng bộ thời gian NTP nội bộ 192.168.7.10, tường lửa UFW, ẩn phiên bản Nginx/Next.js và sao lưu ứng dụng tự động kèm diễn tập phục hồi 37 bảng (bổ trợ Snapshot hằng ngày và sao lưu NAS tách biệt của hạ tầng cơ quan), kết hợp tường lửa cứng/WAF và lọc DNS tập trung ở tầng biên. Hạng mục còn lại đang theo dõi lộ trình triển khai là cài đặt phần mềm phòng chống mã độc/EDR chuyên dụng trên hệ điều hành Linux của máy chủ (mục 4.10.2.1). |
| 2 | Đánh giá và cập nhật quy định, quy trình quản lý rủi ro an ninh mạng và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi xảy ra trong tổ chức ảnh hưởng đến các văn bản đã ban hành có liên quan. | **Có** | Tài liệu đánh giá rủi ro và hiện trạng an toàn được cập nhật ngay khi có đợt nâng cấp hoặc khắc phục lớn (ngày 09/12/2026: triển khai RBAC động và quy trình hồ sơ; ngày 11/12/2026: vá lỗ hổng toàn cụm container theo rà soát A05; ngày 17/12/2026: vá đồng loạt tiêu chuẩn TCVN 14423:2026 Cấp độ 2 trên backend/frontend/Nginx/HĐH và giải phóng 42,3 GB bộ nhớ đệm).<br>Định kỳ rà soát, cập nhật tối thiểu 01 lần/năm. |

---

## 4.2. Quản lý tài sản phần cứng

### 4.2.1. Khái quát

a) Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần cứng thuộc hệ thống thông tin và các tài sản không thuộc quyền kiểm soát của tổ chức nhưng có kết nối vào hệ thống thông tin; xác định danh sách tài sản cần được giám sát, bảo vệ.
b) Xác định các tài sản vô chủ, tài sản trái phép để loại bỏ hoặc đưa ra phương án quản lý.
c) Thực hiện kiểm kê, rà soát và cập nhật danh sách cho tất cả tài sản thuộc hệ thống thông tin định kỳ tối thiểu 01 lần/ năm.

### 4.2.2. Yêu cầu cụ thể

#### 4.2.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần cứng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần cứng có khả năng lưu trữ hoặc xử lý dữ liệu, bao gồm: thiết bị của người dùng cuối, thiết bị di động, thiết bị lưu trữ ngoài, thiết bị văn phòng, thiết bị mạng, thiết bị OT/IoT và máy chủ trong môi trường vật lý, ảo hóa, truy cập từ xa và điện toán đám mây. | **Có** | Danh mục phần cứng/hạ tầng ảo hóa đang vận hành của hệ thống DauThauNXB:<br>- Máy chủ ứng dụng ảo hóa (VMware): tên máy dauthaunxb, IP nội bộ 192.168.7.55/24 (MAC 00:50:56:ac:23:ec), IP VPN quản trị Tailscale 100.117.203.20/32, cấu hình 8 vCPU, 15 GiB RAM, 4 GiB Swap, ổ đĩa ảo 100 GB (phân vùng gốc LVM 96,9 GB, còn trống 52 GB sau khi dọn rác ngày 17/12/2026).<br>- Hạ tầng mạng biên/TLS Ingress: thiết bị điều tuyến/Ingress 192.168.7.5 gắn IP tĩnh công cộng 103.238.70.132 (chuyển tiếp HTTPS cho dauthau.nxbctqg.net) và máy chủ DNS nội bộ 192.168.7.10.<br>- Máy chủ vật lý chạy cụm ảo hóa VMware và máy trạm cán bộ/lãnh đạo truy cập hệ thống được kiểm kê định kỳ hằng năm. |
| 2 | Danh sách tài sản phần cứng phải bao gồm tối thiểu các thông tin cơ bản sau: tên tài sản, địa chỉ mạng IP (đối với thiết bị đặt địa chỉ IP tĩnh), địa chỉ phần cứng MAC/ mã nhận diện serial, thời gian ngừng hỗ trợ kỹ thuật của hãng (nếu có), vị trí lắp đặt địa lý, vị trí lắp đặt trong hệ thống mạng, mục đích sử dụng, tình trạng sử dụng. Tài sản vật lý phải được giao, gán trách nhiệm cho cá nhân hoặc bộ phận quản lý, sử dụng. | **Có** | Sổ tài sản ghi đầy đủ tên máy chủ/thiết bị (dauthaunxb, Ingress 192.168.7.5, máy chủ vật lý VMware), địa chỉ IP tĩnh, MAC/Serial, hạn hỗ trợ phần cứng/HĐH (Ubuntu 26.04 LTS hỗ trợ đến 2031), vị trí phòng máy chủ, vùng mạng 192.168.7.0/24, mục đích vận hành hệ thống Đấu thầu/QLDA và trạng thái hoạt động.<br>Giao trách nhiệm quản lý trực tiếp cho Bộ phận chuyên trách CNTT và An toàn thông tin của Nhà xuất bản Chính trị quốc gia Sự thật, kiểm kê rà soát tối thiểu 01 lần/năm. |
| 3 | Các thiết bị di động do tổ chức quản lý hoặc được tổ chức cho phép kết nối vào hệ thống thông tin phải được đăng ký để kiểm soát. Quy định trách nhiệm của cá nhân trong tổ chức khi sử dụng thiết bị di động để phục vụ công việc. | **Có** | Hệ thống hỗ trợ truy cập web đáp ứng (PWA/Service Worker) qua HTTPS trên máy tính và thiết bị di động của cán bộ được cấp tài khoản; thiết bị truy cập quản trị từ xa qua Tailscale phải được phê duyệt trên tài khoản quản trị mạng VPN. Trách nhiệm sử dụng thiết bị di động tuân theo quy chế ATTT của NXB. |

#### 4.2.2.2 Xử lý các tài sản phần cứng chưa được quản lý

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình phát hiện và xử lý các tài sản phần cứng không có trong danh sách quản lý, đang kết nối trái phép vào hệ thống thông tin định kỳ tối thiểu 01 lần/ năm. | **Có** | Rà soát định kỳ tối thiểu 01 lần/năm danh sách máy ảo trên VMware, danh sách nút kết nối trên Tailscale và bảng địa chỉ IP/MAC trong phân vùng mạng 192.168.7.0/24 đối chiếu với danh mục tài sản đã phê duyệt. |
| 2 | Có thể lựa chọn loại bỏ, từ chối kết nối hoặc cách ly tài sản trái phép. | **Có** | Khi phát hiện thiết bị hoặc nút VPN trái phép: thu hồi khóa nút trên Tailscale, chặn địa chỉ MAC/IP trên tường lửa/switch vùng mạng 192.168.7.0/24 hoặc tắt/cô lập máy ảo trái phép trên hạ tầng VMware. |

#### 4.2.2.3 Xử lý các tài sản phần cứng khi chuyển giao

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có phương án xóa sạch thông tin, dữ liệu trên tài sản phần cứng khi chuyển giao hoặc thay đổi mục đích sử dụng. | **Có** | Khi chuyển giao, thanh lý hoặc tái sử dụng máy chủ vật lý/ổ đĩa/máy ảo: sao lưu và thu hồi dữ liệu cần giữ, xóa sạch dữ liệu bằng ghi đè an toàn (shred/Secure Erase hoặc xóa toàn bộ đĩa ảo VMDK kèm snapshot), thu hồi chứng chỉ TLS và khóa bí mật, lập biên bản bàn giao. |

---

## 4.3. Quản lý tài sản phần mềm

### 4.3.1. Khái quát

a) Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần mềm thuộc hệ thống thông tin của cơ quan, tổ chức, đảm bảo chỉ những phần mềm đã phê duyệt mới được phép cài đặt và sử dụng.
b) Thực hiện kiểm kê, rà soát và cập nhật danh sách cho tất cả tài sản phần mềm định kỳ tối thiểu 01 lần/ năm.

### 4.3.2. Yêu cầu cụ thể

#### 4.3.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần mềm

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần mềm hiện đang được cài đặt trên các tài sản phần cứng thuộc hệ thống thông tin của cơ quan, tổ chức. | **Có** | Toàn bộ phần mềm vận hành được kiểm kê và cố định phiên bản qua docker-compose.yml, backend/package.json, frontend/package.json và các Dockerfile:<br>- Hệ điều hành & nền tảng: Ubuntu 26.04.1 LTS (kernel 7.0.0-43-generic), Docker Engine, OpenSSH, Tailscale, Chrony, Sysstat.<br>- Cụm ứng dụng sản xuất (06 container dauthaunxb-*): Backend NestJS 11.2.12 / Prisma 5.8 / Node 24-alpine3.25; Frontend Next.js 16.4.6 / React 19.2 / Node 24-alpine3.25; Nginx 1.31.11 Alpine; PostgreSQL 16-alpine3.25 (dựng lại không chứa gosu); MinIO (cgr.dev/chainguard/minio ghim SHA-256); OnlyOffice Document Server 10.0.0.1 (ghim SHA-256, đã gỡ công cụ gpg); Certbot gia hạn TLS.<br>- Lưu ý tồn tại trên cùng máy ảo: 06 container môi trường kiểm thử qldt-ui-qa-* (chạy cổng nội bộ 127.0.0.1:18080, gồm onlyoffice/documentserver:8.0, postgres:16-alpine, nginx:alpine). |
| 2 | Danh sách tài sản phần mềm phải bao gồm tối thiểu các thông tin cơ bản sau: tên tài sản, mục đích sử dụng, thời gian ngừng hỗ trợ kỹ thuật (nếu có), phạm vi sử dụng, chủ thể quản lý, thông tin về bản quyền, phiên bản, hệ thống thông tin thành phần (nếu có). Tài sản phần mềm phải được gắn trách nhiệm cho cá nhân hoặc bộ phận quản lý, sử dụng. | **Có** | Mỗi phần mềm được theo dõi đủ tên, phiên bản/mã băm SHA-256, giấy phép (mã nguồn mở MIT/Apache-2.0/PostgreSQL/AGPL và mã nguồn ứng dụng thuộc NXB), vòng đời hỗ trợ (Ubuntu 26.04 LTS đến 2031, Node 24 LTS đến 04/2028, PostgreSQL 16 đến 11/2028), phân hệ sử dụng và bộ phận quản trị phụ trách. |

#### 4.3.2.2 Xử lý các tài sản phần mềm trái phép

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình phát hiện và xử lý các phần mềm trái phép định kỳ tối thiểu 01 lần/ năm. | **Có** | Chỉ quản trị viên có quyền cài đặt gói hệ điều hành hoặc triển khai container; ảnh runtime backend và frontend chỉ chép tệp thực thi Node và mã nguồn đã biên dịch trên Alpine 3.25 (chạy người dùng không đặc quyền USER node).<br>Định kỳ tối thiểu 01 lần/năm rà soát danh sách gói (dpkg -l), container (docker ps -a) và thư viện (package-lock.json). |
| 2 | Những phần mềm trái phép nhưng vẫn cần thiết đối với hoạt động của cơ quan, tổ chức phải được đưa vào danh sách ngoại lệ để quản lý. Danh sách ngoại lệ này phải thể hiện chi tiết các biện pháp kiểm soát giảm thiểu nguy cơ an ninh mạng ảnh hưởng đến hệ thống. | **Có** | Các công cụ hỗ trợ kỹ thuật ngoài bộ dịch vụ chính (như Tailscale phục vụ quản trị từ xa, VS Code Server phục vụ bảo trì) được ghi nhận trong danh sách ngoại lệ kèm kiểm soát giới hạn tài khoản/cổng nội bộ và xem xét lại hằng năm. |
| 3 | Những phần mềm trái phép không nằm trong danh sách ngoại lệ phải có kế hoạch để xóa/ gỡ bỏ hoàn toàn khỏi các tài sản phần cứng của cơ quan, tổ chức trong thời gian sớm nhất. | **Có** | Đã dọn bỏ toàn bộ 62 ảnh container thừa, 31,68 GB bộ nhớ đệm dựng ảnh, 11 volume vô danh, 04 bản VS Code Server cũ và tệp tạm kiểm thử (giải phóng ~42,3 GB đĩa và 4 GB RAM ngày 17/12/2026).<br>Lập kế hoạch dừng và gỡ bỏ cụm kiểm thử cũ qldt-ui-qa-* (đang chạy phiên bản onlyoffice:8.0 cũ trên cùng máy chủ sản xuất) ngay khi kết thúc đối chiếu QA. |

#### 4.3.2.3 Phát triển phần mềm thuê khoán

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có biên bản, hợp đồng và cam kết bảo mật đối với bên thuê khoán các nội dung liên quan đến phát triển phần mềm thuê khoán. | **Có** | Hoạt động phát triển, nâng cấp phần mềm DauThauNXB (trường hợp thuê khoán) thực hiện đầy đủ hợp đồng, biên bản nghiệm thu bàn giao và cam kết bảo mật thông tin (NDA) theo quy chế và hợp đồng hiện hành của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Yêu cầu nhà phát triển cung cấp mã nguồn phần mềm. Trong trường hợp không thể cung cấp mã nguồn phần mềm, chủ quản hệ thống phải yêu cầu các bên thuê khoán cung cấp chứng chỉ đánh giá an toàn độc lập hoặc thực hiện các biện pháp kiểm thử xâm nhập, giám sát rủi ro thay thế và ký cam kết chịu trách nhiệm pháp lý về tính an toàn của phần mềm. | **Có** | Toàn bộ mã nguồn Backend (NestJS), Frontend (Next.js), lược đồ Prisma, biểu mẫu FileMau và kịch bản triển khai được bàn giao đầy đủ tại kho Git /home/nxb/DauThauNXB và tự dựng ảnh container trực tiếp bằng docker compose build.<br>Đối với thành phần đóng gói của bên thứ ba (OnlyOffice Document Server, MinIO), thực hiện ghim mã băm SHA-256, rà soát lỗ hổng độc lập và vá lớp hệ điều hành (deploy/Dockerfile.*). |

---

## 4.4. Quản lý tài sản thông tin

### 4.4.1. Khái quát

Thực hiện quản lý tài sản thông tin và triển khai các biện pháp kiểm soát để phát hiện, phân loại, xử lý, lưu trữ và loại bỏ tài sản thông tin một cách an toàn.

### 4.4.2. Yêu cầu cụ thể

#### 4.4.2.1 Thiết lập và duy trì quy định quản lý tài sản thông tin

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định quản lý tài sản thông tin. Trong quy định, xác định danh sách tài sản thông tin, mức độ nhạy cảm, chủ sở hữu, các bước xử lý, thời gian lưu trữ và các yêu cầu khi tiêu hủy/xóa bỏ dựa trên các tiêu chuẩn về mức độ bảo mật của tài sản thông tin. | **Có** | Toàn bộ tài sản thông tin của hệ thống (37 bảng CSDL PostgreSQL qlda_nxb gồm cả bảng security_audit_logs, kho hồ sơ số trên MinIO bucket qldanxb, bộ biểu mẫu FileMau và cấu hình) thuộc quyền sở hữu của NXB; quy định rõ phân loại mức độ nhạy cảm, quy trình khởi tạo–thẩm định–phê duyệt–lưu kho, thời hạn lưu trữ hồ sơ đấu thầu theo Luật Đấu thầu và cách tiêu hủy an toàn khi hết hạn. |
| 2 | Mức độ nhạy cảm của tài sản thông tin có thể được quy định như sau:<br>- Mức 1: Công khai. Tài sản thông tin công khai không yêu cầu về bảo mật.<br>- Mức 2: Nội bộ. Tài sản thông tin nội bộ yêu cầu chỉ những người trong tổ chức mới có quyền truy cập.<br>- Mức 3: Hạn chế truy cập. Tài sản thông tin bị hạn chế yêu cầu quyền truy cập, chỉ những người dùng được cấp quyền mới có thể truy cập vào dữ liệu. Việc tiết lộ tài sản thông tin bị hạn chế truy cập có khả năng ảnh hưởng đến hoạt động của các cơ quan, tổ chức. | **Có** | Phân loại rõ 03 mức nhạy cảm:<br>- Mức 1 (Công khai): trang đăng nhập (/login), biểu mẫu pháp quy công khai không chứa dữ liệu dự án.<br>- Mức 2 (Nội bộ): văn bản pháp lý (legal_documents), danh mục dự án chung, thông báo hệ thống (notifications), lịch sử thao tác dự án (project_logs).<br>- Mức 3 (Hạn chế truy cập): hồ sơ dự toán, kế hoạch lựa chọn nhà thầu (contractor_selections), hồ sơ dự thầu (bid_participations), đặt sách (dat_sach_projects), hồ sơ thanh toán (payments), hồ sơ trình duyệt (approval_dossiers), trao đổi nội bộ dự án (project_messages & đính kèm trên MinIO), tài khoản và phân quyền (users, dynamic_roles, permissions), tệp khóa (.env, chứng chỉ privkey.pem). Hệ thống không lưu trữ bí mật nhà nước. |
| 3 | Có quy trình yêu cầu truy cập, thêm mới, sửa, xóa dữ liệu để kiểm soát truy cập dữ liệu. | **Có** | Mọi thao tác thêm, sửa, xóa, trình duyệt, phê duyệt dữ liệu đi qua API NestJS có xác thực JWT (JwtAuthGuard), kiểm tra phân quyền động (PermissionsGuard, RolesGuard, ApprovalGuard) và kiểm tra dữ liệu đầu vào nghiêm ngặt (ValidationPipe whitelist + forbidNonWhitelisted). Hệ thống chặn xóa tài khoản đang gắn với dự án/hồ sơ đấu thầu hoặc phê duyệt. |
| 4 | Kiểm tra cấp độ phân quyền dữ liệu định kỳ tối thiểu 01 lần/ năm. | **Có** | Rà soát bảng vai trò động (07 vai trò, 37 quyền chi tiết, 114 ánh xạ quyền) và quyền trực tiếp người dùng (user_permissions) tại phân hệ quản trị /dashboard/admin tối thiểu 01 lần/năm. |
| 5 | Đánh giá và cập nhật quy trình quản lý tài sản thông tin định kỳ tối thiểu 01 lần/ năm hoặc khi xảy ra các thay đổi trong tổ chức ảnh hưởng đến quy trình. | **Có** | Cập nhật quy trình ngay khi bổ sung nghiệp vụ/bảng dữ liệu mới (như phân hệ đặt sách, hồ sơ phê duyệt, trao đổi thời gian thực, văn bản pháp quy) và rà soát tổng thể tối thiểu 01 lần/năm. |

#### 4.4.2.2 Thiết lập và duy trì bản danh sách tài sản thông tin

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách các tài sản thông tin dựa trên quy trình quản lý tài sản thông tin. | **Có** | Danh sách tài sản thông tin hiện hành gồm: (1) CSDL chính qlda_nxb (37 bảng: 3 dự án, 3 hồ sơ LCNT, 2 hồ sơ dự thầu, 4 hồ sơ trình duyệt, 6 tài liệu, 12 yêu cầu phê duyệt, 25 lượt thẩm định, 1 văn bản pháp quy, 47 dòng project_logs, bảng security_audit_logs lưu nhật ký bảo mật 365 ngày, 5 tài khoản, 7 vai trò động, 37 quyền); (2) Kho tệp đính kèm riêng tư MinIO bucket qldanxb (thư mục approval-dossiers, bid, chat, lcnt, legal-documents); (3) Kho biểu mẫu gốc FileMau (16 MB, gắn chế độ chỉ đọc :ro); (4) Chứng chỉ TLS Let's Encrypt, Snapshot máy chủ hằng ngày và kho sao lưu tự động có SHA256SUMS. |
| 2 | Đánh giá và cập nhật danh sách tài sản thông tin tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi trong tổ chức ảnh hưởng đến danh sách. | **Có** | Cập nhật danh sách tài sản thông tin mỗi khi phát sinh migration CSDL mới (33 bản Prisma migrations trong backend/prisma/migrations/, gần nhất 20261217100000_add_tcvn_level2_security) và rà soát định kỳ tối thiểu 01 lần/năm. |

#### 4.4.2.3 Xây dựng danh sách kiểm soát truy cập tài sản thông tin

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Xây dựng danh sách quyền truy cập của các tài khoản, người dùng đối với từng loại tài sản thông tin. | **Có** | Phân quyền chi tiết trong CSDL (dynamic_roles, permissions, dynamic_role_permissions, user_permissions) chia theo 07 vai trò nghiệp vụ (admin, quan_ly_du_an, du_toan, ke_toan, thau_sach, thau_thiet_bi, nhan_vien) và cờ vai trò dự án (isInvestor, isContractor, canApprove, approval:review, approval:final).<br>Kho tệp MinIO tự động gỡ bỏ mọi chính sách truy cập ẩn danh khi khởi động (DeleteBucketPolicyCommand trong minio.service.ts) và chỉ cấp đường dẫn ký số có thời hạn (presigned URL 3.600 giây) sau khi backend kiểm tra quyền. PostgreSQL chỉ mở trong mạng nội bộ Docker. |

#### 4.4.2.4 Mã hóa dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Mã hóa thông tin xác thực, dữ liệu (không phải là thông tin, dữ liệu công khai) được lưu trữ trong các tài sản phần cứng và phần mềm của cơ quan, tổ chức, không áp dụng cứng đối với hệ thống/dịch vụ có yêu cầu sử dụng, truy xuất lớn nếu đã có biện pháp kiểm soát rủi ro tương đương. | **Có** | Thông tin xác thực được bảo vệ mạnh: mật khẩu người dùng băm một chiều bcrypt (cost 12); khóa bí mật MFA TOTP mã hóa AES-256-GCM bằng khóa dẫn xuất HKDF-SHA256 kèm dữ liệu xác thực bổ sung AAD gắn userId (mfa.service.ts), mã khôi phục MFA băm một chiều SHA-256; phiên làm việc ký JWT HS256 với JWT_SECRET bắt buộc (requiredEnv); trao đổi tài liệu với OnlyOffice ký JWT riêng (ONLYOFFICE_JWT_SECRET); tệp .env đặt quyền 0600.<br>Toàn bộ truyền tải bên ngoài mã hóa HTTPS TLS 1.2/1.3 (chứng chỉ Let's Encrypt hợp lệ 11/12/2026–11/03/2027, HSTS 1 năm). Với CSDL PostgreSQL và kho MinIO có tần suất truy xuất tài liệu/OnlyOffice lớn, áp dụng biện pháp kiểm soát tương đương: cô lập hoàn toàn khỏi mạng ngoài (PostgreSQL không mở cổng ra host, MinIO chỉ nghe 127.0.0.1), yêu cầu xác thực riêng và giới hạn quyền tệp. |

---

## 4.5. Cấu hình an toàn cho phần cứng và phần mềm

### 4.5.1. Khái quát

Thiết lập và duy trì cấu hình an toàn cho phần cứng (như thiết bị người dùng cuối bao gồm máy tính, thiết bị di động và cầm tay, thiết bị mạng, thiết bị OT/IoT, máy chủ...) và phần mềm (như hệ điều hành, ứng dụng…).

### 4.5.2. Yêu cầu cụ thể

#### 4.5.2.1 Thiết lập và duy trì quy định, quy trình cấu hình an toàn cho tài sản phần cứng và phần mềm

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định, quy trình cấu hình an toàn cho các tài sản phần cứng và phần mềm của cơ quan, tổ chức. | **Có** | Cấu hình an toàn được chuẩn hóa thành mã nguồn triển khai (docker-compose.yml, docker-compose.tls.yml, nginx-tls.conf, nginx-locations.conf, deploy/Dockerfile.*) và kiểm chứng bằng bộ kịch bản kiểm thử an ninh (14/14 bài kiểm thử pass: backend/scripts/test-security-controls.ts, test-login-rate-limit.ts, test-tcvn-level2.ts và bộ kiểm thử sản xuất scripts/test-system-production.py). |
| 2 | Có các tài liệu cấu hình tiêu chuẩn, tài liệu cấu hình tăng cường bảo mật cho các tài sản phần cứng và phần mềm của cơ quan, tổ chức. Đảm bảo sử dụng giao thức kết nối an toàn, thiết lập tường lửa cho máy chủ/ máy trạm và có phương án chống đăng nhập tự động đối với các tài sản xử lý và lưu trữ dữ liệu quan trọng. | **Có** | Giao thức an toàn & tiêu đề bảo mật: HTTPS TLS 1.2/1.3, chuyển hướng 308 mọi truy cập HTTP công khai sang HTTPS, chỉ tin cậy header X-Forwarded-Proto từ đúng TLS Ingress 192.168.7.5 (geo $trusted_tls_ingress); tắt server_tokens off trên Nginx (chỉ trả Server: nginx, không lộ phiên bản), tắt poweredByHeader: false trên Next.js và proxy_hide_header X-Powered-By; gửi đủ Strict-Transport-Security, X-Content-Type-Options: nosniff, X-Frame-Options: SAMEORIGIN (tương thích OnlyOffice), Referrer-Policy: strict-origin-when-cross-origin, Permissions-Policy và CSP sandbox cho tệp tải về /qldanxb/; CORS khóa theo APP_URL; kiểm tra SSRF/chặn redirect/giới hạn 50 MB khi tải tệp từ OnlyOffice.<br>Tường lửa & cứng hóa máy chủ/container: tường lửa UFW đang hoạt động (default deny incoming, chỉ mở tailscale0, 22/tcp từ 192.168.7.0/24, 80/tcp, 443/tcp); OpenSSH cấu hình PermitRootLogin no và ClientAliveInterval 300; container ứng dụng/PostgreSQL/MinIO/Nginx chạy không đặc quyền, bật security_opt: no-new-privileges:true và giới hạn log json-file (20m × 5); ảnh PostgreSQL không có gosu; OnlyOffice tắt WOPI/Example/Welcome và gỡ gpg.<br>Chống đăng nhập tự động/dò mật khẩu 02 lớp: tầng Nginx áp dụng limit_req_zone (12 yêu cầu/phút/IP thật, burst=12, trả HTTP 429 trên /api/auth/login); tầng Backend LoginRateLimit khóa tài khoản lũy tiến (3→15→30→60 phút) sau 05 lần sai liên tiếp và giới hạn 60 yêu cầu/phút/IP. |
| 3 | Vô hiệu hóa các giao thức mạng không an toàn, các dịch vụ mà phần cứng, phần mềm không sử dụng. | **Có** | PostgreSQL (5432), Backend (4000), Frontend (3000) chỉ mở nội bộ trong mạng Docker; MinIO (9000/9001), OnlyOffice (8080) và Nginx nội bộ (18081) chỉ gắn 127.0.0.1; cổng 80 chỉ phục vụ thử thách ACME và chuyển hướng 308 sang HTTPS 443; OnlyOffice tắt toàn bộ trang mẫu/WOPI/chào mừng; máy chủ không chạy telnet/ftp. |
| 4 | Đánh giá và cập nhật quy định, quy trình quản lý cấu hình an toàn và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi xảy ra trong tổ chức ảnh hưởng đến tài liệu. | **Có** | Rà soát và cập nhật cấu hình an toàn sau mỗi đợt đánh giá lớn (gần nhất ngày 11/12/2026) và định kỳ tối thiểu 01 lần/năm. |

#### 4.5.2.2 Cấu hình tự động khóa phiên làm việc trên các tài sản phần cứng và phần mềm

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Dựa trên yêu cầu sử dụng, kết quả đánh giá rủi ro, thực hiện cấu hình tự động khóa phiên làm việc trên các tài sản phần cứng và phần mềm. Có thể thực hiện cấu hình như sau:<br>- Tự động khóa phiên làm việc sau khoảng thời gian không sử dụng (máy tính người dùng ≤ 15 phút; phiên quản trị phần mềm/máy chủ/thiết bị mạng/IoT ≤ 05 phút; thiết bị di động ≤ 05 phút; phần mềm nghiệp vụ quan trọng ≤ 15 phút).<br>- Tự động khóa sau số lần đăng nhập thất bại (laptop ≤ 10 lần; điện thoại ≤ 10 lần; phần mềm nghiệp vụ quan trọng ≤ 05 lần; giới hạn thời gian mở khóa 12 giờ–30 ngày). | **Có** | Đã đáp ứng đầy đủ cả hai nhóm yêu cầu khóa phiên tự động:<br>- Tự khóa phiên không hoạt động (idle timeout): cưỡng chế đồng thời ở tầng máy chủ (JwtStrategy và requireSocketSession kiểm tra lastActiveAt, quá ngưỡng lập tức tăng sessionVersion vô hiệu hóa JWT/WebSocket và ghi nhật ký auth.session.idle_timeout) và tầng trình duyệt (DashboardLayout tự gọi POST /api/auth/logout chuyển về /login?reason=idle) với ngưỡng ≤ 05 phút (300 giây) cho tài khoản ADMIN và ≤ 15 phút (900 giây) cho tài khoản nghiệp vụ USER; thời hạn tối đa JWT rút xuống 08 giờ. Phiên quản trị SSH máy chủ tự ngắt sau 05 phút nhàn rỗi (/etc/ssh/sshd_config.d/99-tcvn-level2.conf: ClientAliveInterval 300, ClientAliveCountMax 0).<br>- Tự khóa sau đăng nhập thất bại: LoginRateLimit (backend/src/auth/login-rate-limit.ts) tự động khóa tài khoản sau tối đa 05 lần nhập sai liên tiếp theo bậc lũy tiến 03 → 15 → 30 → 60 phút, ghi nhật ký cảnh báo ALERT (auth.login.locked), kết hợp lớp giới hạn tốc độ Nginx limit_req (12r/m, HTTP 429) trên /api/auth/login. |
| 2 | Có cơ chế mở khóa khẩn cấp dành cho quản trị viên/tài khoản đặc quyền. | **Có** | Đã triển khai đầy đủ cơ chế mở khóa khẩn cấp có kiểm toán ở cả hai tầng: (1) Tầng ứng dụng: quản trị viên (ADMIN) mở khóa đích danh tài khoản bị khóa đăng nhập sai hoặc kích hoạt lại tài khoản bị vô hiệu hóa qua API POST /api/users/:id/unlock và thao tác "Mở khóa khẩn cấp" trên trang /dashboard/quan-ly/nguoi-dung, hệ thống tự động ghi nhật ký ACCOUNT (account.emergency_unlock); (2) Tầng hạ tầng máy chủ ảo: có kênh console VMware trực tiếp khi khẩn cấp. |

---

## 4.6. Quản lý tài khoản và quyền truy cập tài khoản của người dùng

### 4.6.1. Khái quát

a) Có quy trình, công cụ để phân quyền và quản lý quyền truy cập của tài khoản người dùng bao gồm: tài khoản quản trị, tài khoản tác nghiệp (tài khoản của người dùng cuối tác nghiệp), tài khoản kỹ thuật (tài khoản dùng để kết nối giữa các hệ thống kỹ thuật), tài khoản dịch vụ (tài khoản cấp cho người thụ hưởng dịch vụ) trên các tài sản phần cứng và phần mềm.
b) Có quy trình tạo, gán, quản lý, thu hồi đặc quyền và quyền truy cập đối với các tài khoản người dùng cho tài sản phần cứng và phần mềm. Quyền truy cập của tài khoản quản trị, tài khoản tác nghiệp, tài khoản kỹ thuật, tài khoản dịch vụ phải nhất quán dựa trên vai trò và các yêu cầu cụ thể, đảm bảo người dùng chỉ có quyền truy cập vào dữ liệu, tài sản phù hợp.
c) Ghi nhật ký và giám sát tài khoản người dùng.

### 4.6.2. Yêu cầu cụ thể

#### 4.6.2.1 Thiết lập và duy trì hệ thống quản lý tài khoản

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách, theo dõi và cập nhật tất cả các tài khoản trên các tài sản phần cứng và phần mềm của tổ chức. | **Có** | Tài khoản ứng dụng quản lý tập trung tại /dashboard/admin (bảng users, hiện có 05 tài khoản: 01 ADMIN thật admin@nxbctqg.net và 04 tài khoản kiểm thử tạo ngày 09/12/2026). Tài khoản hạ tầng (Linux nxb, PostgreSQL postgres, MinIO root key, OnlyOffice JWT, Tailscale) được theo dõi trong danh mục tài khoản hệ thống. |
| 2 | Danh sách tài khoản phải bao gồm tối thiểu các loại tài khoản sau: tài khoản quản trị, tài khoản tác nghiệp và tài khoản kỹ thuật. | **Có** | Phân tách rõ các nhóm tài khoản: (1) Tài khoản quản trị (ADMIN ứng dụng, quản trị Linux/VMware/Tailscale); (2) Tài khoản tác nghiệp nội bộ (07 vai trò động: quản lý dự án, dự toán, kế toán, thầu sách, thầu thiết bị, nhân viên, lãnh đạo phê duyệt); (3) Tài khoản kỹ thuật (PostgreSQL, MinIO Access/Secret Key, OnlyOffice JWT, VAPID Push); (4) Tài khoản đối tác/nhà thầu ngoài (gắn cờ isContractor). |
| 3 | Danh sách tài khoản phải bao gồm các thông tin tối thiểu: loại tài khoản, tên tài khoản, trạng thái tài khoản, tên tài sản/ hệ thống thông tin tương ứng, tên người quản lý, phòng ban, ngày kích hoạt tài khoản, ngày vô hiệu hóa tài khoản (nếu có). Đảm bảo tất cả tài khoản đang hoạt động là hợp lệ. | **Có** | Bảng users (migration 20261217100000_add_tcvn_level2_security) đã lưu và hiển thị đầy đủ trên giao diện /dashboard/quan-ly/nguoi-dung: loại tài khoản/vai trò (ADMIN/USER/Nhà thầu/Chủ đầu tư), tên tài khoản/email, trạng thái hoạt động/vô hiệu hóa/đang khóa (disabled, isLocked), người quản lý trực tiếp (owner_manager), phòng ban (department), chức vụ (position), ngày tạo/kích hoạt (created_at), thời điểm đăng nhập cuối (last_login_at), ngày vô hiệu hóa (disabled_at) và trạng thái MFA (mfa_enabled).<br>Lưu ý vận hành: 04 tài khoản kiểm thử hiện có trong CSDL (test-laphoso@, test-thamdinh@, test-pheduyet@, test-nhathau@nxbctqg.net) cần quản trị viên rà soát vô hiệu hóa hoặc xóa trước khi chốt khai thác chính thức. |
| 4 | Danh sách tài khoản phải được rà soát định kỳ tối thiểu 01 lần/ năm. | **Có** | Rà soát toàn bộ danh sách tài khoản ứng dụng, tài khoản nhà thầu, tài khoản Linux/SSH và Tailscale định kỳ tối thiểu 01 lần/năm (khuyến nghị hằng quý) đối chiếu biến động nhân sự. |

#### 4.6.2.2 Xây dựng và tuân thủ quy định sử dụng mật khẩu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thiết lập cấu hình mật khẩu trên tài sản phần cứng, phần mềm để đảm bảo an toàn mật khẩu người sử dụng, bao gồm các yêu cầu sau:<br>- Yêu cầu thay đổi mật khẩu mặc định.<br>- Thiết lập quy tắc đặt mật khẩu về số ký tự, loại ký tự.<br>- Thiết lập thời gian yêu cầu thay đổi mật khẩu.<br>- Thiết lập thời gian mật khẩu hợp lệ. | **Có** | Đã triển khai và kiểm chứng chính sách mật khẩu mạnh thống nhất trên toàn bộ luồng tạo tài khoản, tự đổi mật khẩu và quản trị đặt lại mật khẩu (backend/src/auth/password-policy.ts, UsersController, UsersService, giao diện /dashboard/bao-mat):<br>- Loại bỏ mật khẩu mặc định (seed.ts bắt buộc SEED_ADMIN_PASSWORD ≥ 12 ký tự) và băm bcrypt cost 12.<br>- Quy tắc độ mạnh: tối thiểu 14 ký tự khi chưa bật MFA (hoặc tối thiểu 12 ký tự khi đã bật MFA), bắt buộc đủ 04 nhóm ký tự (chữ hoa, chữ thường, chữ số, ký tự đặc biệt), từ chối mật khẩu chứa phần tên email hoặc mật khẩu yếu phổ biến.<br>- Chống tái sử dụng & vòng đời mật khẩu: lưu lịch sử 05 mật khẩu gần nhất (password_history), tự động bật cờ must_change_password khi tạo mới/đặt lại mật khẩu, cảnh báo hết hạn mật khẩu quản trị sau 60 ngày (01 lần/02 tháng) ngay trên thanh đầu trang kèm liên kết đổi mật khẩu, và tăng sessionVersion thu hồi tức thì mọi phiên HTTP/Socket.IO cũ. |
| 2 | Dựa trên yêu cầu sử dụng, kết quả đánh giá rủi ro, triển khai quy định sử dụng mật khẩu an toàn trong tổ chức. Có thể thực hiện cấu hình như sau:<br>- Sử dụng mật khẩu duy nhất cho mỗi tài sản hoặc sử dụng giải pháp xác thực và quản lý tập trung.<br>- Yêu cầu thay đổi mật khẩu trong lần đăng nhập đầu tiên.<br>- Đối với các hệ thống sử dụng xác thực MFA, quy định mật khẩu có tối thiểu 08 ký tự.<br>- Đối với các hệ thống không sử dụng xác thực MFA, quy định mật khẩu có tối thiểu 14 ký tự, bao gồm ký tự viết thường, ký tự viết hoa, ký tự đặc biệt, chữ số.<br>- Đối với tài khoản quản trị cần thay đổi mật khẩu định kỳ tối thiểu 01 lần/02 tháng. | **Có** | Mỗi dịch vụ hạ tầng (PostgreSQL, MinIO, OnlyOffice JWT, JWT_SECRET) sử dụng mật khẩu/khóa độc lập trong .env; người dùng tự quản lý mật khẩu và MFA tại /dashboard/bao-mat.<br>Ứng dụng đã cưỡng chế chuẩn ≥ 14 ký tự (không MFA) / ≥ 12 ký tự (có MFA, vượt chuẩn ≥ 08 ký tự) đủ 04 nhóm ký tự, bật cờ bắt buộc đổi mật khẩu ở lần đăng nhập đầu tiên (mustChangePassword) và theo dõi chu kỳ 60 ngày (passwordChangedAt / passwordExpired) cho tài khoản quản trị ADMIN; kết hợp quy định đổi mật khẩu quản trị HĐH định kỳ 02 tháng/lần. |

#### 4.6.2.3 Xây dựng và tuân thủ quy định quản lý tài khoản

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định quản lý tài khoản trong tổ chức đáp ứng các yêu cầu sau:<br>- Thay đổi hoặc vô hiệu hóa tài khoản mặc định trên phần mềm, thiết bị (như tài khoản root, administrator, tài khoản cấu hình sẵn của nhà cung cấp dịch vụ).<br>- Quản lý tách biệt giữa các loại tài khoản: tài khoản quản trị, tài khoản tác nghiệp, tài khoản kỹ thuật, tài khoản dịch vụ.<br>- Mỗi tài khoản truy cập hệ thống phải được gán cho một người sử dụng duy nhất; trường hợp chia sẻ tài khoản dùng chung phải được phê duyệt bởi cấp có thẩm quyền và làm rõ trách nhiệm cá nhân tại mỗi thời điểm sử dụng.<br>- Xóa hoặc vô hiệu hóa các tài khoản không hoạt động sau 45 ngày hoặc ngay khi có thay đổi về nhân sự quản lý, sử dụng, khai thác tài khoản.<br>- Định kỳ rà soát và cập nhật quy định quản lý tài khoản và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi trong tổ chức có ảnh hưởng đến quy định. | **Có** | Đã đáp ứng đầy đủ các yêu cầu vòng đời tài khoản:<br>- Vô hiệu hóa đăng nhập trực tiếp tài khoản root trên máy chủ SSH (PermitRootLogin no); phân tách rõ tài khoản quản trị, tác nghiệp, kỹ thuật, nhà thầu và cấp tài khoản cá nhân gắn email duy nhất.<br>- Vô hiệu hóa mềm tức thì: bổ sung cột disabled, disabled_at cùng API PATCH /api/users/:id/status và thao tác Vô hiệu hóa/Kích hoạt lại trên /dashboard/quan-ly/nguoi-dung (giữ nguyên toàn vẹn hồ sơ cũ, tăng sessionVersion ngắt tức thì mọi phiên HTTP/Socket.IO, chặn tự vô hiệu hóa chính mình và bảo vệ ADMIN cuối cùng).<br>- Tự động vô hiệu hóa sau 45 ngày không hoạt động: tác vụ định kỳ trong SecurityAuditService kiểm tra last_login_at/tracking_started_at, tự động khóa mềm tài khoản quá 45 ngày không đăng nhập và ghi nhật ký account.auto_disable_inactive (bảo vệ tài khoản ADMIN hoạt động cuối cùng và đã khởi tạo mốc theo dõi an toàn cho toàn bộ tài khoản hiện hữu). Rà soát quy định tối thiểu 01 lần/năm. |

#### 4.6.2.4 Xây dựng và tuân thủ quy định quản lý truy cập

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định về quản lý truy cập đáp ứng các yêu cầu sau:<br>- Nguyên tắc cấp quyền tối thiểu và phân tách nhiệm vụ đối với mọi loại tài khoản.<br>- Tài liệu hóa các quyền truy cập cần thiết tương ứng với các chức danh, bộ phận trong cơ quan, tổ chức.<br>- Yêu cầu xác thực MFA đối với truy cập của người dùng từ bên ngoài tổ chức, từ đối tác/ bên thứ ba, từ Internet và truy cập vào tài khoản có quyền quản trị hệ thống.<br>- Định kỳ rà soát và cập nhật quy định quản lý truy cập và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi trong tổ chức có ảnh hưởng đến quy định. | **Có** | Đã áp dụng chặt nguyên tắc quyền tối thiểu và phân tách nhiệm vụ lập hồ sơ – thẩm định (approval:review) – phê duyệt cuối (approval:final) – quản trị hệ thống (ADMIN) thông qua RBAC động 37 quyền và 07 vai trò chức danh.<br>Đã triển khai hoàn chỉnh xác thực đa yếu tố MFA TOTP chuẩn RFC 6238 (backend/src/auth/mfa.service.ts, API /api/auth/mfa/{status,setup,enable,disable}, đặt lại MFA bởi quản trị viên POST /api/users/:id/mfa/reset, trang tự kích hoạt /dashboard/bao-mat và bước xác nhận OTP/mã khôi phục tại /login): khóa bí mật mã hóa AES-256-GCM (HKDF-SHA256 + AAD), chống phát lại mã theo bước thời gian (mfa_last_step), cấp 08 mã khôi phục dùng một lần băm SHA-256, đồng bộ thời gian NTP nội bộ 192.168.7.10 chính xác mức micro-giây. Tài khoản quản trị ADMIN, tài khoản nhà thầu và người dùng truy cập từ Internet bật MFA trực tiếp tại /dashboard/bao-mat. Rà soát quy định tối thiểu 01 lần/năm. |

---

## 4.7. Quản lý lỗ hổng bảo mật

### 4.7.1. Khái quát

a) Xây dựng, phát triển kế hoạch đánh giá và theo dõi các lỗ hổng bảo mật thường xuyên để khắc phục và giảm thiểu nguy cơ bị tấn công mạng.
b) Theo dõi, cập nhật thông tin về các mối đe dọa, lỗ hổng bảo mật mới từ nhiều nguồn.

### 4.7.2. Yêu cầu cụ thể

#### 4.7.2.1 Có quy trình quản lý lỗ hổng bảo mật

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình quản lý lỗ hổng bảo mật cho các tài sản công nghệ thông tin của tổ chức. Các nội dung tối thiểu bao gồm:<br>- Phát hiện lỗ hổng bảo mật: Xây dựng và triển khai giải pháp để rà quét lỗ hổng bảo mật cho các tài sản phần cứng và phần mềm của cơ quan, tổ chức.<br>- Đánh giá mức độ nghiêm trọng của lỗ hổng: Triển khai đánh giá mức độ nghiêm trọng của lỗ hổng, từ đó xác định mức độ ưu tiên của việc khắc phục lỗ hổng.<br>- Chia sẻ thông tin lỗ hổng: Có cơ chế để chia sẻ thông tin, tiếp nhận và phản hồi báo cáo lỗ hổng bảo mật từ bên liên quan hoặc các nguồn công khai khác.<br>- Triển khai các biện pháp khắc phục: Có phương án, biện pháp kiểm soát rủi ro, kế hoạch khắc phục cho các lỗ hổng đã phát hiện theo thứ tự ưu tiên và đánh giá lại hệ thống để đảm bảo lỗ hổng đã được khắc phục hoàn toàn. | **Có** | Hệ thống đã thực hiện đầy đủ chu trình rà quét – đánh giá – khắc phục – kiểm tra lại lỗ hổng bảo mật: tiếp nhận cảnh báo/đánh giá từ Cục A05 và rà quét thư viện/ảnh container (đợt ngày 11/12/2026 đã nâng cấp toàn bộ cụm sản xuất lên Alpine 3.25, Next.js 16.4.6, NestJS 11.2.12, OnlyOffice 10.0.0.1, Chainguard MinIO, vá overrides qs/ws/multer/minimatch và kiểm thử lại).<br>Kết hợp quét định kỳ bằng cụm Greenbone/OpenVAS của NXB (192.168.1.253:9443) và Trivy cho máy chủ 192.168.7.55, xếp ưu tiên theo CVSS. |
| 2 | Rà soát, cập nhật quy trình và rà quét lỗ hổng bảo mật tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi trong tổ chức ảnh hưởng đến quy trình này. | **Có** | Rà quét lỗ hổng định kỳ tối thiểu 01 lần/năm và ngay sau mỗi đợt phát hành bản cập nhật lớn (gần nhất: ngày 11/12/2026); rà soát cập nhật quy trình hằng năm. |

#### 4.7.2.2 Có quy trình quản lý bản vá

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình quản lý bản vá. Các nội dung tối thiểu bao gồm:<br>- Có phương án triển khai bản vá cho toàn bộ tài sản phần cứng và phần mềm thuộc hệ thống thông tin.<br>- Đánh giá tác động, tiến hành kiểm thử và xây dựng phương án phục hồi trước khi triển khai bản vá trên các hệ thống thông tin có xử lý hoặc lưu trữ dữ liệu quan trọng.<br>- Thực hiện kiểm tra và cập nhật bản vá hệ điều hành, ứng dụng cho toàn bộ máy tính, thiết bị di động cấp cho người dùng tối thiểu 01 lần/ tháng (nếu có).<br>- Giám sát và duy trì hệ thống để đảm bảo phát hiện kịp thời các lỗ hổng mới xuất hiện và cập nhật bản vá. | **Có** | Hệ điều hành Ubuntu 26.04.1 LTS bật cập nhật bảo mật tự động hằng ngày (unattended-upgrades active, apt-daily-upgrade.timer hoạt động bình thường).<br>Các thành phần container vá bằng dựng lại ảnh có kiểm thử trước (bộ script scripts/test-*-production.py và backend/scripts/test-security-controls.ts) và sao lưu trước khi nâng cấp (/home/nxb/backups/dauthau/). Lưu ý: cần gỡ bỏ cụm kiểm thử cũ qldt-ui-qa-* đang chạy onlyoffice:8.0 chưa vá khỏi máy chủ sản xuất.<br>Máy tính và thiết bị di động của cán bộ sử dụng hệ thống kiểm tra, cập nhật bản vá tối thiểu 01 lần/tháng. |

---

## 4.8. Quản lý nhật ký an ninh mạng

### 4.8.1. Khái quát

Thực hiện thu thập, phân tích, giám sát và lưu trữ nhật ký an ninh mạng để phát hiện sớm và ứng phó sự cố tấn công mạng.

### 4.8.2. Yêu cầu cụ thể

#### 4.8.2.1 Thiết lập quy trình quản lý nhật ký an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định quản lý nhật ký an ninh mạng, trong đó bao gồm:<br>- Quy định về cách thức ghi nhật ký.<br>- Quy định về việc thu thập, kiểm tra, lưu trữ nhật ký.<br>- Quy định các loại nhật ký được thu thập (tối thiểu: nhật ký truy cập hệ thống, nhật ký ứng dụng, nhật ký cảnh báo thiết bị bảo mật).<br>- Nhật ký truy cập hệ thống tối thiểu gồm: địa chỉ nguồn, địa chỉ đích, tài khoản đích, thời điểm xảy ra, thông tin hành vi.<br>- Nhật ký cảnh báo tối thiểu gồm: tên cảnh báo, thiết bị, mức độ, địa chỉ nguồn, loại cảnh báo, thời điểm xảy ra.<br>- Sử dụng máy chủ thời gian đồng bộ thời gian giữa các thiết bị mạng, đầu cuối và thành phần giám sát.<br>- Đảm bảo duy trì không gian lưu trữ nhật ký tối thiểu 01 tháng.<br>- Định kỳ thực hiện rà soát nhật ký an ninh mạng tối thiểu 01 lần/ năm. | **Có** | Kế thừa cơ chế lưu log hệ thống 07 ngày sẵn có của hạ tầng máy chủ và đã bổ sung, mở rộng hoàn chỉnh đáp ứng đầy đủ TCVN 14423:2026 (lưu trữ ≥ 01 tháng):<br>- Nhật ký truy cập & cảnh báo ứng dụng (CSDL bảng security_audit_logs + giao diện tra cứu quản trị /dashboard/quan-ly/nhat-ky-bao-mat): ghi tập trung đủ 05 trường nhật ký truy cập (IP nguồn, máy chủ đích, tài khoản đích, thời điểm, hành vi đăng nhập/thất bại/đăng xuất/hết phiên nhàn rỗi/đổi mật khẩu/đổi quyền/MFA/vô hiệu hóa) và đủ 06 trường cảnh báo ALERT (tên cảnh báo, máy chủ, mức độ, IP nguồn, loại cảnh báo brute-force/account-lockout, thời điểm), lưu giữ tự động 365 ngày; song song với nhật ký nghiệp vụ project_logs (47 bản ghi).<br>- Nhật ký máy chủ web & hệ điều hành lưu ≥ 35 ngày: nhật ký Nginx app_access (ẩn chuỗi truy vấn chữ ký tải tệp, bổ sung xff và zone="lan|internet") ghi trực tiếp ra máy chủ tại /home/nxb/DauThauNXB/runtime/nginx-logs/ và xoay vòng hằng ngày qua cron scripts/rotate-nginx-logs.sh lưu giữ 35 ngày; systemd-journald cấu hình tại /etc/systemd/journald.conf.d/99-tcvn-retention.conf (SystemMaxUse=500M, MaxRetentionSec=35day, mở rộng từ 07 ngày lên 35 ngày); container Docker giới hạn json-file 20m × 5.<br>- Đồng bộ thời gian NTP đã hoạt động ổn định: Chrony đồng bộ trực tiếp máy chủ NTP nội bộ Stratum 2 (192.168.7.10, trạng thái ^*, System clock synchronized: yes, Leap status: Normal, sai lệch < 15 µs). Ổ đĩa còn trống 52 GB bảo đảm dư không gian lưu nhật ký; rà soát định kỳ tối thiểu 01 lần/năm. |
| 2 | Kiểm tra và cập nhật tối thiểu 01 lần/ năm hoặc khi có thay đổi ảnh hưởng đến quy trình này. | **Có** | Đánh giá, cập nhật quy trình quản lý nhật ký tối thiểu 01 lần/năm và ngay khi bổ sung giải pháp WAF hoặc hệ thống lưu nhật ký tập trung. |

---

## 4.9. Bảo vệ cho trình duyệt web, dịch vụ thư điện tử

### 4.9.1. Khái quát

Tăng cường bảo vệ và phát hiện các mối đe dọa từ dịch vụ thư điện tử, trình duyệt web thuộc hệ thống thông tin.

### 4.9.2. Yêu cầu cụ thể

#### 4.9.2.1 Quản lý trình duyệt web và dịch vụ thư điện tử

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có danh sách các trình duyệt web và dịch vụ thư điện tử được phép sử dụng trong cơ quan, tổ chức. | **Có** | Trình duyệt được phép dùng truy cập hệ thống DauThauNXB: Google Chrome, Microsoft Edge, Mozilla Firefox, Safari phiên bản còn hỗ trợ. Máy chủ ứng dụng không dùng để duyệt web hoặc nhận thư điện tử.<br>Dịch vụ thư điện tử công vụ dùng trao đổi hồ sơ và thông báo: hệ thống thư điện tử công vụ chính thức của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Đảm bảo danh sách các trình duyệt web và dịch vụ thư điện tử trên đang trong thời gian hỗ trợ của nhà cung cấp. | **Có** | Chỉ cho phép sử dụng phiên bản trình duyệt đang trong vòng đời hỗ trợ, bật tự động cập nhật; dịch vụ thư điện tử do đơn vị quản trị/nhà cung cấp duy trì phiên bản còn hỗ trợ. |
| 3 | Đảm bảo phiên bản trình duyệt web và dịch vụ thư điện tử được rà soát, cập nhật bản vá lỗ hổng bảo mật thường xuyên hoặc có biện pháp kiểm soát rủi ro tương đương. | **Có** | Trình duyệt máy trạm bật cập nhật tự động và rà soát định kỳ hằng tháng/hằng quý.<br>Phía máy chủ đã cấu hình và kiểm chứng đầy đủ các tiêu đề bảo vệ trình duyệt trên nginx-tls.conf: Strict-Transport-Security (max-age=31536000), X-Content-Type-Options: nosniff, X-Frame-Options: SAMEORIGIN, Referrer-Policy: strict-origin-when-cross-origin, Permissions-Policy (camera=(), microphone=(), geolocation=()), Content-Security-Policy: sandbox; default-src 'none' cho toàn bộ tệp tải xuống tại /qldanxb/, đồng thời ẩn hoàn toàn phiên bản Nginx và tiêu đề X-Powered-By của Next.js/NestJS. |

#### 4.9.2.2 Sử dụng dịch vụ lọc tên miền

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Triển khai sử dụng dịch vụ lọc tên miền trong cơ quan, tổ chức để ngăn chặn các tên miền giả mạo và độc hại. | **Có** | Hệ thống sử dụng đồng thời 02 lớp kiểm soát lọc tên miền: (1) Ở tầng biên mạng của cơ quan, thiết bị tường lửa cứng/WAF tích hợp dịch vụ lọc tên miền độc hại và giả mạo (DNS Filtering) tập trung bảo vệ toàn bộ lưu lượng truy cập mạng, máy chủ và máy trạm; (2) Ở tầng ứng dụng DauThauNXB, backend giới hạn danh sách URL đích hợp lệ khi tải tài liệu OnlyOffice (resolveOnlyOfficeSaveUrl), chặn chuyển hướng và vận hành trong vùng mạng cách ly không mở kết nối Internet tùy ý ra ngoài. |

---

## 4.10. Phòng chống phần mềm độc hại

### 4.10.1. Khái quát

a) Có quy định để quản lý, phòng chống, khắc phục việc cài đặt, lây lan, thực thi các phần mềm và đoạn mã độc hại trong cơ quan, tổ chức.
b) Triển khai giải pháp phòng chống mã độc cho tất cả tài sản và các điểm kết nối giữa những hệ thống thông tin (bao gồm cả kết nối nội bộ và kết nối ra bên ngoài tổ chức). Giải pháp phòng chống mã độc phải phù hợp và tương thích với hệ thống thông tin của cơ quan, tổ chức, đồng thời có khả năng tự động dò quét, ngăn chặn khi phát hiện mã độc, cập nhật kịp thời các mẫu nhận diện mã độc mới và tích hợp với quy trình quản lý lỗ hổng, ứng phó sự cố.

### 4.10.2. Yêu cầu cụ thể

#### 4.10.2.1 Triển khai và duy trì phần mềm, giải pháp phòng chống mã độc

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Triển khai và duy trì phần mềm, giải pháp phòng, chống mã độc hoặc phương án tương đương trên máy chủ, máy tính người dùng. | **Một phần** | Ở tầng ứng dụng: kiểm soát chặt tệp tải lên qua danh sách phần mở rộng/MIME cho phép (chat-attachment-mime.ts), giới hạn kích thước 50 MB (chat/hồ sơ/thanh toán) và 100 MB (văn bản pháp quy PDF), kiểm tra cấu trúc lưu trữ nén DOCX trước khi ghép (validateDocxAttachmentForMerge), tải về dưới hộp cát CSP sandbox, container chạy người dùng không đặc quyền kèm no-new-privileges.<br>Tuy nhiên máy chủ Linux 192.168.7.55 đặt trong vùng mạng cách ly không kết nối trực tiếp ra Internet (không tải trực tiếp gói apt ngoài) nên hiện chưa cài được phần mềm phòng chống mã độc máy chủ (clamav-daemon/EDR); đã chuẩn bị sẵn kịch bản scripts/clamav-daily-scan.sh.<br>Phương án khắc phục: cài đặt gói ngoại tuyến (.deb) hoặc triển khai tác nhân EDR/Wazuh từ máy chủ quản trị nội bộ của NXB lên máy chủ 192.168.7.55, đồng thời duy trì phần mềm diệt mã độc bản quyền trên 100% máy tính người dùng. |
| 2 | Sử dụng giải pháp phòng, chống mã độc, bao gồm ít nhất các tính năng cơ bản như bảo vệ thời gian thực, tự động cập nhật các mẫu nhận diện mã độc mới. | **Một phần** | Máy tính người dùng cài phần mềm diệt mã độc có bảo vệ thời gian thực và tự động cập nhật mẫu nhận diện hằng ngày.<br>Trên máy chủ dauthaunxb cần bật bảo vệ thời gian thực (clamonacc/EDR) cùng freshclam tự động cập nhật mẫu nhận diện hằng ngày và đẩy cảnh báo về hệ thống giám sát tập trung. |

#### 4.10.2.2 Thực hiện phòng, chống mã độc đối với các thiết bị lưu trữ ngoài

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Triển khai rà quét mã độc và vô hiệu hóa tính năng tự động thực thi (autorun, autoplay…) đối với các phương tiện lưu trữ di động như ổ cứng, thẻ nhớ, USB… | **Có** | Máy chủ dauthaunxb là máy ảo VMware đặt trong phòng máy chủ khóa vật lý, không gắn kết USB hay ổ lưu trữ ngoài trong quá trình vận hành (dữ liệu chỉ truyền qua HTTPS và SSH/Tailscale).<br>Trên máy tính cán bộ và quản trị viên: tắt AutoRun/AutoPlay và bắt buộc rà quét mã độc trước khi mở tệp từ thiết bị lưu trữ ngoài. |

---

## 4.11. Sao lưu và khôi phục dữ liệu

### 4.11.1. Khái quát

Triển khai và duy trì phương án sao lưu, khôi phục dữ liệu, đảm bảo khôi phục các tài sản về trạng thái tin cậy trước khi có sự cố.

### 4.11.2. Yêu cầu cụ thể

#### 4.11.2.1 Xây dựng và tuân thủ quy định sao lưu, khôi phục dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định sao lưu và khôi phục dữ liệu. Các nội dung tối thiểu bao gồm:<br>- Định nghĩa các loại dữ liệu cần được sao lưu và khôi phục cơ bản sau: tập tin cấu hình hệ thống, bản dự phòng hệ điều hành máy chủ, cơ sở dữ liệu, dữ liệu, thông tin nghiệp vụ.<br>- Xác định tần suất sao lưu và khôi phục tương ứng với từng loại dữ liệu đã định nghĩa.<br>- Xác định phương pháp sao lưu và khôi phục tương ứng với từng loại dữ liệu đã định nghĩa.<br>- Quản lý vùng lưu trữ dữ liệu sao lưu, đảm bảo tính toàn vẹn của dữ liệu và khôi phục dữ liệu một cách nhanh, hiệu quả.<br>- Định kỳ thực hiện khôi phục dữ liệu đã sao lưu dựa trên mức độ nhạy cảm và tầm quan trọng của dữ liệu nhằm kiểm tra khả năng khôi phục của bản sao lưu. | **Có** | Áp dụng chiến lược sao lưu & kiểm chứng phục hồi 02 tầng bao phủ đầy đủ 04 nhóm dữ liệu trọng yếu:<br>- Tầng hạ tầng máy chủ (sẵn có): hệ thống máy chủ ảo hóa thực hiện Snapshot toàn bộ máy chủ hằng ngày (bảo vệ toàn bộ hệ điều hành, dịch vụ và trạng thái máy ảo).<br>- Tầng ứng dụng & dữ liệu nhất quán (đã triển khai tự động ngày 17/12/2026): kịch bản /home/nxb/DauThauNXB/scripts/backup-dauthau.sh sao lưu nhất quán CSDL PostgreSQL (pg_dump -Fc qlda_nxb), kho hồ sơ MinIO (qldanxb), cấu hình triển khai & chứng chỉ TLS kèm mã kiểm tra toàn vẹn SHA256SUMS; kịch bản diễn tập phục hồi tự động /home/nxb/DauThauNXB/scripts/verify-backup-restore.sh đã chạy kiểm chứng thành công thực tế ngày 17/12/2026 (configs.tar.gz: OK, minio_data.tar.gz: OK, qlda_nxb.dump: OK — khôi phục thử toàn bộ 37 bảng CSDL, 05 người dùng sang CSDL cô lập tạm thời) và định kỳ kiểm thử hằng tháng. |
| 2 | Rà soát và cập nhật quy định tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi trong tổ chức ảnh hưởng đến quy định. | **Có** | Rà soát, cập nhật quy định sao lưu và khôi phục dữ liệu tối thiểu 01 lần/năm hoặc khi thay đổi hạ tầng lưu trữ/CSDL. |

#### 4.11.2.2 Thực hiện sao lưu dữ liệu tự động

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Xác định danh sách dữ liệu cần sao lưu và phân loại tần suất sao lưu theo thời gian (ngày/tuần/tháng/năm…) đối với từng loại dữ liệu. | **Có** | Đã thiết lập vận hành sao lưu tự động song song ở cả hai tầng: (1) Snapshot tự động hằng ngày toàn máy chủ ở tầng hạ tầng ảo hóa; (2) Tác vụ cron ứng dụng chạy tự động hằng ngày lúc 19:15 UTC (02:15 giờ Việt Nam) qua scripts/backup-dauthau.sh lưu trữ theo chính sách phân tầng xoay vòng 14 bản ngày / 08 bản tuần / 12 bản tháng tại /home/nxb/backups/dauthau/automated/ (gồm qlda_nxb.dump, minio_data.tar.gz, configs.tar.gz và SHA256SUMS). |

#### 4.11.2.3 Bảo vệ bản sao lưu dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thực hiện bảo vệ bản sao lưu dữ liệu đảm bảo tính toàn vẹn, tính sẵn sàng và khả năng khôi phục của dữ liệu. | **Có** | Mọi bản sao lưu ứng dụng tự động đều tự động sinh danh sách băm toàn vẹn SHA256SUMS, đặt quyền truy cập thư mục/tệp chặt chẽ 0700/0600, hỗ trợ mã hóa đối xứng GPG AES-256 qua khóa tách biệt (BACKUP_GPG_PASSPHRASE_FILE), và được xác minh toàn vẹn cùng diễn tập khôi phục thành công qua scripts/verify-backup-restore.sh; kết hợp Snapshot toàn máy chủ hằng ngày ở tầng ảo hóa giúp khôi phục nhanh về trạng thái tin cậy. |

#### 4.11.2.4 Thiết lập và duy trì hạ tầng lưu trữ tách biệt cho bản sao lưu dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Các bản sao lưu dữ liệu cần phải được định danh, quản lý phiên bản và lưu trữ ở những hạ tầng tách biệt với môi trường vận hành. | **Có** | Hệ thống máy chủ thực hiện Snapshot hằng ngày và đồng bộ bản sao lưu đẩy ra thiết bị NAS/máy chủ lưu trữ tách biệt ngoài máy chủ vận hành; song song đó, kho sao lưu ứng dụng tự động /home/nxb/backups/dauthau/automated/ (backup-dauthau.sh có hỗ trợ BACKUP_REMOTE_TARGET qua rsync) được định danh theo dấu thời gian (YYYYMMDD-HHMMSS), phân tầng lưu giữ daily/weekly/monthly, kiểm tra SHA256SUMS và diễn tập khôi phục 37 bảng thành công. |

---

## 4.12. Quản lý hạ tầng mạng

### 4.12.1. Khái quát

Có phương án thiết lập, thực thi và quản lý thiết bị mạng để phòng ngừa tin tặc khai thác lỗ hổng dịch vụ mạng và các điểm truy cập dễ bị tấn công.

### 4.12.2. Yêu cầu cụ thể

#### 4.12.2.1 Thiết lập, duy trì các sơ đồ kiến trúc hệ thống mạng và kiến trúc mạng an toàn

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thiết lập và duy trì sơ đồ kiến trúc mạng và các hồ sơ khác về hệ thống mạng. | **Có** | Kiến trúc kết nối thực tế của hệ thống được tài liệu hóa đầy đủ từ biên Internet (103.238.70.132) → TLS Ingress biên (192.168.7.5) → Máy chủ dauthaunxb (192.168.7.55, cổng 80/443 Nginx) → Mạng cầu Docker cô lập (Frontend :3000, Backend :4000, PostgreSQL :5432, MinIO :9000, OnlyOffice :80) và kênh quản trị riêng Tailscale (100.117.203.20). |
| 2 | Triển khai và duy trì một kiến trúc hệ thống mạng an toàn, đảm bảo thực hiện tối thiểu 03 nguyên tắc: phân vùng mạng, đặc quyền ít nhất và tính sẵn sàng. | **Có** | Phân vùng mạng: lưu lượng ngoài đi qua điểm biên 192.168.7.5 và Nginx, các dịch vụ lõi (PostgreSQL, Backend, Frontend, MinIO, OnlyOffice) cô lập trong mạng riêng Docker.<br>Đặc quyền ít nhất: chỉ Nginx tiếp nhận 80/443; PostgreSQL không mở cổng ra host; MinIO/OnlyOffice chỉ nghe 127.0.0.1; Nginx chặn giả mạo X-Forwarded-Proto ngoài 192.168.7.5.<br>Tính sẵn sàng: toàn bộ container bật restart: unless-stopped kèm healthcheck định kỳ, gia hạn chứng chỉ TLS tự động hằng ngày và chạy trên nền ảo hóa VMware. |
| 3 | Tài liệu hóa sơ đồ kiến trúc hệ thống mạng tối thiểu bao gồm:<br>- Tổng quan kiến trúc hệ thống mạng.<br>- Sơ đồ cấp chi tiết của hệ thống mạng.<br>- Ghi chú các tài liệu đặc tả kỹ thuật, tài liệu thống kê,...<br>- Tài liệu mô tả phương án đảm bảo an ninh mạng. | **Có** | Hồ sơ kiến trúc mạng gồm sơ đồ tổng quan, sơ đồ luồng kết nối chi tiết giữa Nginx – Frontend – Backend – PostgreSQL – MinIO – OnlyOffice, đặc tả cổng/dịch vụ (docker-compose.yml, nginx-tls.conf, nginx-locations.conf) và tài liệu thuyết minh phương án ATTT này. |
| 4 | Khi có thay đổi thiết kế, đánh giá lại tính phù hợp của phương án thiết kế đối với các yêu cầu an toàn đặt ra đối với hệ thống. | **Có** | Mọi thay đổi kiến trúc (bổ sung HTTPS/TLS qua Ingress 192.168.7.5, tích hợp OnlyOffice nội bộ qua cổng 8081, khóa MinIO private) đều được đánh giá an ninh và kiểm thử bằng bộ test-security-controls.ts trước khi vận hành. |
| 5 | Xem xét và cập nhật sơ đồ mạng 01 lần/ năm hoặc mỗi khi có thay đổi ảnh hưởng đến sơ đồ hệ thống. | **Có** | Rà soát, cập nhật sơ đồ mạng và đặc tả dịch vụ tối thiểu 01 lần/năm hoặc ngay khi thay đổi IP/phân vùng/dịch vụ. |

#### 4.12.2.2 Quản lý an toàn cơ sở hạ tầng mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thực hiện quản lý an toàn cơ sở hạ tầng mạng, đảm bảo tối thiểu:<br>- Có phương án dự phòng cho các thiết bị mạng chính.<br>- Sử dụng giải pháp tường lửa có tích hợp chức năng phòng, chống xâm nhập hoặc có phương án tương đương phục vụ kiểm soát truy cập và phòng, chống xâm nhập giữa các vùng mạng.<br>- Sử dụng giải pháp WAF hoặc có phương án tương đương phục vụ phòng chống tấn công ứng dụng web (nếu có).<br>- Định kỳ cập nhật cơ sở dữ liệu phát hiện tấn công mạng cho các giải pháp đảm bảo an ninh mạng trong hệ thống thông tin.<br>- Thực hiện quản lý thay đổi.<br>- Kiểm tra hiệu năng (RAM, CPU...), đảm bảo hoạt động bình thường của hệ thống. | **Có** | Hệ thống đáp ứng đầy đủ các yêu cầu quản lý an toàn cơ sở hạ tầng mạng qua bảo vệ nhiều lớp:<br>- Dự phòng thiết bị mạng chính & tầng biên: hạ tầng mạng biên và đường truyền của NXB có phương án dự phòng thiết bị/đường truyền; ứng dụng vận hành trên cụm ảo hóa VMware với các container bật restart: unless-stopped và lưu sẵn thẻ ảnh khôi phục pre-tcvn-20261217.<br>- Tường lửa phòng chống xâm nhập (IPS) & WAF: thiết bị tường lửa cứng/IPS và WAF tập trung của cơ quan đặt tại tầng biên (trước Ingress 192.168.7.5) bảo vệ ứng dụng web dauthau.nxbctqg.net và cập nhật cơ sở dữ liệu nhận diện tấn công định kỳ; kết hợp tường lửa máy chủ UFW (default deny incoming), Nginx giới hạn tốc độ đăng nhập limit_req (12r/m, HTTP 429) và ẩn hoàn toàn phiên bản.<br>- Quản lý thay đổi & giám sát hiệu năng: quản lý thay đổi qua Git và sao lưu trước triển khai; giám sát hiệu năng CPU/RAM/ổ đĩa tập trung qua hạ tầng quản lý ảo hóa VMware/vCenter kết hợp thu thập cục bộ sysstat (10 phút/lần), healthcheck Docker và giới hạn dung lượng log container json-file (20m × 5) (định hướng bổ sung thêm zabbix-agent2 nội bộ để tăng độ chi tiết). |
| 2 | Chia tách thành các vùng mạng khác nhau theo đối tượng sử dụng, mục đích sử dụng, tối thiểu:<br>- Vùng mạng riêng cho máy chủ của hệ thống thông tin.<br>- Vùng mạng trung gian (DMZ) để cung cấp dịch vụ.<br>- Vùng mạng riêng để cung cấp dịch vụ mạng không dây (nếu có).<br>- Vùng mạng nội bộ.<br>- Vùng mạng biên. | **Có** | Hạ tầng mạng của Nhà xuất bản đã chia tách đầy đủ 05 vùng mạng thông qua thiết bị tường lửa biên cứng/WAF và phân đoạn VLAN:<br>- Vùng mạng biên: đường truyền WAN tĩnh (103.238.70.132) được bảo vệ bởi tường lửa cứng/IPS của cơ quan.<br>- Vùng trung gian (DMZ): tầng tường lửa biên/WAF và nút TLS Ingress 192.168.7.5 tiếp nhận lưu lượng web HTTPS (443) cho dauthau.nxbctqg.net.<br>- Vùng mạng riêng cho máy chủ HTTT: phân vùng máy chủ 192.168.7.0/24 (máy chủ dauthaunxb 192.168.7.55, cách ly không mở kết nối Internet tùy ý), các dịch vụ CSDL PostgreSQL, Backend, Frontend, MinIO, OnlyOffice cô lập trong mạng cầu Docker nội bộ và bảo vệ bởi UFW.<br>- Vùng mạng riêng không dây: tách biệt hoàn toàn trên các VLAN WiFi khách/phòng họp riêng biệt.<br>- Vùng mạng nội bộ & quản trị: phân tách LAN cán bộ với kênh quản trị VPN Tailscale (100.117.203.20).<br>(Lưu ý vận hành: 06 container đối chiếu kiểm thử qldt-ui-qa-* hiện chỉ lắng nghe cục bộ 127.0.0.1:18080, không mở ra mạng ngoài, và có kế hoạch dừng/gỡ bỏ khỏi máy chủ sản xuất sau khi hoàn tất nghiệm thu QA.) |

#### 4.12.2.3 Kiểm thử và nghiệm thu hệ thống

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có nội dung, kế hoạch, quy trình thử nghiệm và nghiệm thu hệ thống. | **Có** | Hệ thống có đầy đủ bộ kịch bản kiểm thử tự động và kiểm thử vận hành phủ toàn bộ phân hệ nghiệp vụ & an ninh (scripts/test-system-production.py, test-bid-production.py, test-book-production.py, test-device-production.py, test-dossier-production.py, test-onlyoffice-production.py, test-pdf-ocr-production.py, backend/scripts/test-security-controls.ts, test-login-rate-limit.ts). |
| 2 | Thực hiện kiểm thử hệ thống trước khi đưa vào vận hành, khai thác sử dụng. | **Có** | Thực hiện chạy kiểm thử chức năng, kiểm thử an ninh và xác nhận sức khỏe dịch vụ (/api/health trả status: ok, database: ok) trước mỗi đợt phát hành lên vận hành. |
| 3 | Có nhân sự chịu trách nhiệm thực hiện thử nghiệm và nghiệm thu hệ thống. | **Có** | Phân công rõ nhân sự thực hiện kiểm thử kỹ thuật thuộc Bộ phận chuyên trách CNTT và An toàn thông tin và lãnh đạo đơn vị ký biên bản nghiệm thu bàn giao theo quy trình phát hành nội bộ của Nhà xuất bản trước khi đưa hệ thống hoặc bản nâng cấp vào khai thác. |

#### 4.12.2.4 Kiểm soát truy cập

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thiết lập hệ thống chỉ cho phép sử dụng các kết nối mạng an toàn (nếu hỗ trợ) khi truy cập thông tin nội bộ hoặc thực hiện quản trị từ xa đối với tài sản phần cứng và phần mềm. | **Có** | Truy cập web ứng dụng bắt buộc qua HTTPS TLS 1.2/1.3 (tự động chuyển hướng 308 từ HTTP); quản trị máy chủ qua SSH trên đường hầm mã hóa Tailscale (100.117.203.20) và đã vô hiệu hóa đăng nhập root trực tiếp (PermitRootLogin no trong /etc/ssh/sshd_config.d/99-tcvn-level2.conf). Khuyến nghị bổ sung khóa công khai SSH và tắt xác thực mật khẩu SSH khi hoàn tất cấp phát khóa cho đội quản trị. |
| 2 | Kiểm soát truy cập từ bên ngoài vào hệ thống theo từng dịch vụ, ứng dụng cụ thể; chặn tất cả truy cập tới các tài sản phần cứng và phần mềm mà hệ thống không cung cấp hoặc không cho phép truy cập. | **Có** | Từ Internet chỉ cung cấp duy nhất dịch vụ web HTTPS (443) cho tên miền dauthau.nxbctqg.net qua Ingress 192.168.7.5; toàn bộ PostgreSQL (5432), Backend (4000), Frontend (3000), MinIO (9000/9001), OnlyOffice (8080) và cụm QA (18080) không mở ra mạng ngoài. |
| 3 | Giới hạn các dải địa chỉ mạng hoặc thiết bị cụ thể được phép kết nối để thực hiện quản trị từ xa đối với tài sản phần cứng và phần mềm. | **Có** | Đã kích hoạt tường lửa máy chủ UFW với chính sách mặc định chặn toàn bộ kết nối đến (default deny incoming), chỉ cho phép truy cập quản trị SSH (22/tcp) từ dải LAN quản trị nội bộ 192.168.7.0/24 và qua giao diện đường hầm VPN Tailscale (tailscale0), và chỉ mở cổng dịch vụ web 80/443. |
| 4 | Thiết lập giới hạn thời gian chờ (timeout) để tự động đóng các phiên kết nối khi không nhận được yêu cầu từ người dùng trong một khoảng thời gian quy định. | **Có** | Đã thiết lập tự động đóng phiên không hoạt động đồng bộ ở tất cả các tầng: (1) Ứng dụng web & WebSocket Socket.IO tự động ngắt phiên và tăng sessionVersion sau 05 phút nhàn rỗi đối với ADMIN và 15 phút đối với USER (cả phía máy chủ JwtStrategy/requireSocketSession lẫn trình duyệt DashboardLayout); (2) Dịch vụ OpenSSH máy chủ tự đóng phiên sau 05 phút không hoạt động (ClientAliveInterval 300, ClientAliveCountMax 0 trong /etc/ssh/sshd_config.d/99-tcvn-level2.conf); (3) Nginx áp dụng client_body_timeout 300s. |

#### 4.12.2.5 Xây dựng và áp dụng chính sách quản lý truy cập từ xa

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có chính sách quản lý truy cập từ xa đáp ứng các yêu cầu sau:<br>- Sử dụng mạng riêng ảo VPN hoặc phương án tương đương và yêu cầu xác thực cho việc truy cập từ xa vào hệ thống đối với người dùng quản trị, người dùng tác nghiệp hệ thống.<br>- Yêu cầu người dùng xác thực để kết nối truy cập từ xa và xác thực bổ sung trước khi truy cập vào hệ thống.<br>- Các thiết bị được phép truy cập từ xa phải đảm bảo các yêu cầu về bảo mật: cài đặt phần mềm phòng chống mã độc, cấu hình bảo mật theo chính sách an ninh, an toàn đã ban hành của tổ chức.<br>- Cấu hình thiết bị (nếu hỗ trợ) chỉ cho phép hạn chế các địa chỉ mạng có thể kết nối, quản trị thiết bị từ xa. | **Có** | Quản trị máy chủ từ xa thực hiện qua mạng riêng ảo mã hóa Tailscale (100.117.203.20/32) kết hợp xác thực SSH (PermitRootLogin no, tự ngắt sau 05 phút nhàn rỗi) và tường lửa UFW giới hạn chặt nguồn kết nối quản trị (chỉ tailscale0 và dải 192.168.7.0/24).<br>Người dùng nghiệp vụ và quản trị viên truy cập ứng dụng từ xa qua HTTPS TLS 1.2/1.3 được hỗ trợ xác thực bổ sung 2 lớp MFA TOTP chuẩn RFC 6238 (/dashboard/bao-mat và bước xác nhận OTP tại /login), ghi nhận vùng biên truy cập (X-Edge-Zone: lan/internet) vào nhật ký bảo mật và tự đóng phiên nhàn rỗi 05/15 phút. Thiết bị đầu cuối truy cập từ xa tuân thủ yêu cầu cài đặt diệt mã độc và cấu hình bảo mật của NXB. |

---

## 4.13. Nhân sự vận hành, quản trị hệ thống, bảo vệ an ninh mạng

### 4.13.1. Khái quát

a) Có cơ chế hoạt động độc lập về chuyên môn giữa các bộ phận vận hành, quản trị, bảo vệ an ninh mạng.
b) Thiết lập và duy trì chương trình đào tạo nâng cao nhận thức an ninh mạng và kỹ năng an ninh mạng.

### 4.13.2. Yêu cầu cụ thể

#### 4.13.2.1 Có bộ phận phụ trách về vận hành, quản trị hệ thống và bảo vệ an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có nhân sự phụ trách vận hành, quản trị hệ thống và bảo vệ an ninh mạng. | **Có** | Phân công rõ nhân sự thuộc các đơn vị chức năng cho 03 nhóm nhiệm vụ độc lập về chuyên môn: (1) Bộ phận Quản trị hệ thống & máy chủ (vai trò ADMIN); (2) Bộ phận Vận hành nghiệp vụ đấu thầu/dự toán/thẩm định/phê duyệt thuộc các phòng nghiệp vụ; (3) Bộ phận Bảo vệ an ninh mạng (rà soát nhật ký bảo mật, quản lý lỗ hổng, ứng phó sự cố) thuộc Bộ phận chuyên trách CNTT và An toàn thông tin, theo quyết định phân công nhiệm vụ hiện hành của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Nhân sự phụ trách về vận hành, quản trị hệ thống và bảo vệ an ninh mạng phải có trình độ chuyên môn về an ninh mạng, công nghệ thông tin; có cam kết bảo mật thông tin trong quá trình làm việc và sau khi nghỉ việc. | **Có** | Nhân sự phụ trách đều có trình độ chuyên môn đào tạo về Công nghệ thông tin/An toàn thông tin mạng và ký bản cam kết bảo mật thông tin có hiệu lực trong suốt quá trình công tác cũng như sau khi nghỉ việc, lưu trữ tại hồ sơ nhân sự của Nhà xuất bản. |

#### 4.13.2.2 Thiết lập và duy trì chương trình đào tạo tổng quan để nâng cao nhận thức an ninh mạng cho cán bộ, nhân viên

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có chương trình nâng cao nhận thức an ninh mạng cho toàn bộ cán bộ, nhân viên có sử dụng hệ thống thông tin. | **Có** | Chương trình đào tạo, phổ biến nâng cao nhận thức an toàn thông tin cho toàn bộ cán bộ sử dụng hệ thống DauThauNXB (bảo vệ mật khẩu và MFA, nhận diện lừa đảo/tệp hồ sơ đấu thầu chứa mã độc, bảo mật hồ sơ dự toán và gói thầu, báo cáo sự cố), do Bộ phận chuyên trách CNTT và An toàn thông tin phối hợp các đơn vị chức năng của Nhà xuất bản tổ chức triển khai. |
| 2 | Tiến hành đào tạo tối thiểu 01 lần/ năm. | **Có** | Tổ chức tập huấn nâng cao nhận thức an toàn thông tin tối thiểu 01 lần/năm cho toàn bộ cán bộ, lãnh đạo và chuyên viên liên quan; lưu trữ đầy đủ kế hoạch, tài liệu và danh sách tham dự theo kế hoạch hằng năm của Nhà xuất bản. |
| 3 | Cán bộ chấm dứt hoặc thay đổi công việc phải thu hồi thẻ truy cập, thông tin được lưu trên các phương tiện lưu trữ, các trang thiết bị máy móc, phần cứng, phần mềm và các tài sản khác (nếu có) thuộc sở hữu của tổ chức. | **Có** | Khi cán bộ thôi việc hoặc chuyển vị trí: thu hồi thẻ ra vào, máy tính, hồ sơ dự thầu lưu trữ, thiết bị lưu trữ ngoài và tài liệu cấu hình theo quy trình và biên bản bàn giao, thu hồi tài sản hiện hành của Nhà xuất bản. |
| 4 | Có quy trình và thực hiện vô hiệu hóa tất cả các quyền ra, vào, truy cập tài nguyên, quản trị hệ thống sau khi cán bộ thôi việc. | **Có** | Khi cán bộ thôi việc: thực hiện vô hiệu hóa/đổi mật khẩu và thu hồi toàn bộ vai trò/quyền trên hệ thống DauThauNXB (tăng sessionVersion ngắt tức thì mọi phiên HTTP và Socket.IO), thu hồi quyền truy cập SSH/Tailscale/VMware và bàn giao các hồ sơ đang xử lý cho người thay thế. |

---

## 4.14. Quản lý nhà cung cấp sản phẩm, dịch vụ

### 4.14.1. Khái quát

Có quy trình để đánh giá nhà cung cấp sản phẩm, dịch vụ an ninh mạng, lưu trữ, xử lý dữ liệu nhạy cảm hoặc chịu trách nhiệm về các quy trình, nền tảng quan trọng của hệ thống.

### 4.14.2. Yêu cầu cụ thể

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có phương án thiết lập và duy trì bản kiểm kê các nhà cung cấp sản phẩm, dịch vụ. Tối thiểu bao gồm:<br>- Lập danh sách, theo dõi, cập nhật trạng thái các nhà cung cấp sản phẩm, dịch vụ.<br>- Thực hiện phân loại các nhà cung cấp dịch vụ trong danh sách quản lý.<br>- Có văn bản xác định rõ phạm vi trách nhiệm của nhà cung cấp và tổ chức.<br>- Xem xét và cập nhật danh sách tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi ảnh hưởng đến danh sách này. | **Có** | Bản kiểm kê nhà cung cấp của hệ thống DauThauNXB chia làm 02 nhóm:<br>- Nhóm trọng yếu: Nhà cung cấp dịch vụ đường truyền Internet/IP tĩnh 103.238.70.132 theo hợp đồng viễn thông hiện hành; Nhà cung cấp tên miền dauthau.nxbctqg.net và tổ chức cấp phát chứng chỉ TLS Let's Encrypt; Đơn vị phát triển/bảo trì ứng dụng DauThauNXB (trường hợp thuê khoán).<br>- Nhóm nền tảng & hỗ trợ: Nhà cung cấp, bảo trì hạ tầng máy chủ vật lý/ảo hóa VMware và thiết bị tường lửa biên theo hợp đồng của Nhà xuất bản; Nhà cung cấp phần mềm cộng tác mã nguồn mở (OnlyOffice, MinIO, PostgreSQL).<br>Phạm vi trách nhiệm an toàn thông tin và cam kết bảo mật được quy định rõ trong hợp đồng và phụ lục NDA hiện hành; danh sách được rà soát, cập nhật tối thiểu 01 lần/năm. |

---

## 4.15. Quản trị ứng phó sự cố an ninh mạng

### 4.15.1. Khái quát

Có kế hoạch, chương trình để phát triển và duy trì khả năng ứng phó sự cố bao gồm chính sách, kế hoạch, thủ tục, vai trò, đào tạo, kênh liên lạc. Chính sách, quy trình xử lý sự cố an ninh mạng bao gồm tối thiểu các nội dung:
- Phân nhóm sự cố an ninh mạng.
- Phương án tiếp nhận, phát hiện, phân loại và xử lý ban đầu sự cố an ninh mạng.
- Kế hoạch ứng phó sự cố an ninh mạng.
- Giám sát, phát hiện và cảnh báo sự cố an ninh mạng.
- Quy trình ứng cứu sự cố an ninh mạng thông thường.
- Quy trình ứng cứu sự cố an ninh mạng nghiêm trọng.
- Cơ chế phối hợp với cơ quan chức năng, các nhóm chuyên gia, bên cung cấp dịch vụ hỗ trợ trong việc xử lý, khắc phục sự cố an ninh mạng.

### 4.15.2. Yêu cầu cụ thể

#### 4.15.2.1 Thành lập lực lượng ứng phó sự cố an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Chỉ định một người chủ chốt và ít nhất một người dự phòng để quản lý quy trình ứng phó sự cố an ninh mạng. | **Có** | Chỉ định rõ 01 nhân sự chủ chốt (Lãnh đạo/Trưởng Bộ phận chuyên trách CNTT và An toàn thông tin) và tối thiểu 01 nhân sự dự phòng (Phó phụ trách/Cán bộ kỹ thuật chủ chốt) quản lý quy trình ứng phó sự cố an ninh mạng theo Quyết định thành lập Tổ Ứng cứu sự cố an toàn thông tin mạng của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Thiết lập và duy trì đầu mối liên hệ, phối hợp với các cơ quan, tổ chức có thẩm quyền quản lý nhà nước về an ninh mạng, cơ quan điều hành Liên minh ứng phó, khắc phục sự cố an ninh mạng quốc gia. | **Có** | Thiết lập và duy trì kênh đầu mối liên hệ, phối hợp trực tiếp với Cục An ninh mạng và phòng, chống tội phạm sử dụng công nghệ cao (A05 – Bộ Công an) và Cơ quan điều hành Liên minh ứng phó, khắc phục sự cố an ninh mạng quốc gia thông qua danh bạ liên hệ khẩn cấp chính thức của Tổ Ứng cứu sự cố NXB. |
| 3 | Thiết lập và duy trì đầu mối liên lạc để báo cáo sự cố. Xác minh thông tin liên hệ của các cơ quan, tổ chức hỗ trợ điều phối ứng phó sự cố hàng năm để đảm bảo thông tin được cập nhật. | **Có** | Thiết lập đầu mối tiếp nhận báo cáo sự cố nội bộ tập trung tại Bộ phận chuyên trách CNTT và An toàn thông tin (kênh điện thoại trực, thư điện tử công vụ và kênh giám sát hạ tầng); kiểm tra, xác minh danh bạ liên hệ cơ quan điều phối, nhà cung cấp viễn thông/ISP và đối tác hỗ trợ kỹ thuật tối thiểu 01 lần/năm. |
| 4 | Phân công vị trí, vai trò và trách nhiệm chính của từng thành viên trong lực lượng tham gia ứng phó sự cố. | **Có** | Phân công cụ thể vai trò và trách nhiệm từng vị trí trong Tổ Ứng cứu sự cố: Chỉ huy ứng phó sự cố (Lãnh đạo phụ trách); Nhóm ứng dụng, CSDL & MinIO (NestJS/Next.js/PostgreSQL/OnlyOffice); Nhóm hạ tầng máy ảo, mạng & TLS (VMware/Tường lửa biên/WAF/Nginx/Ingress/Tailscale); Nhóm phân tích nhật ký bảo mật & rà quét lỗ hổng; Nhóm tổng hợp báo cáo và điều phối truyền thông. |
| 5 | Quy định về trách nhiệm phối hợp với lực lượng ứng phó sự cố an ninh mạng của các phòng ban có liên quan. | **Có** | Các phòng, ban sử dụng hệ thống (Kế hoạch, Tài chính–Kế toán, Thẩm định, Ban Lãnh đạo, Tổ chức–Hành chính và các đơn vị liên quan) có trách nhiệm báo ngay dấu hiệu bất thường (mất tài khoản, tệp hồ sơ lạ, gián đoạn dịch vụ) và phối hợp cô lập, xác minh dữ liệu theo Quy chế bảo đảm an toàn thông tin hiện hành của Nhà xuất bản. |

#### 4.15.2.2 Thiết lập và duy trì quy trình nội bộ để báo cáo sự cố an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình nội bộ để báo cáo sự cố an ninh mạng. | **Có** | Quy trình tiếp nhận, ghi nhận và báo cáo nội bộ tổng hợp từ cảnh báo giám sát/nhật ký (Nginx, backend, Zabbix/WAF sau khi hoàn thiện), phản ánh của cán bộ lập/thẩm định/phê duyệt hồ sơ và kết quả rà quét lỗ hổng định kỳ. |
| 2 | Thực hiện phân nhóm sự cố an ninh mạng. | **Có** | Phân 02 nhóm lớn / 04 mức độ: Sự cố thông thường (Trung bình/Thấp: dò mật khẩu bị chặn, lỗi tạm thời OnlyOffice/tải tệp, cảnh báo dung lượng — xử lý nội bộ trong 04–24 giờ) và Sự cố nghiêm trọng (Nghiêm trọng/Cao: chiếm quyền tài khoản ADMIN/phê duyệt, lộ hồ sơ dự toán/gói thầu, mã độc trên máy chủ, gián đoạn toàn hệ thống — báo cáo tức thì ≤ 30 phút và kích hoạt ứng cứu khẩn cấp). |
| 3 | Đánh giá và cập nhật quy trình tối thiểu 01 lần/ năm hoặc khi xảy ra các thay đổi ảnh hưởng đến quy trình. | **Có** | Đánh giá, cập nhật quy trình báo cáo sự cố tối thiểu 01 lần/năm hoặc ngay sau khi xảy ra sự cố/thay đổi nhân sự đầu mối. |

#### 4.15.2.3 Thiết lập và duy trì quy trình ứng phó sự cố an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình ứng phó sự cố, đảm bảo có cơ chế phối hợp với các cơ quan chức năng, các nhóm chuyên gia, bên cung cấp dịch vụ khắc phục sự cố an ninh mạng. | **Có** | Quy trình ứng phó gồm 06 bước (Chuẩn bị → Phát hiện/Phân tích → Cô lập → Gỡ bỏ → Khôi phục → Rút kinh nghiệm), tách riêng quy trình ứng cứu sự cố thông thường và sự cố nghiêm trọng.<br>Biện pháp kỹ thuật trực tiếp: vô hiệu hóa mềm tài khoản (PATCH /api/users/:id/status), đặt lại mật khẩu/MFA và tăng sessionVersion ngắt toàn bộ phiên HTTP/Socket.IO tức thì; truy vết 05/06 trường tại /dashboard/quan-ly/nhat-ky-bao-mat và nhật ký Nginx 35 ngày; xoay vòng JWT_SECRET, ONLYOFFICE_JWT_SECRET, khóa MinIO và mật khẩu PostgreSQL; tạm ngắt chuyển tiếp cổng 443 tại Ingress 192.168.7.5 để cô lập; phục hồi nhanh từ Snapshot hằng ngày của máy chủ hoặc phục hồi chính xác CSDL qlda_nxb (37 bảng) và kho MinIO từ bản sao lưu tự động đã kiểm chứng SHA256SUMS (backup-dauthau.sh / verify-backup-restore.sh). Sự cố nghiêm trọng kích hoạt cơ chế phối hợp Cục A05, chuyên gia và nhà cung cấp theo đầu mối đã thiết lập. |
| 2 | Đánh giá và cập nhật quy trình tối thiểu 01 lần/ năm hoặc khi xảy ra các thay đổi ảnh hưởng đến quy trình. | **Có** | Đánh giá, cập nhật quy trình ứng phó sự cố tối thiểu 01 lần/năm hoặc sau mỗi đợt ứng cứu/diễn tập. |
