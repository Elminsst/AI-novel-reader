const J = (d, s = 200) => Response.json(d, { status: s });
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const KEYS = ['LLM_URL', 'LLM_MODEL', 'LLM_KEY', 'TTS_PROVIDER', 'TTS_URL', 'TTS_MODEL', 'TTS_KEY', 'TTS_AUDIO', 'SEARCH_KEY', 'FETCH_PROXY'];
const trim = u => u.replace(/\/+$/, '');
const hasVer = u => /\/v\d/.test(u.replace(/^https?:\/\/[^/]+/, ''));   // 路径里已带版本号（/v1、/v1beta、/paas/v4 …）
const llmUrl = u => /\/chat\/completions\/?$/.test(u) ? trim(u) : trim(u) + (hasVer(u) ? '' : '/v1') + '/chat/completions';
const modelsUrl = u => { const b = trim(u).replace(/\/chat\/completions$/, ''); return b + (hasVer(b) ? '' : '/v1') + '/models'; };
const ttsUrl = (u, fish) => /\/(speech|tts)$/.test(u) ? u : trim(u).replace(/\/v1$/, '') + (fish ? '/v1/tts' : (/fish\.audio/.test(u) ? '/compat' : '') + '/v1/audio/speech');
export function merge(a, b) {            // 按书合并，updated 新者胜
  const out = { ...a };
  for (const [id, v] of Object.entries(b)) if (!out[id] || v.updated > out[id].updated) out[id] = v;
  return out;
}
const badHost = h => /^(\d+|0x[0-9a-f]+|localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)|\.(local|internal)$/i.test(h);

