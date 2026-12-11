#!/usr/bin/env python3
"""Load a small, clearly marked set of Vietnamese sample workflows through the API."""
import argparse
import json
import os
from pathlib import Path
import secrets
import tempfile
from xml.sax.saxutils import escape
from zipfile import ZipFile
import urllib.error
import urllib.request

BOOK = 'feature:book-procurement'
EQUIPMENT = 'feature:equipment-procurement'
PROJECTS = 'feature:projects'
REVIEW = 'approval:review'
FINAL = 'approval:final'
PREFIX = 'KIỂM THỬ | '
BOOK_NAME = 'Cẩm nang xây dựng văn hóa đọc'
BOOK_PROJECT = PREFIX + 'In và phát hành Cẩm nang xây dựng văn hóa đọc'
EQUIPMENT_PROJECT = PREFIX + 'Nâng cấp phòng số hóa xuất bản phẩm'
INVESTOR = 'Trung tâm Xuất bản Minh Họa'
SUPPLIER = 'Công ty TNHH Thiết bị Sao Việt (mẫu)'
CABINET = 'Phòng Kế hoạch và Mua sắm'
START = '2026-11-18'
END = '2026-12-18'
BOOK_SUM = '48000000'
BOOK_WORDS = 'Bốn mươi tám triệu đồng'
PACKAGE_SUM = '300000000'
PACKAGE_WORDS = 'Ba trăm triệu đồng'


BOOK_COSTS = {
    'NoiDungChiPhi1': 'In và đóng sách', 'KyHieuChiPhi1': 'IN',
    'GiaTriTruocThue1': '30000000', 'ThueGTGT1': '10',
    'GiaTriSauThue1': '33000000', 'ChiPhi1BangSo': '33000000', 'ChiPhi1BangChu': 'Ba mươi ba triệu đồng',
    'NoiDungChiPhi2': 'Chế bản và biên tập', 'KyHieuChiPhi2': 'CB',
    'GiaTriTruocThue2': '15000000', 'ThueGTGT2': '0',
    'GiaTriSauThue2': '15000000', 'ChiPhi2BangSo': '15000000', 'ChiPhi2BangChu': 'Mười lăm triệu đồng',
}
EQUIPMENT_COSTS = {
    'NoiDungChiPhi1': 'Tư vấn thiết kế và dịch vụ chuẩn hóa dữ liệu', 'KyHieuChiPhi1': 'TV-DV',
    'GiaTriTruocThue1': '555555556', 'ThueGTGT1': '8',
    'GiaTriSauThue1': '600000000', 'ChiPhi1BangSo': '600000000', 'ChiPhi1BangChu': 'Sáu trăm triệu đồng',
    'NoiDungChiPhi2': 'Thiết bị, lắp đặt và đào tạo', 'KyHieuChiPhi2': 'TB-LD',
    'GiaTriTruocThue2': '277777778', 'ThueGTGT2': '8',
    'GiaTriSauThue2': '300000000', 'ChiPhi2BangSo': PACKAGE_SUM, 'ChiPhi2BangChu': PACKAGE_WORDS,
}
PAYMENT_AMOUNTS = {
    'TamUng': '60000000', 'SoTienTamUngBangSo': '60000000', 'GiaTriThanhToanTamUng': '60000000',
    'ThanhToan': '240000000', 'SoTienThanhToanBangSo': '240000000',
    'SoTienThanhToanBangChu': 'Hai trăm bốn mươi triệu đồng',
    'SoDuTamUngKyTruoc': '60000000', 'GiaTriThanhToanTrucTiep': '240000000',
    'SoDeNghiThanhToanKyNay': '240000000', 'TyLeThanhToan': '80%',
    'TyLePhanTramBaoDam': '3%', 'GiaTriBaoDamThucHienHD': '9000000',
    'SoTienBaoDamBangSo': '9000000', 'SoTienBaoDamBangChu': 'Chín triệu đồng',
}
BID_AMOUNTS = {
    'TongGiaTriHopDongBangSo': '285000000', 'TongGiaTriHopDongBangChu': 'Hai trăm tám mươi lăm triệu đồng',
    'GiaTriBaoDamDuThau': '3000000', 'GiaTriBaoDam': '3000000',
    'TamUng': '57000000', 'ThanhToan': '228000000',
    'SoTienThanhToanBangSo': '228000000', 'SoTienThanhToanBangChu': 'Hai trăm hai mươi tám triệu đồng',
    'TyLeThanhToan': '80%', 'TyLePhanTramBaoDam': '3%',
    'GiaTriBaoDamThucHienHD': '8550000', 'SoTienBaoDamBangSo': '8550000',
    'SoTienBaoDamBangChu': 'Tám triệu năm trăm năm mươi nghìn đồng',
}


