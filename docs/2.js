// 第二页（同理心）专用JavaScript逻辑

// 页面初始化
document.addEventListener('DOMContentLoaded', function() {
    initializeEmpathyPage();
    bindEmpathyEvents();
    loadEmpathyData();
    // 绑定自动保存，确保任意页面返回后都能看到已填写内容
    bindEmpathyAutosave();
});

// 初始化同理心页面
function initializeEmpathyPage() {
    console.log('初始化同理心页面');
    
    // 设置当前步骤
    currentStep = 'empathy';
    // 不自动生成提示词，保持为空，按需点击按钮生成
    
    // 加载聊天历史
    loadChatHistoryForStep('empathy');
}

// 绑定同理心页面事件
function bindEmpathyEvents() {
    // 表单提交事件
    const empathyForm = document.getElementById('empathyForm');
    if (empathyForm) {
        empathyForm.addEventListener('submit', handleEmpathyFormSubmit);
    }
    
    // 按钮事件
    const prevBtn = document.getElementById('prevBtn');
    const saveBtn = document.getElementById('saveBtn');
    const nextBtn = document.getElementById('nextBtn');
    const nextBtnLink = document.getElementById('nextBtnLink');
    const generatePromptBtn = document.getElementById('generatePromptBtn');
    const copyPromptBtn = document.getElementById('copyPromptBtn');
    
    if (prevBtn) {
        prevBtn.addEventListener('click', goToPreviousStep);
    }
    
    if (saveBtn) {
        saveBtn.addEventListener('click', saveEmpathyData);
    }
    
    if (nextBtn) {
        nextBtn.addEventListener('click', handleEmpathyFormSubmit);
    }

    // 跳转到 3.html 前，将当前提示词写入本地存储，确保下一页能显示
    if (nextBtnLink) {
        nextBtnLink.addEventListener('click', function() {
            try {
                const el = document.getElementById('promptDisplay');
                const text = (el && el.textContent) ? el.textContent : '';
                localStorage.setItem('critithink_latest_prompt', text);
            } catch (e) {}
        });
    }
    
    if (generatePromptBtn) {
        generatePromptBtn.addEventListener('click', generateEmpathyPrompt);
    }
    
    if (copyPromptBtn) {
        copyPromptBtn.addEventListener('click', copyPromptToClipboard);
    }
    
    // 聊天相关事件
    const sendBtn = document.getElementById('sendBtn');
    const chatInput = document.getElementById('chatInput');
    const generateImageBtn = document.getElementById('generateImage');
    
    if (sendBtn) {
        sendBtn.addEventListener('click', sendMessage);
    }
    
    if (chatInput) {
        chatInput.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                sendMessage();
            }
        });
    }
    
    if (generateImageBtn) {
        generateImageBtn.addEventListener('click', function() {
            const input = document.getElementById('chatInput');
            if (input.value.trim()) {
                generateImage(input.value.trim());
            }
        });
    }
    
    // 快速操作按钮
    const quickBtns = document.querySelectorAll('.quick-btn');
    quickBtns.forEach(btn => {
        btn.addEventListener('click', function() {
            withLoading(btn, () => handleEmpathyQuickAction(btn.textContent));
        });
    });
    
    // 表单输入自动保存
    const formInputs = document.querySelectorAll('#empathyForm input');
    formInputs.forEach(input => {
        input.addEventListener('input', debounce(saveEmpathyDataToLocal, 1000));
    });
}

// 为同理心表单绑定自动保存
function bindEmpathyAutosave() {
    const form = document.getElementById('empathyForm');
    if (!form) return;

    const inputs = form.querySelectorAll('input, textarea, select');
    const save = () => {
        try { saveEmpathyDataToLocal(); } catch (e) {}
    };

    inputs.forEach(el => {
        el.addEventListener('input', save);
        el.addEventListener('change', save);
        el.addEventListener('blur', save);
    });
}

// 处理表单提交
function handleEmpathyFormSubmit(e) {
    if (e) {
        e.preventDefault();
    }
    
    // 保存数据
    saveEmpathyData();
    
    // 跳转到下一步
    goToNextStep();
}

