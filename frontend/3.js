// 第三页（实践）专用JavaScript逻辑

document.addEventListener('DOMContentLoaded', function() {
    initializeExperimentPage();
    bindExperimentEvents();
    // 自适应初始化
    setupResponsiveMode();
    // 监听窗口尺寸变化，轻量调整滚动与布局细节
    const handler = (typeof debounce === 'function') ? debounce(setupResponsiveMode, 200) : setupResponsiveMode;
    window.addEventListener('resize', handler, { passive: true });
});

// 统一将提示词规范化为“单段落”，移除分点分条与换行
function normalizeToParagraph(text) {
    try {
        if (!text) return '';
        const lines = String(text)
            .split(/\r?\n/)
            .map(s => s.trim())
            .filter(Boolean)
            .map(s => s
                .replace(/^[\-\*\•\·]\s+/, '')
                .replace(/^\d+\s*[\.、:]\s+/, '')
                .replace(/^[一二三四五六七八九十]+\s*[、\.]\s+/, '')
            );
        const joined = lines.join(' ');
        return joined.replace(/\s{2,}/g, ' ').trim();
    } catch (e) {
        return (typeof text === 'string') ? text.replace(/\s+/g, ' ').trim() : '';
    }
}
function initializeExperimentPage() {
    // 标记当前步骤
    try { currentStep = 'practice'; } catch (e) {}

    // 尝试加载聊天历史（复用 1.js 的函数）
    try { if (typeof loadChatHistory === 'function') loadChatHistory(); } catch (e) {}

    // 加载图片历史到右侧预览
    loadImageHistory();

    // 读取上一页生成的提示词并显示在当前页面
    try {
        const saved = localStorage.getItem('critithink_latest_prompt');
        const el = document.getElementById('promptDisplay');
        if (saved && el) {
            el.textContent = normalizeToParagraph(saved);
        }
    } catch (e) {}

    // 覆盖全局的图片展示函数，使生成结果进入右侧历史
    try {
        window.displayGeneratedImages = function(images, prompt) {
            if (!Array.isArray(images) || images.length === 0) return;
            // 优先解析为后端本地可访问路径，兼容字符串/对象
            let urls;
            if (typeof resolveImageUrl === 'function') {
                urls = images.map(item => {
                    if (typeof item === 'string') return item;
                    return resolveImageUrl(item);
                }).filter(Boolean);
            } else {
                urls = images.map(item => {
                    if (typeof item === 'string') return item;
                    // 兼容后端返回的不同字段：absoluteUrl、imageUrl、image_url、url
                    return (item && (item.absoluteUrl || item.imageUrl || item.image_url || item.url)) || '';
                }).filter(Boolean);
            }
            if (urls.length === 0) return;
            saveImagesToHistory(urls, prompt);
            renderImageHistory();
            safeNotify('已更新右侧图片预览历史', 'success');
        };
    } catch (e) {}
}

