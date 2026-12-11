#!/usr/bin/env python3
"""Open real PDF through the legal-library OCR UI; retain diagnostic evidence."""
import argparse,json,time
from pathlib import Path
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('--session-file',type=Path,required=True);args=p.parse_args()
session=json.loads(args.session_file.read_text());errors=[];failed=[];observed=[];base='http://127.0.0.1';result={}
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True);page=b.new_page(viewport={'width':1440,'height':1100})
 page.on('pageerror',lambda e:errors.append(str(e)[:300]));page.on('response',lambda r:observed.append({'path':r.url.split('?')[0],'status':r.status}) if any(x in r.url for x in ['pdf','worker','traineddata','tesseract']) else None)
 page.goto(base+'/login');page.wait_for_load_state('networkidle');page.evaluate('(s)=>{localStorage.setItem("token",s.access_token);localStorage.setItem("user",JSON.stringify(s.user))}',session)
 page.goto(base+'/dashboard/admin/thu-vien-van-ban');page.wait_for_load_state('networkidle');page.get_by_role('button',name='Thêm văn bản',exact=True).click()
 page.locator('input[type=file]').first.set_input_files('reports/artifacts/devices/TT_DUTOAN.pdf')
 until=time.monotonic()+90
 while time.monotonic()<until:
  text=page.locator('body').inner_text()
  if any(s in text for s in ['đã điền','độ tin cậy OCR','Failed to fetch','Không thể đọc','Cannot','Error','fake worker','fetch dynamically']):break
  page.wait_for_timeout(700)
 page.screenshot(path='reports/pdf-ocr-browser.png',full_page=True)
 result={'pageErrors':errors,'resources':observed,'body':page.locator('body').inner_text()[-3500:]}
 result['checks']=[{'name':'PDF ESM worker loads','passed':any('pdf.worker' in r['path'] and r['status']==200 for r in observed)}, {'name':'Actual PDF OCR completes and populates form','passed':'độ tin cậy OCR' in result['body']}, {'name':'PDF OCR has no JavaScript page errors','passed':not errors}]
 b.close()
Path('reports/pdf-ocr-browser-results.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
print(json.dumps(result['checks'],ensure_ascii=False))
raise SystemExit(0 if all(c['passed'] for c in result['checks']) else 1)
