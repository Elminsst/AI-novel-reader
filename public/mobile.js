// ---------- 手机阅读优化 v24（基于原版 + 可靠菜单唤出 / Bottom Sheet / 快捷操作）----------
const pheader = Object.assign(document.createElement('div'), { id: 'phead' }),
      pfooter = Object.assign(document.createElement('div'), { id: 'pfoot' }),
      scrim   = Object.assign(document.createElement('div'), { id: 'scrim', hidden: true });
document.body.append(pheader, pfooter, scrim);

const isMobile = () => matchMedia('(max-width:700px),(pointer:coarse)').matches;

const closeSheets = () => {
  $('look').hidden = true;
  $('drawer').hidden = true;
  document.body.classList.remove('sheet-open');
};
scrim.onclick = closeSheets;

new MutationObserver(() => {
  const open = !$('look').hidden || !$('drawer').hidden;
  if (scrim.hidden === open) scrim.hidden = !open;
  document.body.classList.toggle('sheet-open', open);
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });

// 分页页眉页脚
let headsKey = '', headsList = [];
const headIdx = () => {
  const k = (cur && cur.id) + ':' + paras.length;
  if (k !== headsKey) { headsKey = k; headsList = typeof heads === 'function' ? heads() : []; }
  return headsList;
};
setInterval(() => {
  if (!cur || !document.body.classList.contains('paged')) return;
  const h = headIdx().filter(i => i <= cur.pos).pop(), d = new Date();
  pheader.textContent = cur.title || '';
  pfooter.replaceChildren(
    Object.assign(document.createElement('span'), { textContent: h != null ? (paras[h] || '').slice(0, 24) : '' }),
    Object.assign(document.createElement('span'), { textContent: `${pct(cur)}%  ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` })
  );
}, 800);

// toast 自动消失
let toast;
new MutationObserver(() => {
  clearTimeout(toast);
  toast = setTimeout(() => { if ($('msg')) $('msg').textContent = ''; }, 4000);
}).observe($('msg'), { childList: true });

// 书架管理入口
const sheetDlg = Object.assign(document.createElement('dialog'), { id: 'sheet' });
document.body.append(sheetDlg);
function manage(card) {
  const b = lib[card.dataset.id];
  if (!b) return;
  const acts = [...card.querySelectorAll('button')].filter(x => x !== card.firstChild && !x.classList.contains('more'));
  sheetDlg.replaceChildren(
    Object.assign(document.createElement('h4'), { textContent: b.title }),
    ...acts.map(x => btn(
      x.textContent === '★' ? '取消收藏' : x.textContent === '☆' ? '加入收藏' : x.textContent,
      () => { sheetDlg.close(); x.click(); }
    )),
    btn('取消', () => sheetDlg.close())
  );
  sheetDlg.showModal();
}
const shelfM = shelf;
shelf = () => {
  shelfM();
  document.querySelectorAll('.book').forEach(d => {
    if (d.querySelector('.more')) return;
    const b = lib[d.dataset.id]; if (!b) return;
    const bar = document.createElement('div');
    bar.className = 'pbar';
    bar.innerHTML = '<i></i>';
    bar.firstChild.style.width = pct(b) + '%';
    const more = btn('⋯ 管理', () => manage(d));
    more.className = 'more';
    d.append(bar, more);
  });
};
shelf();

// Bottom Sheet 拖拽关闭
function enhanceSheet(el) {
  if (!el || el.querySelector('.sheet-handle')) return;
  const handle = document.createElement('div');
  handle.className = 'sheet-handle';
  handle.innerHTML = '<i></i>';
  el.prepend(handle);
  let startY = 0, currentY = 0, dragging = false;
  handle.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY; currentY = 0; dragging = true;
    el.style.transition = 'none';
  }, { passive: true });
  handle.addEventListener('touchmove', e => {
    if (!dragging) return;
    currentY = Math.max(0, e.touches[0].clientY - startY);
    el.style.transform = `translateY(${currentY}px)`;
  }, { passive: true });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    el.style.transition = '';
    if (currentY > 110) { closeSheets(); el.style.transform = ''; }
    else el.style.transform = '';
  };
  handle.addEventListener('touchend', end);
  handle.addEventListener('touchcancel', end);
}
new MutationObserver(() => {
  if (!$('drawer').hidden) enhanceSheet($('drawer'));
  if (!$('look').hidden) enhanceSheet($('look'));
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });

// 双指缩放字号
let pd = 0, base = 0, pinched = false;
const dist = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
$('text').addEventListener('touchstart', e => {
  if (e.touches.length === 2) { pd = dist(e); base = S.fs; }
}, { passive: true });
$('text').addEventListener('touchmove', e => {
  if (e.touches.length !== 2 || !pd) return;
  window.justPinched = Date.now();
  const fs = Math.round(Math.min(32, Math.max(14, base * dist(e) / pd)));
  if (fs !== S.fs) {
    S.fs = fs;
    document.documentElement.style.setProperty('--fs', fs + 'px');
    pinched = true;
  }
}, { passive: true });
$('text').addEventListener('touchend', e => {
  if (!pd || e.touches.length >= 2) return;
  pd = 0;
  window.justPinched = Date.now();
  if (pinched) {
    pinched = false;
    keep();
    if ($('fs')) $('fs').value = S.fs;
    if (cur) render();
    say('字号 ' + S.fs);
  }
});

