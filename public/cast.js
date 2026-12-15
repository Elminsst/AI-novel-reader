// ---------- 配音表（参照原插件）：语种、音色名称、语速滑条、AI 推荐候选 ----------
const LANGS = { zh: '中文', ja: '日文', en: '英文', ko: '韩文', de: '德文', fr: '法文', es: '西班牙文', ru: '俄文', pt: '葡萄牙文', it: '意大利文' };
const TAGS = 'gentle, soft, warm, calm, deep, clear, bright, crisp, breathy, raspy, smooth, high, cheerful, playful, energetic, enthusiastic, serious, confident, authoritative, mysterious, expressive, dramatic, intimate, sensual, seductive, husky, empathetic, relaxed, animated, character-voice, anime, storytelling, ASMR';
const PICK = `你是配音选角。根据人物资料，给这个人物写在声音库里找声音的条件。\n格式：{"gender":"male|female|unknown","age":"young|middle-aged|old|unknown","tags":[2～4 个英文标签],"keywords":[1～2 个中文搜索词，比如 少女、御姐、少年、大叔、老人、萝莉、正太、公子、温柔男声],"reason":"一句中文理由"}\n英文标签只能从这里选：${TAGS}`;
const isFish = () => /fish\.audio/.test(S.ttsUrl || '');
$('save').addEventListener('click', () => { S.ttsUrl = $('TTS_URL').value; });
const vlib = async o => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) [].concat(v).filter(Boolean).forEach(x => p.append(k, x)); return (await api('vlib?' + p)).json(); };
async function aiPick(b, name, language = 'zh') {
  const d = b.desc?.[name] || {};
  const r = await askJSON(PICK, `人物：${name}\n资料：${[d.gender && '性别：' + d.gender, d.desc, b.info?.summary].filter(Boolean).join('；') || '（没有资料，按名字推测）'}`);
  const kw = (Array.isArray(r.keywords) ? r.keywords : []).map(String).filter(Boolean).slice(0, 2);
  const g = ['male', 'female'].includes(r.gender) ? r.gender : '', age = ['young', 'middle-aged', 'old'].includes(r.age) ? r.age : '';
  const want = new Set((r.tags || []).map(t => String(t).toLowerCase())), found = new Map();
  for (const d2 of await Promise.all([...kw.map(title => vlib({ title, tag: g, language })), vlib({ tag: [g, age], language })])) for (const v of d2.items) if (!found.has(v.id)) found.set(v.id, v);
  const score = v => { const t = v.tags.map(x => x.toLowerCase()); return (t.includes(g) ? 3 : 0) + (t.includes(age) ? 2 : 0) + t.filter(x => want.has(x)).length + (kw.some(w => v.title.includes(w)) ? 2 : 0) + Math.log10(v.n + 1) / 2; };
  return { voices: [...found.values()].sort((a, c) => score(c) - score(a)).slice(0, 8), reason: String(r.reason || '') };
}
const put = (b, name, v) => { b.voices ||= {}; b.voices[name] = v.id; (b.vmeta ||= {})[name] = { title: v.title, tags: v.tags, lang: v.lang, sample: v.sample }; touch(b); };
const recommendOld = recommend;
recommend = async (id, names) => {      // Fish：按插件方式 AI 选角并自动选用第一个候选
  names = names.filter(n => n !== '旁白');
  if (!isFish()) return recommendOld(id, names);
  let ok = 0, i = 0;
  for (const n of names) {
    say(`AI 推荐音色 ${++i}/${names.length}：${n}`);
    try { const { voices } = await aiPick(lib[id], n, lib[id].lang?.[n] || 'zh'); if (voices[0]) { put(lib[id], n, voices[0]); ok++; } } catch (e) { say('推荐失败：' + e.message); }
  }
  if (cur?.id === id) { cur = lib[id]; roles(); }
  say(`已为 ${ok} / ${names.length} 个角色配音`);
};
const samp = new Audio();
async function sample(name, v, b) {
  try {
    samp.pause(); b.disabled = true;
    samp.src = v.sample || URL.createObjectURL(await (await post('tts', { text: '你好，这是一段试听。', voice: v.id, speed: 1, keep: false, book: '_test' })).blob());
    await samp.play();
  } catch (e) { say('试听失败：' + e.message); } finally { b.disabled = false; }
}
const el = (t, c, x) => Object.assign(document.createElement(t), { className: c || '', textContent: x || '' });
const langSel = (value, fn) => { const s = el('select'); s.append(...Object.entries(LANGS).map(([k, v]) => new Option(v, k))); s.value = value; s.onchange = fn; return s; };
function voiceRow(name, v) {
  const r = el('div', 'vrow'), m = el('div'); m.append(el('b', '', v.title), el('div', 'muted', [LANGS[v.lang], ...v.tags].filter(Boolean).join(' · ')));
  const t = btn('试听', () => sample(name, v, t)); r.append(m, t, btn('使用', () => { put(cur, name, v); roles(); }));
  return r;
}
function showVoices(area, name, voices, note) {
  area.replaceChildren(); if (note) area.append(el('p', 'muted', note));
  if (!voices.length) area.append(el('p', 'muted', '没有找到合适的声音，请手动搜索。'));
  voices.forEach(v => area.append(voiceRow(name, v)));
}
function searchBox(area, name, lang) {
  area.replaceChildren();
  const f = el('div', 'row'), q = el('input'), ls = langSel(lang, () => go(true)), out = el('div'), more = btn('加载更多', () => go(false));
  q.placeholder = '搜索声音，或粘贴声音 ID / 链接'; let page = 0;
  async function go(fresh) {
    if (fresh) { page = 0; out.replaceChildren(el('p', 'muted', '搜索中…')); }
    try {
      const t = q.value.trim(), id = t.match(/(?:^|\/m\/)([0-9a-f]{32})\b/i)?.[1];
      const d = id ? await vlib({ id }) : await vlib({ title: t, language: ls.value, page: page + 1 });
      page++; if (fresh) out.replaceChildren(el('p', 'muted', d.total ? `共 ${d.total} 个声音` : '未找到相关声音，请更换关键词。'));
      more.remove(); d.items.forEach(v => out.append(voiceRow(name, v)));
      if (page * 20 < d.total) out.append(more);
    } catch (e) { out.replaceChildren(el('p', 'muted', e.message)); }
  }
  q.onkeydown = e => e.key === 'Enter' && !e.isComposing && go(true);
  f.append(q, ls, btn('搜索', () => go(true))); area.append(f, out); q.focus();
}
function plainPick(area, name) {   // 非 Fish 接口：手动填写或选预设音色
  area.replaceChildren(); const f = el('div', 'row'), i = el('input');
  i.placeholder = '音色名称，按接口文档填写';
  const use = x => { if (x) { cur.voices[name] = x; touch(); roles(); } };
  f.append(i, btn('使用', () => use(i.value.trim()))); const p = el('div', 'row'); voiceList().forEach(v => p.append(btn(v.split(':').pop(), () => use(v))));
  area.append(f, p);
}
function roleRow(name) {
  const meta = cur.vmeta?.[name], id = cur.voices[name], box = el('div', 'role'), top = el('div', 'rtop'), main = el('div');
  main.append(el('b', '', name), el('div', 'muted', id ? (meta?.title || id) + (meta ? '' : '') : (isFish() ? 'Fish ' : '') + '默认声音'));
  const area = el('div', 'area'), lang = cur.lang?.[name] || 'zh', ls = langSel(lang, () => { (cur.lang ||= {})[name] = ls.value; touch(); });
  const ops = el('div', 'ops'); ops.append(ls);
  if (isFish()) {
    const ai = btn('AI 推荐', async () => {
      ai.disabled = true; area.replaceChildren(el('p', 'muted', '推荐中…'));
      try { const { voices, reason } = await aiPick(cur, name, ls.value); if (voices[0]) put(cur, name, voices[0]); const keep = cur.voices[name]; showVoices(area, name, voices, voices[0] ? `已选「${voices[0].title}」。${reason}` : reason); main.lastChild.textContent = voices[0]?.title || main.lastChild.textContent; } catch (e) { area.replaceChildren(el('p', 'muted', '推荐失败：' + e.message)); } finally { ai.disabled = false; }
    });
    ops.append(ai, btn('搜索', () => searchBox(area, name, ls.value)));
  } else ops.append(btn('选择声音', () => plainPick(area, name)));
  const tr = btn('试听', () => sample(name, { id, sample: meta?.sample }, tr)); ops.append(tr);
  const rate = cur.cast?.[name] || 1, rb = el('label', 'rate'), val = el('span', '', rate.toFixed(1) + '×'), sl = Object.assign(el('input'), { type: 'range', min: .5, max: 2, step: .1, value: rate }), num = Object.assign(el('input'), { type: 'number', min: .5, max: 2, step: .1, value: rate });
  const setRate = x => { x = Math.min(2, Math.max(.5, +x || 1)); sl.value = num.value = x; val.textContent = x.toFixed(1) + '×'; (cur.cast ||= {})[name] = x; touch(); };
  sl.oninput = () => { val.textContent = (+sl.value).toFixed(1) + '×'; num.value = sl.value; }; sl.onchange = () => setRate(sl.value); num.onchange = () => setRate(num.value);
  rb.append('语速 ', val, sl, num); ops.append(rb);
  if (id) ops.append(btn('恢复默认', () => { delete cur.voices[name]; delete cur.vmeta?.[name]; touch(); roles(); }));
  ops.append(btn('删除', () => { delete cur.voices[name]; touch(); roles(); }));
  top.append(main, ops); box.append(top, area); return box;
}
roles = () => {
  if (!cur) return; const R = $('roles'); R.replaceChildren();
  if (cur.info?.summary) R.append(el('small', '', cur.info.summary));
  const bar = el('div', 'row'); bar.append(`分析进度：${progress()}`,
    btn('继续分析 3 批', async () => { await analyzeAhead(cur.id, 3, (cur.ana?.length || 0) * BATCH); roles(); }),
    btn('分析整本', async () => { if (confirm('将逐批调用 AI 分析整本书，可能消耗较多额度，继续？')) { await analyzeAhead(cur.id, 9999); roles(); } }));
  const tb = el('div', 'row'), sel = el('select');
  sel.append(new Option('应用模板…', ''), ...Object.keys(S.templates || {}).map(n => new Option(n, n)));
  sel.onchange = () => { const t = S.templates[sel.value]; if (!t) return; Object.assign(cur.voices ||= {}, t.voices); Object.assign(cur.cast ||= {}, t.cast); touch(); roles(); };
  const safe = f => async () => { try { await f(); } catch (e) { say(e.message); } };
  tb.append(btn('批量 AI 推荐未配音色', safe(() => recommend(cur.id, Object.keys(cur.voices || {}).filter(n => n !== '旁白' && !cur.voices[n])))),
    btn('重新识别角色', safe(() => profile(cur.id))),
    btn('添加角色', () => { const n = prompt('角色名'); if (n?.trim()) { (cur.voices ||= {})[n.trim()] ??= ''; touch(); roles(); } }),
    btn('保存为模板', () => { const n = prompt('模板名', cur.title); if (!n) return; (S.templates ||= {})[n] = { voices: { ...cur.voices }, cast: { ...cur.cast } }; keep(); roles(); }), sel,
    btn('清理本书音频', safe(async () => { if (!confirm('清理本书的云端音频？')) return; const d = await (await api('cache?book=' + cur.id, { method: 'DELETE' })).json(); clips.clear(); $('cmsg').textContent = `已清理 ${d.n} 条`; })));
  R.append(bar, tb);
  const names = Object.keys(cur.voices || {}).filter(n => n !== '旁白');
  R.append(el('p', 'muted', '旁白固定使用浏览器朗读；下面是对白角色的云端配音。'));
  names.forEach(n => R.append(roleRow(n)));
  if (!names.length) R.append(el('p', 'muted', '还没有角色，分析正文后会自动加入。'));
};
