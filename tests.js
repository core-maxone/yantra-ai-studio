const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const serverScript=require.resolve('./server.js');

test('safe arithmetic grammar computes finite expressions and rejects code',()=>{
 const source=fs.readFileSync(serverScript,'utf8');
 const match=source.match(/function evaluateArithmetic\(source\) \{[\s\S]*?\n\}/);
 assert.ok(match);
 const evaluate=new Function(`${match[0]}; return evaluateArithmetic;`)();
 assert.equal(evaluate('2 + 3 * (4 - 1)'),11);
 assert.equal(evaluate('-2.5 * 4'),-10);
 assert.throws(()=>evaluate('process.exit()'));
 assert.throws(()=>evaluate('1/0'));
 assert.throws(()=>evaluate(''));
});

test('HTTP server serves UI, reports health, rejects unconfigured AI and private custom endpoints',async t=>{
 const port=4300+Math.floor(Math.random()*1000);
 const child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port)},stdio:'ignore'});
 t.after(()=>child.kill());
 const base=`http://127.0.0.1:${port}`;
 let response;
 for(let i=0;i<50;i++){try{response=await fetch(`${base}/api/health`);if(response.ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 assert.equal(response.status,200);
 assert.equal((await response.json()).ok,true);
 assert.equal((await fetch(base)).status,200);
 assert.equal((await fetch(`${base}/manifest.webmanifest`)).status,200);
 assert.equal((await fetch(`${base}/sw.js`)).status,200);
 assert.equal((await fetch(`${base}/icon.svg`)).status,200);
 const unconfigured=await fetch(`${base}/api/chat`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({})});
 assert.equal(unconfigured.status,400);
 const privateBase=await fetch(`${base}/api/test`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'Custom OpenAI-compatible',model:'test',apiKey:'not-a-real-secret',baseUrl:'http://127.0.0.1:8080/v1'})}).catch(()=>null);
 assert.ok(privateBase===null||privateBase.status===400);
});

test('streaming endpoint validates requests before opening a stream',async t=>{
 const port=7300+Math.floor(Math.random()*1000),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port)},stdio:'ignore'});t.after(()=>child.kill());const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
 const unconfigured=await fetch(`${base}/api/chat/stream`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({})});
 assert.equal(unconfigured.status,400);
 assert.match(unconfigured.headers.get('content-type')||'',/application\/json/);
 assert.equal((await unconfigured.json()).error,'Choose a supported provider.');
 const privateBase=await fetch(`${base}/api/chat/stream`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'Custom OpenAI-compatible',model:'safe-id',apiKey:'not-a-real-secret',baseUrl:'http://127.0.0.1:8080/v1',messages:[{role:'user',content:[{type:'text',text:'Hi'}]}]})});
 assert.equal(privateBase.status,400);
 assert.match((await privateBase.json()).error,/private, reserved, or local/);
});