function bindExperimentEvents() {
    // 聊天输入与发送
    const sendBtn = document.getElementById('sendBtn');
    const extraBtn = document.getElementById('extraBtn');
    const chatInput = document.getElementById('chatInput');
    // 让🎨按钮触发文生图；使用捕获阶段阻止1.js中对sendBtn的默认发送行为
    if (sendBtn) sendBtn.addEventListener('click', handleGenerateImageFromInput, true);
    // 让旁边“发送”按钮执行发送消息（捕获阶段，阻止其他监听干扰）
    if (extraBtn) {
        extraBtn.addEventListener('click', function(e) {
            try {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
            } catch (err) {}
            safeSendMessage();
        }, true);
    }
    // 回车仍发送消息
    if (chatInput) chatInput.addEventListener('keypress', function(e) { if (e.key === 'Enter') safeSendMessage(); });

    // 快捷操作
    document.querySelectorAll('.quick-btn').forEach(btn => {
        btn.addEventListener('click', function() { handleExperimentQuickAction(this.textContent); });
    });

    // 提示词相关按钮
    const regenBtn = document.getElementById('regeneratePromptBtn');
    const refineBtn = document.getElementById('refinePromptBtn');
    const copyBtn = document.getElementById('copyPromptBtn');
    if (regenBtn) regenBtn.addEventListener('click', regeneratePrompt);
    if (refineBtn) refineBtn.addEventListener('click', refinePrompt);
    if (copyBtn) copyBtn.addEventListener('click', copyPromptToClipboard);

    // 生成图片按钮（复用 1.js 的 generateImage）
    const generateImageBtn = document.getElementById('generateImage');
    if (generateImageBtn) {
        generateImageBtn.addEventListener('click', function() {
            const input = document.getElementById('chatInput');
            const msg = input && input.value.trim() ? input.value.trim() : '';
            const prompt = msg || document.getElementById('promptDisplay')?.textContent.trim();
            if (!prompt) {
                safeNotify('请输入图片描述或生成提示词', 'info');
                return;
            }
            if (msg) {
                addUserMessageSafe(msg);
                input.value = '';
            }
            if (typeof isOfflineMode !== 'undefined' && isOfflineMode) {
                // 离线模式：生成占位图
                generateOfflineImages(prompt);
            } else if (typeof generateImage === 'function') {
                generateImage(prompt);
            } else {
                // 没有全局生成函数时也走离线占位
                generateOfflineImages(prompt);
            }
        });
    }

    // 右侧预览区：根据当前提示词生成图片
    const generateImageFromPromptBtn = document.getElementById('generateImageFromPromptBtn');
    if (generateImageFromPromptBtn) {
        generateImageFromPromptBtn.addEventListener('click', function() {
            const promptEl = document.getElementById('promptDisplay');
            const prompt = promptEl && promptEl.textContent ? promptEl.textContent.trim() : '';
            if (!prompt) {
                safeNotify('当前提示词为空，请先生成或输入', 'info');
                return;
            }
            if (typeof isOfflineMode !== 'undefined' && isOfflineMode) {
                generateOfflineImages(prompt);
            } else if (typeof generateImage === 'function') {
                generateImage(prompt);
            } else {
                generateOfflineImages(prompt);
            }
        });
    }

    // 清空历史
    const clearBtn = document.getElementById('clearHistoryBtn');
    if (clearBtn) {
        clearBtn.addEventListener('click', function() {
            localStorage.removeItem('critithink_images_history');
            renderImageHistory();
            safeNotify('已清空历史图片', 'info');
        });
    }

    // 快捷键：按下 'a' 在右侧生成“下一页”按钮
    window.addEventListener('keydown', function(e) {
        // 避免在输入框里触发
        const active = document.activeElement;
        const inInput = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
        if (inInput) return;
        if (e.key === 'a' || e.key === 'A') {
            createNextPageButtonOnRight();
        }
    });

    // 移除自动生成逻辑：提示词仅由用户手写或手动触发操作
    // （不再根据聊天内容自动更新提示词）
}

// 从输入框或提示词盒子生成图片（🎨按钮）
function handleGenerateImageFromInput(e) {
    if (e) {
        // 阻止1.js中对sendBtn的点击监听（发送消息）
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
    }
    const input = document.getElementById('chatInput');
    const msg = input && input.value.trim() ? input.value.trim() : '';
    const prompt = msg || document.getElementById('promptDisplay')?.textContent.trim();
    if (!prompt) {
        safeNotify('请输入图片描述或生成提示词', 'info');
        return;
    }
    if (msg) {
        addUserMessageSafe(msg);
        input.value = '';
    }
    if (typeof isOfflineMode !== 'undefined' && isOfflineMode) {
        generateOfflineImages(prompt);
    } else if (typeof generateImage === 'function') {
        generateImage(prompt);
    } else {
        generateOfflineImages(prompt);
    }
}

function safeSendMessage() {
    if (typeof sendMessage === 'function') {
        sendMessage();
    } else {
        const input = document.getElementById('chatInput');
        const msg = input ? input.value.trim() : '';
        if (!msg) return;
        addUserMessageSafe(msg);
        const reply = getOfflineExperimentResponse(msg);
        addBotMessageSafe(reply);
        input.value = '';
    }
}

