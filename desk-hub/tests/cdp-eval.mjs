// Avalia uma expressão JS numa página de um navegador Chromium com --remote-debugging-port (loopback) e imprime o resultado em JSON.
//   node cdp-eval.mjs <porta> <trecho-da-url-da-página> <expressão...>      |      node cdp-eval.mjs <porta> --close
const [port, selector, ...rest] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}`;
function connect(url) {
  const ws = new WebSocket(url);
  return new Promise((resolve, reject) => { ws.onopen = () => resolve(ws); ws.onerror = () => reject(new Error('falha ao conectar no CDP')); });
}
if (selector === '--close') {
  const version = await (await fetch(`${base}/json/version`)).json();
  const ws = await connect(version.webSocketDebuggerUrl);
  ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  await new Promise(r => setTimeout(r, 500));
  console.log('{"closed":true}');
  process.exit(0);
}
const targets = await (await fetch(`${base}/json/list`)).json();
const page = targets.find(t => t.type === 'page' && t.url.includes(selector));
if (!page) { console.error('página não encontrada'); process.exit(2); }
const ws = await connect(page.webSocketDebuggerUrl);
const result = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('CDP timeout')), 15000);
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) { clearTimeout(timer); m.error ? reject(new Error(m.error.message)) : resolve(m.result); } };
});
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: rest.join(' '), returnByValue: true } }));
const r = await result;
console.log(JSON.stringify(r.result?.value ?? r));
ws.close();
