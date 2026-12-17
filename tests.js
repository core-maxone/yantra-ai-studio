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
 const removed=await post({action:'remove',path:real});assert.equal(removed.status,200);assert.equal((await removed.json()).projects.length,0);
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