function addUserMessageSafe(message) {
    if (typeof addUserMessage === 'function') return addUserMessage(message);
    const wrap = document.getElementById('chatMessages');
    if (!wrap) return;
    const item = document.createElement('div');
    item.className = 'message user-message';
    item.innerHTML = `<div class="message-content"><div class="message-text"></div></div><div class="message-avatar"><img src="assets/1.svg" alt="用户头像" class="user-avatar-small"></div>`;
    item.querySelector('.message-text').textContent = message;
    wrap.appendChild(item);
}

function addBotMessageSafe(message) {
    if (typeof addBotMessage === 'function') return addBotMessage(message);
    const wrap = document.getElementById('chatMessages');
    if (!wrap) return;
    const item = document.createElement('div');
    item.className = 'message bot-message';
    item.innerHTML = `<div class="message-avatar"><div class="bot-avatar"></div></div><div class="message-content"><div class="message-text"></div></div>`;
    item.querySelector('.message-text').textContent = message;
    wrap.appendChild(item);
}

function safeNotify(message, type) {
    if (typeof showNotification === 'function') {
        showNotification(message, type || 'info');
    } else {
        console.log(`[${type||'info'}] ${message}`);
    }
}

// 快捷操作占位
function handleExperimentQuickAction(action) {
    const mapping = {
        '重新生成提示词': regeneratePrompt,
        '再次生成提示词': refinePrompt,
        '生成图片': function() { document.getElementById('generateImage')?.click(); }
    };
    if (mapping[action]) mapping[action]();
}

// 离线兜底回复
function getOfflineExperimentResponse(message) {
    const tips = [
        '在实践阶段，我们可以先生成多版草图进行对比。',
        '请明确主色调与关键装饰元素。',
        '建议加入“便携、智能、精致”三类细节以提升完成度。'
    ];
    return tips[Math.floor(Math.random() * tips.length)] + '（当前为离线模式，功能有限）';
}

// 会话保障：确保有 sessionId 可用
async function ensureSessionId() {
    try {
        if (typeof userSession !== 'undefined' && userSession && userSession.id) return userSession.id;
        if (typeof getOrCreateSessionId === 'function') {
            const sid = await getOrCreateSessionId();
            if (sid) return sid;
        }
        if (typeof createUserSession === 'function') {
            const s = await createUserSession();
            const sid = (s && s.id) || (typeof userSession !== 'undefined' && userSession && userSession.id);
            if (sid) return sid;
        }
    } catch (e) {}
    return (typeof userSession !== 'undefined' && userSession && userSession.id) ? userSession.id : null;
}

// 提示词生成（在线优先，失败兜底本地）
async function regeneratePrompt() {
    const promptEl = document.getElementById('promptDisplay');
    const basePrompt = '';

    try {
        const sid = await ensureSessionId();
        if (!sid) throw new Error('会话未初始化');
        const us = (userSession||{});
        const userPrefs = {
            productName: us.productName || '',
            productForm: us.productForm || '',
            productFunction: us.productFunction || '',
            targetAudience: us.targetAudience || '',
            behavioralCharacteristics: us.behavioralCharacteristics || '',
            consumptionBehavior: us.consumptionBehavior || '',
            mediaHabits: us.mediaHabits || '',
            painPoints: us.painPoints || '',
            cognitivePreferences: us.cognitivePreferences || ''
        };
        const instruction = `请严格结合前面用户在画像与对话中提出的要求，生成用于初始草图或概念图的中文提示词（不超过200字）。输出为一个连续段落，禁止使用项目符号、编号或分条。避免与用户偏好冲突，突出关键需求与限制。\n` +
            `用户画像与偏好: ${JSON.stringify(userPrefs)}`;
        const resp = await fetch(`${API_BASE_URL}/chat/message`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: sid, message: instruction, stepContext: 'practice' })
        });
        if (!resp.ok) throw new Error('网络异常');
        const data = await resp.json();
        const text = (data && data.botMessage && data.botMessage.content) ? data.botMessage.content : '';
        if (promptEl && text) promptEl.textContent = normalizeToParagraph(text);
        addBotMessageSafe('提示词已更新，试试生成图片查看效果。');
    } catch (err) {
        // 不再使用本地默认提示词；提示用户手写或稍后再试
        safeNotify('后端不可用或网络异常，请手写提示词或稍后再试', 'warning');
        addBotMessageSafe('后端不可用，当前不提供默认提示词，请在右侧手写。');
    }
}

