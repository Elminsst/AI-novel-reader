// ---------- 导入小说网址（目录页或章节页） ----------
const CH = /^\s*(第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*[章节節回卷话話]|chapter\s*\d+|序章|楔子|引子|番外|\d{1,4}\s*[.、．])/i;
const stem = u => u.replace(/([_-]\d{1,2})?(\.\w+)?\/?$/, '');
const nextOf = (toc, url, next) => {        // 章内分页优先，否则按目录取下一章
  if (next && !toc.includes(next) && stem(next) === stem(url)) return next;
  let i = toc.indexOf(url);
  if (i < 0) i = toc.findIndex(u => stem(u) === stem(url));
  return i < 0 ? next : toc[i + 1] || '';
};
const baseScrape = scrape;
let lastToc = null;
scrape = async url => {
  const c = await baseScrape(url);
  if (cur?.toc?.some(x => stem(x) === stem(url))) c.next = nextOf(cur.toc, url, c.next);
  else if (!c.next && c.index) try {
    const t = (await catalog(c.index, 2)).toc;
    if (t.some(x => stem(x) === stem(url))) { c.toc = lastToc = t; c.next = nextOf(t, url, ''); }
  } catch (e) { say('读取目录失败：' + e.message); }
  return c;
};
const addedT = addBook;
addBook = (title, text, extra = {}) => addedT(title, text, !extra.toc && lastToc && extra.seen && lastToc.includes(extra.seen[0]) ? { ...extra, toc: lastToc } : extra);
const moreT = more;
more = async () => {   // 修复旧书：之前没找到下一章的，按目录补上
  const b = cur;
  if (b && !b.next && !b.toc && b.seen?.length) try {
    const c = await scrape(b.seen.at(-1));
    if (cur?.id === b.id && c.toc) { Object.assign(cur, { toc: c.toc, next: c.next }); touch(); }
  } catch (e) { say(e.message); }
  return moreT();
};
async function catalog(start, min = 5, depth = 0) {
  let url = start, title = '', links = [];
  const done = new Set();
  for (let page = 0; url && page < 30 && !done.has(url); page++) {   // 目录分页最多 30 页
    done.add(url);
    const d = await (await api('fetch?url=' + encodeURIComponent(url))).json(), doc = parseHTML(d.html);
    title ||= doc.querySelector('meta[property="og:novel:book_name"],meta[property="og:title"]')?.content || doc.querySelector('h1')?.textContent.trim() || doc.title.split(/[_\-|]/)[0].trim();
    const found = [...doc.querySelectorAll('a[href]')].filter(a => CH.test(a.textContent)).map(a => { try { return new URL(a.getAttribute('href'), d.url).href.split('#')[0]; } catch { return ''; } }).filter(u => /^https?:/.test(u));
    if (page === 0 && found.length < min) {
      const idx = [...doc.querySelectorAll('a[href]')].find(a => /^\s*(查看|全部|完整)?(章节)?(目录|列表)\s*>*\s*$/.test(a.textContent) && !/^(javascript|#)/i.test(a.getAttribute('href')));
      if (idx && !depth) { const r = await catalog(new URL(idx.getAttribute('href'), d.url).href, 2, 1); return { title: title || r.title, toc: r.toc }; }
      break;
    }
    links.push(...found);
    const n = [...doc.querySelectorAll('a[href]')].find(a => /^\s*(下一页|下页)\s*[>»]*\s*$/.test(a.textContent));
    url = n && !/^(javascript|#)/i.test(n.getAttribute('href')) ? new URL(n.getAttribute('href'), d.url).href : '';
  }
  return { title, toc: [...new Set(links.reverse())].reverse() };   // 重复链接（如“最新章节”）保留靠后的那个
}
const web = document.createElement('dialog'); web.id = 'web'; document.body.append(web);
web.innerHTML = '<h3>导入小说网址</h3><input id="wu" type="url" placeholder="粘贴小说目录页或章节页网址"><button id="wp">解析</button><p id="wi"></p><div id="wo" hidden><input id="wt" placeholder="书名"><select id="wn"><option value="1">先下载第 1 章</option><option value="20" selected>先下载前 20 章</option><option value="50">先下载前 50 章</option><option value="100">先下载前 100 章</option></select><button id="wg">导入</button></div><p><button id="wc">关闭</button></p>';
let found = null;
$('webimp').onclick = () => { $('wu').value = ''; $('wi').textContent = ''; $('wo').hidden = true; found = null; web.showModal(); };
$('wc').onclick = () => web.close();
$('wu').oninput = () => { $('wo').hidden = true; found = null; };
$('wp').onclick = async () => {
  const url = $('wu').value.trim(); if (!url) return;
  $('wi').textContent = '解析中…'; $('wp').disabled = true;
  try {
    const c = await catalog(url);
    if (c.toc.length >= 5) { found = c; $('wi').textContent = `识别为目录页，共 ${c.toc.length} 章`; }
    else { const one = await baseScrape(url); found = { title: one.title, toc: null, one, url }; $('wi').textContent = '识别为章节页，将从本章开始按“下一章”续读'; }
    $('wt').value = found.title; $('wn').hidden = !found.toc; $('wo').hidden = false;
  } catch (e) { $('wi').textContent = '解析失败：' + e.message; }
  $('wp').disabled = false;
};
$('wg').onclick = async () => {
  if (!found) return;
  const f = found, total = +$('wn').value;
  $('wg').disabled = true; $('wi').textContent = '下载第一章…';
  try {
    const first = f.toc ? f.toc[0] : f.url, c = f.one || await baseScrape(first);
    cur = null;
    await addBook($('wt').value.trim() || f.title, c.title + '\n' + c.text, { next: f.toc ? nextOf(f.toc, first, c.next) : c.next, seen: [c.url], source: $('wu').value.trim(), ...(f.toc && { toc: f.toc }) });
    web.close();
    const id = cur.id;
    let n = 1;
    while (f.toc && n < total && cur?.id === id && cur.next) {
      const upcoming = cur.next;
      if (!(await more())) break;
      if (f.toc.includes(upcoming)) n++;
      say(`已下载 ${n} / ${Math.min(total, f.toc.length)} 章`);
      await new Promise(r => setTimeout(r, 600));
    }
  } catch (e) { $('wi').textContent = say('导入失败：' + e.message) || '导入失败：' + e.message; }
  finally { $('wg').disabled = false; }
};