// 保存同理心数据
async function saveEmpathyData() {
    const formData = getEmpathyFormData();
    
    try {
        if (!isOfflineMode) {
            // 在线模式：保存到后端
            const response = await fetch(`${API_BASE_URL}/session/${userSession.id}/empathy`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(formData)
            });
            
            if (!response.ok) {
                throw new Error('保存失败');
            }
            
            showNotification('数据保存成功', 'success');
            try { await savePageSnapshot2('saveEmpathyData', { formData }); } catch (e) {}
        } else {
            // 离线模式：保存到本地
            saveEmpathyDataToLocal();
            showNotification('数据已保存到本地', 'info');
            try { savePageSnapshot2('saveEmpathyData-offline', { formData }); } catch (e) {}
        }
    } catch (error) {
        console.error('保存数据失败:', error);
        // 降级到本地保存
        saveEmpathyDataToLocal();
        showNotification('网络异常，数据已保存到本地', 'warning');
        try { savePageSnapshot2('saveEmpathyData-fallback', { formData }); } catch (e) {}
    }
}

// 保存到本地存储
function saveEmpathyDataToLocal() {
    const formData = getEmpathyFormData();
    
    if (userSession) {
        userSession.empathyData = formData;
        localStorage.setItem('critithink_session', JSON.stringify(userSession));
    }
}

// 获取表单数据
function getEmpathyFormData() {
    const form = document.getElementById('empathyForm');
    const formData = new FormData(form);
    const data = {};
    
    for (let [key, value] of formData.entries()) {
        data[key] = value;
    }
    
    return data;
}

// 加载同理心数据
async function loadEmpathyData() {
    try {
        if (!isOfflineMode && userSession && userSession.id) {
            // 在线模式：从后端加载
            const response = await fetch(`${API_BASE_URL}/session/${userSession.id}/empathy`);
            
            if (response.ok) {
                const data = await response.json();
                fillEmpathyForm(data);
            }
        } else {
            // 离线模式：从本地加载
            if (userSession && userSession.empathyData) {
                fillEmpathyForm(userSession.empathyData);
            }
        }
    } catch (error) {
        console.error('加载数据失败:', error);
        // 尝试从本地加载
        if (userSession && userSession.empathyData) {
            fillEmpathyForm(userSession.empathyData);
        }
    }
}

// 填充表单数据
function fillEmpathyForm(data) {
    if (!data) return;
    
    Object.keys(data).forEach(key => {
        const input = document.getElementById(key);
        if (input && data[key]) {
            input.value = data[key];
        }
    });
}

// 生成提示词：基于本页输入内容自动组合为中文提示词
async function generateEmpathyPrompt() {
    try {
        const promptDisplay = document.getElementById('promptDisplay');
        const data = getEmpathyFormData();

        // 可能来自上一页的产品信息
        const productInfo = {
            productName: userSession?.productName || '',
            productForm: userSession?.productForm || '',
            productFunction: userSession?.productFunction || ''
        };

        const labels = {
            age: '年龄', gender: '性别', education: '学历', location: '地域',
            usageFrequency: '使用频率', usageScenario: '使用场景', coreOperation: '核心操作',
            budget: '消费预算', consumptionPreference: '消费偏好', decisionFactor: '决策因素',
            infoChannel: '信息渠道', infoType: '信息类型',
            coreNeeds: '核心需求', painPoints: '痛点',
            cognition: '认知观念', preference: '偏好倾向'
        };

        const personaParts = [];
        Object.keys(labels).forEach(k => {
            const v = (data[k] || '').trim();
            if (v) personaParts.push(`${labels[k]}：${v}`);
        });

        const productParts = [];
        if (productInfo.productName) productParts.push(`产品名称：${productInfo.productName}`);
        if (productInfo.productForm) productParts.push(`产品形态：${productInfo.productForm}`);
        if (productInfo.productFunction) productParts.push(`产品功能：${productInfo.productFunction}`);

        const personaText = personaParts.join('，');
        const productText = productParts.join('，');

        // 核心提示词（面向文生图/视觉描述）
        const coreScene = (data.usageScenario || '').trim() || '目标使用场景';
        const coreNeed = (data.coreNeeds || '').trim() || '核心需求';
        const corePain = (data.painPoints || '').trim() || '关键痛点';

        const prompt = [
            productText ? `【产品信息】${productText}` : '',
            personaText ? `【用户画像】${personaText}` : '',
            `【表现要求】围绕“${coreScene}”场景，突出“${coreNeed}”，解决“${corePain}”；画面清晰、结构合理，强调实用与美感，中文描述。`
        ].filter(Boolean).join('\n');

        if (promptDisplay) {
            promptDisplay.textContent = prompt;
        }

        try { localStorage.setItem('critithink_latest_prompt', prompt); } catch (e) {}
        try { await savePageSnapshot2('generateEmpathyPrompt', { prompt }); } catch (e) {}
        showNotification('已根据本页内容生成提示词', 'success');
    } catch (error) {
        console.warn('生成提示词失败', error);
        showNotification('生成失败，请检查表单内容是否完整', 'error');
    }
}

