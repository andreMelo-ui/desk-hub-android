// Desempenho no WebView FÍSICO do J7 (requestAnimationFrame + PSS + CPU + temperatura da bateria), em janelas repetidas.
//   node j7-perf.mjs <adb> <serial> <saida.json> <cenarios> <janelas> <segundos-por-janela> <intervalo-entre-janelas-s> [abortar-temp-décimos-de-°C=450]
//   cenários (separados por vírgula): home-studio | home-flat | ambient   (ambient-video = nome antigo do mesmo cenário)
// Exige `adb forward tcp:9225 localabstract:webview_devtools_remote_<pid do app>`. Só lê o aparelho (dumpsys) e mexe nas
// preferências do próprio app lab (modo studio/flat). Aborta se a bateria passar do limite.
import {writeFileSync, appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const [adb, serial, out, scenariosArg, windowsArg, secArg, gapArg, abortArg] = process.argv.slice(2);
const scenarios = scenariosArg.split(','), windows = Number(windowsArg), windowMs = Number(secArg) * 1000, gapMs = Number(gapArg) * 1000;
const abortTemp = Number(abortArg || 450), PKG = 'net.oxog.phonebox.deskpanel.lab';
const pause = ms => new Promise(r => setTimeout(r, ms));
const sh = (...a) => execFileSync(adb, ['-s', serial, 'shell', ...a], {timeout: 25000, maxBuffer: 4 * 1024 * 1024}).toString();

const targets = await (await fetch('http://127.0.0.1:9225/json/list')).json();
const remote = targets.find(x => x.type === 'page' && x.url.endsWith('/www/index.html'));
if (!remote) throw Error('WebView Alpha não localizado');
const ws = new WebSocket(remote.webSocketDebuggerUrl), waiting = new Map(); let id = 100;
ws.onmessage = e => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.reject(Error(m.error.message)) : w.resolve(m.result); } };
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
async function rt(expression, timeoutMs = 25000) {
  const rid = ++id;
  const pending = new Promise((resolve, reject) => waiting.set(rid, {resolve, reject}));
  ws.send(JSON.stringify({id: rid, method: 'Runtime.evaluate', params: {expression: '(()=>{const d=document.querySelector("#desk-hub-alpha").contentDocument;const w=d.defaultView;return (' + expression + ');})()', returnByValue: true, awaitPromise: true}}));
  const rr = await Promise.race([pending, new Promise((_, rej) => { const t = setTimeout(() => rej(Error('CDP timeout')), timeoutMs); t.unref(); })]);
  if (rr.exceptionDetails) throw Error(rr.exceptionDetails.exception?.description || 'Falha no WebView');
  return rr.result.value;
}
async function retry(fn, n = 3) { for (let i = 1; ; i++) { try { return await fn(); } catch (e) { if (i >= n) throw e; await pause(5000); } } }