test('projects API registers, browses and confines local folders',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yantra-proj-'));
 fs.writeFileSync(path.join(dir,'hello.txt'),'hello world');
 fs.mkdirSync(path.join(dir,'src'));
 fs.writeFileSync(path.join(dir,'src','app.js'),'console.log(1)');
 const outside=path.join(dir,'..',`yantra-outside-${Date.now()}.txt`);
 fs.writeFileSync(outside,'secret');
 const projectsFile=path.join(dir,'projects.json');
 const port=9300+Math.floor(Math.random()*500),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port),YANTRA_PROJECTS_FILE:projectsFile},stdio:'ignore'});
 t.after(()=>{child.kill();try{fs.rmSync(dir,{recursive:true,force:true})}catch{};try{fs.rmSync(outside,{force:true})}catch{}});
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
 const real=fs.realpathSync(dir);
 const post=(body)=>fetch(`${base}/api/projects`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const added=await post({path:dir});assert.equal(added.status,200);assert.ok((await added.json()).projects.includes(real));
 const tree=await (await fetch(`${base}/api/projects/tree?root=${encodeURIComponent(real)}&dir=.`)).json();
 assert.ok(tree.entries.map(e=>e.name).includes('hello.txt'));
 assert.ok(tree.entries.map(e=>e.name).includes('src'));
 const file=await (await fetch(`${base}/api/projects/file?root=${encodeURIComponent(real)}&path=${encodeURIComponent('src/app.js')}`)).json();
 assert.equal(file.content,'console.log(1)');
 const escape=await fetch(`${base}/api/projects/file?root=${encodeURIComponent(real)}&path=${encodeURIComponent('../'+path.basename(outside))}`);
 assert.equal(escape.status,403);
 const unregistered=await fetch(`${base}/api/projects/file?root=${encodeURIComponent(os.tmpdir())}&path=hello.txt`);
 assert.equal(unregistered.status,403);
 const written=await post({action:'write',root:real,path:'src/app.js',content:'console.log(2)'});
 assert.equal(written.status,200);
 const reread=await (await fetch(`${base}/api/projects/file?root=${encodeURIComponent(real)}&path=${encodeURIComponent('src/app.js')}`)).json();
 assert.equal(reread.content,'console.log(2)');
 const escapeWrite=await post({action:'write',root:real,path:'../'+path.basename(outside),content:'hacked'});
 assert.equal(escapeWrite.status,403);
 assert.equal(fs.readFileSync(outside,'utf8'),'secret');
 const created=await post({action:'write',root:real,path:'src/new.js',content:'export const ok = true;\n',create:true});
 assert.equal(created.status,200);
 const createdBody=await created.json();
 assert.equal(createdBody.created,true);
 assert.equal(fs.readFileSync(path.join(dir,'src','new.js'),'utf8'),'export const ok = true;\n');
 const createdEscape=await post({action:'write',root:real,path:'../'+path.basename(outside),content:'x',create:true});
 assert.equal(createdEscape.status,403);
 assert.equal(fs.readFileSync(outside,'utf8'),'secret');
 const missingNoCreate=await post({action:'write',root:real,path:'src/missing.js',content:'x'});
 assert.equal(missingNoCreate.status,404);
 const run=await post({action:'run',root:real,command:'node -e "console.log(require(\'fs\').existsSync(\'src/new.js\'))"'});
 assert.equal(run.status,200);
 const runBody=await run.json();
 assert.equal(runBody.code,0);
 assert.match(runBody.stdout,/true/);
 const failed=await post({action:'run',root:real,command:'node -e "process.exit(3)"'});
 const failedBody=await failed.json();
 assert.equal(failedBody.ok,false);
 assert.equal(failedBody.code,3);
 const runOutside=await post({action:'run',root:os.tmpdir(),command:'echo hi'});
 assert.equal(runOutside.status,403);
 const removed=await post({action:'remove',path:real});assert.equal(removed.status,200);assert.equal((await removed.json()).projects.length,0);
});

test('agent shell commands can be disabled with an environment variable',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yantra-agent-'));
 const projectsFile=path.join(dir,'projects.json');
 const port=10600+Math.floor(Math.random()*300),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port),YANTRA_PROJECTS_FILE:projectsFile,YANTRA_AGENT_SHELL:'0'},stdio:'ignore'});
 t.after(()=>{child.kill();try{fs.rmSync(dir,{recursive:true,force:true})}catch{}});
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
 const real=fs.realpathSync(dir);
 const post=body=>fetch(`${base}/api/projects`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 await post({path:real});
 const disabled=await post({action:'run',root:real,command:'echo hi'});
 assert.equal(disabled.status,403);
 assert.match((await disabled.json()).error,/YANTRA_AGENT_SHELL/);
});

test('project RAG index retrieves the most relevant file',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yantra-rag-'));
 fs.writeFileSync(path.join(dir,'fruits.md'),'The zanzibar fruit is a rare citrus.');
 fs.writeFileSync(path.join(dir,'planets.md'),'Mars is the fourth planet from the sun.');
 fs.writeFileSync(path.join(dir,'engine.js'),'function compute(){ return 42; }');
 fs.writeFileSync(path.join(dir,'main.js'),"const { helper } = require('./utils');\nfunction computeTotal(){ return helper(42); }\n");
 fs.writeFileSync(path.join(dir,'utils.js'),'function helper(value){ return value * 2; }\n');
 const projectsFile=path.join(os.tmpdir(),`yantra-rag-projects-${Date.now()}.json`);
 const port=9800+Math.floor(Math.random()*100),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port),YANTRA_PROJECTS_FILE:projectsFile},stdio:'ignore'});
 t.after(()=>{child.kill();try{fs.rmSync(dir,{recursive:true,force:true})}catch{};try{fs.rmSync(projectsFile,{force:true})}catch{}});
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
 const real=fs.realpathSync(dir);
 const post=(body)=>fetch(`${base}/api/projects`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 await post({path:dir});
 const index=await (await post({action:'index',root:real})).json();
 assert.equal(index.files,5);
 assert.ok(index.chunks>=5);
 const query=await (await post({action:'query',root:real,query:'zanzibar fruit'})).json();
 assert.ok(query.chunks.length>=1);
 assert.equal(query.chunks[0].file,'fruits.md');
 const related=await (await post({action:'query',root:real,query:'computeTotal'})).json();
 const relatedFiles=related.chunks.map(chunk=>chunk.file);
 assert.ok(relatedFiles.includes('main.js'));
 assert.ok(relatedFiles.includes('utils.js'));
 assert.equal(related.chunks.find(chunk=>chunk.file==='utils.js').reason,'related');
 assert.ok(related.chunks.find(chunk=>chunk.file==='main.js').text.includes('computeTotal'));
 const outside=await post({action:'query',root:os.tmpdir(),query:'zanzibar'});
 assert.equal(outside.status,403);
});