def upload_note(client, path, title, data, notes):
    with tempfile.TemporaryDirectory() as directory:
        file = Path(directory) / (title.replace('/', '-') + '.docx')
        lines = ['HỒ SƠ KIỂM THỬ', title, 'Dự án: ' + data['TenDuAn'],
                 'Gói thầu: ' + data['TenGoiThau'], 'Đơn vị: ' + INVESTOR, *notes]
        paragraphs = ''.join('<w:p><w:r><w:t>' + escape(line) + '</w:t></w:r></w:p>' for line in lines)
        with ZipFile(file, 'w') as archive:
            archive.writestr('[Content_Types].xml',
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                '</Types>')
            archive.writestr('_rels/.rels',
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                '</Relationships>')
            archive.writestr('word/document.xml',
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                '<w:body>' + paragraphs + '<w:sectPr/></w:body></w:document>')
        return client('POST', path, file=file)


def field_value(field, data):
    key = field.casefold()
    amount = data.get('GiaGoiThauBangSo', PACKAGE_SUM)
    words = data.get('GiaGoiThauBangChu', PACKAGE_WORDS)
    if key.startswith('ngay'):
        return '18' if not key.endswith(('hd','thue','hồsơ')) and 'theo' not in key and 'thucte' not in key else START
    if key.startswith('thang'):
        return '11'
    if key.startswith('nam'):
        return '2026'
    if key.startswith('gio'):
        return '11:00' if 'ketthuc' in key else '09:00'
    if key.startswith(('soluong', 'tongsoluong', 'sotrang')) or key in ('stt', 'so'):
        return '2'
    if key.endswith('bangchu'):
        return words
    if key.startswith(('tyle', 'thuegtgt')):
        return '10'
    if key.endswith('bangso') or key.startswith(('gia', 'sotien')):
        return amount
    if key.startswith(('sodienthoai', 'dienthoai')):
        return '024 0000 0000'
    if key.startswith(('sotaikhoan', 'thongtintaikhoan')):
        return 'TK mẫu 000000 tại ngân hàng giả định'
    if key.startswith(('maso', 'ma', 'kyhieu', 'soto', 'soquyet', 'sotbmt')):
        return 'KT-2026/01'
    if key.startswith('diachi') or key.startswith('diadiem'):
        return 'Phòng số hóa, Hà Nội'
    if key.startswith(('thoigian', 'thoihan', 'thoidiem')):
        return START if any(term in key for term in ('ky', 'dangtai', 'dau', 'trinh')) else '30 ngày'
    if key.startswith('chuc'):
        return 'Trưởng bộ phận'
    if key.startswith(('daidien', 'tendaidien', 'hovaten', 'nguoiphutrach', 'canbo')):
        return 'Lê Hoàng Nam' if 'nhathau' in key else 'Nguyễn Thùy Linh'
    if key.startswith(('nhathau', 'tennhathau')):
        return SUPPLIER
    if key.startswith(('donvi', 'tendonvi', 'cacphongban')):
        return CABINET
    if any(term in key for term in ('lydo', 'baoluu', 'phatsinh', 'noidungkhac', 'ykienkhac')):
        return 'Không phát sinh trong tình huống kiểm thử'
    if any(term in key for term in ('ketqua', 'nhanxet', 'ketluan', 'danhgia', 'nghiemthu')):
        return 'Đạt yêu cầu về hồ sơ, chất lượng và tiến độ theo phạm vi đã duyệt'
    if key.startswith(('cancu', 'tailieucancu')):
        return 'Hồ sơ dự toán, kế hoạch lựa chọn nhà thầu và hợp đồng của dự án kiểm thử'
    return 'Thực hiện theo phạm vi và tiến độ đã thống nhất trong hồ sơ kiểm thử'


def with_fields(fields, data):
    return {**{key: field_value(key, data) for key in fields if key not in data}, **data}



