"""Windows-owner desktop bridge. Only named, bounded HTTP operations; no SQL.

The verified launcher's credential exchange runs inside this process. Codes,
cookies and CSRF values are never rendered, written to files, or logged. The
parent receives the HttpOnly cookie over its private anonymous pipe solely to
attach the existing graph in its isolated in-memory browser session.
"""
import sys, json, os, re, uuid, subprocess, html, time, csv
from pathlib import Path
from http.cookiejar import CookieJar
from urllib.request import Request, build_opener, ProxyHandler, HTTPCookieProcessor
from urllib.error import HTTPError
sys.dont_write_bytecode = True
sys.stdin.reconfigure(encoding='utf-8'); sys.stdout.reconfigure(encoding='utf-8')
CONFIG = json.loads((Path(__file__).parent / 'app-config.json').read_text('utf-8'))
sys.path.insert(0, str(Path(CONFIG['source']) / 'backend'))
from second_brain.launcher import manager

class BridgeError(Exception): pass

def identity(value):
    if not isinstance(value,str) or not re.fullmatch(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}',value):
        raise BridgeError('Choose a valid saved record.')
    return value

class Brain:
    def __init__(self):
        self.jar=CookieJar(); self.csrf=''; self.expires=''; self.ready=False; self.note_times={}
        self.opener=build_opener(ProxyHandler({}),HTTPCookieProcessor(self.jar))
    def verify_owner(self):
        who=subprocess.run(['whoami','/user','/fo','csv','/nh'],capture_output=True,text=True,timeout=10,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        rows=list(csv.reader(who.stdout.splitlines()))
        if who.returncode or not any(len(row)==2 and row[1]==CONFIG['owner_sid'] for row in rows):
            raise BridgeError('Open Kokoro in your benda Windows account. Your other AI account uses its separate brain connection.')
    def authenticate(self):
        self.verify_owner()
        status=manager.status(Path(CONFIG['launcher']))
        if status['status']=='STOPPED':
            manager.start(Path(CONFIG['launcher'])); status=manager.status(Path(CONFIG['launcher']))
        if not status['owned_instance'] or status['database_uuid']!=CONFIG['expected_database'] or status['origin']!=CONFIG['origin']:
            raise BridgeError('Your brain could not be verified. Close the conflicting app or use the recovery launcher.')
        code=manager.bootstrap(Path(CONFIG['launcher']))
        result=self.http('/v1/owner/session',{'code':code},retry=False)
        self.csrf=result['csrf_token']; self.expires=result['expires_at']; self.ready=True
        return {'origin':CONFIG['origin'],'cookie':next(c.value for c in self.jar if c.name=='second_brain_owner'),'expires_at':self.expires}
    def http(self,route,body=None,method=None,revision=None,key=None,retry=True,raw=False):
        if not route.startswith('/') or route.startswith('//'): raise BridgeError('Unavailable operation.')
        headers={'Origin':CONFIG['origin'],'Accept':'application/json'}
        if body is not None:
            headers.update({'Content-Type':'application/json','X-CSRF-Token':self.csrf,'Idempotency-Key':key or 'kokoro:'+str(uuid.uuid4())})
        if revision is not None: headers['If-Match']='"'+str(revision)+'"'
        request=Request(CONFIG['origin']+route,data=json.dumps(body).encode('utf-8') if body is not None else None,headers=headers,method=method or ('POST' if body is not None else 'GET'))
        try:
            with self.opener.open(request,timeout=90) as response:
                content=response.read(3*1024*1024+1)
                if len(content)>3*1024*1024: raise BridgeError('This view is too large. Choose a smaller selection.')
                return content.decode('utf-8') if raw else json.loads(content)
        except HTTPError as err:
            if err.code==401 and retry:
                self.authenticate(); return self.http(route,body,method,revision,key,retry=False,raw=raw)
            raise BridgeError({401:'Your session is unavailable. Reconnect to your brain.',403:'This action is not available for this session.',404:'That saved record is no longer available.',409:'This record changed. Refresh it before saving.',422:'Check the selected files or entered details.',429:'Your brain is busy. Please wait a moment and try again.',503:'This feature is currently unavailable.'}.get(err.code,'Your brain could not complete this action.')) from None
    def pages(self,route):
        items=[]; cursor=None; seen=set(); known=None
        for _ in range(100):
            selected=route+('&after='+cursor if cursor else '')+('&known_at='+known if known else '')
            r=self.http(selected); items.extend(r['items']); cursor=r.get('next_cursor'); known=r.get('known_at',known)
            if not cursor:return {'items':items,'truncated':False}
            if cursor in seen: raise BridgeError('The list could not be completed. Refresh your brain.')
            seen.add(cursor)
            time.sleep(.12)
        return {'items':items,'truncated':True}
    def rebuild(self,key):
        return self.http('/v1/index/rebuild',{'reason':'Refresh search after an owner-approved Kokoro change'},key=key+':index')
    def proposal_payload(self,selected):
        original=self.http('/ui/proposal/'+identity(selected),raw=True)
        match=re.search(r'<pre[^>]*>(.*?)</pre>',original,re.S)
        if not match:raise BridgeError('The complete suggestion could not be read.')
        return json.loads(html.unescape(match[1]))
    def confirm_inferred_proposal(self,selected,revision,payload):
        """Capture explicit owner confirmation before approving inferred context.

        The original citations keep their evidence kinds. A temporary import
        retains the exact reviewed text as a separate owner-entered source;
        the canonical write then includes all provenance in one transaction.
        Stable stage keys let an interrupted review resume without duplicates.
        Nothing calls this method until the owner presses Approve & share.
        """
        if revision!=1 or payload.get('project_id')!=CONFIG['project_id']:
            raise BridgeError('Refresh this suggestion before approving it.')
        pending=self.pages('/v1/owner-ui/proposals?project_id='+CONFIG['project_id'])['items']
        if not any(p['id']==selected and p['version']==revision and p['operation']=='create_memory' for p in pending):
            raise BridgeError('This suggestion already changed or was reviewed. Refresh Suggestions before deciding.')
        citations=payload['citations'];content=payload.get('content')
        if len(citations)>=100 or not isinstance(content,str) or not 0<len(content.encode('utf-8'))<=65536:
            raise BridgeError('This suggestion is too large to confirm here. Keep it pending for review.')
        key='kokoro:confirm:'+selected
        staged=self.http('/v1/imports',{'project_id':CONFIG['project_id'],'effective_from':payload['effective_from'],
            'files':[{'name':'Kokoro-owner-confirmation.md','text':content}],
            'reason':'Owner explicitly confirmed the complete text of suggestion '+selected+' in Kokoro'},key=key+':source')
        run=self.http('/v1/imports/'+identity(staged['import_id']))
        captured=run['proposals']
        if not captured:raise BridgeError('Your confirmation could not be prepared. The suggestion is still pending.')
        evidence=self.proposal_payload(captured[0]['id']).get('citations',[])
        if not evidence:raise BridgeError('Your confirmation has no retained source. The suggestion is still pending.')
        # The retained source contains the whole text. Do not mistake a parsed
        # import section for the extent of the owner's confirmation.
        source=evidence[0]
        confirmation={'source_id':source['source_id'],'locator_id':'kokoro-owner-confirmation','evidence_kind':'owner_entered',
            'location':{'path':'Kokoro-owner-confirmation.md','section':'Complete text explicitly confirmed by the owner'}}
        endorsed={**payload,'citations':[confirmation,*citations]}
        replacement=self.http('/v1/proposals',{'project_id':CONFIG['project_id'],'operation':'create_memory','memory':endorsed,
            'reason':'Owner-confirmed replacement of suggestion '+selected+'; inferred citations and uncertainty preserved'},key=key+':proposal')
        result=self.http('/v1/proposals/'+identity(replacement['proposal_id'])+'/review',{'decision':'approve',
            'reason':'Owner explicitly approved suggestion '+selected+' with their retained confirmation in Kokoro'},revision=1,key=key+':approve')
        result['owner_confirmation_recorded']=True;result['cleanup_complete']=True
        try:
            for candidate in captured:
                self.http('/v1/proposals/'+identity(candidate['id'])+'/review',{'decision':'reject',
                    'reason':'Source-capture helper only; the owner confirmed the original suggestion instead'},revision=1,key=key+':'+candidate['id'])
            # Close the original last so any incomplete cleanup remains retryable
            # through its original review button.
            self.http('/v1/proposals/'+selected+'/review',{'decision':'reject',
                'reason':'Replaced by the owner-confirmed approved version of this exact suggestion'},revision=revision,key=key+':original')
        except BridgeError:result['cleanup_complete']=False
        return result
    def operate(self,op,args):
        project=CONFIG['project_id']
        if op=='authenticate': return self.authenticate()
        if not self.ready: raise BridgeError('Connect to your brain first.')
        if op=='overview':
            state=self.http('/v1/owner-ui/state'); projects=self.http('/v1/projects')
            return {'state':state,'projects':projects['items'],'project_id':project,'home_label':'Shared Second Brain','owner':'benda'}
        if op=='notes':
            listed=self.pages('/v1/owner-ui/history?project_id='+project)
            listed['items']=[r for r in listed['items'] if r['status']=='active']
            return listed
        if op=='note': return self.http('/v1/memories/'+identity(args.get('id'))+'?max_chars=24000')
        if op=='source': return self.http('/v1/sources/'+identity(args.get('id'))+'?max_chars=12000')
        if op=='connections': return self.http('/v1/owner-ui/connections')
        if op=='backups': return self.http('/v1/owner-ui/backups')
        if op=='search':
            q=args.get('query','')
            if not isinstance(q,str) or not 1<=len(q.strip())<=1000:raise BridgeError('Enter a search phrase.')
            return self.http('/v1/search',{'project_ids':[project],'query':q.strip(),'retrieval':'KEYWORD','limit':50,'max_chars':24000})
        if op=='proposals': return self.pages('/v1/owner-ui/proposals?project_id='+project)
        if op=='proposal':
            return {'payload':self.proposal_payload(args.get('id'))}
        if op in ('save-note','edit-note'):
            title=args.get('title','').strip(); content=args.get('content','').strip()
            if not 1<=len(title)<=500 or not 1<=len(content)<=24000:raise BridgeError('Enter a title and a note of up to 24,000 characters.')
            key=args.get('key')
            if not isinstance(key,str) or not re.fullmatch(r'kokoro:[0-9a-f-]{36}',key):raise BridgeError('Reopen the note editor.')
            if op=='save-note':
                effective=args.get('effective_from') or self.note_times.setdefault(key,time.strftime('%Y-%m-%dT%H:%M:%S',time.gmtime())+'.000000Z')
                payload={'project_id':project,'title':title,'content':content,'type':'note','effective_from':effective,'reason':'Owner saved a new note in Kokoro'}
                result=self.http('/v1/memories',payload,key=key)
            else:
                if type(args.get('revision')) is not int:raise BridgeError('Refresh this note before editing.')
                result=self.http('/v1/memories/'+identity(args.get('id')),{'changes':{'title':title,'content':content},'reason':'Owner edited a note in Kokoro'},method='PATCH',revision=args['revision'],key=key)
            try:self.rebuild(key); result['search_ready']=True
            except BridgeError: result['search_ready']=False
            return result
        if op in ('import-preview','import-files'):
            files=args.get('files')
            if not isinstance(files,list) or not 1<=len(files)<=5:raise BridgeError('Choose up to five Markdown or text files.')
            if any(not isinstance(f,dict) or set(f)!= {'name','text'} or not re.fullmatch(r'[^/\\]{1,180}\.(?:md|txt)',f['name'],re.I) or not isinstance(f['text'],str) or not 0<len(f['text'].encode('utf-8'))<=65536 for f in files):raise BridgeError('Use Markdown or text files of up to 64 KB each.')
            if sum(len(f['text'].encode('utf-8')) for f in files)>320*1024:raise BridgeError('Choose a smaller set of files.')
            body={'project_id':project,'effective_from':args.get('effective_from'),'files':files,'reason':'Owner selected these files in Kokoro'}
            if op=='import-files':
                check=self.http('/v1/owner-ui/import-preview',body)
                if not args.get('manifest_sha256') or check['manifest_sha256']!=args['manifest_sha256']:raise BridgeError('The selection changed. Preview it again before adding.')
                return self.http('/v1/imports',body,key=args.get('key'))
            return self.http('/v1/owner-ui/import-preview',body)
        if op=='review-proposal':
            if args.get('decision') not in ('approve','reject') or type(args.get('revision')) is not int:raise BridgeError('Read the complete suggestion before deciding.')
            selected=identity(args.get('id'));key='kokoro:review:'+selected+':'+str(args['revision'])+':'+args['decision']
            payload=self.proposal_payload(selected) if args['decision']=='approve' else {}
            citations=payload.get('citations',[])
            inferred=bool(citations) and all(c.get('evidence_kind')=='inferred' for c in citations)
            if inferred and 'title' in payload and 'content' in payload and 'memory_id' not in payload:
                result=self.confirm_inferred_proposal(selected,args['revision'],payload)
            else:
                result=self.http('/v1/proposals/'+selected+'/review',{'decision':args['decision'],'reason':'Owner explicitly '+args['decision']+'d the complete suggestion in Kokoro'},revision=args['revision'],key=key)
            try:self.rebuild(key);result['search_ready']=True
            except BridgeError:result['search_ready']=False
            return result
        if op=='create-backup':
            r=self.http('/v1/owner-ui/backups',{'reason':'Owner requested a backup in Kokoro'},key=args.get('key'))
            b=r['result']; v=self.http('/v1/owner-ui/verify-backup',{'bundle_id':b['bundle_id'],'expected_manifest_sha256':b['manifest_sha256'],'reason':'Verify the backup created by Kokoro'})
            return {'created':r,'verification':v}
        raise BridgeError('This operation is not available.')

def main():
    brain=Brain()
    for line in sys.stdin:
        request_id=None
        try:
            if len(line)>800000: raise BridgeError('Choose a smaller request.')
            req=json.loads(line); request_id=req['id']; args=req.get('args',{})
            if not isinstance(args,dict):raise BridgeError('Invalid request.')
            result=brain.operate(req['op'],args)
            print(json.dumps({'id':request_id,'ok':True,'result':result},ensure_ascii=False),flush=True)
        except BridgeError as error:print(json.dumps({'id':request_id,'ok':False,'error':str(error)}),flush=True)
        except Exception:print(json.dumps({'id':request_id,'ok':False,'error':'Kokoro could not reach your brain. Keep benda signed in and try Reconnect.'}),flush=True)
if __name__=='__main__':main()