async function refinePrompt() {
    const promptEl = document.getElementById('promptDisplay');
    const basePrompt = '';

    try {
        const sid = await ensureSessionId();
        if (!sid) throw new Error('会话未初始化');
        const currentText = promptEl && promptEl.textContent ? promptEl.textContent.trim() : '';
        const us = (userSession||{});
        const userPrefs = {
            productName: us.productName || '',
            productForm: us.productForm || '',
            productFunction: us.productFunction || '',
            targetAudience: us.targetAudience || '',
            behavioralCharacteristics: us.behavioralCharacteristics || '',
            consumptionBehavior: us.consumptionBehavior || '',
            mediaHabits: us.mediaHabits || '',
            painPoints: us.painPoints || '',
            cognitivePreferences: us.cognitivePreferences || ''
        };
        const instruction = `在“实践”阶段，请基于当前提示词进行二次细化，严格结合前面用户画像与偏好中的关键要求与限制，完善细节并提高可执行性。目标：初始草图或概念图。输出为一个连续段落，禁止使用项目符号、编号或分条。不超过200字。若当前提示词为空则直接生成。\n` +
            `当前提示词: ${currentText}\n用户画像与偏好: ${JSON.stringify(userPrefs)}`;
        const resp = await fetch(`${API_BASE_URL}/chat/message`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: sid, message: instruction, stepContext: 'practice' })
        });
        if (!resp.ok) throw new Error('网络异常');
        const data = await resp.json();
        const text = (data && data.botMessage && data.botMessage.content) ? data.botMessage.content : '';
        if (promptEl && text) promptEl.textContent = normalizeToParagraph(text);
        addBotMessageSafe('提示词已二次优化，可以继续生成图片。');
    } catch (err) {
        // 不再使用本地默认提示词；提示用户手写或稍后再试
        safeNotify('后端不可用或网络异常，请手写提示词或稍后再试', 'warning');
        addBotMessageSafe('后端不可用，当前不提供默认提示词，请在右侧手写。');
    }
}

function buildLocalExperimentPrompt(refine) {
    // 移除本地默认提示词生成，返回空字符串
    return '';
}

// 收集聊天对话文本（最近若干条），用于生成提示词
function collectChatTranscript(limit = 20) {
    const wrap = document.getElementById('chatMessages');
    if (!wrap) return [];
    const items = Array.from(wrap.querySelectorAll('.message'));
    const recent = items.slice(-limit);
    return recent.map(el => {
        const role = el.classList.contains('user-message') ? 'user' : (el.classList.contains('bot-message') ? 'assistant' : 'unknown');
        const text = el.querySelector('.message-text')?.textContent?.trim() || '';
        return { role, text };
    }).filter(m => m.text);
}

// 根据聊天记录向后端请求生成“单段落、用于初始草图/概念图”的提示词
async function updatePromptFromChat() {
    const promptEl = document.getElementById('promptDisplay');
    const transcript = collectChatTranscript(30);
    // 不再根据聊天记录自动生成提示词
    return;

    // 构造指令：交代输出格式与目标
    const instruction = `请阅读以下用户与AI的对话摘要，生成用于初始草图或概念图的中文提示词，输出为一个连续段落，禁止使用项目符号、编号或分条，不超过200字。\n` +
        `对话摘要: ${JSON.stringify(transcript)}`;

    // 保持为空或用户手写内容
}

// 绑定DOM观察与防抖，实时更新提示词
function setupPromptAutoUpdate() {
    const wrap = document.getElementById('chatMessages');
    // 不再监听聊天记录变化更新提示词
    return;
}

