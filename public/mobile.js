// ---------- 手机阅读优化 v22：页眉页脚、遮罩、Bottom Sheet、手势、书架卡片 ----------
const pheader = Object.assign(document.createElement('div'), { id: 'phead' }),
      pfooter = Object.assign(document.createElement('div'), { id: 'pfoot' }),
      scrim   = Object.assign(document.createElement('div'), { id: 'scrim', hidden: true });
document.body.append(pheader, pfooter, scrim);

// 统一关闭所有底部面板
const closeSheets = () => {
  $('look').hidden = true;
  $('drawer').hidden = true;
  document.body.classList.remove('sheet-open');
};
scrim.onclick = closeSheets;

// 监听面板显示状态，同步遮罩与 body class
new MutationObserver(() => {
  const open = !$('look').hidden || !$('drawer').hidden;
  if (scrim.hidden === open) scrim.hidden = !open;
  document.body.classList.toggle('sheet-open', open);
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });

// 分页模式下的页眉页脚
let headsKey = '', headsList = [];
const headIdx = () => {
  const k = cur.id + ':' + paras.length;
  if (k !== headsKey) { headsKey = k; headsList = heads(); }
  return headsList;
};
setInterval(() => {
  if (!cur || !document.body.classList.contains('paged')) return;
  const h = headIdx().filter(i => i <= cur.pos).pop(), d = new Date();
  pheader.textContent = cur.title;
  pfooter.replaceChildren(
    Object.assign(document.createElement('span'), { textContent: h != null ? paras[h].slice(0, 24) : '' }),
    Object.assign(document.createElement('span'), { textContent: `${pct(cur)}%  ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` })
  );
}, 800);

// 提示条 4 秒后自动消失
let toast;
new MutationObserver(() => {
  clearTimeout(toast);
  toast = setTimeout(() => $('msg').textContent = '', 4000);
}).observe($('msg'), { childList: true });

// 书架：卡片只保留封面、进度和“管理”入口
const sheetDlg = Object.assign(document.createElement('dialog'), { id: 'sheet' });
document.body.append(sheetDlg);
function manage(card) {
  const b = lib[card.dataset.id],
        acts = [...card.querySelectorAll('button')].filter(x => x !== card.firstChild && !x.classList.contains('more'));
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

// ---------- Bottom Sheet 增强：拖拽指示条 + 下滑关闭 ----------
function enhanceSheet(el) {
  if (el.querySelector('.sheet-handle')) return;
  const handle = document.createElement('div');
  handle.className = 'sheet-handle';
  handle.innerHTML = '<i></i>';
  el.prepend(handle);

  let startY = 0, currentY = 0, dragging = false;
  const onStart = e => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    currentY = 0;
    dragging = true;
    el.style.transition = 'none';
  };
  const onMove = e => {
    if (!dragging) return;
    currentY = Math.max(0, e.touches[0].clientY - startY);
    el.style.transform = `translateY(${currentY}px)`;
  };
  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    el.style.transition = '';
    if (currentY > 120) {
      closeSheets();
      el.style.transform = '';
    } else {
      el.style.transform = '';
    }
  };
  handle.addEventListener('touchstart', onStart, { passive: true });
  handle.addEventListener('touchmove', onMove, { passive: true });
  handle.addEventListener('touchend', onEnd);
  handle.addEventListener('touchcancel', onEnd);
}
// 在面板显示时增强
new MutationObserver(() => {
  if (!$('drawer').hidden) enhanceSheet($('drawer'));
  if (!$('look').hidden) enhanceSheet($('look'));
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });

// ---------- 双指缩放调字号（阅读时浏览器自带缩放被禁用，改为重新排版）----------
let pd = 0, base = 0, pinched = false;
const dist = e => Math.hypot(
  e.touches[0].clientX - e.touches[1].clientX,
  e.touches[0].clientY - e.touches[1].clientY
);
$('text').addEventListener('touchstart', e => {
  if (e.touches.length === 2) { pd = dist(e); base = S.fs; }
}, { passive: true });
$('text').addEventListener('touchmove', e => {
  if (e.touches.length !== 2 || !pd) return;
  window.justPinched = Date.now();   // 防止双指缩放结束时被当成左右滑动翻页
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
    $('fs').value = S.fs;
    if (cur) render();
    say('字号 ' + S.fs);
  }
});

// 手机使用了“桌面版网站”时给出提示
if (matchMedia('(pointer:coarse)').matches && innerWidth > screen.width * 1.4 && !localStorage.deskTip) {
  localStorage.deskTip = 1;
  say('检测到“桌面版网站”模式，建议在浏览器菜单中关闭，排版会更适合手机');
}

$('resync').onclick = () => {
  S.since = 0;
  syncing = false;
  $('sst').textContent = '同步中…';
  sync();
};

// ---------- 手机端菜单与面板交互增强 ----------
// 打开目录/外观时：关闭另一个面板 + 确保工具栏可见
const openPanel = (panel, other) => {
  other.hidden = true;
  panel.hidden = false;
  document.body.classList.add('menu');
};

// 延迟覆盖 app.js 中的按钮绑定，确保生效
const bindMobileUI = () => {
  // 目录按钮
  $('side').onclick = () => {
    if (!$('drawer').hidden) {
      closeSheets();
    } else {
      // 尽量复用原有 openDrawer 逻辑
      if (typeof openDrawer === 'function') openDrawer(typeof tab !== 'undefined' ? tab : 'toc');
      else openPanel($('drawer'), $('look'));
      document.body.classList.add('menu');
    }
  };
  // 外观按钮
  $('lookBtn').onclick = () => {
    if (!$('look').hidden) {
      closeSheets();
    } else {
      openPanel($('look'), $('drawer'));
    }
  };
  // 关闭按钮
  if ($('shut')) $('shut').onclick = closeSheets;

  // 目录内切换时保持工具栏
  if ($('tToc')) {
    $('tToc').onclick = e => {
      if (typeof openDrawer === 'function') openDrawer('toc');
      document.body.classList.add('menu');
    };
  }
  if ($('tMarks')) {
    $('tMarks').onclick = e => {
      if (typeof openDrawer === 'function') openDrawer('marks');
      document.body.classList.add('menu');
    };
  }
};

// 多次尝试绑定，覆盖后续脚本
setTimeout(bindMobileUI, 0);
setTimeout(bindMobileUI, 50);
setTimeout(bindMobileUI, 200);

// 点击正文时：如果有面板打开则优先关闭面板（捕获阶段）
$('text').addEventListener('click', e => {
  if (!$('look').hidden || !$('drawer').hidden) {
    closeSheets();
    e.stopImmediatePropagation();
  }
}, true);

// 快捷键 Escape 也关闭面板（增强）
addEventListener('keydown', e => {
  if (e.key === 'Escape' && (!$('look').hidden || !$('drawer').hidden)) {
    closeSheets();
    e.preventDefault();
  }
});
