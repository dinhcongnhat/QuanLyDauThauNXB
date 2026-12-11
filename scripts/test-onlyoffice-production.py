#!/usr/bin/env python3
"""Real OnlyOffice browser load/edit/save regression on isolated TEST_AUDIT fixtures.
Requires a private fresh login-response JSON via --session-file. Tokens stay in memory.
Creates a draft dossier; types a marker through the actual editor; closes it and
checks the callback-created revision and downloaded DOCX content. No services restart.
"""
import argparse
import datetime
import io
import json
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from playwright.sync_api import sync_playwright

RESULTS = []


def check(name, passed, detail=None):
    RESULTS.append({'name': name, 'passed': bool(passed), 'detail': detail})
    print(('PASS ' if passed else 'FAIL ') + name, flush=True)


def clean(value):
    value = re.sub(r'eyJ[A-Za-z0-9_.-]+', '[REDACTED]', str(value))
    return re.sub(r'([?&](?:token|jwt|access_token)=)[^ &"\']+', r'\1[REDACTED]', value)[:300]


def request(base, path, session=None, method='GET', data=None):
    url = path if path.startswith('http') else base + '/api' + path
    headers = {'Content-Type': 'application/json'}
    if session:
        headers['Authorization'] = 'Bearer ' + session['access_token']
    req = urllib.request.Request(url, headers=headers, method=method,
                                 data=None if data is None else json.dumps(data).encode())
    try:
        response = urllib.request.urlopen(req, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    raw = response.read()
    try:
        return response.status, json.loads(raw)
    except ValueError:
        return response.status, raw


def run(args):
    session = json.loads(args.session_file.read_text())
    status, dossier = request(args.base_url, '/approval-dossiers', session, 'POST',
                              {'workflowType': 'DAT_SACH', 'title': 'TEST_AUDIT_ONLYOFFICE_BROWSER'})
    assert status == 201, 'Dossier creation failed'
    item = dossier['items'][0]
    prefix = '/approval-dossiers/' + dossier['id'] + '/items/' + item['id']
    status, _ = request(args.base_url, prefix, session, 'PATCH', {
        'expectedVersion': item['version'],
        'data': {'TenSach': 'TEST_AUDIT_ONLYOFFICE_BROWSER', 'TacGia': 'Test Author',
                 'SoTrang': '20', 'KhoSach': '16x24', 'BBT': 'Test Editorial'}})
    assert status == 200, 'Form seed failed'
    initial_version = item['version'] + 1
    status, config = request(args.base_url, prefix + '/onlyoffice-config', session)
    assert status == 200, 'OnlyOffice config failed'
    # OnlyOffice demands HTTP 200 even for successful status=1/status=4 callbacks.
    # Using its genuine scoped callback token verifies the protocol contract.
    callback = urllib.parse.urlparse(config['editorConfig']['editorConfig']['callbackUrl'])
    status, body = request(args.base_url, args.base_url + callback.path + '?' + callback.query,
                           method='POST', data={'status': 1})
    check('OnlyOffice callback contract HTTP 200', status == 200 and body == {'error': 0}, {'http': status})
    if args.callback_only:
        return {'dossierId': dossier['id'], 'itemId': item['id']}
    marker = 'TEST_AUDIT_BROWSER_SAVED_' + str(int(time.time()))
    errors, console_errors, bad = [], [], []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={'width': 1600, 'height': 1100})
        page.on('pageerror', lambda error: errors.append(re.sub(r'eyJ[A-Za-z0-9_.-]+', '[REDACTED]', error.stack or str(error))[:1800]))
        page.on('console', lambda msg: console_errors.append(clean(msg.text)) if msg.type == 'error' else None)
        page.on('response', lambda res: bad.append({'path': urllib.parse.urlparse(res.url).path, 'status': res.status}) if res.status >= 400 else None)
        try:
            page.goto(args.base_url + '/login'); page.wait_for_load_state('networkidle')
            page.evaluate('(s)=>{localStorage.setItem("token",s.access_token);localStorage.setItem("user",JSON.stringify(s.user))}', session)
            page.goto(args.base_url + '/dashboard/phe-duyet?dossier=' + dossier['id'])
            page.wait_for_load_state('networkidle')
            page.get_by_role('button', name='Sửa Word', exact=True).wait_for(timeout=15000)
            # Observe genuine SDK events while preserving application handlers.
            page.add_script_tag(url=args.base_url + '/onlyoffice/web-apps/apps/api/documents/api.js')
            page.evaluate('''()=>{
              window.auditDocumentReady=false;window.auditModified=false;window.auditEditorErrors=[];
              const Original=window.DocsAPI.DocEditor;
              window.DocsAPI.DocEditor=function(id,config){
                const events=config.events||{};
                config.events={...events,
                  onDocumentReady:e=>{window.auditDocumentReady=true;events.onDocumentReady?.(e)},
                  onDocumentStateChange:e=>{if(e.data)window.auditModified=true;events.onDocumentStateChange?.(e)},
                  onError:e=>{window.auditEditorErrors.push(e.data?.errorCode||'error');events.onError?.(e)}
                };
                return new Original(id,config);
              };
            }''')
            page.get_by_role('button', name='Sửa Word', exact=True).click()
            page.wait_for_function('window.auditDocumentReady || window.auditEditorErrors.length', timeout=45000)
            state = page.evaluate('({ready:window.auditDocumentReady, errors:window.auditEditorErrors})')
            frame = page.frame(name='frameEditor')
            assert frame, 'OnlyOffice iframe missing'
            frame_body = frame.locator('body').inner_text()
            no_warning = 'Không thể lưu tài liệu' not in frame_body and 'Download failed' not in frame_body
            check('Actual editor document ready', state['ready'] and not state['errors'] and no_warning,
                  {'documentReady': state['ready'], 'editorErrors': state['errors'], 'saveWarning': not no_warning})
            page.screenshot(path=str(args.output.parent / 'onlyoffice-browser-ready.png'), full_page=True)
            if not state['ready'] or state['errors'] or not no_warning:
                return {'dossierId': dossier['id'], 'itemId': item['id'], 'errors': errors,
                        'consoleErrors': console_errors, 'failedResources': bad}
            # Real keyboard editing in the rendered document canvas.
            viewer = frame.locator('#id_viewer').bounding_box()
            assert viewer, 'Document canvas has no layout'
            page.mouse.click(viewer['x'] + 350, viewer['y'] + 200)
            page.keyboard.press('Control+Home')
            page.keyboard.type(marker + ' ', delay=15)
            page.wait_for_function('window.auditModified', timeout=15000)
            check('Actual editor accepts keyboard edit', True, 'Document-state change observed')
            page.keyboard.press('Control+s')
            page.screenshot(path=str(args.output.parent / 'onlyoffice-browser-edited.png'), full_page=True)
            # Closing the editor triggers DocumentServer status=2 final-save callback.
            page.goto(args.base_url + '/dashboard/phe-duyet')
            page.wait_for_load_state('networkidle')
            saved_item = None
            deadline = time.monotonic() + 50
            while time.monotonic() < deadline:
                status, current = request(args.base_url, '/approval-dossiers/' + dossier['id'], session)
                if status == 200:
                    saved_item = next(i for i in current['items'] if i['id'] == item['id'])
                    if saved_item['version'] > initial_version and saved_item.get('renderedOverridePath'):
                        break
                page.wait_for_timeout(1000)
            saved = bool(saved_item and saved_item['version'] > initial_version and saved_item.get('renderedOverridePath'))
            check('OnlyOffice save callback creates revision', saved,
                  {'initialVersion': initial_version, 'finalVersion': saved_item['version'] if saved_item else None})
            status, content = request(args.base_url, prefix + '/download', session)
            contains_marker = False
            if status == 200 and isinstance(content, bytes):
                with zipfile.ZipFile(io.BytesIO(content)) as archive:
                    text = ''.join(ET.fromstring(archive.read('word/document.xml')).itertext())
                    contains_marker = marker in text
            check('Saved DOCX preserves browser edit', contains_marker, {'http': status})
            check('Browser has no JavaScript page errors', not errors, errors)
            check('Editor has no failed resources', not bad, bad)
            return {'dossierId': dossier['id'], 'itemId': item['id'], 'marker': marker,
                    'errors': errors, 'consoleErrors': console_errors, 'failedResources': bad}
        except Exception as error:
            check('Real editor roundtrip', False, {'type': type(error).__name__, 'message': clean(error)})
            return {'dossierId': dossier['id'], 'itemId': item['id'], 'errors': errors, 'consoleErrors': console_errors, 'failedResources': bad, 'frames': [{'name': frame.name, 'path': urllib.parse.urlparse(frame.url).path, 'body': clean(frame.locator('body').inner_text(timeout=3000))} for frame in page.frames]}
        finally:
            page.screenshot(path=str(args.output.parent / 'onlyoffice-browser-last.png'), full_page=True)
            browser.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--session-file', type=Path, required=True)
    parser.add_argument('--base-url', default='http://127.0.0.1')
    parser.add_argument('--callback-only', action='store_true', help='Probe real callback HTTP contract without opening an editor')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] / 'reports/onlyoffice-browser-results.json')
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    evidence = {}
    try:
        evidence = run(args)
    except Exception as error:
        check('Browser roundtrip interrupted', False, {'type': type(error).__name__, 'message': clean(error)})
    args.output.write_text(json.dumps({'testedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                                      'checks': RESULTS, 'evidence': evidence}, ensure_ascii=False, indent=2) + '\n')
    return 0 if RESULTS and all(check['passed'] for check in RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