// 复制提示词到剪贴板
async function copyPromptToClipboard() {
    const promptDisplay = document.getElementById('promptDisplay');
    if (!promptDisplay) return;
    
    try {
        await navigator.clipboard.writeText(promptDisplay.textContent);
        showNotification('提示词已复制到剪贴板', 'success');
    } catch (error) {
        console.error('复制失败:', error);
        // 降级方案
        const textArea = document.createElement('textarea');
        textArea.value = promptDisplay.textContent;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
        showNotification('提示词已复制到剪贴板', 'success');
    }
}

// 处理快速操作
async function handleEmpathyQuickAction(action) {
    let message = '';
    
    switch (action) {
        case '目标人群画像':
            message = '请帮我分析目标人群的详细画像特征';
            break;
        case '用户痛点需求':
            message = '请分析用户在出行方面的核心痛点和需求';
            break;
        case '用户消费行为':
            message = '请分析目标用户的消费行为特征';
            break;
        case 'SDGs对应产品设计人群':
            message = '基于表单中的“联合国可持续发展目标（SDGs）”与“产品设计想要达到的理念”，请列出对应的产品设计人群分类并说明理由。请使用结构化中文分条输出，包含：人群标签、核心需求、对应SDGs条目、建议应用场景、可执行的洞察要点。字数适中，清晰、可操作。';
            break;
        default:
            message = action;
    }
    
    // 添加到聊天（展示简短的动作标签，不暴露系统提示）
    addUserMessage(message);

    // 发送到AI（始终尝试在线调用，失败才走兜底）
    try {
        // 确保会话可用（若本地ID无效则尝试创建在线会话）
        try {
            if (!userSession || !userSession.id || (typeof userSession.id === 'string' && userSession.id.startsWith('local_'))) {
                if (typeof createUserSession === 'function') {
                    await createUserSession();
                    localStorage.setItem('critithink_session', JSON.stringify(userSession));
                }
            }
        } catch (e) {}

        showTypingIndicator();
        // 构造上下文指令（包含当前产品与用户画像表单信息）
        const formData = getEmpathyFormData();
        const productInfo = {
            productName: userSession?.productName || '',
            productForm: userSession?.productForm || '',
            productFunction: userSession?.productFunction || ''
        };
        const systemPrompt = '你是CritiThink的同理心分析助手。根据用户提供的产品信息与用户画像数据，进行结构化、简洁、可执行的分析。输出要点明确、分条表达。';
        const composed = `${systemPrompt}\n任务: ${message}\n产品信息: ${JSON.stringify(productInfo)}\n用户画像: ${JSON.stringify(formData)}`;

        const response = await fetch(`${API_BASE_URL}/chat/message`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                sessionId: userSession.id,
                message: composed,
                stepContext: 'empathy'
            })
        });

        removeTypingIndicator();

        if (response.ok) {
            const data = await response.json();
            const botText = (
                data.botMessage?.content ??
                data.response ??
                data.message ??
                data.reply ??
                data.content ??
                (typeof data === 'string' ? data : null)
            );

            if (botText && typeof botText === 'string') {
                addBotMessage(botText);
            } else {
                const fallback = getOfflineEmpathyResponse(message);
                addBotMessage(fallback);
            }

            if (data.suggestions) {
                fillEmpathySuggestions(data.suggestions);
            }
        } else {
            // 非200响应：走离线兜底
            const fallback = getOfflineEmpathyResponse(message);
            addBotMessage(fallback);
        }
    } catch (error) {
        console.error('发送消息失败:', error);
        removeTypingIndicator();
        // 异常：走离线兜底
        const fallback = getOfflineEmpathyResponse(message);
        addBotMessage(fallback);
    }
}

