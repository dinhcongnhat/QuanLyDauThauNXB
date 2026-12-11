#!/usr/bin/env python3
"""Book workflow regression against the local production stack.
Creates only TEST_books_* users/projects. Credentials and tokens stay in memory.
Run with /home/nxb/.venv-playwright/bin/python scripts/test-book-production.py.
"""
import argparse
import io
import json
import os
import re
from pathlib import Path
import secrets
import subprocess
import time
import urllib.error
import urllib.request
import urllib.parse
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = os.getenv('BOOK_TEST_BASE_URL', 'http://127.0.0.1')
RESULTS = []


def call(path, method='GET', body=None, session=None, binary=False):
    headers = {'Content-Type': 'application/json'}
    if session:
        headers['Authorization'] = 'Bearer ' + session['access_token']
    request = urllib.request.Request(BASE + '/api' + path, None if body is None else json.dumps(body).encode(), headers, method=method)
    try:
        response = urllib.request.urlopen(request, timeout=60)
    except urllib.error.HTTPError as error:
        response = error
    raw = response.read()
    if binary:
        return response.status, raw
    try:
        return response.status, json.loads(raw)
    except ValueError:
        return response.status, raw.decode(errors='replace')[:300]


def ok(path, method='GET', body=None, session=None):
    status, data = call(path, method, body, session)
    assert 200 <= status < 300, f'{method} {path}: HTTP {status}, {data}'
    return data


def check(name, operation):
    try:
        operation()
        RESULTS.append({'name': name, 'status': 'PASS'})
        print('PASS', name, flush=True)
    except Exception as error:
        RESULTS.append({'name': name, 'status': 'FAIL', 'error': str(error)})
        print('FAIL', name, str(error), flush=True)


