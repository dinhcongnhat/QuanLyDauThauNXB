#!/usr/bin/env python3
"""Production audit. --storage creates/removes one harmless canary.
--collaboration creates two isolated users, feature grants, projects and chat fixtures.

Use --session-file containing a login response, or set AUDIT_EMAIL/AUDIT_PASSWORD.
No credentials, bearer tokens or signed URLs are included in output artifacts.
"""
import argparse
import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
RESULTS = []


def record(name, passed, detail):
    row = {'name': name, 'passed': bool(passed), 'detail': detail}
    RESULTS.append(row)
    print(('PASS ' if passed else 'FAIL ') + name + ': ' + str(detail), flush=True)


def request(base, path, session=None, method='GET', data=None):
    headers = {'Content-Type': 'application/json'}
    if session:
        headers['Authorization'] = 'Bearer ' + session['access_token']
    req = urllib.request.Request(base + path, headers=headers, method=method,
                                 data=None if data is None else json.dumps(data).encode())
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def template_audit():
    inventory = []
    for path in sorted((ROOT / 'FileMau').rglob('*.docx')):
        errors, fields = [], set()
        try:
            with zipfile.ZipFile(path) as archive:
                corrupt = archive.testzip()
                if corrupt:
                    errors.append('CRC: ' + corrupt)
                for required in ('[Content_Types].xml', '_rels/.rels', 'word/document.xml'):
                    if required not in archive.namelist():
                        errors.append('Missing ' + required)
                for name in archive.namelist():
                    if name.endswith('.xml'):
                        tree = ET.fromstring(archive.read(name))
                        if name.startswith('word/'):
                            text = ''.join(tree.itertext())
                            fields.update(re.findall(r'\{\{\s*([^}]+?)\s*\}\}', text))
        except Exception as error:
            errors.append(type(error).__name__ + ': ' + str(error))
        sources = [str(source.relative_to(ROOT)) for source in (ROOT / 'backend/src').rglob('*generator*.ts') if path.name in source.read_text()]
        inventory.append({'generatorReferences': sources, 'path': str(path.relative_to(ROOT)), 'bytes': path.stat().st_size,
                          'placeholders': sorted(fields), 'errors': errors})
    record('FileMau ZIP/XML integrity', all(not i['errors'] for i in inventory),
           {'documents': len(inventory), 'invalid': [i['path'] for i in inventory if i['errors']]})
    return inventory


STORAGE_JS = r'''
const { MinioService } = require('/app/dist/src/minio/minio.service.js');
const http = require('http');
const bucket = process.env.MINIO_BUCKET || 'qldanxb';
const storage = new MinioService();
const key = 'system-audit/' + require('crypto').randomUUID() + '.txt';
const canary = Buffer.from('Non-sensitive storage access regression canary\n');
function get(url) {return new Promise((resolve,reject)=>http.get(url,res=>{
 const chunks=[];res.on('data',d=>chunks.push(d));res.on('end',()=>resolve({status:res.statusCode,
 matches:Buffer.concat(chunks).equals(canary)}));}).on('error',reject));}
(async()=>{try {
 await storage.upload(key,canary,'text/plain');
 const proxyBase=process.env.ONLYOFFICE_INTERNAL_APP_URL || 'http://nginx:8081';
 const unsigned=proxyBase+'/'+bucket+'/'+key;
 const signed=new URL(await storage.getPresignedUrl(key,60),proxyBase);
 // Browser-facing nginx proxy preserves Host minio:9000 for signature verification.
 const signedProxy=proxyBase+signed.pathname+signed.search;
 const anonymous=await get(unsigned), authenticated=await get(signedProxy);
 const backend=(await storage.download(key)).equals(canary);
 console.log(JSON.stringify({anonymous,authenticated,backend,
 signedHost:process.env.MINIO_ENDPOINT+':'+process.env.MINIO_PORT,
 // URL is passed only in protected subprocess input to the OnlyOffice fetch check.
 onlyofficeUrl:signedProxy, key}));
 }catch(error){await storage.delete(key);throw error;}})().catch(e=>{console.error(e.message);process.exitCode=1});
'''