async function api(req, env, url) {
  const pass = String(env.PASS || '').trim();
  if (!pass) return J({ error: '服务器没有读取到 PASS 密钥：请在 Worker 的“设置 → 变量和机密”中添加（不是“构建”里的变量），保存后重新部署' }, 500);
  const want = new TextEncoder().encode('Bearer ' + encodeURIComponent(pass)), got = new TextEncoder().encode(req.headers.get('authorization') || '');
  let diff = want.length ^ got.length; for (let i = 0; i < want.length; i++) diff |= want[i] ^ (got[i] || 0);   // 恒定时间比较
  if (diff) { await new Promise(ok => setTimeout(ok, 400)); return J({ error: '密码错误' }, 401); }
  const p = url.pathname;
  const saved = await env.R2.get('cfg.json').then(o => o ? o.json() : {});
  const c = k => saved[k] || env[k] || '';
  const view = x => Object.fromEntries(KEYS.map(k => [k, k.endsWith('_KEY') ? (x(k) ? '…' + String(x(k)).slice(-4) + ' · ' + String(x(k)).length + ' 位' : '') : x(k)]));   // 密钥只返回是否已设置
  if (p === '/api/config') {
    if (req.method !== 'POST') return J(view(c));
    const body = await req.json(), next = { ...saved };
    for (const k of body.clear || []) if (KEYS.includes(k) && k.endsWith('_KEY')) { next[k] = ''; next['NO_ENV_' + k.split('_')[0]] = true; }
    for (const k of KEYS) if (typeof body[k] === 'string' && body[k].trim()) next[k] = body[k].trim();
    for (const t of ['LLM', 'TTS']) {
      const u = next[t + '_URL'];
      if (u && !/^https:\/\//.test(u)) return J({ error: '接口地址必须以 https:// 开头' }, 400);
      // 换了接口地址却没填新密钥：清掉旧密钥，避免发给别的服务商
      if (u && u !== c(t + '_URL') && !body[t + '_KEY']?.trim()) next[t + '_KEY'] = '', next['NO_ENV_' + t] = true;
      if (body[t + '_KEY']?.trim()) delete next['NO_ENV_' + t];
    }
    await env.R2.put('cfg.json', JSON.stringify(next));
    return J({ ok: 1 });
  }
  const key_ = t => saved['NO_ENV_' + t] ? '' : c(t + '_KEY');
  const dec = s => { try { return decodeURIComponent(s || ''); } catch { return ''; } };
  const ov = (() => {   // 本机自定义接口：地址和密钥只随本次请求传入，服务器不保存
    const u = dec(req.headers.get('x-llm-url')); if (!u) return null;
    try { const x = new URL(u); if (x.protocol !== 'https:' || badHost(x.hostname)) return null; } catch { return null; }
    return { url: u, key: req.headers.get('x-llm-key') || '', model: dec(req.headers.get('x-llm-model')) };
  })();
  if (p === '/api/sync' && req.method === 'POST') {
    const body = await req.json(), legacy = !('books' in body), books = body.books || body, since = body.books ? +body.since || 0 : 0, now = Date.now();
    for (let i = 0; i < 4; i++) {          // etag 乐观锁，避免多端互相覆盖
      const o = await env.R2.get('lib.json'), lib = o ? await o.json() : {};
      for (const k of Object.keys(lib)) if (!lib[k] || typeof lib[k].title !== 'string' || lib[k].id !== k) delete lib[k];   // 清理无效记录
      for (const [id, v] of Object.entries(books)) if (/^[\w-]+$/.test(id) && v && typeof v.title === 'string' && v.id === id && (!lib[id] || v.updated > lib[id].updated)) lib[id] = { ...v, rev: now };
      const ok = await env.R2.put('lib.json', JSON.stringify(lib), o ? { onlyIf: { etagMatches: o.etag } } : {});
      if (ok) return legacy ? J(lib) : J({ rev: now, books: Object.fromEntries(Object.entries(lib).filter(([, v]) => !since || (v.rev || 0) > since)) });
    }
    return J({ error: '同步冲突，请重试' }, 409);
  }
  const m = p.match(/^\/api\/book\/([\w-]+)$/);
  if (m) {
    const key = 'books/' + m[1];
    if (req.method === 'PUT') {   // 客户端上传 gzip 压缩的正文，节省上传时间
      const gz = req.headers.get('x-enc') === 'gzip';
      await env.R2.put(key, req.body, { httpMetadata: { contentType: 'text/plain; charset=utf-8' }, customMetadata: gz ? { enc: 'gzip', raw: String(+req.headers.get('x-raw-size') || '') } : {} });
      return J({ ok: 1 });
    }
    if (req.method === 'DELETE') { await env.R2.delete(key); return J({ ok: 1 }); }
    const o = await env.R2.get(key);
    if (!o) return J({ error: '云端无此书' }, 404);
    const gz = o.customMetadata?.enc === 'gzip';   // 带 content-type 后，旧的未压缩文本也会被 Cloudflare 自动压缩传输
    return new Response(o.body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, no-cache', 'x-raw-size': gz ? o.customMetadata.raw || '' : String(o.size), ...(gz ? { 'content-encoding': 'gzip' } : {}) } });
  }
  if (p === '/api/fetch') {
    let target = new URL(url.searchParams.get('url')), r;
    for (let i = 0; i < 5; i++) {
      if (!/^https?:$/.test(target.protocol) || badHost(target.hostname)) return J({ error: '不允许的地址' }, 400);
      const proxy = c('FETCH_PROXY'), real = proxy && /^https:\/\//.test(proxy) && proxy.includes('{url}') ? proxy.replace('{url}', encodeURIComponent(target.href)) : target;
      for (let t = 0; t < 3; t++) {   // 被限流（429/503）时退避重试
        r = await fetch(real, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36', accept: 'text/html,application/xhtml+xml', 'accept-language': 'zh-CN,zh;q=0.9', referer: target.origin + '/' } });
        if (r.status !== 429 && r.status !== 503) break;
        await new Promise(ok => setTimeout(ok, Math.min(3000, (+r.headers.get('retry-after') || t + 1) * 1000)));
      }
      const loc = r.headers.get('location');
      if (r.status < 300 || r.status > 399 || !loc) break;
      target = new URL(loc, target);
    }
    if (!r.ok) return J({ error: '网页返回 ' + r.status + (r.status === 429 ? '（站点限制了服务器访问，可稍后重试，或在设置里填写“网页中转地址”）' : '') }, 502);
    const buf = await r.arrayBuffer();
    const head = (r.headers.get('content-type') || '') + new TextDecoder().decode(buf.slice(0, 3000));
    const cs = /charset=["']?(gbk|gb2312|gb18030|big5)/i.exec(head)?.[1];
    const html = new TextDecoder(cs ? (/big5/i.test(cs) ? 'big5' : 'gb18030') : 'utf-8').decode(buf);
    return J({ html, url: target.href });
  }
  if (p === '/api/vlib') {   // Fish 公开音色库（不需要密钥，避免无效密钥导致 401）
    const q = url.searchParams, id = q.get('id');
    const toV = x => ({ id: x._id, title: x.title || x._id, tags: (x.tags || []).slice(0, 5), sample: x.samples?.[0]?.audio || '', lang: x.visibility !== 'private' ? x.languages?.[0] || '' : '', n: x.task_count || 0 });
    if (id) {
      if (!/^[0-9a-f]{32}$/i.test(id)) return J({ error: '声音 ID 格式不对' }, 400);
      const r = await fetch('https://api.fish.audio/model/' + id);
      return r.ok ? J({ items: [toV(await r.json())], total: 1 }) : J({ error: r.status === 404 ? '未找到该声音' : '查询失败 ' + r.status }, 502);
    }
    const u = new URL('https://api.fish.audio/model');
    u.searchParams.set('page_size', '20'); u.searchParams.set('page_number', String(+q.get('page') || 1)); u.searchParams.set('sort_by', 'score');
    if (q.get('language')) u.searchParams.set('language', q.get('language'));
    if (q.get('title')) u.searchParams.set('title', q.get('title').slice(0, 60));
    q.getAll('tag').filter(t => t && t !== 'unknown').slice(0, 6).forEach(t => u.searchParams.append('tag', t));
    const r = await fetch(u);
    if (!r.ok) return J({ error: 'Fish 声音库搜索失败（' + r.status + '）' }, 502);
    const d = await r.json();
    return J({ items: (d.items || []).filter(x => x?._id).map(toV), total: +d.total || 0 });
  }
  if (p === '/api/models' || p === '/api/voices') {
    const t = url.searchParams.get('t') === 'LLM' ? 'LLM' : 'TTS';
    const base = trim(c(t + '_URL')).replace(/\/(v1\/)?(compat\/)?(chat\/completions|audio\/speech|tts)$/, '').replace(/\/(compat|v1)$/, '').replace(/\/compat$/, '');
    const to = p === '/api/voices' ? 'https://api.fish.audio/model?page_size=10&sort_by=score&language=zh&title=' + encodeURIComponent(url.searchParams.get('q') || '') : (t === 'LLM' ? modelsUrl(ov ? ov.url : c('LLM_URL')) : base + '/v1/models');
    if (p === '/api/voices' && !/^https:\/\/api\.fish\.audio/.test(c('TTS_URL'))) return J({ error: '音色搜索仅支持 Fish Audio' }, 400);
    const r = await fetch(to, { headers: { authorization: 'Bearer ' + (t === 'LLM' && ov ? ov.key : key_(t)) } });
    if (!r.ok) return J({ error: '接口返回 ' + r.status }, 502);
    const d = await r.json();
    return J((d.data || d.items || []).map(x => ({ id: x.id || x._id, name: x.title || x.id })));
  }
  if (p === '/api/search') {
    const key = c('SEARCH_KEY');
    if (!key) return J({ results: [] });
    const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ query: String((await req.json()).query).slice(0, 200), max_results: 5 }) });
    if (!r.ok) return J({ error: '搜索接口返回 ' + r.status }, 502);
    return J({ results: ((await r.json()).results || []).map(x => ({ title: x.title, content: String(x.content).slice(0, 800), url: x.url })) });
  }
  let cm = p.match(/^\/api\/cover\/([\w-]+)$/);
  if (cm) { const o = await env.R2.get('covers/' + cm[1]); return o ? new Response(o.body, { headers: { 'content-type': o.httpMetadata?.contentType || 'image/jpeg' } }) : J({ error: '无封面' }, 404); }
  if (p === '/api/cover' && (req.method === 'POST' || req.method === 'PUT')) {
    const save = async (buf, ct, id) => { if (buf.byteLength > 2.5e6) return false; await env.R2.put('covers/' + id, buf, { httpMetadata: { contentType: ct } }); return true; };
    const grab = async img => {
      const u = new URL(img);
      if (u.protocol !== 'https:' || badHost(u.hostname)) return null;
      const ir = await fetch(u, { headers: { referer: u.origin + '/', 'user-agent': 'Mozilla/5.0' } }), ct = ir.headers.get('content-type') || '';
      return ir.ok && ct.startsWith('image/') ? { buf: await ir.arrayBuffer(), ct } : null;
    };
    if (req.method === 'PUT') {
      const id = url.searchParams.get('id');
      if (!/^[\w-]+$/.test(id)) return J({ ok: false, reason: 'ID 无效' });
      return J({ ok: await save(await req.arrayBuffer(), 'image/jpeg', id), reason: '图片过大' });
    }
    const { id, title, url: given } = await req.json(), key = c('SEARCH_KEY');
    if (!/^[\w-]+$/.test(id)) return J({ ok: false, reason: 'ID 无效' });
    const urls = [];
    if (given) urls.push(given);
    else {
      if (!key) return J({ ok: false, reason: '未设置联网搜索密钥' });
      for (const q of [`小说《${String(title).slice(0, 60)}》封面`, `${String(title).slice(0, 60)} 小说 封面图`]) {
        const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify({ query: q, include_images: true, max_results: 3 }) });
        if (!r.ok) return J({ ok: false, reason: '搜索接口返回 ' + r.status });
        urls.push(...((await r.json()).images || []).map(x => x.url || x));
      }
    }
    if (!urls.length) return J({ ok: false, reason: '搜索没有返回图片' });
    for (const img of [...new Set(urls)].slice(0, 10)) try {
      const g = await grab(img);
      if (g && await save(g.buf, g.ct, id)) return J({ ok: true });
    } catch {}
    return J({ ok: false, reason: `找到 ${urls.length} 张候选图，但都无法下载（常见于防盗链）` });
  }
  if (p === '/api/cache') {
    const book = url.searchParams.get('book') || '';
    if (book && !/^[\w-]+$/.test(book)) return J({ error: '书籍 ID 无效' }, 400);
    let cursor, n = 0, size = 0;
    do {
      const l = await env.R2.list({ prefix: book ? `tts/${book}/` : 'tts/', cursor });
      n += l.objects.length; l.objects.forEach(o => size += o.size);
      if (req.method === 'DELETE' && l.objects.length) await env.R2.delete(l.objects.map(o => o.key));
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    return J({ n, size });
  }
  if (p === '/api/llm') {
    const { messages } = await req.json();
    const lk = ov ? ov.key : key_('LLM');
    if (!lk) return J({ error: '请先在设置里填写 LLM 密钥' }, 400);
    const r = await fetch(llmUrl(ov ? ov.url : c('LLM_URL')), { method: 'POST', headers: { authorization: 'Bearer ' + lk, 'content-type': 'application/json' },
      body: JSON.stringify({ model: ov?.model || c('LLM_MODEL'), messages, temperature: 0 }) });
    if (!r.ok) return J({ error: 'LLM ' + r.status + ' ' + (await r.text()).slice(0, 200) + (r.status === 401 ? `（密钥末 4 位 ${lk.slice(-4)}）` : '') }, 502);
    return J({ text: (await r.json()).choices[0].message.content });
  }
  if (p === '/api/tts') {
    const { text, voice, tone, speed = 1, keep = true, book } = await req.json();
    const format = c('TTS_AUDIO') || 'mp3', type = { wav: 'audio/wav', opus: 'audio/ogg' }[format] || 'audio/mpeg';
    const fish = c('TTS_PROVIDER') === 'fish';
    const key = `tts/${/^[\w-]+$/.test(book) ? book : '_'}/` + await sha(JSON.stringify([c('TTS_URL'), c('TTS_MODEL'), text, voice, tone, speed, format]));
    const hit = await env.R2.get(key);
    if (hit) return new Response(hit.body, { headers: { 'content-type': type } });
    const fishHost = /fish\.audio/.test(c('TTS_URL')), bare = c('TTS_MODEL').replace(/^fish-audio\//, '');
    const model = fishHost ? (fish ? bare : 'fish-audio/' + bare) : c('TTS_MODEL');   // Fish 兼容接口要求带 fish-audio/ 前缀
    const body = fish ? { text: tone ? `[${tone}] ${text}` : text, reference_id: voice || undefined, format, prosody: { speed } }
      : { model, input: fishHost && tone ? `[${tone}] ${text}` : text, ...(voice ? { voice } : fishHost ? {} : { voice: 'alloy' }), response_format: format, ...(speed !== 1 ? { speed } : {}), ...(!fishHost && tone && /gpt-/.test(model) ? { instructions: tone } : {}) };
    if (!key_('TTS')) return J({ error: '请先在设置里填写 TTS 密钥' }, 400);
    const r = await fetch(ttsUrl(c('TTS_URL'), fish), { method: 'POST', headers: { authorization: 'Bearer ' + key_('TTS'), 'content-type': 'application/json', ...(fish ? { model: bare } : {}) }, body: JSON.stringify(body) });
    if (!r.ok) return J({ error: 'TTS ' + r.status + ' ' + (await r.text()).slice(0, 200) + (r.status === 401 ? `（服务器使用的密钥：末 4 位 ${key_('TTS').slice(-4)}，长度 ${key_('TTS').length}，请与你的 Key 核对。${/fish\.audio/.test(c('TTS_URL')) && key_('TTS').length !== 32 ? 'Fish 密钥通常是 32 位，当前长度不符，可能粘贴了多余内容，请点“清除”后重新粘贴' : ''}）` : '') }, 502);
    const audio = await r.arrayBuffer();
    if (keep) await env.R2.put(key, audio);
    return new Response(audio, { headers: { 'content-type': type } });
  }
  return J({ error: 'not found' }, 404);
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    if (url.pathname === '/api/ping') return J({ ok: true, v: 27, pass: !!String(env.PASS || '').trim(), r2: !!env.R2 });
    try { return await api(req, env, url); } catch (e) { return J({ error: e.message }, 500); }
  }
};
