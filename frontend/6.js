(function() {
  const state = {
    sessionId: null
  };
  // 统一后端 API 基地址（由 config.js 提供，可被 window.API_BASE_URL 覆盖）
  const API_BASE_URL = (window.API_BASE_URL || 'http://localhost:3000/api');

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    try {
      if (typeof window.initializeApp === 'function') {
        await window.initializeApp();
      }
      state.sessionId = (typeof window.getOrCreateSessionId === 'function')
        ? await window.getOrCreateSessionId()
        : (localStorage.getItem('sessionId') || null);
    } catch (e) {}
    bindUI();
    // 移除自动加载最终选择预览：不再自动设置图片与地址
    // 聚合前序页面内容：保留其他字段，但不填充 desc，不进行 AI 润色
    try { await prefillFromLocalWithoutDesc(); } catch (e) { /* ignore populate errors */ }
    // 在润色与默认填充后，加载用户已保存的快照覆盖（保留用户编辑）
    try { loadSavedFieldsSnapshot(); } catch (e) {}
    // 绑定自动保存：输入或失焦时写入本地快照与会话
    try { bindAutosave(); } catch (e) {}
  }

  function bindUI() {
    qs('#btnGenerate')?.addEventListener('click', onGenerate);
    qs('#btnSummarize')?.addEventListener('click', onSummarize);
    qs('#btnExport')?.addEventListener('click', onExport);
    qs('#btnPrev')?.addEventListener('click', () => { location.href = '5.html'; });
    qs('#btnSave')?.addEventListener('click', () => { try { saveCurrentFieldsSnapshot(); toast('已保存内容'); } catch (e) { toast('保存失败'); } });

    // 激活步骤的脉冲高亮（3次）
    const activeStep = document.querySelector('.progress-step.active');
    if (activeStep) {
      activeStep.classList.add('pulse');
      setTimeout(() => activeStep.classList.remove('pulse'), 3600);
    }
  }

  function loadFinalSelection() {
    const sid = state.sessionId || 'default';
    const key = `critithink_final_${sid}`;
    let data = null;
    try { data = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { data = null; }
    updateFinalPreviewUI(data);
  }

  async function prefillFromLocalWithoutDesc() {
    const sid = state.sessionId || 'default';
    let session = null;
    try { session = JSON.parse(localStorage.getItem('critithink_session') || 'null'); } catch (e) { session = null; }
    const empathy = session?.empathyData || {};
    const raw = {
      name: (localStorage.getItem('critithink_product_name') || session?.productName || ''),
      shape: (session?.productForm || ''),
      features: (session?.productFunction || ''),
      age: (empathy.age || ''),
      gender: (empathy.gender || ''),
      education: (empathy.education || ''),
      region: (empathy.location || ''),
      frequency: (empathy.usageFrequency || ''),
      scenes: (empathy.usageScenario || ''),
      operations: (empathy.coreOperation || ''),
      budget: (empathy.budget || ''),
      channels: (empathy.infoChannel || ''),
      infoTypes: (empathy.infoType || ''),
      needs: (empathy.coreNeeds || ''),
      pains: (empathy.painPoints || ''),
      cognition: (empathy.cognition || ''),
      preferences: (empathy.preference || ''),
      // 不自动填充作品描述（desc），由用户自行编写
      desc: ''
    };

    // 先直接填充原始内容，保障可见性
    setVal('#productName', raw.name);
    setVal('#productShape', raw.shape);
    setVal('#productFeatures', raw.features);
    setVal('#age', raw.age);
    setVal('#gender', raw.gender);
    setVal('#education', raw.education);
    setVal('#region', raw.region);
    setVal('#frequency', raw.frequency);
    setVal('#scenes', raw.scenes);
    setVal('#operations', raw.operations);
    setVal('#budget', raw.budget);
    setVal('#channels', raw.channels);
    setVal('#infoTypes', raw.infoTypes);
    setVal('#coreNeeds', raw.needs);
    setVal('#pains', raw.pains);
    setVal('#cognition', raw.cognition);
    setVal('#preferences', raw.preferences);
    // 不填充 desc，保持为空

    // 写入聚合字段快照
    try { localStorage.setItem(`critithink_report_fields_${sid}`, JSON.stringify({ raw })); } catch (e) {}

    // 不进行 AI 润色与回填，避免产生预制内容
  }

  function updateFinalPreviewUI(final) {
    const urlInput = qs('#finalPreviewUrl');
    const img = qs('#finalPreviewImg');
    const url = final?.url || '';
    if (urlInput) urlInput.value = url || '尚未选择图片';
    if (img) {
      if (url) { img.src = url; img.style.display = 'block'; }
      else { img.src = ''; img.style.display = 'none'; }
    }
  }

  async function onGenerate() {
    const payload = collectForm();
    const instruction = buildInstruction(payload);
    const btn = qs('#btnGenerate');
    const preview = qs('#reportPreview');
    try {
      if (btn) { btn.classList.add('is-loading'); btn.disabled = true; }
      let text = '';
      if (typeof window.callChatModel === 'function') {
        text = await window.callChatModel(instruction, { stepContext: 'report' });
      } else {
        const res = await fetch(`${API_BASE_URL}/chat/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: state.sessionId, message: instruction, stepContext: 'report' }),
          credentials: 'include'
        });
        if (!res.ok) throw new Error(`生成报告失败: ${res.status}`);
        const data = await res.json();
        text = data?.botMessage?.content || '';
      }
      updatePreview(text || '（报告生成为空）');
      if (preview) { preview.classList.add('flash'); setTimeout(() => preview.classList.remove('flash'), 900); }
    } catch (err) {
      const sid = state.sessionId || 'default';
      let finalUrl = '';
      try { finalUrl = (JSON.parse(localStorage.getItem(`critithink_final_${sid}`) || 'null')?.url || ''); } catch (e) {}
      const fallback = [
        '生成失败，请稍后重试。',
        '占位报告：',
        '基于您填写的产品与用户画像，建议突出女性化设计元素与便携智能功能，匹配社交打卡与通勤衔接场景。',
        payload.desc ? `当前提示词参考：${payload.desc}` : '',
        finalUrl ? `最终选择图片（引用）：${finalUrl}` : ''
      ].filter(Boolean).join('\\n');
      updatePreview(fallback);
    }
      finally {
      if (btn) { btn.classList.remove('is-loading'); btn.disabled = false; }
    }
  }

  async function onSummarize() {
    const btn = qs('#btnSummarize');
    const preview = qs('#reportPreview');
    const currentText = getReportPlainText();
    const payload = collectForm();
    const instruction = buildSummaryInstruction(payload, currentText);
    try {
      if (btn) { btn.classList.add('is-loading'); btn.disabled = true; }
      let text = '';
      if (typeof window.callChatModel === 'function') {
        text = await window.callChatModel(instruction, { stepContext: 'summary' });
      } else {
        const res = await fetch(`${API_BASE_URL}/chat/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: state.sessionId, message: instruction, stepContext: 'summary' }),
          credentials: 'include'
        });
        if (!res.ok) throw new Error(`生成总结失败: ${res.status}`);
        const data = await res.json();
        text = data?.botMessage?.content || '';
      }
      updatePreview(text || '（总结为空）');
      if (preview) { preview.classList.add('flash'); setTimeout(() => preview.classList.remove('flash'), 900); }
    } catch (err) {
      updatePreview('生成总结失败，请稍后重试。\n占位总结：围绕女性化设计与智能便携，概述目标人群、核心需求与场景，并给出简洁的价值主张。');
    } finally {
      if (btn) { btn.classList.remove('is-loading'); btn.disabled = false; }
    }
  }

  function onExport() {
    const el = qs('#reportPreview');
    const html = el?.innerHTML || '';
    if (!html.trim()) { toast('暂无报告内容'); return; }
    // 附带最终选择图片（若存在）
    const sid = state.sessionId || 'default';
    const final = (() => { try { return JSON.parse(localStorage.getItem(`critithink_final_${sid}`) || 'null'); } catch (e) { return null; } })();
    const extra = final?.url ? (`<h3>最终选择图片</h3><img src="${final.url}" style="max-width:100%;margin:8px 0;" />`) : '';
    const docHtml = buildWordHtml(extra + html);
    const blob = new Blob([docHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `critithink_report_${Date.now()}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('已导出 Word 报告');
  }

  function collectForm() {
    return {
      name: val('#productName'),
      shape: val('#productShape'),
      features: val('#productFeatures'),
      age: val('#age'),
      frequency: val('#frequency'),
      budget: val('#budget'),
      channels: val('#channels'),
      needs: val('#coreNeeds'),
      cognition: val('#cognition'),
      preferences: val('#preferences'),
      pains: val('#pains'),
      infoTypes: val('#infoTypes'),
      scenes: val('#scenes'),
      operations: val('#operations'),
      education: val('#education'),
      gender: val('#gender'),
      region: val('#region'),
      desc: val('#desc')
    };
  }

  function buildInstruction(p) {
    const sid = state.sessionId || 'default';
    let finalUrl = '';
    try {
      const final = JSON.parse(localStorage.getItem(`critithink_final_${sid}`) || 'null');
      finalUrl = final?.url || '';
    } catch (e) {}
    return (
      `请基于以下产品与用户画像信息，结合当前提示词与最终选择图片，生成结构化中文报告（包含：产品基本信息、目标用户画像、用户行为与认知、消费偏好、媒介习惯），避免过长段落，适当使用条目：\n` +
      `产品名称：${p.name}\n产品形态：${p.shape}\n产品功能：${p.features}\n` +
      `当前提示词（作品描述）：${p.desc}\n` +
      (finalUrl ? `最终选择图片URL：${finalUrl}\n` : `最终选择图片：未选择\n`) +
      `目标用户画像：年龄=${p.age}；性别=${p.gender}；学历=${p.education}；地域=${p.region}\n` +
      `使用频率：${p.frequency}\n场景：${p.scenes}\n核心操作：${p.operations}\n` +
      `核心需求：${p.needs}\n认知观念：${p.cognition}\n偏好倾向：${p.preferences}\n现存痛点：${p.pains}\n` +
      `消费预算：${p.budget}\n获取信息渠道：${p.channels}\n关注信息类型：${p.infoTypes}\n` +
      `输出格式：以标题与分点呈现，语言自然、简洁，兼顾女性化设计与智能便携的产品定位；图片仅作为展示引用，不要求进行图像内容分析。`
    );
  }

  function buildSummaryInstruction(p, currentText) {
    const base = (
      `请对以下模块内容进行中文总结，生成可编辑的简洁摘要，突出关键点，长度约150-300字，必要时使用分点：\n` +
      (currentText?.trim() ? `【原报告内容】\n${currentText.trim()}\n` : '') +
      `【结构化要素（供参考）】\n` +
      `产品名称：${p.name}；形态：${p.shape}；功能：${p.features}；\n` +
      `用户画像：年龄=${p.age}；性别=${p.gender}；学历=${p.education}；地域=${p.region}；\n` +
      `频率：${p.frequency}；场景：${p.scenes}；核心操作：${p.operations}；\n` +
      `核心需求：${p.needs}；认知：${p.cognition}；偏好：${p.preferences}；痛点：${p.pains}；\n` +
      `预算：${p.budget}；渠道：${p.channels}；信息类型：${p.infoTypes}。\n` +
      `输出：精炼总结，语言自然、可直接编辑，避免冗长。`
    );
    return base;
  }

  function updatePreview(text) {
    const el = qs('#reportPreview');
    if (!el) return;
    el.innerHTML = formatReportHtml(text || '');
  }

  function formatReportHtml(text) {
    const esc = (s) => s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const lines = String(text).split(/\r?\n/);
    let html = '';
    let inList = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        if (inList) { html += '</ul>'; inList = false; }
        continue;
      }
      if (/^[-•·]/.test(line)) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += `<li>${esc(line.replace(/^[-•·]\s*/, ''))}</li>`;
      } else {
        if (inList) { html += '</ul>'; inList = false; }
        html += `<p>${esc(line)}</p>`;
      }
    }
    if (inList) html += '</ul>';
    return `<div class="doc">${html}</div>`;
  }

  function buildWordHtml(inner) {
    const safe = inner || '';
    return (
      `<!DOCTYPE html>\n` +
      `<html xmlns:o="urn:schemas-microsoft-com:office:office" ` +
      `xmlns:w="urn:schemas-microsoft-com:office:word" ` +
      `xmlns="http://www.w3.org/TR/REC-html40">\n` +
      `<head>\n<meta charset="utf-8">\n<title>CritiThink Report</title>\n` +
      `<style>\n` +
      `body{font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial;` +
      `font-size:14px;line-height:1.7;color:#111;margin:24px;}\n` +
      `.doc p{margin:0 0 10px;}\n.doc ul{margin:0 0 10px;padding-left:18px;}\n` +
      `.doc li{margin:4px 0;}\n` +
      `@page{size:auto;margin:20mm;}\n` +
      `</style>\n</head>\n<body>\n<div class="doc">\n` +
      safe +
      `\n</div>\n</body>\n</html>`
    );
  }

  function qs(sel) { return document.querySelector(sel); }
  function val(sel) { return (qs(sel)?.value || '').trim(); }
  function toast(msg) { console.log('[Toast]', msg); }
  function getReportPlainText() {
    const el = qs('#reportPreview');
    if (!el) return '';
    const text = (el.innerText || el.textContent || '').trim();
    return text;
  }

  function setVal(sel, v) { const el = qs(sel); if (el) el.value = (v || ''); }

  // —— 保存与加载快照 ——
  function fieldIds() {
    return ['#productName','#productShape','#productFeatures','#age','#gender','#education','#region','#frequency','#scenes','#operations','#budget','#channels','#infoTypes','#coreNeeds','#pains','#cognition','#preferences','#desc'];
  }

  function loadSavedFieldsSnapshot() {
    const sid = state.sessionId || 'default';
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem(`critithink_report_fields_${sid}`) || 'null'); } catch (e) { snap = null; }
    const raw = snap?.polished || snap?.raw; // 优先加载润色后的，其次原始
    if (!raw) return;
    setVal('#productName', raw.name);
    setVal('#productShape', raw.shape);
    setVal('#productFeatures', raw.features);
    setVal('#age', raw.age);
    setVal('#gender', raw.gender);
    setVal('#education', raw.education);
    setVal('#region', raw.region);
    setVal('#frequency', raw.frequency);
    setVal('#scenes', raw.scenes);
    setVal('#operations', raw.operations);
    setVal('#budget', raw.budget);
    setVal('#channels', raw.channels);
    setVal('#infoTypes', raw.infoTypes);
    setVal('#coreNeeds', raw.needs);
    setVal('#pains', raw.pains);
    setVal('#cognition', raw.cognition);
    setVal('#preferences', raw.preferences);
    setVal('#desc', raw.desc);
  }

  function bindAutosave() {
    const ids = fieldIds();
    ids.forEach(sel => {
      const el = qs(sel);
      if (!el) return;
      const handler = () => { try { saveCurrentFieldsSnapshot(); } catch (e) {} };
      el.addEventListener('input', handler);
      el.addEventListener('blur', handler);
    });
  }

  function saveCurrentFieldsSnapshot() {
    const sid = state.sessionId || 'default';
    const raw = collectForm();
    try { localStorage.setItem(`critithink_report_fields_${sid}`, JSON.stringify({ raw, ts: Date.now() })); } catch (e) {}
    // 同步部分字段到通用键，保障跨页读取
    try { localStorage.setItem('critithink_product_name', raw.name || ''); } catch (e) {}
    try { localStorage.setItem('critithink_latest_prompt', raw.desc || ''); } catch (e) {}
    // 回写到会话：产品信息与同理心画像
    try {
      const sessRaw = localStorage.getItem('critithink_session');
      if (sessRaw) {
        const session = JSON.parse(sessRaw) || {};
        session.productName = raw.name || session.productName || '';
        session.productForm = raw.shape || session.productForm || '';
        session.productFunction = raw.features || session.productFunction || '';
        const ed = session.empathyData || {};
        const nextEd = {
          ...ed,
          age: raw.age || ed.age || '',
          gender: raw.gender || ed.gender || '',
          education: raw.education || ed.education || '',
          location: raw.region || ed.location || '',
          usageFrequency: raw.frequency || ed.usageFrequency || '',
          usageScenario: raw.scenes || ed.usageScenario || '',
          coreOperation: raw.operations || ed.coreOperation || '',
          budget: raw.budget || ed.budget || '',
          infoChannel: raw.channels || ed.infoChannel || '',
          infoType: raw.infoTypes || ed.infoType || '',
          coreNeeds: raw.needs || ed.coreNeeds || '',
          painPoints: raw.pains || ed.painPoints || '',
          cognition: raw.cognition || ed.cognition || '',
          preference: raw.preferences || ed.preference || ''
        };
        session.empathyData = nextEd;
        localStorage.setItem('critithink_session', JSON.stringify(session));
      }
    } catch (e) {}
  }

  async function polishFieldsViaAI(raw) {
    const instruction = (
      '请对下列字段的短语进行简洁润色，保持原意，不新增信息。' +
      '请输出 JSON 对象，键与输入完全一致。' +
      '例如：{"name":"优化后","shape":"优化后"}。' +
      '待润色字段如下：\n' +
      JSON.stringify(raw, null, 2)
    );
    if (typeof window.callChatModel === 'function') {
      const text = await window.callChatModel(instruction, { stepContext: 'polish_fields' });
      return safeJsonParse(text);
    } else {
      const res = await fetch(`${API_BASE_URL}/chat/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: state.sessionId, message: instruction, stepContext: 'polish_fields' }),
        credentials: 'include'
      });
      if (!res.ok) throw new Error('模型调用失败');
      const data = await res.json();
      const text = data?.botMessage?.content || '';
      return safeJsonParse(text);
    }
  }

  function safeJsonParse(text) {
    try { return JSON.parse(text); }
    catch (e) {
      const m = String(text).match(/\{[\s\S]*\}/);
      if (m) { try { return JSON.parse(m[0]); } catch (e2) {} }
      return null;
    }
  }
})();
