import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gameStats, resetClock, displayNumber, safeItems, githubRows, greeting, quoteOfDay, quoteOrder, ago, isAiCategory, pickStories, claudeNews, fxQuote, cryptoQuote, marketTile, libraryGames, playedAgo, sizeText, gameStatus, hueOf, rateText, weatherView, wxGlyph, wxLabel, moonInfo, moonPath, zoneClock, SCREENS, COLOR_CHOICES, cleanHues, hueOfScreen, colorCss, agendaView} from '../../android/app/src/main/assets/www/alpha/data.js';
import {QUOTES, PERIOD_QUOTES} from '../../android/app/src/main/assets/www/alpha/quotes.js';
import {dayPeriod, quoteOfPeriod} from '../../android/app/src/main/assets/www/alpha/data.js';
// The app's WebView (MainActivity.kt) overrides only onConsoleMessage: prompt()/confirm()/alert() return null/false there.
test('the Alpha UI never calls native JavaScript dialogs', () => {
  for (const file of ['app.js', 'data.js', 'icons.js']) {
    const source = readFileSync(new URL('../../android/app/src/main/assets/www/alpha/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\b(?:window\.)?(?:prompt|confirm|alert)\s*\(/, file);
  }
});
test('unavailable hardware is distinct from zero',()=> {
  assert.equal(displayNumber(null, '%'), '—');
  assert.equal(displayNumber(0, '%'), '0%');
});
test('telemetry from expired or different games is unavailable', () => {
  const game={on:true,t:10000,g:{n:'Jogo',appid:'42'},fps:60,low1:45,hist:[60,null,58]};
  assert.equal(gameStats({data:game},'42',11000).fps,60);
  assert.deepEqual(gameStats(game,'42',11000).hist,[60,58]);
  assert.equal(gameStats(game,'43',11000),null);
  assert.equal(gameStats(game,'42',26000),null);
});
test('collector zeros mean unavailable, never a measurement of zero', () => {
  const zero={on:true,t:10000,g:{n:'Jogo',appid:'42'},fps:0,ft:0,avg:0,min:0,max:0,low1:0,low01:0,sLow1:0,hist:[0,0,61,0,59]};
  const s=gameStats(zero,'42',11000);
  for (const key of ['fps','ft','avg','min','max','low1','low01','sLow1']) assert.equal(s[key],null,key);
  assert.deepEqual(s.hist,[61,59]);
  assert.equal(displayNumber(s.low1),'—');
  const real=gameStats({...zero,fps:59.6,ft:16.8,avg:60,min:41,max:75,low1:44,low01:30,sLow1:43},'42',11000);
  assert.deepEqual([real.fps,real.ft,real.avg,real.min,real.max,real.low1,real.low01,real.sLow1],[59.6,16.8,60,41,75,44,30,43]);
});
test('expired approvals never remain actionable', () => {
  assert.deepEqual(safeItems([{id:'a',deadline:100},{id:'b',deadline:250}],200).map(x=>x.id),['b']);
});
// Shape of GhSnapshot as /api/work serialises it: notifications is a count, not a list.
const gh = {user:'u',notifications:3,reviewRequests:[{repo:'o/r',number:5,title:'Fix <b>',ci:null}],
  myPrs:[{repo:'o/s',number:9,title:'Add',ci:'FAILURE'}],updatedAt:100000,error:null};
test('github summary uses the real snapshot shape and keeps zero distinct from missing', () => {
  assert.deepEqual(githubRows(gh,101000),[
    {name:'Notificações',value:'3'},
    {name:'Revisão pedida',value:'o/r#5 Fix <b>'},
    {name:'Meu PR',value:'o/s#9 Add · CI failure'}]);
  assert.deepEqual(githubRows({...gh,notifications:0,reviewRequests:[],myPrs:[]},101000),[{name:'Notificações',value:'0'}]);
  assert.deepEqual(githubRows({...gh,notifications:null,reviewRequests:[],myPrs:[]},101000),[]);
});
test('github summary is unavailable when absent, errored, stale or from the future', () => {
  assert.deepEqual(githubRows(null,101000),[]);
  assert.deepEqual(githubRows({...gh,error:'gh not signed in'},101000),[]);
  assert.deepEqual(githubRows({...gh,updatedAt:null},101000),[]);
  assert.deepEqual(githubRows(gh,100000+600001),[]);
  assert.equal(githubRows(gh,100000+600000).length,3);
  assert.deepEqual(githubRows(gh,60000),[]);
  assert.equal(githubRows(gh,90000).length,3, 'a phone clock up to 30 s behind the PC is tolerated');
});
// 27/11/2026: the J7's clock was 4.5 s behind the PC, so every live record looked "from the future" and League of Legends vanished from Gaming.
test('a phone clock behind the PC does not hide a live game; a record that stops changing still expires', () => {
  resetClock();
  const rec = (t, at) => ({at, data:{on:true,t,g:{n:'LoL',appid:null},fps:140,hist:[140]}});
  const phone = pc => pc - 4500;
  assert.equal(gameStats(rec(100000,100100), undefined, phone(100200)).fps, 140, 'first sight, before any offset is learned: 4.3 s ahead is tolerated');
  assert.equal(gameStats(rec(101000,101100), undefined, phone(101200)).fps, 140, 'learned offset: fresh record shown');
  assert.equal(gameStats(rec(105000,105100), undefined, phone(105200)).fps, 140);
  assert.equal(gameStats(rec(105000,105100), undefined, phone(105200+16000)), null, 'collector silent for 16 s on the agent clock: expired');
  assert.equal(gameStats(rec(105000,105100), undefined, phone(105200+14000)).fps, 140, 'still inside 15 s');
  resetClock();
  assert.equal(gameStats(rec(100000,100100), undefined, phone(100200+20000)), null, 'a stale record seen for the first time is never revived');
  resetClock();
});
const alpha = name => readFileSync(new URL('../../android/app/src/main/assets/www/alpha/' + name, import.meta.url), 'utf8');
// Sem vídeo no WebView: no J7 (Android 6) o decodificador de vídeo do WebView para, deixa a tela branca e recarregá-lo derruba o app.
test('the Alpha UI has no <video> and never plays or reloads media', () => {
  assert.doesNotMatch(alpha('index.html'), /<video|\.mp4/i);
  assert.doesNotMatch(alpha('app.js'), /\.load\(\)|\.play\(|new Audio|createElement\(['"](video|audio)/);
  assert.doesNotMatch(alpha('alpha-native.css'), /#ambient video/);
});
test('the old CSS rest scene (cat, moon, stars) is gone: resting is a user video or just the clock on black', () => {
  assert.doesNotMatch(alpha('index.html'), /class="(sky|moon|hill|cat|shoot)"|id="stars"|<svg class="cat"/);
  assert.doesNotMatch(alpha('data.js'), /starField/);
  assert.doesNotMatch(alpha('visual.css') + alpha('alpha-native.css'), /\.ambient \.(sky|moon|hill|cat|star)|@keyframes shoot|#ambient \.star/);
  assert.match(alpha('app.js'), /wallpaper==='cena'/); // the saved choice of the removed scene migrates to random
});
test('the screen is patched in place, never rebuilt with innerHTML on every update', () => {
  const source = alpha('app.js');
  assert.match(source, /import \{patch\} from '\.\/patch\.js'/);
  assert.doesNotMatch(source, /content\.innerHTML\s*=|content\.textContent\s*=/);
  assert.doesNotMatch(alpha('patch.js'), /\b(?:prompt|confirm|alert)\s*\(/);
  assert.match(alpha('patch.js'), /TWEEN_MS = 1050/);
});
test('each screen lives in its own cached box; switching shows another box and animates only transform/opacity inside a clip', () => {
  const source = alpha('app.js'), css = alpha('alpha-native.css');
  for (const needle of ['const boxes=new Map()', 'function showBox(', 'function warm(', 'function syncSub(', 'const later=', 'artUrl']) assert.ok(source.includes(needle), needle);
  assert.match(css, /\.content\{position:relative;overflow:hidden\}/);          // the clip: what slides never covers the title or the sub pages
  assert.match(css, /\.pagebox\.in\{[^}]*transform:none/);
  assert.doesNotMatch(css, /\.pagebox[^{]*\{[^}]*(top|left|width|height|margin)\s*:\s*[^;}]*;[^}]*transition/); // no layout properties animated
  // the glow: fixed on the cards, ONE composited layer breathes (61 per-card main-thread pulses cost ~30% CPU and most of the jank on the J7)
  assert.match(alpha('visual.css'), /\.card::before[^{]*\{animation:none!important;opacity:\.55\}/);
  assert.match(alpha('visual.css'), /@keyframes appbreathe/);
});
test('swipe navigation exists: vertical swipes walk the side menu, horizontal ones the sub pages, committed while the finger moves', () => {
  const source = alpha('app.js');
  for (const needle of ["'touchstart'", "'touchmove'", 'pageOrder', 'canScroll', 'swipeTo(']) assert.ok(source.includes(needle), needle);
});test('wallpapers: played by the app (never a <video> in the WebView), with random mode and a resting freeze', () => {
  const source = readFileSync(new URL('../../android/app/src/main/assets/www/alpha/app.js', import.meta.url), 'utf8');
  for (const needle of ['aleatorio', "classList.toggle('resting'", 'showWallpaper', '__alphaWallpaperClosed']) assert.ok(source.includes(needle), needle);
  const kotlin = readFileSync(new URL('../../android/app/src/main/java/net/oxog/phonebox/deskpanel/WallpaperLayer.kt', import.meta.url), 'utf8');
  assert.match(kotlin, /\[a-z0-9\]\[a-z0-9-\]\{0,39\}/); // the name is validated: no path traversal
  assert.match(kotlin, /fail\("travou"\)/);
});
test('quote pack: a large collection, every quote with text and author, none duplicated, short enough for the Home card', () => {
  assert.ok(QUOTES.length >= 150, 'pacote pequeno: ' + QUOTES.length);
  const texts = new Set();
  for (const [text, author] of QUOTES) {
    assert.ok(text && author && text.trim() === text && author.trim() === author, JSON.stringify([text, author]));
    assert.ok(text.length <= 112, `longa (${text.length}): ${text}`);
    assert.ok(author.length <= 34, `autor longo: ${author}`);
    assert.ok(!texts.has(text), 'repetida: ' + text);
    texts.add(text);
  }
});
test('quote of the day: one per day, deterministic, with author, and never repeated inside 7 consecutive days (also across cycles)', () => {
  const n = QUOTES.length, start = new Date(2026, 10, 26);
  const days = Array.from({length: 3 * n + 40}, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12));
  const picks = days.map(day => quoteOfDay(day, QUOTES));
  for (const pick of picks) assert.ok(pick.text && pick.author);
  assert.deepEqual(quoteOfDay(new Date(2026, 10, 26, 0, 1), QUOTES), quoteOfDay(new Date(2026, 10, 26, 23, 59), QUOTES)); // the whole day: same quote
  picks.forEach((pick, i) => { for (let k = Math.max(0, i - 6); k < i; k++) assert.notEqual(pick.text, picks[k].text, `repetiu em ${i - k} dias (dia ${i})`); });
});
test('quote cycles: each cycle shows every quote exactly once and the order changes from one cycle to the next', () => {
  const n = QUOTES.length;
  const first = quoteOrder(n, 100), second = quoteOrder(n, 101);
  assert.deepEqual([...first].sort((a, b) => a - b), Array.from({length: n}, (_, i) => i));
  assert.deepEqual([...second].sort((a, b) => a - b), Array.from({length: n}, (_, i) => i));
  assert.notDeepEqual(first, second);
  assert.equal(quoteOfDay(new Date(2026, 0, 1), []), null);
});
test('greeting follows the local hour: madrugada until 05:59, never "Bom dia" at night, and the Home uses it', () => {
  const at = (h, m = 0) => greeting(new Date(2026, 10, 27, h, m));
  assert.equal(at(0, 0), 'Boa madrugada');
  assert.equal(at(3, 23), 'Boa madrugada');
  assert.equal(at(5, 59), 'Boa madrugada');
  assert.equal(at(6, 0), 'Bom dia');
  assert.equal(at(11, 59), 'Bom dia');
  assert.equal(at(12, 0), 'Boa tarde');
  assert.equal(at(17, 59), 'Boa tarde');
  assert.equal(at(18, 0), 'Boa noite');
  assert.equal(at(23, 59), 'Boa noite');
  const source = alpha('app.js');
  assert.match(source, /const title=greeting\(d\);/);
  assert.doesNotMatch(source, /getHours\(\)<12\?'Bom dia'/);
});
test('quote pools per period: madrugada, manhã and noite have 14+ own quotes, valid, and none repeats the general pack', () => {
  assert.deepEqual(Object.keys(PERIOD_QUOTES).sort(), ['madrugada', 'manha', 'noite']);
  const seen = new Set(QUOTES.map(([text]) => text));
  for (const [period, pool] of Object.entries(PERIOD_QUOTES)) {
    assert.ok(pool.length >= 14, `${period}: só ${pool.length} frases (a regra de 7 dias precisa de 14)`);
    for (const [text, author] of pool) {
      assert.ok(text && author && text.trim() === text && author.trim() === author, JSON.stringify([text, author]));
      assert.ok(text.length <= 112, `${period} longa (${text.length}): ${text}`);
      assert.ok(author.length <= 34, `${period} autor longo: ${author}`);
      assert.ok(!seen.has(text), `${period} repetida: ${text}`);
      seen.add(text);
    }
  }
});
test('quote by period: changes at 06:00, 12:00 and 18:00, stays the same inside a period, and never repeats within 7 days per period', () => {
  const at = (day, h, m = 0) => new Date(2026, 10, day, h, m);
  const day = 27;
  const [a, b, c, d, e] = [at(day, 0, 0), at(day, 5, 59), at(day, 6, 0), at(day, 11, 59), at(day, 12, 0)];
  assert.deepEqual(quoteOfPeriod(a, QUOTES, PERIOD_QUOTES), quoteOfPeriod(b, QUOTES, PERIOD_QUOTES)); // a madrugada inteira: a mesma
  assert.deepEqual(quoteOfPeriod(c, QUOTES, PERIOD_QUOTES), quoteOfPeriod(d, QUOTES, PERIOD_QUOTES)); // a manhã inteira: a mesma
  const texts = [a, c, e, at(day, 17, 59), at(day, 18, 0), at(day, 23, 59)].map(x => quoteOfPeriod(x, QUOTES, PERIOD_QUOTES).text);
  assert.equal(texts[2], texts[3]); // a tarde inteira
  assert.equal(texts[4], texts[5]); // a noite inteira
  assert.equal(new Set([texts[0], texts[1], texts[2], texts[4]]).size, 4, 'madrugada, manhã, tarde e noite mostram frases diferentes');
  const pick = (x, period) => {
    const q = quoteOfPeriod(x, QUOTES, PERIOD_QUOTES);
    const pool = PERIOD_QUOTES[period] ?? QUOTES;
    assert.ok(pool.some(([text]) => text === q.text), `${period}: a frase de ${x.toISOString()} não é do pacote certo`);
    return q.text;
  };
  for (const [hour, period] of [[3, 'madrugada'], [9, 'manha'], [15, 'tarde'], [21, 'noite']]) {
    assert.equal(dayPeriod(at(day, hour)), period);
    const picks = Array.from({length: 120}, (_, i) => pick(new Date(2026, 10, day + i, hour), period));
    picks.forEach((text, i) => { for (let k = Math.max(0, i - 6); k < i; k++) assert.notEqual(text, picks[k], `${period} repetiu em ${i - k} dias (dia ${i})`); });
  }
  assert.deepEqual(quoteOfPeriod(at(day, 3), QUOTES, undefined), quoteOfDay(at(day, 3), QUOTES)); // sem pacotes por período, volta ao geral
});
test('day period boundaries match the greeting, and the Home picks the quote by period', () => {
  const table = [[0, 'madrugada'], [5, 'madrugada'], [6, 'manha'], [11, 'manha'], [12, 'tarde'], [17, 'tarde'], [18, 'noite'], [23, 'noite']];
  for (const [hour, period] of table) assert.equal(dayPeriod(new Date(2026, 10, 27, hour, 59)), period, `${hour}h`);
  const source = alpha('app.js');
  assert.match(source, /const quote=quoteOfPeriod\(d,QUOTES,PERIOD_QUOTES\);/);
  assert.doesNotMatch(source, /quoteOfDay\(d,QUOTES\)/);
});
test('commands that work show no toast ("Comando recebido" is gone); failures still say what went wrong', () => {
  const source = alpha('app.js');
  assert.doesNotMatch(source, /Comando recebido/);
  assert.match(source, /Ação bloqueada pelo agente\./);
  assert.match(source, /Comando indisponível ou recusado\./);
  assert.match(source, /if\(result\?\.ok===false\)throw Error\(result\.error\|\|'Ação não executada\.'\);\}/);
});
test('Player B (27/11): centered Anterior/Play/Próxima, big art, time at the bar ends, queue empty state, desk-size text and touch targets', () => {
  const source = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(source, /<div class="media-controls pb-ctl">\$\{controls\}<\/div>/); // os três botões dentro de uma linha própria
  assert.match(source, /<div class="pb-prog"><span>\$\{time\(pos\)\}<\/span>/); // tempo atual na ponta esquerda
  assert.match(source, /class="card pb-queue pb-empty"/); // "A seguir" vazio tem estado desenhado, não uma linha solta
  assert.doesNotMatch(source, /media-split/);
  assert.match(css, /\.pb-ctl\{display:flex;justify-content:center;/); // centralizados
  assert.match(css, /\.pb-ctl \.ctrl\{width:48px;height:48px/); // alvos de toque de 48 px
  assert.match(css, /\.pb-ctl \.ctrl\.mainplay\{width:60px;height:52px/);
  const block = css.slice(css.indexOf('/* Multimídia › Player (proposta B'));
  for (const [, px] of block.matchAll(/font-size:(\d+)px/g)) assert.ok(Number(px) >= 12, 'texto menor que 12 px no Player: ' + px);
  assert.match(css, /\.pb-src\{[^}]*text-overflow:ellipsis/); // nome de fonte comprido (canal do YouTube) não estoura o cartão
  assert.ok(/queue:'/.test(alpha('icons.js')));
});
test('D29: Sora bundled for titles (OFL text included), nothing below 12 px, pill header and no overflowing pager arrows', () => {
  const css = alpha('visual.css') + alpha('alpha-native.css');
  const woff = readFileSync(new URL('../../android/app/src/main/assets/www/alpha/fonts/sora-latin.woff2', import.meta.url));
  assert.equal(woff.subarray(0, 4).toString('ascii'), 'wOF2');
  assert.ok(woff.length > 10000 && woff.length < 80000);
  assert.match(alpha('fonts/OFL.txt'), /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(css, /@font-face\{font-family:'Sora';src:url\('fonts\/sora-latin\.woff2'\)/); // arquivo local, nunca de CDN
  assert.doesNotMatch(css, /https?:\/\/fonts\.(googleapis|gstatic)/);
  assert.match(css, /\.head h2,\.card>\.label\.accent,\.dialog h3\{font-family:'Sora'/);
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, px] of bare.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)) assert.ok(Number(px) >= 12, 'texto menor que 12 px: ' + px);
  assert.match(css, /\.sub button\{position:relative;height:30px!important;padding:0 16px!important;font-size:13px!important;border-radius:15px!important/); // abas em pílula
  assert.match(css, /\.sub button::before\{content:'';position:absolute;inset:-5px -3px\}/); // área de toque estendida (40 px)
  const app = alpha('app.js');
  assert.doesNotMatch(app, /data-action="libpage:(prev|next)" aria-label/); // sem setas no cabeçalho (vazavam da tela)
  assert.match(app, /class="dots"/);
});
test('D29: dragging the covers sideways turns the library page; anywhere else sideways still changes the sub tab', () => {
  const app = alpha('app.js');
  assert.match(app, /lib:!!e\.target\.closest\?\.\('\.lib-grid,\.pl-grid'\)/);
  assert.match(app, /if\(lib&&page==='gaming'&&view==='library'\)\{action\('libpage:'\+\(dx<0\?'next':'prev'\)\);return;\}/);
  assert.match(app, /swipeTo\(dx,0,s\.lib\)/);
  assert.match(app, /keys\[keys\.indexOf\(view\)\+\(dx<0\?1:-1\)\]/); // o comportamento antigo continua fora das capas
});
test('D30: Ajustes has three tabs, every control keeps its action, switches show Ligado/Desligado and have a 40 px touch area', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(app, /settings:\{appearance:'Aparência',idle:'Repouso',link:'Conexão'\}/);
  for (const needle of ["'mode:studio'", "'mode:flat'", "'motion'", "'clock'", "'idle-auto'", 'data-action="idle"', "'wallpaper:'+n", 'data-action="original"', 'id="brightness"']) assert.ok(app.includes(needle), 'falta: ' + needle);
  for (const old of ['Desligar animações', 'Ligar animações', 'Ativar após 3 min', 'Ocultar relógio', 'Desativar ativação automática']) assert.ok(!app.includes(old), 'texto antigo ainda existe: ' + old);
  assert.match(app, /role="switch" aria-checked="\$\{on\}"/);
  assert.match(app, /on\?'Ligado':'Desligado'/);
  assert.match(app, /const linkName=\(\)=>/); // o status do cabeçalho e a aba Conexão usam o mesmo nome de conexão
  assert.match(css, /\.aj-sw\{position:relative;width:46px;height:26px/);
  assert.match(css, /\.aj-sw::before\{content:'';position:absolute;inset:-8px -6px\}/);
  assert.match(css, /\.aj-seg button::before\{content:'';position:absolute;inset:-6px -2px\}/);
  assert.match(app, /e\.target\.id==='brightness'\)\{const t=\$\('brightval'\)/); // a % do brilho acompanha o dedo
});
test('the Home shows the quote AND its author (and the template stays well formed)', () => {
  const source = alpha('app.js');
  assert.match(source, /<div class="quote"><div class="quote-text">“\$\{esc\(quote\.text\)\}”<\/div><div class="quote-author">— \$\{esc\(quote\.author\)\}<\/div><\/div><\/div><div class="hb-met">/);
  assert.match(alpha('alpha-native.css'), /\.quote \.quote-author/);
});
test('relative times are in Portuguese and never negative', () => {
  const now = Date.UTC(2026, 10, 27, 12, 0);
  assert.equal(ago(now - 20000, now), 'agora');
  assert.equal(ago(now + 600000, now), 'agora');   // relógio do feed adiantado
  assert.equal(ago(now - 5 * 60000, now), 'há 5 min');
  assert.equal(ago(now - 125 * 60000, now), 'há 2 h');
  assert.equal(ago(now - 30 * 3600000, now), 'ontem');
  assert.equal(ago(now - 3 * 86400000, now), 'há 3 d');
  for (const none of [null, undefined, 0, NaN, '2026-11-27']) assert.equal(ago(none, now), '');
});
test('news blocks: newest first, one story per source before repeating a source, no duplicate headline, AI apart from the world', () => {
  const t = minutes => Date.UTC(2026, 10, 27, 12, 0) - minutes * 60000;
  const items = [
    {title: 'Folha A', source: 'Folha', category: 'Mundo', published: t(10)},
    {title: 'Folha B', source: 'Folha', category: 'Mundo', published: t(20)},
    {title: 'Folha C', source: 'Folha', category: 'Mundo', published: t(30)},
    {title: 'DW A', source: 'DW Brasil', category: 'Mundo', published: t(60)},
    {title: 'RFI A', source: 'RFI', category: 'Mundo', published: t(90)},
    {title: 'Folha A!', source: 'Agência Brasil', category: 'Mundo', published: t(95)},   // a mesma manchete, outra fonte
    {title: 'Canaltech 1', source: 'Canaltech', category: 'IA', published: t(5)},
    {title: 'Sem data', source: 'Olhar Digital', category: 'Inteligência artificial'},
    {title: '   ', source: 'X', category: 'Mundo', published: t(1)},
    {source: 'X', category: 'Mundo', published: t(1)},
  ];
  assert.deepEqual(pickStories(items, 'world', 3, t(0)).map(x => x.title), ['Folha A', 'DW A', 'RFI A']);
  assert.deepEqual(pickStories(items, 'ia', 3, t(0)).map(x => x.title), ['Canaltech 1', 'Sem data']);
  assert.deepEqual(pickStories(items.slice(0, 3), 'world', 3, t(0)).map(x => x.title), ['Folha A', 'Folha B', 'Folha C']);   // só uma fonte: repete
  assert.deepEqual(pickStories(items, 'world', 2, t(0)).map(x => x.title), ['Folha A', 'DW A']);
  assert.deepEqual(pickStories(undefined, 'world'), []);
  // notícia velha não é manchete: a fonte do Canaltech de IA parou em julho e não pode aparecer como "há 137 d"
  const stale = [{title: 'Julho', source: 'Antiga', category: 'IA', published: t(60 * 24 * 137)}, {title: 'Ontem à noite', source: 'Nova', category: 'IA', published: t(60 * 20)}];
  assert.deepEqual(pickStories(stale, 'ia', 3, t(0)).map(x => x.title), ['Ontem à noite']);
  assert.deepEqual(pickStories(stale, 'ia', 3, t(0), 10 * 3600000), []);
  assert.ok(isAiCategory('IA') && isAiCategory('AI') && isAiCategory('Inteligência artificial'));
  assert.ok(!isAiCategory('Mundo') && !isAiCategory('') && !isAiCategory(undefined));
});
test('headlines sent by Claude (translated) come from /api/push, are validated, expire and are marked', () => {
  const now = Date.UTC(2026, 10, 27, 12, 0);
  const push = {items: {'claude-news': {at: now - 3600000, expiresAt: now + 86400000, data: {updatedAt: now - 3600000,
    world: [{title: 'Governo X anuncia Y', source: 'Reuters', published: now - 7200000}, {title: '', source: 'Z'}, {source: 'W'}],
    ia: [{title: 'Modelo novo é lançado', source: 'The Verge'}]}}}};
  const items = claudeNews(push, now);
  assert.deepEqual(items.map(x => [x.title, x.source, x.category, x.via]), [['Governo X anuncia Y', 'Reuters', 'Mundo', 'Claude'], ['Modelo novo é lançado', 'The Verge', 'IA', 'Claude']]);
  assert.equal(items[0].published, now - 7200000);
  assert.equal(items[1].published, null);               // sem horário da matéria: não inventa um (a tela mostra "enviado há…")
  assert.equal(items[1].sentAt, now - 3600000);
  assert.deepEqual(pickStories(items, 'ia', 3, now).map(x => x.title), ['Modelo novo é lançado']);   // e ainda ordena pelo envio
  assert.deepEqual(claudeNews({items: {}}, now), []);
  assert.deepEqual(claudeNews(null, now), []);
  assert.deepEqual(claudeNews(push, now + 40 * 3600000), []);   // mais de 36 h sem atualizar: some
  const future = structuredClone(push); future.items['claude-news'].data.updatedAt = now + 3600000;
  assert.deepEqual(claudeNews(future, now), []);
  const many = {items: {'claude-news': {at: now, data: {world: Array.from({length: 30}, (_, i) => ({title: 'T' + i, source: 'S' + i}))}}}};
  assert.equal(claudeNews(many, now).length, 6);
});
test('exchange rates: last business day, change against the previous one, source date; missing data is unavailable, never zero', () => {
  const series = {rates: {'2026-11-25': {BRL: 5.9013}, '2026-11-26': {BRL: 5.7651}, '2026-11-24': {BRL: 5.8697}}};
  const q = fxQuote(series, Date.UTC(2026, 10, 27, 12));
  assert.equal(q.value, 5.7651);
  assert.ok(Math.abs(q.change - (5.7651 / 5.9013 - 1) * 100) < 1e-9);
  assert.deepEqual([q.source, q.when, q.stale], ['BCE', '26/11', false]);
  assert.equal(fxQuote(series, Date.UTC(2026, 11, 20)).stale, true);
  assert.equal(fxQuote({rates: {'2026-11-26': {BRL: 5.5}}}, Date.UTC(2026, 10, 27)).change, null);   // um dia só: sem variação
  for (const bad of [null, {}, {rates: {}}, {rates: {'2026-11-26': {BRL: 0}}}, {rates: {'2026-11-26': {}}}, {rates: {'ontem': {BRL: 5}}}]) assert.equal(fxQuote(bad), null);
});
test('crypto: price in BRL, 24 h change and the source time; a missing or zero price is unavailable', () => {
  const now = Date.UTC(2026, 10, 27, 2, 45), sec = Math.floor(now / 1000);
  const payload = {bitcoin: {brl: 347934, brl_24h_change: -1.78, last_updated_at: sec - 120}, ethereum: {brl: 0}};
  const q = cryptoQuote(payload, 'bitcoin', now);
  assert.deepEqual([q.value, q.change, q.source, q.stale], [347934, -1.78, 'CoinGecko', false]);
  assert.match(q.when, /^\d{2}:\d{2}$/);
  assert.equal(cryptoQuote(payload, 'bitcoin', now + 3600000).stale, true);
  assert.equal(cryptoQuote(payload, 'ethereum', now), null);
  assert.equal(cryptoQuote(payload, 'dogecoin', now), null);
  assert.equal(cryptoQuote(null, 'bitcoin', now), null);
  assert.equal(cryptoQuote({bitcoin: {brl: 100}}, 'bitcoin', now).change, null);
});
test('market tiles: pt-BR numbers, arrow with the sign, tone, source note; unavailable is a dash, never zero', () => {
  const fx = fxQuote({rates: {'2026-11-25': {BRL: 5.9013}, '2026-11-26': {BRL: 5.7651}}}, Date.UTC(2026, 10, 27));
  const usd = marketTile('USD/BRL', fx, 2);
  assert.deepEqual([usd.name, usd.value, usd.change, usd.tone, usd.note], ['USD/BRL', '5,77', '▼ 2,31%', 'down', 'BCE · 26/11']);
  const up = marketTile('BTC/BRL', {value: 347934.4, change: 0.5, source: 'CoinGecko', when: '23:41', stale: false}, 0);
  assert.deepEqual([up.value, up.change, up.tone, up.note], ['347.934', '▲ 0,50%', 'up', 'CoinGecko · 23:41']);
  const old = marketTile('ETH/BRL', {value: 9774.29, change: 0, source: 'CoinGecko', when: '20:10', stale: true}, 0);
  assert.deepEqual([old.value, old.change, old.tone, old.note], ['9.774', '0,00%', 'flat', 'antigo · 20:10']);
  const none = marketTile('EUR/BRL', null, 2);
  assert.deepEqual([none.value, none.change, none.tone, none.note], ['—', '', 'none', 'indisponível']);
  assert.equal(marketTile('X', {value: 1, change: null, source: 'S', when: 'w', stale: false}, 2).tone, 'none');
});
test('Daily › News follows V3.1: two headline cards and four market tiles, built only from real data', () => {
  const source = alpha('app.js');
  assert.match(source, /class="news grid g2 grow"/);
  assert.match(source, /<div class="grid g4">\$\{tiles\}<\/div>/);
  for (const pair of ['USD/BRL', 'EUR/BRL', 'BTC/BRL', 'ETH/BRL']) assert.ok(source.includes(pair), pair);
  assert.match(source, /pickStories\(/);
  assert.match(source, /claudeNews\(/);
  assert.match(alpha('alpha-native.css'), /\.news \.headline/);
  assert.doesNotMatch(source, /'5,40'|'6,10'|'96k'|Principais acontecimentos internacionais/);   // os exemplos do protótipo não entram no app
});
test('D47: News mostra só a manchete; o toque abre no PC pelo id e só quando o agente deixa e a matéria tem link', () => {
  const source = alpha('app.js');
  assert.doesNotMatch(source, /hl-meta/);   // sem linha de fonte/hora: era ela que cortava a 3ª manchete
  assert.match(source, /canOpen=feeds\.canOpen===true&&cache\.online/);
  assert.match(source, /x\.openable===true&&x\.id/);
  assert.match(source, /data-action="news:\$\{esc\(x\.id\)\}"/);
  assert.match(source, /kind==='news'\)\{await command\('\/feeds\/open\?id='\+encodeURIComponent\(id\)\)/);
  assert.doesNotMatch(source, /feeds\/open\?url|link=|href=/);   // o endereço da matéria nunca passa pelo celular
  assert.match(alpha('icons.js'), /external:'/);
});
test('D48: weatherView resume o Open-Meteo sem inventar nada', () => {
  const hourly = {time: Array.from({length: 48}, (_, i) => `2026-11-28T${String(i % 24).padStart(2, '0')}:00`.replace('2026-11-28', i < 24 ? '2026-11-28' : '2026-11-29')),
    temperature_2m: Array.from({length: 48}, (_, i) => 20 + i % 10), weather_code: Array(48).fill(61), precipitation_probability: Array(48).fill(40), is_day: Array(48).fill(1)};
  const daily = {time: ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], weather_code: [53, 53, 51, 51, 3, 0, 95], temperature_2m_max: [31.8, 31.3, 32, 32.2, 31.2, 30.8, 30.4],
    temperature_2m_min: [27.4, 27.2, 27.3, 27, 25.6, 25.7, 24.2], precipitation_probability_max: [59, 71, 49, 67, 84, 59, 82], sunrise: ['2026-11-28T05:12'], sunset: ['2026-11-28T17:31'], uv_index_max: [7.25]};
  const v = weatherView({current: {time: '2026-11-28T20:00', temperature_2m: 27.8, apparent_temperature: 30.7, weather_code: 0, is_day: 0}, hourly, daily});
  assert.equal(v.temp, 28); assert.equal(v.feels, 31); assert.equal(v.text, 'Céu limpo'); assert.equal(v.glyph, 'moon');
  assert.deepEqual([v.hi, v.lo, v.rain, v.uv, v.sunrise, v.sunset], [32, 27, 59, 7, '05:12', '17:31']);
  assert.equal(v.hours.length, 6); assert.equal(v.hours[0].label, '21h'); assert.equal(v.hours[3].label, '00h');   // vira o dia sem quebrar
  assert.equal(v.days.length, 5); assert.equal(v.days[0].label, 'Dom'); assert.equal(v.days[0].hi, 31);   // 29/11/2026 é domingo
  assert.equal(weatherView(null), null); assert.equal(weatherView(false), null); assert.equal(weatherView({current: {}}), null);
  const poor = weatherView({current: {time: '2026-11-28T20:00', temperature_2m: 25}});
  assert.deepEqual([poor.temp, poor.feels, poor.hi, poor.rain, poor.sunrise, poor.hours.length, poor.days.length], [25, null, null, null, null, 0, 0]);
});
test('D48: ícone e texto do tempo', () => {
  assert.equal(wxGlyph(0, 1), 'sun'); assert.equal(wxGlyph(0, 0), 'moon'); assert.equal(wxGlyph(2, 1), 'cloudsun'); assert.equal(wxGlyph(2, 0), 'cloud');
  assert.equal(wxGlyph(53), 'rain'); assert.equal(wxGlyph(81), 'rain'); assert.equal(wxGlyph(73), 'snow'); assert.equal(wxGlyph(95), 'bolt'); assert.equal(wxGlyph(45), 'fog'); assert.equal(wxGlyph(999), 'cloud');
  assert.equal(wxLabel(53), 'Garoa'); assert.equal(wxLabel(1234), '—');
});
test('D48: fase da Lua (referência: lua nova de 6/1/2000 e cheia por volta de 21/1/2000)', () => {
  const nova = moonInfo(new Date(Date.UTC(2000, 0, 6, 18, 14)));
  assert.deepEqual([nova.name, nova.illumination, nova.waxing], ['Lua nova', 0, true]);
  const cheia = moonInfo(new Date(Date.UTC(2000, 0, 6, 18, 14) + 14.765 * 86400000));
  assert.equal(cheia.name, 'Lua cheia'); assert.ok(cheia.illumination >= 99); assert.equal(cheia.toFull, 0);
  const quarto = moonInfo(new Date(Date.UTC(2000, 0, 6, 18, 14) + 7.38 * 86400000));
  assert.equal(quarto.name, 'Quarto crescente'); assert.ok(Math.abs(quarto.illumination - 50) <= 2);
  assert.ok(nova.toFull >= 14 && nova.toFull <= 15); assert.ok(nova.toNew === 30 || nova.toNew === 0);
  const velha = moonInfo(new Date(Date.UTC(2000, 0, 6, 18, 14) + 22 * 86400000)); assert.equal(velha.waxing, false);
});
test('D48: desenho da Lua (nova some, cheia é círculo, lado aceso muda com o hemisfério)', () => {
  assert.equal(moonPath(0.001).path, '');
  assert.match(moonPath(0.5).path, /^M0 -10A10 10 0 0 1 0 10A10\.00 10 0 0 1 0 -10Z$/);   // cheia: dois semicírculos
  assert.match(moonPath(0.125).path, /0 0 0 0 -10Z$/);   // crescente: terminador côncavo (sweep 0)
  assert.match(moonPath(0.375).path, /0 0 1 0 -10Z$/);   // gibosa: terminador convexo (sweep 1)
  assert.equal(moonPath(0.25, true).mirror, true); assert.equal(moonPath(0.25, false).mirror, false);   // crescente no sul acende a esquerda
  assert.equal(moonPath(0.75, true).mirror, false); assert.equal(moonPath(0.75, false).mirror, true);
});
test('D48: relógio de outro fuso junto ao de referência', () => {
  const inverno = Date.UTC(2026, 10, 28, 23, 5);   // 28/11 23:05 UTC = 20:05 em São Paulo, 18:05 em Nova York
  assert.deepEqual(zoneClock(inverno, 'America/New_York', 'America/Sao_Paulo'), {time: '18:05', day: 'hoje', diffHours: -2});
  const virada = Date.UTC(2026, 10, 29, 2, 30);   // 28/11 23:30 em São Paulo; já é 29/11 11:30 em Tóquio
  assert.equal(zoneClock(virada, 'Asia/Tokyo', 'America/Sao_Paulo').day, 'amanhã');
  assert.equal(zoneClock(Date.UTC(2026, 10, 28, 3, 30), 'America/New_York', 'America/Sao_Paulo').day, 'ontem');   // 00:30 em São Paulo, ainda 27/11 22:30 em Nova York
  assert.equal(zoneClock(Date.UTC(2026, 10, 28, 1, 30), 'America/Sao_Paulo', 'Asia/Tokyo').day, 'ontem');
});
test('D48/D49: Utilidades usa Horas (um cartão), Clima com próximos dias e Lua desenhada; sem sobra do teste A/B', () => {
  const source = alpha('app.js');
  assert.match(source, /function utilities\(d\)/);
  assert.match(source, /card\('Horas'/); assert.match(source, /card\('Lua'/); assert.match(source, /card\('Clima · '\+city/);
  assert.doesNotMatch(source, /__uv|ut-b|function moonPhase/);
  assert.doesNotMatch(source, /metric\('Nova York'|Clima · [A-Z]/);   // sem cidade fixa no código; o clima e o 1º relógio seguem o fuso do agente (não são mais cartões separados)
  assert.doesNotMatch(alpha('alpha-native.css'), /\.ut-b|\.ut-wrow|\.ut-wleft/);
});
test('D50: cor por tela — só tela conhecida com cor da paleta, nada cru no CSS', () => {
  assert.equal(SCREENS.length, 6); assert.equal(COLOR_CHOICES.length, 8);
  for (const [, , def] of SCREENS) assert.ok(COLOR_CHOICES.some(([, c]) => c === def), def);   // as cores de fábrica fazem parte da paleta
  assert.deepEqual(cleanHues({gaming: '#F2A0C4', daily: '#81dcb6', home: '#80a9ff'}), {gaming: '#f2a0c4', daily: '#81dcb6'});   // igual à de fábrica não conta como mudança
  assert.deepEqual(cleanHues({gaming: 'red', media: '#123456', deck: 'url(x)', foo: '#f2a0c4', ai: 7, home: '};body{display:none}'}), {});
  assert.deepEqual(cleanHues(null), {}); assert.deepEqual(cleanHues('x'), {}); assert.deepEqual(cleanHues([]), {});
  assert.equal(hueOfScreen({}, 'media'), '#b9a0ff'); assert.equal(hueOfScreen({media: '#f28b82'}, 'media'), '#f28b82'); assert.equal(hueOfScreen({}, 'nada'), '#80a9ff');
  assert.equal(colorCss({}), ''); assert.equal(colorCss({media: 'x'}), '');
  const css = colorCss({gaming: '#f2a0c4', ai: '#edba8a'});   // a cor de fábrica do AI Hub não gera regra
  assert.equal(css, '.pagebox[data-page=gaming],.nav[data-page=gaming],.subbar[data-page=gaming]{--accent:#f2a0c4;--ambient-rgb:242,160,196}');
});
test('D50: Aparência escolhe a cor de cada tela e restaura o padrão', () => {
  const source = alpha('app.js');
  assert.match(source, /data-action="cpick:\$\{key\}"/); assert.match(source, /data-action="chue:\$\{i\}"/); assert.match(source, /data-action="creset"/);
  assert.match(source, /Restaurar padrão/); assert.match(source, /colorCss\(pageHue\)/); assert.match(source, /id="dh-colors"|dh-colors/);
  assert.match(source, /kind==='chue'/); assert.match(source, /kind==='creset'/); assert.match(source, /write\('pageHue'/);
});
test('D51: agendaView — próximo, grupos por dia, dia inteiro em UTC, passado some, nada inventado', () => {
  const L = (d, h, m = 0) => new Date(2026, 10, d, h, m).getTime();   // horário local do aparelho (independe do fuso do teste)
  const now = L(28, 14, 0);
  const cal = {sources: 1, updated: now, errors: [], events: [
    {title: 'Passou', start: L(28, 9), end: L(28, 10), allDay: false, color: '#60a5fa'},
    {title: ' Reunião ', start: L(28, 14, 30), end: L(28, 15, 30), allDay: false, location: 'Sala 2', color: '#34d399'},
    {title: 'Em andamento', start: L(28, 13, 30), end: L(28, 14, 30), allDay: false, color: 'xyz'},
    {title: 'Feriado', start: Date.UTC(2026, 10, 28), end: Date.UTC(2026, 10, 29), allDay: true, color: '#f472b6'},   // dia 28 inteiro (UTC)
    {title: 'Amanhã cedo', start: L(29, 8), end: L(29, 9), allDay: false},
    {title: 'Madrugada', start: L(30, 23), end: L(31, 1), allDay: false},   // atravessa a meia-noite: mostra só o início
    {title: '', start: L(29, 1), end: L(29, 2)}, {title: 'sem fim', start: L(29, 3)}, null, 5]};
  const v = agendaView(cal, now);
  assert.equal(v.configured, true); assert.equal(v.error, false);
  assert.deepEqual(v.groups.map(g => g.label), ['Hoje', 'Amanhã', 'seg, 30/11']);   // 28/11/2026 é sábado
  assert.deepEqual(v.groups[0].items.map(x => x.title), ['Feriado', 'Em andamento', 'Reunião']);   // dia inteiro primeiro, depois por hora
  assert.equal(v.groups[0].items[0].time, 'Dia todo'); assert.equal(v.groups[0].items[1].time, '13:30–14:30'); assert.equal(v.groups[0].items[1].live, true);
  assert.equal(v.groups[0].items[1].color, '#60a5fa');   // cor inválida vira a padrão
  assert.deepEqual(v.groups[0].items.map(x => x.at), ['Dia todo', '13:30', '14:30']); assert.equal(v.groups[0].items[2].location, 'Sala 2'); assert.equal(v.groups[2].items[0].time, '23:00');
  assert.equal(v.total, 5); assert.equal(v.shown, 5); assert.deepEqual(v.marks.sort((a, b) => a - b), [28, 29, 30]);
  assert.deepEqual([v.next.title, v.next.when, v.next.live], ['Em andamento', 'agora', true]);
  const soon = agendaView({sources: 1, events: [{title: 'Dentista', start: now + 25 * 60000, end: now + 85 * 60000, allDay: false}]}, now);
  assert.deepEqual([soon.next.when, soon.next.time], ['em 25 min', soon.next.time]);
  assert.equal(agendaView({sources: 1, events: [{title: 'Jantar', start: L(28, 20), end: L(28, 22)}]}, now).next.when, 'hoje, 20:00');
  assert.equal(agendaView({sources: 1, events: [{title: 'Voo', start: L(30, 6), end: L(30, 8)}]}, now).next.when, 'seg, 30/11, 06:00');
  assert.equal(agendaView({sources: 1, events: [{title: 'Ontem inteiro', start: Date.UTC(2026, 10, 27), end: Date.UTC(2026, 10, 28), allDay: true}]}, now).total, 0);   // terminou ontem
  assert.equal(agendaView({sources: 1, events: [{title: 'Viagem', start: Date.UTC(2026, 10, 26), end: Date.UTC(2026, 10, 30), allDay: true}]}, now).groups[0].label, 'Hoje');   // começou antes e continua
});
test('D51: agendaView — sem agenda, sem eventos, com erro', () => {
  const now = Date.now();
  assert.deepEqual([agendaView(null, now).configured, agendaView({}, now).total, agendaView(undefined, now).next], [false, 0, null]);
  const none = agendaView({sources: 0, events: [], updated: now, errors: []}, now); assert.equal(none.configured, false);
  const empty = agendaView({sources: 2, events: [], updated: now, errors: []}, now); assert.equal(empty.configured, true); assert.equal(empty.groups.length, 0);
  const err = agendaView({sources: 1, events: [], errors: ['Casa: HTTP 404']}, now); assert.equal(err.error, true);
  assert.equal(agendaView({events: [{title: 'x', start: now + 1000, end: now + 2000}]}, now).configured, true);   // agente antigo sem "sources"
  const many = agendaView({sources: 1, events: Array.from({length: 30}, (_, i) => ({title: 'E' + i, start: now + (i + 1) * 3600000, end: now + (i + 1) * 3600000 + 1800000}))}, now, 6);
  const rows = many.groups.flatMap(g => g.items).length; assert.equal(rows, many.shown); assert.ok(rows + many.groups.length <= 6 && rows >= 3); assert.equal(many.total, 30);   // 6 linhas = títulos de dia + eventos
});
test('D51: Planner usa agendaView (próximo, dias, marcas) e explica quando não há agenda', () => {
  const source = alpha('app.js');
  assert.match(source, /agendaView\(data\('\/calendar'\)/); assert.match(source, /ag\.marks\.includes\(v\)/);
  assert.match(source, /Nenhuma agenda conectada/); assert.match(source, /Conecte a sua agenda \(Google Agenda\)/); assert.match(source, /connectBtn\('calendar','Conectar no PC'\)/); assert.match(source, /Sem compromissos nos próximos 14 dias/);
  assert.doesNotMatch(source, /Sem compromisso disponível|Sem eventos para exibir/);
  assert.doesNotMatch(source, /\.ics|webcal|calendar\.google/);   // o endereço secreto nunca passa pelo celular
});
test('toda a interface Alpha (app.js, data.js, icons.js, patch.js...) tem sintaxe válida de módulo', async () => {
  const {execFileSync} = await import('node:child_process'), fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = path.join(os.tmpdir(), 'alpha-syntax-' + process.pid); fs.mkdirSync(dir, {recursive: true});
  for (const name of fs.readdirSync(new URL('../../android/app/src/main/assets/www/alpha/', import.meta.url)).filter(n => n.endsWith('.js'))) {
    const copy = path.join(dir, name.replace(/\.js$/, '.mjs'));
    fs.copyFileSync(new URL('../../android/app/src/main/assets/www/alpha/' + name, import.meta.url), copy);
    assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', copy], {stdio: 'pipe'}), name);
  }
  fs.rmSync(dir, {recursive: true, force: true});
});
test('D53: Checklist só mostra e marca (sem digitar); sem conexão, botões "Conectar no PC" abrem a configuração no computador', () => {
  const source = alpha('app.js');
  assert.match(source, /function checklistBody\(\)/); assert.match(source, /nt\?\.connected===true/);
  assert.match(source, /data-ntask="\$\{esc\(t\.id\)\}"/);
  assert.match(source, /el\.blur\(\);command\('\/notion\/done\?id='\+encodeURIComponent\(el\.dataset\.ntask\)\+'&done='\+\(el\.checked\?1:0\)\)/);   // sem foco no checkbox o patch.js refaz o estado quando a lista reordena
  assert.match(source, /'\/calendar','\/feeds','\/push','\/notion\/tasks'/);
  assert.match(source, /slice\(0,6\)/); assert.match(source, /card\('Checklist',checklistBody\(\)/);
  // nada de digitar no celular: sem campo de nova tarefa, sem caixa de notas, sem rota de criar tarefa, sem lista local
  assert.doesNotMatch(source, /taskname|alpha-notes|\/notion\/add|data-task=|Nova tarefa|Escreva uma nota|local\('tasks'|local\('note'/);
  // botões de conectar: ação fixa (notion|calendar) que chama a rota do agente e avisa na tela
  assert.match(source, /connectBtn\('notion','Conectar no PC'\)/);
  assert.match(source, /kind==='connect'&&\(key==='notion'\|\|key==='calendar'\)/);
  assert.match(source, /command\('\/connect\/open\?what='\+key\)/);
  assert.doesNotMatch(source, /api\.notion\.com|notion\.so|secret_|ntn_/);   // nem endereço nem token do Notion no celular
});
test('library: newest played first, entries without id ignored, unknown last-played goes last', () => {
  const list = [{id: '1', name: 'A', lastPlayed: 10}, {id: '2', name: 'B', lastPlayed: 30}, {id: '3', name: 'C', lastPlayed: 20}, {name: 'sem id'}, null, {id: '4', name: 'D'}];
  assert.deepEqual(libraryGames(list).map(x => x.id), ['2', '3', '1', '4']);
  assert.deepEqual(libraryGames(undefined), []);
  assert.equal(list.length, 6);   // não altera a lista original
});
test('last played: Portuguese, never negative, never invented', () => {
  const now = Date.UTC(2026, 10, 27, 12, 0), sec = now / 1000, day = 86400;
  assert.equal(playedAgo(sec - 30, now), 'há pouco');
  assert.equal(playedAgo(sec + 600, now), 'há pouco');
  assert.equal(playedAgo(sec - 2 * 3600 - 5, now), 'há 2 h');
  assert.equal(playedAgo(sec - 3 * day, now), 'há 3 d');
  assert.equal(playedAgo(sec - 40 * day, now), 'há 1 mês');
  assert.equal(playedAgo(sec - 75 * day, now), 'há 2 meses');
  assert.equal(playedAgo(sec - 800 * day, now), 'há 2 anos');
  for (const none of [0, null, undefined, NaN, '123']) assert.equal(playedAgo(none, now), 'nunca jogado');
});
test('game size and download state: pt-BR numbers, "—" when unknown, state label only when not ready', () => {
  assert.equal(sizeText(77.2), '77,2 GB');
  assert.equal(sizeText(0.8), '0,8 GB');
  assert.equal(sizeText(169), '169 GB');
  assert.equal(sizeText(1234.5), '1.234,5 GB');
  for (const none of [0, -1, null, undefined, NaN]) assert.equal(sizeText(none), '—');
  assert.equal(gameStatus('ready'), '');
  assert.equal(gameStatus(undefined), '');
  assert.equal(gameStatus('updating', 0.42), 'Atualizando 42%');
  assert.equal(gameStatus('updating', null), 'Atualizando');
  assert.equal(gameStatus('paused', 0.5), 'Em pausa 50%');
  assert.equal(gameStatus('update'), 'Atualização pendente');
});
test('cover glow hue: from the average colour, nothing for grey covers', () => {
  assert.equal(hueOf(1, 0, 0), 0);
  assert.equal(hueOf(0, 1, 0), 120);
  assert.equal(hueOf(0, 0, 1), 240);
  assert.equal(hueOf(0.5, 0.5, 0.52), undefined);
});
test('Gaming › Biblioteca (B1): big covers, time and size, 4 per page, no star, no "Bloqueado", static effects only', () => {
  const source = alpha('app.js'), css = alpha('alpha-native.css');
  assert.doesNotMatch(source, /★|☆|Bloqueado|favorites|'fav'|fav:/);
  assert.match(source, /class="lib-grid"/);
  assert.match(source, /libpage:/);
  assert.match(source, /Somente visualização/);
  assert.match(source, /launch:/);   // abrir jogo continua só pelo botão que pede confirmação (action 'launch' → modal)
  const block = css.slice(css.indexOf('/* Biblioteca'), css.indexOf('/* fim Biblioteca'));
  assert.ok(block.length > 200, 'bloco de estilos da biblioteca ausente');
  assert.match(block, /\.lib-card/);
  assert.match(block, /\[data-mode=flat\] \.lib-card/);   // modo Performance: sem brilho
  assert.doesNotMatch(block, /animation|@keyframes|backdrop-filter|filter:\s*blur/);   // efeito parado, sem custo contínuo no J7
});
test('Biblioteca: uma falha momentânea de rede não esvazia a tela (fica a última lista boa enquanto o PC está conectado)', () => {
  assert.match(alpha('app.js'), /\['\/steam\/library','\/notion\/tasks','\/calendar'\]\.includes\(p\)\|\|!cache\.online\|\|!cache\.api\[p\]/);   // D54: vale também para o Notion e a Agenda
  assert.match(alpha('app.js'), /if\(busy\|\|!cache\.online\)\{el\.checked=!el\.checked;return;\}/);   // toque com outro comando em andamento é desfeito, não perdido
  assert.match(alpha('app.js'), /artHues\.set\(url,result\.hue\?\?152\)/);
});
test('Biblioteca: o rodapé ocupa a largura toda do cartão também quando o cartão é um <button> (no WebView 106 ele encolhia para o texto)', () => {
  const css = alpha('alpha-native.css');
  const foot = css.match(/\.lib-foot\{[^}]*\}/)[0];
  assert.match(foot, /width:100%/);
  assert.match(foot, /box-sizing:border-box/);
});
test('network speed: units that match the size (B/s, KB/s, MB/s), "—" when unknown, never a fake zero for real traffic', () => {
  assert.equal(rateText(0), '0 B/s');
  assert.equal(rateText(812), '812 B/s');
  assert.equal(rateText(14067), '14 KB/s');
  assert.equal(rateText(999400), '999 KB/s');
  assert.equal(rateText(999600), '1 MB/s');
  assert.equal(rateText(1250000), '1,3 MB/s');
  assert.equal(rateText(48500000), '48,5 MB/s');
  for (const none of [null, undefined, NaN, -5, '12']) assert.equal(rateText(none), '—');
});
test('Gaming › Detalhado follows V3.1: 12 indicators (FPS, lows, GPU, CPU, RAM, power, clock) and one chart; nothing clipped on top', () => {
  const source = alpha('app.js'), css = alpha('visual.css');
  const block = source.slice(source.indexOf('function advancedView'), source.indexOf('function mediaLayout'));
  assert.ok(block.length > 300, 'advancedView ausente');
  assert.match(block, /class="advanced grid g4"/);
  assert.match(block, /advance-chart/);
  for (const name of ['FPS', 'Frametime', 'Média', '1% low', '0,1% low', 'GPU', 'GPU °C', 'VRAM', 'CPU', 'RAM', 'Potência', 'Frequência']) assert.ok(block.includes(`tile('${name}'`), name);
  assert.doesNotMatch(block, /gamehero/);   // o cartão grande do topo era o que ficava cortado
  assert.match(source, /rateText\(pc\.netDownBps\)/);
  assert.match(css, /\.advanced \.card\{padding:7px\}/);
});
test('Detalhado: a linha pequena do indicador não usa a classe .sub (é a da barra de abas e herdava position:absolute)', () => {
  const source = alpha('app.js');
  const block = source.slice(source.indexOf('function advancedView'), source.indexOf('function mediaLayout'));
  assert.doesNotMatch(block, /class="sub"/);
  assert.match(block, /class="tsub"/);
  assert.match(alpha('alpha-native.css'), /\.advanced \.tsub\{/);
});
import {quotaLabel, quotaLevel, renewIn, updatedText, ctxPercent, sessionTitle, sessionState} from '../../android/app/src/main/assets/www/alpha/data.js';
test('AI Hub D31: rótulo, nível e renovação das cotas vêm do agente, sem zero inventado', () => {
  assert.equal(quotaLabel({windowSec: 18000}), 'Sessão de 5 h');
  assert.equal(quotaLabel({windowSec: 604800}), 'Semana');
  assert.equal(quotaLabel({label: 'Weekly'}), 'Semana');
  assert.equal(quotaLevel({percent: 10}), 'normal');
  assert.equal(quotaLevel({percent: 74}), 'normal');
  assert.equal(quotaLevel({percent: 75}), 'warning');
  assert.equal(quotaLevel({percent: 20, severity: 'warning'}), 'warning');
  assert.equal(quotaLevel({percent: 95}), 'critical');
  assert.equal(quotaLevel({}), null);
  assert.equal(quotaLevel({percent: null}), null);
  const now = 1_000_000_000_000;
  assert.equal(renewIn(now + 33 * 60000, now), '33 min');
  assert.equal(renewIn(now + 108 * 60000, now), '1 h 48 min');
  assert.equal(renewIn(now + (2 * 24 + 21) * 3600000, now), '2 d 21 h');
  assert.equal(renewIn(now - 1000, now), 'agora');
  assert.equal(renewIn(null, now), '');
  assert.equal(ctxPercent({lastInput: 110583, contextWindow: 475000}), 23);
  assert.equal(ctxPercent({lastInput: 5}), null);
  assert.equal(updatedText(null), '');
});
test('AI Hub D31: sessões — título do Codex pelo projeto e estados em português', () => {
  assert.equal(sessionTitle({tool: 'codex', project: 'https-github-com-dono-simpmusic'}), 'simpmusic');
  assert.equal(sessionTitle({tool: 'claude', name: 'handoff-alpha-01', project: 'x'}), 'handoff-alpha-01');
  assert.equal(sessionTitle({}), 'Sessão');
  assert.deepEqual(sessionState({status: 'busy'}), {text: 'Trabalhando', tone: 'ok'});
  assert.equal(sessionState({status: 'idle'}).text, 'Parado');
  assert.equal(sessionState({status: 'waiting'}).text, 'Aguardando você');
  assert.equal(sessionState({}).text, 'Indisponível');
});
test('AI Hub D31: anéis, estado vazio e ação de aprovação preservada', () => {
  const source = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(source, /function ahRing\(/);
  assert.match(source, /stroke-dasharray/);
  assert.match(source, /decision:allow:'\+a\.id/);
  assert.match(source, /decision:deny:'\+a\.id/);
  assert.match(source, /Nenhum pedido de aprovação/);
  assert.match(alpha('icons.js'), /shield:/);
  assert.match(css, /D31 \(27\/11\/2026\)/);
  assert.doesNotMatch(source.slice(source.indexOf('function ahRing'), source.indexOf('function deck')), /class="value"/);
});

test('D32: Multimídia › Playlists (públicas do YouTube Music como reserva), ações e sem credencial', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(app, /media:\{player:'Player',playlists:'Playlists',mixer:'Mixer e saída',video:'Vídeo'\}/);
  for (const needle of ["'/simpmusic/state'", "'/simpmusic/img?u='", "'/simpmusic/playlist?id='", 'plopen:', 'plback', "action('plpage:'"]) assert.ok(app.includes(needle), 'falta: ' + needle);
  assert.doesNotMatch(app, /simpv|simpopen|simpQueue|\/simpmusic\/play\?/);    // o SimpMusic foi removido: nada o abre nem lê a fila dele
  assert.match(css, /D32 \(27\/11\/2026\)/);
  assert.doesNotMatch(app, /sapisid|netscapeCookie|cookie/i);               // a interface nunca toca em sessão de conta
});
test('D33: aba Vídeo mostra a janela do navegador por quadros, só com a aba aberta, e não toca na rede fora do painel', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(app, /request\('\/screen\/frame\?w=900&q=52&crop='/);
  assert.match(app, /view==='video'&&!document\.hidden&&!resting\(\)/);        // o laço para quando a aba fecha, a tela apaga ou o repouso abre
  assert.match(app, /if\(view==='video'\)return videoView\(\)/);
  assert.match(app, /vcrop/);
  assert.doesNotMatch(app, /Transmissão experimental independente/);           // o aviso antigo saiu
  assert.match(css, /D33 \(27\/11\/2026\)/);
  assert.doesNotMatch(app, /getDisplayMedia|MediaRecorder/);                    // nada de gravar: só mostrar
});
test('D34: progresso estimado do SimpMusic (barra sem busca) e posição que anda entre as leituras', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(app, /const posNow=m=>/);
  assert.match(app, /pb-noseek[^`]*\$\{fill\}/);                         // barra de progresso mesmo sem busca
  assert.match(app, /setTimeout\(refresh,550\)/);                         // relê o estado logo depois de um comando de mídia
  assert.match(css, /\.pb-noseek i\{/);
});
test('D36: Vídeo = só a imagem do player do navegador, com o som no PC (nada de player do YouTube no celular, link nem pausar o PC)', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(app, /crop='\+vid\.crop/);
  assert.match(app, /vid\.crop==='video'\?'full':'video'/);
  assert.match(app, /Só o vídeo/);
  assert.doesNotMatch(app, /youtube\.com\/embed|\/video\/link|\/video\/current|Ver no celular|Link copiado/);
  assert.doesNotMatch(app, /command\('\/media\/playpause'\)/);   // abrir a aba nunca pausa o vídeo do PC
  assert.match(css, /D33 \(27\/11\/2026\)/);
});
test('D37: playlists e fila do ytmdesktop (Companion Server), com o SimpMusic como reserva', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  for (const needle of ["'/ytm/state'", "'/ytm/playlists'", "'/ytm/play?list='", "'/ytm/play?v='", 'ytmplay:', 'ytmv:', 'Tocar playlist', "m?.app==='YT Music'"]) assert.ok(app.includes(needle), 'falta: ' + needle);
  assert.match(app, /const useYtm=\(\)=>ytmList\(\)\.connected===true/);
  assert.match(app, /q\.items\?\.length\?q\.items\.slice\(Math\.max\(0,q\.at\+1\)\):\(q\.mix\|\|\[\]\)/);   // sem fila própria mostra o mix
  assert.match(css, /D37/);
  assert.doesNotMatch(app, /ytmd-token|9863/);                                                          // o token e a porta ficam só no agente
});
test('D38: jogo sem capa do Steam mostra o ícone do executável (ou o controle), nunca a nota musical', () => {
  const app = alpha('app.js');
  const block = app.slice(app.indexOf('function gameLayout'), app.indexOf('function fpsGraph'));
  assert.match(block, /stats\?\.g\?\.icon/);
  assert.match(block, /symbol\('gaming'\)/);
  assert.doesNotMatch(block, /symbol\('media'\)/);
  assert.ok(block.includes('data:image'));       // só aceita imagem em data URI
});
test('D40: jogo fora da Steam na Biblioteca = cartão só de leitura com o ícone do programa e o FPS médio', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  const block = app.slice(app.indexOf('function libCard'), app.indexOf('function libraryView'));
  assert.match(block, /x\.other===true/);
  assert.ok(block.includes('data:image\\/png;base64'));                  // só aceita PNG em data URI
  assert.match(block, /FPS médio/);
  assert.match(block, /Fora da Steam/);
  assert.match(block, /allow&&!other\?`<button/);                        // nunca vira botão de abrir: o agente não sabe iniciá-lo
  assert.match(css, /\.lib-cover \.lib-gicon img/);
});
test('D41: Mixer com porcentagem e saída em uso, Foco com − e +, Deck sem blocos gigantes, Daily em dourado', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(app, /class="mx-row"/);
  assert.match(app, /aria-pressed="\$\{on\}"/);                       // a saída em uso aparece marcada
  assert.match(app, /fstep:\$\{key\}:\$\{-step\}/);                    // − e + no lugar da caixa de número
  assert.doesNotMatch(app, /type="number"/);
  assert.match(app, /if\(kind==='fstep'\)/);
  assert.match(css, /\.deckgrid\{align-content:start;grid-auto-rows:minmax\(72px,96px\)\}/);
  assert.match(css, /\.subbar\[data-page=daily\]\{--accent:#e6c36a/);
  assert.match(app, /swRow\('Cor por tela'/);        // Aparência: chave real + prévia das cores
  assert.match(app, /if\(kind==='colors'\)/);
  assert.match(css, /\.app\.mono \.pagebox/);
});
test('D42: Ajustes tem ícone de engrenagem e a barrinha de "tela atual" como as outras telas do menu', () => {
  const app = alpha('app.js'), icons = alpha('icons.js');
  assert.match(app, /querySelectorAll\('\[data-page\],\[data-action=settings\]'\)/);
  assert.match(app, /page==='settings'/);
  const gear = icons.slice(icons.indexOf('settings:'));
  assert.ok(gear.startsWith("settings:'M12.22 2h-.44"));      // dentes da engrenagem + círculo central (não os raios de um sol)
  assert.doesNotMatch(gear.slice(0, 60), /M12 2v4m0 12v4/);
});
test('D43: Home disposição B: relógio+frase+métricas em cima, player em faixa alta embaixo com controles menores e métricas ainda abrem o hardware', () => {
  const app = alpha('app.js'), css = alpha('alpha-native.css');
  assert.match(app, /function homePlayer\(\)/);
  assert.match(app, /class="hb"><div class="hb-top">/);
  assert.match(app, /\$\{homePlayer\(\)\}/);
  assert.match(app, /metric\('CPU',displayNumber\(pc\.cpu,'%'\),true\)/);    // true = botão que abre o hardware
  assert.match(app, /id="hseek"/);
  assert.match(app, /el\.id==='seek'\|\|el\.id==='hseek'/);                  // buscar pela Home chama o mesmo comando
  assert.match(css, /\.hb-player \.hp-ctl \.ctrl\{width:42px;height:42px/);   // botões menores que na proposta (50/68)
  assert.match(css, /\.hb-player \.hp-ctl \.ctrl\.mainplay\{width:56px;height:46px\}/);
});
test('D45: o gráfico de FPS não é achatado por um pico isolado (teto = 95% das amostras + folga)', () => {
  const app = alpha('app.js');
  const block = app.slice(app.indexOf('function fpsGraph'), app.indexOf('function advancedView'));
  assert.match(block, /Math\.floor\(0\.95\*\(sorted\.length-1\)\)/);
  assert.match(block, /Math\.min\(value,max\)/);
  assert.doesNotMatch(block, /Math\.max\(\.\.\.stats\.hist,1\)/);
});
