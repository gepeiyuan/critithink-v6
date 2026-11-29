// 第三页（实践）：评分与排序，调用后端模型提供建议与生成图片
(function() {
  const state = {
    sessionId: null,
    images: [],
    selectedIndex: null,
    scoresByIndex: [], // 每张图片的维度分值 { quality, creativity, originality }
    scoreMap: {} // 以图片 URL 为键的持久化分数映射
  };
  // 统一后端 API 基地址（由 config.js 提供，可被 window.API_BASE_URL 覆盖）
  const API_BASE_URL = (window.API_BASE_URL || 'http://localhost:3000/api');

  function scoreStoreKey() {
    return `critithink_scores_${state.sessionId || 'default'}`;
  }
  function loadScoreMap() {
    try {
      const raw = localStorage.getItem(scoreStoreKey());
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      console.warn('读取分数仓库失败，使用空映射', e);
      return {};
    }
  }
  function persistScoreMap() {
    try {
      localStorage.setItem(scoreStoreKey(), JSON.stringify(state.scoreMap || {}));
    } catch (e) {
      console.warn('写入分数仓库失败', e);
    }
  }
  function calcAvgScore(s) { return ((s.quality + s.creativity + s.originality) / 3); }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      // 初始化应用（健康检查/CORS等），复用 1.js
      if (typeof window.initializeApp === 'function') {
        await window.initializeApp();
      }

      state.sessionId = (typeof window.getOrCreateSessionId === 'function')
        ? await window.getOrCreateSessionId()
        : (localStorage.getItem('sessionId') || null);

      bindUI();
      // 移除自动填充提示词：保持输入框为空，仅在用户输入时持久化
      // 自动填充来自第一页的产品名称
      try {
        const name = localStorage.getItem('critithink_product_name');
        const nameInput = document.getElementById('workName');
        if (name && nameInput) { nameInput.value = name; }
      } catch (e) { /* ignore */ }

      // 监听输入变更并持久化到本地，确保 6.html 可读取
      try {
        const nameInput = document.getElementById('workName');
        if (nameInput) {
          nameInput.addEventListener('input', () => {
            try { localStorage.setItem('critithink_product_name', nameInput.value || ''); } catch (e) {}
          });
          nameInput.addEventListener('blur', () => {
            try { localStorage.setItem('critithink_product_name', nameInput.value || ''); } catch (e) {}
          });
        }
        const promptInputEl = document.getElementById('promptInput');
        if (promptInputEl) {
          const persistPrompt = () => {
            try { localStorage.setItem('critithink_latest_prompt', promptInputEl.value || ''); } catch (e) {}
          };
          promptInputEl.addEventListener('input', persistPrompt);
          promptInputEl.addEventListener('blur', persistPrompt);
        }
        // 在跳转到 6.html 前，再次写入兜底
        const toSix = document.querySelector('a[href="./6.html"]');
        if (toSix) {
          toSix.addEventListener('click', () => {
            try {
              const n = document.getElementById('workName');
              const p = document.getElementById('promptInput');
              localStorage.setItem('critithink_product_name', (n?.value || ''));
              localStorage.setItem('critithink_latest_prompt', (p?.value || ''));
            } catch (e) {}
          });
        }
      } catch (e) { /* ignore listeners */ }
      await loadImages();
    } catch (err) {
      console.warn('初始化失败，进入降级模式:', err);
      bindUI();
      // 离线占位图片
      renderImages(makePlaceholders());
    }
  });

  function bindUI() {
    const scoreQuality = document.getElementById('scoreQuality');
    const scoreCreativity = document.getElementById('scoreCreativity');
    const scoreOriginality = document.getElementById('scoreOriginality');
    const weightQuality = document.getElementById('weightQuality');
    const weightCreativity = document.getElementById('weightCreativity');
    const weightOriginality = document.getElementById('weightOriginality');

    const labelQuality = document.getElementById('labelQuality');
    const labelCreativity = document.getElementById('labelCreativity');
    const labelOriginality = document.getElementById('labelOriginality');
    const labelWeightQuality = document.getElementById('labelWeightQuality');
    const labelWeightCreativity = document.getElementById('labelWeightCreativity');
    const labelWeightOriginality = document.getElementById('labelWeightOriginality');

    [
      [scoreQuality, labelQuality],
      [scoreCreativity, labelCreativity],
      [scoreOriginality, labelOriginality],
      [weightQuality, labelWeightQuality],
      [weightCreativity, labelWeightCreativity],
      [weightOriginality, labelWeightOriginality]
    ].forEach(([input, label]) => {
      if (input && label) {
        input.addEventListener('input', () => { label.textContent = input.value; });
      }
    });

    const btnGenerate = document.getElementById('btnGenerate');
    const btnRank = document.getElementById('btnRank');
    const btnSuggest = document.getElementById('btnSuggest');
    const btnDownload = document.getElementById('btnDownload');
    const btnSave = document.getElementById('btnSave');

    // 记录当前步骤元素用于脉冲高亮
    state.activeStepEl = document.querySelector('.steps .active') || null;

    if (btnGenerate) btnGenerate.addEventListener('click', onGenerate);
    if (btnRank) btnRank.addEventListener('click', onRank);
    if (btnSuggest) btnSuggest.addEventListener('click', onSuggest);
    if (btnDownload) btnDownload.addEventListener('click', onDownload);
    if (btnSave) btnSave.addEventListener('click', onSave);
  }

  function setStepPulse(on) {
    if (!state.activeStepEl) return;
    state.activeStepEl.classList.toggle('pulse', !!on);
  }

  async function loadImages() {
    // 读取本地 sessionId（兜底）
    const session = JSON.parse(localStorage.getItem('critithink_session') || '{}');
    const sid = state.sessionId || session.id || 'default';

    // 自动将上一步选择的参考图写入当前会话的图片库，避免用户遗漏“保存”
    try {
      const selected = localStorage.getItem('selectedReferenceImageUrl');
      if (selected) {
        const key = `critithink_saved_${sid}`;
        const existing = JSON.parse(localStorage.getItem(key) || '[]');
        const has = existing.some(it => it && it.url === selected);
        if (!has) {
          existing.push({ url: selected, ts: Date.now() });
          localStorage.setItem(key, JSON.stringify(existing));
        }
      }
    } catch (e) {
      console.warn('同步参考图到图片库失败', e);
    }

    // 优先渲染本地已保存的图片（跨会话合并并去重）
    try {
      const keys = Object.keys(localStorage).filter(k => k.startsWith('critithink_saved_'));
      let all = [];
      for (const k of keys) {
        try {
          const arr = JSON.parse(localStorage.getItem(k) || '[]');
          if (Array.isArray(arr) && arr.length) {
            all = all.concat(arr);
          }
        } catch (_) {}
      }
      // 去重并按时间倒序（保留最新）
      const map = new Map();
      all.forEach(it => {
        if (!it || !it.url) return;
        const prev = map.get(it.url);
        if (!prev || (it.ts && (!prev.ts || it.ts > prev.ts))) {
          map.set(it.url, it);
        }
      });
      const merged = Array.from(map.values()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
      if (merged.length > 0) {
        const images = merged.map(s => ({
          url: s.url,
          prompt: s.prompt || '',
          modelUsed: 'saved',
          createdAt: s.ts ? new Date(s.ts).toISOString() : new Date().toISOString()
        }));
        state.images = images;
        renderImages(images);
        return; // 图片库显示所有会话下已保存的图片
      }
    } catch (e) {
      console.warn('读取本地已保存图片失败', e);
    }

    // 若本地无图片，则回退到后端获取或占位图
    try {
      if (!sid || sid === 'default') throw new Error('缺少有效 sessionId，跳过后端请求');
      const url = `${API_BASE_URL}/chat/images/${sid}?limit=50`;
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error(`获取图片失败: ${res.status}`);
      const data = await res.json();
      const images = (data.images || []).map(img => ({
        // 优先使用绝对地址，其次兼容不同字段命名
        url: img.absoluteUrl || img.imageUrl || img.image_url || img.url,
        prompt: img.prompt || '',
        modelUsed: img.modelUsed || img.model_used || 'wanx-v1',
        createdAt: img.createdAt || img.created_at || new Date().toISOString()
      }));
      state.images = images;
      renderImages(images);
    } catch (err) {
      console.warn('无法获取后端图片，使用占位图:', err);
      renderImages(makePlaceholders());
    }
  }

  function renderImages(images) {
    const grid = document.getElementById('imagesGrid');
    if (!grid) return;
    grid.innerHTML = '';

    // 恢复分数映射
    state.scoreMap = loadScoreMap();

    images.forEach((img, idx) => {
      const card = document.createElement('div');
      card.className = 'image-card selectable';
      if (state.selectedIndex === idx) card.classList.add('selected');

      const image = document.createElement('img');
      image.src = img.url;
      image.alt = img.prompt || `图片 ${idx+1}`;
      image.onerror = () => { image.style.display = 'none'; };

      // 初始化分数（优先使用持久化的 URL 映射）
      const initScore = state.scoreMap[img.url] || state.scoresByIndex[idx] || { quality: 3, creativity: 3, originality: 3 };
      state.scoresByIndex[idx] = initScore;
      state.scoreMap[img.url] = initScore;

      const info = document.createElement('div');
      info.className = 'image-info';

      // 打分时间轴（质量/创意/原创）
      const timeline = document.createElement('div');
      timeline.className = 'score-timeline';

      function makeItem(labelText, key) {
        const wrap = document.createElement('div');
        wrap.className = 'score-item';
        const lbl = document.createElement('span');
        lbl.className = 'score-label';
        lbl.textContent = labelText;
        const bar = document.createElement('div');
        bar.className = 'score-bar';
        for (let i = 1; i <= 5; i++) {
          const dot = document.createElement('div');
          dot.className = 'score-dot' + (initScore[key] >= i ? ' active' : '');
          dot.dataset.idx = String(idx);
          dot.dataset.key = key;
          dot.dataset.val = String(i);
          dot.addEventListener('click', (e) => {
            e.stopPropagation();
            const n = Number(dot.dataset.val);
            state.scoresByIndex[idx][key] = n;
            // 写回 URL 映射并持久化
            const cur = state.scoreMap[img.url] || { quality: 3, creativity: 3, originality: 3 };
            cur[key] = n;
            state.scoreMap[img.url] = cur;
            // 更新条目激活态
            [...bar.children].forEach((c, j) => c.classList.toggle('active', j < n));
            updateAvg();
            persistScoreMap();
            renderSummary();
          });
          bar.appendChild(dot);
        }
        wrap.appendChild(lbl);
        wrap.appendChild(bar);
        return wrap;
      }

      timeline.appendChild(makeItem('质量', 'quality'));
      timeline.appendChild(makeItem('创意', 'creativity'));
      timeline.appendChild(makeItem('原创', 'originality'));

      // 平均分显示
      const avgEl = document.createElement('div');
      avgEl.className = 'score-avg';
      function calcAvg(s) { return calcAvgScore(s).toFixed(1); }
      function updateAvg() { avgEl.textContent = `平均分：${calcAvg(state.scoresByIndex[idx])}`; }
      updateAvg();

      info.appendChild(timeline);
      info.appendChild(avgEl);

      card.appendChild(image);
      card.appendChild(info);
      card.addEventListener('click', () => {
        state.selectedIndex = idx;
        // 重新渲染选择态
        [...grid.children].forEach((c, i) => {
          c.classList.toggle('selected', i === idx);
        });
        // 刷新排行榜与操作按钮的可用状态
        try { renderSummary(); } catch (e) {}
      });
      grid.appendChild(card);
    });

    // 渲染汇总排行榜
    renderSummary();
  }

  function renderSummary() {
    const box = document.getElementById('scoresSummary');
    if (!box) return;
    const images = state.images.length ? state.images : makePlaceholders();
    // 组装带平均分的数据
    const rows = images.map((img, idx) => {
      const s = state.scoreMap[img.url] || state.scoresByIndex[idx] || { quality: 3, creativity: 3, originality: 3 };
      const avg = calcAvgScore(s);
      return { idx, img, avg };
    }).sort((a, b) => b.avg - a.avg);

    // 生成列表 HTML
    const list = document.createElement('div');
    list.className = 'scores-list';
    rows.forEach((r, i) => {
      const item = document.createElement('div');
      item.className = 'scores-item';
      const rank = document.createElement('div'); rank.className = 'scores-rank'; rank.textContent = String(i+1);
      const thumb = document.createElement('img'); thumb.className = 'scores-thumb'; thumb.src = r.img.url; thumb.alt = r.img.prompt || `图片 ${r.idx+1}`;
      thumb.onerror = () => { thumb.style.visibility = 'hidden'; };
      const title = document.createElement('div'); title.className = 'scores-title'; title.textContent = (r.img.prompt||'').slice(0, 24) || `图片 ${r.idx+1}`;
      const value = document.createElement('div'); value.className = 'scores-value'; value.textContent = r.avg.toFixed(1);
      item.appendChild(rank); item.appendChild(thumb); item.appendChild(title); item.appendChild(value);

      // 支持在排行榜中点击任意项以设为当前选中
      item.addEventListener('click', () => {
        try {
          state.selectedIndex = r.idx;
          const grid = document.getElementById('imagesGrid');
          if (grid) {
            [...grid.children].forEach((c, ii) => c.classList.toggle('selected', ii === r.idx));
          }
          // 刷新按钮可用状态
          renderSummary();
        } catch (e) { /* noop */ }
      });
      list.appendChild(item);
    });

    box.innerHTML = '';
    box.appendChild(list);

    // 底部操作按钮：最终选择、下载
    const actions = document.createElement('div');
    actions.className = 'scores-actions';
    const btnChoose = document.createElement('button');
    btnChoose.className = 'btn';
    btnChoose.textContent = '最终选择';
    const btnDownloadTop = document.createElement('button');
    btnDownloadTop.className = 'btn';
    btnDownloadTop.textContent = '下载';

    // 根据是否已选择图片，控制按钮可用状态
    const hasSelection = (state.selectedIndex != null);
    btnChoose.disabled = !hasSelection;
    btnDownloadTop.disabled = !hasSelection;

    btnChoose.addEventListener('click', () => {
      // 按钮行为：保存用户已选择的任意图片到本地，供 6.html 使用
      if (state.selectedIndex == null) { toast('请先点击任意图片进行选择'); return; }
      onSave();
      // 另外记录“最终选择”，供后续页面读取
      try {
        const finalKey = `critithink_final_${state.sessionId || 'default'}`;
        const img = state.images[state.selectedIndex];
        if (img) {
          localStorage.setItem(finalKey, JSON.stringify({ url: img.url, prompt: img.prompt, ts: Date.now() }));
        }
      } catch (e) { /* ignore */ }
      toast('已保存选中图片，可在 6.html 使用');
    });

    btnDownloadTop.addEventListener('click', () => {
      // 按钮行为：下载用户当前选中的任意图片
      if (state.selectedIndex == null) { toast('请先点击任意图片进行选择'); return; }
      onDownload();
    });

    actions.appendChild(btnChoose);
    actions.appendChild(btnDownloadTop);
    box.appendChild(actions);
  }

  async function onGenerate() {
    const prompt = document.getElementById('promptInput')?.value?.trim();
    if (!prompt) {
      alert('请先填写作品描述/提示词');
      return;
    }
    const btn = document.getElementById('btnGenerate');
    const grid = document.getElementById('imagesGrid');
    try {
      // 加载态与步骤脉冲
      if (btn) { btn.classList.add('is-loading'); btn.disabled = true; }
      setStepPulse(true);

      try {
        // 复用 1.js 的生成方法（优先），否则直接调用后端
        if (typeof window.generateImage === 'function') {
          const res = await window.generateImage({ prompt, stepContext: 'practice' });
          await loadImages();
          toast('图片生成任务已创建');
          // 闪烁提示图片区
          if (grid) {
            grid.classList.add('flash');
            setTimeout(() => grid.classList.remove('flash'), 900);
          }
          return;
        }

        // 直接调用后端（降级）
        const payload = {
          sessionId: state.sessionId,
          prompt,
          stepContext: 'practice',
          model: 'wanx-v1',
          n: 1,
          size: '1024*1024',
          style: 'auto'
        };
        const res = await fetch(`${API_BASE_URL}/chat/generate-image`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          credentials: 'include'
        });
        if (!res.ok) throw new Error(`生成图片失败: ${res.status}`);
        // 解析返回并写入统一历史键，方便返回 4.html 时展示
        try {
          const data = await res.json();
          const imgs = Array.isArray(data?.images) ? data.images : [];
          const urls = imgs.map(img => (img.absoluteUrl || img.imageUrl || img.image_url || img.url)).filter(Boolean);
          if (urls.length > 0) {
            const ts = Date.now();
            // critithink_images_history
            try {
              const raw = localStorage.getItem('critithink_images_history') || '[]';
              const history = JSON.parse(raw);
              const items = urls.map(u => ({ url: u, prompt, ts }));
              const next = Array.isArray(history) ? history.concat(items) : items;
              localStorage.setItem('critithink_images_history', JSON.stringify(next));
            } catch (e) {}
            // generatedImages（兼容旧键）
            try {
              const raw = localStorage.getItem('generatedImages') || '[]';
              const legacy = JSON.parse(raw);
              const merged = Array.isArray(legacy) ? legacy.concat(urls) : urls.slice();
              const dedup = Array.from(new Set(merged));
              localStorage.setItem('generatedImages', JSON.stringify(dedup));
            } catch (e) {}
          }
        } catch (e) {
          // 如果返回不是 JSON 或解析失败，忽略历史写入
        }
        await loadImages();
        toast('图片生成任务已创建');
        if (grid) {
          grid.classList.add('flash');
          setTimeout(() => grid.classList.remove('flash'), 900);
        }
      } catch (err) {
        console.error(err);
        toast('生成失败，使用占位图');
        renderImages(makePlaceholders());
        if (grid) {
          grid.classList.add('flash');
          setTimeout(() => grid.classList.remove('flash'), 900);
        }
      }
    } finally {
      // 结束加载态与脉冲
      if (btn) { btn.classList.remove('is-loading'); btn.disabled = false; }
      setStepPulse(false);
    }
  }

  async function onSuggest() {
    const name = document.getElementById('workName')?.value?.trim() || '';
    const prompt = document.getElementById('promptInput')?.value?.trim() || '';
    const q = document.getElementById('scoreQuality')?.value || '8';
    const c = document.getElementById('scoreCreativity')?.value || '8';
    const o = document.getElementById('scoreOriginality')?.value || '8';
    const wq = document.getElementById('weightQuality')?.value || '5';
    const wc = document.getElementById('weightCreativity')?.value || '3';
    const wo = document.getElementById('weightOriginality')?.value || '2';

    const instruction = `请根据以下信息，优化提示词并给出评分建议：\n`+
      `作品名称：${name}\n`+
      `当前提示词：${prompt}\n`+
      `评分（质量/创意/原创）：${q}/${c}/${o}；权重：${wq}/${wc}/${wo}\n`+
      `输出：\n- 优化后的提示词（不超过120字）\n- 评分建议（每项1-2条）\n- 如需图生图，请补充参考图建议。`;

    const btn = document.getElementById('btnSuggest');
    const box = document.getElementById('aiSuggestion');
    try {
      if (btn) { btn.classList.add('is-loading'); btn.disabled = true; }
      setStepPulse(true);
      let text = '';
      if (typeof window.callChatModel === 'function') {
        text = await window.callChatModel(instruction, { stepContext: 'practice' });
      } else {
        const payload = {
          sessionId: state.sessionId,
          message: instruction,
          stepContext: 'practice'
        };
        const res = await fetch(`${API_BASE_URL}/chat/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          credentials: 'include'
        });
        if (!res.ok) throw new Error(`获取建议失败: ${res.status}`);
        const data = await res.json();
        text = data?.botMessage?.content || '（建议生成失败）';
      }
      updateSuggestion(text);
      if (box) {
        box.classList.add('flash');
        setTimeout(() => box.classList.remove('flash'), 900);
      }
    } catch (err) {
      console.warn('AI建议失败，使用占位答案:', err);
      updateSuggestion('占位建议：适当降低权重差异，增强提示词的细节描述与风格限定。');
      if (box) {
        box.classList.add('flash');
        setTimeout(() => box.classList.remove('flash'), 900);
      }
    } finally {
      if (btn) { btn.classList.remove('is-loading'); btn.disabled = false; }
      setStepPulse(false);
    }
  }

  function updateSuggestion(text) {
    const el = document.getElementById('aiSuggestion');
    if (el) el.textContent = text;
  }

  function onRank() {
    const q = parseFloat(document.getElementById('scoreQuality')?.value || '8');
    const c = parseFloat(document.getElementById('scoreCreativity')?.value || '8');
    const o = parseFloat(document.getElementById('scoreOriginality')?.value || '8');
    const wq = parseFloat(document.getElementById('weightQuality')?.value || '5');
    const wc = parseFloat(document.getElementById('weightCreativity')?.value || '3');
    const wo = parseFloat(document.getElementById('weightOriginality')?.value || '2');

    // 简单线性加权排序，占位算法
    const scored = (state.images.length ? state.images : makePlaceholders()).map((img, idx) => ({
      idx,
      img,
      score: q*wq + c*wc + o*wo + Math.random() // 加点随机性，避免完全一致
    })).sort((a, b) => b.score - a.score);

    const sortedImages = scored.map(s => s.img);
    renderImages(sortedImages);
    toast('已按加权分数排序');
    const grid = document.getElementById('imagesGrid');
    if (grid) {
      grid.classList.add('flash');
      setTimeout(() => grid.classList.remove('flash'), 900);
    }
  }

  function onDownload() {
    if (state.selectedIndex == null) { toast('请先选择一张图片'); return; }
    const img = state.images[state.selectedIndex];
    if (!img || !img.url) { toast('选中图片无效'); return; }
    const a = document.createElement('a');
    a.href = img.url;
    a.download = `critithink_${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast('开始下载选中图片');
  }

  function onSave() {
    if (state.selectedIndex == null) { toast('请先选择一张图片'); return; }
    const img = state.images[state.selectedIndex];
    try {
      const key = `critithink_saved_${state.sessionId || 'default'}`;
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      saved.push({ url: img.url, prompt: img.prompt, ts: Date.now() });
      localStorage.setItem(key, JSON.stringify(saved));
      toast('已保存选择到本地');
    } catch (err) {
      console.warn('保存失败:', err);
      toast('保存失败');
    }
  }

  function toast(msg) {
    // 简易提示：可替换为全局通知组件
    console.log('[Toast]', msg);
  }

  function makePlaceholders() {
    const svg = encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='512' height='512'><rect width='100%' height='100%' fill='#111'/><text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' fill='#7db4ff' font-size='20'>占位图</text></svg>`);
    const url = `data:image/svg+xml;charset=utf-8,${svg}`;
    return Array.from({ length: 6 }, (_, i) => ({ url, prompt: '占位', modelUsed: 'offline' }));
  }
})();
