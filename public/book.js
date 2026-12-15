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
async function fetchCover(id, url) {
  try {
    const b = lib[id]; if (!b || (b.cover && !url)) return false;
    const r = await (await post('cover', { id, title: b.title, url })).json();
    if (!r.ok) { say('封面：' + (r.reason || '失败')); return false; }
    await setCover(id); return true;
  } catch (e) { say('封面：' + e.message); return false; }
}
async function setCover(id) {
  coverCache.delete(id); await db('delete', 'c:' + id);
  lib[id].cover = true; touch(lib[id]); say('封面已更新'); if (!$('shelf').hidden) shelf();
}
async function uploadCover(id, file) {
  const img = await createImageBitmap(file), k = Math.min(1, 640 / img.height, 480 / img.width), c = document.createElement('canvas');
  c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85));
  const r = await (await api('cover?id=' + id, { method: 'PUT', body: blob })).json();
  r.ok ? await setCover(id) : say('封面：' + (r.reason || '失败'));
}
const picker = document.createElement('input'); picker.type = 'file'; picker.accept = 'image/*'; picker.hidden = true; document.body.append(picker);
let pickFor = '';
picker.onchange = () => { if (picker.files[0]) uploadCover(pickFor, picker.files[0]).catch(e => say('封面：' + e.message)); picker.value = ''; };
function coverMenu(id) {
  const v = prompt('更换封面：\n输入 1 = 重新联网搜索\n输入 2 = 选择本地图片\n或直接粘贴图片网址（https://…）', '1');
  if (!v) return;
  if (v.trim() === '2') { pickFor = id; picker.click(); }
  else if (v.trim() === '1') { lib[id].cover = false; say('搜索封面中…'); fetchCover(id); }
  else if (/^https:\/\//.test(v.trim())) { say('下载封面中…'); fetchCover(id, v.trim()); }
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
    const b = lib[d.dataset.id]; if (!b) return;
    d.append(btn('封面', () => coverMenu(b.id)));
    if (!b.cover) return;
    const url = await coverUrl(b.id);
    if (url && d.isConnected) Object.assign(d.firstChild.style, { background: `linear-gradient(#0000,#000a) , url(${url}) center/cover`, textShadow: '0 1px 4px #000', alignItems: 'flex-end' });
  });
};

// 测试语音接口：先保存当前填写的配置，再合成一句话
$('ttest').onclick = async () => {
  $('cmsg').textContent = '测试中…';
  try {
    if (loaded) await post('config', Object.fromEntries(AI.map(k => [k, $(k).value])));
    const blob = await (await post('tts', { text: '你好，这是一段测试语音。', voice: '', tone: '', speed: 1, keep: false, book: '_test' })).blob();
    new Audio(URL.createObjectURL(blob)).play().catch(() => {});
    $('cmsg').textContent = '语音接口正常';
  } catch (e) { $('cmsg').textContent = e.message; }
};
