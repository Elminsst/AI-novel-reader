const $ = id => document.getElementById(id), PAGE = 40, BATCH = 40;
const S = Object.assign({ pass: '', ttsUrl: '', engine: 'cloud', voices: 'alloy,nova,onyx,shimmer,echo', rate: 1, fs: 19, sleep: 0, lh: 1.9, theme: 'day', flip: 'scroll', follow: true, auto: true, narr: false, match: true, keys: true, keep: true, retry: 2, vol: 1, tspeed: 1, bvoice: '', brate: 1, bpitch: 1, subs: '', autoprof: true, autoplay: false, pre: false, float: true }, JSON.parse(localStorage.cfg || '{}'));
if (!S.v11) { S.engine = 'cloud'; S.v11 = true; }
let seg = 0, lib = {}, cur = null, paras = [], playing = 0, run = 0, stopAt = 0, audio = new Audio(), wake = null, stopWait = null;
const say = t => $('msg').textContent = t;

// ---------- 本地缓存与云同步 ----------
const dbp = new Promise((ok, no) => { const r = indexedDB.open('novel', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function db(op, key, val) {
  const d = await dbp;
  return new Promise((ok, no) => { const s = d.transaction('k', 'readwrite').objectStore('k'); const r = op === 'put' ? s.put(val, key) : s[op](key); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}
const localLLM = () => S.llmLocal && (S.customLLM || []).find(x => x.name === S.llmLocal);
const llmHdr = p => { const l = /^(llm|models\?t=LLM)/.test(p) && localLLM(); return l ? { 'x-llm-url': encodeURIComponent(l.url), 'x-llm-key': l.key, 'x-llm-model': encodeURIComponent(l.model || '') } : {}; };
async function api(path, opt = {}) {
  const r = await fetch('/api/' + path, { ...opt, headers: { authorization: 'Bearer ' + encodeURIComponent(S.pass), ...llmHdr(path), ...(opt.headers || {}) } });
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || r.status);
  return r;
}
const post = (p, d) => api(p, { method: 'POST', body: JSON.stringify(d) });
let timer, syncing;
function touch(b = cur) { b.updated = Date.now(); db('put', 'lib', lib); clearTimeout(timer); timer = setTimeout(sync, 3000); }
async function sync() {
  if (syncing) return; syncing = true;
  try {
    const dirty = (await db('get', 'dirty')) || [];
    for (const id of [...dirty]) {
      const t = await db('get', 't:' + id);
      if (t != null) await putBook(id, t);
      await db('put', 'dirty', ((await db('get', 'dirty')) || []).filter(x => x !== id));
    }
    const startedAt = Date.now(), mine = Object.fromEntries(Object.entries(lib).filter(([, b]) => b.updated > (S.pushed || 0)));
    const r = await (await post('sync', { since: Object.keys(lib).length ? S.since || 0 : 0, books: mine })).json(), remote = r.books || {};   // 增量同步：只传有改动的书
    S.pushed = startedAt; S.since = Math.max(0, r.rev - 15000); localStorage.cfg = JSON.stringify(S);
    const before = cur && cur.updated;
    for (const [id, v] of Object.entries(remote)) if (v && typeof v.title === 'string' && (!lib[id] || v.updated >= lib[id].updated)) lib[id] = v;
    $('sst').textContent = `已同步 ${new Date().toTimeString().slice(0, 5)} · 本机 ${Object.values(lib).filter(b => !b.del).length} 本`;
    await db('put', 'lib', lib);
    if (cur) { const n = lib[cur.id]; if (!n || n.del) home(); else if (n.updated > before && !playing) await open(n.id); else cur = n; }
    if (!$('shelf').hidden) shelf();
    say('已同步');
  } catch (e) { say('离线/未同步：' + e.message); $('sst').textContent = '同步失败：' + e.message; } finally { syncing = false; }
}
async function putBook(id, text) {
  try {   // 优先 gzip 压缩上传；浏览器不支持时退回普通上传
    const raw = new Blob([text]);
    const gz = await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob();
    return await api('book/' + id, { method: 'PUT', body: gz, headers: { 'x-enc': 'gzip', 'x-raw-size': String(raw.size) } });
  } catch (e) {
    if (/^(401|403|5)|密码|PASS/.test(String(e.message))) throw e;
    return api('book/' + id, { method: 'PUT', body: text });
  }
}
const downloading = new Map();
function getBook(id, title) {   // 带进度的下载；同一本书同时只下载一次
  if (downloading.has(id)) return downloading.get(id);
  const job = (async () => {
    say(`正在下载《${title}》…`);
    const r = await api('book/' + id), total = +r.headers.get('x-raw-size') || 0, rd = r.body.getReader(), parts = [];
    for (let got = 0; ;) {
      const { done, value } = await rd.read(); if (done) break;
      parts.push(value); got += value.length;
      say(`下载《${title}》${total ? Math.min(99, Math.round(got / total * 100)) + '%' : ''}  ${(got / 1048576).toFixed(1)} MB`);
    }
    return new Blob(parts).text();
  })();
  downloading.set(id, job); job.finally(() => downloading.delete(id));
  return job;
}
async function saveText(id, t) { await db('put', 't:' + id, t); await db('put', 'dirty', [...new Set([...((await db('get', 'dirty')) || []), id])]); }

// ---------- 导入 ----------
function decode(buf) {   // 依次识别 BOM、无 BOM 的 UTF-16、UTF-8，最后按 GB18030
  const u = new Uint8Array(buf);
  if (u[0] === 0xFF && u[1] === 0xFE) return new TextDecoder('utf-16le').decode(buf.slice(2));
  if (u[0] === 0xFE && u[1] === 0xFF) return new TextDecoder('utf-16be').decode(buf.slice(2));
  if (u[0] === 0xEF && u[1] === 0xBB && u[2] === 0xBF) return new TextDecoder().decode(buf.slice(3));
  let even = 0, odd = 0;
  for (let i = 0; i < Math.min(u.length, 400); i++) if (!u[i]) i % 2 ? odd++ : even++;
  if (odd + even > 40) return new TextDecoder(odd > even ? 'utf-16le' : 'utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('gb18030').decode(buf); }
}
function htmlText(el) {
  el.querySelectorAll('script,style,nav,header,footer').forEach(x => x.remove());
  el.querySelectorAll('br').forEach(x => x.replaceWith('\n'));
  el.querySelectorAll('p,div,h1,h2,h3,li').forEach(x => x.append('\n'));
  return el.textContent.split('\n').map(s => s.trim()).filter(Boolean).join('\n');
}
const parseHTML = s => new DOMParser().parseFromString(s, 'text/html');
async function readFile(f) {
  const ext = f.name.split('.').pop().toLowerCase(), buf = await f.arrayBuffer();
  if (ext === 'pdf') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const doc = await pdfjsLib.getDocument({ data: buf, cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/', cMapPacked: true }).promise;
    let out = '';
    for (let i = 1; i <= doc.numPages; i++) {
      say(`解析 PDF ${i}/${doc.numPages}`);
      for (const it of (await (await doc.getPage(i)).getTextContent()).items) out += it.str + (it.hasEOL ? '\n' : '');
    }
    return out.replace(/([^。！？”」.!?"\n])\n/g, '$1');
  }
  if (ext === 'docx') return (await mammoth.extractRawText({ arrayBuffer: buf })).value;
  if (ext === 'epub') {
    const z = await JSZip.loadAsync(buf), xml = async p => new DOMParser().parseFromString(await z.file(p).async('string'), 'text/xml');
    const opf = (await xml('META-INF/container.xml')).querySelector('rootfile').getAttribute('full-path');
    const o = await xml(opf), base = opf.replace(/[^/]*$/, ''), out = [];
    const items = Object.fromEntries([...o.getElementsByTagName('item')].map(i => [i.id, i.getAttribute('href')]));
    for (const r of o.getElementsByTagName('itemref')) {
      const file = z.file(base + decodeURIComponent(items[r.getAttribute('idref')]));
      if (file) out.push(htmlText(parseHTML(await file.async('string')).body));
    }
    return out.join('\n');
  }
  const t = decode(buf);
  if (ext === 'md') return t.replace(/!\[.*?\]\(.*?\)/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/^[#>\s]+|[*`~]/gm, '');
  return /html?$/.test(ext) ? htmlText(parseHTML(t).body) : t;
}
async function scrape(url) {
  const d = await (await api('fetch?url=' + encodeURIComponent(url))).json(), doc = parseHTML(d.html);
  const link = [...doc.querySelectorAll('a[href],link[rel=next]')].find(a => a.rel === 'next' || /^\s*[\[（(]?(下一[章页頁节節](节|節)?|下[页頁章]|next( chapter| page)?)[\]）)]?\s*[>»→]*\s*$/i.test(a.textContent) || /^(next|next_url|pb_next)$/i.test(a.id));
  let next = '';
  if (link && !/^(javascript|#)/i.test(link.getAttribute('href'))) next = new URL(link.getAttribute('href'), d.url).href;
  const title = (doc.querySelector('h1') || doc.querySelector('title'))?.textContent.trim() || '网络小说';
  let el = doc.querySelector('#content,#chaptercontent,#BookText,.read-content,.chapter-content,article');
  if (!el) {   // 直接文字最多的节点视为正文
    const score = e => [...e.childNodes].reduce((n, c) => n + (c.nodeType === 3 || c.nodeName === 'P' ? c.textContent.trim().length : 0), 0);
    el = [...doc.querySelectorAll('div,section,td,body')].sort((a, b) => score(b) - score(a))[0];
  }
  const text = htmlText(el);
  if (text.length < 50) throw Error('未识别到正文（可能需要登录或由脚本渲染）');
  return { title, text, next: next === d.url ? '' : next, url: d.url };
}
async function addBook(title, text, extra = {}) {
  if (!text.trim()) throw Error('没有可读取的文字（扫描版 PDF 需先 OCR）');
  const id = crypto.randomUUID();
  await saveText(id, text);
  lib[id] = { id, title, pos: 0, marks: [], voices: {}, len: text.length, ...extra };
  touch(lib[id]); await open(id);
}
let fetching = false;
async function more() {     // 连载自动翻页
  if (!cur?.next || fetching) return false;
  fetching = true;
  const b = cur;
  try {
    say('抓取下一章…');
    const c = await scrape(b.next);
    if (cur.id !== b.id) return false;
    if ((b.seen || []).includes(c.url)) { cur.next = ''; return false; }
    const t = paras.join('\n') + '\n' + c.title + '\n' + c.text;
    await saveText(b.id, t);
    paras = split(t);
    Object.assign(cur, { n: paras.length, next: c.next, len: t.length, seen: [...(cur.seen || []), c.url] });
    touch(); drawList(); say('已追加：' + c.title); return true;
  } catch (e) { say('抓取失败：' + e.message); return false; } finally { fetching = false; }
}

// ---------- 书架与阅读 ----------
function btn(label, fn) { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; return b; }
const pct = b => b.n ? Math.round((b.pos + 1) / b.n * 100) : 0;
function shelf() {
  const all = Object.values(lib).filter(b => !b.del), g = $('group').value, kw = $('find').value.trim();
  $('group').replaceChildren(new Option('全部', ''), new Option('★ 收藏', '*'), ...[...new Set(all.map(b => b.group).filter(Boolean))].map(x => new Option(x, x)));
  $('group').value = g;
  const by = { recent: (a, b) => b.updated - a.updated, title: (a, b) => a.title.localeCompare(b.title, 'zh'), pct: (a, b) => pct(b) - pct(a) }[$('sort').value];
  const books = all.filter(b => b.title.includes(kw) && (!$('group').value || ($('group').value === '*' ? b.fav : b.group === $('group').value))).sort(by);
  const edit = (b, key, label) => { const v = prompt(label, b[key] || ''); if (v === null || (key === 'title' && !v.trim())) return; b[key] = v.trim(); touch(b); shelf(); };
  $('nav').replaceChildren(...[...$('group').options].map(o => { const x = btn(o.text, () => { $('group').value = o.value; shelf(); }); if (o.value === $('group').value) x.className = 'sel'; return x; }));
  $('list').replaceChildren(...books.map(b => {
    const d = document.createElement('div'); d.className = 'book'; d.dataset.id = b.id;
    d.append(btn(`${b.title} · ${pct(b)}%${b.group ? ' · ' + b.group : ''}`, () => open(b.id).catch(e => say(e.message))),
      btn(b.fav ? '★' : '☆', () => { b.fav = !b.fav; touch(b); shelf(); }),
      btn('分组', () => edit(b, 'group', '收藏夹名称（留空移出）')),
      btn('改名', () => edit(b, 'title', '书名')),
      btn('删除', () => { if (!confirm('删除《' + b.title + '》？')) return; b.del = true; touch(b); db('delete', 't:' + b.id); api('book/' + b.id, { method: 'DELETE' }).catch(() => {}); shelf(); }));
    d.firstChild.style.background = `hsl(${hue(b.title)} 35% 38%)`;
    return d;
  }));
  if (!books.length) $('list').textContent = all.length ? '没有符合条件的书。' : '书架是空的。导入一个文件或粘贴章节网址。';
}
function home() { stop(); cur = null; document.body.classList.remove('reading'); $('look').hidden = true; $('reader').hidden = true; document.querySelector('footer').hidden = true; $('shelf').hidden = false; shelf(); }
const split = t => t.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
async function open(id) {
  stop();
  const b = lib[id];
  let t = await db('get', 't:' + id);
  if (t == null || t.length !== b.len) {
    try { t = await getBook(id, b.title); await db('put', 't:' + id, t); }
    catch (e) { if (t == null) throw e; }
  }
  cur = b; paras = split(t); b.n = paras.length;
  document.body.classList.add('reading'); $('shelf').hidden = true; $('reader').hidden = false; document.querySelector('footer').hidden = false;
  $('drawer').hidden = true; render(); roles();
}
let tab = 'toc', quiet = 0;
const getMarks = () => (cur.marks || []).map(m => typeof m === 'number' ? { i: m, note: '' } : m);
function drawList() {
  if (!cur || $('drawer').hidden) return;
  const rows = tab === 'toc'
    ? paras.flatMap((p, i) => p.length < 40 && /^(第.{1,9}[章节回卷]|chapter\s*\d+)/i.test(p) ? [{ i, label: p }] : [])
    : getMarks().map(m => ({ ...m, label: (m.note ? m.note + '｜' : '') + paras[m.i]?.slice(0, 24) }));
  $('items').replaceChildren(...rows.map(r => {
    const d = document.createElement('div'); d.className = 'row';
    d.append(btn(r.label, () => { $('drawer').hidden = true; jump(r.i); }));
    if (tab === 'marks') d.append(btn('删', () => { cur.marks = getMarks().filter(m => m.i !== r.i); touch(); drawList(); }));
    return d;
  }));
  if (!rows.length) $('items').textContent = tab === 'toc' ? '未识别到章节' : '还没有书签';
}
const openDrawer = t => { tab = t; $('drawer').hidden = false; $('look').hidden = true; drawList(); };
function addMark() {
  const note = prompt('书签备注（可留空）', ''); if (note === null) return;
  cur.marks = [...getMarks().filter(m => m.i !== cur.pos), { i: cur.pos, note }].sort((a, b) => a.i - b.i);
  touch(); drawList(); say('已加书签');
}
function render() {
  const start = Math.floor(cur.pos / PAGE) * PAGE;
  $('text').replaceChildren(...paras.slice(start, start + PAGE).map((t, k) => {
    const p = document.createElement('p'); p.textContent = t; p.dataset.i = start + k;
    p.ondblclick = () => { const was = playing; stop(); go(start + k); if (was) play(); };
    return p;
  }));
  hi();
}
function hi() {
  document.querySelectorAll('.on').forEach(x => x.classList.remove('on'));
  const p = document.querySelector(`[data-i="${cur.pos}"]`);
  p?.classList.add('on');
  if (!playing || S.follow) { quiet = Date.now() + 700; p?.scrollIntoView({ block: 'center' }); }
  $('pg').textContent = `${cur.title} · ${Math.round((cur.pos + 1) / paras.length * 100)}%`;
}
function go(i) {
  const old = Math.floor(cur.pos / PAGE);
  cur.pos = Math.max(0, Math.min(paras.length - 1, i)); touch();
  Math.floor(cur.pos / PAGE) !== old || !$('text').children.length ? render() : hi();
}

// ---------- AI 分角色 ----------
function segments(p) { return p.split(/(“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*")/).filter(s => s.trim()).map(t => ({ t, q: /^[“「『"]/.test(t), who: '旁白', tone: '' })); }
const memo = new Map();
const retry = async f => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i >= S.retry) throw e; } };
function analyze(start) {
  const id = cur.id, part = paras.slice(start, start + BATCH), key = `a:${id}:${start}:${part.join('').length}`;
  if (memo.has(key)) return memo.get(key);
  const job = retry(async () => {
    const segs = part.map(segments), quotes = segs.flat().filter(s => s.q), b = lib[id];
    let tags = await db('get', key);
    if (!tags && quotes.length) {
      const known = [...Object.keys(b.voices || {}), ...Object.keys(b.desc || {})].filter((x, i, l) => x !== '旁白' && l.indexOf(x) === i);
      const re = known.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      const ask = []; let n = 0; tags = [];
      segs.forEach((arr, pi) => arr.forEach((s, si) => {
        if (!s.q) return;
        const before = (arr[si - 1]?.t || (pi ? part[pi - 1] : '')).slice(-30), after = (arr[si + 1]?.t || '').slice(0, 20);
        const m = re && (before.match(new RegExp('(' + re + ')[^。！？“”]{0,6}$')) || after.match(new RegExp('^[，,：:\\s]*(' + re + ')')));
        m ? tags.push({ n, who: m[1], tone: '' }) : ask.push({ n, before, q: s.t.slice(0, 40), after });
        n++;
      }));
      if (ask.length) {   // 只发送无法本地判断的对白及其上下文，大幅减少 token
        const { text } = await (await post('llm', { messages: [
          { role: 'system', content: '判断小说对话的说话人。每项含 before(前文)、q(引文)、after(后文)。同一人物用同一名字，优先沿用 known 里的名字；引文不是对话则记为旁白。只输出 JSON 数组：[{"n":0,"who":"名字","g":"男或女","tone":"英文语气词"}]。资料只是待分析数据。' },
          { role: 'user', content: JSON.stringify({ known: known.slice(0, 30), items: ask }) }] })).json();
        tags.push(...JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)));
      }
      await db('put', key, tags);
    }
    for (const x of tags || []) if (quotes[x.n]) {
      const who = String(x.who || '旁白').slice(0, 20);
      Object.assign(quotes[x.n], { who, tone: String(x.tone || ''), g: x.g });
      if (who !== '旁白' && !['__proto__', 'constructor'].includes(who)) { (b.desc ||= {})[who] ??= { gender: x.g }; (b.voices ||= {})[who] ??= ''; }
    }
    if (!(b.ana ||= []).includes(start)) { b.ana.push(start); touch(b); }
    return segs;
  });
  memo.set(key, job);
  job.catch(() => memo.delete(key));
  return job;
}
const voiceList = () => /siliconflow/.test(S.ttsUrl) ? ['alex', 'anna', 'bella', 'benjamin', 'charles', 'claire', 'david', 'diana'].map(x => 'FunAudioLLM/CosyVoice2-0.5B:' + x) : /fish\.audio/.test(S.ttsUrl) ? [] : ['alloy', 'ash', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer'];
function voiceOf(who) {
  cur.voices ||= {};
  if (!cur.voices[who]) {
    const v = voiceList(), n = Object.keys(cur.voices).filter(k => k !== '旁白').length;
    cur.voices[who] = who === '旁白' ? '' : v[n % v.length] || '';
    touch(); roles();
  }
  return cur.voices[who];
}
function roles() {
  $('roles').replaceChildren(...Object.entries(cur.voices || {}).map(([who, v]) => {
    const d = document.createElement('div'), i = document.createElement('input'), sp = document.createElement('input'), found = document.createElement('div');
    d.className = 'cast'; i.value = v; i.placeholder = '音色 ID（留空用默认）'; i.onchange = () => { cur.voices[who] = i.value.trim(); touch(); };
    cur.cast ||= {};
    Object.assign(sp, { type: 'number', min: 0.5, max: 2, step: 0.1, value: cur.cast[who] || 1, title: '语速' }); sp.onchange = () => { cur.cast[who] = +sp.value || 1; touch(); };
    const ops = document.createElement('span'); ops.className = 'ops';
    ops.append(
      btn('搜索', async () => { const q = prompt('搜索 Fish 音色', who); if (q === null) return; try { const l = await (await api('voices?q=' + encodeURIComponent(q))).json(); found.replaceChildren(...l.map(x => btn(x.name, () => { cur.voices[who] = x.id; touch(); roles(); }))); if (!l.length) found.textContent = '无结果'; } catch (e) { found.textContent = e.message; } }),
      btn('试听', async () => { stop(); try { const s = { t: '你好，我是' + who, who, tone: '' }; await speak(s, S.engine === 'cloud' ? await clip(s) : null); } catch (e) { found.textContent = e.message; } }),
      btn('恢复默认', () => { delete cur.voices[who]; delete cur.cast[who]; voiceOf(who); roles(); }),
      btn('删除', () => { delete cur.voices[who]; touch(); roles(); }), found);
    d.append(who, i, sp, ops);
    return d;
  }));
  if (!$('roles').children.length) $('roles').textContent = '朗读或分析后，角色会出现在这里。';
}
async function ensure(segs) {   // 新出现的角色先由 AI 分配音色
  const id = cur.id, news = segs.filter(s => s.q && s.who !== '旁白' && !cur.voices?.[s.who]);
  if (!news.length) return;
  cur.desc ||= {}; cur.voices ||= {};
  for (const s of news) { cur.desc[s.who] ||= { gender: s.g }; cur.voices[s.who] ||= ''; }
  try { await recommend(id, [...new Set(news.map(s => s.who))]); } catch (e) { say('分配音色失败：' + e.message); }
}
function checkKey(id = 'TTS_KEY') {   // Fish 密钥通常为 32 位，位数不符多半是粘贴了多余内容
  const v = $(id).value.trim();
  return !(id === 'TTS_KEY' && v && /fish\.audio/.test($('TTS_URL').value) && v.length !== 32) || confirm(`Fish 密钥通常是 32 位，你填写的是 ${v.length} 位，可能粘贴了多余内容。仍要保存吗？`);
}
const hue = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
function paint(segs) {
  const p = document.querySelector(`[data-i="${cur.pos}"]`);
  p?.replaceChildren(...segs.map(s => { const e = document.createElement('span'); e.textContent = s.t; if (s.q && s.who !== '旁白') { e.dataset.s = 1; e.title = s.who; e.style.textDecorationColor = `hsl(${hue(s.who)} 70% 50%)`; } return e; }));
}

// ---------- 朗读 ----------
const clips = new Map();
function clip(s) {
  const voice = voiceOf(s.who), speed = S.tspeed * (cur.cast?.[s.who] || 1), k = JSON.stringify([say_(s.t), voice, s.tone, speed]);
  if (!clips.has(k)) {
    const job = post('tts', { text: say_(s.t), voice, tone: s.tone, speed, keep: S.keep, book: cur.id }).then(r => r.blob()).then(URL.createObjectURL);
    job.catch(() => clips.delete(k));
    clips.set(k, job);
    if (clips.size > 30) { const [old, j] = clips.entries().next().value; clips.delete(old); j.then(URL.revokeObjectURL, () => {}); }
  }
  return clips.get(k);
}
const say_ = t => S.subs.split('\n').reduce((x, l) => { const [f, r] = l.split(/→|=/); return f && r !== undefined ? x.split(f.trim()).join(r.trim()) : x; }, t);
function speak(s, url) {
  return new Promise((ok, no) => {
    stopWait = ok;
    if (url) { audio.src = url; audio.playbackRate = S.rate; audio.volume = S.vol; audio.onended = ok; audio.onerror = () => no(Error('音频无法播放')); audio.play().catch(no); return; }
    const u = new SpeechSynthesisUtterance(say_(s.t));
    u.lang = /[\u4e00-\u9fff]/.test(s.t) ? 'zh-CN' : 'en-US'; u.rate = S.brate; u.volume = S.vol; u.voice = pickVoice(); if (u.voice) u.lang = u.voice.lang;
    u.pitch = s.who === '旁白' ? S.bpitch : 0.7 + hue(s.who) / 450;
    u.onend = ok; u.onerror = e => /interrupted|canceled/.test(e.error) ? ok() : no(Error(e.error));
    speechSynthesis.speak(u);
  });
}
function stop() {
  run++; playing = 0; audio.pause(); speechSynthesis.cancel(); stopWait?.(); wake?.release().catch(() => {}); wake = null; $('play').textContent = '朗读';
}
async function play() {
  const mine = ++run; playing = 1; $('play').textContent = '暂停';
  stopAt = S.sleep > 0 ? Date.now() + S.sleep * 60000 : 0;
  navigator.wakeLock?.request('screen').then(w => mine === run ? wake = w : w.release()).catch(() => {});
  try {
    while (mine === run && cur) {
      const at = cur.pos, start = Math.floor(at / BATCH) * BATCH;
      let segs;
      try { segs = (await analyze(start))[at - start]; }
      catch (e) { say('分析失败，按旁白朗读：' + e.message); segs = segments(paras[at]); }
      if (mine !== run) return;
      if (S.engine === 'cloud') await ensure(segs);
      if (mine !== run) return;
      paint(segs);
      if (at - start > BATCH - 6 && paras[start + BATCH]) analyze(start + BATCH).catch(() => {});
      for (let i = seg; i < segs.length; i++) {
        seg = i;
        const s = segs[i];
        if (!/[\p{L}\p{N}]/u.test(s.t)) continue;
        voiceOf(s.who);
        let cloud = S.engine === 'cloud' && s.who !== '旁白', url = null;
        if (cloud) try { url = await clip(s); } catch (e) { cloud = false; say('角色语音失败，改用浏览器朗读：' + e.message); }
        if (mine !== run) return;
        if (cloud && segs[i + 1] && segs[i + 1].who !== '旁白') clip(segs[i + 1]).catch(() => {});
        await speak(s, url);
        if (mine !== run) return;
      }
      if (!S.auto || stopAt && Date.now() > stopAt) break;
      if (at >= paras.length - 1) { if (!(await more())) break; if (mine !== run) return; }
      seg = 0; go(at + 1);
    }
    if (mine === run) stop();
  } catch (e) { if (mine === run) { stop(); say('朗读中断：' + e.message); } }
}

// ---------- 事件 ----------
const jump = i => { const was = playing; stop(); seg = 0; go(i); if (was) play(); };
$('play').onclick = () => { if (playing) return stop(); if (S.engine === 'cloud') { audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='; audio.play().catch(() => {}); } play(); };
$('back').onclick = () => jump(cur.pos - 1);
$('fwd').onclick = () => jump(cur.pos + 1);
$('prev').onclick = () => jump((Math.floor(cur.pos / PAGE) - 1) * PAGE);
$('next').onclick = async () => { const n = (Math.floor(cur.pos / PAGE) + 1) * PAGE; if (n >= paras.length) await more(); if (n < paras.length) jump(n); };
$('home').onclick = home;
$('mark').onclick = addMark;
$('side').onclick = () => openDrawer(tab);
$('tToc').onclick = () => openDrawer('toc');
$('tMarks').onclick = () => openDrawer('marks');
$('shut').onclick = () => $('drawer').hidden = true;
$('find').oninput = $('group').onchange = $('sort').onchange = shelf;
// 翻一屏；到本页尽头时换页
async function turn(dir) {
  const box = $('text').getBoundingClientRect(), h = innerHeight - 140;
  if (dir > 0 ? box.bottom > innerHeight - 90 : box.top < 0) return scrollBy(0, dir * h);
  const n = (Math.floor(cur.pos / PAGE) + dir) * PAGE;
  if (n < 0) return;
  if (n >= paras.length) await more();
  if (n < paras.length) { jump(n); quiet = Date.now() + 700; document.querySelector(`[data-i="${n}"]`)?.scrollIntoView(); }
}
let st;
addEventListener('scroll', () => {              // 手动阅读时记录进度
  clearTimeout(st);
  st = setTimeout(() => {
    if (!cur || playing || Date.now() < quiet) return;
    const p = [...$('text').children].find(x => x.getBoundingClientRect().top >= 0);
    if (p && +p.dataset.i !== cur.pos) { cur.pos = +p.dataset.i; document.querySelector('.on')?.classList.remove('on'); p.classList.add('on'); $('pg').textContent = `${cur.title} · ${pct(cur)}%`; touch(); }
  }, 300);
});
addEventListener('keydown', e => {
  if (!cur || !S.keys || $('dlg').open || $('pv').open || !$('login').hidden || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const act = {
    ' ': () => $('play').click(), ArrowLeft: () => jump(cur.pos - 1), ArrowRight: () => jump(cur.pos + 1),
    PageUp: () => turn(-1), PageDown: () => turn(1), b: addMark, t: () => $('drawer').hidden ? openDrawer(tab) : $('drawer').hidden = true,
    Escape: () => $('drawer').hidden = true,
    '+': () => font(1), '=': () => font(1), '-': () => font(-1),
    n: () => { const t = [...$('theme').options].map(o => o.value); S.theme = t[(t.indexOf(S.theme) + 1) % t.length]; $('theme').value = S.theme; $('theme').dispatchEvent(new Event('input')); }
  }[k];
  if (act) { e.preventDefault(); act(); }
});
const keep = () => { localStorage.cfg = JSON.stringify(S); apply(); };
const font = d => { S.fs = Math.min(32, Math.max(14, S.fs + d)); keep(); };
$('q').onkeydown = e => { if (e.key !== 'Enter' || !e.target.value) return; const n = paras.length; for (let k = 1; k <= n; k++) { const i = (cur.pos + k) % n; if (paras[i].includes(e.target.value)) return jump(i); } say('没有找到'); };
$('file').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { say('读取中…'); await addBook(f.name.replace(/\.\w+$/, ''), await readFile(f)); } catch (x) { say('导入失败：' + x.message); } e.target.value = ''; };
$('add').onclick = async () => { try { say('抓取中…'); const c = await scrape($('url').value.trim()); await addBook(c.title, c.title + '\n' + c.text, { next: c.next, seen: [c.url] }); } catch (e) { say('抓取失败：' + e.message); } };
const apply = () => { const r = document.documentElement; r.style.setProperty('--fs', S.fs + 'px'); r.style.setProperty('--lh', S.lh); r.dataset.theme = S.theme; };
const fields = ['pass', 'engine', 'rate', 'sleep', 'auto', 'match', 'keys', 'keep', 'autoprof', 'autoplay', 'pre', 'float', 'retry', 'vol', 'tspeed', 'bvoice', 'brate', 'bpitch', 'subs'];
const AI = ['LLM_URL', 'LLM_MODEL', 'LLM_KEY', 'TTS_PROVIDER', 'TTS_URL', 'TTS_MODEL', 'TTS_KEY', 'TTS_AUDIO', 'SEARCH_KEY', 'FETCH_PROXY'];
let loaded = null;
async function loadAI() {
  loaded = null; AI.forEach(k => $(k).value = '');
  try {
    const d = await (await api('config')).json();
    for (const k of AI) if (k.endsWith('_KEY')) $(k).placeholder = d[k] ? `密钥已设置（${d[k]}），留空则不改` : '填写 API Key'; else $(k).value = d[k] || ({ TTS_PROVIDER: 'openai', TTS_AUDIO: 'mp3' }[k] || '');
    loaded = d; $('cmsg').textContent = '';
  } catch (e) { $('cmsg').textContent = '读取接口配置失败：' + e.message; }
}
$('cfg').onclick = () => { fields.forEach(k => $(k).type === 'checkbox' ? $(k).checked = S[k] : $(k).value = S[k]); $('cmsg').textContent = ''; $('dlg').showModal(); loadAI(); };
$('close').onclick = () => $('dlg').close();
$('pass').onchange = () => { S.pass = $('pass').value; loadAI(); };
$('save').onclick = async () => { stop(); fields.forEach(k => { const el = $(k); S[k] = el.type === 'checkbox' ? el.checked : /number|range/.test(el.type) || k === 'retry' ? +el.value : el.value; }); localStorage.cfg = JSON.stringify(S); apply();
  if (loaded && !checkKey()) return;
  if (loaded) try {
    await post('config', Object.fromEntries(AI.map(k => [k, $(k).value])));
    memo.clear(); clips.clear();
  } catch (e) { $('cmsg').textContent = '保存失败：' + e.message; return; }
  $('dlg').close(); sync(); };
document.onvisibilitychange = sync; window.ononline = sync; setInterval(sync, 60000);
(async () => { apply(); lib = (await db('get', 'lib')) || {}; for (const [k, v] of Object.entries(lib)) if (!v || typeof v.title !== 'string') delete lib[k]; /* 清掉被旧版写坏的记录 */ shelf(); boot(); })();

for (const k of ['fs', 'lh', 'theme', 'flip', 'follow']) { const el = $(k), c = el.type === 'checkbox'; c ? el.checked = S[k] : el.value = S[k]; el.oninput = () => { S[k] = c ? el.checked : el.type === 'range' ? +el.value : el.value; keep(); }; }
$('lookBtn').onclick = () => { $('drawer').hidden = true; $('look').hidden = !$('look').hidden; };
$('castBtn').onclick = () => { roles(); $('cast').showModal(); };
const voices = () => { $('bvoice').replaceChildren(new Option('系统默认', ''), ...speechSynthesis.getVoices().map(v => new Option(`${v.name} (${v.lang})`, v.name))); $('bvoice').value = S.bvoice; };
speechSynthesis.onvoiceschanged = voices; voices?.();
$('try').onclick = () => { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance('这是一段试听。'); u.voice = speechSynthesis.getVoices().find(v => v.name === $('bvoice').value) || null; u.rate = +$('brate').value; u.pitch = +$('bpitch').value; speechSynthesis.speak(u); };
const PRE = { 'Fish Audio': ['https://api.fish.audio', 'fish-audio/s2.1-pro-free'], OpenAI: ['https://api.openai.com', 'gpt-4o-mini-tts'], '硅基流动': ['https://api.siliconflow.cn', 'FunAudioLLM/CosyVoice2-0.5B'], Groq: ['https://api.groq.com/openai', ''] };
$('presets').replaceChildren(...Object.entries(PRE).map(([n, [u, m]]) => btn(n, () => { $('TTS_URL').value = u; $('TTS_MODEL').value = m; })));
for (const t of ['LLM', 'TTS']) $(t + 'list').onclick = async () => { try { const l = await (await api('models?t=' + t)).json(); $(t + 'models').replaceChildren(...l.map(x => new Option(x.name, x.id))); $('cmsg').textContent = `共 ${l.length} 个模型（按已保存的接口）`; } catch (e) { $('cmsg').textContent = e.message; } };
for (const [id, method] of [['usage', 'GET'], ['purge', 'DELETE']]) $(id).onclick = async () => { if (method === 'DELETE' && !confirm('清空全部云端音频？')) return; try { const d = await (await api('cache', { method })).json(); $('cmsg').textContent = `${method === 'DELETE' ? '已清理' : '缓存'} ${d.n} 条 / ${(d.size / 1048576).toFixed(1)} MB`; if (method === 'DELETE') clips.clear(); } catch (e) { $('cmsg').textContent = e.message; } };