def expect_status(expected, path, method='GET', body=None, session=None):
    status, data = call(path, method, body, session)
    assert status in expected, f'Expected {expected}, got HTTP {status}: ' + (str(data.get('message', data.get('status', ''))) if isinstance(data, dict) else str(data)[:100])
    return data


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--probe', action='store_true', help='Run independent regression probes before fixes')
    parser.add_argument('--ui', action='store_true', help='Also verify the rendered UI with native Python Playwright')
    args = parser.parse_args()
    password = os.environ.get('BOOK_TEST_ADMIN_PASSWORD')
    if not password:
        parser.error('Set BOOK_TEST_ADMIN_PASSWORD; credentials are never logged.')
    status, admin = call('/auth/login', 'POST', {'email': os.getenv('BOOK_TEST_ADMIN_EMAIL', 'admin@example.com'), 'password': password})
    assert status == 201, 'Cannot authenticate admin (no credentials are logged)'
    namespace = 'TEST_books_' + time.strftime('%Y%m%d_%H%M%S') + '_' + secrets.token_hex(2)
    password = secrets.token_urlsafe(24)
    users = []
    for label in ['editor', 'quantityA', 'quantityB', 'approver', 'outsider']:
        users.append(ok('/users', 'POST', {'name': namespace + '_' + label, 'email': namespace.lower() + '_' + label.lower() + '@example.test', 'password': password, 'role': 'USER', 'department': 'TEST_books kiểm thử', 'canApprove': label == 'approver'}, admin))
    grant_script = '''const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();let raw='';process.stdin.on('data',c=>raw+=c);process.stdin.on('end',async()=>{try{const ids=JSON.parse(raw);for(let i=0;i<ids.length;i++){const keys=['feature:book-procurement','feature:projects',...(i===3?['approval:review','approval:final']:[])];for(const key of keys){const permission=await p.permission.findUniqueOrThrow({where:{key}});await p.userPermission.create({data:{userId:ids[i],permId:permission.id}})}}}finally{await p.$disconnect()}});'''
    subprocess.run(['docker', 'compose', 'exec', '-T', 'backend', 'node', '-e', grant_script], input=json.dumps([u['id'] for u in users]), text=True, cwd=ROOT, check=True, capture_output=True)
    editor, qa, qb, approver, outsider = [ok('/auth/login', 'POST', {'email': u['email'], 'password': password}) for u in users]
    accounts_path = Path('/home/nxb/backups/dauthau/test-accounts-books.json')
    accounts_path.parent.mkdir(parents=True, exist_ok=True)
    accounts_path.write_text(json.dumps({'namespace': namespace, 'accounts': [{'name': u['name'], 'email': u['email'], 'password': password} for u in users]}, ensure_ascii=False, indent=2))
    accounts_path.chmod(0o600)
    project = ok('/projects', 'POST', {'tenDuAn': namespace + ' Sách chính trị 2026', 'procurementType': 'THAU_SACH', 'memberIds': [u['id'] for u in users[:4]]}, editor)
    ds = ok('/dat-sach/projects', 'POST', {'projectId': project['id'], 'tenDuAn': namespace, 'procurementType': 'THAU_SACH'}, editor)
    def make_gdn():
        return ok('/dat-sach/gdn', 'POST', {'projectId': ds['id'], 'data': {'tenSach': 'Sách kiểm thử & nghiệm thu <2026>', 'tacGia': 'Nguyễn Kiểm Thử', 'bbt': 'Ban sách chính trị', 'soTrang': '240', 'khoSach': '16x24', 'giaBia': '85000'}}, editor)
    def assign(gdn):
        return ok('/dat-sach/gdn/' + gdn['id'] + '/assign', 'POST', {'userIds': [u['id'] for u in users[1:3]]}, editor)
    def detail():
        return ok('/dat-sach/projects/' + ds['id'], session=editor)
    def get_gdn(gdn):
        return next(g for g in detail()['gdnDocuments'] if g['id'] == gdn['id'])
    gdn = make_gdn()
    assign(gdn)
    path = '/dat-sach/gdn/' + gdn['id']
    check('outsider list excludes other projects', lambda: _assert(all(item['id'] != ds['id'] for item in ok('/dat-sach/projects?parentId=project-based', session=outsider)), 'Dossier leaked in list'))
    check('outsider with book feature cannot read project', lambda: expect_status([403], '/dat-sach/projects/' + ds['id'], session=outsider))
    check('outsider cannot edit draft GDN', lambda: expect_status([403], path, 'PATCH', {'data': {'ghiChu': 'TEST outsider mutation'}}, outsider))
    check('outsider cannot replace assignments', lambda: expect_status([403], path + '/assign', 'POST', {'userIds': [users[1]['id'], users[2]['id']]}, outsider))
    check('outsider cannot edit draft QD', lambda: expect_status([403], '/dat-sach/project/' + ds['id'] + '/qd', 'PATCH', {'qdData': {'soQuyetDinh': 'TEST outsider mutation'}}, outsider))
    check('outsider cannot obtain signed document preview', lambda: expect_status([403], path + '/onlyoffice-config', session=outsider))
    check('outsider cannot download GDN', lambda: expect_status([403], path + '/download', session=outsider))
    check('project collaborator can edit draft GDN', lambda: ok(path, 'PATCH', {'data': {'ghiChu': 'TEST project collaboration'}}, qa))
    check('unassigned user cannot fill quantity', lambda: expect_status([403], path + '/fill-sl', 'PATCH', {'soLuong': 10}, approver))
    check('negative quantity rejected', lambda: expect_status([400], path + '/fill-sl', 'PATCH', {'soLuong': -1}, qa))
    check('fractional quantity rejected', lambda: expect_status([400], path + '/fill-sl', 'PATCH', {'soLuong': 1.5}, qa))
    check('string quantity rejected', lambda: expect_status([400], path + '/fill-sl', 'PATCH', {'soLuong': '50'}, qa))
    ok(path + '/fill-sl', 'PATCH', {'soLuong': 300}, qa)
    check('completion requires every assignment filled', lambda: expect_status([400], path + '/submit-review', 'POST', {'reviewerId': ''}, editor))
    # Probe destructive input on an independent draft so workflow fixture remains usable.
    probe_ds = ok('/dat-sach/projects', 'POST', {'projectId': project['id'], 'tenDuAn': namespace + '_regression_probe', 'procurementType': 'THAU_SACH'}, editor)
    probe = ok('/dat-sach/gdn', 'POST', {'projectId': probe_ds['id'], 'data': {'tenSach': 'TEST regression assignment'}}, editor)
    assign(probe)
    probe_path = '/dat-sach/gdn/' + probe['id']
    check('invalid assignee returns client error', lambda: expect_status([400], probe_path + '/assign', 'POST', {'userIds': ['missing-user']}, editor))
    check('invalid assignment preserves original assignments', lambda: _assert(len(ok('/dat-sach/projects/' + probe_ds['id'], session=editor)['gdnDocuments'][0]['assignments']) == 2, 'Existing assignments were deleted'))
    check('duplicate assignees rejected', lambda: expect_status([400], probe_path + '/assign', 'POST', {'userIds': [users[1]['id'], users[1]['id']]}, editor))
    check('outsider cannot create GDN in another dossier', lambda: expect_status([403], '/dat-sach/gdn', 'POST', {'projectId': probe_ds['id'], 'data': {'tenSach': 'TEST unauthorized'}}, outsider))
    check('outsider cannot create PCDI in another dossier', lambda: expect_status([403], '/dat-sach/pcdi', 'POST', {'projectId': probe_ds['id'], 'data': {'tenSach': 'TEST unauthorized'}}, outsider))
    check('outsider cannot link dossier to another project', lambda: expect_status([403], '/dat-sach/projects', 'POST', {'projectId': project['id'], 'tenDuAn': namespace + '_unauthorized', 'procurementType': 'THAU_SACH'}, outsider))
    ok(probe_path + '/assign', 'POST', {'userIds': [users[4]['id']]}, editor)
    check('assignee outside project can fill own quantity', lambda: ok(probe_path + '/fill-sl', 'PATCH', {'soLuong': 20}, outsider))
    check('assignee outside project can preview own GDN', lambda: ok(probe_path + '/onlyoffice-config', session=outsider))
    check('assignee outside project cannot read whole dossier', lambda: expect_status([403], '/dat-sach/projects/' + probe_ds['id'], session=outsider))
    check('assignee outside project cannot edit base GDN', lambda: expect_status([403], probe_path, 'PATCH', {'data': {'tenSach': 'TEST unauthorized'}}, outsider))
    if args.probe:
        write_results(namespace, project['id'], ds['id'])
        return
    # Reopen is also a regression for the reported inability to edit completed steps.
    if get_gdn(gdn)['status'] in ['COMPLETED', 'APPROVED']:
        ok(path + '/reopen', 'POST', {}, editor)
    assign(gdn)
    ok(path + '/fill-sl', 'PATCH', {'soLuong': 300}, qa)
    ok(path + '/fill-sl', 'PATCH', {'soLuong': 200}, qb)
    check('assignment completedAt recorded', lambda: _assert(all(a['completedAt'] for a in get_gdn(gdn)['assignments']), 'Missing completion timestamp'))
    check('creator completes GDN', lambda: _assert(ok(path + '/submit-review', 'POST', {'reviewerId': ''}, editor)['status'] == 'COMPLETED', 'GDN not completed'))
    check('completed GDN locks edits', lambda: expect_status([400], path, 'PATCH', {'data': {'tenSach': 'Unexpected'}}, editor))
    check('completed GDN locks quantities', lambda: expect_status([400], path + '/fill-sl', 'PATCH', {'soLuong': 999}, qa))
    check('unrelated actor cannot reopen GDN', lambda: expect_status([403], path + '/reopen', 'POST', {}, approver))
    check('creator reopens and edits completed GDN', lambda: (ok(path + '/reopen', 'POST', {}, editor), ok(path, 'PATCH', {'data': {'ghiChu': 'Chỉnh sửa sau hoàn thành'}}, editor), ok(path + '/submit-review', 'POST', {}, editor)))
    auto = ok('/dat-sach/project/' + ds['id'] + '/auto-fill/pcdi', session=editor)
    check('PCDI auto-fill sums both users', lambda: _assert(auto['SoLuongIn'] == '500', str(auto)))
    pcdi = ok('/dat-sach/pcdi', 'POST', {'projectId': ds['id'], 'data': {'tenSach': auto['TenSach'], 'tacGia': auto['TacGia'], 'bbt': auto['BBT'], 'soTrang': '240', 'khoSach': '16x24', 'soLuongIn': '500', 'coSoIn': 'TEST Nhà in Chính trị', 'giaTriHopDong': '42000000', 'ngonNgu': 'Tiếng Việt', 'isbn': '978-604-TEST'}}, editor)
    pcdi_path = '/dat-sach/pcdi/' + pcdi['id']
    check('outsider cannot edit draft PCDI', lambda: expect_status([403], pcdi_path, 'PATCH', {'data': {'ghiChu': 'TEST unauthorized'}}, outsider))
    check('outsider cannot preview PCDI', lambda: expect_status([403], pcdi_path + '/onlyoffice-config', session=outsider))
    check('outsider cannot download PCDI', lambda: expect_status([403], pcdi_path + '/download', session=outsider))
    check('outsider cannot obtain auto-fill source data', lambda: expect_status([403], '/dat-sach/project/' + ds['id'] + '/auto-fill/pcdi', session=outsider))
    check('creator completes PCDI', lambda: _assert(ok(pcdi_path + '/submit-review', 'POST', {}, editor)['status'] == 'COMPLETED', 'PCDI not completed'))
    check('creator reopens and edits completed PCDI', lambda: (ok(pcdi_path + '/reopen', 'POST', {}, editor), ok(pcdi_path, 'PATCH', {'data': {'ghiChu': 'Chỉnh sửa PCDI'}}, editor), ok(pcdi_path + '/submit-review', 'POST', {}, editor)))
    check('budget auto-fill carries book quantity and printer', lambda: _assert((lambda d: d['SoLuongIn'] == '500' and d['CoSoIn'] == 'TEST Nhà in Chính trị')(ok('/dat-sach/project/' + ds['id'] + '/auto-fill/dutoan', session=editor)), 'Budget linkage mismatch'))
    # Probe GDNs must be completed before the single decision submission.
    for extra in detail()['gdnDocuments']:
        if extra['id'] != gdn['id']:
            ok('/dat-sach/gdn/' + extra['id'] + '/assign', 'POST', {'userIds': [users[1]['id']]}, editor)
            ok('/dat-sach/gdn/' + extra['id'] + '/fill-sl', 'PATCH', {'soLuong': 1}, qa)
            ok('/dat-sach/gdn/' + extra['id'] + '/submit-review', 'POST', {}, editor)
    qd_path = '/dat-sach/project/' + ds['id']
    qd_fixture = {'tenSach': 'Sách kiểm thử & nghiệm thu <2026>', 'soGiayXacNhan': 'TEST-GXN-2026-999', 'ngayGiayXacNhan': '2026-10-15', 'soDangKyXuatBan': 'TEST-2026/CXBIPH/999', 'ngayHetHanQuyetDinh': '2027-06-30', 'nguoiPheDuyet': 'TEST Người ký quyết định', 'thongTinLanXuatBan': 'Xuất bản lần đầu', 'soLuongIn': '500'}
    ok(qd_path + '/qd', 'PATCH', {'qdData': {'soQuyetDinh': 'TEST missing publication metadata'}}, editor)
    check('shared approval rejects incomplete book metadata', lambda: expect_status([400], '/approvals/submit', 'POST', {'targetType': 'DAT_SACH_DECISION', 'targetId': ds['id'], 'approverId': users[3]['id']}, editor))
    ok(qd_path + '/qd', 'PATCH', {'qdData': {**qd_fixture, 'soQuyetDinh': 'TEST invalid date', 'ngayGiayXacNhan': '2026-02-30'}}, editor)
    check('shared approval rejects impossible publication date', lambda: expect_status([400], '/approvals/submit', 'POST', {'targetType': 'DAT_SACH_DECISION', 'targetId': ds['id'], 'approverId': users[3]['id']}, editor))
    ok(qd_path + '/qd', 'PATCH', {'qdData': {**qd_fixture, 'soQuyetDinh': 'TEST/2026/QĐ', 'tenDuAn': namespace, 'tacGia': 'Nguyễn Kiểm Thử', 'soLuongIn': '500', 'coSoIn': 'TEST Nhà in Chính trị', 'isbn': '978-604-TEST'}}, editor)
    check('outsider cannot obtain QD preview token', lambda: expect_status([403], qd_path + '/onlyoffice-config', session=outsider))
    check('outsider cannot download QD', lambda: expect_status([403], qd_path + '/download-qd', session=outsider))
    check('outsider cannot generate QD', lambda: expect_status([403], qd_path + '/generate', session=outsider))
    submitted_qd = ok(qd_path + '/submit-review', 'POST', {'reviewerId': users[3]['id']}, editor)
    for kind in ['gdn', 'pcdi']:
        check('pending QD locks new ' + kind + ' sources', lambda kind=kind: expect_status([400], '/dat-sach/' + kind, 'POST', {'projectId': ds['id'], 'data': {'tenSach': 'TEST forbidden new source'}}, editor))
    check('pending QD locks edits', lambda: expect_status([400], qd_path + '/qd', 'PATCH', {'qdData': {'soQuyetDinh': 'Changed'}}, editor))
    check('pending QD locks GDN reopen', lambda: expect_status([400], path + '/reopen', 'POST', {}, editor))
    check('pending QD locks PCDI reopen', lambda: expect_status([400], pcdi_path + '/reopen', 'POST', {}, editor))
    # Restore the baseline after probing a lock that older versions may miss.
    for resource in [path, pcdi_path]:
        current = detail()
        records = current['gdnDocuments'] if '/gdn/' in resource else current['pcdiDocuments']
        if records[0]['status'] not in ['COMPLETED', 'APPROVED']:
            ok(resource + '/submit-review', 'POST', {}, editor)
    check('wrong user cannot approve QD', lambda: expect_status([403], qd_path + '/review-approve', 'POST', {}, qa))
    def recall_qd():
        ok('/approvals/' + submitted_qd['id'] + '/recall', 'POST', {'expectedVersion': submitted_qd['dossier']['version']}, editor)
        _assert(detail()['reviewStatus'] is None and detail()['status'] == 'IN_PROGRESS', 'Recalled QD stayed locked')
        _assert(get_gdn(gdn)['status'] == 'COMPLETED', 'Recall changed the source GDN status')
        ok(qd_path + '/qd', 'PATCH', {'qdData': {**qd_fixture, 'soQuyetDinh': 'TEST/2026/QĐ-thu-hồi'}}, editor)
        ok(qd_path + '/submit-review', 'POST', {'reviewerId': users[3]['id']}, editor)
    check('creator recalls pending QD, edits, and resubmits', recall_qd)
    check('approver rejects with reason', lambda: ok(qd_path + '/review-rework', 'POST', {'comment': 'Bổ sung nội dung quyết định trước khi duyệt'}, approver))
    check('rejected QD can be revised', lambda: ok(qd_path + '/qd', 'PATCH', {'qdData': {**qd_fixture, 'soQuyetDinh': 'TEST/2026/QĐ-sửa', 'tacGia': 'Nguyễn Kiểm Thử', 'soLuongIn': '500', 'coSoIn': 'TEST Nhà in Chính trị'}}, editor))
    ok(qd_path + '/submit-review', 'POST', {'reviewerId': users[3]['id']}, editor)
    check('designated approver approves QD', lambda: ok(qd_path + '/review-approve', 'POST', {'comment': 'Đủ điều kiện phê duyệt'}, approver))
    for kind in ['gdn', 'pcdi']:
        check('approved QD locks new ' + kind + ' sources', lambda kind=kind: expect_status([400], '/dat-sach/' + kind, 'POST', {'projectId': ds['id'], 'data': {'tenSach': 'TEST forbidden new source'}}, editor))
    check('approval completes book project', lambda: _assert(detail()['status'] == 'COMPLETED' and detail()['reviewStatus'] == 'APPROVED', 'Book project not completed'))
    check('creator reopens approved QD and edits', lambda: (ok(qd_path + '/reopen', 'POST', {}, editor), ok(qd_path + '/qd', 'PATCH', {'qdData': {**qd_fixture, 'soQuyetDinh': 'TEST/2026/QĐ-mở-lại', 'tacGia': 'Nguyễn Kiểm Thử', 'soLuongIn': '500'}}, editor)))
    # Reapprove to leave a useful completed fixture for UI and summary checks.
    ok(qd_path + '/submit-review', 'POST', {'reviewerId': users[3]['id']}, editor)
    ok(qd_path + '/review-approve', 'POST', {}, approver)
    check('parent summary reports book step completed', lambda: _assert(any(s['key'] == 'dat_sach' and s['status'] == 'COMPLETED' for s in ok('/projects/' + project['id'] + '/summary', session=editor)['steps']), 'Book summary not completed'))
    for label, download in [('gdn', path + '/download'), ('pcdi', pcdi_path + '/download'), ('qd', qd_path + '/download-qd')]:
        def verify_docx(download=download, label=label):
            status, raw = call(download, session=editor, binary=True)
            assert status == 200, f'HTTP {status}'
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                xml = archive.read('word/document.xml').decode()
                assert '{{' not in xml, 'Unfilled template placeholders'
                assert '500' in xml, 'Missing quantity'
                for sample in ['Quản trị công ty thực chiến', '8-2026/CXBIPH/16-436/CTQG', '57 ngày 05 tháng 01 năm 2026', 'Xuất bản lần thứ hai', 'Vũ Trọng Lâm', 'Phạm Thị Hồng', 'Nguyễn Thái Bình']:
                    assert sample not in xml, 'Sample identity leaked: ' + sample
                if label == 'gdn':
                    assert '85000' in xml, 'Cover price missing from GDN'
                if label == 'qd':
                    assert 'TEST-GXN-2026-999' in xml and 'TEST-2026/CXBIPH/999' in xml and 'Sách kiểm thử' in xml, 'Decision publication metadata missing'
                    assert 'ngày 30 tháng 06 năm 2027' in xml and 'TEST Người ký quyết định' in xml, 'Decision expiry/signer missing'
                import xml.etree.ElementTree as ET
                ET.fromstring(xml)
            (ROOT / 'reports/artifacts/books' / (label + '.docx')).write_bytes(raw)
        check('FileMau ' + label + ' DOCX valid and populated', verify_docx)
    for label, config_path in [('gdn', path + '/onlyoffice-config'), ('pcdi', pcdi_path + '/onlyoffice-config'), ('qd', qd_path + '/onlyoffice-config')]:
        def verify_preview(config_path=config_path):
            config = ok(config_path, session=editor)
            assert config['onlyofficeUrl'], 'Missing OnlyOffice application URL'
            assert config['editorConfig']['token'], 'Missing signed editor config'
            assert config['editorConfig']['editorConfig']['mode'] == 'view', 'Preview should be read only'
            url = urllib.parse.urlsplit(config['editorConfig']['document']['url'])
            public_path = url.path.removeprefix('/api') + '?' + url.query
            status, raw = call(public_path, binary=True)
            assert status == 200 and zipfile.is_zipfile(io.BytesIO(raw)), 'Signed document download failed'
            invalid_path = url.path.removeprefix('/api') + '?token=invalid'
            expect_status([403], invalid_path)
        check('OnlyOffice ' + label + ' signed config and public download', verify_preview)
    # Preserve compatibility with records approved before direct completion was introduced.
    legacy_script = """const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();let raw='';process.stdin.on('data',c=>raw+=c);process.stdin.on('end',async()=>{try{const ids=JSON.parse(raw);await p.gDNInSach.update({where:{id:ids.gdn},data:{status:'APPROVED'}});await p.pCDICoSoIn.update({where:{id:ids.pcdi},data:{status:'APPROVED'}})}finally{await p.$disconnect()}});"""
    subprocess.run(['docker', 'compose', 'exec', '-T', 'backend', 'node', '-e', legacy_script], input=json.dumps({'gdn': gdn['id'], 'pcdi': pcdi['id']}), text=True, cwd=ROOT, check=True, capture_output=True)
    check('legacy APPROVED sources feed budget auto-fill', lambda: _assert(ok('/dat-sach/project/' + ds['id'] + '/auto-fill/dutoan', session=editor)['SoLuongIn'] == '500', 'Legacy quantity missing'))
    ok(qd_path + '/reopen', 'POST', {}, editor)
    check('legacy APPROVED sources permit QD resubmission', lambda: ok(qd_path + '/submit-review', 'POST', {'reviewerId': users[3]['id']}, editor))
    ok(qd_path + '/review-approve', 'POST', {}, approver)
    if args.ui:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context()
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(BASE)
            page.evaluate('(s) => {localStorage.setItem("token", s.access_token);localStorage.setItem("user", JSON.stringify(s.user));}', editor)
            page.goto(BASE + '/dashboard/mua-sam/dat-sach/' + ds['id'])
            page.wait_for_load_state('networkidle')
            page.screenshot(path=str(ROOT / 'reports/artifacts/books/completed-book.png'), full_page=True)
            check('UI renders completed book without JS errors', lambda: _assert(namespace in page.inner_text('body') and not errors, str(errors)))
            check('UI offers reopen GDN and PCDI', lambda: _assert(page.get_by_role('button', name='Mở lại GDN để sửa').count() == 1 and page.get_by_role('button', name='Mở lại PCDI để sửa').count() == 1, 'Missing reopen controls'))
            page.get_by_role('button', name='Mở lại GDN để sửa').click()
            page.get_by_role('button', name='Cập nhật Đề nghị in').wait_for(state='visible')
            page.screenshot(path=str(ROOT / 'reports/artifacts/books/reopened-gdn.png'), full_page=True)
            check('reopening approved source invalidates old QD approval', lambda: _assert(detail()['reviewStatus'] is None and detail()['status'] == 'IN_PROGRESS', 'Stale QD remains approved'))
            check('UI reopening completed GDN restores save action', lambda: _assert(page.get_by_role('button', name='Cập nhật Đề nghị in').count() == 1, 'Save action missing'))
            note = page.locator('label').filter(has_text=re.compile('^Ghi chú$')).first.locator('..').locator('input')
            note.fill('TEST UI edited completed GDN')
            with page.expect_response(lambda response: response.url.endswith('/dat-sach/gdn/' + gdn['id']) and response.request.method == 'PATCH') as response:
                page.get_by_role('button', name='Cập nhật Đề nghị in').click()
            check('UI creator saves edits to reopened GDN', lambda: _assert(response.value.status == 200 and get_gdn(gdn)['data']['ghiChu'] == 'TEST UI edited completed GDN', 'Reopened GDN edit not saved'))
            page.get_by_role('button', name='Mở lại PCDI để sửa').click()
            page.get_by_role('button', name='Cập nhật Phiếu chỉ định').wait_for(state='visible')
            pcdi_note = page.locator('label').filter(has_text=re.compile('^Ghi chú$')).nth(1).locator('..').locator('input')
            pcdi_note.fill('TEST UI edited completed PCDI')
            with page.expect_response(lambda response: response.url.endswith('/dat-sach/pcdi/' + pcdi['id']) and response.request.method == 'PATCH') as response:
                page.get_by_role('button', name='Cập nhật Phiếu chỉ định').click()
            check('UI creator saves edits to reopened PCDI', lambda: _assert(response.value.status == 200, 'Reopened PCDI edit not saved'))
            for contributor, amount, label in [(qa, '300', 'quantityA'), (qb, '200', 'quantityB')]:
                contributor_context = browser.new_context()
                contributor_page = contributor_context.new_page()
                contributor_page.goto(BASE)
                contributor_page.evaluate('(s) => {localStorage.setItem("token", s.access_token);localStorage.setItem("user", JSON.stringify(s.user));}', contributor)
                contributor_page.goto(BASE + '/dashboard/mua-sam/sach/dat-sach')
                contributor_page.wait_for_load_state('networkidle')
                card = contributor_page.locator('div.bg-white.rounded-lg.p-4').filter(has=contributor_page.get_by_text(namespace, exact=True))
                field = card.locator('input[placeholder="VD: 500"]')
                field.fill(amount)
                with contributor_page.expect_response(lambda response: '/fill-sl' in response.url and response.request.method == 'PATCH') as response:
                    field.press('Enter')
                check('UI ' + label + ' edits filled quantity with Enter after reopen', lambda: _assert(response.value.status == 200, 'Quantity save failed'))
                contributor_page.screenshot(path=str(ROOT / 'reports/artifacts/books' / (label + '-edited.png')), full_page=True)
                contributor_context.close()
            ok(path + '/submit-review', 'POST', {}, editor)
            ok(pcdi_path + '/submit-review', 'POST', {}, editor)
            page.reload()
            page.wait_for_load_state('networkidle')
            page.get_by_role('button', name=re.compile('2. Quyết định')).click()
            registration = page.get_by_label('Số giấy xác nhận đăng ký xuất bản', exact=False).first
            registration.fill('')
            check('UI warns about incomplete publication metadata', lambda: _assert('Cần bổ sung trước khi gửi duyệt:' in page.inner_text('body'), 'Missing incomplete-metadata warning'))
            registration.fill('TEST-GXN-UI-1000')
            page.get_by_role('button', name='Trình duyệt QĐ').click()
            page.get_by_role('combobox').select_option(users[3]['id'])
            with page.expect_response(lambda response: '/submit-review' in response.url and response.request.method == 'POST') as response:
                page.get_by_role('button', name='Gửi duyệt', exact=False).click()
            check('UI creator submits current QD metadata for approval', lambda: _assert(response.value.status in [200, 201] and detail()['qdData']['soGiayXacNhan'] == 'TEST-GXN-UI-1000', 'Current QD form was not saved/submitted'))
            reviewer_context = browser.new_context()
            reviewer_page = reviewer_context.new_page()
            reviewer_page.goto(BASE)
            reviewer_page.evaluate('(s) => {localStorage.setItem("token", s.access_token);localStorage.setItem("user", JSON.stringify(s.user));}', approver)
            reviewer_page.goto(BASE + '/dashboard/mua-sam/dat-sach/' + ds['id'])
            reviewer_page.wait_for_load_state('networkidle')
            reviewer_page.get_by_role('button', name=re.compile('2. Quyết định')).click()
            with reviewer_page.expect_response(lambda response: '/review-approve' in response.url and response.request.method == 'POST') as response:
                reviewer_page.get_by_role('button', name='Duyệt QĐ').click()
            check('UI designated approver approves revised QD', lambda: _assert(response.value.status in [200, 201], 'Decision approval failed'))
            reviewer_page.wait_for_load_state('networkidle')
            reviewer_page.screenshot(path=str(ROOT / 'reports/artifacts/books/decision-approved.png'), full_page=True)
            reviewer_context.close()
            browser.close()
    write_results(namespace, project['id'], ds['id'])


def _assert(value, message):
    assert value, message


def write_results(namespace, project_id, dat_sach_id):
    report = {'namespace': namespace, 'projectId': project_id, 'datSachProjectId': dat_sach_id, 'results': RESULTS}
    destination = ROOT / 'reports/artifacts/books/results.json'
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print('RESULT', sum(r['status'] == 'PASS' for r in RESULTS), 'passed;', sum(r['status'] == 'FAIL' for r in RESULTS), 'failed')
    if any(r['status'] == 'FAIL' for r in RESULTS):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
