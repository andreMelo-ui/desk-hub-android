import {ago, claudeNews, ctxPercent, cryptoQuote, displayNumber, esc, fxQuote, gameStats, gameStatus, githubRows, greeting, hueOf, libraryGames, marketTile, pickStories, playedAgo, present, quoteOfPeriod, quotaLabel, quotaLevel, rateText, renewIn, sessionState, sessionTitle, safeItems, sizeText, time, updatedText, weatherView, moonInfo, moonPath, zoneClock, SCREENS, COLOR_CHOICES, cleanHues, colorCss, agendaView} from './data.js';
import {PERIOD_QUOTES, QUOTES} from './quotes.js';
import {icons} from './icons.js';
import {patch} from './patch.js';

const host = location.protocol === 'https:' && window.parent !== window ? window.parent.DeskHubAlpha : null;
const request = host?.request ?? (async (path, method='GET') => {
  const response=await fetch('/hub-api'+path,{method,cache:'no-store'});
  if(!response.ok) throw Error('HTTP '+response.status);
  return (response.headers.get('content-type')||'').includes('json') ? response.json() : response.text();
});
const asset = host?.asset ?? (path=>'/hub-api'+path);
const $ = id=>document.getElementById(id);
const app=$('app'), content=$('content'), sub=$('sub');
const labels={home:'Home',gaming:'Gaming',media:'Multimídia',ai:'AI Hub',deck:'Control Deck',daily:'Daily'};
const tabs={gaming:{library:'Biblioteca',simple:'Compacto',advanced:'Detalhado'},media:{player:'Player',playlists:'Playlists',mixer:'Mixer e saída',video:'Vídeo'},ai:{quota:'Cotas',sessions:'Sessões',approvals:'Aprovações'},daily:{planner:'Planner',focus:'Foco',utilities:'Utilidades',news:'News'},settings:{appearance:'Aparência',idle:'Repouso',link:'Conexão'}};
const cache={api:{},state:null,online:false,transport:''};
let page='home',view='',messageTimer,activity=Date.now(),offered=null,offeredAt=Date.now(),busy=false,inflight=false,lastStatus='';
let motion=local('motion',!matchMedia('(prefers-reduced-motion:reduce)').matches),mode=local('mode','studio'),pageColors=local('pageColors',true),pageHue=cleanHues(local('pageHue',{})),colorPick='home',colorsKey='';
let ambientClock=local('ambientClock',true),idleSeconds=local('idleSeconds',180);
const focus=local('focus',{phase:'work',durations:{work:25,short:5,long:15},cycles:4,count:0,left:1500000,end:null,history:[]});
const phases={work:'Foco',short:'Pausa curta',long:'Pausa longa'};
function local(key,fallback){try{return JSON.parse(localStorage.getItem('desk-alpha:'+key))??fallback;}catch{return fallback;}}
function write(key,value){try{localStorage.setItem('desk-alpha:'+key,JSON.stringify(value));}catch{/* device policy */}}
const button=(label,action,cls='smallbtn',disabled=false)=>`<button class="${cls}" data-action="${esc(action)}"${disabled?' disabled':''}>${esc(label)}</button>`;
const navIcon=(icon,label,action,cls='ctrl',disabled=false)=>`<button class="${cls}" data-action="${esc(action)}" aria-label="${esc(label)}"${disabled?' disabled':''}>${symbol(icon)}</button>`;
const card=(title,body,cls='')=>`<div class="card ${cls}"><div class="label accent">${esc(title)}</div>${body}</div>`;
const text=value=>`<div class="alpha-row">${esc(value)}</div>`;
const empty=message=>`<div class="alpha-row muted">${esc(message)}</div>`;
const row=(name,value)=>`<div class="alpha-row flex between"><span>${esc(name)}</span><span class="muted">${esc(value)}</span></div>`;
const metric=(name,value,details=false)=>details ? `<button class="card metric alpha-card-link" data-action="hardware"><div class="label">${esc(name)}</div><div class="value">${esc(value)}</div></button>` : card(name,`<div class="value">${esc(value)}</div>`);
// Capas e arte de álbum: cada imagem é baixada uma vez e guardada na memória (blob:). Antes cada troca de tela criava <img>
// novos que baixavam tudo de novo pelo túnel e as capas "pipocavam" uma a uma. Sem a imagem ainda, mostra o ícone.
const artCache=new Map(), artHues=new Map(), ART_MAX=48, ART_PX=180, COVER_PX=300;
let artTimer=0;
// A capa chega com 300×450 px e é mostrada com ~90×135: reduzida uma vez (decodifica e reduz fora da thread principal), cada
// exibição seguinte decodifica uma imagem pequena em vez de uma grande (no J7 isso era parte do engasgo da primeira visita).
async function shrink(blob,px=ART_PX){
  try{
    const bitmap=await createImageBitmap(blob,{resizeWidth:px,resizeQuality:'medium'});
    const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close?.();
    // matiz da cor média da imagem, calculado uma vez por imagem (8×8 px): é o brilho da borda das capas da biblioteca
    let hue;
    try{const tiny=document.createElement('canvas');tiny.width=tiny.height=8;const t=tiny.getContext('2d');t.drawImage(canvas,0,0,8,8);const p=t.getImageData(0,0,8,8).data;let r=0,g=0,b=0;for(let i=0;i<p.length;i+=4){r+=p[i];g+=p[i+1];b+=p[i+2];}hue=hueOf(r/16320,g/16320,b/16320);}catch{/* sem brilho */}
    const type=blob.type==='image/png'?'image/png':'image/jpeg';
    return {blob:await new Promise(resolve=>canvas.toBlob(resolve,type,.85))||blob,hue};
  }catch{return {blob};}
}
function artUrl(url,px=ART_PX){
  if(!url||!host)return url;
  const hit=artCache.get(url);
  if(typeof hit==='string'){artCache.delete(url);artCache.set(url,hit);return hit;}   // mais recente por último
  if(hit===undefined){
    artCache.set(url,null);
    fetch(url).then(r=>r.ok?r.blob():null).then(blob=>blob&&shrink(blob,px)).then(result=>{
      if(!result){artCache.set(url,false);setTimeout(()=>artCache.delete(url),60000);return;}
      artCache.set(url,URL.createObjectURL(result.blob));
      artHues.set(url,result.hue??152);   // capa sem cor própria (cinza): brilho no verde do Gaming
      for(const [key,value] of artCache){if(artCache.size<=ART_MAX)break;if(typeof value==='string')URL.revokeObjectURL(value);artCache.delete(key);artHues.delete(key);}
      clearTimeout(artTimer);artTimer=setTimeout(()=>{for(const box of boxes.values())box.__html=null;render();},120);
    }).catch(()=>{artCache.set(url,false);setTimeout(()=>artCache.delete(url),60000);});
  }
  return null;
}
const cover=(url,cls='album',px)=>{const src=artUrl(url,px);return `<div class="${cls}">${src ? `<img class="alpha-art" src="${esc(src)}" alt="" decoding="async">` : symbol('media')}</div>`;};
function symbol(icon){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[icon]||icons.deck}"/></svg>`;}
function data(path){return cache.api[path]??{};}
function numbers(){return cache.state?.pc??{};}
function audio(){return cache.state?.audio??{};}
let mediaAt=0, ytmWarned=false;
function media(){return cache.online?(data('/media').media??cache.state?.media??null):null;}
// posição de agora: a lida + a idade da leitura + o tempo desde que chegou (o dado só é buscado a cada ~1 s)
const posNow=m=>{const p=(m?.posMs??0)+(m?.playing?(m.ageMs??0)+Math.max(0,Date.now()-mediaAt):0);return m?.durMs>0?Math.min(p,m.durMs):p;};
function dateText(value,options){return value ? new Intl.DateTimeFormat('pt-BR',options).format(new Date(value)) : '—';}
const linkName=()=>{const tr=cache.transport.toUpperCase();return tr.includes('USB')?'USB':tr.includes('WI')||tr.includes('LAN')?'Wi-Fi':cache.online?'Conectado':'Sem conexão';};
function writeStatus(at=Date.now()) {
  const name=linkName();
  const markup=`<span class="dot" data-online="${cache.online}"></span>${name}${button('Repouso','idle')}`;
  if(lastStatus!==markup){$('status').innerHTML=markup;lastStatus=markup;}
  const clock=dateText(at,{hour:'2-digit',minute:'2-digit'}); 
  for(const el of document.querySelectorAll('[data-clock]')) if(el.textContent!==clock)el.textContent=clock;
  const progress=$('seek'), m=media();
  if(progress&&document.activeElement!==progress&&m?.durMs>0){progress.value=String(Math.min(m.durMs,m.posMs||0));}
  const hprog=$('hseek');
  if(hprog&&document.activeElement!==hprog&&m?.durMs>0){hprog.value=String(Math.min(m.durMs,m.posMs||0));}
}
// A direção da troca segue o menu lateral: item mais abaixo = a tela nova sobe; mais acima = desce. Subpágina: esquerda/direita.
function go(next, detail, dir) {
  blurInside();
  const from=pageOrder.indexOf(page), to=pageOrder.indexOf(next);
  const nextView=detail??Object.keys(tabs[next]??{})[0]??'';
  pendingDir=dir??(to>from?'up':to<from?'down':nextView===view?'fade':viewDir(nextView));
  page=next;view=nextView;
  if(next==='settings')wallpapers=host?.wallpapers?.()??[];
  render(true);
  later(refresh);
}
// o que vem da rede (JSON, imagens) chega depois do movimento: processar no meio do deslizar viraria travada
const later=fn=>{const wait=animUntil-performance.now();if(wait>0)setTimeout(fn,wait+20);else fn();};
const viewDir=next=>{const keys=Object.keys(tabs[page]??{});return keys.indexOf(next)>keys.indexOf(view)?'left':keys.includes(view)&&keys.includes(next)?'right':'fade';};
function blurInside(){const el=document.activeElement;if(el&&el!==document.body&&content.contains(el))el.blur();}
function mediaCard(compact=false){
  const m=media(), a=audio(), art=m?.artId?asset('/art?id='+encodeURIComponent(m.artId)):null;
  const vol=present(a.volume)?a.volume:null;
  const volume=`<div class="volume-inline">${navIcon(a.muted?'mute':'volume',a.muted?'Reativar áudio':'Silenciar','mute','ctrl volume-icon',vol==null)}<input type="range" class="range alpha-seek" id="volume" min="0" max="100" value="${vol??0}" aria-label="Volume"${vol==null?' disabled':''}><span>${displayNumber(vol,'%')}</span></div>`;
  const controls=`${navIcon('prev','Anterior','prev','ctrl',!m)}${navIcon(m?.playing?'pause':'play',m?.playing?'Pausar':'Reproduzir','playpause','ctrl mainplay',!m)}${navIcon('next','Próxima','next','ctrl',!m)}`;
  const info=`${cover(art,compact?'album':'album big')}<div class="grow"><div class="title">${esc(m?.title||'Sem reprodução')}</div><div class="muted">${esc([m?.artist,m?.app].filter(Boolean).join(' · ')||'Aguardando uma sessão de mídia')}</div></div>`;
  if(compact)return `<div class="card music">${info}${controls}${volume}</div>`;
  const seek=m?.canSeek&&m.durMs>0?`<input class="range alpha-seek" type="range" id="seek" min="0" max="${m.durMs}" value="${m.posMs??0}" aria-label="Progresso">`:'';
  const spotify=data('/controls/spotify/state');
  const next=m?.app==='Spotify'&&Array.isArray(spotify.queue)?spotify.queue.slice(0,5):[];
  const lists=m?.app==='Spotify'&&Array.isArray(spotify.playlists)?spotify.playlists.slice(0,4):[];
  // Player (proposta B, 27/11): capa 112 px + fonte/título em até 2 linhas/artista; progresso com o tempo nas pontas; Anterior/Play/Próxima
  // CENTRALIZADOS; volume em linha própria; "A seguir" ao lado, com estado vazio desenhado quando a fonte não tem fila.
  const top=`<div class="pb-top">${cover(art,'album pb-art')}<div class="pb-info"><div class="pb-src">${esc(m?.app||'Multimídia')}</div><div class="title pb-title">${esc(m?.title||'Sem reprodução')}</div><div class="pb-artist">${esc(m?m.artist||'':'Nada tocando no PC')}</div></div></div>`;
  const pos=posNow(m), fill=m?.durMs>0?`<i style="width:${Math.min(100,pos*100/m.durMs).toFixed(1)}%"></i>`:'';
  const prog=`<div class="pb-prog"><span>${time(pos)}</span>${seek||`<div class="pb-noseek"${m?.estimated?' title="estimado"':''}>${fill}</div>`}<span>${m?.durMs?time(m.durMs):'—'}</span></div>`;
  const yq=m?.app==='YT Music'?ytmNext():null;
  const rows=m?.app==='YT Music'?(yq||[]).slice(0,5).map(simpRow).join(''):next.map(x=>text(x.title??x.name)).join('')+lists.map(x=>text(x.name)).join('');
  const hint=m?.app==='Spotify'?'Conecte o Spotify nas configurações do PC para ver a fila e as playlists.':m?.app==='YT Music'?(ytm().waiting?'Clique em ▶ uma vez no ytmdesktop (só na primeira vez).':yq?'Fim da fila.':'Ligue o Companion Server do ytmdesktop para ver a fila.'):'A fila aparece quando a fonte de mídia informar uma.';
  const queue=rows?card('A seguir',rows,'pb-queue'):`<div class="card pb-queue pb-empty">${symbol('queue')}<div class="pb-empty-title">A seguir</div><div>${esc(hint)}</div></div>`;
  return `<div class="pb"><div class="card pb-main">${top}${prog}<div class="media-controls pb-ctl">${controls}</div>${volume}</div>${queue}</div>`;
}
// Home (D43, disposição B escolhida em 28/11): em cima relógio, frase e 4 métricas compactas; embaixo o player em faixa alta, com a capa grande,
// título/artista, progresso e controles um pouco menores (42/56 px) + volume na mesma linha. As métricas continuam abrindo o detalhe de hardware.
function homePlayer(){
  const m=media(), a=audio(), art=m?.artId?asset('/art?id='+encodeURIComponent(m.artId)):null;
  const vol=present(a.volume)?a.volume:null, pos=posNow(m);
  const fill=m?.durMs>0?`<i style="width:${Math.min(100,pos*100/m.durMs).toFixed(1)}%"></i>`:'';
  const seek=m?.canSeek&&m.durMs>0?`<input class="range alpha-seek" type="range" id="hseek" min="0" max="${m.durMs}" value="${m.posMs??0}" aria-label="Progresso">`:`<div class="pb-noseek">${fill}</div>`;
  const prog=`<div class="hp-prog"><span>${time(pos)}</span>${seek}<span>${m?.durMs?time(m.durMs):'—'}</span></div>`;
  const controls=`<div class="hp-ctl">${navIcon('prev','Anterior','prev','ctrl',!m)}${navIcon(m?.playing?'pause':'play',m?.playing?'Pausar':'Reproduzir','playpause','ctrl mainplay',!m)}${navIcon('next','Próxima','next','ctrl',!m)}</div>`;
  const volume=`<div class="hp-vol">${navIcon(a.muted?'mute':'volume',a.muted?'Reativar áudio':'Silenciar','mute','ctrl volume-icon',vol==null)}<input type="range" class="range alpha-seek" id="volume" min="0" max="100" value="${vol??0}" aria-label="Volume"${vol==null?' disabled':''}><span>${displayNumber(vol,'%')}</span></div>`;
  return `<div class="card hb-player">${cover(art,'album hp-art',COVER_PX)}<div class="hp-col"><div class="pb-src">${esc(m?.app||'Multimídia')}</div><div class="title hp-title">${esc(m?.title||'Sem reprodução')}</div><div class="hp-artist">${esc(m?m.artist||'':'Aguardando uma sessão de mídia')}</div>${prog}<div class="hp-row">${controls}${volume}</div></div></div>`;
}
function home(){
  const now=Date.now(), d=new Date(now), pc=numbers(), gpu=pc.gpu??{};
  const quote=quoteOfPeriod(d,QUOTES,PERIOD_QUOTES);
  const title=greeting(d);
  if(view==='hardware')return `<div class="alpha-buttons">${button('Voltar','home')}</div><div class="grid g3">${metric('CPU',displayNumber(pc.cpu,'%'))}${metric('GPU',displayNumber(gpu.util,'%'))}${metric('RAM',displayNumber(pc.ramUsedGb,' GB'))}${metric('Temperatura GPU',displayNumber(gpu.temp,' °C'))}${metric('VRAM',displayNumber(gpu.vramUsed,' GB'))}${metric('Potência GPU',displayNumber(gpu.power,' W'))}</div>`;
  return `<div class="hb"><div class="hb-top"><div class="card hb-clock"><div class="label">${esc(title)}</div><div class="clock" data-clock>${dateText(now,{hour:'2-digit',minute:'2-digit'})}</div><div class="label">${esc(dateText(now,{weekday:'long',day:'numeric',month:'long'}))}</div></div><div class="card hb-quote"><div class="quote"><div class="quote-text">“${esc(quote.text)}”</div><div class="quote-author">— ${esc(quote.author)}</div></div></div><div class="hb-met">${metric('CPU',displayNumber(pc.cpu,'%'),true)}${metric('GPU',displayNumber(gpu.util,'%'),true)}${metric('RAM',displayNumber(pc.ramUsedGb,' GB'),true)}${metric('Internet',rateText(pc.netDownBps),true)}</div></div>${homePlayer()}</div>`;
}
function gameInfo(){
  const lib=data('/steam/library'), push=host?.snapshot()?.push??data('/push');
  let record=push.game??push.items?.game;
  if(Array.isArray(push.items))record=push.items.find(item=>item.key==='game');
  return {lib,stats:gameStats(record,lib.running),active:lib.games?.find(x=>String(x.id)===String(lib.running))};
}
// Biblioteca (Gaming › Biblioteca): 4 capas inteiras por página, com "há quanto tempo" e tamanho embaixo (o título já está na capa).
// Sem estrela de favoritos e sem botão desabilitado em cada jogo: o aviso "Somente visualização" aparece uma vez na linha das abas; com "abrir jogo pelo celular" ligado
// no agente, a capa vira botão e o toque pede confirmação (action 'launch' → modal) antes de abrir qualquer coisa no PC.
const PER_PAGE=4;
// Vídeo (D33): a janela do navegador que está tocando, quadro a quadro. O agente só captura quando o celular pede (esta aba aberta), só janela de
// navegador, e no modo "Auto" recorta sozinho a parte que se mexe (o vídeo). O quadro chega em base64 dentro do JSON, pelo pedido do próprio painel.
const vid={running:false,title:'',msg:'Conectando ao PC…',crop:'video'};
const nap=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function setVid(msg,title){
  if(vid.msg!==msg||(title!==undefined&&vid.title!==title)){vid.msg=msg;if(title!==undefined)vid.title=title;if(activeBox)activeBox.__html=null;render();}
}
// Vídeo (D36): só a IMAGEM do vídeo que o navegador do PC está tocando; o som continua no fone do PC. O agente acha o player na janela do navegador
// (acessibilidade do Windows) e manda só aquele retângulo, na proporção do próprio vídeo; "Janela" manda a janela inteira. O agente só captura quando
// esta aba está aberta, só de janela de navegador, e nada é gravado.
async function videoLoop(){
  if(vid.running)return;vid.running=true;
  const canvas=()=>document.getElementById('vcanvas');
  const grab=()=>{const p=request('/screen/frame?w=900&q=52&crop='+vid.crop+'&app='+encodeURIComponent(media()?.app||'')+'&title='+encodeURIComponent((media()?.title||'').slice(0,60)));p.catch(()=>{});return p;};
  let next=null;   // o próximo quadro já é pedido enquanto o atual é decodificado e desenhado: o cabo e o J7 trabalham ao mesmo tempo
  try{
    while(page==='media'&&view==='video'&&!document.hidden&&!resting()){
      const t0=performance.now();
      try{
        if(!cache.online){setVid('Sem conexão com o PC.');next=null;await nap(900);continue;}
        const r=await (next??grab());
        next=grab();
        const c=canvas();
        if(r?.jpeg&&c){
          const im=new Image();im.src='data:image/jpeg;base64,'+r.jpeg;await im.decode();
          if(c.width!==r.w||c.height!==r.h){c.width=r.w;c.height=r.h;}
          c.getContext('2d').drawImage(im,0,0);
          vid.cropped=r.cropped===true;
          setVid('',String(r.title||'').replace(/ - (Brave|Google Chrome|Microsoft Edge|Mozilla Firefox)$/,''));
        }
      }catch(e){
        next=null;
        setVid(e?.status===404?'Nenhuma janela de navegador visível no PC.':'Sem imagem do PC agora.');
        await nap(1200);
      }
      await nap(Math.max(0,50-(performance.now()-t0)));
    }
  }finally{vid.running=false;next?.catch?.(()=>{});}
}
function videoView(){
  const label=vid.crop==='video'?'Só o vídeo':'Janela';
  return `<div class="vid"><canvas id="vcanvas" width="1024" height="576" aria-label="Vídeo do navegador do PC"></canvas>${vid.msg?`<div class="vid-msg">${esc(vid.msg)}</div>`:''}<button class="vid-mode" data-action="vcrop" aria-label="Enquadramento: ${label}">${esc(label)}</button>${vid.title?`<div class="vid-title">${esc(vid.title)}</div>`:''}</div>`;
}
// Playlists do YouTube Music (D32): as públicas vêm do agente (/simpmusic/*, página pública, sem credencial) e valem só como reserva e para as capas.
let plPage=0, plOpen=null;
const PL_PER=8, plPages=n=>Math.max(1,Math.ceil(n/PL_PER));
const simp=()=>data('/simpmusic/state');
// YouTube Music Desktop (ytmdesktop, D37): playlists da conta (privadas e Curtidas), tocar playlist inteira e fila com o mix. Se não estiver ligado, só as playlists públicas aparecem (para ver, não para tocar).
const ytm=()=>data('/ytm/state'), ytmList=()=>data('/ytm/playlists');
const useYtm=()=>ytmList().connected===true;
const plList=()=>{const l=useYtm()?ytmList().playlists:simp().playlists;return Array.isArray(l)?l:[];};
function ytmNext(){
  const s=ytm(), q=s.queue;
  if(!s.connected||!q)return null;
  const rest=q.items?.length?q.items.slice(Math.max(0,q.at+1)):(q.mix||[]);   // sem fila própria, mostra o mix que o YouTube Music montou
  return rest;
}
const simpImg=u=>u?asset('/simpmusic/img?u='+encodeURIComponent(u)):null;
const plUrl=id=>'/simpmusic/playlist?id='+encodeURIComponent(id);
const norm=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
const simpRow=x=>`<div class="sq-row"><b>${esc(x.title)}</b><small>${esc(x.artist||'')}</small></div>`;
function plCard(p){
  const n=present(p.count)?`${p.count} música${p.count===1?'':'s'}`:'';
  return `<button class="pl-card" data-action="plopen:${esc(p.id)}" aria-label="Abrir a playlist ${esc(p.title)}">${cover(simpImg(p.thumb),'pl-cover',COVER_PX)}<div class="pl-t">${esc(p.title)}</div><div class="pl-s">${esc(n||'Playlist')}</div></button>`;
}
function plDetail(id){
  const on=useYtm(), s=plList().find(p=>p.id===id)||{}, d=data(plUrl(id)), tracks=Array.isArray(d.tracks)?d.tracks:null, m=media();
  const nowTitle=m?.app==='YT Music'?norm(m.title):'';
  const rows=tracks?tracks.slice(0,200).map((t,i)=>{const now=nowTitle&&norm(t.title)===nowTitle;const inner=`<span class="n">${now?'▶':i+1}</span><span class="k"><b>${esc(t.title)}</b><small>${esc(t.artist||'')}</small></span><span class="d">${t.secs?time(t.secs*1000):''}</span>`;return on?`<button class="pl-row${now?' now':''}" data-action="ytmv:${esc(t.id)}:${esc(id)}" aria-label="Tocar ${esc(t.title)}">${inner}</button>`:`<div class="pl-row${now?' now':''}">${inner}</div>`;}).join(''):'';
  const body=tracks?(rows||empty('Playlist vazia.')):on&&!d.loading?`<div class="pl-priv">${symbol('media')}<div>As músicas desta playlist não aparecem aqui (ela é privada).</div><div class="muted">Toque em <b>Tocar playlist</b>: ela toca inteira no PC e a fila aparece no Player.</div></div>`:empty(d.error?'Sem resposta do YouTube Music.':'Carregando as músicas…');
  const count=tracks?`${tracks.length} música${tracks.length===1?'':'s'}`:(present(s.count)?`${s.count} músicas`:'');
  const main=on?button('Tocar playlist','ytmplay:'+id,'action',!cache.online):`<div class="muted">Abra o ytmdesktop no PC para tocar.</div>`;
  return `<div class="pl-detail"><div class="card pl-side">${cover(simpImg(d.thumb||s.thumb),'pl-cover big',COVER_PX)}<div class="pl-name">${esc(d.title||s.title||'Playlist')}</div><div class="pl-s">${esc(count)}</div>${main}${button('Voltar','plback','smallbtn')}</div><div class="card pl-tracks">${body}</div></div>`;
}
function playlistsView(){
  if(!cache.online)return empty('Sem conexão com o PC.');
  if(plOpen)return plDetail(plOpen);
  const yl=ytmList(), s=simp();
  if(yl.connected===false&&(yl.reason==='token'||yl.reason==='sem-token')&&!s.playlists?.length)return empty('Conecte o ytmdesktop: ligue o Companion Server e autorize o Desk Hub no app.');
  if(!useYtm()&&!s.playlists?.length&&!s.loading)return empty(yl.connected===undefined?'Carregando as playlists…':yl.reason==='app-fechado'?'Abra o ytmdesktop no PC para ver e tocar as suas playlists.':yl.connected===false?'Conecte o ytmdesktop para ver e tocar as suas playlists.':(s.error||'Nenhuma playlist encontrada.'));
  const list=plList();
  if(!list.length)return empty(useYtm()?(ytmList().playlists?'Nenhuma playlist na conta.':'Carregando as playlists…'):(s.error||(s.playlists?'Nenhuma playlist pública encontrada.':'Carregando as playlists…')));
  plPage=Math.min(plPage,plPages(list.length)-1);
  return `<div class="pl-grid">${list.slice(plPage*PL_PER,(plPage+1)*PL_PER).map(plCard).join('')}</div>`;
}
let libPage=0;
const launchAllowed=()=>(host?.snapshot().config??data('/config').config)?.pages?.find(p=>p.id==='gaming')?.widgets?.find(w=>w.id==='steam-library')?.options?.allowLaunch===true;
const libPages=games=>Math.max(1,Math.ceil(games.length/PER_PAGE));
function libCard(x,allow){
  const url=x.cover?asset('/steam/cover?id='+encodeURIComponent(x.id)):null, src=url?artUrl(url,COVER_PX):null, hue=url?artHues.get(url):undefined;
  const style=hue===undefined?'':` style="--glow:hsla(${hue},70%,52%,.7);--glowline:hsla(${hue},70%,60%,.45)"`;
  // D40: jogo fora da Steam (o coletor viu): capa = ícone do programa, "há quanto tempo" + FPS médio; só leitura (o agente não sabe abri-lo)
  const other=x.other===true, icon=other&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x.icon||'')?x.icon:null;
  const art=src?`<img class="alpha-art" src="${esc(src)}" alt="" decoding="async">`:icon?`<div class="lib-ph lib-gicon"><img src="${icon}" alt="" decoding="async"><span>${esc(x.name)}</span></div>`:`<div class="lib-ph">${symbol('gaming')}<span>${esc(x.name)}</span></div>`;
  const status=gameStatus(x.state,x.progress);
  const second=other?`<span class="lib-ico">${symbol('gaming')}</span>${esc(x.avgFps>0?Math.round(x.avgFps)+' FPS médio':'Fora da Steam')}`:`<span class="lib-ico">${symbol('disk')}</span>${esc(sizeText(x.sizeGb))}`;
  const inner=`<div class="lib-cover">${art}${status?`<div class="lib-status">${esc(status)}</div>`:''}</div><div class="lib-foot"><div class="t"><span class="lib-ico">${symbol('clock')}</span>${esc(playedAgo(x.lastPlayed))}</div><div class="s">${second}</div></div>`;
  const blocked=!cache.online||x.state==='updating'||x.state==='paused';
  return allow&&!other?`<button class="lib-card" data-action="launch:${esc(x.id)}" aria-label="Abrir ${esc(x.name)} no PC"${blocked?' disabled':''}${style}>${inner}</button>`:`<div class="lib-card" role="img" aria-label="${esc(x.name)}"${style}>${inner}</div>`;
}
function libraryView(lib){
  const games=libraryGames(lib.games);
  if(!games.length)return empty(!cache.online?'Sem conexão com o PC.':lib.found===false?'Steam não encontrado neste PC.':'Biblioteca indisponível no agente.');
  libPage=Math.min(libPage,libPages(games)-1);
  const allow=launchAllowed();
  return `<div class="lib-grid">${games.slice(libPage*PER_PAGE,(libPage+1)*PER_PAGE).map(x=>libCard(x,allow)).join('')}</div>`;
}
function gameLayout(){
  const {lib,stats,active}=gameInfo();
  const game=active??(stats?{name:stats.g.n}:null), pc=numbers(), gpu=pc.gpu??{};
  if(view==='library')return libraryView(lib);
  if(view==='advanced')return advancedView(stats,game,pc,gpu);
  const fields=[['FPS',displayNumber(stats?.fps)],['Frametime',displayNumber(stats?.ft,' ms')],['Média',displayNumber(stats?.avg)]];
  // capa: a do Steam; sem ela, o ícone do próprio executável (o coletor manda), e só então o desenho do controle (era uma nota musical por engano)
  const exeIcon=stats?.g?.icon, art=active?.cover?cover(asset('/steam/cover?id='+encodeURIComponent(active.id)),'album big',COVER_PX):/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(exeIcon||'')?`<div class="album big gicon"><img src="${exeIcon}" alt="" decoding="async"></div>`:`<div class="album big">${symbol('gaming')}</div>`;
  return `<div class="card gamehero">${art}<div class="grow"><div class="title">${esc(game?.name||'Nenhum jogo detectado')}</div><div class="muted">${stats?'Telemetria ativa':'Captura de quadros indisponível'}</div></div></div><div class="grid g3">${fields.map(([k,v])=>metric(k,v)).join('')}</div>`;
}
function fpsGraph(stats){
  if(!stats?.hist.length)return `<div class="muted">Histórico de quadros indisponível.</div>`;
  // D45: o teto do gráfico ignora picos isolados (um quadro de carregamento a 365 FPS achatava a linha): 95% das amostras + folga, e o que passa disso é desenhado no teto
  const sorted=[...stats.hist].sort((x,y)=>x-y), max=Math.max(1,sorted[Math.floor(0.95*(sorted.length-1))]*1.15);
  const points=stats.hist.map((value,i)=>`${i*220/Math.max(1,stats.hist.length-1)},${40-Math.min(value,max)*38/max}`).join(' ');
  return `<svg class="line" viewBox="0 0 220 42" preserveAspectRatio="none" role="img" aria-label="Histórico de FPS"><polyline points="${points}" stroke="currentColor" class="accent" fill="none"/></svg>`;
}
// Detalhado (V3.1): 12 indicadores em 3 linhas + o gráfico, sem o cartão grande do topo (era ele que ficava cortado). O que o agente já
// informa e a tela não mostrava (frequência, potência, ventoinha) entra como linha pequena; ausente é "—", nunca zero.
function advancedView(stats,game,pc,gpu){
  const tile=(name,value,sub='')=>`<div class="card"><div class="label">${esc(name)}</div><div class="value accent">${esc(value)}</div>${sub?`<div class="tsub">${esc(sub)}</div>`:''}</div>`;
  const of=(total,unit)=>present(total)?'de '+displayNumber(total,unit):'';
  const tiles=[
    tile('FPS',displayNumber(stats?.fps)),tile('Frametime',displayNumber(stats?.ft,' ms')),tile('Média',displayNumber(stats?.avg)),tile('1% low',displayNumber(stats?.low1)),
    tile('0,1% low',displayNumber(stats?.low01)),tile('GPU',displayNumber(gpu.util,'%')),tile('GPU °C',displayNumber(gpu.temp,'°'),present(gpu.fan)?'ventoinha '+displayNumber(gpu.fan,'%'):''),tile('VRAM',displayNumber(gpu.vramUsed,' GB'),of(gpu.vramTotal,' GB')),
    tile('CPU',displayNumber(pc.cpu,'%')),tile('RAM',displayNumber(pc.ramUsedGb,' GB'),of(pc.ramTotalGb,' GB')),tile('Potência',displayNumber(gpu.power,' W'),present(gpu.powerLimit)?'limite '+displayNumber(gpu.powerLimit,' W'):''),tile('Frequência',displayNumber(gpu.clock,' MHz'),present(gpu.memClock)?'memória '+displayNumber(gpu.memClock,' MHz'):'')];
  const range=stats?['Mín '+displayNumber(stats.min),'Máx '+displayNumber(stats.max),time(stats.sec*1000)].join(' · '):'';
  return `<div class="advanced grid g4">${tiles.join('')}</div><div class="card advance-chart"><div class="flex between"><span class="label accent">${esc('Histórico de FPS · '+(game?.name||'Nenhum jogo detectado'))}</span><span class="muted">${esc(range)}</span></div>${fpsGraph(stats)}</div>`;
}
function mediaLayout(){
  if(view==='player')return mediaCard();
  if(view==='playlists')return playlistsView();
  if(view==='video')return videoView();
  const a=data('/controls/state').audio??{}, sessions=a.sessions??[], outputs=(a.devices??[]).filter(x=>x.direction==='output');
  // D41: cada app com nome, porcentagem e barra; saída = lista de escolha com a que está em uso marcada
  const mixRow=x=>{const v=present(x.volume)?Math.round(x.volume):null, n=esc(x.name??x.app);return `<label class="mx-row"><span class="mx-top"><span class="mx-n">${n}</span><b>${v===null?'—':v+'%'}</b></span><input class="range alpha-seek" type="range" min="0" max="100" value="${v??0}" data-session="${esc(x.id)}" aria-label="Volume de ${n}"${v===null?' disabled':''}></label>`;};
  const outRow=x=>{const on=x.default===true||a.defaults?.['output:1']===x.id;return `<button class="mx-out${on?' on':''}" data-action="output:${esc(x.id)}" aria-pressed="${on}"${on?' disabled':''}><i aria-hidden="true"></i><span class="mx-n">${esc(x.name)}</span>${on?'<small>Em uso</small>':''}</button>`;};
  // D46: com 5+ apps tocando a lista rola dentro do cartão (antes passava da borda); as saídas idem
  const list=html=>`<div class="mx-list">${html}</div>`;
  return `<div class="grid g2 mx">${card('Mixer por aplicativo',sessions.length?list(sessions.map(mixRow).join('')):empty('Nenhuma sessão de áudio listada.'))}${card('Saída de mídia',outputs.length?list(outputs.map(outRow).join('')):empty('Saídas indisponíveis.'))}</div>`;
}
const AH_R=28, AH_C=2*Math.PI*AH_R;
function ahRing(l){
  const pct=present(l.percent)?Math.max(0,Math.min(100,Math.round(l.percent))):null, level=quotaLevel(l)??'none', label=quotaLabel(l);
  const week=label==='Semana', renew=renewIn(l.resetsAt), at=present(l.resetsAt)?dateText(l.resetsAt,week?{weekday:'short',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}:{hour:'2-digit',minute:'2-digit'}).replace('.',''):'';
  return `<div class="ah-ring"><svg class="ah-svg ah-${level}" width="72" height="72" viewBox="0 0 72 72" role="img" aria-label="${esc(label)}: ${pct==null?'indisponível':pct+'%'}"><circle class="ah-track" cx="36" cy="36" r="${AH_R}"/>${pct==null?'':`<circle class="ah-arc" cx="36" cy="36" r="${AH_R}" stroke-dasharray="${AH_C.toFixed(1)}" stroke-dashoffset="${(AH_C*(1-pct/100)).toFixed(1)}" transform="rotate(-90 36 36)"/>`}<text x="36" y="41" text-anchor="middle">${pct==null?'—':pct+'%'}</text></svg><div class="ah-rt"><div class="ah-rl">${esc(label)}</div>${renew?`<div class="ah-rs">renova em ${esc(renew)}</div>`:''}${at?`<div class="ah-rs">${esc(at)}</div>`:''}</div></div>`;
}
function ahQuota(name,p){
  const limits=(p?.limits??[]).filter(l=>present(l.percent));
  const old=present(p?.updatedAt)&&Date.now()-p.updatedAt>3600000;
  const foot=[p?.codex?.model||'',p?.codex&&ctxPercent(p.codex)!=null?`contexto ${ctxPercent(p.codex)}%`:'',updatedText(p?.updatedAt)].filter(Boolean).join(' · ');
  return `<div class="card ah-card"><div class="ah-head"><span class="ah-t">${esc(name)}</span>${p?.plan?`<span class="ah-plan">${esc(p.plan)}</span>`:''}</div>${limits.length?`<div class="ah-rings">${limits.map(ahRing).join('')}</div>`:empty('Cotas indisponíveis.')}${foot?`<div class="ah-ctx${old?' old':''}">${esc(foot)}</div>`:''}</div>`;
}
function ahSession(s){
  const claude=s.tool==='claude', st=sessionState(s), sub=(claude?'Claude Code':'Codex')+(s.model?' · '+s.model:s.project?' · '+s.project:'');
  return `<div class="ah-sess"><div class="ah-mark ${claude?'cl':'cx'}">${claude?'C':'X'}</div><div class="ah-k"><b>${esc(sessionTitle(s))}</b><small>${esc(sub)}</small></div><div class="ah-state"><div class="ah-st"><i class="ah-${st.tone}"></i><span>${esc(st.text)}</span></div><small>${esc(ago(s.since))}</small></div></div>`;
}
function aiLayout(){
  const work=data('/work'), approvals=safeItems(data('/approvals').items);
  if(view==='approvals')return approvals.length?approvals.map(a=>card(a.source,`<div class="alpha-row">${esc(a.description||a.detail||a.tool)}</div><div class="muted">Até ${dateText(a.expiresAt,{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</div><div class="alpha-buttons">${button('Permitir uma vez','decision:allow:'+a.id,'action')}${button('Negar','decision:deny:'+a.id,'action deny')}</div>`)).join(''):`<div class="card ah-card ah-wide"><div class="ah-empty">${symbol('shield')}<div class="ah-et">Nenhum pedido de aprovação</div><div>Quando o Claude Code ou o Codex pedirem permissão, o pedido aparece aqui com <b>Permitir uma vez</b> e <b>Negar</b>.</div></div></div>`;
  if(view==='sessions'){
    const rank={busy:0,waiting:1,idle:2}, list=[...(work.sessions??[])].sort((a,b)=>(rank[a.status]??3)-(rank[b.status]??3)||(b.since??0)-(a.since??0));
    const gh=githubRows(work.github);
    return `<div class="card ah-card ah-wide"><div class="ah-sec">SESSÕES ABERTAS NO PC</div>${list.length?list.map(ahSession).join(''):empty('Nenhuma sessão aberta no PC.')}<div class="ah-fill"></div>${gh.length?gh.map(r=>row(r.name,r.value)).join(''):'<div class="ah-foot">GitHub indisponível neste PC</div>'}</div>`;
  }
  const providers=data('/quotas').providers??[], find=id=>providers.find(x=>x.id===id);
  return `<div class="ah-two">${ahQuota('Claude Code',find('claude'))}${ahQuota('Codex',find('codex'))}</div>`;
}
function deck(){
  const cfg=host?.snapshot().config??data('/config').config??{}, entries=cfg.shortcuts??[];
  return `<div class="flex between"><div class="title">Meus atalhos</div>${button('Editor PhoneBox','original','action',!host)}</div><div class="deckgrid">${entries.map(x=>navIcon(x.icon,x.label??x.id,'run:'+x.id,'deckbutton',!cache.online).replace('</button>',`${esc(x.label??x.id)}</button>`)).join('')||empty('Abra o editor no PC para adicionar atalhos.')}</div>`;
}
// D41: − valor + (no lugar da caixa de número, que abria o teclado e tinha alvo pequeno); passo de 5 min no foco e na pausa longa, 1 na pausa curta e nos ciclos
const stepper=(label,key,shown,step)=>`<div class="duration-row"><span>${esc(label)}</span><span class="stepper"><button class="step" data-action="fstep:${key}:${-step}" aria-label="Diminuir ${esc(label)}">−</button><b>${esc(shown)}</b><button class="step" data-action="fstep:${key}:${step}" aria-label="Aumentar ${esc(label)}">+</button></span></div>`;
function remaining(){return focus.end?Math.max(0,focus.end-Date.now()):focus.left;}
function setPhase(p,didComplete=false){if(didComplete&&focus.phase==='work'){focus.count++;focus.history.push(Date.now());focus.history=focus.history.slice(-60);}focus.phase=p;focus.end=null;focus.left=focus.durations[p]*60000;write('focus',focus);}
function nextPhase(completed){return focus.phase==='work'?((focus.count+(completed?1:0))%focus.cycles===0?'long':'short'):'work';}
// Cotações: o celular busca direto (tem Wi-Fi próprio; se falhar, fetchPublic cai no proxy do agente pelo cabo). Guarda a última resposta
// boa de cada fonte: se a próxima busca falhar o cartão continua com o valor e o horário DELE (e vira "antigo"), nunca com zero.
let marketAt=0;
const market={usd:null,eur:null,crypto:null};
const publicFetch=(url,options)=>host?.fetchPublic?host.fetchPublic(url,options):fetch(url,options);
async function loadMarkets(){
  if(Date.now()-marketAt<300000)return;
  marketAt=Date.now();
  const since=new Date(Date.now()-10*86400000).toISOString().slice(0,10);
  const sources={
    usd:`https://api.frankfurter.dev/v1/${since}..?base=USD&symbols=BRL`,
    eur:`https://api.frankfurter.dev/v1/${since}..?base=EUR&symbols=BRL`,
    crypto:'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=brl&include_24hr_change=true&include_last_updated_at=true'};
  let failed=false;
  await Promise.all(Object.entries(sources).map(async ([id,url])=>{
    try{const response=await publicFetch(url,{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('HTTP '+response.status);market[id]=await response.json();}catch{failed=true;}
  }));
  if(failed)marketAt=Date.now()-240000;   // tenta de novo em 1 minuto
  if(page==='daily'&&view==='news')render();
}
// D53: o checklist é só o do Notion (sem digitar no celular): tocar marca/desmarca lá. Sem conexão, um botão abre a configuração no PC.
const connectBtn=(what,label)=>`<button class="aj-btn ck-connect" data-action="connect:${what}">${esc(label)}</button>`;
function checklistBody(){
  const nt=data('/notion/tasks');
  if(nt?.connected===true){
    const shown=nt.tasks.slice(0,6), more=nt.tasks.length-shown.length;
    return `<div class="nt-src">Notion${more>0?` · e mais ${more}`:''}${nt.error?`<span class="nt-err"> · ${esc(nt.error)}</span>`:''}</div>`+(shown.length?shown.map(t=>`<label class="task"><input type="checkbox" data-ntask="${esc(t.id)}"${t.done?' checked':''}><span class="${t.done?'done':''}">${esc(t.title)}</span></label>`).join(''):`<div class="pl-none">${nt.error?'Sem tarefas para mostrar.':'Nenhuma tarefa no Notion.'}</div>`);
  }
  if(!cache.online)return empty('Sem conexão com o PC.');
  return `<div class="ag-help">Conecte o seu aplicativo de checklist (Notion) para ver e marcar suas tarefas aqui.</div>${connectBtn('notion','Conectar no PC')}<div class="ag-more">Abre a configuração no computador.</div>`;
}
// D48: Utilidades = Horas (a cidade do clima + Nova York num cartão só), Clima com o que o Open-Meteo já manda (agora, máx/mín, chuva, UV, sol, próximos dias ou horas) e a Lua desenhada.
function utilities(d){
  const now=d.getTime(), w=host?.snapshot()?.weather??data('/weather'), wx=weatherView(w), moon=moonInfo(d), south=(w?.latitude??-3.7)<0;
  // D55: o primeiro relógio e o título do clima seguem o fuso do clima do agente (sem cidade fixa no código); o segundo relógio é Nova York
  const tz=typeof w?.timezone==='string'&&w.timezone.includes('/')?w.timezone:'America/Sao_Paulo', city=({'Sao Paulo':'São Paulo','Belem':'Belém','Maceio':'Maceió','Cuiaba':'Cuiabá','Araguaina':'Araguaína'})[tz.split('/').pop().replace(/_/g,' ')]??tz.split('/').pop().replace(/_/g,' ');
  const ny=zoneClock(now,'America/New_York',tz), fo=zoneClock(now,tz,tz);
  const gap=ny.diffHours===0?'mesma hora':(ny.diffHours<0?'−':'+')+Math.abs(ny.diffHours)+' h'+(ny.day==='hoje'?'':' · '+ny.day);
  const clocks=card('Horas',`<div class="ut-clk"><div class="ut-fo"><span>${esc(city)}</span><b>${esc(fo.time)}</b></div><div class="ut-ny"><span>Nova York</span><b>${esc(ny.time)}</b><small>${esc(gap)}</small></div></div>`,'ut-hours');
  const shape=moonPath(moon.fraction,south), next=moon.waxing?(moon.toFull===0?'Cheia hoje':'Cheia em '+moon.toFull+' d'):(moon.toNew===0?'Nova hoje':'Nova em '+moon.toNew+' d');
  const sky=`<svg class="ut-sky" viewBox="-12 -12 24 24" aria-hidden="true"><circle r="10" fill="#18202e" stroke="#3a4a63" stroke-width=".6"/>${shape.path?`<path d="${shape.path}" fill="#efe3b5"${shape.mirror?' transform="scale(-1,1)"':''}/>`:''}</svg>`;
  const moonCard=card('Lua',`<div class="ut-moon">${sky}<div class="ut-mt"><b>${esc(moon.name)}</b><span>${moon.illumination}% iluminada</span><span>${esc(next)}</span><small>estimativa</small></div></div>`,'ut-moonc');
  const dash=value=>value===null||value===undefined?'—':value;
  const head=wx?`<div class="ut-now"><span class="ut-ico">${symbol(wx.glyph)}</span><b class="ut-temp">${wx.temp}°</b><div class="ut-desc"><span>${esc(wx.text)}</span><small>Sensação ${dash(wx.feels)}°</small></div></div>`
    +`<div class="ut-chips"><span class="ut-chip">↑${dash(wx.hi)}° ↓${dash(wx.lo)}°</span><span class="ut-chip">${symbol('drop')}${wx.rain===null?'—':wx.rain+'%'}</span><span class="ut-chip">UV ${dash(wx.uv)}</span><span class="ut-chip">${symbol('sun')}${dash(wx.sunrise)} – ${dash(wx.sunset)}</span></div>`:'';
  const rainOf=x=>x.rain===null?'':`<small class="ut-rain">${x.rain}%</small>`;
  const days=wx?.days.length?`<div class="ut-strip">${wx.days.map(x=>`<div class="ut-day"><span>${x.label}</span>${symbol(x.glyph)}<b>${x.hi}°</b><small>${x.lo}°</small>${rainOf(x)}</div>`).join('')}</div>`:'';
  const nothing=empty(cache.online||host?'Fonte de clima indisponível.':'Sem conexão com o PC.');
  return `<div class="grid grow ut ut-a">${card('Clima · '+city,wx?head+days:nothing,'ut-wx')}<div class="ut-side">${clocks}${moonCard}</div></div>`;
}
function daily(){
  const d=new Date();
  if(view==='focus'){
    const rem=remaining(), total=focus.durations[focus.phase]*60000;
    return `<div class="focusgrid focus-v3">${card(phases[focus.phase],`<div class="focusselect">${Object.entries(phases).map(([k,v])=>button(v,'phase:'+k)).join('')}</div><div class="focus-dial"><svg viewBox="0 0 132 132" aria-hidden="true"><circle cx="66" cy="66" r="59" fill="none" stroke="#40516a" stroke-width="6"/><circle id="focusring" cx="66" cy="66" r="59" fill="none" stroke="#e6c36a" stroke-width="6" stroke-dasharray="370.7" stroke-dashoffset="${370.7*rem/total}" transform="rotate(-90 66 66)"/></svg><div class="dial-inner"><div class="focusclock" id="focusclock">${time(rem)}</div></div></div><div class="alpha-buttons">${button(focus.end?'Pausar':rem<total?'Retomar':'Iniciar','timer','action')}${button('Reiniciar','reset')}${button('Pular','skip')}</div>`,'focus-main')}${card('Ciclo Pomodoro',Object.entries(phases).map(([k,v])=>stepper(v,k,focus.durations[k]+' min',k==='short'?1:5)).join('')+stepper('Focos por ciclo','cycles',String(focus.cycles),1)+row('Focos concluídos',focus.history.length),'focus-side')}</div>`;
  }
  if(view==='utilities')return utilities(d);
  if(view==='news'){
    // Layout V3.1: dois cartões de manchetes (3 cada) e quatro cotações. Manchetes = fontes em português do editor do agente + as que o
    // Claude traduziu e enviou (via /api/push/claude-news); cotações = BCE e CoinGecko. Sem dado, o cartão diz que está sem dado.
    const feeds=data('/feeds'), items=[...(feeds.items??[]),...claudeNews(host?.snapshot()?.push??data('/push'))];
    const none=!cache.online?'Sem conexão com o PC.':feeds.errors?.length?'Fontes sem resposta agora.':'Sem manchetes ainda. Configure as fontes no editor do agente.';
    // D47: só a manchete (3 por cartão, 2 linhas cada, sem corte). Com o agente deixando abrir (canOpen) e a matéria tendo link (openable), o toque abre
    // a notícia no navegador do PC pelo id da manchete: o endereço nunca vem para o celular. Matéria do Claude (sem link) fica só como texto.
    const canOpen=feeds.canOpen===true&&cache.online;
    const story=x=>canOpen&&x.openable===true&&x.id?`<button class="headline hl-open" data-action="news:${esc(x.id)}" aria-label="Abrir no PC: ${esc(x.title)}"><span class="hl-title">${esc(x.title)}</span>${symbol('external')}</button>`:`<div class="headline"><span class="hl-title">${esc(x.title)}</span></div>`;
    const block=(title,kind)=>{const list=pickStories(items,kind);return card(title,list.length?list.map(story).join(''):`<div class="headline muted">${esc(none)}</div>`);};
    const tiles=[['USD/BRL',fxQuote(market.usd),2],['EUR/BRL',fxQuote(market.eur),2],['BTC/BRL',cryptoQuote(market.crypto,'bitcoin'),0],['ETH/BRL',cryptoQuote(market.crypto,'ethereum'),0]]
      .map(([name,quote,digits])=>{const t=marketTile(name,quote,digits);return `<div class="card metric mk" data-tone="${t.tone}"><div class="label"><span>${esc(t.name)}</span><span class="chg">${esc(t.change)}</span></div><div class="value">${esc(t.value)}</div><div class="muted">${esc(t.note)}</div></div>`;}).join('');
    return `<div class="news grid g2 grow">${block('Mundo','world')}${block('Inteligência artificial','ia')}</div><div class="grid g4">${tiles}</div>`;
  }
  const ag=agendaView(data('/calendar'),Date.now(),9), offline=!cache.online;   // D51: próximo, eventos por dia e marcas no mês (dia inteiro lido em UTC)
  const start=new Date(d.getFullYear(),d.getMonth(),1).getDay(), length=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
  const dates=['D','S','T','Q','Q','S','S',...Array(start).fill(''),...Array.from({length},(_,i)=>i+1)];
  const nextBody=ag.next?`<div class="ag-next"><i style="background:${ag.next.color}"></i><div class="ag-nt"><b>${esc(ag.next.title)}</b><span${ag.next.live?' class="live"':''}>${esc(ag.next.when)}${ag.next.time==='Dia todo'?'':' · '+esc(ag.next.time)}</span>${ag.next.location?`<small>${esc(ag.next.location)}</small>`:''}</div></div>`:empty(offline?'Sem conexão com o PC.':ag.configured?'Nada nos próximos 14 dias.':'Nenhuma agenda conectada.');
  const agendaBody=ag.groups.length?ag.groups.map(g=>`<div class="ag-day">${esc(g.label)}</div>${g.items.map(x=>`<div class="ag-row${x.live?' live':''}"><span class="ag-t">${esc(x.at)}</span><i style="background:${x.color}"></i><span class="ag-n">${esc(x.title)}</span></div>`).join('')}`).join('')+(ag.total>ag.shown?`<div class="ag-more">e mais ${ag.total-ag.shown}</div>`:'')+(ag.error?'<div class="ag-err">Agenda sem resposta agora; mostrando o último que chegou.</div>':''):offline?empty('Sem conexão com o PC.'):ag.configured?`<div class="pl-none">${ag.error?'Agenda sem resposta agora.':'Sem compromissos nos próximos 14 dias.'}</div>`:`<div class="ag-help">Conecte a sua agenda (Google Agenda) para ver seus compromissos aqui.</div>${connectBtn('calendar','Conectar no PC')}<div class="ag-more">Abre a configuração no computador.</div>`;
  const month=dates.map((v,i)=>`<span class="${i<7?'weekday':v===d.getDate()?'today':''}${i>=7&&ag.marks.includes(v)?' marked':''}">${v}</span>`).join('');
  return `<div class="dailygrid"><div class="left">${card('Próximo',nextBody,'ag-card')}${card(dateText(Date.now(),{month:'long',year:'numeric'}),`<div class="calendar">${month}</div>`)}</div>${card('Agenda',agendaBody,'ag-card')}${card('Checklist',checklistBody(),data('/notion/tasks')?.connected===true?'ck-nt':'')}</div>`;
}
// Ajustes em três abas (Aparência | Repouso | Conexão), escolha do usuário em 27/11. Todo controle mantém o seu data-action de sempre.
const swRow=(title,note,on,action)=>`<div class="aj-row"><div class="aj-k"><span>${esc(title)}</span>${note?`<small>${esc(note)}</small>`:''}</div><div class="aj-ctl"><span class="aj-st${on?' on':''}">${on?'Ligado':'Desligado'}</span><button class="aj-sw${on?' on':''}" role="switch" aria-checked="${on}" aria-label="${esc(title)}" data-action="${esc(action)}"><i></i></button></div></div>`;
const segRow=(title,note,items)=>`<div class="aj-row"><div class="aj-k"><span>${esc(title)}</span>${note?`<small>${esc(note)}</small>`:''}</div><div class="aj-seg" role="group" aria-label="${esc(title)}">${items.map(([label,action,on])=>`<button class="${on?'on':''}" data-action="${esc(action)}" aria-pressed="${on}">${esc(label)}</button>`).join('')}</div></div>`;
function settings(){
  if(view==='idle'){
    const level=local('brightness',40), names=[...(wallpapers.length>1?['aleatorio']:[]),...wallpapers];
    const left=`<div class="card aj-card aj-left">${swRow('Repouso automático','após 3 min sem toque',!!idleSeconds,'idle-auto')}${swRow('Relógio no repouso','hora sobre o vídeo',ambientClock,'clock')}<div class="aj-row"><div class="aj-k"><span>Brilho no repouso</span><small>tela mais escura</small></div><div class="aj-slider"><input class="range alpha-seek" id="brightness" type="range" min="10" max="100" step="5" value="${level}" aria-label="Brilho no repouso"><span id="brightval">${level}%</span></div></div><div class="aj-fill"></div><button class="aj-btn" data-action="idle">Abrir repouso agora</button></div>`;
    const right=names.length?card('Fundo do repouso',`<div class="aj-chips">${names.map(n=>`<button class="aj-chip${n===wallpaper?' on':''}" data-action="${esc('wallpaper:'+n)}" aria-pressed="${n===wallpaper}">${esc(wallName(n))}</button>`).join('')}</div>`,'aj-card aj-right'):'';
    return `<div class="aj-two">${left}${right}</div>`;
  }
  if(view==='link'){
    const pc=cache.state?.host;
    return `<div class="aj-wrap"><div class="card aj-card"><div class="aj-row"><div class="aj-k"><span>Conexão com o PC</span></div><div class="aj-conn"><i data-online="${cache.online}"></i><span>${esc(linkName()+(pc?' · '+pc:''))}</span></div></div><div class="aj-row"><div class="aj-k"><span>Painel do PC</span><small>editor de páginas e atalhos disponível no agente do PC</small></div><button class="aj-btn" data-action="original"${host?'':' disabled'}>Abrir PhoneBox</button></div></div></div>`;
  }
  // D41: Aparência com os três ajustes que existem de verdade e, ao lado, as cores de cada tela (a prévia segue a chave "Cor própria")
  const left=`<div class="card aj-card aj-left">${segRow('Modo da tela','Performance poupa o aparelho',[['Studio','mode:studio',mode==='studio'],['Performance','mode:flat',mode==='flat']])}${swRow('Animações','transições suaves',motion,'motion')}${swRow('Cor por tela','desligado: tudo azul',pageColors,'colors')}</div>`;
  // D50: escolhe a tela e depois a cor (8 da paleta); "Restaurar padrão" volta às de fábrica. Com "Cor por tela" desligado tudo fica azul e a escolha espera.
  const shown=key=>pageColors?(pageHue[key]??SCREENS.find(s=>s[0]===key)[2]):'#80a9ff', chosen=SCREENS.find(s=>s[0]===colorPick)??SCREENS[0], current=pageHue[chosen[0]]??chosen[2];
  const chips=SCREENS.map(([key,name])=>`<button class="aj-pc${key===chosen[0]?' on':''}" data-action="cpick:${key}" aria-pressed="${key===chosen[0]}"${pageColors?'':' disabled'}><i style="background:${shown(key)}"></i><span>${esc(name)}</span></button>`).join('');
  const dots=COLOR_CHOICES.map(([name,hex],i)=>`<button class="aj-c${pageColors&&hex===current?' on':''}" style="background:${hex}" data-action="chue:${i}" aria-label="${esc(name)}" aria-pressed="${pageColors&&hex===current}"${pageColors?'':' disabled'}></button>`).join('');
  const right=card('Cores das telas',`<div class="aj-pal">${chips}</div><div class="aj-pk">${pageColors?'Cor de '+esc(chosen[1]):'Ligue "Cor por tela" para escolher'}</div><div class="aj-dots">${dots}</div><button class="aj-btn" data-action="creset"${Object.keys(pageHue).length?'':' disabled'}>Restaurar padrão</button>`,'aj-card aj-right');
  return `<div class="aj-two aj-look">${left}${right}</div>`;
}
// Cada tela (página:subpágina) fica montada na sua própria caixa e continua lá: trocar de tela é mostrar outra caixa (sem refazer
// elementos, sem baixar capas de novo), e atualizar é só trocar o texto que mudou (patch.js). As caixas ainda não vistas são
// montadas aos poucos, em segundo plano (warm).
const boxes=new Map();
let activeBox=null, pendingDir='fade', animUntil=0, deferred=0, moving=null;
const OUT_MS=90, IN_MS=170, MOVE_MS=OUT_MS+IN_MS+30;
const pageHtml=p=>({home,gaming:gameLayout,media:mediaLayout,ai:aiLayout,deck,daily,settings})[p]();
function boxFor(key){
  let box=boxes.get(key);
  if(!box){box=document.createElement('div');box.className='pagebox';box.dataset.key=key;box.dataset.page=key.split(':')[0];box.__html=null;if(tabs[key.split(':')[0]])box.dataset.sub='1';content.append(box);boxes.set(key,box);}
  return box;
}
const animated=()=>motion&&mode!=='flat'&&!matchMedia('(prefers-reduced-motion:reduce)').matches;
// Barras de subpágina: uma por página, montadas uma vez; trocar de página só liga uma e desliga a outra (sem criar botões nem estilos).
const subBars=new Map();
let shownBar=null;
function subBarFor(p){
  let bar=subBars.get(p);
  if(!bar){bar=document.createElement('div');bar.className='subbar';bar.dataset.page=p;bar.innerHTML=Object.entries(tabs[p]).map(([id,title])=>button(title,'view:'+id,'')).join('')+(p==='gaming'||p==='media'?'<div class="subtools" hidden><span class="subnote"></span><span class="pager"><span class="dots" role="img" aria-label="Páginas da biblioteca"></span></span></div>':'');sub.append(bar);subBars.set(p,bar);}
  return bar;
}
const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
function syncLibTools(bar){
  const tools=bar.querySelector('.subtools');if(!tools)return;
  const media=page==='media', games=media?[]:libraryGames(data('/steam/library').games), lists=media?plList():[];
  const pages=media?plPages(lists.length):libPages(games), show=media?view==='playlists'&&!plOpen&&lists.length>0:view==='library'&&games.length>0;
  if(tools.hidden===show)tools.hidden=!show;
  if(!show)return;
  setText(tools.querySelector('.subnote'),media?'Toque abre a playlist':launchAllowed()?'Toque abre no PC':'Somente visualização');
  // arraste as capas para os lados para trocar de página; as bolinhas só mostram em qual está (nada de setas: não cabiam na tela)
  const pager=tools.querySelector('.pager');if(pager.hidden!==(pages<2))pager.hidden=pages<2;
  const cur=Math.min(media?plPage:libPage,pages-1), dots=tools.querySelector('.dots');
  const markup=pages>8?`<span>${cur+1}/${pages}</span>`:Array.from({length:pages},(_,i)=>`<i${i===cur?' class="on"':''}></i>`).join('');
  if(dots.dataset.k!==markup){dots.dataset.k=markup;dots.innerHTML=markup;}
}
function syncSub(){
  const has=Object.keys(tabs[page]??{}).length>0;
  sub.classList.toggle('off',!has);
  const bar=has?subBarFor(page):null;
  if(bar!==shownBar){shownBar?.classList.remove('on');bar?.classList.add('on');shownBar=bar;}
  if(bar)for(const b of bar.children){const on=b.dataset.action==='view:'+view;if(b.classList.contains('active')!==on)b.classList.toggle('active',on);}
  if(bar&&(page==='gaming'||page==='media'))syncLibTools(bar);
  if(bar&&page==='ai'){const b=bar.querySelector('[data-action="view:approvals"]'), n=safeItems(data('/approvals').items).length, label='Aprovações'+(n?' · '+n:'');if(b&&b.textContent!==label)b.textContent=label;}
}
function finishMove(){
  if(!moving)return;
  clearTimeout(moving.timer);
  const {box,old}=moving;moving=null;
  box.className='pagebox on';if(old&&old!==box)old.className='pagebox';
}
function showBox(box,dir){
  finishMove();
  const old=activeBox;activeBox=box;
  if(!old||old===box||!animated()){if(old&&old!==box)old.className='pagebox';box.className='pagebox on';return;}
  // a antiga começa a sumir já no quadro seguinte (resposta imediata ao dedo) enquanto a nova, transparente por cima, é pintada;
  // logo depois a nova entra. Só transform/opacity, sem pintar nada durante o movimento.
  box.className='pagebox on enter-'+dir;old.className='pagebox on leaving out leave-'+dir;   // a antiga já começa a sumir neste quadro
  const move=moving={box,old,timer:0};
  animUntil=performance.now()+MOVE_MS+60;
  move.timer=setTimeout(()=>{
    if(moving!==move)return;
    box.classList.add('in');
    move.timer=setTimeout(finishMove,IN_MS+30);
  },OUT_MS);
}
function render(force=false){
  if(resting())return; // repouso aberto: nada por baixo é visível; ao sair, ambient(false) redesenha
  if(app.dataset.mode!==mode)app.dataset.mode=mode;
  document.body.classList.toggle('noanim',!motion);
  app.classList.toggle('mono',!pageColors);
  if(colorCss(pageHue)!==colorsKey){colorsKey=colorCss(pageHue);let tag=document.getElementById('dh-colors');if(!tag){tag=document.createElement('style');tag.id='dh-colors';document.head.appendChild(tag);}tag.textContent=colorsKey;}
  $('heading').textContent=labels[page]??'Ajustes';
  // a cor de destaque de cada página é fixa no seu menu, na sua barra de subpáginas e na sua caixa: mudar uma variável herdada no .app
  // refazia o estilo de todos os elementos (~110 ms no J7)
  for(const el of $('rail').querySelectorAll('[data-page],[data-action=settings]')){const on=el.dataset.page?el.dataset.page===page:page==='settings';if(el.classList.contains('active')!==on){el.classList.toggle('active',on);el.setAttribute('aria-current',on?'page':'false');}}
  syncSub();
  if(!force&&content.contains(document.activeElement)&&document.activeElement.matches('input,textarea'))return;
  // durante o deslizar nada é atualizado (seria pintura no meio do movimento): a atualização vem logo depois
  if(!force&&performance.now()<animUntil){if(!deferred)deferred=setTimeout(()=>{deferred=0;render();},animUntil-performance.now()+20);return;}
  const key=page+':'+view, box=boxFor(key), entering=box!==activeBox;
  // Entrar numa tela já montada: aparece na hora e o conteúdo é atualizado logo depois do movimento. Montar o HTML e comparar com
  // a tela custa ~50 ms no J7 e ficaria entre o dedo e a imagem (era a maior parte do "travado" ao deslizar).
  if(entering&&box.__html!==null){
    showBox(box,pendingDir);pendingDir='fade';
    clearTimeout(deferred);deferred=setTimeout(()=>{deferred=0;render();},Math.max(0,animUntil-performance.now())+30);
    writeStatus();
    return;
  }
  const html=pageHtml(page);
  // troca só o que mudou: os cards continuam os mesmos elementos (o brilho não recomeça) e os números deslizam
  if(box.__html!==html){patch(box,html,{tween:!entering&&animated()});box.__html=html;}
  if(entering){showBox(box,pendingDir);pendingDir='fade';}
  writeStatus();
}
function modal(title,body,affirmative,act){
  $('modal-title').textContent=title;$('modal-body').textContent=body;
  $('modal-ok').textContent=affirmative;$('modal-ok').onclick=()=>{$('modal').hidden=true;act();};
  $('modal').hidden=false;$('modal-cancel').focus();
}
function notify(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(messageTimer);messageTimer=setTimeout(()=>$('toast').hidden=true,2200);}
// Repouso: o fundo é um dos vídeos do usuário, tocado pelo app Android fora do WebView (o <video> do WebView do J7 trava depois de
// alguns segundos, deixa a tela branca e recarregá-lo derruba o app: por isso não há elemento de vídeo aqui). Sem vídeo disponível
// (ou se todos falharem) o repouso é só o relógio sobre preto (tela AMOLED). A cena antiga em CSS (gato e estrelas) foi removida.
// 'aleatorio' = sorteia um vídeo a cada vez (nunca o mesmo duas vezes seguidas); senão o nome do vídeo.
let wallpaper=local('wallpaper','aleatorio'), videoOn=false, wallpapers=[], playing=null, lastPick=null;
if(wallpaper==='cena'){wallpaper='aleatorio';write('wallpaper',wallpaper);}   // escolha antiga da cena removida
const failed=new Set();
const resting=()=>videoOn||!$('ambient').hidden;
const wallName=n=>n==='aleatorio'?'Aleatório':n.replace(/-/g,' ').replace(/(^|\s)\S/g,c=>c.toUpperCase());
function pickWallpaper(){
  if(!host)return null;
  const list=host.wallpapers().filter(n=>!failed.has(n));
  if(wallpaper!=='aleatorio')return list.includes(wallpaper)?wallpaper:null;
  const pool=list.filter(n=>n!==lastPick);
  const from=pool.length?pool:list;
  return from.length?from[Math.floor(Math.random()*from.length)]:null;
}
function ambient(on){
  activity=Date.now();
  const pick=on?pickWallpaper():null;
  videoOn=pick!==null;playing=pick;if(pick)lastPick=pick;
  // com o repouso aberto, a interface por baixo fica parada e invisível (economiza CPU/GPU do J7)
  document.body.classList.toggle('resting',on);
  $('ambient').hidden=!on||videoOn;
  $('ambient').querySelector('.ambientclock').hidden=!ambientClock;
  if(pick)host.showWallpaper(pick,ambientClock);
  else if(host)host.hideWallpaper();
  if(host&&on)host.brightness(local('brightness',40)/100);
  else if(host)host.brightness(-1);
  if(!on){if(activeBox)activeBox.__html=null;render(true);}
}
window.__alphaWallpaperClosed=reason=>{
  if(reason==='toque'){videoOn=false;ambient(false);return;}
  videoOn=false;
  if(playing)failed.add(playing);
  notify(reason==='travou'?'O vídeo travou: usei outro fundo.':'Fundo indisponível: usei outro fundo.');
  if(wallpaper!=='aleatorio')wallpaper='aleatorio';   // a escolha que falhou é pulada; os outros vídeos continuam valendo
  ambient(true);
};
async function command(path){
  if(!cache.online||busy)return;
  busy=true;
  try{const result=await request(path,'POST');if(result?.ok===false)throw Error(result.error||'Ação não executada.');}
  catch(e){notify(e.status===403?'Ação bloqueada pelo agente.':'Comando indisponível ou recusado.');}
  finally{busy=false;refresh();if(path.startsWith('/media/'))setTimeout(refresh,550);}   // o player demora uns milissegundos para publicar o novo estado
}
async function action(a){
  const [kind,key,...rest]=a.split(':'), id=[key,...rest].join(':');
  if(kind==='view'){blurInside();pendingDir=viewDir(key);view=key;render(true);later(refresh);return;}
  if(kind==='home'){go('home');return;}
  if(kind==='hardware'){go('home','hardware');return;}
  if(kind==='idle'){ambient(true);return;}
  if(kind==='wallpaper'){wallpaper=id==='aleatorio'||wallpapers.includes(id)?id:'aleatorio';failed.clear();write('wallpaper',wallpaper);ambient(true);return;}
  if(kind==='clock'){ambientClock=!ambientClock;write('ambientClock',ambientClock);}
  if(kind==='idle-auto'){idleSeconds=idleSeconds?0:180;write('idleSeconds',idleSeconds);}
  if(kind==='original'){host?.original();return;}
  if(kind==='mode'){mode=key;write('mode',mode);}
  if(kind==='motion'){motion=!motion;write('motion',motion);}
  if(kind==='colors'){pageColors=!pageColors;write('pageColors',pageColors);}
  if(kind==='cpick'&&SCREENS.some(s=>s[0]===key))colorPick=key;
  if(kind==='chue'&&COLOR_CHOICES[Number(key)]){pageHue=cleanHues({...pageHue,[colorPick]:COLOR_CHOICES[Number(key)][1]});write('pageHue',pageHue);}
  if(kind==='creset'){pageHue={};write('pageHue',pageHue);}
  if(['next','prev','playpause'].includes(kind))return command('/media/'+kind);
  if(kind==='mute')return command('/volume?op=mute');
  if(kind==='output')return command('/controls/command/default?op=media&id='+encodeURIComponent(id));
  if(kind==='run')return command('/run/'+encodeURIComponent(id));
  if(kind==='news'){await command('/feeds/open?id='+encodeURIComponent(id));return;}
  if(kind==='launch'){
    const game=gameInfo().lib.games?.find(g=>g.id===id);if(!game)return;
    modal('Abrir '+game.name,'O jogo será aberto no computador.','Abrir',()=>command('/steam/launch?id='+encodeURIComponent(id)+'&widget=gaming/steam-library'));return;
  }
  if(kind==='vcrop'){vid.crop=vid.crop==='video'?'full':'video';}
  if(kind==='plpage'){const pages=plPages(plList().length);plPage=(plPage+(key==='prev'?-1:1)+pages)%pages;}
  if(kind==='plopen'){plOpen=id;}
  if(kind==='plback'){plOpen=null;}
  if(kind==='ytmplay')return command('/ytm/play?list='+encodeURIComponent(id));
  if(kind==='ytmv')return command('/ytm/play?v='+encodeURIComponent(key)+'&list='+encodeURIComponent(rest.join(':')));
  if(kind==='libpage'){const pages=libPages(libraryGames(gameInfo().lib.games));libPage=(libPage+(key==='prev'?-1:1)+pages)%pages;}
  if(kind==='decision'){
    const approval=safeItems(data('/approvals').items).find(x=>x.id===rest.join(':'));
    if(!approval)return notify('Solicitação expirada.');
    return command('/approvals/'+encodeURIComponent(approval.id)+'?decision='+key);
  }
  if(kind==='timer'){if(focus.end){focus.left=remaining();focus.end=null;}else focus.end=Date.now()+focus.left;write('focus',focus);}
  if(kind==='phase'&&key in phases)setPhase(key);
  if(kind==='fstep'){const d=Number(rest[0])||0;if(key==='cycles')focus.cycles=Math.max(2,Math.min(12,focus.cycles+d));else if(key in phases){focus.durations[key]=Math.max(1,Math.min(90,focus.durations[key]+d));if(focus.phase===key&&!focus.end)setPhase(focus.phase);}write('focus',focus);}
  if(kind==='reset')setPhase(focus.phase);
  if(kind==='skip')setPhase(nextPhase(false));
  // an input field, not a native dialog: the app's WebView does not implement onJsPrompt, so a native prompt returns null there
  if(kind==='connect'&&(key==='notion'||key==='calendar')){notify('Abrindo a configuração no computador…');return command('/connect/open?what='+key);}
  if(activeBox)activeBox.__html=null;
  render(true);
}
function touch(){activity=Date.now();}
$('rail').innerHTML=`<div class="mark">DH</div>${Object.entries(labels).map(([key,label])=>`<button class="nav" data-page="${key}" aria-label="${esc(label)}">${symbol(key)}</button>`).join('')}${navIcon('settings','Ajustes','settings','nav end')}`;
app.addEventListener('click',e=>{
  const el=e.target.closest('button');if(!el)return;
  if(el.dataset.page)return go(el.dataset.page);
  if(el.dataset.action==='settings')return go('settings');
  if(el.dataset.action)action(el.dataset.action);
});
app.addEventListener('pointerdown',touch,{passive:true});
// Deslizar: dedo para cima = próxima página do menu lateral, para baixo = anterior; para os lados = subpágina.
// A troca acontece assim que o dedo passa do limite (sem esperar soltar). Se a lista ainda pode rolar naquela direção, o gesto é só
// rolagem. Campos, barras de volume e janelas abertas não disparam.
const pageOrder=[...Object.keys(labels),'settings'];
let swipe=null;
function scroller(el){for(let n=el;n&&n!==app;n=n.parentElement)if(n.scrollHeight>n.clientHeight+1&&/(auto|scroll)/.test(getComputedStyle(n).overflowY))return n;return null;}
const canScroll=(el,dy)=>dy>0?el.scrollTop>0:el.scrollTop+el.clientHeight<el.scrollHeight-1;   // dedo desce = lista sobe
function swipeTo(dx,dy,lib){
  if(Math.abs(dx)<=Math.abs(dy)){
    const next=pageOrder[pageOrder.indexOf(page)+(dy<0?1:-1)];
    if(next)go(next,undefined,dy<0?'up':'down');
    return;
  }
  if(lib&&page==='gaming'&&view==='library'){action('libpage:'+(dx<0?'next':'prev'));return;}
  if(lib&&page==='media'&&view==='playlists'&&!plOpen){action('plpage:'+(dx<0?'next':'prev'));return;}   // arrastar as capas = trocar de página da biblioteca
  const keys=Object.keys(tabs[page]??{}), next=keys[keys.indexOf(view)+(dx<0?1:-1)];
  if(keys.includes(view)&&next)action('view:'+next);
}
app.addEventListener('touchstart',e=>{
  if(e.touches.length!==1||!$('modal').hidden||resting()||e.target.closest?.('input,textarea,select,[contenteditable]')){swipe=null;return;}
  const t=e.touches[0], area=scroller(e.target);
  swipe={x:t.clientX,y:t.clientY,at:Date.now(),area,top:area?.scrollTop??0,done:false,lib:!!e.target.closest?.('.lib-grid,.pl-grid')};
},{passive:true});
app.addEventListener('touchmove',e=>{
  const s=swipe;if(!s||s.done)return;
  if(Date.now()-s.at>1200){swipe=null;return;}
  const t=e.touches[0], dx=t.clientX-s.x, dy=t.clientY-s.y, ax=Math.abs(dx), ay=Math.abs(dy);
  if(s.area&&(Math.abs(s.area.scrollTop-s.top)>2||(ay>8&&ay>ax&&canScroll(s.area,dy)))){s.done=true;return;}   // é rolagem
  if(Math.max(ax,ay)<36*Math.min(innerWidth/640,innerHeight/360))return;
  if(ay>ax*1.4){s.done=true;swipeTo(0,dy);}
  else if(ax>ay*1.4){s.done=true;swipeTo(dx,0,s.lib);}
},{passive:true});
app.addEventListener('touchend',()=>{swipe=null;},{passive:true});
app.addEventListener('touchcancel',()=>{swipe=null;},{passive:true});
$('modal-cancel').onclick=()=>{$('modal').hidden=true;};
$('ambient').onclick=()=>ambient(false);
app.addEventListener('change',e=>{
  const el=e.target;
  if(el.id==='volume')command('/volume?level='+Number(el.value));
  if(el.id==='seek'||el.id==='hseek')command('/media/seek?ms='+Number(el.value));
  if(el.id==='brightness')write('brightness',Number(el.value));
  if(el.dataset.session)command('/controls/command/session?id='+encodeURIComponent(el.dataset.session)+'&value='+Number(el.value));
  if(el.dataset.ntask){if(busy||!cache.online){el.checked=!el.checked;return;}   // outro comando em andamento: desfaz o toque em vez de perdê-lo calado
    const nt=cache.api['/notion/tasks'];const t=nt?.tasks?.find(x=>x.id===el.dataset.ntask);if(t)t.done=el.checked;el.blur();command('/notion/done?id='+encodeURIComponent(el.dataset.ntask)+'&done='+(el.checked?1:0));}   // marca já na tela; o agente confirma no Notion
  if(el.dataset.duration in phases){focus.durations[el.dataset.duration]=Math.max(1,Math.min(90,Number(el.value)||1));if(focus.phase===el.dataset.duration&&!focus.end)setPhase(focus.phase);write('focus',focus);}
  if(el.id==='cycles'){focus.cycles=Math.max(2,Math.min(12,Number(el.value)||4));write('focus',focus);}
});
app.addEventListener('input',e=>{if(e.target.id==='brightness'){const t=$('brightval');if(t)t.textContent=e.target.value+'%';}});
function size(){
 const ratio=Math.min(innerWidth/640,innerHeight/360);
 $('frame').style.width=640*ratio+'px';$('frame').style.height=360*ratio+'px';app.style.transform=`scale(${ratio})`;
}
async function refresh(){
 if(inflight||document.hidden)return;inflight=true;
 try{
  if(host){const current=host.snapshot();cache.online=current.online===true;cache.state=cache.online?current.state:null;cache.transport=(cache.online?current.transport:null)||'';}
  else {try{cache.state=await request('/state');cache.online=true;}catch{cache.online=false;cache.state=null;}cache.transport='';}
  const active=page;
  const paths=active==='home'?['/media']:active==='gaming'?['/steam/library','/push',...(host?[]:['/config'])]:active==='media'?['/media',view==='mixer'?'/controls/state':'/controls/spotify/state',...(view==='playlists'||media()?.app==='SimpMusic'?['/simpmusic/state']:[]),...(view==='playlists'?['/ytm/playlists']:[]),...(view==='playlists'||media()?.app==='YT Music'?['/ytm/state']:[]),...(view==='playlists'&&plOpen?[plUrl(plOpen)]:[])]:active==='ai'?['/quotas','/work','/approvals']:active==='daily'?['/calendar','/feeds','/push','/notion/tasks',...(!host&&view==='utilities'?['/weather']:[])]:active==='deck'&&!host?['/config']:[];
  await Promise.all(paths.map(async p=>{try{cache.api[p]=await request(p);if(p==='/media')mediaAt=Date.now();}catch{if(!['/steam/library','/notion/tasks','/calendar'].includes(p)||!cache.online||!cache.api[p])cache.api[p]=null;}}));   // uma falha momentânea não esvazia a biblioteca: fica a última lista boa
  if(active==='daily'&&view==='utilities')host?.loadWeather(); if(active==='daily'&&view==='news')loadMarkets(); if(cache.online&&Date.now()-offeredAt>2500){offeredAt=Date.now();try{cache.api['/steam/library']=await request('/steam/library');}catch{}}
  // o ytmdesktop carrega a música mas espera um clique no próprio app na primeira vez: avisa uma vez
  if(cache.api['/ytm/state']?.waiting){if(!ytmWarned){ytmWarned=true;notify('Clique em ▶ uma vez no ytmdesktop (só na primeira vez).');}}else ytmWarned=false;
  // D46: o aviso "Jogo detectado" só vem do FPS ao vivo do coletor. O RunningAppID do Steam pode ficar preso num jogo já fechado e abria o aviso a cada abertura do app.
  const {stats}=gameInfo(); const game=cache.online?(stats?{id:stats.g.exe||stats.g.n,name:stats.g.n}:null):null;
  if(!game)offered=null;
  else if(offered!==game.id){offered=game.id;if(page!=='gaming'&&$('modal').hidden&&!resting())modal('Jogo detectado',game.name,'Abrir Gaming',()=>go('gaming','simple'));}
  render();
  if(page==='media'&&view==='video')videoLoop();
  warm();
 }finally{inflight=false;}
}
// Monta as outras telas aos poucos, só quando ninguém está tocando, para a primeira troca de cada tela também ser instantânea.
let warmed=false;
const idleFor=ms=>new Promise(resolve=>{const check=()=>{if(!resting()&&!document.hidden&&Date.now()-activity>900&&performance.now()>animUntil)resolve();else setTimeout(check,ms);};setTimeout(check,ms);});
async function warm(){
  if(warmed)return;warmed=true;
  await idleFor(800);
  await Promise.all(['/media','/steam/library','/push','/controls/state','/controls/spotify/state','/quotas','/work','/approvals','/calendar','/feeds'].map(async p=>{try{cache.api[p]=await request(p);}catch{/* a tela mostra "indisponível" */}}));
  for(const p of pageOrder)for(const v of Object.keys(tabs[p]??{}).length?Object.keys(tabs[p]):['']){
    const key=p+':'+v;
    if(boxes.has(key))continue;
    await idleFor(250);
    const savedPage=page, savedView=view;
    page=p;view=v;
    try{const box=boxFor(key);box.__html=pageHtml(p);patch(box,box.__html,{tween:false});}
    catch(error){console.warn('warm',key,error);boxes.get(key)?.remove();boxes.delete(key);}
    finally{page=savedPage;view=savedView;}
  }
}
setInterval(()=>{
 writeStatus();
 if(focus.end&&remaining()===0){setPhase(nextPhase(true),true);notify('Etapa concluída.');render();}
 const t=$('focusclock'),r=$('focusring');
 if(t){const ms=remaining();t.textContent=time(ms);if(r)r.setAttribute('stroke-dashoffset',String(370.7*ms/(focus.durations[focus.phase]*60000)));}
 if(idleSeconds&&page!=='media'&&!resting()&&$('modal').hidden&&Date.now()-activity>idleSeconds*1000)ambient(true);
},500);
setInterval(refresh,1700);
window.addEventListener('resize',size);
window.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('modal').hidden)$('modal').hidden=true;else ambient(false);}});
size();render();refresh();

