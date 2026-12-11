#!/usr/bin/env python3
"""Real multi-user dossier approval chain; requires private --session-file."""
import argparse,importlib.util,json,secrets,sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

spec=importlib.util.spec_from_file_location('bid_helpers',Path(__file__).with_name('test-bid-production.py'))
helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
obj,call,check=helper.obj,helper.call,helper.check

def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--session-file',type=Path,required=True);args=parser.parse_args()
 admin=json.loads(args.session_file.read_text())['access_token'];permissions=obj('GET','/rbac/permissions',admin);actors={}
 for label,keys in [('creator',['feature:projects','feature:equipment-procurement']),('reviewer',['approval:review']),('final',['approval:review','approval:final']),('outsider',['feature:projects','feature:equipment-procurement'])]:
  email='test_dossier_'+secrets.token_hex(6)+'@example.com';password=secrets.token_urlsafe(24)
  user=obj('POST','/users',admin,{'name':'TEST_DOSSIER_'+label,'email':email,'password':password,'role':'USER'})
  obj('PUT',f"/rbac/users/{user['id']}/direct-permissions",admin,{'permissionIds':[p['id'] for p in permissions if p['key'] in keys]})
  actors[label]={'id':user['id'],'email':email,'password':password,'token':obj('POST','/auth/login',data={'email':email,'password':password})['access_token']}
 private=Path('/home/nxb/backups/dauthau/test-accounts-dossiers.json');private.write_text(json.dumps([{k:v for k,v in u.items() if k!='token'}|{'label':label} for label,u in actors.items()],indent=2));private.chmod(0o600)
 c,r,f,o=[actors[k]['token'] for k in ['creator','reviewer','final','outsider']]
 d=obj('POST','/approval-dossiers',c,{'workflowType':'DU_TOAN','title':'TEST_DOSSIER_CHAIN_'+secrets.token_hex(4)});prefix='/approval-dossiers/'+d['id'];get=lambda t:obj('GET',prefix,t)
 status,_=call('GET',prefix,o);check('Unassigned same-feature user cannot read dossier',status==403)
 status,_=call('POST',prefix+'/submit',c,{'approverId':actors['reviewer']['id'],'expectedVersion':d['version']});check('Incomplete dossier cannot submit',status==400)
 for item in d['items']:
  if item['required']:
   data={'TenDuAn':'TEST_DOSSIER_CHAIN','SoVanBan':'TEST-01','NgayBanHanh':'2026-11-18','DiaDanh':'Hà Nội','ChuDauTu':'Đơn vị kiểm thử','DonViTrinh':'Ban kiểm thử','TongMucDauTu':'120000000','NguonVon':'Nguồn vốn kiểm thử','TenGoiThau':'Gói thầu kiểm thử','CanCu':'Căn cứ dữ liệu kiểm thử'}
   obj('PATCH',prefix+'/items/'+item['id'],c,{'expectedVersion':item['version'],'data':data})
 d=get(c);status,_=call('POST',prefix+'/submit',c,{'approverId':actors['creator']['id'],'expectedVersion':d['version']});check('Cannot submit dossier to self',status==400)
 obj('POST',prefix+'/submit',c,{'approverId':actors['reviewer']['id'],'expectedVersion':d['version']});d=get(r)
 check('First reviewer becomes current handler',d['status']=='IN_REVIEW' and d['currentHandlerId']==actors['reviewer']['id'])
 request_id=d['activeRequestId'];version=d['version'];recall='/approvals/'+request_id+'/recall'
 status,_=call('POST',recall,o,{'expectedVersion':version});check('Outsider cannot recall dossier',status in (403,404))
 status,_=call('POST',recall,r,{'expectedVersion':version});check('Receiving reviewer cannot recall creator dossier',status==403)
 status,_=call('POST',recall,c,{'expectedVersion':version-1});check('Stale recall version rejected',status==409)
 send=obj('GET','/approvals/outgoing',c)
 check('Sender can find their waiting dossier',any(x['id']==request_id for x in send))
 item_before=next(i for i in d['items'] if i['itemKey']=='qd_dutoan')
 office=obj('GET',prefix+'/items/'+item_before['id']+'/onlyoffice-config',r)['editorConfig']
 obj('POST',recall,c,{'expectedVersion':version});d=get(c)
 check('Recall unlocks dossier for creator and retains request history',d['status']=='REWORK' and d['currentHandlerId']==actors['creator']['id'] and d['actions']['canEdit'] and any(x['id']==request_id and x['status']=='CANCELLED' for x in d['requests']))
 check('Recall unlocks underlying business decision',obj('GET','/documents/'+d['targetId'],c)['status']=='DRAFT')
 item=next(i for i in d['items'] if i['itemKey']=='qd_dutoan')
 new_key=obj('GET',prefix+'/items/'+item['id']+'/onlyoffice-config',c)['editorConfig']['document']['key']
 check('Recall invalidates former Word session',item['version']>item_before['version'] and new_key!=office['document']['key'])
 status,_=call('PATCH',prefix+'/items/'+item['id'],r,{'expectedVersion':item['version'],'data':{'SoVanBan':'FORBIDDEN'}});check('Former reviewer cannot edit recalled dossier',status==403)
 status,_=call('POST','/approval-requests/'+request_id+'/final-approve',r,{'expectedVersion':d['version']});check('Cancelled request cannot be approved',status in (400,403,404,409))
 obj('PATCH',prefix+'/items/'+item['id'],c,{'expectedVersion':item['version'],'data':{'SoVanBan':'TEST-RECALLED'}});d=get(c)
 obj('POST',prefix+'/resubmit',c,{'expectedVersion':d['version'],'approverId':actors['reviewer']['id']});d=get(r)
 check('Recall and resubmit start a fresh approval request',d['activeRequestId']!=request_id and d['status']=='IN_REVIEW')
 item=next(i for i in d['items'] if i['itemKey']=='qd_dutoan');status,_=call('PATCH',prefix+'/items/'+item['id'],c,{'expectedVersion':item['version'],'data':{'SoVanBan':'FORBIDDEN'}});check('Sender cannot edit after transfer',status==403)
 status,_=call('POST','/approval-requests/'+d['activeRequestId']+'/final-approve',r,{'expectedVersion':d['version']});check('Intermediate reviewer cannot final approve',status==403)
 stale=d['version'];obj('PATCH',prefix+'/items/'+item['id'],r,{'expectedVersion':item['version'],'data':{'SoVanBan':'TEST-REVIEWED'}});d=get(r)
 check('Current reviewer edits and adds revision',d['version']>stale and any(i['data'].get('SoVanBan')=='TEST-REVIEWED' for i in d['items']))
 status,_=call('POST','/approval-requests/'+d['activeRequestId']+'/forward',r,{'approverId':actors['final']['id'],'expectedVersion':stale});check('Stale forward version rejected',status==409)
 status,_=call('POST','/approval-requests/'+d['activeRequestId']+'/forward',r,{'approverId':actors['creator']['id'],'expectedVersion':d['version']});check('Forward cycle to creator rejected',status==400)
 obj('POST','/approval-requests/'+d['activeRequestId']+'/forward',r,{'approverId':actors['final']['id'],'expectedVersion':d['version'],'comment':'Đã thẩm định'});d=get(f)
 check('Final reviewer receives forwarded chain',d['currentHandlerId']==actors['final']['id'] and len(d['requests'])==3)
 forwarded_id=d['activeRequestId']
 with ThreadPoolExecutor(max_workers=2) as pool:
  outcomes=list(pool.map(lambda _:call('POST','/approvals/'+forwarded_id+'/recall',c,{'expectedVersion':d['version']})[0],range(2)))
 check('Concurrent recall of a forwarded dossier succeeds exactly once',sorted(outcomes)==[201,409])
 d=get(c)
 check('Recall after forwarding preserves prior review',d['requests'][-2]['status']=='APPROVED' and d['requests'][-1]['status']=='CANCELLED')
 obj('POST',prefix+'/resubmit',c,{'expectedVersion':d['version'],'approverId':actors['reviewer']['id']});d=get(r)
 obj('POST','/approval-requests/'+d['activeRequestId']+'/forward',r,{'expectedVersion':d['version'],'approverId':actors['final']['id']});d=get(f)
 status,_=call('POST','/approval-requests/'+d['activeRequestId']+'/reject',f,{'expectedVersion':d['version'],'comment':''});check('Rejection requires reason',status==400)
 obj('POST','/approval-requests/'+d['activeRequestId']+'/reject',f,{'expectedVersion':d['version'],'comment':'Cần sửa lại số văn bản'});d=get(r)
 check('Rejection returns to previous sender',d['status']=='REWORK' and d['currentHandlerId']==actors['reviewer']['id'])
 obj('POST',prefix+'/resubmit',r,{'expectedVersion':d['version'],'approverId':actors['final']['id']});d=get(f)
 status,_=call('POST','/approval-requests/'+d['activeRequestId']+'/forward',f,{'approverId':actors['creator']['id'],'expectedVersion':d['version']});check('Direct resubmission does not allow a cycle to the original sender',status==400)
 obj('POST','/approval-requests/'+d['activeRequestId']+'/reject',f,{'expectedVersion':d['version'],'comment':'Bổ sung nội dung lần hai'});d=get(r)
 check('Reviewer can return the dossier after repeated rejections',d['actions']['canReturn'])
 obj('POST',prefix+'/return',r,{'expectedVersion':d['version'],'comment':'Chuyển lại người lập'});d=get(c)
 check('Reviewer returns to original creator',d['status']=='REWORK' and d['currentHandlerId']==actors['creator']['id'])
 item=next(i for i in d['items'] if i['itemKey']=='qd_dutoan');obj('PATCH',prefix+'/items/'+item['id'],c,{'expectedVersion':item['version'],'data':{'SoVanBan':'TEST-REVISED'}});d=get(c)
 obj('POST',prefix+'/resubmit',c,{'expectedVersion':d['version'],'approverId':actors['reviewer']['id']});d=get(r)
 obj('POST','/approval-requests/'+d['activeRequestId']+'/forward',r,{'expectedVersion':d['version'],'approverId':actors['final']['id']});d=get(f)
 request_id=d['activeRequestId'];obj('POST','/approval-requests/'+request_id+'/final-approve',f,{'expectedVersion':d['version'],'comment':'Phê duyệt bản sửa'});d=get(c)
 check('Resubmitted chain final approval',d['status']=='APPROVED' and d['approvedAt'] is not None)
 item=next(i for i in d['items'] if i['itemKey']=='qd_dutoan');status,_=call('PATCH',prefix+'/items/'+item['id'],c,{'expectedVersion':item['version'],'data':{'SoVanBan':'FORBIDDEN'}});check('Approved dossier locks edits',status==403)
 status,_=call('POST','/approval-requests/'+request_id+'/final-approve',f,{'expectedVersion':d['version']});check('Duplicate final approval rejected',status in [400,403,404,409])
 status,_=call('POST','/approvals/'+request_id+'/recall',c,{'expectedVersion':d['version']});check('Final approval cannot be recalled',status==409)
 target=obj('GET','/documents/'+d['targetId'],c);check('Final approval propagates to business decision',target['status']=='APPROVED')
 check('Chain audit preserves recall forward reject resubmit revisions',all(any(x['action']==action for x in d['revisions']) for action in ['RECALL','FORWARD','REJECT','RESUBMIT','FINAL_APPROVE']))
 destination=Path('reports/dossier-chain-results.json');destination.write_text(json.dumps({'dossierId':d['id'],'checks':helper.RESULTS},ensure_ascii=False,indent=2))
 print('Summary',sum(x['passed'] for x in helper.RESULTS),'/',len(helper.RESULTS))
 return 0 if all(x['passed'] for x in helper.RESULTS) else 1
if __name__=='__main__':sys.exit(main())
