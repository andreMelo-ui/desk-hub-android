export const present = value => typeof value === 'number' && Number.isFinite(value);
export const displayNumber = (value, suffix = '') => present(value) ? new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(value)+suffix : '—';
export const safeItems = (items, now = Date.now()) => (Array.isArray(items) ? items : []).filter(a => typeof a?.id === 'string' && (a.expiresAt ?? a.deadline ?? 0) > now && (!a.kind || a.kind === 'permission'));
// The collector (phonebox-games-tab) sends 0 for "no frames this second" and for lows with fewer than 20 samples
// (LowPct), and min 0 before any sample: that is unavailable, never a measurement of zero.
const positive = value => present(value) && value > 0 ? value : null;
// The phone's clock is not the PC's: the J7 sat 4.5 s behind on 27/11/2026, so a live game looked "from the future" (> 3 s) and vanished from Gaming
// even though the agent was reporting 140 fps. The agent stamps every push item with its own clock in `at`; whenever a NEW `at` arrives we learn the
// offset (agent − phone) from a record that is at most about a second old. A record that never changes (dead collector) never teaches anything, so
// a stale game still expires by the 15 s rule, measured on the agent's clock.
let skew = 0, lastAt = null;
export const resetClock = () => { skew = 0; lastAt = null; };
function learnSkew(at, now) {
  if (!present(at)) return skew;
  if (lastAt !== null && at !== lastAt && Math.abs(at - now) < 60000) skew = at - now;
  lastAt = at;
  return skew;
}
export function gameStats(value, id, now = Date.now()) {
  const record = value?.data ?? value;
  now += learnSkew(value?.at, now);
  if (!record?.on || !record.g || !present(record.t) || record.t > now+15000 || now-record.t > 15000) return null;
  if (id && String(record.g.appid) !== String(id)) return null;
  const hist = (Array.isArray(record.hist) ? record.hist : []).filter(sample => present(sample) && sample > 0).slice(-100);
  return {...record, hist, fps: positive(record.fps), ft: positive(record.ft), avg: positive(record.avg), min: positive(record.min),
    max: positive(record.max), low1: positive(record.low1), low01: positive(record.low01), sLow1: positive(record.sLow1)};
}
// /api/work → github = {user, notifications:int, reviewRequests:[], myPrs:[], updatedAt:ms, error}. The agent polls
// every 3 minutes; a snapshot older than 10 minutes, from the future, errored or absent is unavailable (never zero).
export function githubRows(github, now = Date.now()) {
  if (!github || typeof github !== 'object' || github.error || !present(github.updatedAt)) return [];
  if (github.updatedAt > now + 30000 || now - github.updatedAt > 600000) return [];   // 30 s: the phone's clock can run behind the PC's
  const list = value => Array.isArray(value) ? value : [];
  const pr = item => [item?.repo, present(item?.number) ? '#' + item.number : ''].join('') + (item?.title ? ' ' + item.title : '');
  return [
    ...(present(github.notifications) ? [{name: 'Notificações', value: displayNumber(github.notifications)}] : []),
    ...list(github.reviewRequests).slice(0, 3).map(item => ({name: 'Revisão pedida', value: pr(item).trim()})),
    ...list(github.myPrs).slice(0, 3).map(item => ({name: 'Meu PR', value: pr(item).trim() + (item?.ci ? ' · CI ' + String(item.ci).toLowerCase() : '')}))
  ];
}
// Notícias (Daily › News). Tudo vem de dados reais: manchetes de /api/feeds (fontes do editor do agente, em português), as que o
// Claude pesquisou, traduziu e enviou em /api/push/claude-news, e cotações do BCE (Frankfurter) e do CoinGecko. Sem dado: "—"/vazio.
export function ago(value, now = Date.now()) {
  if (!present(value) || value <= 0) return '';
  const minutes = Math.floor(Math.max(0, now - value) / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days < 2 ? 'ontem' : `há ${days} d`;
}
// AI Hub (D31). Cotas, sessões e estados vêm do agente (/api/quotas, /api/work); sem dado = "—"/indisponível, nunca zero.
export function quotaLabel(limit) {
  const sec = limit?.windowSec, name = String(limit?.label ?? '');
  if (present(sec) && sec > 0) return sec >= 6 * 86400 ? 'Semana' : sec <= 86400 ? `Sessão de ${Math.round(sec / 3600)} h` : name || 'Limite';
  return /week|semana/i.test(name) ? 'Semana' : /5.?h/i.test(name) ? 'Sessão de 5 h' : name || 'Limite';
}
// verde até 74 %, âmbar a partir de 75 % (ou quando o agente marca "warning"), vermelho a partir de 95 % (ou "critical")
export function quotaLevel(limit) {
  if (!present(limit?.percent)) return null;
  if (limit.percent >= 95 || limit.severity === 'critical') return 'critical';
  return limit.percent >= 75 || limit.severity === 'warning' ? 'warning' : 'normal';
}
export function renewIn(value, now = Date.now()) {
  if (!present(value) || value <= 0) return '';
  const minutes = Math.round((value - now) / 60000);
  if (minutes <= 0) return 'agora';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}
export const updatedText = (value, now = Date.now()) => present(value) && value > 0 ? 'atualizado ' + ago(value, now) : '';
export function ctxPercent(codex) {
  return present(codex?.lastInput) && present(codex?.contextWindow) && codex.contextWindow > 0 ? Math.round(codex.lastInput / codex.contextWindow * 100) : null;
}
// O Codex nomeia a sessão pelo endereço do projeto ("https-github-com-dono-repo-1a2b"): mostra só o fim do nome do projeto.
export function sessionTitle(session) {
  const project = String(session?.project ?? ''), name = String(session?.name ?? '');
  if (session?.tool === 'codex' && /^https?-github-com-/i.test(project)) return project.replace(/^https?-github-com-/i, '').split('-').filter(Boolean).pop() || project;
  return name || project || 'Sessão';
}
export function sessionState(session) {
  const status = session?.status;
  if (status === 'busy') return {text: 'Trabalhando', tone: 'ok'};
  if (status === 'waiting') return {text: 'Aguardando você', tone: 'warn'};
  if (status === 'idle') return {text: 'Parado', tone: 'idle'};
  return {text: 'Indisponível', tone: 'idle'};
}
export const isAiCategory = category => /^(ia|ai|inteligência|inteligencia|artificial)/i.test(String(category ?? '').trim());
const flat = title => String(title ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// As manchetes de um bloco ('world' = Mundo, 'ia'): as mais novas, no máximo uma por fonte antes de repetir fonte (variedade) e a mesma
// manchete uma só vez (duas fontes dando a mesma matéria). Item sem título não entra; sem horário vai para o fim; com mais de 72 h
// (maxAge) não é manchete (um feed parado desde julho não pode aparecer como "há 137 d").
export function pickStories(items, kind, limit = 3, now = Date.now(), maxAge = 72 * 3600000) {
  const wantAi = kind === 'ia', seen = new Set();
  const list = (Array.isArray(items) ? items : [])
    .filter(item => typeof item?.title === 'string' && item.title.trim() && isAiCategory(item.category) === wantAi)
    .map(item => ({...item, at: present(item.published) ? item.published : present(item.sentAt) ? item.sentAt : 0}))
    .filter(item => item.at === 0 || now - item.at <= maxAge)
    .sort((a, b) => b.at - a.at)
    .filter(item => { const key = flat(item.title); if (seen.has(key)) return false; seen.add(key); return true; });
  const distinct = [], extra = [], used = new Set();
  for (const item of list) { if (used.has(item.source)) extra.push(item); else { used.add(item.source); distinct.push(item); } }
  return distinct.concat(extra).slice(0, limit);
}
// {updatedAt, world:[{title, source, published?}], ia:[…]} em /api/push/claude-news (o agente apaga sozinho depois do ttl que o remetente deu).
// Mais de 36 h sem atualizar, ou com data no futuro: não vale. No máximo 6 por lista; cada item sai marcado "via Claude".
export function claudeNews(push, now = Date.now()) {
  const record = (push?.items ?? push)?.['claude-news'], data = record?.data;
  if (!data || typeof data !== 'object') return [];
  const updated = present(data.updatedAt) ? data.updatedAt : record.at;
  if (!present(updated) || updated > now + 300000 || now - updated > 36 * 3600000) return [];
  const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  return [['world', 'Mundo'], ['ia', 'IA']].flatMap(([key, category]) => (Array.isArray(data[key]) ? data[key] : []).slice(0, 6)
    .map(item => ({title: text(item?.title, 200), source: text(item?.source, 40) || 'Claude', category, via: 'Claude', published: present(item?.published) && item.published > 0 ? item.published : null, sentAt: updated}))
    .filter(item => item.title));
}
// Frankfurter /v1/{início}..?base=USD&symbols=BRL → {rates:{'2026-11-26':{BRL:5.77}, …}}: referência diária do BCE (dias úteis, não é ao vivo).
export function fxQuote(series, now = Date.now()) {
  const rates = series?.rates && typeof series.rates === 'object' ? series.rates : {};
  const days = Object.keys(rates).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && positive(rates[day]?.BRL)).sort();
  if (!days.length) return null;
  const day = days.at(-1), value = rates[day].BRL, before = days.length > 1 ? rates[days.at(-2)].BRL : null;
  return {value, change: before ? (value / before - 1) * 100 : null, source: 'BCE', when: `${day.slice(8)}/${day.slice(5, 7)}`, stale: now - Date.parse(day + 'T12:00:00Z') > 5 * 86400000};
}
// CoinGecko /simple/price?ids=…&vs_currencies=brl&include_24hr_change=true&include_last_updated_at=true → {bitcoin:{brl, brl_24h_change, last_updated_at}}.
export function cryptoQuote(payload, id, now = Date.now()) {
  const coin = payload?.[id];
  if (!positive(coin?.brl)) return null;
  const at = present(coin.last_updated_at) ? coin.last_updated_at * 1000 : null;
  return {value: coin.brl, change: present(coin.brl_24h_change) ? coin.brl_24h_change : null, source: 'CoinGecko',
    when: at === null ? '' : new Intl.DateTimeFormat('pt-BR', {hour: '2-digit', minute: '2-digit'}).format(new Date(at)), stale: at !== null && now - at > 30 * 60000};
}
export function marketTile(name, quote, digits) {
  if (!quote) return {name, value: '—', change: '', tone: 'none', note: 'indisponível'};
  const number = (value, places) => new Intl.NumberFormat('pt-BR', {minimumFractionDigits: places, maximumFractionDigits: places}).format(value);
  const change = present(quote.change) ? quote.change : null;
  const tone = change === null ? 'none' : Math.abs(change) < 0.005 ? 'flat' : change > 0 ? 'up' : 'down';
  const arrow = {up: '▲ ', down: '▼ '}[tone] ?? '';
  return {name, value: number(quote.value, digits), change: change === null ? '' : arrow + number(Math.abs(change), 2) + '%', tone,
    note: quote.stale ? 'antigo · ' + quote.when : [quote.source, quote.when].filter(Boolean).join(' · ')};
}
// Biblioteca de jogos (Gaming › Biblioteca). /api/steam/library → games:[{id,name,lastPlayed (s),sizeGb,state,progress (0–1),cover}].
// Mais recente primeiro (a ordem do agente já é essa; aqui garantida); sem id não entra; sem "último uso" vai para o fim.
export const libraryGames = games => (Array.isArray(games) ? games : []).filter(x => x && x.id != null && x.id !== '')
  .map((game, index) => ({game, index})).sort((a, b) => ((b.game.lastPlayed > 0 ? b.game.lastPlayed : 0) - (a.game.lastPlayed > 0 ? a.game.lastPlayed : 0)) || a.index - b.index).map(x => x.game);
export function playedAgo(seconds, now = Date.now()) {
  if (!present(seconds) || seconds <= 0) return 'nunca jogado';
  const hours = Math.max(0, now / 1000 - seconds) / 3600;
  if (hours < 1) return 'há pouco';
  if (hours < 24) return `há ${Math.floor(hours)} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `há ${days} d`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? 'há 1 mês' : `há ${months} meses`;
  const years = Math.floor(days / 365);
  return years <= 1 ? 'há 1 ano' : `há ${years} anos`;
}
// Velocidade de rede: a unidade acompanha o tamanho (12 KB/s não pode aparecer como "0 MB/s"); sem leitura: "—".
export function rateText(bytesPerSecond) {
  if (!present(bytesPerSecond) || bytesPerSecond < 0) return '—';
  const f = (value, digits) => new Intl.NumberFormat('pt-BR', {maximumFractionDigits: digits}).format(value);
  if (bytesPerSecond >= 999500) return f(bytesPerSecond / 1e6, 1) + ' MB/s';
  if (bytesPerSecond >= 1000) return f(Math.round(bytesPerSecond / 1e3), 0) + ' KB/s';
  return f(Math.round(bytesPerSecond), 0) + ' B/s';
}
export const sizeText = gb => positive(gb) ? new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 1}).format(gb) + ' GB' : '—';
// state: ready | update | updating | paused (SteamLibrary.StateOf); progress 0–1 quando o Steam informa.
export function gameStatus(state, progress) {
  const percent = present(progress) ? ' ' + Math.round(progress * 100) + '%' : '';
  return state === 'updating' ? 'Atualizando' + percent : state === 'paused' ? 'Em pausa' + percent : state === 'update' ? 'Atualização pendente' : '';
}
// Matiz (0–360) da cor média da capa, para o brilho da borda; capa quase cinza (sem cor) não tem matiz.
export function hueOf(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  if (delta < 0.03) return undefined;
  const h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return Math.round((h * 60 + 360) % 360);
}
export const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const time = (ms) => {if(!present(ms))return "—";const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};

// Frase do dia: uma por dia, sorteada de um pacote com autor (quotes.js), sem guardar nada. Cada ciclo percorre TODAS as frases uma
// vez, em ordem embaralhada com semente fixa (muda a cada ciclo); as 6 primeiras de um ciclo nunca repetem as 6 últimas do anterior,
// então nenhuma frase aparece duas vezes em 7 dias seguidos. O dia vale pela data local do aparelho.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const orders = new Map();
function rawOrder(n, cycle) {
  const key = n + ':' + cycle;
  if (!orders.has(key)) {
    const rnd = mulberry32(Math.imul(cycle + 1, 2654435761) ^ Math.imul(n, 0x9E3779B1));
    const list = Array.from({length: n}, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    orders.set(key, list);
    if (orders.size > 12) orders.delete(orders.keys().next().value);
  }
  return orders.get(key);
}
// A ordem final de um ciclo depende da ordem FINAL do anterior (a troca que afasta as 6 primeiras das 6 últimas do ciclo anterior mexe
// nas posições do ciclo, então as 6 últimas "de verdade" podem não ser as do sorteio puro; com 14 frases isso repetia em 6 dias).
// Por isso a cadeia é calculada a partir do primeiro ciclo ainda não guardado, sem recursão.
const finalOrders = new Map();
export function quoteOrder(n, cycle) {
  const key = c => n + ':' + c;
  let start = cycle;
  while (start > 0 && !finalOrders.has(key(start - 1))) start--;
  for (let c = start; c <= cycle; c++) {
    if (finalOrders.has(key(c))) continue;
    const order = rawOrder(n, c).slice();
    if (n >= 14 && c > 0) {
      const forbidden = new Set(finalOrders.get(key(c - 1)).slice(-6));
      for (let i = 0; i < 6; i++) {
        if (!forbidden.has(order[i])) continue;
        const j = order.findIndex((value, k) => k >= 6 && !forbidden.has(value));
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    finalOrders.set(key(c), order);
  }
  return finalOrders.get(key(cycle)).slice();
}
export function quoteOfDay(date, quotes) {
  const n = quotes.length;
  if (!n) return null;
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  const cycle = Math.floor(day / n);
  const item = quotes[quoteOrder(n, cycle)[((day % n) + n) % n]];
  return {text: item[0], author: item[1]};
}
// Período do dia pelo horário local: madrugada 00h–05h59, manhã 06h–11h59, tarde 12h–17h59, noite 18h–23h59.
export function dayPeriod(date) {
  const hour = date.getHours();
  return hour < 6 ? 'madrugada' : hour < 12 ? 'manha' : hour < 18 ? 'tarde' : 'noite';
}
const GREETINGS = {madrugada: 'Boa madrugada', manha: 'Bom dia', tarde: 'Boa tarde', noite: 'Boa noite'};
export function greeting(date) {
  return GREETINGS[dayPeriod(date)];
}
// Frase da Home: muda a cada período (madrugada, manhã, noite têm pacote próprio; a tarde usa o geral). Dentro do período é sempre a mesma.
export function quoteOfPeriod(date, general, byPeriod) {
  const themed = byPeriod?.[dayPeriod(date)];
  return quoteOfDay(date, themed?.length ? themed : general);
}

// ===== D48 (28/11/2026): Utilidades =====
// Open-Meteo (o que o celular já baixa): current{time,temperature_2m,apparent_temperature,weather_code,is_day}, hourly{time[],temperature_2m[],weather_code[],precipitation_probability[],is_day[]},
// daily{time[],weather_code[],temperature_2m_max/min[],precipitation_probability_max[],sunrise[],sunset[],uv_index_max[]}. Horários locais da cidade ("2026-11-28T20:00").
const WX_TEXT = {0: 'Céu limpo', 1: 'Poucas nuvens', 2: 'Parcialmente nublado', 3: 'Nublado', 45: 'Neblina', 48: 'Neblina', 51: 'Garoa fraca', 53: 'Garoa', 55: 'Garoa forte', 56: 'Garoa gelada', 57: 'Garoa gelada',
  61: 'Chuva fraca', 63: 'Chuva', 65: 'Chuva forte', 66: 'Chuva gelada', 67: 'Chuva gelada', 71: 'Neve fraca', 73: 'Neve', 75: 'Neve forte', 77: 'Grãos de neve', 80: 'Pancadas fracas', 81: 'Pancadas de chuva', 82: 'Pancadas fortes',
  85: 'Pancadas de neve', 86: 'Pancadas de neve', 95: 'Tempestade', 96: 'Tempestade com granizo', 99: 'Tempestade com granizo'};
export const wxLabel = code => WX_TEXT[code] ?? '—';
// nome do ícone (alpha/icons.js) para o código do tempo; à noite o sol vira lua
export function wxGlyph(code, isDay = 1) {
  const day = isDay !== 0;
  if (code === 0) return day ? 'sun' : 'moon';
  if (code === 1 || code === 2) return day ? 'cloudsun' : 'cloud';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95 && code <= 99) return 'bolt';
  return 'cloud';
}
const WEEKDAY = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const hhmm = text => typeof text === 'string' && /T\d{2}:\d{2}/.test(text) ? text.slice(text.indexOf('T') + 1, text.indexOf('T') + 6) : null;
// Resumo do clima para a tela; nunca inventa: sem temperatura atual → null; campo que faltar fica null e a tela mostra "—".
export function weatherView(w) {
  const cur = w?.current;
  if (!cur || !present(cur.temperature_2m)) return null;
  const d = w.daily ?? {}, h = w.hourly ?? {};
  const num = (list, i) => present(list?.[i]) ? list[i] : null;
  const round = value => value === null ? null : Math.round(value);
  const hours = [];
  const at = Array.isArray(h.time) && typeof cur.time === 'string' ? h.time.findIndex(t => t.slice(0, 13) === cur.time.slice(0, 13)) : -1;
  if (at >= 0) for (let i = at + 1; i < Math.min(h.time.length, at + 7); i++) {
    if (!present(h.temperature_2m?.[i])) continue;
    hours.push({label: h.time[i].slice(11, 13) + 'h', temp: Math.round(h.temperature_2m[i]), code: num(h.weather_code, i), rain: round(num(h.precipitation_probability, i)), glyph: wxGlyph(num(h.weather_code, i), h.is_day?.[i] ?? 1)});
  }
  const days = [];
  for (let i = 1; i < Math.min(6, Array.isArray(d.time) ? d.time.length : 0); i++) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.time[i]);
    if (!m || !present(d.temperature_2m_max?.[i]) || !present(d.temperature_2m_min?.[i])) continue;
    days.push({label: WEEKDAY[new Date(+m[1], +m[2] - 1, +m[3]).getDay()], hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]), code: num(d.weather_code, i), rain: round(num(d.precipitation_probability_max, i)), glyph: wxGlyph(num(d.weather_code, i), 1)});
  }
  return {temp: Math.round(cur.temperature_2m), feels: round(num([cur.apparent_temperature], 0)), code: cur.weather_code ?? null, text: wxLabel(cur.weather_code), glyph: wxGlyph(cur.weather_code, cur.is_day),
    hi: round(num(d.temperature_2m_max, 0)), lo: round(num(d.temperature_2m_min, 0)), rain: round(num(d.precipitation_probability_max, 0)), uv: round(num(d.uv_index_max, 0)),
    sunrise: hhmm(d.sunrise?.[0]), sunset: hhmm(d.sunset?.[0]), hours, days};
}
// Fase da Lua pela média do mês sinódico (erro de algumas horas: por isso "estimativa").
export function moonInfo(date) {
  const SYN = 29.530588853, fraction = (((date - Date.UTC(2000, 0, 6, 18, 14)) / (SYN * 86400000)) % 1 + 1) % 1;
  const name = ['Lua nova', 'Crescente', 'Quarto crescente', 'Gibosa crescente', 'Lua cheia', 'Gibosa minguante', 'Quarto minguante', 'Minguante'][Math.round(fraction * 8) % 8];
  const toFull = (((0.5 - fraction) % 1 + 1) % 1) * SYN, toNew = (((1 - fraction) % 1 + 1) % 1) * SYN;
  return {fraction, name, illumination: Math.round((1 - Math.cos(2 * Math.PI * fraction)) / 2 * 100), waxing: fraction < 0.5, toFull: Math.round(toFull), toNew: Math.round(toNew)};
}
// Desenho da fase (círculo de raio r em 0,0): parte iluminada = meia-lua externa + terminador elíptico. Crescente acende o lado direito no hemisfério norte e o esquerdo no sul.
export function moonPath(fraction, south = true, r = 10) {
  const waning = fraction >= 0.5, f = waning ? 1 - fraction : fraction, k = Math.cos(2 * Math.PI * f), rx = Math.abs(k) * r;
  const sweep = k < 0 ? 1 : 0;
  const path = f < 0.005 ? '' : `M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${rx.toFixed(2)} ${r} 0 0 ${sweep} 0 ${-r}Z`;
  return {path, mirror: waning !== south};
}
// Relógio de um fuso comparado com o de referência: "20:05", "hoje/ontem/amanhã" e a diferença em horas.
export function zoneClock(now, zone, refZone) {
  const parts = (instant, timeZone) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}).formatToParts(new Date(instant)).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
  const a = parts(now, zone), b = parts(now, refZone);
  const stamp = p => Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  const diff = Math.round((stamp(a) - stamp(b)) / 3600000), dayDiff = Math.round((Date.UTC(+a.year, +a.month - 1, +a.day) - Date.UTC(+b.year, +b.month - 1, +b.day)) / 86400000);
  return {time: `${a.hour}:${a.minute}`, day: dayDiff < 0 ? 'ontem' : dayDiff > 0 ? 'amanhã' : 'hoje', diffHours: diff};
}

// ===== D50 (28/11/2026): Aparência — cor de cada tela escolhida pelo usuário =====
export const SCREENS = [['home', 'Home', '#80a9ff'], ['gaming', 'Gaming', '#81dcb6'], ['media', 'Mídia', '#b9a0ff'], ['ai', 'AI Hub', '#edba8a'], ['deck', 'Deck', '#82d1e9'], ['daily', 'Daily', '#e6c36a']];
export const COLOR_CHOICES = [['Azul', '#80a9ff'], ['Verde', '#81dcb6'], ['Violeta', '#b9a0ff'], ['Laranja', '#edba8a'], ['Ciano', '#82d1e9'], ['Dourado', '#e6c36a'], ['Rosa', '#f2a0c4'], ['Coral', '#f28b82']];
// O que está guardado no aparelho pode ter sido mexido: só entra tela conhecida com cor da paleta (nada vai cru para o CSS).
export function cleanHues(value) {
  const out = {};
  if (!value || typeof value !== 'object') return out;
  for (const [page, , def] of SCREENS) {
    const hex = typeof value[page] === 'string' ? value[page].toLowerCase() : '';
    if (COLOR_CHOICES.some(([, c]) => c === hex) && hex !== def) out[page] = hex;
  }
  return out;
}
export const hueOfScreen = (hues, page) => cleanHues(hues)[page] ?? SCREENS.find(([key]) => key === page)?.[2] ?? '#80a9ff';
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',');
// CSS das cores escolhidas (vazio quando nenhuma mudou): vale para o menu, a barra de abas e a caixa de cada tela, como as cores de fábrica.
export function colorCss(hues) {
  return Object.entries(cleanHues(hues)).map(([page, hex]) => `.pagebox[data-page=${page}],.nav[data-page=${page}],.subbar[data-page=${page}]{--accent:${hex};--ambient-rgb:${rgbOf(hex)}}`).join('\n');
}

// ===== D51 (28/11/2026): Planner com a agenda (ICS do Google/Outlook lido pelo agente) =====
// /api/calendar → {events:[{title,start,end,allDay,location,calendar,color}], updated, errors:[], sources:n}. Evento de dia inteiro vem com início = meia-noite UTC do dia
// (por isso o dia dele se lê em UTC; nos horários normais vale o fuso do aparelho). Fim de dia inteiro é exclusivo.
const pad2 = n => String(n).padStart(2, '0');
const localKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const utcKey = ms => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const clock = ms => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
function dayLabel(key, todayKey, tomorrowKey) {
  if (key === todayKey) return 'Hoje';
  if (key === tomorrowKey) return 'Amanhã';
  const [y, m, d] = key.split('-').map(Number);
  return `${WEEKDAY_SHORT[new Date(y, m - 1, d).getDay()]}, ${pad2(d)}/${pad2(m)}`;
}
export function agendaView(cal, now = Date.now(), limit = 9) {
  const events = Array.isArray(cal?.events) ? cal.events : [];
  const configured = present(cal?.sources) ? cal.sources > 0 : events.length > 0;
  const today = localKey(now), tomorrow = localKey(now + 86400000);
  const list = [];
  for (const e of events) {
    if (typeof e?.title !== 'string' || !e.title.trim() || !present(e.start) || !present(e.end)) continue;
    const allDay = e.allDay === true;
    const first = allDay ? utcKey(e.start) : localKey(e.start), last = allDay ? utcKey(Math.max(e.start, e.end - 1)) : localKey(Math.max(e.start, e.end - 1));
    if (allDay ? last < today : e.end <= now) continue;   // já passou
    const key = first < today ? today : first;
    const sameDay = !allDay && localKey(e.start) === localKey(e.end - 1);
    list.push({key, allDay, start: e.start, end: e.end, title: e.title.trim().slice(0, 120), location: typeof e.location === 'string' && e.location.trim() ? e.location.trim().slice(0, 80) : '',
      color: typeof e.color === 'string' && /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#60a5fa', live: !allDay && e.start <= now && now < e.end,
      at: allDay ? 'Dia todo' : clock(e.start), time: allDay ? 'Dia todo' : sameDay ? `${clock(e.start)}–${clock(e.end)}` : clock(e.start)});
  }
  list.sort((a, b) => a.key.localeCompare(b.key) || (b.allDay - a.allDay) || a.start - b.start || a.title.localeCompare(b.title));
  // limit = linhas que cabem no cartão: cada dia gasta uma linha de título e cada evento outra
  const groups = []; let lines = 0, shown = 0;
  for (const item of list) {
    let g = groups.at(-1);
    const fresh = !g || g.key !== item.key;
    if (lines + (fresh ? 2 : 1) > limit) break;
    if (fresh) groups.push(g = {key: item.key, label: dayLabel(item.key, today, tomorrow), items: []});
    g.items.push(item); lines += fresh ? 2 : 1; shown++;
  }
  const upcoming = list.find(x => !x.allDay) ?? list[0] ?? null;
  let when = '';
  if (upcoming && !upcoming.allDay) {
    const minutes = Math.round((upcoming.start - now) / 60000);
    when = upcoming.live ? 'agora' : minutes < 60 ? `em ${Math.max(1, minutes)} min` : upcoming.key === today ? `hoje, ${clock(upcoming.start)}` : `${dayLabel(upcoming.key, today, tomorrow).toLowerCase()}, ${clock(upcoming.start)}`;
  } else if (upcoming) when = upcoming.key === today ? 'hoje, dia todo' : `${dayLabel(upcoming.key, today, tomorrow).toLowerCase()}, dia todo`;
  const month = today.slice(0, 7), marks = [...new Set(list.filter(x => x.key.startsWith(month)).map(x => Number(x.key.slice(8))))];
  return {configured, error: Array.isArray(cal?.errors) && cal.errors.length > 0, total: list.length, shown, groups, marks,
    next: upcoming && {title: upcoming.title, when, location: upcoming.location, color: upcoming.color, live: upcoming.live, time: upcoming.time}};
}
