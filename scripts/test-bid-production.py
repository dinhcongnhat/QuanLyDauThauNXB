#!/usr/bin/env python3
"""Exercise isolated contractor workflows; credentials are kept outside Git."""
import io,json,os,secrets,time,urllib.request,urllib.error,urllib.parse,zipfile
from pathlib import Path

BASE=os.environ.get('BASE_URL','http://127.0.0.1').rstrip('/')+'/api'
RESULTS=[]
def call(method,path,token=None,data=None,raw=None,ctype=None):
    h={'Content-Type':ctype or 'application/json'}
    if token:h['Authorization']='Bearer '+token
    r=urllib.request.Request(BASE+path,method=method,headers=h,data=raw if raw is not None else (None if data is None else json.dumps(data).encode()))
    try:
        with urllib.request.urlopen(r,timeout=60) as s: return s.status,s.read()
    except urllib.error.HTTPError as e:return e.code,e.read()
def check(name,condition,detail=''):
    RESULTS.append({'name':name,'passed':bool(condition),'detail':detail});print(('PASS ' if condition else 'FAIL ')+name,flush=True)
def obj(method,path,token=None,data=None):
    status,body=call(method,path,token,data)
    if status not in (200,201): raise AssertionError(f'{method} {path}: {status} {body[:250]!r}')
    return json.loads(body)