// 通用：按钮加载态封装
function withLoading(btn, fn) {
    if (!btn) return fn();
    btn.classList.add('is-loading');
    btn.disabled = true;
    const done = () => {
        btn.classList.remove('is-loading');
        btn.disabled = false;
    };
    try {
        const r = fn();
        if (r && typeof r.then === 'function') {
            r.then(done).catch(done);
        } else {
            done();
        }
    } catch (e) {
        console.warn('withLoading error', e);
        done();
    }
}

// 离线模式响应
function getOfflineEmpathyResponse(message) {
    const responses = {
        '目标人群画像': '基于您的产品定位，建议重点关注18-30岁年轻女性群体，她们通常具有较强的颜值需求和便携性要求，注重产品的设计感和实用性。',
        '用户痛点需求': '主要痛点包括：1.传统出行工具缺乏个性化设计；2.短途出行不够便携；3.缺乏智能化功能；4.安全性担忧。核心需求是颜值、便携、智能、安全的平衡。',
        '用户消费行为': '目标用户消费特征：注重品牌和设计，愿意为高颜值产品付费，偏好线上购买和社交分享，决策时会参考朋友推荐和网络评价。'
    };
    
    for (let key in responses) {
        if (message.includes(key)) {
            return responses[key];
        }
    }
    
    return '感谢您的问题！在同理心阶段，我们需要深入了解用户的真实需求和痛点，建议从用户画像、行为特征、消费习惯等维度进行分析。';
}

// 填充AI建议
function fillEmpathySuggestions(suggestions) {
    if (!suggestions) return;
    
    Object.keys(suggestions).forEach(key => {
        const input = document.getElementById(key);
        if (input && suggestions[key] && !input.value) {
            input.value = suggestions[key];
            // 添加动画效果
            input.style.background = '#e8f5e8';
            setTimeout(() => {
                input.style.background = '';
            }, 2000);
        }
    });
    // 建议填充后立即保存到本地会话，避免丢失
    try { saveEmpathyDataToLocal(); } catch (e) {}
}

// 更新AI提示词
function updateAIPromptForEmpathy() {
    // 这里可以根据需要更新AI的系统提示词
    console.log('更新同理心阶段的AI提示词');
}

// 加载聊天历史
async function loadChatHistoryForStep(step) {
    try {
        if (!isOfflineMode && userSession && userSession.id) {
            const response = await fetch(`${API_BASE_URL}/chat/history/${userSession.id}?step=${step}`);
            
            if (response.ok) {
                const history = await response.json();
                displayChatHistory(history);
            }
        } else {
            // 离线模式：显示默认聊天记录
            displayDefaultEmpathyChat();
        }
    } catch (error) {
        console.error('加载聊天历史失败:', error);
        displayDefaultEmpathyChat();
    }
}

// 显示默认聊天记录
function displayDefaultEmpathyChat() {
    // 聊天记录已在HTML中预设，无需额外处理
    console.log('显示默认同理心聊天记录');
}

// 跳转到上一步
function goToPreviousStep() {
    // 保存当前数据
    saveEmpathyData();
    
    // 跳转到第一页
    window.location.href = '1.html';
}

// 跳转到下一步
function goToNextStep() {
    // 这里可以跳转到第三步（实践）
    // 暂时显示提示
    showNotification('第三步功能正在开发中...', 'info');
}

// 工具函数：防抖
// 页面快照保存助手：在同理心页的关键交互后记录状态
async function savePageSnapshot2(reason, extra) {
    try {
        const sessionId = (userSession && userSession.id) ? userSession.id : null;
        if (!sessionId) return;
        const stepContext = 'empathy';
        const pagePath = (typeof location !== 'undefined' && location.pathname) ? location.pathname : '2.html';
        const promptEl = document.getElementById('promptDisplay');
        const payload = {
            reason,
            form: getEmpathyFormData(),
            prompt: (extra && extra.prompt) || (promptEl ? promptEl.textContent : ''),
            suggestions: extra && extra.formData ? extra.formData : undefined
        };
        if (isOfflineMode) {
            const key = `critithink_snapshots_${sessionId}`;
            const arr = JSON.parse(localStorage.getItem(key) || '[]');
            arr.push({ stepContext, pagePath, payload, created_at: new Date().toISOString() });
            localStorage.setItem(key, JSON.stringify(arr));
            return;
        }
        await fetch(`${API_BASE_URL}/session/${sessionId}/snapshot`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stepContext, pagePath, payload })
        });
    } catch (e) {
        console.warn('保存同理心页面快照失败', e);
    }
}

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}
