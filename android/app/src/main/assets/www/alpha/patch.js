// Atualiza a tela trocando só o que mudou, em vez de refazer todos os elementos.
// Antes: content.innerHTML = html a cada número novo recriava os cards, o brilho de cada card recomeçava
// do zero e a tela "piscava". Aqui os elementos são reaproveitados e só texto/atributos diferentes são tocados.
const tweens = new WeakMap();
const NUMBER = /^(-?\d[\d.]*(?:,\d+)?)(.*)$/;
const parse = text => { const m = NUMBER.exec(text); return m ? {value: Number(m[1].replace(/\./g, '').replace(',', '.')), decimals: (m[1].split(',')[1] ?? '').length, suffix: m[2]} : null; };
const format = (value, decimals, suffix) => new Intl.NumberFormat('pt-BR', {minimumFractionDigits: decimals, maximumFractionDigits: decimals}).format(value) + suffix;
const ease = t => 1 - Math.pow(1 - t, 3);
export const TWEEN_MS = 1050;

// Número que muda desliza até o novo valor (ease-out, 1050 ms) em vez de trocar de uma vez.
function tweenText(node, next, enabled) {
  const state = tweens.get(node);
  if (state && state.target === next) return;
  const from = parse(node.data), to = parse(next);
  if (!enabled || !from || !to || from.suffix !== to.suffix || from.value === to.value || !node.parentElement?.classList.contains('value')) {
    if (state) tweens.delete(node);
    if (node.data !== next) node.data = next;
    return;
  }
  const start = performance.now(), decimals = Math.max(from.decimals, to.decimals);
  const token = {target: next, id: 0};
  tweens.set(node, token);
  let last = 0;
  const step = now => {
    if (tweens.get(node) !== token) return;
    const t = Math.min(1, (now - start) / TWEEN_MS);
    if (t === 1) { node.data = next; tweens.delete(node); return; }
    if (now - last >= 50) { last = now; node.data = format(from.value + (to.value - from.value) * ease(t), decimals, to.suffix); }
    token.id = requestAnimationFrame(step);
  };
  token.id = requestAnimationFrame(step);
}

function syncAttributes(from, to) {
  for (const {name} of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const {name, value} of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
}

function syncNode(from, to, options) {
  if (from.nodeType === 3 || from.nodeType === 8) {
    if (from.nodeType === 3) tweenText(from, to.data, options.tween); else if (from.data !== to.data) from.data = to.data;
    return;
  }
  syncAttributes(from, to);
  const tag = from.nodeName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    // quem está digitando/arrastando não é interrompido
    if (from !== document.activeElement) {
      if (tag === 'INPUT' && (from.type === 'checkbox' || from.type === 'radio')) from.checked = to.hasAttribute('checked');
      else if (from.value !== (tag === 'TEXTAREA' ? to.textContent : to.getAttribute('value') ?? '')) from.value = tag === 'TEXTAREA' ? to.textContent : to.getAttribute('value') ?? '';
    }
    if (tag === 'TEXTAREA') return;
  }
  syncChildren(from, to, options);
}

function syncChildren(from, to, options) {
  let a = from.firstChild, b = to.firstChild;
  while (b) {
    const nextB = b.nextSibling;
    if (!a) from.appendChild(b);
    else if (a.nodeType === b.nodeType && a.nodeName === b.nodeName) { const nextA = a.nextSibling; syncNode(a, b, options); a = nextA; }
    else { const nextA = a.nextSibling; from.replaceChild(b, a); a = nextA; }
    b = nextB;
  }
  while (a) { const nextA = a.nextSibling; from.removeChild(a); a = nextA; }
}

export function patch(root, html, options = {}) {
  const template = document.createElement('template');
  template.innerHTML = html;
  syncChildren(root, template.content, options);
}