async function copyPromptToClipboard() {
    const el = document.getElementById('promptDisplay');
    if (!el) return;
    try {
        await navigator.clipboard.writeText(el.textContent || '');
        safeNotify('提示词已复制', 'success');
    } catch (e) {
        safeNotify('复制失败，请手动选择复制', 'error');
    }
}

// ======================
// 图片历史预览管理
// ======================

function getHistoryStore() {
    let store = [];
    try {
        const raw = localStorage.getItem('critithink_images_history');
        if (raw) store = JSON.parse(raw) || [];
    } catch (e) {}
    return store;
}

function saveImagesToHistory(images, prompt) {
    const store = getHistoryStore();
    const ts = Date.now();
    const items = images.map((u) => ({ url: u, prompt: prompt || '', ts }));
    const next = store.concat(items);
    try { localStorage.setItem('critithink_images_history', JSON.stringify(next)); } catch (e) {}
}

function loadImageHistory() {
    renderImageHistory();
}

function renderImageHistory() {
    const gallery = document.getElementById('imageGallery');
    if (!gallery) return;
    const store = getHistoryStore();
    gallery.innerHTML = '';
    if (store.length === 0) {
        const empty = document.createElement('div');
        empty.style.color = '#666';
        empty.style.fontSize = '14px';
        empty.textContent = '暂无历史图片，左侧对话生成后将展示在这里。';
        gallery.appendChild(empty);
        return;
    }
    // 最近的在前
    const sorted = store.slice().sort((a,b) => b.ts - a.ts);
    sorted.forEach(item => {
        const card = document.createElement('div');
        card.className = 'item';
        // 包裹图片以便右上角浮层按钮定位
        const content = document.createElement('div');
        content.className = 'image-content';
        const img = document.createElement('img');
        img.src = item.url;
        img.alt = '生成图片预览';
        img.addEventListener('click', function() {
            if (typeof openImageModal === 'function') {
                openImageModal(item.url);
            } else {
                window.open(item.url, '_blank');
            }
        });
        // 右上角操作按钮（下载/保存）
        const actions = document.createElement('div');
        actions.className = 'image-actions';
        const downloadBtn = document.createElement('button');
        downloadBtn.className = 'image-action-btn download-btn';
        downloadBtn.title = '下载';
        downloadBtn.textContent = '下载';
        downloadBtn.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            if (typeof window.downloadImage === 'function') {
                window.downloadImage(item.url);
            } else {
                // 回退：直接打开原图链接
                window.open(item.url, '_blank');
            }
        });
        const saveBtn = document.createElement('button');
        saveBtn.className = 'image-action-btn save-btn';
        saveBtn.title = '选择';
        saveBtn.textContent = '选择';
        saveBtn.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            // 将该图片设为 4.html 的参考预览图，并写入 5.html 图片库（selectImage 内含保存逻辑）
            if (typeof window.selectImage === 'function') {
                window.selectImage(item.url);
            } else {
                try { localStorage.setItem('selectedReferenceImageUrl', item.url); } catch (err) { console.warn('写入参考图失败', err); }
                // 兜底保存到本地图片库
                try {
                    const session = JSON.parse(localStorage.getItem('critithink_session') || '{}');
                    const sid = session && session.id ? session.id : 'default';
                    const key = `critithink_saved_${sid}`;
                    const existing = JSON.parse(localStorage.getItem(key) || '[]');
                    if (!existing.some(it => it && it.url === item.url)) {
                        existing.push({ url: item.url, ts: Date.now() });
                        localStorage.setItem(key, JSON.stringify(existing));
                    }
                } catch (e) { /* ignore */ }
            }
            // 反馈提示（不跳转），用户进入 4.html/5.html 将自动显示在预览区/图片库
            if (typeof window.showNotification === 'function') {
                window.showNotification('已选择，5.html 图片库可见');
            } else {
                console.log('已选择，5.html 图片库可见');
            }
        });
        actions.appendChild(downloadBtn);
        actions.appendChild(saveBtn);
        content.appendChild(actions);
        content.appendChild(img);
        const cap = document.createElement('div');
        cap.className = 'caption';
        const date = new Date(item.ts);
        const timeStr = `${date.getMonth()+1}/${date.getDate()} ${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`;
        cap.textContent = item.prompt ? `${timeStr} · ${truncateText(item.prompt, 22)}` : `${timeStr}`;
        card.appendChild(content);
        card.appendChild(cap);
        gallery.appendChild(card);
    });
}