def storage_audit(container):
    result = subprocess.run(['docker', 'exec', '-i', container, 'node', '-e', STORAGE_JS],
                            text=True, capture_output=True, timeout=45)
    if result.returncode:
        record('Storage canary', False, result.stderr[-400:])
        return
    data = json.loads(result.stdout)
    record('Storage anonymous denied', data['anonymous']['status'] == 403,
           {'http': data['anonymous']['status']})
    record('Storage signed proxy download', data['authenticated']['status'] == 200 and
           data['authenticated']['matches'], {'http': data['authenticated']['status'],
                                              'signedHost': data['signedHost']})
    record('Storage backend SDK download', data['backend'], 'Canary byte equality')
    try:
        fetch = subprocess.run(['docker', 'exec', '-i', 'dauthaunxb-onlyoffice-1', 'python3', '-c',
            'import sys,urllib.request; r=urllib.request.urlopen(sys.stdin.read()); print(r.status); print(r.read()==b"Non-sensitive storage access regression canary\\n")'],
            input=data['onlyofficeUrl'], text=True, capture_output=True, timeout=30)
        record('OnlyOffice server signed fetch', fetch.returncode == 0 and fetch.stdout.strip() == '200\nTrue',
               {'http': 200 if fetch.returncode == 0 else 'fetch failed', 'bytesMatch': 'True' in fetch.stdout})
    finally:
        cleanup = subprocess.run(['docker', 'exec', '-i', container, 'node', '-e',
            "const {MinioService}=require('/app/dist/src/minio/minio.service.js');new MinioService().delete(require('fs').readFileSync(0,'utf8')).catch(()=>process.exitCode=1);"],
            input=data['key'], text=True, capture_output=True, timeout=30)
        record('Storage canary cleanup', cleanup.returncode == 0, 'Audit object removed')


def api_audit(base, session):
    for path in ['/api/auth/profile', '/api/users', '/api/projects', '/api/documents/stats',
                 '/api/notifications', '/api/chat/conversations']:
        status, _ = request(base, path)
        record('Anonymous ' + path, status == 401, {'http': status})
    for path in ['/api/auth/profile', '/api/users', '/api/projects', '/api/notifications',
                 '/api/notifications/unread-count', '/api/chat/conversations']:
        status, body = request(base, path, session)
        valid = status == 200
        if path.endswith('profile'):
            valid = valid and 'password' not in json.loads(body)
        record('Admin ' + path, valid, {'http': status})
    for path in ['/api/documents/audit-nonexistent/download-public?token=invalid',
                 '/api/chat/attachments/download-public?token=invalid']:
        status, _ = request(base, path)
        record('Invalid download token ' + path.split('?')[0], status in [400, 401, 403],
               {'http': status})


def ui_audit(base, session, output):
    from playwright.sync_api import sync_playwright
    routes = ['/dashboard', '/dashboard/du-an', '/dashboard/mua-sam/sach/du-toan',
              '/dashboard/mua-sam/sach/dat-sach', '/dashboard/mua-sam/thiet-bi/du-toan',
              '/dashboard/mua-sam/thiet-bi/khlcnt', '/dashboard/lua-chon-nha-thau',
              '/dashboard/thanh-toan', '/dashboard/phe-duyet', '/dashboard/kho-van-ban',
              '/dashboard/admin/users', '/dashboard/admin/permissions',
              '/dashboard/admin/thu-vien-van-ban', '/dashboard/nha-thau/tham-du-dau-thau']
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 1000})
        page = context.new_page()
        page.goto(base + '/login'); page.wait_for_load_state('networkidle')
        record('Login rendered', page.get_by_role('button', name='Đăng nhập', exact=True).count() == 1,
               'Email/password inputs and submit visible')
        page.evaluate('(s) => {localStorage.setItem("token",s.access_token);localStorage.setItem("user",JSON.stringify(s.user));}', session)
        for route in routes:
            errors = []
            listener = lambda error: errors.append(str(error).split('\n')[0][:180])
            page.on('pageerror', listener)
            try:
                response = page.goto(base + route)
                page.wait_for_load_state('networkidle', timeout=20000)
                body = page.locator('body').inner_text()
                okay = response.status == 200 and '/login' not in page.url and not errors and len(body) > 100
                record('UI ' + route, okay, {'http': response.status, 'pageErrors': errors,
                                             'renderedCharacters': len(body), 'finalPath': urllib.parse.urlparse(page.url).path})
                if route in ['/dashboard', '/dashboard/admin/users']:
                    output.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(output / (route.strip('/').replace('/', '-') + '.png')), full_page=True)
            except Exception as error:
                record('UI ' + route, False, type(error).__name__)
            finally:
                page.remove_listener('pageerror', listener)
        browser.close()