def main():
    admin=obj('POST','/auth/login',data={'email':os.environ.get('BID_ADMIN_EMAIL','dinhcongnhat.02@gmail.com'),'password':os.environ['BID_ADMIN_PASSWORD']})['access_token']
    run=time.strftime('%Y%m%d%H%M%S')+secrets.token_hex(2);credentials=[];actors={}
    for label,contractor in [('owner',True),('other',True),('regular',False)]:
        email=f'test_bid_{run}_{label}@example.com';password=secrets.token_urlsafe(24)
        user=obj('POST','/users',admin,{'name':f'TEST_BID_{run}_{label}','email':email,'password':password,'role':'USER','isContractor':contractor})
        actors[label]=obj('POST','/auth/login',data={'email':email,'password':password})['access_token']
        credentials.append({'label':label,'email':email,'password':password,'userId':user['id']})
    private=Path('/home/nxb/backups/dauthau/test-accounts-bids.json');private.write_text(json.dumps(credentials,indent=2));private.chmod(0o600)
    foreign=obj('POST','/bid-participation',actors['other'],{'maThongBaoMoiThau':'TEST_OTHER_'+run,'tenChuDauTu':'Đơn vị kiểm thử'})
    status,_=call('POST','/bid-participation',actors['regular'],{'maThongBaoMoiThau':'TEST','tenChuDauTu':'TEST'})
    check('Non-contractor create denied',status==403,f'HTTP{status}')
    bids=[]
    for outcome in ['WON','LOST']:
        bid=obj('POST','/bid-participation',actors['owner'],{'maThongBaoMoiThau':'TEST_BID_'+run+outcome,'tenChuDauTu':'Đơn vị kiểm thử','tenGoiThau':'TEST_BID_'+outcome});bids.append(bid['id'])
        steps=bid['steps'];prefix='/bid-participation/'
        check(outcome+' seven ordered steps',len(steps)==7)
        if outcome=='WON':
            for label,path,method,data in [
                ('read dossier',prefix+bid['id'],'GET',None),('read step',prefix+'step/'+steps[0]['id'],'GET',None),
                ('read ZIP list',prefix+bid['id']+'/zip-preview','GET',None),('download DOCX',prefix+'step/'+steps[2]['id']+'/download','GET',None),
                ('generate DOCX',prefix+'step/'+steps[2]['id']+'/generate-docx','POST',None)]:
                status,_=call(method,path,actors['other'],data);check('Other contractor '+label+' denied',status==403,f'HTTP{status}')
            status,_=call('POST',prefix+'step/'+steps[-1]['id']+'/complete',actors['owner']);check('Cannot complete contract before award',status==400,f'HTTP{status}')
            status,_=call('POST',prefix+bid['id']+'/set-result',actors['owner'],{'result':'INVALID'});check('Invalid bid outcome rejected',status==400,f'HTTP{status}')
            status,_=call('POST',prefix+bid['id']+'/set-result',actors['owner'],{'result':'WON'});check('Cannot award before preceding dossier steps',status==400,f'HTTP{status}')
        for step in steps[:5]:
            key=step['stepKey'];stem=prefix+'step/'+step['id'];data={'TenGoiThau':'Gói thầu thiết bị kiểm thử','TenChuDauTu':'Đơn vị kiểm thử','SoVanBan':'TEST-01','Ngay':'18','Thang':'11','Nam':'2026'}
            obj('POST',stem+'/update',actors['owner'],{'data':data})
            if key in ('HO_SO_DU_THAU','HO_SO_DA_NOP'):
                status,_=call('POST',stem+'/complete',actors['owner']);check(outcome+' '+key+' requires attachment',status==400,f'HTTP{status}')
                boundary='nxb'+secrets.token_hex(12);file=Path('FileMau/NhaThau-ThamDuThau/Tờ trình xin ý kiến.docx').read_bytes()
                content=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="test-bid.docx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n').encode()+file+f'\r\n--{boundary}--\r\n'.encode()
                status,body=call('POST',stem+'/upload',actors['owner'],raw=content,ctype='multipart/form-data; boundary='+boundary)
                check(outcome+' '+key+' upload',status==201)
                if status==201:
                    path=json.loads(body)['objectName'];status,_=call('GET',prefix+'file/url?path='+urllib.parse.quote(path,safe=''),actors['other']);check('Other contractor file signature denied '+outcome+key,status==403,f'HTTP{status}')
                    foreign_step=foreign['steps'][0]['id']
                    status,_=call('POST',prefix+'step/'+foreign_step+'/delete-attachment',actors['other'],{'path':path});check('Cannot delete object from another bid '+outcome+key,status==404,f'HTTP{status}')
            if key in ('TO_TRINH_XIN_Y_KIEN','QD_PHE_DUYET_HSDT'):
                status,body=call('GET',stem+'/download',actors['owner'])
                valid=status==200 and zipfile.is_zipfile(io.BytesIO(body));check(outcome+' '+key+' DOCX',valid)
            status,_=call('POST',stem+'/complete',actors['owner']);check(outcome+' '+key+' complete',status==201)
        obj('POST',prefix+bid['id']+'/set-result',actors['owner'],{'result':outcome})
        current=obj('GET',prefix+bid['id'],actors['owner']);contract=current['steps'][-1]
        check(outcome+' contract gating',contract['status']==('IN_PROGRESS' if outcome=='WON' else 'NOT_STARTED'),contract['status'])
        if outcome=='WON':
            stem=prefix+'step/'+contract['id'];obj('POST',stem+'/update',actors['owner'],{'data':{'TenGoiThau':'Hợp đồng thử nghiệm'}})
            status,body=call('GET',stem+'/download',actors['owner']);check('Won contract DOCX',status==200 and zipfile.is_zipfile(io.BytesIO(body)))
            obj('POST',stem+'/complete',actors['owner'])
            status,body=call('GET',prefix+bid['id']+'/download-zip',actors['owner']);check('Full won dossier ZIP',status==200 and zipfile.is_zipfile(io.BytesIO(body)))
            first=prefix+'step/'+steps[0]['id'];obj('POST',first+'/reopen',actors['owner']);obj('POST',first+'/update',actors['owner'],{'data':{'TenGoiThau':'Sửa sau hoàn thành'}})
            obj('POST',first+'/complete',actors['owner']);check('Earlier completed bid step reopen/edit/recomplete',True)
            obj('POST',prefix+bid['id']+'/set-result',actors['owner'],{'result':'WON'})
            repeated=obj('GET',prefix+bid['id'],actors['owner'])['steps'][-1]
            check('Repeated award preserves completed contract',repeated['status']=='COMPLETED' and repeated['completedAt'] is not None)
            obj('POST',prefix+bid['id']+'/set-result',actors['owner'],{'result':'LOST'})
            revised=obj('GET',prefix+bid['id'],actors['owner'])['steps'][-1]
            check('Changed award invalidates contract completion',revised['status']=='NOT_STARTED' and revised['completedAt'] is None)
            obj('POST',prefix+bid['id']+'/set-result',actors['owner'],{'result':'WON'})
            obj('POST',stem+'/complete',actors['owner'])
        else:
            status,_=call('POST',prefix+'step/'+contract['id']+'/complete',actors['owner']);check('Lost bid cannot complete contract',status==400,f'HTTP{status}')
            status,_=call('GET',prefix+'step/'+contract['id']+'/download',actors['owner']);check('Lost bid cannot generate contract',status==400,f'HTTP{status}')
            files=obj('GET',prefix+bid['id']+'/zip-preview',actors['owner'])['files'];check('Lost ZIP omits unawarded contract',all(f['stepId']!=contract['id'] for f in files))
    check('Credentials private',private.stat().st_mode&0o077==0)
    out=Path('reports/bid-workflow-results.json');out.write_text(json.dumps({'run':run,'bidIds':bids,'checks':RESULTS},ensure_ascii=False,indent=2))
    print('Summary',sum(c['passed'] for c in RESULTS),'/',len(RESULTS))
    return 0 if all(c['passed'] for c in RESULTS) else 1
if __name__=='__main__':raise SystemExit(main())