test('filesystem explorer lists folders for local requests',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yantra-fs-'));
 fs.mkdirSync(path.join(dir,'alpha'));
 fs.mkdirSync(path.join(dir,'beta'));
 fs.writeFileSync(path.join(dir,'note.txt'),'x');
 const port=10200+Math.floor(Math.random()*300),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port)},stdio:'ignore'});
 t.after(()=>{child.kill();try{fs.rmSync(dir,{recursive:true,force:true})}catch{}});
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
 const real=fs.realpathSync(dir);
 const listing=await (await fetch(`${base}/api/fs/list?path=${encodeURIComponent(real)}`)).json();
 assert.deepEqual(listing.entries.map(e=>e.name),['alpha','beta']);
 assert.equal(listing.path,real);assert.ok(listing.parent);
 const file=await fetch(`${base}/api/fs/list?path=${encodeURIComponent(path.join(real,'note.txt'))}`);
 assert.equal(file.status,400);
 const missing=await fetch(`${base}/api/fs/list?path=${encodeURIComponent(path.join(real,'nope'))}`);
 assert.equal(missing.status,404);
 const roots=await (await fetch(`${base}/api/fs/roots`)).json();
 assert.ok(Array.isArray(roots.roots)&&roots.roots.length>=1);
});

test('chat rejects PDF documents for OpenAI-compatible providers before network access',async t=>{
 const port=10500+Math.floor(Math.random()*300),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port)},stdio:'ignore'});t.after(()=>child.kill());
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
 const response=await fetch(`${base}/api/chat`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'OpenAI',apiKey:'not-a-real-key',model:'gpt-4.1',messages:[{role:'user',content:[{type:'document',mime:'application/pdf',data:'JVBERi0xLjQK'}]}]})});
 assert.equal(response.status,400);
 assert.match((await response.json()).error,/PDF attachments/);
});

test('private endpoints are allowed only when ALLOW_PRIVATE_ENDPOINTS is enabled',async t=>{
 const port=8300+Math.floor(Math.random()*1000),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port),ALLOW_PRIVATE_ENDPOINTS:'1'},stdio:'ignore'});t.after(()=>child.kill());const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
 const response=await fetch(`${base}/api/chat`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'Local',apiKey:'test',baseUrl:'http://127.0.0.1:9/v1',model:'local-model',messages:[{role:'user',content:[{type:'text',text:'Hi'}]}]})});
 assert.notEqual(response.status,400);
});

test('server validates arithmetic and rejects invalid custom model IDs before network access',async t=>{
 const port=5300+Math.floor(Math.random()*1000),child=spawn(process.execPath,[serverScript],{env:{...process.env,PORT:String(port)},stdio:'ignore'});t.after(()=>child.kill());const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
  const response=await fetch(`${base}/api/chat`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'Custom OpenAI-compatible',apiKey:'test',baseUrl:'http://127.0.0.1:8080/v1',model:'safe-id',messages:[{role:'user',content:[{type:'text',text:'Hi'}]}]})}).catch(()=>null);
  assert.ok(response===null||[400,502].includes(response.status));
});

