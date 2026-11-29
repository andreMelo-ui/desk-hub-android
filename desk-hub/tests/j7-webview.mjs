import {writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
const [adb,serial,out]=process.argv.slice(2);

const targets=await (await fetch('http://127.0.0.1:9225/json/list')).json();
const remote=targets.find(x=>x.type==='page'&&x.url.endsWith('/www/index.html'));
if(!remote)throw Error('WebView Alpha não localizado');
const ws=new WebSocket(remote.webSocketDebuggerUrl), handlers=new Map();let id=0;
ws.onmessage=e=>{const m=JSON.parse(e.data);const waiter=handlers.get(m.id);if(waiter){handlers.delete(m.id);m.error?waiter.reject(Error(m.error.message)):waiter.resolve(m.result);}};
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
ws.send(JSON.stringify({id:0,method:'Runtime.enable'}));
async function runtime(expression){
 const requestId=++id;
 const pending=new Promise((resolve,reject)=>handlers.set(requestId,{resolve,reject}));
 ws.send(JSON.stringify({id:requestId,method:'Runtime.evaluate',params:{expression:'(()=>{const d=document.querySelector("#desk-hub-alpha").contentDocument;const w=d.defaultView;return ('+expression+');})()',returnByValue:true,awaitPromise:true}}));
 const rr=await Promise.race([pending,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('CDP timeout')),14000);t.unref();})]);
 if(rr.exceptionDetails)throw Error(rr.exceptionDetails.exception?.description||'Falha no WebView');
 return rr.result.value;
}
const screens=[['home','home'],['gaming','gaming','Biblioteca'],['gaming-compacto','gaming','Compacto'],['gaming-detalhado','gaming','Detalhado'],['media','media','Player'],['mixer','media','Mixer e saída'],['video','media','Vídeo'],['ia','ai','Cotas'],['sessoes','ai','Sessões'],['aprovacoes','ai','Aprovações'],['deck','deck'],['planner','daily','Planner'],['foco','daily','Foco'],['utilidades','daily','Utilidades'],['news','daily','News'],['ajustes','settings']];
const measure={};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const screenshot=name=>writeFileSync(path.join(out,name+'.png'),execFileSync(adb,['-s',serial,'exec-out','screencap','-p'],{maxBuffer:8*1024*1024}));
// .click() por JavaScript não conta como toque: sem isto o repouso automático (3 min parado) congela a tela no meio da execução
const touch=()=>runtime(`(d.querySelector('#app').dispatchEvent(new w.PointerEvent('pointerdown',{bubbles:true})),true)`);
await touch();
await runtime(`(d.querySelector('#modal-cancel').click(),true)`);
for(const [name,section,sub] of screens){
 await touch();
 const selector=section==='settings'?'[data-action=settings]':'[data-page='+section+']:not(#app)';
 await runtime(`(d.querySelector(${JSON.stringify(selector)}).click(),true)`);
 // a barra de subpáginas troca depois da 1ª fase da transição (90 ms): espera o botão aparecer em vez de procurar de imediato
 if(sub)for(let tries=0;tries<15;tries++){
  if(await runtime(`(()=>{const b=[...d.querySelectorAll('#sub button')].find(x=>x.textContent===${JSON.stringify(sub)});if(b)b.click();return !!b;})()`))break;
  if(tries===14)throw Error('subpágina não apareceu: '+name);
  await pause(200);
 }
 await pause(750);
 const state=await runtime(`({page:d.querySelector('#heading').textContent,w:w.innerWidth,h:w.innerHeight,content:d.querySelector('#content .pagebox.on:not(.warmup)').innerText.trim().length,overflow:d.querySelector('#content .pagebox.on:not(.warmup)').scrollWidth>d.querySelector('#content .pagebox.on:not(.warmup)').clientWidth+1,boxes:d.querySelectorAll('#content .pagebox').length,online:d.querySelector('.status .dot').dataset.online,status:d.querySelector('#status').textContent})`);
 if(!state.content||state.overflow)throw Error(JSON.stringify({name,state}));
 screenshot(name);measure[name]=state;
}
for(const mode of ['studio','flat']){
 await runtime(`(d.querySelector('[data-action=settings]').click(),d.querySelector('[data-action="mode:${mode}"]').click(),d.querySelector('[data-page=home]:not(#app)').click(),true)`);
 const metric=await runtime(`new Promise(resolve=>{const rows=[];let last=w.performance.now();const start=last;function tick(now){if(now>last){rows.push(now-last);last=now;}if(now-start<4500)w.requestAnimationFrame(tick);else{rows.sort((a,b)=>a-b);resolve({count:rows.length,p95:rows[Math.ceil(rows.length*.95)-1],over25:rows.filter(x=>x>25).length});}}w.requestAnimationFrame(tick);})`);
 measure[mode]=metric;
}
await runtime(`(d.querySelector('[data-action=settings]').click(),d.querySelector('[data-action="mode:studio"]').click(),d.querySelector('[data-action=idle]').click(),true)`);
await pause(1700);
// Repouso: o vídeo é tocado pelo app (fora do WebView, que não é confiável no J7); aqui só se confere o estado do painel e que não há <video>
measure.ambient=await runtime(`({resting:d.body.classList.contains('resting'),fallbackClockVisible:!d.querySelector('#ambient').hidden,video:!!d.querySelector('video')})`);
screenshot('repouso');
await runtime(`(w.__alphaWallpaperClosed('toque'),d.querySelector('[data-page=home]:not(#app)').click(),true)`);
writeFileSync(path.join(out,'webview-j7.json'),JSON.stringify(measure,null,2));ws.close();


