// ================= 界面外壳：弹层 / 菜单 / 悬浮控制 / 手势 的唯一调度处 =================
window.__errs ||= [];
(() => {
// 优先级（高→低）：设置页 > 底部面板(外观/目录/更多) > 菜单栏 > 正文
const root = document.documentElement, body = document.body;
const COARSE = matchMedia('(pointer:coarse)').matches || (navigator.maxTouchPoints > 0 && matchMedia('(hover:none)').matches);
root.classList.toggle('touch', COARSE);
const el = (t, p = {}) => Object.assign(document.createElement(t), p);
const scrim = el('div', { id: 'scrim', hidden: true }), phead = el('div', { id: 'phead' }), pfoot = el('div', { id: 'pfoot' }), more = el('div', { id: 'more', hidden: true }), cbar = el('div', { id: 'cbar' });
body.append(scrim, phead, pfoot, more, cbar);

addEventListener('error', e => say('出错：' + (e.message || '').slice(0, 60)));
// ---------- 状态 ----------
const SHEETS = ['look', 'drawer', 'more'];
const sheetOpen = () => SHEETS.find(id => !$(id).hidden);
const UI = {
  anyOverlay: () => !!sheetOpen() || $('dlg').open,
  closeSheets() { SHEETS.forEach(id => { if (!$(id).hidden) $(id).hidden = true; }); },
  closeAll() { this.closeSheets(); if ($('dlg').open) $('dlg').close(); }
};
const setMenu = on => { body.classList.toggle('menu', on); if (on) UI.closeSheets(); };
let opened = [], pushed = false;
function derive() {   // 由当前真实状态推导出遮罩、样式类和返回键栈，保证幂等
  const now = SHEETS.filter(id => !$(id).hidden);
  now.forEach(id => { if (!opened.includes(id)) opened.push(id); });
  opened = opened.filter(id => now.includes(id));
  if (now.length > 1) { const keep = opened.at(-1); now.forEach(id => { if (id !== keep) $(id).hidden = true; }); return; }   // 同时只开一个面板
  const any = now.length > 0 || $('dlg').open, modalNow = now.some(id => id !== 'look') || $('dlg').open;   // 外观面板不压暗、不拦截正文
  if (scrim.hidden === modalNow) scrim.hidden = !modalNow;
  body.classList.toggle('sheet-open', any);
  if (any && !pushed) { history.pushState({ ov: 1 }, ''); pushed = true; }          // 安卓返回键先关面板
  if (!any && pushed) { pushed = false; if (history.state?.ov) history.back(); }
}
new MutationObserver(derive).observe(body, { subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });
addEventListener('popstate', () => { if (pushed) { pushed = false; UI.closeAll(); } });
scrim.onclick = () => UI.closeAll();
addEventListener('keydown', e => { if (e.key === 'Escape') { if (UI.anyOverlay()) UI.closeAll(); else setMenu(false); } });

// ---------- 正文手势：唯一的点按 / 滑动入口 ----------
const T = $('text');
const sheetDlg = el('dialog', { id: 'sheet' }); body.append(sheetDlg);
let down = null, lastTap = 0, tapT = 0;
T.addEventListener('pointerdown', e => { down = (e.pointerType === 'mouse' && e.button) ? null : { x: e.clientX, y: e.clientY, t: Date.now() }; });
T.addEventListener('pointercancel', () => { down = null; });
const modal = () => $('dlg').open || ['drawer', 'more'].includes(sheetOpen());
const tapAt = (x, inText) => {
  if (modal()) return UI.closeAll();                               // 1) 目录/更多/设置：点空白只关它们
  if (sheetOpen() === 'look') return;                              //    外观面板常驻：点正文不会关闭，方便边调边看
  if (body.classList.contains('menu')) return setMenu(false);      // 2) 菜单在：只收起菜单
  if (inText && S.flip === 'tap' && (x < .25 || x > .75)) return turn(x < .25 ? -1 : 1);   // 3) 两侧翻页
  setMenu(true);                                                   // 4) 中间 / 页眉页脚空白：呼出菜单
};
T.addEventListener('pointerup', e => {
  if (!down) return; const d = down; down = null;
  if (Date.now() - (window.justPinched || 0) < 500) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (S.flip === 'tap' && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) return modal() || turn(dx < 0 ? 1 : -1);
  if (Math.hypot(dx, dy) > 12 || Date.now() - d.t > 450 || String(getSelection())) return;   // 不是轻点（滚动、长按、选字）
  tapAt(e.clientX / innerWidth, true);
});
// 正文以外的空白（页眉页脚区域）：任意位置都能呼出 / 收起菜单，朗读时也一样
$('reader').addEventListener('pointerup', e => { if (e.target === $('reader') && !e.button) tapAt(.5, false); });
// 长按段落：弹出“从这里朗读 / 加书签 / 复制”（取代容易误触的双击）
T.addEventListener('contextmenu', e => {
  const p = e.target.closest?.('p'); if (!p) return; e.preventDefault(); clearTimeout(tapT);
  const i = +p.dataset.i; navigator.vibrate?.(20);
  sheetDlg.replaceChildren(el('h4', { textContent: paras[i].slice(0, 24) + '…' }),
    btn('从这里朗读', () => { sheetDlg.close(); stop(); go(i); play(); }),
    btn('在这里加书签', () => { sheetDlg.close(); go(i); addMark(); }),
    btn('复制本段', () => { sheetDlg.close(); navigator.clipboard?.writeText(paras[i]).then(() => say('已复制')); }),
    btn('取消', () => sheetDlg.close()));
  sheetDlg.showModal();
});
T.addEventListener('dblclick', () => clearTimeout(tapT));
$('lookx').onclick = () => { $('look').hidden = true; };
// 电脑：鼠标滚轮翻页（分页模式下页面本身不滚动）
let wheelLock = 0, wheelAcc = 0;
addEventListener('wheel', e => {
  if (!cur || !body.classList.contains('paged') || modal() || e.ctrlKey || e.target.closest?.('#look,#drawer,#more,dialog,#top,footer')) return;
  e.preventDefault(); wheelAcc += e.deltaY;
  if (Date.now() < wheelLock || Math.abs(wheelAcc) < 40) return;
  const d = wheelAcc > 0 ? 1 : -1; wheelAcc = 0; wheelLock = Date.now() + 380; turn(d);
}, { passive: false });
// 双指缩放调字号
let pd = 0, base = 0, pinched = false;
const dist = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
T.addEventListener('touchstart', e => { if (e.touches.length === 2) { pd = dist(e); base = S.fs; clearTimeout(tapT); } }, { passive: true });
T.addEventListener('touchmove', e => {
  if (e.touches.length !== 2 || !pd) return; window.justPinched = Date.now();
  const fs = Math.round(Math.min(32, Math.max(14, base * dist(e) / pd)));
  if (fs !== S.fs) { S.fs = fs; root.style.setProperty('--fs', fs + 'px'); pinched = true; }
}, { passive: true });
T.addEventListener('touchend', e => { if (!pd || e.touches.length >= 2) return; pd = 0; window.justPinched = Date.now(); if (pinched) { pinched = false; keep(); $('fs').value = S.fs; if (cur) render(); say('字号 ' + S.fs); } });
// 底部菜单里的按钮：先收起菜单再打开面板，避免叠在一起
for (const [btnId, fn] of [['lookBtn', () => { $('look').hidden = !$('look').hidden; }], ['side', () => openDrawer(tab)]]) $(btnId).onclick = () => { const was = !$(btnId === 'lookBtn' ? 'look' : 'drawer').hidden; UI.closeSheets(); if (!was) fn(); };
$('tToc').onclick = () => openDrawer('toc'); $('tMarks').onclick = () => openDrawer('marks'); $('shut').onclick = () => UI.closeSheets();

// ---------- 悬浮控制：触屏用精简控制条，电脑保留原悬浮窗 ----------
const act = t => acts.find(a => a[1] === t)[2];
const pill = [['☰', 'menu'], ['‹', '上一句'], ['▶', 'play'], ['›', '下一句'], ['⋯', 'more']];
cbar.append(...pill.map(([t, k]) => { const b = btn(t, () => { if (k === 'play') { if (!cur) return; playing ? act('暂停/继续')() : $('play').click(); } else if (k === 'menu') setMenu(true); else if (k === 'more') { setMenu(false); more.hidden = false; } else act(k)(); }); b.dataset.k = k; return b; }));
more.append(el('h4', { textContent: '朗读与更多' }), ...acts.filter(a => a[1] !== '收起/展开').map(([t, title, f]) => btn(`${t}  ${title}`, () => { more.hidden = true; f(); })), btn('隐藏悬浮控制', () => { S.float = false; keep(); more.hidden = true; say('可在 设置 → 基本设置 中重新打开悬浮窗'); }), btn('关闭', () => { more.hidden = true; }));
setInterval(() => {
  const show = !!cur && S.float && !body.classList.contains('menu') && !body.classList.contains('sheet-open') && !$('dlg').open;
  cbar.classList.toggle('on', show && COARSE); $('fab').classList.toggle('away', !show);
  cbar.querySelector('[data-k=play]').textContent = playing && !paused ? '⏸' : '▶';
}, 300);
home = (h => () => { UI.closeAll(); setMenu(false); h(); })(home);
open = (o => async id => { setMenu(false); UI.closeSheets(); return o(id); })(open);

// ---------- 设置页：手机上改成“分类列表 → 单项详情” ----------
const dlg = $('dlg'), cards = [...dlg.querySelectorAll('.card')], smenu = el('div', { id: 'smenu' }), back = btn('‹ 返回', () => view('menu'));
back.id = 'sback'; $('close').before(back);
cards.forEach((c, i) => smenu.append(el('button', { className: 'sitem', textContent: c.querySelector('h3').textContent + '  ›', onclick: () => view(i) })));
dlg.querySelector('.row').after(smenu);
function view(v) { dlg.dataset.view = v; cards.forEach((c, i) => c.classList.toggle('on', i === v)); dlg.scrollTop = 0; if (v === cards.length - 1 || cards[v]?.querySelector('#roles')) roles(); }
new MutationObserver(() => { if (dlg.open && COARSE) view('menu'); }).observe(dlg, { attributes: true, attributeFilter: ['open'] });

$('castBtn').onclick = () => { UI.closeSheets(); $('cfg').click(); roles(); const i = cards.findIndex(c => c.querySelector('#roles')); setTimeout(() => { if (COARSE) view(i); else $('roles').scrollIntoView(); }, 0); };
// ---------- 诊断信息（遇到问题时在 设置 里查看）----------
smenu.append(el('button', { className: 'sitem', textContent: '诊断信息  ›', onclick: () => {
  const info = [`版本 v27 · ${COARSE ? '触屏' : '鼠标'} · 视口 ${innerWidth}×${innerHeight} · 屏幕 ${screen.width}`, `翻页 ${S.mode}/${S.flip} · 双栏 ${S.dual} · 悬浮窗 ${S.float}`, `书籍 ${cur ? cur.title + ' pos=' + cur.pos : '未打开'} · 本机 ${Object.keys(lib).length} 条`, `菜单 ${body.classList.contains('menu')} · 面板 ${sheetOpen() || '无'}`, `错误记录（${(window.__errs || []).length}）:`, ...(window.__errs || []).slice(-8)].join('\n');
  sheetDlg.replaceChildren(el('h4', { textContent: '诊断信息' }), el('pre', { textContent: info, style: 'white-space:pre-wrap;font-size:12px;user-select:text' }), btn('复制', () => navigator.clipboard?.writeText(info).then(() => say('已复制'))), btn('关闭', () => sheetDlg.close()));
  sheetDlg.showModal();
} }));
// ---------- 页眉页脚 / 提示条 ----------
let headsKey = '', headsList = [];
const headIdx = () => { const k = cur.id + ':' + paras.length; if (k !== headsKey) { headsKey = k; headsList = heads(); } return headsList; };
setInterval(() => {
  if (!cur || !body.classList.contains('paged')) return;
  const h = headIdx().filter(i => i <= cur.pos).pop(), d = new Date();
  phead.textContent = cur.title;
  pfoot.replaceChildren(el('span', { textContent: h != null ? paras[h].slice(0, 24) : '' }), el('span', { textContent: `${pct(cur)}%  ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }));
}, 800);
let toast; new MutationObserver(() => { clearTimeout(toast); toast = setTimeout(() => $('msg').textContent = '', 4000); }).observe($('msg'), { childList: true });

// ---------- 书架卡片：封面 + 进度 + “管理” ----------
function manage(card) {
  const b = lib[card.dataset.id], acts2 = [...card.querySelectorAll('button')].filter(x => x !== card.firstChild && !x.classList.contains('more'));
  sheetDlg.replaceChildren(el('h4', { textContent: b.title }), ...acts2.map(x => btn(x.textContent === '★' ? '取消收藏' : x.textContent === '☆' ? '加入收藏' : x.textContent, () => { sheetDlg.close(); x.click(); })), btn('取消', () => sheetDlg.close()));
  sheetDlg.showModal();
}
const shelfS = shelf;
shelf = () => {
  shelfS();
  document.querySelectorAll('.book').forEach(d => {
    if (d.querySelector('.more')) return; const b = lib[d.dataset.id]; if (!b) return;
    const bar = el('div', { className: 'pbar', innerHTML: '<i></i>' }); bar.firstChild.style.width = pct(b) + '%';
    const m = btn('⋯ 管理', () => manage(d)); m.className = 'more'; d.append(bar, m);
  });
};
shelf();
$('resync').onclick = () => { S.since = 0; syncing = false; $('sst').textContent = '同步中…'; sync(); };
if (COARSE && innerWidth > screen.width * 1.4 && !localStorage.deskTip) { localStorage.deskTip = 1; say('检测到“桌面版网站”模式，请在浏览器菜单中关闭，否则手机排版不会生效'); }
})();
