import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, access, realpath } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';

const base = new URL('../dist/resistor-network/',import.meta.url);
const files = {'index.html':'text/html; charset=utf-8','style.css':'text/css; charset=utf-8','model.mjs':'text/javascript; charset=utf-8','main.mjs':'text/javascript; charset=utf-8'};
const server = createServer(async (req,res)=>{
  const name = req.url === '/resistor-network/' ? 'index.html' : req.url.match(/^\/resistor-network\/([a-z]+\.(mjs|css))$/)?.[1];
  if (!name || !Object.hasOwn(files,name)) {res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':files[name]}).end(await readFile(new URL(name,base)));
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const bin = process.env.RES_BROWSER_BIN || join(process.env.LOCALAPPDATA || '', 'ms-playwright','chromium_headless_shell-1228','chrome-headless-shell-win64','chrome-headless-shell.exe');
await access(bin);
const profileBase = await realpath(tmpdir());
const profilePrefix = 'xpotato-resistor-chromium-';
const profile = await mkdtemp(join(profileBase,profilePrefix));
const browser = spawn(bin,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions',
  '--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server',
  '--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{
  windowsHide:true,stdio:'ignore',
});
let socket;
try {
  let port;
  for(let attempts=0;attempts<120&&!port;attempts++){
    if (browser.exitCode!==null) throw Error('Chromium exited '+browser.exitCode);
    try {port = Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\s/)[0]);} catch {}
    if (!port) await wait(100);
  }
  assert.ok(port,'Chromium must expose its local DevTools port');
  const pages = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const page = pages.find(t=>t.type==='page');
  assert.ok(page);
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await once(socket,'open');
  let id = 0;
  const pending = new Map();
  const errors=[];
  const requests=[];
  socket.addEventListener('message',e=>{
    const m = JSON.parse(e.data);
    if(m.method==='Network.requestWillBeSent') requests.push(m.params.request.url);
    if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
    if(m.id&&pending.has(m.id)){
      const {resolve,reject,timer}=pending.get(m.id); pending.delete(m.id); clearTimeout(timer);
      m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result);
    }
  });
  function send(method,params={}){
    const n=++id;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP timeout: '+method));},5000);
      pending.set(n,{resolve,reject,timer}); socket.send(JSON.stringify({id:n,method,params}));
    });
  }
  async function evaluate(expression){
    const r = await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  }
  const click = selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  const set = (selector,value)=>{
    return evaluate('(()=>{const el=document.querySelector('+JSON.stringify(selector)+');el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event(el.matches("select")?"change":"input",{bubbles:true}));})()');
  };
  const read = key => evaluate('document.getElementById('+JSON.stringify(key)+').textContent');
  const number = value => {
    const normalized = value.replace(/−/g,'-').replace(/,/g,'').replace(/\s/g,'');
    const m = normalized.match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/);
    return m ? Number(m[0]) : NaN;
  };
  const approximately = (got,exp,tol,label) =>
    assert.ok(Math.abs(got-exp)<=tol,label+' expected '+exp+' ± '+tol+'; observed '+got);
  const expectRead = async (id,expected,tolerance=1e-7) =>
    approximately(number(await read(id)),expected,tolerance,id);
  const dims = (input,neighbor) => evaluate('(()=>{const p=document.querySelector('+JSON.stringify(input)+').getBoundingClientRect();const s=document.querySelector('+JSON.stringify(neighbor)+').getBoundingClientRect();return [innerWidth,document.documentElement.scrollWidth,p.width,s.left,s.width];})()');
  async function load(width) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<500});
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:width===390?'dark':'light'}]});
    await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/resistor-network/'});
    for(let i=0;i<80;i++){
      const v=await evaluate('document.querySelector("#series-resistance")?.textContent');
      if(v&&number(v)===400) return;
      await wait(60);
    }
    assert.fail('did not load working default');
  }
  async function assertInvalid(id) {
    const invalid = await evaluate('(()=>{const n=document.getElementById("'+id+'");const s=document.querySelector("#status");return {hidden:!n.getClientRects().length,readout:n.textContent,status:s.textContent};})()');
    assert.ok(invalid.hidden||!Number.isFinite(number(invalid.readout)),'invalid form must not leave visible stale data');
    assert.ok(invalid.status.trim().length>0,'invalid form explains why');
  }
  async function snapshot(width) {
    if(width!==320||!process.env.RES_SHOT)return;
    const p=await send('Page.captureScreenshot',{format:'png'});
    await writeFile(process.env.RES_SHOT,Buffer.from(p.data,'base64'));
    if(process.env.RES_RESULT_SHOT) {
      await evaluate('document.getElementById("parallel-current").scrollIntoView({block:"center",behavior:"instant"})');
      const result=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(process.env.RES_RESULT_SHOT,Buffer.from(result.data,'base64'));
    }
  }
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  for(const width of [320,390,1120]) {
    await load(width);
    const baseline=[['series-resistance',400],['parallel-resistance',75],['series-current',.015],['parallel-current',.08],['series-v-1',1.5],['series-v-2',4.5],['parallel-v-1',6],['parallel-v-2',6],['series-i-1',.015],['series-i-2',.015],['parallel-i-1',.06],['parallel-i-2',.02],['series-power',.09],['parallel-power',.48]];
    for(const [id,val] of baseline) await expectRead(id,val,.00001);
    const initial=await dims('#resistance-1','#unit-1');
    assert.equal(initial[0],width); assert.ok(initial[1]<=width,'default width overflow');
    await snapshot(width);
    await set('#resistance-1','500123456789012345678901234567890123456789012345678901234567890123456789');
    const long=await dims('#resistance-1','#unit-1');
    assert.ok(long[1]<=width,'long number expands page '+width);
    assert.deepEqual(long.slice(2,5),initial.slice(2,5),'long number shifted input');
    await click('#reset');
    await set('#unit-1','kohm');
    approximately(Number(await evaluate('document.getElementById("resistance-1").value')),.1,1e-10,'unit conversion');
    await expectRead('parallel-resistance',75);
    await set('#resistance-1','.2');
    await expectRead('series-resistance',500); await expectRead('parallel-resistance',120);
    await set('#voltage','0');
    for(const id of ['series-current','parallel-current','series-power','parallel-power','series-v-1','parallel-v-1']) await expectRead(id,0,0);
    await set('#resistance-1','0'); await assertInvalid('parallel-resistance');
    await click('#reset'); await expectRead('series-resistance',400);
    await click('#add-row');
    assert.ok(await evaluate('!!document.getElementById("resistance-3")'),'third resistance added');
    await set('#unit-3','ohm'); await set('#resistance-3','600');
    await expectRead('series-resistance',1000);
    await expectRead('parallel-resistance',66.66667,.01);
    await expectRead('parallel-current',.09);
    await expectRead('parallel-i-3',.01);
    await expectRead('series-i-3',.006);
    await click('#reset'); await expectRead('parallel-resistance',75);
    console.log('Chromium '+width+'px: Ohm and Kirchhoff baseline, matched units, zero V/reject 0 Ω, extra branch, long input and reset');
  }
  assert.deepEqual(errors,[],'page runtime errors');
  assert.deepEqual(requests.filter(x=>/^https?:/.test(x)&&!x.startsWith('http://127.0.0.1:'+server.address().port+'/')),[],'external page requests');
} finally {
  socket?.close();
  if(browser.exitCode===null){
    browser.kill();
    await Promise.race([once(browser,'exit'),wait(3000)]);
  }
  server.close();
  const confirmed = await realpath(profile).catch(()=>null);
  if(confirmed&&dirname(confirmed)===profileBase&&basename(confirmed).startsWith(profilePrefix))
    await rm(confirmed,{recursive:true,force:true,maxRetries:6,retryDelay:150}).catch(()=>{});
}
