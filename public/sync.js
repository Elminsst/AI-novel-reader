// ---------- 进度自动保存与同步 ----------
let due = 0;
touch = (b = cur) => {   // 本地立即保存；云端最多 5 秒上传一次（不会被连续朗读一直推迟）
  b.updated = Date.now(); if (b === cur && lib[b.id]) lib[b.id] = b;
  db('put', 'lib', lib);
  if (!due) due = setTimeout(() => { due = 0; sync(); }, 5000);
};
setInterval(() => { if (cur && playing && (cur.seg !== seg || cur.segAt !== cur.pos)) { cur.seg = seg; cur.segAt = cur.pos; touch(); } }, 2000);
const flush = () => { if (cur && S.pass) api('sync', { method: 'POST', body: JSON.stringify({ since: Date.now() + 1e9, books: { [cur.id]: cur } }), keepalive: true }).catch(() => {}); };
addEventListener('pagehide', flush);
addEventListener('visibilitychange', () => document.hidden && flush());
const prevOpen = open;
open = async id => { await prevOpen(id); if (cur && cur.segAt === cur.pos) seg = cur.seg || 0; mark_(); };
// ---------- 页面书签 ----------
const ribbon = btn('', () => {
  const vis = visible(), has = getMarks().some(m => vis.includes(m.i));
  cur.marks = has ? getMarks().filter(m => !vis.includes(m.i)) : [...getMarks(), { i: cur.pos, note: '' }].sort((a, b) => a.i - b.i);
  touch(); drawList(); mark_(); say(has ? '已取消本页书签' : '已添加本页书签');
});
ribbon.id = 'ribbon'; ribbon.title = '本页书签'; ribbon.hidden = true; document.body.append(ribbon);
function visible() {
  const box = $('text').getBoundingClientRect();
  const v = [...$('text').querySelectorAll('p')].filter(p => { const r = p.getBoundingClientRect(); return r.left < box.right - 5 && r.right > box.left + 5 && r.bottom > 0 && r.top < innerHeight; }).map(p => +p.dataset.i);
  return v.length ? v : [cur.pos];
}
function mark_() {
  ribbon.hidden = !cur; if (!cur) return;
  const v = visible(); ribbon.classList.toggle('on', getMarks().some(m => v.includes(m.i)));
}
setInterval(mark_, 700);
// ---------- 分享 ----------
const dlg = document.createElement('dialog'); dlg.id = 'share'; document.body.append(dlg);
const excerpt = () => (String(getSelection()).trim() || paras[cur.pos] || '').slice(0, 200);
const quote = () => `${excerpt()}\n——《${cur.title}》`;
const copy = async t => { try { await navigator.clipboard.writeText(t); say('已复制'); } catch { prompt('请手动复制', t); } };
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
async function card() {
  const c = document.createElement('canvas'), x = c.getContext('2d'), lines = [''];
  x.font = '44px serif';
  for (const ch of excerpt()) { if (ch === '\n' || x.measureText(lines.at(-1) + ch).width > 900) lines.push(''); if (ch !== '\n') lines[lines.length - 1] += ch; }
  c.width = 1080; c.height = 300 + lines.length * 76;
  x.fillStyle = '#f8f3dc'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#24211c'; x.font = '44px serif'; lines.forEach((l, i) => x.fillText(l, 90, 140 + i * 76));
  x.fillStyle = '#b5121b'; x.font = '32px sans-serif'; x.textAlign = 'right'; x.fillText(`——《${cur.title.slice(0, 24)}》`, 990, c.height - 80);
  const blob = await new Promise(ok => c.toBlob(ok)), file = new File([blob], '书摘.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {}); else save(blob, '书摘.png');
}
function openShare() {
  const source = cur.seen?.at(-1), items = [
    ['分享本段文字', () => navigator.share ? navigator.share({ text: quote() }).catch(() => {}) : copy(quote())],
    ['生成书摘图片', card],
    ['复制阅读位置链接（自己的设备，需密码）', () => copy(`${location.origin}/?book=${cur.id}&p=${cur.pos}`)],
    ...(source ? [['复制原网页链接', () => copy(source)]] : []),
    ['导出书签笔记', () => save(new Blob([`# 《${cur.title}》书签\n\n` + getMarks().map(m => `- ${paras[m.i] || ''}${m.note ? `\n  - 备注：${m.note}` : ''}`).join('\n')], { type: 'text/markdown' }), cur.title + '-书签.md')],
    ['关闭', () => {}]
  ];
  dlg.replaceChildren(...items.map(([t, f]) => btn(t, async () => { dlg.close(); await f(); })));
  dlg.showModal();
}
const sb = btn('分享', openShare); $('set2').before(sb);
// ---------- 打开阅读位置链接 ----------
const q = new URLSearchParams(location.search);
if (q.get('book')) {
  let tries = 0;
  const wait = setInterval(async () => {
    const id = q.get('book');
    if (lib[id] && !lib[id].del && $('login').hidden) {
      clearInterval(wait); history.replaceState(null, '', '/');
      try { await open(id); const p = parseInt(q.get('p'), 10); if (p >= 0) jump(p); } catch (e) { say(e.message); }
    } else if ($('login').hidden && ++tries > 30) { clearInterval(wait); say('书架里没有链接指向的书'); }
  }, 500);
}
