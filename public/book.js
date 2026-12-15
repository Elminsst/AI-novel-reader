// ---------- 自动命名、首次分析流程、封面 ----------
const junkTitle = t => /^[\d\s._()（）-]*$/.test(t) || /^(新建|未命名|untitled|文档|text|book)/i.test(t);
function guessTitle(text) {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 20);
  for (const l of lines) {
    const m = l.match(/^[《「【『]\s*([^》」】』]{1,30}?)\s*[》」】』]$/) || l.match(/^(?:书名|标题|小说名|作品名?)[：:]\s*(.{1,30})$/);
    if (m) return m[1].trim();
  }
  const i = lines.findIndex(l => CH.test(l));
  return i > 0 && i <= 5 && lines[0].length <= 24 && !CH.test(lines[0]) && !/[。！？，]/.test(lines[0]) ? lines[0] : '';
}
const addedB = addBook;
addBook = async (title, text, extra = {}) => {
  if (junkTitle(title)) title = guessTitle(text) || title;
  await addedB(title, text, extra);
  if (S.autoprof) firstRun(cur.id);
};
const openedB = open;
open = async id => {
  await openedB(id);
  if (cur && junkTitle(cur.title)) { const g = guessTitle(paras.join('\n')); if (g) { cur.title = g; touch(); } }
};
// 角色分析进度
const progress = () => cur ? `${Math.min(paras.length, (cur.ana?.length || 0) * BATCH)} / ${paras.length} 段` : '';
async function analyzeAhead(id, count, from = 0) {
  for (let k = 0; k < count; k++) {
    const st = from + k * BATCH;
    if (cur?.id !== id || st >= paras.length) return;
    say(`角色分析 ${Math.min(k + 1, count)} / ${count} 批（${progress()}）`);
    try { await analyze(st); } catch (e) { say('角色分析失败：' + e.message); return; }
  }
}
async function firstRun(id) {
  await profile(id);                     // 联网搜索梗概与角色
  fetchCover(id);
  await analyzeAhead(id, 3);             // 先分析前 3 批
  const b = lib[id]; if (!b || cur?.id !== id) return;
  const names = Object.keys(b.voices || {}).filter(n => n !== '旁白' && !b.voices[n]);
  if (names.length && S.engine === 'cloud') try { await recommend(id, names); } catch (e) { say(e.message); }
  say('首次分析完成，请确认角色配音');
  $('cfg').click(); roles(); setTimeout(() => $('roles').scrollIntoView(), 80);
}
const rolesB = roles;
roles = () => {
  if (!cur) return;
  rolesB();
  const bar = document.createElement('div'); bar.className = 'row';
  bar.append(`分析进度：${progress()}`,
    btn('继续分析 3 批', async () => { await analyzeAhead(cur.id, 3, (cur.ana?.length || 0) * BATCH); roles(); }),
    btn('分析整本', async () => { if (confirm('将逐批调用 AI 分析整本书，可能消耗较多额度，继续？')) { await analyzeAhead(cur.id, 9999); roles(); } }));
  $('roles').prepend(bar);
};
// 封面
async function fetchCover(id) {
  try {
    const b = lib[id]; if (!b || b.cover) return;
    if ((await (await post('cover', { id, title: b.title })).json()).ok) { lib[id].cover = true; touch(lib[id]); if (!$("shelf").hidden) shelf(); }
  } catch {}
}
const coverCache = new Map();
async function coverUrl(id) {
  if (!coverCache.has(id)) coverCache.set(id, (async () => {
    let blob = await db('get', 'c:' + id);
    if (!blob) { blob = await (await api('cover/' + id)).blob(); await db('put', 'c:' + id, blob); }
    return URL.createObjectURL(blob);
  })().catch(() => { coverCache.delete(id); return ''; }));
  return coverCache.get(id);
}
const shelfB = shelf;
shelf = () => {
  shelfB();
  document.querySelectorAll('.book').forEach(async d => {
    const b = lib[d.dataset.id]; if (!b?.cover) return;
    const url = await coverUrl(b.id);
    if (url && d.isConnected) Object.assign(d.firstChild.style, { background: `linear-gradient(#0000,#000a) , url(${url}) center/cover`, textShadow: '0 1px 4px #000', alignItems: 'flex-end' });
  });
};
