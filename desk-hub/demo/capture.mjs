// Gera as imagens do painel a partir do servidor de demonstração (dados inventados).
// Uso: node desk-hub/demo/capture.mjs <porta-cdp> <url-da-demo> <pasta-de-saída>
// (abra antes um Chrome/Brave/Edge com --remote-debugging-port=<porta-cdp>, por exemplo em modo --headless=new)
import fs from 'node:fs';
import path from 'node:path';

const [, , cdpPort = '9333', url = 'http://127.0.0.1:8811/', outDir = 'screens'] = process.argv;
fs.mkdirSync(outDir, {recursive: true});
const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, {once: true}));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, m => m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)); ws.send(JSON.stringify({id: i, method, params})); });
const evaluate = async expression => { const r = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description ?? '')); return r.result.value; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

await send('Page.enable');
// o servidor de demonstração pode ter um relógio ajustado (--clock): a página usa o mesmo, para a hora e a agenda combinarem
const offsetMs = (await (await fetch(new URL('hub-api/demo-offset', url))).json()).offsetMs || 0;
if (offsetMs) await send('Page.addScriptToEvaluateOnNewDocument', {source: `(()=>{const R=Date,off=${offsetMs};class D extends R{constructor(...a){a.length?super(...a):super(R.now()+off)}static now(){return R.now()+off}}Date=D;})()`});
await send('Emulation.setDeviceMetricsOverride', {width: 640, height: 360, deviceScaleFactor: 2, mobile: false});
await send('Page.navigate', {url});
await sleep(2500);

const go = page => `(document.querySelector('[data-page=${page}]:not(#app)').click(),true)`;
const tab = label => `(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().startsWith('${label}'));if(b)b.click();return !!b})()`;   // startsWith: "Aprovações · 1"
const shots = [
  ['home', [go('home')]],
  ['gaming-biblioteca', [go('gaming'), tab('Biblioteca')]],
  ['gaming-compacto', [go('gaming'), tab('Compacto')]],
  ['gaming-detalhado', [go('gaming'), tab('Detalhado')]],
  ['media-player', [go('media'), tab('Player')]],
  ['media-playlists', [go('media'), tab('Playlists')]],
  ['media-mixer', [go('media'), tab('Mixer e saída')]],
  ['ai-cotas', [go('ai'), tab('Cotas')]],
  ['ai-sessoes', [go('ai'), tab('Sessões')]],
  ['ai-aprovacoes', [go('ai'), tab('Aprovações')]],
  ['deck', [go('deck')]],
  ['daily-planner', [go('daily'), tab('Planner')]],
  ['daily-foco', [go('daily'), tab('Foco')]],
  ['daily-utilidades', [go('daily'), tab('Utilidades')]],
  ['daily-news', [go('daily'), tab('News')]],
  ['ajustes-aparencia', [`(document.querySelector('[data-action=settings]').click(),true)`, tab('Aparência')]],
];
for (const [name, steps] of shots) {
  for (const s of steps) { await evaluate(s); await sleep(700); }
  await sleep(2600);   // deixa os dados e a transição assentarem
  await evaluate(`(document.querySelector('#modal-cancel')?.click(),true)`);
  const {data} = await send('Page.captureScreenshot', {format: 'png'});
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(data, 'base64'));
  console.log('ok', name);
}
ws.close();
process.exit(0);
