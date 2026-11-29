(function () {
  const state = { referenceDataUrl: null, currentPrompt: '', activeStepEl: null };

  document.addEventListener('DOMContentLoaded', () => {
    initializeRefinePage40();
    updateReferencePreviewFromStorage40();
  });

  function initializeRefinePage40() {
    bindRefineEvents40();
    loadImageHistoryToGallery40();
    initGalleryObserver40();
    // 页面初次渲染后，补全现有图片项的下方按钮（下载/选择）
    setTimeout(enhanceExistingGalleryItems40, 0);
    safeNotify40('细化页面（40）已加载，准备根据参考图细节优化提示词');
    state.activeStepEl = document.querySelector('.progress-step.active') || null;

    // 提示词文本：默认完整显示，不折叠
    const promptEl = document.getElementById('promptDisplay');
    if (promptEl) {
      try {
        // 全文显示与可编辑
        promptEl.classList.add('expanded');
        promptEl.classList.remove('collapsed');
        promptEl.setAttribute('title', '当前提示词（可编辑）');
        // 允许用户直接编辑内容，并实时保存到本地
        promptEl.setAttribute('contenteditable', 'true');
        promptEl.setAttribute('aria-live', 'polite');
        promptEl.setAttribute('aria-label', '当前提示词（可编辑）');
        const persistPrompt = () => {
          const text = (promptEl.textContent || '').trim();
          state.currentPrompt = text;
          try { localStorage.setItem('critithink_latest_prompt', text); } catch (e) {}
        };
        promptEl.addEventListener('input', persistPrompt);
        promptEl.addEventListener('blur', persistPrompt);
        // 若存在历史提示词，则优先展示；否则自动生成一个
        try {
          const saved = localStorage.getItem('critithink_latest_prompt');
          const current = (promptEl.textContent || '').trim();
          if (saved && !current) {
            promptEl.textContent = saved;
            state.currentPrompt = saved;
          }
        } catch (e) {}
        // 不再折叠/展开切换，保持全文显示
      } catch (e) { console.warn('初始化提示词折叠失败', e); }
    }
  }

  function updateReferencePreviewFromStorage40() {
    try {
      const url = localStorage.getItem('selectedReferenceImageUrl');
      if (!url) return;
      const preview = document.getElementById('referenceImagePreview');
      if (!preview) return;
      preview.innerHTML = '';
      const img = document.createElement('img');
      img.src = url; img.style.maxWidth = '100%'; img.style.maxHeight = '100%';
      preview.appendChild(img);
      state.referenceDataUrl = url;
      addBotMessageSafe40('已载入选择的参考图，细化提示词将参考此图像的视觉特征。');
    } catch (e) { console.warn('从本地加载参考图失败', e); }
  }

  function bindRefineEvents40() {
    const sendBtn = document.getElementById('sendBtn');
    const generateBtnEmoji = document.getElementById('generateBtnEmoji');
    const chatInput = document.getElementById('chatInput');
    const regenPromptBtnTop = document.getElementById('regenPromptBtn');
    const refinePromptBtnTop = document.getElementById('refinePromptBtn');
    const generateImageBtn = document.getElementById('generateImage');
    const referenceInput = document.getElementById('referenceImageInput');
    const clearHistoryBtn = document.getElementById('clearHistoryBtn');

    const regeneratePromptBtn = document.getElementById('regeneratePromptBtn');
    const refinePromptBtn2 = document.getElementById('refinePromptBtn2');
    const copyPromptBtn = document.getElementById('copyPromptBtn');
    const quickGenerateBtn = document.getElementById('quickGenerateBtn');
    const quickPromptInput = document.getElementById('quickPromptInput');

    if (sendBtn && chatInput) {
      sendBtn.addEventListener('click', () => handleSendMessage40(chatInput));
      chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendMessage40(chatInput); }
      });
    }

    // 🎨 文生图按钮：从当前提示词生成图片
    if (generateBtnEmoji) {
      generateBtnEmoji.addEventListener('click', function(e) {
        try { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } catch (err) {}
        handleGenerateImage40();
      }, true);
    }

    if (regenPromptBtnTop) regenPromptBtnTop.addEventListener('click', () => withLoading40(regenPromptBtnTop, regeneratePromptRefine40));
    if (refinePromptBtnTop) refinePromptBtnTop.addEventListener('click', () => withLoading40(refinePromptBtnTop, refinePromptAdvanced40));
    if (generateImageBtn) generateImageBtn.addEventListener('click', handleGenerateImage40);
    if (referenceInput) referenceInput.addEventListener('change', handleReferenceImageUpload40);
    if (clearHistoryBtn) clearHistoryBtn.addEventListener('click', clearImageHistory40);

    if (regeneratePromptBtn) regeneratePromptBtn.addEventListener('click', () => withLoading40(regeneratePromptBtn, regeneratePromptRefine40));
    if (refinePromptBtn2) refinePromptBtn2.addEventListener('click', () => withLoading40(refinePromptBtn2, refinePromptAdvanced40));
    if (copyPromptBtn) copyPromptBtn.addEventListener('click', copyPromptToClipboard40);
    if (quickGenerateBtn) quickGenerateBtn.addEventListener('click', () => handleQuickGenerate40(quickPromptInput));
  }

  function withLoading40(btn, fn) {
    if (!btn || typeof fn !== 'function') return;
    try { btn.classList.add('is-loading'); fn(); }
    catch (e) { console.warn('withLoading error', e); }
    finally { setTimeout(() => btn.classList.remove('is-loading'), 600); }
  }

  function regeneratePromptRefine40() {
    const d1 = document.getElementById('detail1')?.value?.trim() || '';
    const d2 = document.getElementById('detail2')?.value?.trim() || '';
    const d3 = document.getElementById('detail3')?.value?.trim() || '';
    const base = '请根据以下三项参考图的视觉细节，生成一段高质量、可直接用于图像生成模型的提示词（含风格、材质、结构、场景、光线、镜头参数等）。中文输出。';
    const userContent = `视觉细节：\n1）${d1}\n2）${d2}\n3）${d3}`;
    const refUrl = getSelectedReferenceImageUrl40();
    const convo = collectConversationContext40(12);
    const messages = [
      { role: 'system', content: '你是提示词工程专家，擅长将视觉需求转化为可执行Prompt。' },
      { role: 'user', content: base + '\n' + userContent },
    ];
    if (refUrl) messages.push({ role: 'user', content: `参考图地址（请匹配造型与材质）：${refUrl}` });
    if (convo) messages.push({ role: 'user', content: `对话上下文（用户与AI要求摘要）：\n${convo}` });
    callChatModel40({ messages, stepContext: 'refine', onSuccess: (text) => updatePromptDisplay40(text) });
  }

  function refinePromptAdvanced40() {
    const current = state.currentPrompt || document.getElementById('promptDisplay')?.textContent || '';
    const d1 = document.getElementById('detail1')?.value?.trim() || '';
    const d2 = document.getElementById('detail2')?.value?.trim() || '';
    const d3 = document.getElementById('detail3')?.value?.trim() || '';
    const guidance = '在不改变核心风格的前提下，提高可控性与还原度；若有参考图，请强调匹配造型与材质。输出中文。';
    const refUrl = getSelectedReferenceImageUrl40();
    const convo = collectConversationContext40(12);
    const messages = [
      { role: 'system', content: '你是资深视觉总监，擅长细化提示词以提升还原度。' },
      { role: 'user', content: `当前提示词：${current}` },
      { role: 'user', content: `视觉细节补充：${d1}；${d2}；${d3}` },
      { role: 'user', content: guidance },
    ];
    if (refUrl) messages.push({ role: 'user', content: `参考图地址（请匹配造型与材质）：${refUrl}` });
    if (convo) messages.push({ role: 'user', content: `对话上下文（用户与AI要求摘要）：\n${convo}` });
    callChatModel40({ messages, stepContext: 'refine', onSuccess: (text) => updatePromptDisplay40(text) });
  }

  function updatePromptDisplay40(text) {
    try {
      const promptEl = document.getElementById('promptDisplay');
      const normalized = String(text || '').trim();
      state.currentPrompt = normalized;
      if (promptEl) {
        promptEl.textContent = normalized || '（空）';
        promptEl.classList.add('flash');
        setTimeout(() => promptEl.classList.remove('flash'), 900);
      }
      // 将提示词写入本地存储，供后续页面自动读取
      try { localStorage.setItem('critithink_latest_prompt', normalized || ''); } catch (e) {}
      addBotMessageSafe40('提示词已更新。');
    } catch (e) { console.warn('updatePromptDisplay error', e); }
  }

  function copyPromptToClipboard40() {
    try {
      const text = document.getElementById('promptDisplay')?.textContent || '';
      navigator.clipboard.writeText(text).then(() => safeNotify40('提示词已复制到剪贴板')); 
    } catch (e) { console.warn('复制失败', e); }
  }

  function handleQuickGenerate40(inputEl) {
    try {
      const text = inputEl && inputEl.value ? inputEl.value.trim() : '';
      const promptEl = document.getElementById('promptDisplay');
      const fallback = promptEl && promptEl.textContent ? promptEl.textContent.trim() : '';
      const prompt = text || fallback;
      if (!prompt) { addBotMessageSafe40('请输入描述或先生成提示词。'); return; }
      if (text) updatePromptDisplay40(text);
      if (typeof window.generateImage === 'function') {
        // 改为一次请求生成三张，减少后端并发失败概率
        safeNotify40('正在生成三张图片，请稍候…');
        window.generateImage({ prompt, n: 3, stepContext: 'refine' })
          .then(() => {
            safeNotify40('已提交生成任务（3张）');
            const grid = document.getElementById('imageGallery');
            if (grid) { grid.classList.add('flash'); setTimeout(() => grid.classList.remove('flash'), 900); }
          })
          .catch(err => console.warn('批量生成失败', err));
      } else {
        addBotMessageSafe40(`准备生成图片："${prompt}"（需后端与 API）`);
      }
    } catch (e) { console.warn('quick generate失败', e); }
  }

  async function handleGenerateImage40() {
    try {
      const promptEl = document.getElementById('promptDisplay');
      const prompt = promptEl && promptEl.textContent ? promptEl.textContent.trim() : '';
      if (!prompt) { addBotMessageSafe40('请输入或生成提示词后再试。'); return; }
      if (typeof window.generateImage === 'function') {
        await window.generateImage({ prompt, stepContext: 'refine' });
      } else {
        addBotMessageSafe40(`您想生成图片："${prompt}"。此功能需要启动后端服务并配置API密钥。`);
      }
    } catch (e) { console.warn('生成图片失败', e); }
  }

  function handleReferenceImageUpload40(e) {
    try {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function(ev) {
        const url = ev.target.result;
        const preview = document.getElementById('referenceImagePreview');
        preview.innerHTML = '';
        const img = document.createElement('img');
        img.src = url; img.style.maxWidth = '100%'; img.style.maxHeight = '100%';
        preview.appendChild(img);
        state.referenceDataUrl = url;
        addBotMessageSafe40('已载入参考图（垫图），细化提示词将参考此图像的视觉特征。');
      };
      reader.readAsDataURL(file);
    } catch (err) { console.warn('预览参考图失败', err); }
  }

  function callChatModel40({ messages, stepContext = 'refine', onSuccess }) {
    try {
      if (typeof window.callChatModel === 'function') {
        window.callChatModel({ messages, stepContext, onSuccess });
      } else {
        const text = localRefineSynthesis40(messages);
        onSuccess && onSuccess(text);
        addBotMessageSafe40(text);
      }
    } catch (e) {
      const text = localRefineSynthesis40(messages);
      onSuccess && onSuccess(text);
      addBotMessageSafe40(text);
    }
  }

  function localRefineSynthesis40(messages) {
    const d1 = document.getElementById('detail1')?.value?.trim() || '细节1';
    const d2 = document.getElementById('detail2')?.value?.trim() || '细节2';
    const d3 = document.getElementById('detail3')?.value?.trim() || '细节3';
    const base = `参考细节：${d1}、${d2}、${d3}`;
    const refUrl = getSelectedReferenceImageUrl40();
    const convoHint = collectConversationContext40(5);
    const refPart = refUrl ? `；参考图：${refUrl}（匹配造型与材质）` : '';
    const convoPart = convoHint ? `；结合对话要求：${convoHint}` : '';
    return `${base}；风格：复古优雅；材质：金属+织物；结构：圆润流线型；场景：城市夜景；光线：霓虹侧逆光；镜头：35mm，f/2.8，低噪点${refPart}${convoPart}。`;
  }

  function clearImageHistory40() {
    try {
      if (typeof window.clearImageHistory === 'function') {
        window.clearImageHistory();
      }
      const gallery = document.getElementById('imageGallery');
      if (gallery) gallery.innerHTML = '';
      safeNotify40('已清空历史图片', 'info');
    } catch (e) { console.warn('清空历史失败', e); }
  }

  // 读取当前选择或上传的参考图 URL
  function getSelectedReferenceImageUrl40() {
    try {
      return state.referenceDataUrl || localStorage.getItem('selectedReferenceImageUrl') || '';
    } catch (e) { return state.referenceDataUrl || ''; }
  }

  // 收集对话上下文（最近 N 条消息的纯文本）
  function collectConversationContext40(maxCount = 12) {
    try {
      const box = document.getElementById('chatMessages');
      if (!box) return '';
      const nodes = Array.from(box.querySelectorAll('.message .message-text'));
      const texts = nodes.slice(-maxCount).map(el => (el.textContent || '').trim()).filter(Boolean);
      return texts.join('\n');
    } catch (e) { return ''; }
  }

  function loadImageHistoryToGallery40() {
    try {
      const gallery = document.getElementById('imageGallery');
      if (!gallery) return;

      // 统一从多个来源加载：会话保存库、跨页历史、旧键
      let sessionId = null;
      try {
        if (window.userSession && window.userSession.id) sessionId = window.userSession.id;
        else {
          const s = localStorage.getItem('critithink_session');
          if (s) sessionId = JSON.parse(s).id;
        }
      } catch (e) {}
      const savedKey = sessionId ? `critithink_saved_${sessionId}` : 'critithink_saved_default';

      const savedList = (() => { try { return JSON.parse(localStorage.getItem(savedKey) || '[]'); } catch (e) { return []; } })();
      const historyList = (() => { try { return JSON.parse(localStorage.getItem('critithink_images_history') || '[]'); } catch (e) { return []; } })();
      const legacyList = (() => { try { return JSON.parse(localStorage.getItem('generatedImages') || '[]'); } catch (e) { return []; } })();

      // 合并并去重（优先保留带时间戳项）
      const map = new Map();
      const pushItem = (url, ts) => {
        if (!url) return;
        const prev = map.get(url);
        if (!prev || (ts && (!prev.ts || ts > prev.ts))) {
          map.set(url, { url, ts: ts || 0 });
        }
      };
      savedList.forEach(it => pushItem(it && it.url, it && it.ts));
      historyList.forEach(it => pushItem(it && it.url, it && it.ts));
      legacyList.forEach(url => pushItem(url, 0));

      const merged = Array.from(map.values())
        .sort((a, b) => (b.ts || 0) - (a.ts || 0))
        .slice(0, 9);
      if (!merged.length) return;

      const frag = document.createDocumentFragment();
      merged.forEach(({ url, ts }) => {
        const item = document.createElement('div');
        item.className = 'item';
        const img = document.createElement('img');
        img.src = url; img.alt = '生成图片预览';
        img.addEventListener('click', () => openImageModal40Delegate(url));

        const caption = document.createElement('div');
        caption.className = 'caption';
        const timeStr = ts ? (() => { const d = new Date(ts); return `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`; })() : '历史生成图片';
        caption.textContent = typeof ts === 'number' && ts > 0 ? `${timeStr} · 历史生成图片` : '历史生成图片';

        const actions = document.createElement('div');
        actions.className = 'item-actions';
        const btnDownload = document.createElement('button');
        btnDownload.className = 'btn-primary';
        btnDownload.textContent = '下载';
        btnDownload.addEventListener('click', (e) => { e.stopPropagation(); downloadImage40Delegate(url); });
        const btnSave = document.createElement('button');
        btnSave.className = 'btn-secondary';
        btnSave.textContent = '选择';
        // 改为仅保存到 5.html 图片库
        btnSave.addEventListener('click', (e) => { e.stopPropagation(); saveImage40Delegate(url); });
        actions.appendChild(btnDownload);
        actions.appendChild(btnSave);

        item.appendChild(img);
        item.appendChild(caption);
        item.appendChild(actions);
        frag.appendChild(item);
      });
      gallery.appendChild(frag);
    } catch (e) { console.warn('加载历史图片失败', e); }
  }

  // 观察库，给新加入的图片项补充“下载/选择”下方按钮
  function initGalleryObserver40() {
    const gallery = document.getElementById('imageGallery');
    if (!gallery || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver((mutations) => {
      mutations.forEach(m => {
        m.addedNodes.forEach(node => {
          // 如果是纯 img 或不包含 item-actions，则补充下方按钮
          if (node.nodeType === 1) {
            if (node.tagName === 'IMG') {
              const wrapper = document.createElement('div');
              wrapper.className = 'item';
              const img = node;
              const src = img.src;
              // 包装并插入按钮
              const caption = document.createElement('div');
              caption.className = 'caption';
              caption.textContent = '生成图片';
              const actions = document.createElement('div');
              actions.className = 'item-actions';
              const bd = document.createElement('button'); bd.className = 'btn-primary'; bd.textContent = '下载';
              bd.addEventListener('click', (e) => { e.stopPropagation(); downloadImage40Delegate(src); });
              const bs = document.createElement('button'); bs.className = 'btn-secondary'; bs.textContent = '选择';
              // 改为仅保存到 5.html 图片库
              bs.addEventListener('click', (e) => { e.stopPropagation(); saveImage40Delegate(src); });
              actions.appendChild(bd); actions.appendChild(bs);
              wrapper.appendChild(img);
              wrapper.appendChild(caption);
              wrapper.appendChild(actions);
              gallery.replaceChild(wrapper, node);
            } else if (!node.querySelector('.item-actions')) {
              const imgEl = node.querySelector('img');
              if (!imgEl) return;
              const src = imgEl.src;
              const actions = document.createElement('div');
              actions.className = 'item-actions';
              const bd = document.createElement('button'); bd.className = 'btn-primary'; bd.textContent = '下载';
              bd.addEventListener('click', (e) => { e.stopPropagation(); downloadImage40Delegate(src); });
              const bs = document.createElement('button'); bs.className = 'btn-secondary'; bs.textContent = '选择';
              // 改为仅保存到 5.html 图片库
              bs.addEventListener('click', (e) => { e.stopPropagation(); saveImage40Delegate(src); });
              actions.appendChild(bd); actions.appendChild(bs);
              node.appendChild(actions);
            }
          }
        });
      });
    });
    observer.observe(gallery, { childList: true });
  }

  // 为初始已存在的图片项补充下方按钮（下载/选择）
  function enhanceExistingGalleryItems40() {
    const gallery = document.getElementById('imageGallery');
    if (!gallery) return;
    const items = Array.from(gallery.children);
    items.forEach(node => {
      if (!(node instanceof HTMLElement)) return;
      // 已有按钮则跳过
      if (node.querySelector('.item-actions')) return;
      // 找到图片 src
      const imgEl = node.querySelector('img');
      if (!imgEl) return;
      const src = imgEl.src;

      // 插入下方按钮容器
      const actions = document.createElement('div');
      actions.className = 'item-actions';
      const bd = document.createElement('button'); bd.className = 'btn-primary'; bd.textContent = '下载';
      bd.addEventListener('click', (e) => { e.stopPropagation(); downloadImage40Delegate(src); });
      const bs = document.createElement('button'); bs.className = 'btn-secondary'; bs.textContent = '选择';
      // 改为仅保存到 5.html 图片库
      bs.addEventListener('click', (e) => { e.stopPropagation(); saveImage40Delegate(src); });
      actions.appendChild(bd); actions.appendChild(bs);

      node.appendChild(actions);
    });
  }

  // 委托到 1.js 的下载/选择/模态打开（若不存在则提供降级）
  function downloadImage40Delegate(url) {
    if (typeof window.downloadImage === 'function') return window.downloadImage(url);
    try { window.open(url, '_blank'); } catch (e) { console.warn('下载失败', e); }
  }

  function selectImage40Delegate(url) {
    if (typeof window.selectImage === 'function') {
      window.selectImage(url);
    } else {
      try { localStorage.setItem('selectedReferenceImageUrl', url); } catch (e) {}
    }
    // 立即更新右侧预览区
    const preview = document.getElementById('referenceImagePreview');
    if (preview) {
      preview.innerHTML = '';
      const img = document.createElement('img');
      img.src = url; img.style.maxWidth = '100%'; img.style.maxHeight = '100%';
      preview.appendChild(img);
    }
    safeNotify40('已选择该图片到预览区');
  }

  // 保存图片到本地库（委托 1.js 的 saveImage）
  function saveImage40Delegate(url) {
    try {
      if (typeof window.saveImage === 'function') {
        window.saveImage(url);
      } else {
        // 降级：写入默认或会话本地存储
        let sessionId = null;
        try {
          if (window.userSession && window.userSession.id) sessionId = window.userSession.id;
          else {
            const s = localStorage.getItem('critithink_session');
            if (s) sessionId = JSON.parse(s).id;
          }
        } catch (e) {}
        const key = sessionId ? `critithink_saved_${sessionId}` : 'critithink_saved_default';
        const saved = JSON.parse(localStorage.getItem(key) || '[]');
        // 去重：避免重复写入相同 URL
        const has = Array.isArray(saved) && saved.some(it => it && it.url === url);
        if (!has) saved.push({ url, ts: Date.now() });
        localStorage.setItem(key, JSON.stringify(saved));
      }
    } catch (e) { console.warn('保存失败', e); }
    // 不再更新 4.html 右侧预览，专注于保存到 5.html 图片库
    safeNotify40('已保存到图片库（5.html 可见）');
  }

  function openImageModal40Delegate(url) {
    if (typeof window.openImageModal === 'function') return window.openImageModal(url, '生成图片预览');
    // 简易预览回退：直接新开窗口
    window.open(url, '_blank');
  }

  function handleSendMessage40(chatInput) {
    try {
      const text = chatInput && chatInput.value ? chatInput.value.trim() : '';
      if (!text) return;
      if (typeof window.addUserMessage === 'function') { window.addUserMessage(text); }
      else { addBotMessageSafe40(`用户：${text}`); }
      chatInput.value = '';
    } catch (e) { console.warn('发送消息失败', e); }
  }

  function safeNotify40(msg) {
    if (typeof window.showNotification === 'function') {
      window.showNotification(msg);
    } else {
      console.log('[通知]', msg);
    }
  }

  function addBotMessageSafe40(message) {
    if (typeof window.addBotMessage === 'function') return window.addBotMessage(message);
    const box = document.getElementById('chatMessages');
    if (!box) return;
    const wrap = document.createElement('div'); wrap.className = 'message bot-message';
    const avatar = document.createElement('div'); avatar.className = 'message-avatar';
    const bot = document.createElement('div'); bot.className = 'bot-avatar'; avatar.appendChild(bot);
    const content = document.createElement('div'); content.className = 'message-content';
    const header = document.createElement('div'); header.className = 'message-header'; header.textContent = 'CT AI Bot';
    const text = document.createElement('div'); text.className = 'message-text'; text.textContent = message;
    content.appendChild(header); content.appendChild(text);
    wrap.appendChild(avatar); wrap.appendChild(content);
    box.appendChild(wrap);
  }
})();