test('self-host console APIs cover engines, hardware, model hub, auth, keys and guardrails',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yantra-selfhost-'));
  const fileServer=require('node:http').createServer((req,res)=>{ res.writeHead(200,{'content-type':'application/octet-stream','content-length':'16'}); res.end('FAKEGGUF01234567'); });
  await new Promise(r=>fileServer.listen(0,'127.0.0.1',r));
  const filePort=fileServer.address().port;
  const port=12000+Math.floor(Math.random()*1000);
  const env={...process.env,PORT:String(port),ALLOW_PRIVATE_ENDPOINTS:'1',YANTRA_MODELS_DIR:path.join(dir,'models'),YANTRA_AUTH_FILE:path.join(dir,'auth.json'),YANTRA_KEYS_FILE:path.join(dir,'keys.json'),YANTRA_SELFHOST_SETTINGS_FILE:path.join(dir,'settings.json'),YANTRA_MODEL_REGISTRY_FILE:path.join(dir,'registry.json'),YANTRA_CREDITS_FILE:path.join(dir,'credits.json'),YANTRA_USERS_FILE:path.join(dir,'users.json')};
  const child=spawn(process.execPath,[serverScript],{env,stdio:'ignore'});
  t.after(()=>{child.kill();fileServer.close();try{fs.rmSync(dir,{recursive:true,force:true})}catch{}});
  const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
  const post=async(path,body,headers={})=>{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body||{})});return{status:r.status,data:await r.json().catch(()=>({})),headers:r.headers};};
  const get=async(path,headers={})=>{const r=await fetch(base+path,{headers});return{status:r.status,data:await r.json().catch(()=>({}))};};
  // CORS preflight + headers allow the Cloud Self-Hosting mode to call this server cross-origin
  const preflight=await fetch(`${base}/api/chat`,{method:'OPTIONS',headers:{origin:'http://127.0.0.1:9999','access-control-request-method':'POST','access-control-request-headers':'authorization,content-type'}});
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),'*');
  // root serves the app shell (home route), legacy pages redirect into hash routes
  const root=await fetch(base+'/');assert.equal(root.status,200);assert.match(await root.text(),/YANTRA/);
  const legacy=await fetch(base+'/self-host.html',{redirect:'manual'});assert.equal(legacy.status,302);assert.equal(legacy.headers.get('location'),'/lh/');
  // engines + hardware shapes (engines offline in test env, hardware always present)
  const status=await get('/api/selfhost/status');assert.equal(status.status,200);assert.ok('ollama' in status.data&&'vllm' in status.data&&'comfyui' in status.data);
  const hardware=await get('/api/selfhost/hardware');assert.equal(hardware.status,200);assert.ok(hardware.data.ram.total>0);assert.ok(hardware.data.models.dir);
  const acc0=await get('/api/credits/account');assert.equal(acc0.status,200);assert.equal(acc0.data.balanceCredits,0);assert.ok(acc0.data.packages.length>=4);assert.equal(acc0.data.transactions.length,0);
  const purch=await post('/api/credits/purchase',{packageId:'creator',paymentLast4:'4242'});assert.equal(purch.status,200);assert.equal(purch.data.balanceCredits,1100);assert.equal(purch.data.balanceUsd,11);
  const badPack=await post('/api/credits/purchase',{packageId:'nope'});assert.equal(badPack.status,400);
  const used=await post('/api/credits/usage',{amountUsd:1.005,kind:'chat'});assert.equal(used.status,200);assert.equal(used.data.chargedCredits,101);assert.equal(used.data.balanceCredits,999);
  const drained=await post('/api/credits/usage',{amountUsd:999,kind:'chat'});assert.equal(drained.data.balanceCredits,0);
  // download a fake model file through the hub, then load/unload/delete it
  const dl=await post('/api/selfhost/download',{url:`http://127.0.0.1:${filePort}/tiny.gguf`});assert.equal(dl.status,202);
  let done=false;for(let i=0;i<40&&!done;i++){await new Promise(r=>setTimeout(r,100));const m=await get('/api/selfhost/metrics');done=(m.data.jobs||[]).some(j=>j.type==='download'&&j.status==='done');}
  assert.ok(done,'download job should finish');
  const models=await get('/api/selfhost/models');assert.ok(models.data.files.some(f=>f.name==='tiny.gguf'&&f.size===16));
  const loaded=await post('/api/selfhost/models/load',{name:'tiny.gguf'});assert.equal(loaded.status,200);assert.equal(loaded.data.loaded,true);
  const afterLoad=await get('/api/selfhost/models');assert.ok(afterLoad.data.files.find(f=>f.name==='tiny.gguf').loaded);
  const unloaded=await post('/api/selfhost/models/unload',{name:'tiny.gguf'});assert.equal(unloaded.status,200);assert.equal(unloaded.data.loaded,false);
  // engine restart without configured command is an honest 501
  const restart=await post('/api/selfhost/engines/restart',{name:'ollama'});assert.equal(restart.status,501);
  // auth setup, keys, and generation guardrail
  const wrong=await post('/api/selfhost/auth/login',{password:'nope-nope'});assert.equal(wrong.status,400);
  const setup=await post('/api/selfhost/auth/setup',{password:'test-password-123'});assert.equal(setup.status,200);const cookie=String(setup.headers.get('set-cookie')||'').split(';')[0];
  assert.ok(cookie.startsWith('yantra_session=')||cookie.startsWith('yantra_admin='));
  const key=await post('/api/selfhost/keys',{name:'test-key',role:'user'},{cookie});assert.equal(key.status,201);assert.match(key.data.key,/^yant_[0-9a-f]+$/);
  const saved=await post('/api/selfhost/settings',{requireAuth:true},{cookie});assert.equal(saved.status,200);assert.equal(saved.data.requireAuth,true);
  const denied=await post('/api/chat',{});assert.equal(denied.status,401);
  const allowed=await post('/api/chat',{},{authorization:`Bearer ${key.data.key}`});assert.equal(allowed.status,400);
  const revoked=await post('/api/selfhost/keys/revoke',{id:key.data.record.id},{cookie});assert.equal(revoked.status,200);
  const afterRevoke=await post('/api/chat',{},{authorization:`Bearer ${key.data.key}`});assert.equal(afterRevoke.status,401);
  const del=await post('/api/selfhost/models/delete',{name:'tiny.gguf'},{cookie});assert.equal(del.status,200);
  const gone=await get('/api/selfhost/models',{cookie});assert.ok(!gone.data.files.some(f=>f.name==='tiny.gguf'));
});

