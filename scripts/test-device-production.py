#!/usr/bin/env python3
"""Isolated device procurement regression against an already running stack.

DEVICE_ADMIN_PASSWORD must be supplied; credentials and access tokens are never
written to the report. Every run creates distinct TEST_DEVICE_* fixtures.
"""
import argparse
import io
import json
import os
from pathlib import Path
import secrets
import time
import urllib.error
import urllib.request
import zipfile


class Client:
    def __init__(self, base, token=None):
        self.base, self.token = base, token

    def call(self, method, path, data=None, expected=(200, 201), binary=False):
        headers = {'Content-Type': 'application/json'}
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        request = urllib.request.Request(self.base + path, method=method,
            headers=headers, data=None if data is None else json.dumps(data).encode())
        try:
            with urllib.request.urlopen(request, timeout=180) as response:
                status, body = response.status, response.read()
        except urllib.error.HTTPError as error:
            status, body = error.code, error.read()
        if status not in expected:
            raise AssertionError(f'{method} {path}: HTTP {status}: {body[:350].decode(errors="replace")}')
        return body if binary else json.loads(body or b'{}')

    def upload(self, path, file_path):
        boundary = 'testdevice' + secrets.token_hex(12)
        body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="TEST_DEVICE_attachment.docx"\r\n'
            'Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n').encode()
        body += file_path.read_bytes() + f'\r\n--{boundary}--\r\n'.encode()
        request = urllib.request.Request(self.base + path, method='POST', data=body,
            headers={'Authorization': 'Bearer ' + self.token,
                'Content-Type': 'multipart/form-data; boundary=' + boundary})
        with urllib.request.urlopen(request, timeout=180) as response:
            return json.load(response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', default='http://127.0.0.1/api')
    parser.add_argument('--screenshots', action='store_true')
    parser.add_argument('--output', default='reports/artifacts/devices')
    args = parser.parse_args()
    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)
    run_id = time.strftime('%Y%m%d%H%M%S') + '_' + secrets.token_hex(2)
    cases, fixtures = [], {}
    api = Client(args.base)
    admin_auth = api.call('POST', '/auth/login', {
        'email': os.getenv('DEVICE_ADMIN_EMAIL', 'dinhcongnhat.02@gmail.com'),
        'password': os.environ['DEVICE_ADMIN_PASSWORD']})
    admin = Client(args.base, admin_auth['access_token'])
    roles = admin.call('GET', '/rbac/roles')
    roles = roles if isinstance(roles, list) else roles.get('data', [])

    def record(name, fn):
        try:
            detail = fn()
            cases.append({'name': name, 'status': 'PASS', 'detail': detail})
            print('PASS', name, flush=True)
            return detail
        except Exception as error:
            cases.append({'name': name, 'status': 'FAIL', 'detail': str(error)})
            print('FAIL', name, str(error), flush=True)
            return None

    credentials = []
    def user(label, role_name, can_approve=False):
        password = secrets.token_urlsafe(24)
        email = f'test_device_{run_id}_{label}@example.com'
        account = admin.call('POST', '/users', {'name': f'TEST_DEVICE_{run_id}_{label}',
            'email': email, 'password': password, 'role': 'USER', 'canApprove': can_approve})
        if role_name:
            for name in role_name.split(','):
                role = next(r for r in roles if r['name'] == name)
                admin.call('POST', f"/rbac/users/{account['id']}/roles", {'roleId': role['id']})
        auth = api.call('POST', '/auth/login', {'email': email, 'password': password})
        credentials.append({'label': label, 'email': email, 'password': password, 'userId': account['id']})
        credential_path = Path('/home/nxb/backups/dauthau/test-accounts-devices.json')
        credential_path.parent.mkdir(parents=True, exist_ok=True)
        credential_path.write_text(json.dumps(credentials, indent=2))
        credential_path.chmod(0o600)
        return Client(args.base, auth['access_token']), auth

    owner, owner_auth = user('operator', 'thau_thiet_bi,quan_ly_du_an')
    approver, approver_auth = user('approver', 'thau_thiet_bi', True)
    outsider, outsider_auth = user('outsider', 'thau_thiet_bi')
    fixtures['users'] = [a['user']['id'] for a in (owner_auth, approver_auth, outsider_auth)]
    project = owner.call('POST', '/projects', {'tenDuAn': 'TEST_DEVICE_' + run_id,
        'procurementType': 'THAU_THIET_BI', 'memberIds': [approver_auth['user']['id']]})
    pid = fixtures['projectId'] = project['id']
    packages = [{'id': f'TEST_DEVICE_{run_id}_{i}', 'tenGoiThau': f'TEST_DEVICE_{method}_{run_id}',
        'giaGoiThau': 300000000, 'hinhThucLuaChonNhaThau': method}
        for i, method in enumerate(['Chỉ định thầu', 'Chào hàng cạnh tranh', 'Đấu thầu rộng rãi'])]
    shared = {'TenDuAn': project['tenDuAn'], 'ChuDauTu': 'NXB TEST DEVICE',
        'DonViTrinh': 'TEST DEVICE PROCUREMENT UNIT', 'PhongBanThuocDonViTrinh': 'TEST DEVICE PROCUREMENT UNIT',
        'DiaDanh': 'Hà Nội', 'DonViMuaSam': 'TEST DEVICE INVESTOR',
        'DiaDiemThucHien': 'Hà Nội', 'ThoiGianThucHien': '30 ngày', 'packages': packages,
        'TenChuDauTu': 'NXB TEST DEVICE', 'CanCu': 'Căn cứ kiểm thử thiết bị',
        'NgayBanHanh': '17/11/2026', 'TongDuToanBangSo': '900000000',
        'NgayKy': '2026-11-16', 'NguoiSoanVanBan': 'Người soạn kiểm thử',
        'ThuTruongDonVi': 'Thủ trưởng kiểm thử',
        'TenNhaThau': 'TEST DEVICE SUPPLIER', 'NhaThau': 'TEST DEVICE SUPPLIER',
        'GiaGoiThau': '300000000', 'GiaTriHopDongBangSo': '300000000'}

    def approve_doc(doc):
        owner.call('POST', '/approvals/submit', {'targetType': 'DOCUMENT',
            'targetId': doc['id'], 'approverId': approver_auth['user']['id']})
        owner.call('POST', f"/documents/{doc['id']}/resubmit", {'data': {'locked': True}}, expected=(400,))
        approver.call('POST', f"/documents/{doc['id']}/approve", {})
        assert owner.call('GET', '/documents/' + doc['id'])['status'] == 'APPROVED'
        return doc

    def create_doc(kind, extra=None, parent=None, source=None):
        return owner.call('POST', '/documents', {'type': kind, 'data': {**shared,
            'SoVanBan': f'{run_id}/{kind}', **(extra or {})}, 'projectId': pid,
            **({'parentId': parent} if parent else {}),
            **({'sourceDocumentId': source} if source else {})})

    tt = record('Device budget proposal completes immediately', lambda: create_doc('TT_DUTOAN'))
    if not tt:
        raise RuntimeError('Unable to create budget fixture')
    fixtures['ttDuToanId'] = tt['id']
    qd = record('Device budget source and approval lock', lambda: approve_doc(create_doc('QD_DUTOAN', source=tt['id'])))
    if not qd:
        raise RuntimeError('Unable to approve budget fixture')
    plan = record('KHLCNT proposal inherits approved budget', lambda: create_doc('TT_KHLCNT', {'goiThau': packages}, qd['id']))
    plan_qd = record('KHLCNT decision source and approval', lambda: approve_doc(create_doc('QD_KHLCNT', {'goiThau': packages}, qd['id'], plan['id'])))
    if not plan_qd:
        raise RuntimeError('Unable to approve KHLCNT fixture')
    fixtures['qdDuToanId'], fixtures['qdKhlcntId'] = qd['id'], plan_qd['id']

    def document_file(docid, ext, name):
        suffix = '/download-pdf' if ext == 'pdf' else '/download'
        body = owner.call('GET', f'/documents/{docid}' + suffix, binary=True)
        validate_file(body, ext)
        if ext == 'docx':
            with zipfile.ZipFile(io.BytesIO(body)) as archive:
                xml = archive.read('word/document.xml').decode()
                assert f'{run_id}/{name}' in xml, 'Document number did not reach the original template'
        (output / (name + '.' + ext)).write_bytes(body)
        return {'bytes': len(body)}

    def validate_file(body, ext):
        if ext == 'pdf':
            assert body.startswith(b'%PDF-'), 'Not a PDF'
        else:
            with zipfile.ZipFile(io.BytesIO(body)) as docx:
                assert 'word/document.xml' in docx.namelist(), 'Invalid DOCX archive'
                xml = docx.read('word/document.xml').decode()
                assert '[object Object]' not in xml, 'Object serialization leaked into document'

    for doc in [tt, qd, plan, plan_qd]:
        for ext in ['docx', 'pdf']:
            record(doc['type'] + ' FileMau ' + ext, lambda d=doc, e=ext: document_file(d['id'], e, d['type']))

    selections, payments = [], []
    for i, package_type in enumerate(['GOI_THAU_TU_VAN', 'GOI_THAU_PHI_TU_VAN', 'GOI_THAU_TRIEN_KHAI']):
        selection = record(f'Create LCNT method {i}', lambda: owner.call('POST', '/contractor-selection',
            {'qdKhlcntId': plan_qd['id'], 'projectId': pid, 'packageId': packages[i]['id']}))
        if not selection:
            continue
        selections.append(selection)
        sid = selection['id']
        record(f'Outsider cannot modify LCNT {i}', lambda: outsider.call('POST',
            f"/contractor-selection/step/{selection['steps'][0]['id']}/update", {'data': {'forbidden': True}}, expected=(403,)))
        record(f'LCNT {i} cannot skip steps', lambda: owner.call('POST',
            f"/contractor-selection/step/{selection['steps'][-1]['id']}/complete", {}, expected=(400,)))
        for step in selection['steps']:
            stepid, key = step['id'], step['stepKey']
            def process_step():
                fields = owner.call('GET', f'/contractor-selection/step/{stepid}/template-fields')
                data = {field: 'TEST DEVICE ' + field for field in fields.get('fields', [])}
                data.update(shared)
                if key == 'hop_dong':
                    data.update({'SoHopDong': f'TEST_DEVICE_HD_{run_id}_{i}', 'NgayBanHanhHopDong': '17/11/2026'})
                owner.call('POST', f'/contractor-selection/step/{stepid}/update', {'data': data})
                if fields.get('templateName'):
                    for ext, suffix in [('docx', 'download'), ('pdf', 'download-pdf')]:
                        body = owner.call('GET', f'/contractor-selection/step/{stepid}/{suffix}', binary=True)
                        validate_file(body, ext)
                        (output / f'LCNT_{i}_{key}.{ext}').write_bytes(body)
                else:
                    owner.upload(f'/contractor-selection/step/{stepid}/upload', output / 'TT_DUTOAN.docx')
                if step['requiresApproval']:
                    submission = owner.call('POST', f'/contractor-selection/step/{stepid}/request-approval', {'approverId': approver_auth['user']['id']})
                    owner.call('POST', f'/contractor-selection/step/{stepid}/update', {'data': {'locked': True}}, expected=(400,))
                    if i == 0:
                        dossier_id = submission['dossier']['id']
                        before = owner.call('GET', f'/approval-dossiers/{dossier_id}')
                        old_decision = next(item for item in before['items'] if item['itemKey'] == 'current_decision')
                        owner.call('POST', f"/approvals/{submission['id']}/recall", {'expectedVersion': submission['dossier']['version']})
                        recalled = owner.call('GET', f'/contractor-selection/step/{stepid}')
                        assert recalled['status'] == 'IN_PROGRESS' and recalled['approvalStatus'] == 'NO_APPROVAL_REQUIRED' and recalled['requiresApproval']
                        owner.call('POST', f'/contractor-selection/step/{stepid}/update', {'data': {'SoVanBan': 'TEST DEVICE RECALL'}})
                        sent_again = owner.call('POST', f'/contractor-selection/step/{stepid}/request-approval', {'approverId': approver_auth['user']['id']})
                        assert sent_again['dossier']['id'] == dossier_id
                        after = owner.call('GET', f'/approval-dossiers/{dossier_id}')
                        new_decision = next(item for item in after['items'] if item['itemKey'] == 'current_decision')
                        live_step = owner.call('GET', f'/contractor-selection/step/{stepid}')
                        assert new_decision['objectPath'] == live_step['attachmentPath'] and new_decision['objectPath'] != old_decision['objectPath'], 'Dossier preview still points at the Word file from before recall'
                    approver.call('POST', f'/contractor-selection/step/{stepid}/approve', {})
                owner.call('POST', f'/contractor-selection/step/{stepid}/complete', {})
                return {'template': fields.get('templateName'), 'stepId': stepid}
            record(f'LCNT {i}: {key}', process_step)
        def late_edit():
            first = selection['steps'][0]['id']
            owner.call('POST', f'/contractor-selection/step/{first}/reopen', {})
            owner.call('POST', f'/contractor-selection/step/{first}/update', {'data': {'LateEdit': run_id}})
            owner.call('POST', f'/contractor-selection/step/{first}/complete', {})
            assert owner.call('GET', f'/contractor-selection/step/{first}')['data']['LateEdit'] == run_id
            return 'First prior step reopened, edited and completed after all later steps'
        record(f'LCNT {i}: late edit completed prior step', late_edit)
        def late_generated_decision():
            target = next(s for s in selection['steps'] if s['requiresApproval'])
            stepid = target['id']
            generated = owner.call('POST', f'/contractor-selection/step/{stepid}/generate-docx', {})
            assert generated['objectName']
            owner.call('POST', f'/contractor-selection/step/{stepid}/reopen', {})
            metadata = owner.call('GET', f'/contractor-selection/step/{stepid}/template-fields')
            field = next(k for k in ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'TenNhaThau'] if k in metadata['fields'])
            marker = 'TEST_DEVICE_LATE_DECISION_' + run_id
            updated = owner.call('POST', f'/contractor-selection/step/{stepid}/update', {'data': {field: marker}})
            assert updated['attachmentPath'] is None, 'Edited decision still references stale generated DOCX'
            owner.call('POST', f'/contractor-selection/step/{stepid}/request-approval', {'approverId': approver_auth['user']['id']})
            approver.call('POST', f'/contractor-selection/step/{stepid}/approve', {})
            owner.call('POST', f'/contractor-selection/step/{stepid}/complete', {})
            body = owner.call('GET', f'/contractor-selection/step/{stepid}/download', binary=True)
            with zipfile.ZipFile(io.BytesIO(body)) as archive:
                assert marker in archive.read('word/document.xml').decode()
            return 'Approved prior decision reopened, edited, preview invalidated, reapproved; original DOCX contains edit'
        record(f'LCNT {i}: late decision edit refreshes original DOCX', late_generated_decision)
        owner.call('POST', f'/contractor-selection/{sid}/set-package-type', {'contractPackageType': package_type})
        payment = record(f'Create payment {package_type}', lambda: owner.call('POST', '/payment', {'contractorSelectionId': sid, 'projectId': pid}))
        if not payment:
            continue
        payments.append(payment)
        record(f'Outsider cannot modify payment {i}', lambda: outsider.call('POST',
            f"/payment/step/{payment['steps'][0]['id']}/update", {'data': {'forbidden': True}}, expected=(403,)))
        for step in payment['steps']:
            stepid, key = step['id'], step['stepKey']
            def process_payment():
                fields = owner.call('GET', f'/payment/step/{stepid}/template-fields')
                data = {field: 'TEST DEVICE ' + field for field in fields.get('fields', [])}
                data.update(shared)
                owner.call('POST', f'/payment/step/{stepid}/update', {'data': data})
                if fields.get('templateName'):
                    for ext, suffix in [('docx', 'download'), ('pdf', 'download-pdf')]:
                        body = owner.call('GET', f'/payment/step/{stepid}/{suffix}', binary=True)
                        validate_file(body, ext)
                        (output / f'PAYMENT_{i}_{key}.{ext}').write_bytes(body)
                else:
                    owner.upload(f'/payment/step/{stepid}/upload', output / 'TT_DUTOAN.docx')
                owner.call('POST', f'/payment/step/{stepid}/complete', {})
                return {'template': fields.get('templateName'), 'stepId': stepid}
            record(f'Payment {i}: {key}', process_payment)
        def late_payment():
            first = payment['steps'][0]['id']
            owner.call('POST', f'/payment/step/{first}/reopen', {})
            owner.call('POST', f'/payment/step/{first}/update', {'data': {'LateEdit': run_id}})
            owner.call('POST', f'/payment/step/{first}/complete', {})
            assert owner.call('GET', f'/payment/step/{first}')['data']['LateEdit'] == run_id
            return 'Prior payment step reopened, edited and completed after all later steps'
        record(f'Payment {i}: late edit completed prior step', late_payment)
        def late_generated_payment():
            target = next(s for s in payment['steps'] if s['stepKey'] != 'bang_tien_do_cung_cap')
            stepid = target['id']
            generated = owner.call('POST', f'/payment/step/{stepid}/generate-docx', {})
            assert generated['objectName']
            owner.call('POST', f'/payment/step/{stepid}/reopen', {})
            metadata = owner.call('GET', f'/payment/step/{stepid}/template-fields')
            field = next(k for k in ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'TenNhaThau'] if k in metadata['fields'])
            marker = 'TEST_DEVICE_LATE_PAYMENT_' + run_id
            updated = owner.call('POST', f'/payment/step/{stepid}/update', {'data': {field: marker}})
            assert updated['attachmentPath'] is None, 'Edited payment still references stale generated DOCX'
            owner.call('POST', f'/payment/step/{stepid}/complete', {})
            body = owner.call('GET', f'/payment/step/{stepid}/download', binary=True)
            with zipfile.ZipFile(io.BytesIO(body)) as archive:
                assert marker in archive.read('word/document.xml').decode()
            return 'Prior generated payment reopened, edited, preview invalidated; original DOCX contains edit'
        record(f'Payment {i}: late edit refreshes original DOCX', late_generated_payment)

    def late_document():
        owner.call('POST', f"/documents/{qd['id']}/reopen", {})
        owner.call('POST', f"/documents/{qd['id']}/resubmit", {'data': {'LateEdit': run_id}})
        approve_doc(qd)
        assert owner.call('GET', f"/documents/{qd['id']}")['data']['LateEdit'] == run_id
        return 'Approved budget edited after KHLCNT, LCNT and payment; reapproved'
    record('Late edit approved budget after downstream workflows', late_document)
    for document in [qd, plan_qd]:
        def signature_sheet(d=document):
            body = owner.call('GET', f"/documents/{d['id']}/download-cover", binary=True)
            validate_file(body, 'docx')
            with zipfile.ZipFile(io.BytesIO(body)) as docx:
                xml = docx.read('word/document.xml').decode()
                assert shared['TenDuAn'] in xml
                assert 'Ngày 16 tháng 11 năm 2026' in xml
                for field in ['NguoiSoanVanBan', 'ThuTruongDonVi']:
                    assert shared[field] in xml
                for package in packages:
                    assert package['tenGoiThau'] in xml
            (output / (d['type'] + '_cover.docx')).write_bytes(body)
            return {'bytes': len(body)}
        record(document['type'] + ' signature sheet contains form data', signature_sheet)

        def bundle(d=document):
            body = owner.call('GET', f"/documents/{d['id']}/download-bundle", binary=True)
            with zipfile.ZipFile(io.BytesIO(body)) as archive:
                names = archive.namelist()
                assert len(names) == 3 and all(n.endswith('.docx') for n in names)
                assert any('Phiếu trình ký' in name for name in names)
                assert any('Tờ trình' in name for name in names)
                assert any('Quyết định' in name for name in names)
            (output / (d['type'] + '.zip')).write_bytes(body)
            return names
        record(document['type'] + ' bundle contains all three DOCX files', bundle)

    fixtures['selections'] = [s['id'] for s in selections]
    fixtures['payments'] = [p['id'] for p in payments]
    if args.screenshots:
        def screenshots():
            from playwright.sync_api import sync_playwright
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                page = browser.new_page(viewport={'width': 1440, 'height': 1000})
                origin = args.base.rsplit('/api', 1)[0]
                page.goto(origin)
                page.evaluate('(auth) => { localStorage.setItem("token", auth.access_token); localStorage.setItem("user", JSON.stringify(auth.user)); }', owner_auth)
                routes = [('budget', '/dashboard/mua-sam/thiet-bi/du-toan?project=' + pid),
                    ('plan', '/dashboard/mua-sam/khlcnt/' + qd['id'])]
                routes += [(f'lcnt_{i}', '/dashboard/lua-chon-nha-thau/' + s['id']) for i, s in enumerate(selections)]
                routes += [(f'payment_{i}', '/dashboard/thanh-toan/' + pay['id']) for i, pay in enumerate(payments)]
                for name, route in routes:
                    page.goto(origin + route)
                    page.wait_for_load_state('networkidle')
                    page.screenshot(path=str(output / (name + '.png')), full_page=True)
                browser.close()
            return [n + '.png' for n, _ in routes]
        record('Browser pages render for device operator', screenshots)
    result = {'runId': run_id, 'fixtures': fixtures, 'cases': cases}
    (output / 'results.json').write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(json.dumps({'runId': run_id, 'passed': sum(c['status'] == 'PASS' for c in cases),
        'failed': sum(c['status'] == 'FAIL' for c in cases)}, ensure_ascii=False))
    return 1 if any(c['status'] == 'FAIL' for c in cases) else 0


if __name__ == '__main__':
    raise SystemExit(main())
