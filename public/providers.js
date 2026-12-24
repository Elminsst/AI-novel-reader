// ---------- 分析模型：常用接口预设 + 本机自定义接口（自定义内容只保存在本机浏览器，不上传云端）----------
(() => {
  const PRESETS = [
    ['OpenAI', 'https://api.openai.com/v1', 'gpt-4o-mini'],
    ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.0-flash'],
    ['Anthropic Claude', 'https://api.anthropic.com/v1', 'claude-3-5-haiku-latest'],
    ['智谱 GLM', 'https://open.bigmodel.cn/api/paas/v4', 'glm-4-flash'],
    ['DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat'],
    ['通义千问', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-turbo'],
    ['月之暗面 Kimi', 'https://api.moonshot.cn/v1', 'moonshot-v1-8k'],
    ['硅基流动', 'https://api.siliconflow.cn/v1', 'Qwen/Qwen2.5-7B-Instruct'],
    ['OpenRouter', 'https://openrouter.ai/api/v1', 'openai/gpt-4o-mini'],
    ['Groq', 'https://api.groq.com/openai/v1', 'llama-3.1-8b-instant']
  ];
  const sel = $('llmPreset'), note = $('llmNote'), del = $('llmDel');
  const group = (label, opts) => { const g = document.createElement('optgroup'); g.label = label; g.append(...opts); return g; };
  function render() {
    const custom = S.customLLM || [], cur_ = localLLM();
    sel.replaceChildren(new Option('使用云端配置（下方填写的接口与密钥）', 'cloud'),
      group('常用接口（点选自动填入地址和模型，密钥需自己填写）', PRESETS.map(([n], i) => new Option(n, 'p' + i))),
      ...(custom.length ? [group('我的自定义（仅保存在本机）', custom.map((x, i) => new Option(x.name, 'c' + i)))] : []),
      new Option('＋ 添加自定义 API…', 'add'));
    sel.value = cur_ ? 'c' + custom.indexOf(cur_) : 'cloud';
    del.hidden = !cur_;
    note.textContent = cur_ ? `正在使用本机自定义「${cur_.name}」：密钥只保存在这台设备的浏览器里，不会上传云端。` : '使用云端保存的接口与密钥，所有设备共用。';
  }
  const setLocal = name => { S.llmLocal = name; keep(); render(); };
  sel.onchange = () => {
    const v = sel.value;
    if (v === 'cloud') return setLocal('');
    if (v[0] === 'p') {
      const [n, url, model] = PRESETS[+v.slice(1)];
      S.llmLocal = ''; keep(); render();
      $('LLM_URL').value = url; $('LLM_MODEL').value = model;
      note.textContent = `已填入「${n}」的地址和模型。请填写密钥并点击右上角“保存”（密钥保存在云端）。`;
      return $('LLM_KEY').focus();
    }
    if (v[0] === 'c') return setLocal(S.customLLM[+v.slice(1)].name);
    const name = prompt('自定义 API 名称（如：我的中转）'); if (!name?.trim()) return render();
    const url = prompt('接口地址（https://…，例如 https://example.com/v1）'); if (!/^https:\/\//.test(url || '')) { alert('接口地址必须以 https:// 开头'); return render(); }
    const model = prompt('模型名称（如 gpt-4o-mini）', '') ?? '';
    const key = prompt('API 密钥（只保存在本机浏览器，不会上传云端）', '') ?? '';
    S.customLLM = [...(S.customLLM || []).filter(x => x.name !== name.trim()), { name: name.trim(), url: url.trim(), model: model.trim(), key: key.trim() }];
    setLocal(name.trim());
  };
  del.onclick = () => { const n = S.llmLocal; if (!n || !confirm(`删除本机自定义「${n}」？`)) return; S.customLLM = (S.customLLM || []).filter(x => x.name !== n); setLocal(''); };
  $('cfg').addEventListener('click', render);
  render();
})();