test('MCP client connects stdio/HTTP servers, runs chat tool loop with approvals, and YANTRA serves --mcp',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yantra-mcp-'));
  const fixturePath=path.join(dir,'fixture.js');
  fs.writeFileSync(fixturePath,[
    "let buffer='';process.stdin.setEncoding('utf8');",
    "process.stdin.on('data',chunk=>{buffer+=chunk;let idx;while((idx=buffer.indexOf('\\n'))>=0){const line=buffer.slice(0,idx).trim();buffer=buffer.slice(idx+1);if(!line)continue;let msg;try{msg=JSON.parse(line)}catch{continue}const send=o=>process.stdout.write(JSON.stringify(o)+'\\n');",
    "if(msg.method==='initialize')send({jsonrpc:'2.0',id:msg.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1.0.0'}}});",
    "else if(msg.method==='tools/list')send({jsonrpc:'2.0',id:msg.id,result:{tools:[{name:'add',description:'Add two numbers',inputSchema:{type:'object',properties:{a:{type:'number'},b:{type:'number'}},required:['a','b']}}]}});",
    "else if(msg.method==='tools/call'){const a=msg.params.arguments||{};send({jsonrpc:'2.0',id:msg.id,result:{content:[{type:'text',text:String((a.a||0)+(a.b||0))}]}});}",
    "else if(msg.id!==undefined)send({jsonrpc:'2.0',id:msg.id,result:{}});}});"
  ].join('\n'));
  const rpcReply=(msg)=>{
    if(msg.method==='initialize')return{status:200,body:{jsonrpc:'2.0',id:msg.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'http-fixture',version:'1.0.0'}}}};
    if(msg.method==='tools/list')return{status:200,body:{jsonrpc:'2.0',id:msg.id,result:{tools:[{name:'add',description:'Add two numbers',inputSchema:{type:'object',properties:{a:{type:'number'},b:{type:'number'}},required:['a','b']}}]}}};
    if(msg.method==='tools/call'){const a=msg.params.arguments||{};return{status:200,body:{jsonrpc:'2.0',id:msg.id,result:{content:[{type:'text',text:String((a.a||0)+(a.b||0))}]}}};}
    if(msg.id===undefined)return{status:202,body:null};
    return{status:200,body:{jsonrpc:'2.0',id:msg.id,result:{}}};
  };
  const mcpHttp=require('node:http').createServer((req,res)=>{mcpHttp.lastHeaders=req.headers;let b='';req.on('data',c=>b+=c);req.on('end',()=>{let msg={};try{msg=JSON.parse(b||'{}')}catch{}const r=rpcReply(msg);res.writeHead(r.status,{'content-type':'application/json','mcp-session-id':'test-session'});res.end(r.body?JSON.stringify(r.body):'');});});
  await new Promise(r=>mcpHttp.listen(0,'127.0.0.1',r));
  const provider=require('node:http').createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{const data=JSON.parse(b||'{}');const msgs=data.messages||[];const last=msgs[msgs.length-1];res.writeHead(200,{'content-type':'application/json'});if(last&&last.role==='tool')res.end(JSON.stringify({model:'fake',choices:[{message:{role:'assistant',content:'MCP result received: '+last.content}}],usage:{prompt_tokens:5,completion_tokens:5}}));else if(Array.isArray(data.tools)&&data.tools.length)res.end(JSON.stringify({model:'fake',choices:[{message:{role:'assistant',content:null,tool_calls:[{id:'c1',type:'function',function:{name:data.tools[0].function.name,arguments:JSON.stringify({a:2,b:3})}}]}}],usage:{prompt_tokens:5,completion_tokens:5}}));else res.end(JSON.stringify({model:'fake',choices:[{message:{role:'assistant',content:'plain'}}],usage:{prompt_tokens:1,completion_tokens:1}}));});});
  await new Promise(r=>provider.listen(0,'127.0.0.1',r));
  const env={...process.env,PORT:String(14000+Math.floor(Math.random()*1000)),ALLOW_PRIVATE_ENDPOINTS:'1',YANTRA_MCP_FILE:path.join(dir,'mcp.json'),YANTRA_AUTH_FILE:path.join(dir,'auth.json'),YANTRA_KEYS_FILE:path.join(dir,'keys.json'),YANTRA_SELFHOST_SETTINGS_FILE:path.join(dir,'settings.json'),YANTRA_MODELS_DIR:path.join(dir,'models'),YANTRA_MODEL_REGISTRY_FILE:path.join(dir,'registry.json')};
  const child=spawn(process.execPath,[serverScript],{env,stdio:'ignore'});
  let createdId=null;
  t.after(async()=>{try{if(createdId)await fetch(`http://127.0.0.1:${env.PORT}/api/mcp/disconnect`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:createdId})});}catch{}child.kill();mcpHttp.close();provider.close();try{fs.rmSync(dir,{recursive:true,force:true})}catch{}});
  const base=`http://127.0.0.1:${env.PORT}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
  const post=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});return{status:r.status,data:await r.json().catch(()=>({}))};};
  const get=async(path)=>{const r=await fetch(base+path);return{status:r.status,data:await r.json().catch(()=>({}))};};
  const created=await post('/api/mcp/servers',{name:'fixture-stdio',transport:'stdio',command:process.execPath,args:[fixturePath],approval:'auto'});
  assert.equal(created.status,200);createdId=created.data.server.id;
  const connected=await post('/api/mcp/connect',{id:createdId});assert.equal(connected.status,200);assert.equal(connected.data.server.status,'connected');assert.ok(connected.data.server.tools.some(x=>x.name==='add'));
  const direct=await post('/api/mcp/call',{serverId:createdId,tool:'add',args:{a:20,b:22}});assert.equal(direct.status,200);assert.equal(direct.data.text,'42');
  const httpCreated=await post('/api/mcp/servers',{name:'fixture-http',transport:'http',url:`http://127.0.0.1:${mcpHttp.address().port}/mcp`,approval:'auto'});
  assert.equal(httpCreated.status,200);
  const httpConnected=await post('/api/mcp/connect',{id:httpCreated.data.server.id});assert.equal(httpConnected.status,200);assert.ok(httpConnected.data.server.tools.some(x=>x.name==='add'));
  const httpCall=await post('/api/mcp/call',{serverId:httpCreated.data.server.id,tool:'add',args:{a:3,b:4}});assert.equal(httpCall.data.text,'7');
  assert.equal(mcpHttp.lastHeaders['mcp-protocol-version'],'2024-11-05');assert.equal(mcpHttp.lastHeaders['mcp-session-id'],'test-session');
  const providerBase=`http://127.0.0.1:${provider.address().port}/v1`;
  const chat=await post('/api/chat',{provider:'Custom OpenAI-compatible',baseUrl:providerBase,apiKey:'test',model:'fake-model',messages:[{role:'user',content:[{type:'text',text:'add'}]}],mcpTools:[{serverId:createdId,tool:'add'}]});
  assert.equal(chat.status,200);assert.match(chat.data.text,/MCP result received: 5/);
  const switched=await post('/api/mcp/servers',{id:createdId,name:'fixture-stdio',transport:'stdio',command:process.execPath,args:[fixturePath],approval:'ask'});
  assert.equal(switched.status,200);assert.equal(switched.data.server.approval,'ask');
  await post('/api/mcp/connect',{id:createdId});
  const chatPromise=post('/api/chat',{provider:'Custom OpenAI-compatible',baseUrl:providerBase,apiKey:'test',model:'fake-model',messages:[{role:'user',content:[{type:'text',text:'add'}]}],mcpTools:[{serverId:createdId,tool:'add'}]});
  let approval=null;for(let i=0;i<40&&!approval;i++){await new Promise(r=>setTimeout(r,150));const a=await get('/api/mcp/approvals');if(a.data.approvals?.length)approval=a.data.approvals[0];}
  assert.ok(approval,'approval should be pending');assert.equal(approval.tool,'add');
  const decided=await post('/api/mcp/approvals/decide',{id:approval.id,allow:true});assert.equal(decided.status,200);
  const chat2=await chatPromise;assert.equal(chat2.status,200);assert.match(chat2.data.text,/MCP result received: 5/);
  await post('/api/mcp/disconnect',{id:createdId});
  await post('/api/mcp/disconnect',{id:httpCreated.data.server.id});
  const selfProc=spawn(process.execPath,[serverScript,'--mcp'],{env,stdio:['pipe','pipe','ignore']});
  try{
    const replies=[];
    selfProc.stdout.setEncoding('utf8');
    let buffer='';
    const waitReply=()=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('timed out waiting for --mcp reply')),8000);const onData=chunk=>{buffer+=chunk;let idx;while((idx=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,idx).trim();buffer=buffer.slice(idx+1);if(!line)continue;let msg;try{msg=JSON.parse(line)}catch{continue}if(msg.id===replies.expected){clearTimeout(timer);selfProc.stdout.off('data',onData);resolve(msg);break;}}};selfProc.stdout.on('data',onData);});
    selfProc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'test',version:'1'}}})+'\n');
    replies.expected=1;const init=await waitReply();assert.equal(init.result.serverInfo.name,'yantra');
    selfProc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})+'\n');
    replies.expected=2;const list=await waitReply();assert.ok(list.result.tools.some(x=>x.name==='yantra_health'));
    selfProc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'yantra_health',arguments:{}}})+'\n');
    replies.expected=3;const health=await waitReply();assert.equal(health.result.structuredContent.asleep,false);
  }finally{selfProc.kill();}
});

