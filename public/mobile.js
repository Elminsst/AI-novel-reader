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