class Client:
    def __init__(self, base, token=None):
        self.base = base.rstrip('/') + '/api'
        self.token = token

    def __call__(self, method, path, data=None, *, file=None):
        headers = {'Content-Type': 'application/json'}
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        body = None if data is None else json.dumps(data).encode()
        if file:
            boundary = secrets.token_hex(24)
            headers['Content-Type'] = f'multipart/form-data; boundary={boundary}'
            body = (
                f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{file.name}"\r\n'
                'Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n'
            ).encode() + file.read_bytes() + f'\r\n--{boundary}--\r\n'.encode()
        request = urllib.request.Request(self.base + path, body, headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                raw = response.read()
                return json.loads(raw) if 'application/json' in response.headers.get('Content-Type', '') else raw
        except urllib.error.HTTPError as error:
            raise RuntimeError(f'{method} {path}: HTTP {error.code} {error.read().decode()[:350]}') from None


def seed_book(operator, reviewer, final, member_ids):
    title = BOOK_PROJECT
    project = operator('POST', '/projects', {
        'tenDuAn': title, 'procurementType': 'THAU_SACH', 'memberIds': member_ids,
    })
    book = operator('POST', '/dat-sach/projects', {
        'projectId': project['id'], 'tenDuAn': title, 'procurementType': 'THAU_SACH',
    })
    details = {'tenSach': BOOK_NAME, 'tacGia': 'Ban Biên soạn Văn hóa đọc',
               'bbt': 'Ban Sách giáo dục', 'soTrang': '256', 'khoSach': '16 × 24 cm'}
    gdn = operator('POST', '/dat-sach/gdn', {'projectId': book['id'], 'data': {**details, 'giaBia': '96000', 'namXB': '2026', 'soLuongTon': '35',
        'slDeNghiIn': '600', 'thoiGianCanSach': END, 'deNghiNoiIn': 'Nhà in Bình Minh (mẫu)',
        'ghiChu': 'In 600 bản cho chương trình phát triển văn hóa đọc',
        'vuKHTKBT': 'Nguyễn Thùy Linh', 'banBienTap': 'Phạm Quốc Anh',
        'giamDocTongBienTap': 'Trần Minh Huy'}})
    path = '/dat-sach/gdn/' + gdn['id']
    operator('POST', path + '/assign', {'userIds': [member_ids[0]]})
    reviewer('PATCH', path + '/fill-sl', {'soLuong': 600})
    operator('POST', path + '/submit-review', {})
    pcdi = operator('POST', '/dat-sach/pcdi', {'projectId': book['id'], 'data': {
        **details, 'soLuongIn': '600', 'coSoIn': 'Nhà in Bình Minh (mẫu)', 'giaTriHopDong': BOOK_SUM,
        'phoVuTruong': 'Nguyễn Thùy Linh', 'phoGiamDoc': 'Phạm Quốc Anh',
        'giamDocTongBienTap': 'Trần Minh Huy', 'coQuan': INVESTOR, 'phuongThuc': 'In offset',
        'thongSoKyThuat': 'Ruột giấy 80 g/m², bìa 250 g/m² cán mờ, đóng keo gáy',
        'ghiChu': 'Duyệt bản in thử trước khi sản xuất',
    }})
    operator('POST', '/dat-sach/pcdi/' + pcdi['id'] + '/submit-review', {})
    path = '/dat-sach/project/' + book['id']
    operator('PATCH', path + '/qd', {'qdData': {
        **details, 'tenDuAn': title, 'soQuyetDinh': 'MẪU-01/QĐ', 'soGiayXacNhan': 'MẪU-01/GXN',
        'ngayGiayXacNhan': '2026-10-15', 'soDangKyXuatBan': '01-2026/CXBIPH/MAU',
        'ngayHetHanQuyetDinh': '2027-06-30', 'nguoiPheDuyet': 'Trần Minh Huy',
        'thongTinLanXuatBan': 'Xuất bản lần đầu', 'soLuongIn': '600', 'coSoIn': 'Nhà in Bình Minh (mẫu)',
        'diaDanh': 'Hà Nội', 'ngayBanHanh': '18', 'thangBanHanh': '11', 'namBanHanh': '2026',
        'coQuanPheDuyet': INVESTOR, 'nguonVon': 'Kinh phí xuất bản mẫu', 'diaDiem': 'Hà Nội',
        'ngonNgu': 'Tiếng Việt', 'khuonKho': '16 × 24 cm', 'soTrangCuaXuatBanPhamIn': '256',
        'doiTacLienKet': 'Không có', 'tenBienTapVien': 'Phạm Quốc Anh',
        'maSoISBN': '978-604-00-0000-0', 'isbn': '978-604-00-0000-0',
        'ghiChu': 'Hồ sơ kiểm thử quy trình in và phát hành',
    }})
    operator('POST', path + '/submit-review', {'reviewerId': member_ids[1]})
    final('POST', path + '/review-approve', {'comment': 'Phê duyệt hồ sơ mẫu'})
    return project['id'], book['id']


def seed_documents(operator, final, final_id, project_id, shared, packages):
    def create(kind, data=None, parent=None, source=None):
        fields = operator('GET', '/documents/template-fields?type=' + kind)['fields']
        record = with_fields(fields, {**shared, 'SoVanBan': f'KT-2026/{kind}', **(data or {})})
        body = {'projectId': project_id, 'type': kind, 'data': record}
        if parent:
            body['parentId'] = parent['id']
        if source:
            body['sourceDocumentId'] = source['id']
        return operator('POST', '/documents', body)

    def approve(doc):
        operator('POST', '/approvals/submit', {
            'targetType': 'DOCUMENT', 'targetId': doc['id'], 'approverId': final_id,
        })
        final('POST', f"/documents/{doc['id']}/approve", {})
        assert operator('GET', f"/documents/{doc['id']}")['status'] == 'APPROVED'
        return doc

    proposal = create('TT_DUTOAN')
    if shared.get('attachAnnex'):
        upload_note(operator, f"/documents/{proposal['id']}/khai-toan-attachment",
                    'Phụ lục khái toán', shared, [
                        'Tư vấn thiết kế phòng số hóa: 300.000.000 đồng.',
                        'Dịch vụ xử lý và chuẩn hóa dữ liệu: 300.000.000 đồng.',
                        'Thiết bị, lắp đặt và đào tạo: 300.000.000 đồng.',
                        'Tổng dự toán: 900.000.000 đồng, đã gồm thuế.',
                    ])
    decision = approve(create('QD_DUTOAN', source=proposal))
    plan = create('TT_KHLCNT', {'goiThau': packages}, parent=decision)
    return approve(create('QD_KHLCNT', {'goiThau': packages}, parent=decision, source=plan))


def seed_equipment(operator, final, member_ids):
    title = EQUIPMENT_PROJECT
    project = operator('POST', '/projects', {
        'tenDuAn': title, 'procurementType': 'THAU_THIET_BI', 'memberIds': member_ids,
    })
    package_specs = [
        ('Tư vấn thiết kế phòng số hóa', 'Chỉ định thầu', 'GOI_THAU_TU_VAN'),
        ('Dịch vụ xử lý và chuẩn hóa dữ liệu số', 'Chào hàng cạnh tranh', 'GOI_THAU_PHI_TU_VAN'),
        ('Cung cấp thiết bị, lắp đặt và đào tạo số hóa', 'Đấu thầu rộng rãi', 'GOI_THAU_TRIEN_KHAI'),
    ]
    packages = [{'id': f'mau-{project["id"]}-{i+1}', 'tenGoiThau': title,
                 'giaGoiThau': 300000000, 'hinhThucLuaChonNhaThau': method}
                for i, (title, method, _) in enumerate(package_specs)]
    shared = {
        **EQUIPMENT_COSTS,
        'TenDuAn': title, 'TenGoiThau': 'Nâng cấp phòng số hóa xuất bản phẩm',
        'ChuDauTu': INVESTOR, 'DonViTrinh': CABINET, 'DonViMuaSam': CABINET,
        'NguonVon': 'Kinh phí đầu tư giả định năm 2026', 'NguoiPheDuyet': 'Trần Minh Huy',
        'KinhGui': 'Ban Giám đốc', 'DonViThamDinh': 'Phòng Thẩm định',
        'DiaDanh': 'Hà Nội', 'NgayBanHanh': START, 'DiaDiemThucHien': 'Phòng số hóa, Hà Nội',
        'ThoiGianThucHien': '30 ngày', 'CanCu': 'Kế hoạch nâng cấp phòng số hóa của đơn vị mẫu',
        'packages': packages, 'TongDuToanBangSo': '900000000', 'TongMucDauTu': '900000000',
        'DuToanBangSo': '900000000', 'DuToanBangChu': 'Chín trăm triệu đồng',
        'GiaGoiThauBangSo': PACKAGE_SUM, 'GiaGoiThauBangChu': PACKAGE_WORDS,
        'TenNhaThau': SUPPLIER, 'NhaThau': SUPPLIER,
        'GiaGoiThau': PACKAGE_SUM, 'GiaTriHopDongBangSo': PACKAGE_SUM, 'attachAnnex': True,
    }
    final_id = member_ids[1]
    plan = seed_documents(operator, final, final_id, project['id'], shared, packages)
    selections, payments = [], []

    def complete_steps(kind, steps, data):
        for step in steps:
            path = f"/{kind}/step/{step['id']}"
            fields = operator('GET', path + '/template-fields')
            entry = with_fields(fields.get('fields', []), data)
            operator('POST', path + '/update', {'data': entry})
            stored = operator('GET', path)['data']
            assert all(stored.get(field) for field in fields.get('fields', [])), path
            if fields.get('templateName'):
                operator('POST', path + '/generate-docx', {})
            else:
                upload_note(operator, path + '/upload', step['title'], data, [
                    'Phạm vi: ' + data['TenGoiThau'],
                    'Thực hiện: rà soát hồ sơ, đối chiếu danh mục, xác nhận kết quả và bàn giao.',
                    'Mốc tiếp nhận: 18/11/2026. Hoàn thành dự kiến: 18/12/2026.',
                    'Kết quả kiểm thử: đạt yêu cầu của bước.',
                ])
            if step.get('requiresApproval'):
                operator('POST', path + '/request-approval', {'approverId': final_id})
                final('POST', path + '/approve', {})
            operator('POST', path + '/complete', {})

    for i, (package, (_, _, package_type)) in enumerate(zip(packages, package_specs), start=1):
        selection = operator('POST', '/contractor-selection', {
            'qdKhlcntId': plan['id'], 'projectId': project['id'], 'packageId': package['id'],
        })
        data = {**shared, **PAYMENT_AMOUNTS, 'TenGoiThau': package['tenGoiThau'], 'SoHopDong': f'KT-{i:02}/HĐ',
                'NgayBanHanhHopDong': '18/11/2026', 'HinhThucLuaChonNhaThau': package['hinhThucLuaChonNhaThau'],
                'MaSoHD': f'KT-{i:02}/HĐ', 'LoaiHopDong': 'Trọn gói', 'ThoiGianThucHienHD': '30 ngày',
                'TenSanPhamBanGiao': package['tenGoiThau'], 'GiaHDBangSo': PACKAGE_SUM,
                'GiaHDBangChu': PACKAGE_WORDS, 'BaoHanh': '12 tháng sau nghiệm thu'}
        complete_steps('contractor-selection', selection['steps'], data)
        operator('POST', f"/contractor-selection/{selection['id']}/set-package-type",
                 {'contractPackageType': package_type})
        payment = operator('POST', '/payment', {'contractorSelectionId': selection['id'], 'projectId': project['id']})
        complete_steps('payment', payment['steps'], data)
        selections.append(selection['id'])
        payments.append(payment['id'])
        print('Hoàn thành mẫu', package['tenGoiThau'], flush=True)
    return project['id'], selections, payments


BID_FIELDS = {
    'TO_TRINH_XIN_Y_KIEN': (
        'DonViTrinh SoToTrinh TenVietTatDonViTrinh DiaDanh Ngay Thang Nam TenGoiThau TenDuAn '
        'BanLanhDaoNhaThau SoHSMT NgayBanHanhHSMT TenBenMoiThau GiaGoiThauBangSo HinhThucLuaChonNhaThau '
        'GiaDuThauBangSo GiaDuThauBangChu HieuLucHSDT GiaTriBaoDamDuThau HinhThucBaoDam '
        'ThoiGianThucHienHD DanhSachNhaThauPhu GioDongThau ThoiDiemDongThau TenDonViTrinh '
        'ChucDanhNguoiKy HoVaTenNguoiKy '
    ).split(),
    'QD_PHE_DUYET_HSDT': (
        'TenCongTy SoQuyetDinh TenVietTatCongTy DiaDanh Ngay Thang Nam TenGoiThau SoHSMT '
        'NgayBanHanhHSMT TenBenMoiThau SoToTrinh BoPhanTrinh ThoiGianTrinh TenDuAn GiaDuThauBangSo '
        'GiaDuThauBangChu ThoiGianThucHien HieuLucHSDT GiaTriBaoDam HinhThucBaoDam BoPhanChuyenTrach '
        'ChucDanhNguoiKy HoTenNguoiKy '
    ).split(),
    'HOP_DONG_THUC_HIEN': (
        'MaSoHD ThoiGianKyHĐ TenGoiThau TenDuAn ChuDauTu NhaThau DiaDanh NamKyHD '
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau DiaChiChuDauTu SoDienThoaiChuDauTu '
        'ThongTinTaiKhoanChuDauTu MaSoThueChuDauTu DaiDienChuDauTu ChucVuDaiDienChuDauTu DiaChiNhaThau '
        'SoDienThoaiNhaThau ThongTinTaiKhoanNhaThau MaSoThueNhaThau DaiDienNhaThau ChucVuDaiDienNhaThau '
        'ThanhPhanHDVaThuTuUuTienPhapLy GiaHDBangSo GiaHDBangChu LoaiHopDong ThoiGianThucHienHD '
        'HieuLucHD TongSoLuongInHD SoLuongHDCuaChuDauTu SoLuongHDCuaNhaThau GiaTriBaoDamThucHienHD '
        'ThoiHanNopBaoDam TyLePhanTramBaoDam SoTienBaoDamBangSo SoTienBaoDamBangChu '
        'ThoiHanHoanTraBaoDam DanhSachNhaThauPhu ThoiHanDeTrinhToaAn DanhSachChungTuCungCap '
        'TongGiaTriHopDongBangSo TongGiaTriHopDongBangChu TamUng ThanhToan TyLeThanhToan '
        'SoTienThanhToanBangSo SoTienThanhToanBangChu HoSoThanhToan ThoiHanThanhToan BaoHanh '
        'DongGoiHangHoa CacDichVuBaoGom KiemTraThuNghiemHangHoa DiaDiemKiemTraThuNghiem '
        'SoTienPhatViPhamHD TyLePhatMoiTuan MucPhatToiDa BoiThuongThietHai ThoiHanBaoHanh '
        'DiaDiemBaoHanh ThoiHanSuaChuaKhacPhuc ThoiHanCuThe TyLeThanhToanTietKiem '
    ).split(),
}

def bid_form_data(step_key, title):
    data = {
        **BID_AMOUNTS,
        'TenGoiThau': title, 'TenDuAn': EQUIPMENT_PROJECT, 'TenChuDauTu': INVESTOR,
        'ChuDauTu': INVESTOR, 'SoVanBan': 'KT-2026/01', 'TenBenMoiThau': INVESTOR,
        'DonViTrinh': 'Phòng Kinh doanh', 'TenCongTy': SUPPLIER, 'NhaThau': SUPPLIER,
        'GiaGoiThauBangSo': PACKAGE_SUM, 'GiaGoiThauBangChu': PACKAGE_WORDS,
        'GiaDuThauBangSo': '285000000', 'GiaDuThauBangChu': 'Hai trăm tám mươi lăm triệu đồng',
        'GiaHDBangSo': '285000000', 'GiaHDBangChu': 'Hai trăm tám mươi lăm triệu đồng',
        'HinhThucLuaChonNhaThau': 'Đấu thầu rộng rãi', 'SoHSMT': 'KT-01/HSMT',
        'DiaDanh': 'Hà Nội', 'LoaiHopDong': 'Trọn gói', 'HieuLucHSDT': '90 ngày',
        'HieuLucHD': 'Kể từ ngày ký', 'HinhThucBaoDam': 'Bảo lãnh ngân hàng giả định',
        'HoVaTenNguoiKy': 'Lê Hoàng Nam', 'HoTenNguoiKy': 'Lê Hoàng Nam',
        'DaiDienNhaThau': 'Lê Hoàng Nam', 'DaiDienChuDauTu': 'Trần Minh Huy',
        'Ngay': START, 'Thang': '11', 'Nam': '2026', 'ThoiGianKyHĐ': START,
        'NgayBanHanhHSMT': START, 'ThoiGianTrinh': START, 'ThoiDiemDongThau': END,
        'ThoiHanNopBaoDam': START, 'ThoiHanHoanTraBaoDam': END, 'ThoiHanThanhToan': END,
    }
    return with_fields(BID_FIELDS.get(step_key, []), data)


def seed_bids(contractor):
    bids = []
    for outcome, title in [('WON', 'Cung cấp máy quét sách khổ A2'), ('LOST', 'Cung cấp máy chủ lưu trữ bản số')]:
        bid = contractor('POST', '/bid-participation', {
            'maThongBaoMoiThau': 'KT-2026-' + outcome, 'tenChuDauTu': INVESTOR,
            'tenGoiThau': PREFIX + title,
        })

        def complete(step):
            path = f"/bid-participation/step/{step['id']}"
            data = bid_form_data(step['stepKey'], title)
            contractor('POST', path + '/update', {'data': data})
            attachment_titles = {'HO_SO_DU_THAU': 'Hồ sơ dự thầu', 'HO_SO_DA_NOP': 'Xác nhận nộp hồ sơ dự thầu'}
            if step['stepKey'] in attachment_titles:
                upload_note(contractor, path + '/upload', attachment_titles[step['stepKey']], data, [
                    'Mã thông báo mời thầu: KT-2026-' + outcome,
                    'Nhà thầu: ' + SUPPLIER,
                    'Giá dự thầu: 285.000.000 đồng. Hiệu lực: 90 ngày.',
                    'Phạm vi: cung cấp thiết bị, kiểm tra tại chỗ và hướng dẫn sử dụng.',
                ])
            if step['stepKey'] in BID_FIELDS:
                contractor('POST', path + '/generate-docx', {})
            contractor('POST', path + '/complete', {})

        for step in bid['steps'][:5]:
            complete(step)
        contractor('POST', f"/bid-participation/{bid['id']}/set-result", {'result': outcome})
        if outcome == 'WON':
            complete(bid['steps'][-1])
        bids.append(bid['id'])
    return bids


def seed_approval(operator, reviewer, final, member_ids):
    title = PREFIX + 'Trình duyệt dự toán bảo quản bản in'
    dossier = operator('POST', '/approval-dossiers', {'workflowType': 'DU_TOAN', 'title': title})
    path = '/approval-dossiers/' + dossier['id']
    for item in dossier['items']:
        if item['required']:
            operator('PATCH', path + '/items/' + item['id'], {'expectedVersion': item['version'], 'data': {
                'TenDuAn': title, 'SoVanBan': 'MAU-06', 'NgayBanHanh': '2026-11-18',
                'DiaDanh': 'Hà Nội', 'ChuDauTu': 'Đơn vị xuất bản mẫu', 'DonViTrinh': 'Phòng Kế hoạch',
                'TongMucDauTu': '120000000', 'NguonVon': 'Nguồn kinh phí mẫu',
                'TenGoiThau': 'Phục chế bản in', 'CanCu': 'Kế hoạch minh họa nghiệp vụ',
            }})
    version = operator('GET', path)['version']
    operator('POST', path + '/submit', {'approverId': member_ids[0], 'expectedVersion': version})
    dossier = reviewer('GET', path)
    reviewer('POST', f"/approval-requests/{dossier['activeRequestId']}/forward", {
        'approverId': member_ids[1], 'expectedVersion': dossier['version'],
    })
    dossier = final('GET', path)
    final('POST', f"/approval-requests/{dossier['activeRequestId']}/final-approve",
          {'expectedVersion': dossier['version'], 'comment': 'Phê duyệt hồ sơ mẫu'})
    assert operator('GET', path)['status'] == 'APPROVED'
    return dossier['id']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', required=True)
    parser.add_argument('--session', type=Path, required=True)
    parser.add_argument('--credentials', type=Path, required=True)
    parser.add_argument('--reuse-accounts', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    admin = Client(args.base, json.loads(args.session.read_text())['access_token'])
    permissions = {permission['key']: permission['id'] for permission in admin('GET', '/rbac/permissions')}
    people = [
        ('lap-ho-so', 'Nguyễn Thùy Linh', 'Phòng Kế hoạch', 'Chuyên viên lập hồ sơ', [BOOK, EQUIPMENT, PROJECTS]),
        ('tham-dinh', 'Phạm Quốc Anh', 'Phòng Thẩm định', 'Chuyên viên thẩm định', [BOOK, EQUIPMENT, PROJECTS, REVIEW]),
        ('phe-duyet', 'Trần Minh Huy', 'Ban Lãnh đạo', 'Người phê duyệt', [BOOK, EQUIPMENT, PROJECTS, REVIEW, FINAL]),
        ('nha-thau', 'Lê Hoàng Nam', 'Công ty TNHH Giải pháp Minh Họa', 'Đại diện nhà thầu', []),
    ]
    credentials, clients = [], []
    if args.reuse_accounts:
        accounts = {item['email']: item for item in json.loads(args.credentials.read_text())}
        credentials = [accounts[username + '@mau.example.test'] for username, *_ in people]
        for account in credentials:
            auth = Client(args.base)('POST', '/auth/login', {'email': account['email'], 'password': account['password']})
            if auth['user']['id'] != account['id']:
                raise RuntimeError('Sample account identity has changed')
            clients.append(Client(args.base, auth['access_token']))
    else:
        with args.credentials.open('x') as private:
            for username, name, department, position, keys in people:
                email = f'{username}@mau.example.test'
                password = secrets.token_urlsafe(24)
                user = admin('POST', '/users', {
                    'name': name, 'email': email, 'password': password, 'role': 'USER',
                    'department': department, 'position': position, 'canApprove': FINAL in keys,
                    'isContractor': username == 'nha-thau',
                })
                credentials.append({'name': name, 'id': user['id'], 'email': email, 'password': password})
                private.seek(0)
                json.dump(credentials, private, ensure_ascii=False, indent=2)
                private.truncate()
                private.flush()
                admin('PATCH', f"/rbac/users/{user['id']}/access", {'permissionIds': [permissions[key] for key in keys]})
                auth = Client(args.base)('POST', '/auth/login', {'email': email, 'password': password})
                clients.append(Client(args.base, auth['access_token']))
    operator, reviewer, final, contractor = clients
    member_ids = [person['id'] for person in credentials[1:3]]
    book_project, book = seed_book(operator, reviewer, final, member_ids)
    print('Hoàn thành mẫu đặt sách', flush=True)
    book_title = BOOK_PROJECT
    book_packages = [{'id': 'mau-' + book_project, 'tenGoiThau': 'In 500 bản sách',
                      'giaGoiThau': 42000000, 'hinhThucLuaChonNhaThau': 'Chỉ định thầu'}]
    book_plan = seed_documents(operator, final, member_ids[1], book_project, {
        **BOOK_COSTS,
        'TenDuAn': book_title, 'ChuDauTu': 'Đơn vị xuất bản mẫu', 'DonViTrinh': 'Phòng Kế hoạch',
        'DiaDanh': 'Hà Nội', 'NgayBanHanh': '2026-11-18', 'CanCu': 'Kế hoạch minh họa xuất bản',
        'TenSach': BOOK_NAME, 'SoLuongIn': '600', 'CoSoIn': 'Nhà in Bình Minh (mẫu)',
        'TenGoiThau': book_packages[0]['tenGoiThau'], 'GiaGoiThauBangSo': BOOK_SUM, 'GiaGoiThauBangChu': BOOK_WORDS,
        'DuToanBangSo': BOOK_SUM, 'DuToanBangChu': BOOK_WORDS, 'TongMucDauTu': BOOK_SUM,
        'NguonVon': 'Kinh phí xuất bản mẫu', 'KinhGui': 'Ban Giám đốc', 'NguoiPheDuyet': 'Trần Minh Huy',
        'DonViThamDinh': 'Phòng Thẩm định', 'TongDuToanBangSo': BOOK_SUM,
        'packages': book_packages, 'datSachProjectId': book,
    }, book_packages)
    equipment, selections, payments = seed_equipment(operator, final, member_ids)
    print(json.dumps({
        'bookProject': book_project, 'book': book, 'bookPlan': book_plan['id'],
        'equipmentProject': equipment, 'selections': selections, 'payments': payments,
        'bids': seed_bids(contractor), 'approval': seed_approval(operator, reviewer, final, member_ids),
    }, indent=2))


if __name__ == '__main__':
    main()