async function setScenario(name) {
  const home = `d.querySelector('[data-page=home]:not(#app)').click()`;
  if (name === 'home-studio') await rt(`(d.querySelector('#ambient')&&!d.querySelector('#ambient').hidden&&d.querySelector('#ambient').click(),d.querySelector('[data-action=settings]').click(),d.querySelector('[data-action="mode:studio"]').click(),${home},true)`);
  else if (name === 'home-flat') await rt(`(d.querySelector('#ambient')&&!d.querySelector('#ambient').hidden&&d.querySelector('#ambient').click(),d.querySelector('[data-action=settings]').click(),d.querySelector('[data-action="mode:flat"]').click(),${home},true)`);
  else if (name === 'ambient' || name === 'ambient-video') await rt(`(d.querySelector('[data-action=settings]').click(),d.querySelector('[data-action="mode:studio"]').click(),d.querySelector('[data-action=idle]').click(),true)`);
  else throw Error('cenário desconhecido: ' + name);
  await pause(2500);
}
async function leaveScenario() { await rt(`(d.querySelector('#ambient')&&!d.querySelector('#ambient').hidden&&d.querySelector('#ambient').click(),d.querySelector('[data-page=home]:not(#app)').click(),true)`); }
const rafWindow = ms => rt(`new Promise(resolve=>{const rows=[];let last=w.performance.now();const start=last;function tick(now){if(now>last){rows.push(now-last);last=now;}if(now-start<${ms})w.requestAnimationFrame(tick);else{const s=[...rows].sort((a,b)=>a-b);const q=p=>s[Math.min(s.length-1,Math.ceil(s.length*p)-1)];resolve({count:rows.length,fps:rows.length*1000/(now-start),p50:q(.5),p95:q(.95),p99:q(.99),max:s[s.length-1],over25:rows.filter(x=>x>25).length,over50:rows.filter(x=>x>50).length});}}w.requestAnimationFrame(tick);})`, ms + 20000);
const videoState = () => rt(`(()=>{const v=d.querySelector('#wallpaper');if(!v)return null;const q=v.getVideoPlaybackQuality?v.getVideoPlaybackQuality():{};return {t:v.currentTime,paused:v.paused,total:q.totalVideoFrames,dropped:q.droppedVideoFrames}})()`);
function deviceSample() {
  // NOADB=1: só CDP, nenhuma chamada adb durante a medição (as chamadas `dumpsys` podem travar o decodificador de vídeo do J7)
  if (process.env.NOADB) return {tempTenthsC: null, batteryPct: null, pssKb: null, appCpuPct: null, totalCpuLine: ''};
  const bat = sh('dumpsys', 'battery'), mem = sh('dumpsys', 'meminfo', PKG), cpu = sh('dumpsys', 'cpuinfo');
  const num = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : null; };
  const appLine = cpu.split('\n').find(l => l.includes(PKG + ':') || l.includes('/' + PKG)) || '';
  return {tempTenthsC: num(/temperature: (-?\d+)/, bat), batteryPct: num(/level: (\d+)/, bat), pssKb: num(/TOTAL\s+(\d+)/, mem), appCpuPct: num(/^\s*([\d.]+)%/, appLine), totalCpuLine: (cpu.split('\n').find(l => /TOTAL:/.test(l)) || '').trim()};
}
const quantile = (arr, p) => { const s = arr.filter(x => x != null).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * p) - 1)] : null; };
const result = {startedAt: new Date().toISOString(), serial, windowSec: windowMs / 1000, gapSec: gapMs / 1000, windows, abortTemp, scenarios: {}};
let aborted = null;
for (const sc of scenarios) {
  if (aborted) break;
  await retry(() => setScenario(sc));
  const rows = [];
  for (let i = 0; i < windows && !aborted; i++) {
    const t0 = Date.now();
    const raf = await retry(() => rafWindow(windowMs));
    const dev = deviceSample(), vid = null; // sem <video> desde o D4 (videoState() só serve para builds antigos)
    const row = {i, at: new Date().toISOString(), ...raf, ...dev, video: vid};
    rows.push(row); appendFileSync(out + 'l', JSON.stringify({scenario: sc, ...row}) + '\n');
    if (dev.tempTenthsC != null && dev.tempTenthsC >= abortTemp) { aborted = `bateria ${dev.tempTenthsC / 10} °C ≥ ${abortTemp / 10} °C no cenário ${sc}, janela ${i}`; break; }
    if (i < windows - 1) await pause(Math.max(0, gapMs - (Date.now() - t0 - windowMs)));
  }
  const fps = rows.map(r => r.fps), p95 = rows.map(r => r.p95);
  result.scenarios[sc] = {windows: rows.length, fpsMedian: quantile(fps, .5), fpsMin: Math.min(...fps), p95Median: quantile(p95, .5), p95Worst: Math.max(...p95), over25Ratio: rows.reduce((a, r) => a + r.over25, 0) / Math.max(1, rows.reduce((a, r) => a + r.count, 0)), over50Total: rows.reduce((a, r) => a + r.over50, 0),
    pssKbFirst: rows[0]?.pssKb, pssKbLast: rows.at(-1)?.pssKb, pssKbMax: Math.max(...rows.map(r => r.pssKb ?? 0)), tempFirst: rows[0]?.tempTenthsC, tempMax: Math.max(...rows.map(r => r.tempTenthsC ?? 0)), tempLast: rows.at(-1)?.tempTenthsC, batteryFirst: rows[0]?.batteryPct, batteryLast: rows.at(-1)?.batteryPct,
    appCpuAvg: rows.filter(r => r.appCpuPct != null).reduce((a, r, _, arr) => a + r.appCpuPct / arr.length, 0), videoDropped: rows.at(-1)?.video?.dropped ?? null, videoTotal: rows.at(-1)?.video?.total ?? null, rows};
  await retry(() => leaveScenario());
}
result.aborted = aborted; result.finishedAt = new Date().toISOString();
writeFileSync(out, JSON.stringify(result, null, 1));
console.log(JSON.stringify(Object.fromEntries(Object.entries(result.scenarios).map(([k, v]) => [k, {windows: v.windows, fpsMedian: +v.fpsMedian?.toFixed(1), fpsMin: +v.fpsMin?.toFixed(1), p95Median: +v.p95Median?.toFixed(1), p95Worst: +v.p95Worst?.toFixed(1), over25Ratio: +v.over25Ratio.toFixed(3), pssMB: [v.pssKbFirst, v.pssKbLast].map(x => x && +(x / 1024).toFixed(0)), tempC: [v.tempFirst, v.tempMax, v.tempLast].map(x => x / 10), battery: [v.batteryFirst, v.batteryLast], appCpuAvg: +v.appCpuAvg.toFixed(1), videoDropped: v.videoDropped, videoTotal: v.videoTotal}])), null, 1));
if (aborted) console.log('ABORTADO: ' + aborted);
ws.close(); process.exit(0);
