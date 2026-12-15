// ---------- 阅读外观与翻页 ----------
Object.assign(S, { mode: 'paper', font: '"Songti SC","Noto Serif SC",SimSun,serif', bg: '', pad: 22, gap: .6, light: 1, indent: true, dual: false, aspeed: 4, ...JSON.parse(localStorage.cfg || '{}') });
const paged = () => S.mode !== 'scroll';
const step_ = () => $('text').clientWidth + 40;
function look() {
  const r = document.documentElement.style;
  r.setProperty('--font', S.font); r.setProperty('--pad', S.pad + 'px'); r.setProperty('--gap', S.gap + 'em'); r.setProperty('--indent', S.indent ? '2em' : '0');
  S.bg ? r.setProperty('--bg', S.bg) : r.removeProperty('--bg');
  document.body.style.filter = S.light < 1 ? `brightness(${S.light})` : '';
  S.flip = paged() ? 'tap' : 'scroll'; $('flip').value = S.flip;
  document.body.classList.toggle('paged', !!cur && paged());
  const t = $('text'), w = t.clientWidth;
  t.style.columnWidth = cur && paged() && w ? (S.dual && w > 700 ? (w - 40) / 2 : w) + 'px' : '';
}
const baseRender = render;
render = () => {
  baseRender(); const t = $('text'); look();
  if (paged()) { const e = document.createElement('div'); e.className = 'tail'; t.append(e); hi(); }
};
const pageOf = p => Math.floor((p.getBoundingClientRect().left - $('text').getBoundingClientRect().left + $('text').scrollLeft + 5) / step_());
function flipAnim(d) {
  const t = $('text'); t.className = ''; t.style.setProperty('--d', d); void t.offsetWidth;
  if (S.mode !== 'none') t.className = 'anim-' + S.mode;
}
const baseHi = hi;
hi = () => {
  baseHi(); if (!paged()) return;
  const t = $('text'), p = t.querySelector(`[data-i="${cur.pos}"]`); if (!p) return;
  scrollTo(0, 0);
  if (playing && !S.follow) return;
  const x = pageOf(p) * step_();
  if (Math.abs(t.scrollLeft - x) > 2) { flipAnim(x > t.scrollLeft ? 1 : -1); t.scrollLeft = x; }
};
const scrollTurn = turn;
turn = async d => {
  if (!paged()) return scrollTurn(d);
  const t = $('text'), ps = [...t.querySelectorAll('p')], now = Math.round(t.scrollLeft / step_());
  const hit = ps.find(p => pageOf(p) === now + d);
  if (hit) return jump(+hit.dataset.i);
  const start = Math.floor(cur.pos / PAGE) * PAGE, n = d > 0 ? start + PAGE : start - 1;
  if (n < 0) return;
  if (n >= paras.length && !(await more())) return say('已经是最后一页');
  if (n < paras.length) jump(n);
};
$('prev').onclick = () => turn(-1); $('next').onclick = () => turn(1);
addEventListener('resize', () => cur && render());
// 设置项
for (const k of ['mode', 'font', 'bg', 'pad', 'gap', 'light', 'indent', 'dual', 'aspeed']) {
  const el = $(k), c = el.type === 'checkbox';
  c ? el.checked = S[k] : el.value = S[k] || (k === 'bg' ? '#f6ecd4' : '');
  el.oninput = () => { S[k] = c ? el.checked : el.type === 'range' ? +el.value : el.value; keep(); look(); if (cur) render(); };
}
$('bgx').onclick = () => { S.bg = ''; keep(); look(); };
$('theme').addEventListener('input', () => { S.bg = ''; keep(); look(); });
// ---------- 自动阅读 ----------
let autoT;
const stopAuto = () => { clearInterval(autoT); autoT = 0; $('auto_').textContent = '开始自动阅读'; };
$('auto_').onclick = () => {
  if (autoT) return stopAuto();
  stop(); $('look').hidden = true; document.body.classList.remove('menu'); $('auto_').textContent = '停止自动阅读';
  let wait = 0;
  autoT = setInterval(() => {
    if (!cur || playing) return stopAuto();
    if (document.body.classList.contains('menu') || $('dlg').open) return;
    wait += .05;
    if (paged()) { if (wait >= 33 - S.aspeed * 3) { wait = 0; turn(1); } return; }
    if (wait * S.aspeed * 6 >= 1) { scrollBy(0, Math.floor(wait * S.aspeed * 6)); wait = 0; }
    if (innerHeight + scrollY >= document.body.scrollHeight - 4) turn(1);
  }, 50);
};
// ---------- 网络连载自动续章 ----------
const baseMore = more;
more = async () => { const ok = await baseMore(); if (ok && cur) { const y = scrollY; render(); if (!paged()) scrollTo(0, y); } return ok; };
let tried = '';
setInterval(() => {   // 接近末尾时提前抓取下一章
  if (cur?.next && paras.length - cur.pos < 15 && tried !== cur.next) { tried = cur.next; more(); }
}, 1500);
$('cache10').onclick = async () => {
  if (!cur?.next) return say('这本书没有可抓取的下一章');
  const id = cur.id; let n = 0;
  while (n < 10 && cur?.id === id && await more()) { n++; await new Promise(r => setTimeout(r, 800)); }
  say(`已缓存 ${n} 章`);
};
const baseHome = home;
home = () => { stopAuto(); baseHome(); document.body.classList.remove('paged'); };
$('home').onclick = () => home();
// ---------- 模型列表 ----------
for (const t of ['LLM', 'TTS']) {
  const sel = document.createElement('select'); sel.hidden = true; sel.style.width = '100%';
  $(t + 'list').after(sel);
  sel.onchange = () => { if (sel.value) $(t + '_MODEL').value = sel.value; };
  $(t + 'list').onclick = async () => {
    $('cmsg').textContent = '读取模型中…';
    try {
      if (loaded) await post('config', Object.fromEntries(AI.map(k => [k, $(k).value])));   // 先保存刚输入的地址和密钥
      const list = t === 'TTS' && /fish\.audio/.test($('TTS_URL').value) ? ['s2.1-pro-free', 's2.1-pro', 's1'].map(x => ({ id: x, name: x })) : await (await api('models?t=' + t)).json();
      sel.replaceChildren(new Option(`请选择模型（共 ${list.length} 个）`, ''), ...list.map(x => new Option(x.name, x.id)));
      sel.value = list.some(x => x.id === $(t + '_MODEL').value) ? $(t + '_MODEL').value : '';
      sel.hidden = !list.length; $('cmsg').textContent = list.length ? '' : '接口没有返回模型，请手动填写'; sel.scrollIntoView({ block: 'center' });
    } catch (e) { $('cmsg').textContent = e.message; alert('读取模型失败：' + e.message); }
  };
}
look();
