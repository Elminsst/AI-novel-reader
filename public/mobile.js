// ---------- 手机阅读：页眉页脚、遮罩、提示条、书架卡片 ----------
const pheader = Object.assign(document.createElement('div'), { id: 'phead' }), pfooter = Object.assign(document.createElement('div'), { id: 'pfoot' }), scrim = Object.assign(document.createElement('div'), { id: 'scrim', hidden: true });
document.body.append(pheader, pfooter, scrim);
const closeSheets = () => { $('look').hidden = true; $('drawer').hidden = true; };
scrim.onclick = closeSheets;
new MutationObserver(() => { const want = $('look').hidden && $('drawer').hidden; if (scrim.hidden !== want) scrim.hidden = want; }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'], attributeOldValue: false });
let headsKey = '', headsList = [];
const headIdx = () => { const k = cur.id + ':' + paras.length; if (k !== headsKey) { headsKey = k; headsList = heads(); } return headsList; };
setInterval(() => {
  if (!cur || !document.body.classList.contains('paged')) return;
  const h = headIdx().filter(i => i <= cur.pos).pop(), d = new Date();
  pheader.textContent = cur.title;
  pfooter.replaceChildren(Object.assign(document.createElement('span'), { textContent: h != null ? paras[h].slice(0, 24) : '' }), Object.assign(document.createElement('span'), { textContent: `${pct(cur)}%  ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }));
}, 800);
// 提示条 4 秒后自动消失
let toast; new MutationObserver(() => { clearTimeout(toast); toast = setTimeout(() => $('msg').textContent = '', 4000); }).observe($('msg'), { childList: true });
// 书架：卡片只保留封面、进度和“管理”入口
const sheetDlg = Object.assign(document.createElement('dialog'), { id: 'sheet' }); document.body.append(sheetDlg);
function manage(card) {
  const b = lib[card.dataset.id], acts = [...card.querySelectorAll('button')].filter(x => x !== card.firstChild && !x.classList.contains('more'));
  sheetDlg.replaceChildren(Object.assign(document.createElement('h4'), { textContent: b.title }),
    ...acts.map(x => btn(x.textContent === '★' ? '取消收藏' : x.textContent === '☆' ? '加入收藏' : x.textContent, () => { sheetDlg.close(); x.click(); })), btn('取消', () => sheetDlg.close()));
  sheetDlg.showModal();
}
const shelfM = shelf;
shelf = () => {
  shelfM();
  document.querySelectorAll('.book').forEach(d => {
    if (d.querySelector('.more')) return;
    const b = lib[d.dataset.id]; if (!b) return;
    const bar = document.createElement('div'); bar.className = 'pbar'; bar.innerHTML = '<i></i>'; bar.firstChild.style.width = pct(b) + '%';
    const more = btn('⋯ 管理', () => manage(d)); more.className = 'more'; d.append(bar, more);
  });
};
shelf();

// ---------- 双指缩放调字号（阅读时浏览器自带缩放被禁用，改为重新排版）----------
let pd = 0, base = 0, pinched = false;
const dist = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
$('text').addEventListener('touchstart', e => { if (e.touches.length === 2) { pd = dist(e); base = S.fs; } }, { passive: true });
$('text').addEventListener('touchmove', e => {
  if (e.touches.length !== 2 || !pd) return;
  window.justPinched = Date.now();   // 防止双指缩放结束时被当成左右滑动翻页
  const fs = Math.round(Math.min(32, Math.max(14, base * dist(e) / pd)));
  if (fs !== S.fs) { S.fs = fs; document.documentElement.style.setProperty('--fs', fs + 'px'); pinched = true; }
}, { passive: true });
$('text').addEventListener('touchend', e => {
  if (!pd || e.touches.length >= 2) return;
  pd = 0; window.justPinched = Date.now();
  if (pinched) { pinched = false; keep(); $('fs').value = S.fs; if (cur) render(); say('字号 ' + S.fs); }
});
// 手机使用了“桌面版网站”时给出提示
if (matchMedia('(pointer:coarse)').matches && innerWidth > screen.width * 1.4 && !localStorage.deskTip) { localStorage.deskTip = 1; say('检测到“桌面版网站”模式，建议在浏览器菜单中关闭，排版会更适合手机'); }
$('resync').onclick = () => { S.since = 0; syncing = false; $('sst').textContent = '同步中…'; sync(); };
