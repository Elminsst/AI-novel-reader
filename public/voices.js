// ---------- 浏览器音色：中文优先，默认选 zh-CN 的 Natural/Online 音色（同原插件）----------
const isZh = v => /^(zh|cmn|yue)/i.test(v?.lang || '');
const allVoices = () => { try { return speechSynthesis.getVoices() || []; } catch { return []; } };
function pickVoice(list = allVoices()) {
  const zh = list.filter(isZh), cn = zh.filter(v => /^zh[-_]CN/i.test(v.lang)), good = v => /natural|online|neural|晓|云|佳|墨/i.test(v.name);
  return list.find(v => v.name === S.bvoice) || cn.find(good) || zh.find(good) || cn.find(v => !v.localService) || zh.find(v => !v.localService) || cn[0] || zh[0] || null;
}
function fillVoices(list = allVoices()) {
  const sel = $('bvoice'); if (!sel) return;
  if (!list.length) return sel.replaceChildren(new Option('加载中…（安卓请点一次“刷新音色”）', ''));
  const sorted = [...list].sort((a, b) => isZh(b) - isZh(a));   // 稳定排序：中文在前，保持浏览器原顺序
  const cur = pickVoice(list);
  sel.replaceChildren(...sorted.map(v => new Option(`${v.name}（${v.lang}）`, v.name)));
  sel.value = cur ? cur.name : sorted[0].name;
}
const waitVoices = (ms = 3000) => new Promise(ok => { let t = 0; const p = setInterval(() => { const l = allVoices(); if (l.length || ++t >= ms / 200) { clearInterval(p); ok(l); } }, 200); });
speechSynthesis.onvoiceschanged = () => fillVoices();
$('try').after(btn('刷新音色', async () => { $('cmsg').textContent = '刷新中…'; fillVoices(await waitVoices()); $('cmsg').textContent = `共 ${allVoices().length} 个浏览器音色`; }));
$('cfg').addEventListener('click', () => { fillVoices(); waitVoices().then(fillVoices); });
fillVoices(); waitVoices().then(fillVoices);