if (matchMedia('(pointer:coarse)').matches && innerWidth > screen.width * 1.4 && !localStorage.deskTip) {
  localStorage.deskTip = 1;
  say('检测到“桌面版网站”模式，建议在浏览器菜单中关闭，排版会更适合手机');
}
if ($('resync')) $('resync').onclick = () => {
  S.since = 0; syncing = false;
  if ($('sst')) $('sst').textContent = '同步中…';
  sync();
};

// ---------- 可靠唤出底部菜单（touch 轻点）----------
let tsX = 0, tsY = 0, tsT = 0;
$('text').addEventListener('touchstart', e => {
  if (e.touches.length !== 1) return;
  tsX = e.touches[0].clientX;
  tsY = e.touches[0].clientY;
  tsT = Date.now();
}, { passive: true });

$('text').addEventListener('touchend', e => {
  if (Date.now() - (window.justPinched || 0) < 400) return;
  if (e.changedTouches.length !== 1) return;
  const dx = e.changedTouches[0].clientX - tsX;
  const dy = e.changedTouches[0].clientY - tsY;
  const dt = Date.now() - tsT;
  if (Math.abs(dx) >= 18 || Math.abs(dy) >= 18 || dt >= 350) return; // 非轻点

  if (!$('look').hidden || !$('drawer').hidden) {
    closeSheets();
    return;
  }
  document.body.classList.toggle('menu');
  $('look').hidden = true;
}, { passive: true });

// 移动端阻止原 click 再 toggle 一次，避免双击效果
$('text').addEventListener('click', e => {
  if (!isMobile()) return;
  e.stopImmediatePropagation();
}, true);

// 面板按钮
const openPanel = (panel, other) => {
  if (other) other.hidden = true;
  panel.hidden = false;
  document.body.classList.add('menu');
};

const bindMobileUI = () => {
  if ($('side')) $('side').onclick = () => {
    if (!$('drawer').hidden) closeSheets();
    else {
      if (typeof openDrawer === 'function') openDrawer(typeof tab !== 'undefined' ? tab : 'toc');
      else openPanel($('drawer'), $('look'));
      document.body.classList.add('menu');
    }
  };
  if ($('lookBtn')) $('lookBtn').onclick = () => {
    if (!$('look').hidden) closeSheets();
    else openPanel($('look'), $('drawer'));
  };
  if ($('shut')) $('shut').onclick = closeSheets;
  if ($('tToc')) $('tToc').onclick = () => {
    if (typeof openDrawer === 'function') openDrawer('toc');
    document.body.classList.add('menu');
  };
  if ($('tMarks')) $('tMarks').onclick = () => {
    if (typeof openDrawer === 'function') openDrawer('marks');
    document.body.classList.add('menu');
  };
};
[0, 50, 150, 400].forEach(t => setTimeout(bindMobileUI, t));

addEventListener('keydown', e => {
  if (e.key === 'Escape' && (!$('look').hidden || !$('drawer').hidden)) {
    closeSheets();
    e.preventDefault();
  }
});

// ---------- 快捷操作条：跟随 / 自动 / 翻页模式 / 朗读 ----------
function buildQuickBar() {
  if ($('mquick') || !isMobile()) return;
  const foot = document.querySelector('footer.bar');
  if (!foot) return;
  const bar = document.createElement('div');
  bar.id = 'mquick';
  bar.className = 'mquick';
  bar.innerHTML = `
    <button type="button" data-act="follow">跟随</button>
    <button type="button" data-act="auto">自动</button>
    <button type="button" data-act="mode">翻页</button>
    <button type="button" data-act="play">朗读</button>`;
  foot.prepend(bar);

  const syncState = () => {
    const f = bar.querySelector('[data-act=follow]');
    const a = bar.querySelector('[data-act=auto]');
    const m = bar.querySelector('[data-act=mode]');
    const p = bar.querySelector('[data-act=play]');
    if (f) f.classList.toggle('on', !!S.follow);
    if (a) a.classList.toggle('on', !!window.autoT);
    if (m) m.textContent = S.mode === 'scroll' ? '滚动' : '翻页';
    if (p) {
      p.classList.toggle('on', !!playing);
      p.textContent = playing ? '暂停' : '朗读';
    }
  };

  bar.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'follow') {
      S.follow = !S.follow;
      if ($('follow')) $('follow').checked = S.follow;
      if ($('follow2')) $('follow2').checked = S.follow;
      keep();
      say(S.follow ? '已开启跟随' : '已关闭跟随');
    } else if (act === 'auto') {
      if ($('auto_')) $('auto_').click();
      else say('请在外观面板设置自动阅读');
    } else if (act === 'mode') {
      S.mode = S.mode === 'scroll' ? 'paper' : 'scroll';
      if ($('mode')) $('mode').value = S.mode;
      keep();
      if (typeof look === 'function') look();
      if (cur) render();
      say(S.mode === 'scroll' ? '已切换为上下滚动' : '已切换为翻页模式');
    } else if (act === 'play') {
      if ($('play')) $('play').click();
    }
    syncState();
  });
  setInterval(syncState, 600);
  syncState();
}
[100, 500, 1200].forEach(t => setTimeout(() => {
  if (document.querySelector('footer.bar') && !$('mquick')) buildQuickBar();
}, t));
setInterval(() => {
  if (cur && isMobile() && !$('mquick')) buildQuickBar();
}, 2500);
