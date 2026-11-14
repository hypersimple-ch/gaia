import os,json,asyncio,logging,sys
from pathlib import Path
from datetime import datetime,timezone
os.umask(0o077)
root=Path('/tmp/hyperdesk-google-live-probes')
store=root/'workspace-private-credentials'
store.mkdir(mode=0o700,exist_ok=True)
base=Path.home()/'.local/share/hyperdesk-qualification'
r=json.loads((base/'connectors-a.json').read_text())
c=json.loads((base/'google-tools.json').read_text())['web']
os.environ.update({'WORKSPACE_MCP_CREDENTIALS_DIR':str(store),'GOOGLE_OAUTH_CLIENT_ID':c['client_id'],'GOOGLE_OAUTH_CLIENT_SECRET':c['client_secret'],'MCP_ENABLE_OAUTH21':'false','WORKSPACE_MCP_STATELESS_MODE':'false','USER_GOOGLE_EMAIL':r['email'],'HOME':str(root/'workspace-empty-home')})
Path(os.environ['HOME']).mkdir(mode=0o700,exist_ok=True)
sys.path.insert(0,'/tmp/hyperdesk-wsm-current')
logging.disable(logging.CRITICAL)
from google.oauth2.credentials import Credentials
from auth.credential_store import LocalDirectoryCredentialStore
creds=Credentials(token=r['tokens']['access_token'],refresh_token=r['tokens']['refresh_token'],token_uri='https://oauth2.googleapis.com/token',client_id=c['client_id'],client_secret=c['client_secret'],scopes=r['scopes'],expiry=datetime.fromtimestamp(r['tokens']['expiry_date']/1000,timezone.utc).replace(tzinfo=None))
assert LocalDirectoryCredentialStore(str(store)).store_credential(r['email'],creds)
# Safety interlock: do not let a rejected minimal token launch any OAuth callback
# listener or request broader consent. No Google response/service is mocked.
import auth.oauth_callback_server as callback
callback.ensure_stdio_oauth_callback_available=lambda:(False,'PROBE_BLOCKED_UNAPPROVED_OAUTH_FLOW')
from core.server import server
import gdocs.docs_tools
from fastmcp import Client
from auth.scopes import has_required_scopes,DOCS_WRITE_SCOPE,DOCS_READONLY_SCOPE,DRIVE_READONLY_SCOPE
manifest=json.loads((root/'private-manifest.json').read_text())
doc=next(f['id'] for f in manifest['files'] if f['label']=='document' and not f.get('deleted'))
async def probe():
    out=[]
    async with Client(server) as client:
        for name,args in [('get_doc_content',{'user_google_email':r['email'],'document_id':doc}),('batch_update_doc',{'user_google_email':r['email'],'document_id':doc,'operations':[]})]:
            try:
                result=await client.call_tool(name,args)
                raw=str(result)
            except Exception as error:
                raw=str(error)
            if r['tokens']['access_token'] in raw:raise RuntimeError('Credential unexpectedly present in result; not logged')
            row={'step':'workspace-'+name,'transport':'pinned W1 actual FastMCP Client(server)','result':'PROBE_BLOCKED_UNAPPROVED_OAUTH_FLOW' if 'PROBE_BLOCKED_UNAPPROVED_OAUTH_FLOW' in raw else 'UNEXPECTED_RESULT_NOT_LOGGED','scopeGate':{'docsReadonly':has_required_scopes(r['scopes'],[DOCS_READONLY_SCOPE]),'docsWrite':has_required_scopes(r['scopes'],[DOCS_WRITE_SCOPE]),'driveReadonly':has_required_scopes(r['scopes'],[DRIVE_READONLY_SCOPE])},'safety':'Callback listener/auth flow blocked locally; no connector vendor edits, no broadened scope, no Google success claimed'}
            out.append(row)
            print(json.dumps(row))
    with (root/'workspace-scope-evidence.json').open('w') as f:json.dump(out,f,indent=2)
asyncio.run(probe())