function truncateText(text, len) {
    if (!text) return '';
    return text.length > len ? text.slice(0, len) + '…' : text;
}

// 离线占位图生成
function generateOfflineImages(prompt) {
    const urls = [createPlaceholderDataUrl(prompt)];
    // 同步到右侧历史
    displayGeneratedImages(urls, prompt);
    // 聊天中加入图片与提示
    addBotMessageSafe(`后端未连接，已为你生成示例图片用于预览。`);
    urls.forEach(u => addImageToChatSafe(u, prompt));
}

function createPlaceholderDataUrl(prompt) {
    const text = truncateText(prompt || '示例图片', 24);
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
    <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FFE7EF"/>
          <stop offset="100%" stop-color="#E6F0FF"/>
        </linearGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
      <rect x="24" y="24" width="464" height="464" rx="16" ry="16" fill="#FFFFFF" stroke="#EBEFF3" stroke-width="3"/>
      <text x="50%" y="48%" font-size="20" text-anchor="middle" fill="#666">示例图片</text>
      <text x="50%" y="58%" font-size="14" text-anchor="middle" fill="#888">${escapeXml(text)}</text>
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function escapeXml(str) {
    return String(str).replace(/[&<>"]+/g, function(s) {
        switch (s) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            default: return s;
        }
    });
}

function addImageToChatSafe(url, prompt) {
    if (typeof addImageToChat === 'function') {
        addImageToChat(url, prompt);
    } else {
        const chatMessages = document.getElementById('chatMessages');
        if (!chatMessages) return;
        const imageDiv = document.createElement('div');
        imageDiv.className = 'message bot-message image-message';
        imageDiv.innerHTML = `
            <div class="message-content">
                <img src="${url}" alt="${prompt}" style="max-width: 200px; border-radius: 8px; cursor: pointer;" onclick="openImageModal ? openImageModal('${url}', '${prompt}') : null">
                <p style="margin-top: 8px; font-size: 0.9em; color: #666;">${prompt}</p>
            </div>
            <div class="message-time">${new Date().toLocaleTimeString()}</div>
        `;
        chatMessages.appendChild(imageDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
}

// 在右侧预览面板生成“下一页”按钮
function createNextPageButtonOnRight() {
    const headerActions = document.querySelector('.preview-panel .preview-header .history-actions');
    if (!headerActions) return;
    if (document.getElementById('nextPageBtnLinkRight')) {
        safeNotify('右侧“下一页”按钮已存在', 'info');
        return;
    }
    const link = document.createElement('a');
    link.href = '4.html';
    link.className = 'btn-primary';
    link.id = 'nextPageBtnLinkRight';
    link.textContent = '下一页';
    headerActions.appendChild(link);
    safeNotify('已在右侧生成“下一页”按钮', 'success');
}

// ======================
// 轻量自适应逻辑（不改变内容与结构）
// ======================

function setupResponsiveMode() {
    try {
        const w = window.innerWidth || document.documentElement.clientWidth;
        const isMobile = w <= 768;
        const isTablet = w > 768 && w <= 992;
        document.body.classList.toggle('is-mobile', !!isMobile);
        document.body.classList.toggle('is-tablet', !!isTablet);
        adjustChatScrollable(isMobile);
    } catch (e) { /* ignore */ }
}

function adjustChatScrollable(isMobile) {
    const chat = document.getElementById('chatMessages');
    if (!chat) return;
    if (isMobile) {
        chat.style.maxHeight = '52vh';
        chat.style.overflowY = 'auto';
        chat.style.padding = '0 10px 10px';
    } else {
        chat.style.maxHeight = '';
        chat.style.overflowY = '';
        chat.style.padding = '';
    }
}