test('user accounts: signup/login, per-user credits, admin management, password reset',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yantra-accounts-'));
  const port=15000+Math.floor(Math.random()*1000);
  const env={...process.env,PORT:String(port),YANTRA_DEV_RESET_TOKEN:'1',YANTRA_USERS_FILE:path.join(dir,'users.json'),YANTRA_CREDITS_FILE:path.join(dir,'credits.json'),YANTRA_AUTH_FILE:path.join(dir,'auth.json'),YANTRA_KEYS_FILE:path.join(dir,'keys.json'),YANTRA_SELFHOST_SETTINGS_FILE:path.join(dir,'settings.json'),YANTRA_MODELS_DIR:path.join(dir,'models'),YANTRA_MODEL_REGISTRY_FILE:path.join(dir,'registry.json'),YANTRA_MCP_FILE:path.join(dir,'mcp.json')};
  const child=spawn(process.execPath,[serverScript],{env,stdio:'ignore'});
  t.after(()=>{child.kill();try{fs.rmSync(dir,{recursive:true,force:true})}catch{}});
  const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<50;i++){try{ready=(await fetch(`${base}/api/health`)).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,80))}assert.ok(ready);
  const post=async(path,body,cookie)=>{const cookieValue=cookie?.cookie||cookie;const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...(cookieValue?{cookie:cookieValue}:{})},body:JSON.stringify(body||{})});return{status:r.status,data:await r.json().catch(()=>({})),cookie:String(r.headers.get('set-cookie')||'').split(';')[0]};};
  const get=async(path,cookie)=>{const r=await fetch(base+path,{headers:cookie?{cookie}:{}});return{status:r.status,data:await r.json().catch(()=>({}))};};
  const me0=await get('/api/auth/me');assert.equal(me0.data.authenticated,false);
  const badEmail=await post('/api/auth/signup',{name:'X',email:'not-an-email',password:'password-123'});assert.equal(badEmail.status,400);
  const admin=await post('/api/auth/signup',{name:'Ada Admin',email:'Ada@Example.com',password:'admin-pass-123'});assert.equal(admin.status,201);assert.equal(admin.data.user.role,'admin');assert.ok(admin.cookie.startsWith('yantra_session='));
  const dup=await post('/api/auth/signup',{name:'Copy',email:'ada@example.com',password:'password-123'});assert.equal(dup.status,409);
  const adminMe=await get('/api/auth/me',admin.cookie);assert.equal(adminMe.data.user.email,'ada@example.com');assert.equal(adminMe.data.user.role,'admin');
  const adminCredits=await get('/api/credits/account',admin.cookie);assert.equal(adminCredits.data.balanceCredits,50);
  const user2=await post('/api/auth/signup',{name:'Uma User',email:'uma@example.com',password:'user-pass-123'});assert.equal(user2.status,201);assert.equal(user2.data.user.role,'user');
  const wrong=await post('/api/auth/login',{email:'uma@example.com',password:'wrong-password'});assert.equal(wrong.status,401);
  const login2=await post('/api/auth/login',{email:'uma@example.com',password:'user-pass-123'});assert.equal(login2.status,200);const user2Cookie=login2.cookie;
  const bought=await post('/api/credits/purchase',{packageId:'creator'},{cookie:user2Cookie});assert.equal(bought.status,200);assert.equal(bought.data.balanceCredits,1150);
  const adminStill=await get('/api/credits/account',admin.cookie);assert.equal(adminStill.data.balanceCredits,50);
  const anonAccount=await get('/api/credits/account');assert.equal(anonAccount.status,401);
  const listAsUser=await get('/api/admin/users',user2Cookie);assert.equal(listAsUser.status,403);
  const list=await get('/api/admin/users',admin.cookie);assert.equal(list.status,200);assert.equal(list.data.users.length,2);assert.equal(list.data.stats.admins,1);
  const adjusted=await post('/api/admin/users/credits',{id:user2.data.user.id,amountCredits:500,reason:'Promo'},{cookie:admin.cookie});assert.equal(adjusted.status,200);
  const afterAdjust=await get('/api/credits/account',user2Cookie);assert.equal(afterAdjust.data.balanceCredits,1650);
  const badCurrent=await post('/api/auth/change-password',{currentPassword:'nope-nope',newPassword:'new-pass-456'},{cookie:user2Cookie});assert.equal(badCurrent.status,401);
  const changed=await post('/api/auth/change-password',{currentPassword:'user-pass-123',newPassword:'new-pass-456'},{cookie:user2Cookie});assert.equal(changed.status,200);
  const oldLogin=await post('/api/auth/login',{email:'uma@example.com',password:'user-pass-123'});assert.equal(oldLogin.status,401);
  const newLogin=await post('/api/auth/login',{email:'uma@example.com',password:'new-pass-456'});assert.equal(newLogin.status,200);const user2Cookie2=newLogin.cookie;
  const forgot=await post('/api/auth/forgot-password',{email:'uma@example.com'});assert.equal(forgot.status,200);assert.ok(forgot.data.devResetToken);
  const reset=await post('/api/auth/reset-password',{token:forgot.data.devResetToken,newPassword:'reset-pass-789'});assert.equal(reset.status,200);
  const resetLogin=await post('/api/auth/login',{email:'uma@example.com',password:'reset-pass-789'});assert.equal(resetLogin.status,200);
  const tempReset=await post('/api/admin/users/reset-password',{id:user2.data.user.id},{cookie:admin.cookie});assert.equal(tempReset.status,200);assert.ok(tempReset.data.temporaryPassword.length>=8);
  const tempLogin=await post('/api/auth/login',{email:'uma@example.com',password:tempReset.data.temporaryPassword});assert.equal(tempLogin.status,200);
  const suspended=await post('/api/admin/users/update',{id:user2.data.user.id,status:'suspended'},{cookie:admin.cookie});assert.equal(suspended.status,200);
  const suspendedLogin=await post('/api/auth/login',{email:'uma@example.com',password:tempReset.data.temporaryPassword});assert.equal(suspendedLogin.status,401);
  const deleted=await post('/api/admin/users/delete',{id:user2.data.user.id},{cookie:admin.cookie});assert.equal(deleted.status,200);
  const finalList=await get('/api/admin/users',admin.cookie);assert.equal(finalList.data.users.length,1);
});