def collaboration_audit(base, admin, account_file):
    import secrets
    from playwright.sync_api import sync_playwright
    if account_file.exists():
        accounts = json.loads(account_file.read_text())
    else:
        accounts = []
        for label, feature in [('BOOK', 'feature:book-procurement'), ('EQUIPMENT', 'feature:equipment-procurement')]:
            password = secrets.token_urlsafe(24)
            email = 'test_audit_' + label.lower() + '_' + secrets.token_hex(4) + '@example.invalid'
            status, body = request(base, '/api/users', admin, 'POST', {
                'name': 'TEST_AUDIT_' + label, 'email': email, 'password': password,
                'role': 'USER', 'isInvestor': True})
            if status != 201:
                raise RuntimeError('Audit account creation failed HTTP ' + str(status))
            user = json.loads(body)
            accounts.append({'email': email, 'password': password, 'id': user['id'], 'feature': feature})
        account_file.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(account_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'w') as handle:
            json.dump(accounts, handle)
    status, body = request(base, '/api/rbac/permissions', admin)
    assert status == 200
    permissions = {p['key']: p['id'] for p in json.loads(body)}
    sessions = []
    for account in accounts:
        allowed = ['feature:projects', account['feature'], 'doc:read']
        status, _ = request(base, '/api/rbac/users/' + account['id'] + '/direct-permissions', admin, 'PUT',
                            {'permissionIds': [permissions[key] for key in allowed]})
        record('Assign audit user feature permissions', status == 200, {'http': status, 'feature': account['feature']})
        status, body = request(base, '/api/auth/login', method='POST', data={'email': account['email'], 'password': account['password']})
        assert status == 201
        session = json.loads(body)
        sessions.append(session)
        status, _ = request(base, '/api/rbac/roles', session)
        record('Non-admin RBAC denied ' + account['feature'], status == 403, {'http': status})
        status, _ = request(base, '/api/users/permissions/ADMIN', session)
        record('Non-admin role permissions denied ' + account['feature'], status == 403, {'http': status})
    status, _ = request(base, '/api/dat-sach/projects', sessions[1])
    record('Equipment user book API denied', status == 403, {'http': status})
    status, body = request(base, '/api/projects', sessions[0], 'POST', {
        'tenDuAn': 'TEST_AUDIT_COLLABORATION ' + datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'procurementType': 'THAU_SACH', 'memberIds': [accounts[1]['id']]})
    if status != 201:
        raise RuntimeError('Audit project creation HTTP ' + str(status) + ': ' + body.decode()[:300])
    project = json.loads(body)
    project_id = project['id']
    for path in ['/api/chat/' + project_id + '/messages', '/api/chat/' + project_id + '/members']:
        status, _ = request(base, path, admin)
        record('Chat outsider denied ' + path.rsplit('/', 1)[-1], status == 403, {'http': status})
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        pages = [browser.new_page(), browser.new_page()]
        for page, session in zip(pages, sessions):
            page.goto(base + '/login'); page.wait_for_load_state('networkidle')
            page.evaluate('(s)=>{localStorage.setItem("token",s.access_token);localStorage.setItem("user",JSON.stringify(s.user));}', session)
        # Native Engine.IO/Socket.IO packets avoid a dependency on socket.io-client.
        receiver = pages[1]
        receiver.evaluate('''({token,projectId})=>{
          window.auditPackets=[];window.auditSockets=[];
          for(const ns of ['/chat','/notifications']){
            const ws=new WebSocket(location.origin.replace('http','ws')+'/socket.io/?EIO=4&transport=websocket');
            window.auditSockets.push(ws);
            ws.onmessage=e=>{window.auditPackets.push(e.data);
              if(e.data.startsWith('0'))ws.send('40'+ns+','+JSON.stringify({token}));
              else if(e.data==='2')ws.send('3');
              else if(e.data.startsWith('40/chat,'))ws.send('42/chat,1'+JSON.stringify(['chat:join',{projectId}]));
            };
          }
        }''', {'token': sessions[1]['access_token'], 'projectId': project_id})
        receiver.wait_for_function('window.auditPackets.some(p=>p.startsWith("43/chat,1")&&p.includes("true"))', timeout=15000)
        record('Chat WebSocket authenticated room join', True, 'Receiver joined assigned project')
        receiver.wait_for_function('window.auditPackets.some(p=>p.includes("unread-count"))', timeout=15000)
        record('Notification WebSocket authenticated', True, 'Receiver initial unread-count received')
        content = '@TEST_AUDIT_EQUIPMENT production audit message'
        client_id = 'audit-' + secrets.token_hex(12)
        status, body = request(base, '/api/chat/' + project_id + '/messages', sessions[0], 'POST', {
            'content': content, 'module': 'DU_TOAN', 'clientMessageId': client_id,
            'mentions': [{'userId': accounts[1]['id'], 'start': 0, 'length': len('@TEST_AUDIT_EQUIPMENT'), 'label': '@TEST_AUDIT_EQUIPMENT'}]})
        record('Chat send mention', status == 201, {'http': status})
        message = json.loads(body)
        receiver.wait_for_function('(id)=>window.auditPackets.some(p=>p.includes("message:new")&&p.includes(id))', arg=message['id'], timeout=15000)
        record('Chat cross-user realtime delivery', True, 'Recipient received exact message ID')
        receiver.wait_for_function("window.auditPackets.some(p=>p.includes('[\"notification\",'))", timeout=15000)
        record('Mention notification realtime delivery', True, 'Recipient received notification event')
        status, history = request(base, '/api/chat/' + project_id + '/messages', sessions[1])
        record('Chat recipient persisted history', status == 200 and message['id'] in history.decode(), {'http': status})
        status, notifications = request(base, '/api/notifications', sessions[1])
        record('Mention notification persisted', status == 200 and project_id in notifications.decode(), {'http': status})
        recipient_notice = next(n for n in json.loads(notifications)['notifications'] if project_id in json.dumps(n))
        status, _ = request(base, '/api/notifications/' + recipient_notice['id'] + '/read', sessions[0], 'PUT')
        record('Notification other-user read denied', status == 404, {'http': status})
        status, _ = request(base, '/api/notifications/' + recipient_notice['id'] + '/read', sessions[1], 'PUT')
        record('Notification recipient read', status == 200, {'http': status})
        status, retry = request(base, '/api/chat/' + project_id + '/messages', sessions[0], 'POST', {
            'content': content, 'module': 'DU_TOAN', 'clientMessageId': client_id})
        record('Chat client retry deduplicated', status == 201 and json.loads(retry).get('id') == message['id'], {'http': status})
        status, _ = request(base, '/api/chat/' + project_id + '/read', sessions[1], 'PUT', {'messageId': message['id']})
        record('Chat mark read', status == 200, {'http': status})
        status, unread = request(base, '/api/chat/' + project_id + '/unread-count', sessions[1])
        record('Chat read clears unread count', status == 200 and json.loads(unread)['count'] == 0, {'http': status})

        for page, route, forbidden in [(pages[0], '/dashboard/admin/users', '/dashboard/admin'),
                                        (pages[0], '/dashboard/mua-sam/thiet-bi/du-toan', '/dashboard/mua-sam/thiet-bi'),
                                        (pages[1], '/dashboard/mua-sam/sach/du-toan', '/dashboard/mua-sam/sach')]:
            page.goto(base + route); page.wait_for_load_state('networkidle')
            page.wait_for_function('(forbidden)=>!location.pathname.startsWith(forbidden)', arg=forbidden, timeout=15000)
            record('UI feature route denied ' + route, True, {'redirectedTo': urllib.parse.urlparse(page.url).path})
        browser.close()
    # Retain isolated fixtures for review; no existing users/projects were edited.
    record('Collaboration fixture retained', True, {'projectId': project_id, 'accounts': len(accounts)})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://127.0.0.1')
    parser.add_argument('--session-file', type=Path)
    parser.add_argument('--templates', action='store_true')
    parser.add_argument('--api', action='store_true')
    parser.add_argument('--ui', action='store_true')
    parser.add_argument('--storage', action='store_true')
    parser.add_argument('--collaboration', action='store_true')
    parser.add_argument('--account-file', type=Path, default=Path('/home/nxb/backups/dauthau/test-accounts-audit.json'))
    parser.add_argument('--container', default='dauthaunxb-backend-1')
    parser.add_argument('--output', type=Path, default=ROOT / 'reports/system-audit-results.json')
    args = parser.parse_args()
    session = None
    if args.session_file:
        session = json.loads(args.session_file.read_text())
    elif args.api or args.ui or args.collaboration:
        email, password = os.getenv('AUDIT_EMAIL'), os.getenv('AUDIT_PASSWORD')
        if not email or not password:
            parser.error('Set AUDIT_EMAIL/AUDIT_PASSWORD or --session-file; credentials are never printed.')
        status, body = request(args.base_url, '/api/auth/login', method='POST', data={'email': email, 'password': password})
        if status != 201:
            parser.error('Login failed: HTTP ' + str(status))
        session = json.loads(body)
    inventory = []
    try:
        inventory = template_audit() if args.templates else []
        if args.api: api_audit(args.base_url, session)
        if args.ui: ui_audit(args.base_url, session, args.output.parent / 'system-audit-screenshots')
        if args.storage: storage_audit(args.container)
        if args.collaboration: collaboration_audit(args.base_url, session, args.account_file)
    except Exception as error:
        record('Audit interrupted', False, {'errorType': type(error).__name__})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({'testedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                                      'baseUrl': args.base_url, 'checks': RESULTS, 'templates': inventory},
                                     ensure_ascii=False, indent=2) + '\n')
    return 1 if any(not row['passed'] for row in RESULTS) else 0


if __name__ == '__main__':
    sys.exit(main())
