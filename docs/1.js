// 全局变量
let currentStep = 'emerge';

// 统一将前端步骤名称映射为后端认可的值
function normalizeStepContext(step) {
    const map = {
        experiment: 'practice',
        extend: 'expand'
    };
    return map[step] || step;
}
let chatHistory = [];
let userSession = null;
// 全局会话ID获取：若未由 config.js 定义，则在此兜底定义
if (typeof window.getOrCreateSessionId !== 'function') {
    window.getOrCreateSessionId = function() {
        try {
            if (typeof userSession !== 'undefined' && userSession && userSession.id) {
                try { localStorage.setItem('sessionId', userSession.id); } catch (e) {}
                return userSession.id;
            }
            try {
                const saved = localStorage.getItem('critithink_session');
                if (saved) {
                    const obj = JSON.parse(saved);
                    if (obj && obj.id) {
                        try { localStorage.setItem('sessionId', obj.id); } catch (e) {}
                        return obj.id;
                    }
                }
            } catch (e) {}
            const sid = localStorage.getItem('sessionId');
            if (sid) return sid;
            if (typeof isOfflineMode !== 'undefined' && isOfflineMode) {
                const gen = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : ('local_' + Date.now());
                userSession = {
                    id: gen,
                    productName: '',
                    productForm: '',
                    productFunction: '',
                    userGender: '',
                    userAge: '',
                    userIdentity: '',
                    sdgGoal: '',
                    currentStep: 'emerge',
                    createdAt: new Date().toISOString()
                };
                try {
                    localStorage.setItem('critithink_session', JSON.stringify(userSession));
                    localStorage.setItem('sessionId', gen);
                } catch (e) {}
                return gen;
            }
            return null;
        } catch (err) {
            return null;
        }
    };
}

// 步骤配置
const stepConfig = {
    'emerge': {
        fields: ['productName', 'productForm', 'productFunction'],
        labels: ['产品名称', '产品形态', '产品功能'],
        title: '涌现',
        description: '产品概念涌现',
        nextStep: 'empathy',
        page: '2.html'
    },
    'empathy': {
        fields: ['targetAudience', 'behavioralCharacteristics', 'consumptionBehavior', 'mediaHabits', 'painPoints', 'cognitivePreferences'],
        labels: ['目标人群', '行为特征', '消费行为', '媒介习惯', '痛点需求', '认知偏好'],
        title: '同理心',
        description: '用户画像分析',
        nextStep: null,
        page: '2.html'
    }
};

// API配置（支持通过 window.API_BASE_URL 覆盖）
const API_BASE_URL = window.API_BASE_URL || 'http://localhost:3000/api';
// 健康检查统一走同域 /api/health，避免某些前端预览服务不代理根路径 /health
const API_HEALTH_URL = (window.API_BASE_URL || 'http://localhost:3000/api') + '/health';
let isOfflineMode = false;

// 应用初始化
document.addEventListener('DOMContentLoaded', function() {
    initializeApp();
    bindEvents();
});

async function initializeApp() {
    try {
        // 尝试检测后端是否可用
        try {
            // 健康检查不携带自定义头，避免触发跨域预检
            const response = await fetch(API_HEALTH_URL, { method: 'GET' });
            if (!response.ok) throw new Error('后端服务不可用');
        } catch (error) {
            console.log('后端服务不可用，切换到离线模式');
            isOfflineMode = true;
            showNotification('已切换到离线模式', 'warning');
            return;
        }

        // 后端可用，使用在线模式
        await createUserSession();
        await loadUserSession();
        await loadChatHistory();
        showNotification('应用初始化成功', 'success');
    } catch (error) {
        console.log('后端服务不可用，切换到离线模式');
        isOfflineMode = true;

        // 降级到本地模式
        loadLocalSession();
        showNotification('当前为离线模式，部分功能不可用', 'info');

        // 添加离线模式提示
        addBotMessage('您好！当前处于离线预览模式。要体验完整功能（AI聊天、图片生成、数据保存），请按照README.md安装Node.js并启动后端服务。');
    }
}

// 全局：调用后端聊天模型生成文本/提示词
// 支持两种入参形式：
// 1) 字符串 instruction（直接发送给模型）
// 2) 对象 { messages: [{ role, content }...] }（会合并为一段文本）
// 选项：{ stepContext, onSuccess }
window.callChatModel = async function(input, options = {}) {
    try {
        // 确保有会话
        if (!userSession || !userSession.id) {
            try { await createUserSession(); await loadUserSession(); } catch (e) {}
        }
        if (!userSession || !userSession.id) {
            throw new Error('会话未初始化');
        }

        // 规范化步骤上下文
        const stepContext = options.stepContext || normalizeStepContext(currentStep);

        // 构造消息文本
        let message = '';
        if (typeof input === 'string') {
            message = input.trim();
        } else if (input && Array.isArray(input.messages)) {
            const parts = input.messages.map(m => {
                const role = (m.role || 'user').toLowerCase();
                const prefix = role === 'system' ? '[系统]' : (role === 'assistant' ? '[助手]' : '[用户]');
                return `${prefix} ${String(m.content || '').trim()}`;
            });
            message = parts.join('\n');
        } else {
            throw new Error('无效的输入参数');
        }

        // 离线模式：直接抛错，由调用方处理兜底
        if (isOfflineMode) {
            throw new Error('当前为离线模式');
        }

        const resp = await fetch(`${API_BASE_URL}/chat/message`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: userSession.id, message, stepContext })
        });
        if (!resp.ok) throw new Error('网络异常');
        const data = await resp.json();
        const text = (data && data.botMessage && data.botMessage.content) ? data.botMessage.content : '';

        if (typeof options.onSuccess === 'function') {
            try { options.onSuccess(text); } catch (e) {}
        }
        return text;
    } catch (err) {
        // 调用失败直接抛给上层，便于页面做本地兜底
        throw err;
    }
};

// 加载本地会话数据
function loadLocalSession() {
    const savedSession = localStorage.getItem('critithink_session');
    if (savedSession) {
        userSession = JSON.parse(savedSession);
    } else {
        // 创建新的本地会话
        userSession = {
            id: 'local_' + Date.now(),
            productName: '',
            productForm: '',
            productFunction: '',
            userGender: '',
            userAge: '',
            userIdentity: '',
            sdgGoal: '',
            currentStep: 'emerge',
            createdAt: new Date().toISOString()
        };
        localStorage.setItem('critithink_session', JSON.stringify(userSession));
    }
    
    // 保证独立的 sessionId 键存在，供其他页面快速读取
    try { localStorage.setItem('sessionId', userSession.id); } catch (e) {}
    // 设置初始步骤
    currentStep = userSession.currentStep || 'emerge';
    setActiveStep(currentStep);
    
    // 恢复表单数据
    if (userSession.productName) document.getElementById('productName').value = userSession.productName;
    if (userSession.productForm) document.getElementById('productForm').value = userSession.productForm;
    if (userSession.productFunction) document.getElementById('productFunction').value = userSession.productFunction;
    const gEl = document.getElementById('userGender'); if (gEl && userSession.userGender) gEl.value = userSession.userGender;
    const aEl = document.getElementById('userAge'); if (aEl && userSession.userAge) aEl.value = userSession.userAge;
    const iEl = document.getElementById('userIdentity'); if (iEl && userSession.userIdentity) iEl.value = userSession.userIdentity;
    const sEl = document.getElementById('sdgGoal'); if (sEl && userSession.sdgGoal) sEl.value = userSession.sdgGoal;
    // 将产品名称同步到本地存储，供其他页面（如 5.html）自动填充
    try { localStorage.setItem('critithink_product_name', userSession.productName || ''); } catch (e) {}
    
    // 加载本地聊天历史
    const savedChat = localStorage.getItem('critithink_chat');
    if (savedChat) {
        chatHistory = JSON.parse(savedChat);
        updateChatDisplay();
    } else {
        // 添加欢迎消息
        chatHistory = [];
        initializeChatHistory();
    }
}

// 离线模式回复函数
function getOfflineResponse(message, step) {
    const responses = {
        'emerge': [
            '在涌现阶段，我建议您先明确产品的核心价值和目标用户群体。',
            '请考虑您的产品要解决什么具体问题？',
            '建议从用户需求出发，思考产品的独特价值。'
        ],
        'empathy': [
            '在共情阶段，深入了解用户的真实需求和痛点非常重要。',
            '建议进行用户访谈或问卷调研来收集用户反馈。',
            '试着站在用户的角度思考他们的使用场景。'
        ],
        'experiment': [
            '在实验阶段，可以尝试制作原型或草图来验证想法。',
            '建议先从简单的功能开始测试。',
            '收集用户对原型的反馈意见。'
        ],
        'refine': [
            '在优化阶段，根据之前的反馈来改进设计。',
            '关注用户体验的细节优化。',
            '考虑技术实现的可行性。'
        ],
        'elaborate': [
            '在详化阶段，完善产品的各个方面。',
            '确保设计方案的完整性和一致性。',
            '准备详细的产品规格说明。'
        ],
        'extend': [
            '在延展阶段，考虑产品的未来发展方向。',
            '思考如何扩展产品功能或市场。',
            '制定产品的长期发展规划。'
        ]
    };
    
    const stepResponses = responses[step] || responses['emerge'];
    const randomIndex = Math.floor(Math.random() * stepResponses.length);
    return stepResponses[randomIndex] + '（当前为离线模式，功能有限）';
}

// 更新聊天显示
function updateChatDisplay() {
    const chatMessages = document.getElementById('chatMessages');
    if (!chatMessages) {
        return;
    }
    chatMessages.innerHTML = '';
    
    chatHistory.forEach(msg => {
        if (msg.type === 'user') {
            addUserMessage(msg.content || msg.message);
        } else {
            addBotMessage(msg.content || msg.message);
        }
    });
}

// 绑定事件
function bindEvents() {
    // 步骤切换事件（禁用点击切换）
    const stepElements = document.querySelectorAll('.progress-step, .step-item');
    stepElements.forEach(el => {
        // 移除任何可能的点击行为
        el.onclick = null;
        el.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            return false;
        }, true);
    });

    // 表单提交事件（“下一步”作为保存）
    const productFormEl = document.getElementById('productFormForm');
    if (productFormEl) {
        productFormEl.addEventListener('submit', function(e) {
            e.preventDefault();
            handleFormSubmit();
        });
    }

    // 移除保存按钮相关事件绑定
    const saveBtn = document.getElementById('saveBtn');
    if (saveBtn) {
        saveBtn.replaceWith(document.createComment('保存按钮已移除，仅保留下一步按钮'));
    }

    // 聊天输入事件
    const chatInputEl = document.getElementById('chatInput');
    if (chatInputEl) {
        chatInputEl.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                sendMessage();
            }
        });
    }

    const sendBtnEl = document.getElementById('sendBtn');
    if (sendBtnEl) {
        sendBtnEl.addEventListener('click', sendMessage);
    }

    // 图片生成按钮
    const generateImageButton = document.getElementById('generateImage');
    if (generateImageButton) {
        generateImageButton.addEventListener('click', () => {
            const chatInputRef = document.getElementById('chatInput');
            let prompt = chatInputRef ? chatInputRef.value.trim() : '';
            if (!prompt) {
                // 优先从实践页的提示词盒子读取
                const promptDisplay = document.getElementById('promptDisplay');
                prompt = promptDisplay ? promptDisplay.textContent.trim() : '';
                // 兼容旧ID（若存在）
                if (!prompt) {
                    const promptDiv = document.getElementById('promptDiv');
                    prompt = promptDiv ? promptDiv.textContent.trim() : '';
                }
            }
            if (prompt) {
                generateImage(prompt);
                if (chatInputRef) chatInputRef.value = '';
            } else {
                showNotification('请输入图片描述', 'error');
            }
        });
    }

    // 快捷按钮事件
    const quickBtns = document.querySelectorAll('.quick-btn');
    if (quickBtns && quickBtns.length > 0) {
        quickBtns.forEach(btn => {
            btn.addEventListener('click', function() {
                const action = this.textContent;
                handleQuickAction(action);
            });
        });
    }

    // 表单输入实时保存（保留本地防丢失，但不触发后端保存）
    ['productName', 'productForm', 'productFunction', 'userGender', 'userAge', 'userIdentity', 'sdgGoal'].forEach(fieldId => {
        const el = document.getElementById(fieldId);
        if (el) {
            el.addEventListener('input', function() {
                userSession[fieldId] = this.value;
                // 仅保存到本地，避免频繁调用后端；真正的保存发生在“下一步”
                localStorage.setItem('critithink_session', JSON.stringify({
                    ...userSession,
                    currentStep
                }));
                // 单独将产品名称保存到本地存储，供 5.html 自动读取
                if (fieldId === 'productName') {
                    try { localStorage.setItem('critithink_product_name', this.value || ''); } catch (e) {}
                }
            });
        }
    });
}

// 设置活跃步骤
function setActiveStep(step) {
    currentStep = step;
    userSession.currentStep = step;

    // 更新进度指示器
    document.querySelectorAll('.progress-step').forEach(element => {
        element.classList.remove('active');
        if (element.dataset.step === step) {
            element.classList.add('active');
        }
    });

    // 更新步骤面板
    document.querySelectorAll('.step-item').forEach(element => {
        element.classList.remove('active');
        if (element.dataset.step === step) {
            element.classList.add('active');
        }
    });

    // 更新表单标签和AI提示
    updateFormForStep(step);
    updateAIPromptForStep(step);
}

// 根据步骤更新表单
function updateFormForStep(step) {
    // 不再动态更新表单内容，保持静态的产品信息表单
    // 表单始终显示：产品名称、产品形态、产品功能
    return;
}

// 根据步骤更新AI提示
function updateAIPromptForStep(step) {
    const stepPrompts = {
        'emerge': '我来帮你定义产品的核心概念和功能方向。请告诉我你想要设计什么样的产品？',
        'empathy': '现在让我深入了解用户需求。你认为目标用户会遇到什么问题？',
        'experiment': '是时候将想法可视化了！我可以帮你生成设计草图。',
        'refine': '让我们优化设计细节，提升用户体验。',
        'elaborate': '现在选择最佳方案并完善设计理念。',
        'extend': '最后整合所有内容，完成产品报告。'
    };

    // 添加AI消息
    if (stepPrompts[step]) {
        addBotMessage(stepPrompts[step]);
    }
}

// 处理表单提交
function handleFormSubmit() {
    console.log('handleFormSubmit 被调用，当前步骤:', currentStep);
    
    // 获取当前步骤的下一步
    const currentStepConfig = stepConfig[currentStep];
    console.log('当前步骤配置:', currentStepConfig);
    
    if (!currentStepConfig || !currentStepConfig.nextStep) {
        // 如果没有下一步，可能是最后一步
        console.log('已到达最后一步');
        return;
    }
    
    const nextStep = currentStepConfig.nextStep;
    const nextStepConfig = stepConfig[nextStep];
    console.log('下一步:', nextStep, '配置:', nextStepConfig);
    
    if (nextStepConfig && nextStepConfig.page) {
        // 先保存当前数据到本地存储
        const productName = document.getElementById('productName').value;
        const productForm = document.getElementById('productForm').value;
        const productFunction = document.getElementById('productFunction').value;
        const userGender = (document.getElementById('userGender')?.value) || '';
        const userAge = (document.getElementById('userAge')?.value) || '';
        const userIdentity = (document.getElementById('userIdentity')?.value) || '';
        const sdgGoal = (document.getElementById('sdgGoal')?.value) || '';
        
        console.log('保存数据:', { productName, productForm, productFunction });
        
        // 更新用户会话数据
        if (userSession) {
            userSession.productName = productName;
            userSession.productForm = productForm;
            userSession.productFunction = productFunction;
            userSession.userGender = userGender;
            userSession.userAge = userAge;
            userSession.userIdentity = userIdentity;
            userSession.sdgGoal = sdgGoal;
            userSession.currentStep = nextStep;
        }
        
        // 保存到localStorage
        localStorage.setItem('currentStep', nextStep);
        localStorage.setItem('critithink_session', JSON.stringify(userSession));
        
        // 立即跳转到新页面
        console.log('准备跳转到:', nextStepConfig.page);
        
        // 使用绝对路径确保跳转成功
        const targetPage = nextStepConfig.page;
        console.log('执行跳转到:', targetPage);
        
        // 强制跳转
        window.location.href = targetPage;
        
        // 备用跳转方法
        setTimeout(() => {
            if (window.location.pathname.indexOf(targetPage) === -1) {
                console.log('使用备用跳转方法');
                window.location.replace(targetPage);
            }
        }, 100);
        
    } else {
        console.log('未找到下一步配置');
    }
}

// 发送消息
async function sendMessage() {
    const input = document.getElementById('chatInput');
    const message = input.value.trim();
    
    if (!message) return;
    
    // 添加用户消息到界面
    addUserMessage(message);
    input.value = '';

    if (isOfflineMode) {
        // 离线模式：提供简单的本地回复
        setTimeout(() => {
            const offlineResponse = getOfflineResponse(message, currentStep);
            addBotMessage(offlineResponse);
            
            // 保存到本地聊天历史
            chatHistory.push(
                { type: 'user', message: message, timestamp: new Date().toISOString() },
                { type: 'bot', message: offlineResponse, timestamp: new Date().toISOString() }
            );
            localStorage.setItem('critithink_chat', JSON.stringify(chatHistory));
            // 触发页面快照保存（离线写入本地）
            try { savePageSnapshot({ reason: 'sendMessage-offline' }); } catch (e) {}
        }, 1000);
        return;
    }
    
    if (!userSession || !userSession.id) {
        showNotification('会话未初始化，请刷新页面', 'error');
        return;
    }

    // 显示加载状态
    showTypingIndicator();

    try {
        const response = await fetch(`${API_BASE_URL}/chat/message`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                sessionId: userSession.id,
                message: message,
                stepContext: currentStep
            })
        });
        
        const data = await response.json();
        
        removeTypingIndicator();
        
        if (data.success) {
            // 添加AI回复到界面
            addBotMessage(data.botMessage.content);
            
            // 更新聊天历史
            chatHistory.push({
                type: 'user',
                content: message,
                timestamp: data.userMessage.timestamp
            });
            chatHistory.push({
                type: 'bot',
                content: data.botMessage.content,
                timestamp: data.botMessage.timestamp
            });
            // 触发页面快照保存
            try { await savePageSnapshot({ reason: 'sendMessage' }); } catch (e) {}
        } else {
            throw new Error(data.error || '发送消息失败');
        }
    } catch (error) {
        console.error('发送消息失败:', error);
        hideTypingIndicator();
        
        // 显示错误消息
        addBotMessage('抱歉，我现在无法回复。请稍后再试。');
        showNotification('发送消息失败', 'error');
    }
}

// 处理快捷操作
async function handleQuickAction(action) {
    const actionMap = {
        '列出产品名称': '请为我的产品推荐一些有创意的名称',
        '列出产品功能': '请帮我分析这个产品应该具备哪些核心功能',
        '列出产品形态': '__FORM_PROMPT__',
        '列出产品名称及功能': '__NAME_FUNC_PROMPT__',
        '列出SDGs': '__SDG_PROMPT__'
    };

    let message = actionMap[action];

    if (message === '__NAME_FUNC_PROMPT__') {
        const nameEl = document.getElementById('productName');
        const formEl = document.getElementById('productForm');
        const funcEl = document.getElementById('productFunction');
        const productName = (nameEl && nameEl.value.trim()) || '';
        const productForm = (formEl && formEl.value.trim()) || '';
        const productFunction = (funcEl && funcEl.value.trim()) || '';

        message = `请基于当前产品信息，为“未来出行设计”生成可用的中文产品名称候选，并为每个名称配套核心功能方向。当前信息：名称：${productName || '（未填写）'}；形态：${productForm || '（未填写）'}；功能：${productFunction || '（未填写）'}。请输出：\n1) 8-12个名称候选（每个含命名理由与定位风格）；\n2) 每个名称对应2-3个核心功能点（简要说明价值与场景）；\n3) 结尾给出命名与功能的组合推荐（1-2套）。\n请用中文分点、有序列表格式输出，贴合“未来出行设计”的场景。`;
    }

    if (message === '__FORM_PROMPT__') {
        const nameEl = document.getElementById('productName');
        const formEl = document.getElementById('productForm');
        const funcEl = document.getElementById('productFunction');
        const productName = (nameEl && nameEl.value.trim()) || '';
        const productForm = (formEl && formEl.value.trim()) || '';
        const productFunction = (funcEl && funcEl.value.trim()) || '';

        message = `请结合当前产品信息，建议“未来出行设计”的产品形态与外观设计方向。当前信息：名称：${productName || '（未填写）'}；形态：${productForm || '（未填写）'}；功能：${productFunction || '（未填写）'}。请输出：\n1) 3-5种可行的产品形态（例如设备、App、载体、空间、系统等）；\n2) 每种形态的关键外观/交互特征与适用场景；\n3) 与核心功能的匹配度及权衡；\n4) 结尾给出首选形态建议（含选择理由）。\n请用中文分点输出，并保持与“未来出行设计”场景的一致性。`;
    }

    if (message === '__SDG_PROMPT__') {
        // 读取当前表单信息，作为上下文
        const nameEl = document.getElementById('productName');
        const formEl = document.getElementById('productForm');
        const funcEl = document.getElementById('productFunction');
        const productName = (nameEl && nameEl.value.trim()) || '';
        const productForm = (formEl && formEl.value.trim()) || '';
        const productFunction = (funcEl && funcEl.value.trim()) || '';

        message = `请基于联合国可持续发展目标（SDGs）为我的“未来出行设计”选择一个最契合的单一目标，并给出初始概念基础。当前产品信息：名称：${productName || '（未填写）'}；形态：${productForm || '（未填写）'}；功能：${productFunction || '（未填写）'}。请输出：\n1) 推荐的SDG及选择理由（贴合场景、影响与价值）；\n2) 初始概念的一句话定义；\n3) 3-5个核心功能方向；\n4) 可衡量的成功指标（KPI）。\n请用中文分点输出，并将内容与“未来出行设计”紧密关联。`;
    }

    if (message) {
        const inputEl = document.getElementById('chatInput');
        if (inputEl) inputEl.value = message;
        await sendMessage();
    }
}

// 添加用户消息
function addUserMessage(message) {
    const chatMessages = document.getElementById('chatMessages');
    if (chatMessages) {
        const messageElement = document.createElement('div');
        messageElement.className = 'message user-message';
        messageElement.innerHTML = `
            <div class="message-content">
                <div class="message-text">${message}</div>
            </div>
            <div class="message-avatar">
                <img src="assets/1.svg" alt="用户头像" class="user-avatar-small">
            </div>
        `;
        chatMessages.appendChild(messageElement);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
    
    // 保存到聊天历史
    chatHistory.push({
        type: 'user',
        message: message,
        timestamp: new Date()
    });
}

// 添加机器人消息
function addBotMessage(message) {
    const chatMessages = document.getElementById('chatMessages');
    if (chatMessages) {
        const messageElement = document.createElement('div');
        messageElement.className = 'message bot-message';
        messageElement.innerHTML = `
            <div class="message-avatar">
                <div class="bot-avatar"></div>
            </div>
            <div class="message-content">
                <div class="message-text">${message}</div>
            </div>
        `;
        chatMessages.appendChild(messageElement);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
    
    // 保存到聊天历史
    chatHistory.push({
        type: 'bot',
        message: message,
        timestamp: new Date()
    });
}

// 显示输入指示器
function showTypingIndicator() {
    const chatMessages = document.getElementById('chatMessages');
    const indicator = document.createElement('div');
    indicator.className = 'message bot-message typing-indicator';
    indicator.innerHTML = `
        <div class="message-avatar">
            <div class="bot-avatar"></div>
        </div>
        <div class="message-content">
            <div class="message-text">正在输入...</div>
        </div>
    `;
    
    chatMessages.appendChild(indicator);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// 移除输入指示器
function removeTypingIndicator() {
    const indicator = document.querySelector('.typing-indicator');
    if (indicator) {
        indicator.remove();
    }
}

// 加载聊天历史
async function loadChatHistory() {
    if (!userSession || !userSession.id) {
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE_URL}/chat/history/${userSession.id}?limit=50`);
        const data = await response.json();
        
        if (data.success) {
            chatHistory = data.messages.map(msg => ({
                type: msg.type,
                content: msg.content,
                timestamp: msg.timestamp
            }));
            updateChatDisplay();
        }
    } catch (error) {
        console.error('加载聊天历史失败:', error);
        // 如果加载失败，显示欢迎消息
        initializeChatHistory();
    }
}

// 初始化聊天历史
function initializeChatHistory() {
    addBotMessage('你好！我是CT AI Bot，你的设计思维助手。我会在整个设计过程中为你提供指导和建议。让我们开始第一步：涌现阶段吧！');
}

// 创建用户会话
async function createUserSession() {
    try {
        const response = await fetch(`${API_BASE_URL}/session/create`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        const data = await response.json();
        
        if (data.success) {
            userSession = {
                id: data.sessionId,
                productName: '',
                productForm: '',
                productFunction: '',
                currentStep: 'emerge',
                createdAt: new Date().toISOString()
            };
            
            // 保存到本地存储
            localStorage.setItem('critithink_session', JSON.stringify(userSession));
            try { localStorage.setItem('sessionId', data.sessionId); } catch (e) {}
            
            console.log('用户会话已创建:', userSession);
            return userSession;
        } else {
            throw new Error(data.error || '创建会话失败');
        }
    } catch (error) {
        console.error('创建会话失败:', error);
        throw error;
    }
}

// 保存用户数据
async function saveUserData() {
    const productName = document.getElementById('productName').value;
    const productForm = document.getElementById('productForm').value;
    const productFunction = document.getElementById('productFunction').value;
    const userGender = (document.getElementById('userGender')?.value) || '';
    const userAge = (document.getElementById('userAge')?.value) || '';
    const userIdentity = (document.getElementById('userIdentity')?.value) || '';
    const sdgGoal = (document.getElementById('sdgGoal')?.value) || '';
    
    // 更新本地会话数据
    userSession.productName = productName;
    userSession.productForm = productForm;
    userSession.productFunction = productFunction;
    userSession.userGender = userGender;
    userSession.userAge = userAge;
    userSession.userIdentity = userIdentity;
    userSession.sdgGoal = sdgGoal;
    userSession.currentStep = currentStep;
    
    // 保存到本地存储
    localStorage.setItem('critithink_session', JSON.stringify(userSession));
    // 同步产品名称到单独键，供其他页面使用
    try { localStorage.setItem('critithink_product_name', productName || ''); } catch (e) {}
    
    if (isOfflineMode) {
        showNotification('数据已保存到本地', 'success');
        try { savePageSnapshot({ reason: 'saveUserData-offline' }); } catch (e) {}
        return;
    }
    
    if (!userSession || !userSession.id) {
        showNotification('会话未初始化，请刷新页面', 'error');
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE_URL}/session/${userSession.id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                productName,
                productForm,
                productFunction
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            showNotification('数据已保存', 'success');
            console.log('用户数据已保存:', userSession);
            try { await savePageSnapshot({ reason: 'saveUserData' }); } catch (e) {}
        } else {
            throw new Error(data.error || '保存失败');
        }
    } catch (error) {
        console.error('保存用户数据失败:', error);
        showNotification('保存失败，已保存到本地', 'warning');
    }
}

// 加载用户会话
async function loadUserSession() {
    const savedSession = localStorage.getItem('critithink_session');
    if (savedSession) {
        const localSession = JSON.parse(savedSession);
        
        try {
            // 从服务器获取最新会话数据
            const response = await fetch(`${API_BASE_URL}/session/${localSession.id}`);
            const data = await response.json();
            
            if (data.success) {
                userSession = {
                    id: data.session.id,
                    productName: data.session.product_name || '',
                    productForm: data.session.product_form || '',
                    productFunction: data.session.product_function || '',
                    userGender: localSession?.userGender || '',
                    userAge: localSession?.userAge || '',
                    userIdentity: localSession?.userIdentity || '',
                    sdgGoal: localSession?.sdgGoal || '',
                    currentStep: data.session.current_step || 'emerge',
                    createdAt: data.session.created_at
                };
                
                currentStep = userSession.currentStep;
                setActiveStep(currentStep);
                
                // 恢复表单数据（仅当元素存在时）
                const productNameEl = document.getElementById('productName');
                if (productNameEl) productNameEl.value = userSession.productName;
                if (productNameEl) productNameEl.value = userSession.productName;
                // 将产品名称同步到本地存储，供其他页面自动填充
                try { localStorage.setItem('critithink_product_name', userSession.productName || ''); } catch (e) {}
                const productFormEl = document.getElementById('productForm');
                if (productFormEl) productFormEl.value = userSession.productForm;
                const productFunctionEl = document.getElementById('productFunction');
                if (productFunctionEl) productFunctionEl.value = userSession.productFunction;
                const gEl = document.getElementById('userGender'); if (gEl) gEl.value = userSession.userGender || '';
                const aEl = document.getElementById('userAge'); if (aEl) aEl.value = userSession.userAge || '';
                const iEl = document.getElementById('userIdentity'); if (iEl) iEl.value = userSession.userIdentity || '';
                const sEl = document.getElementById('sdgGoal'); if (sEl) sEl.value = userSession.sdgGoal || '';
                
                // 加载聊天历史
                if (data.session.chatHistory) {
                    chatHistory = data.session.chatHistory.map(msg => ({
                        type: msg.message_type,
                        content: msg.message_content,
                        timestamp: msg.created_at
                    }));
                    updateChatDisplay();
                }
            } else {
                // 服务器上没有找到会话，创建新会话
                await createUserSession();
            }
        } catch (error) {
            console.error('加载会话失败:', error);
            // 如果加载失败，使用本地会话或创建新会话
            userSession = localSession;
            // 确保字段存在
            userSession.userGender = userSession.userGender || '';
            userSession.userAge = userSession.userAge || '';
            userSession.userIdentity = userSession.userIdentity || '';
            userSession.sdgGoal = userSession.sdgGoal || '';
            // 回填到表单
            const gEl2 = document.getElementById('userGender'); if (gEl2) gEl2.value = userSession.userGender;
            const aEl2 = document.getElementById('userAge'); if (aEl2) aEl2.value = userSession.userAge;
            const iEl2 = document.getElementById('userIdentity'); if (iEl2) iEl2.value = userSession.userIdentity;
            const sEl2 = document.getElementById('sdgGoal'); if (sEl2) sEl2.value = userSession.sdgGoal;
            currentStep = userSession.currentStep;
            setActiveStep(currentStep);
        }
    } else {
        // 没有本地会话，创建新会话
        await createUserSession();
    }
}

// 填充表单建议
function fillFormSuggestions(suggestions) {
    Object.keys(suggestions).forEach(field => {
        const input = document.getElementById(field);
        if (input && !input.value) {
            input.value = suggestions[field];
            userSession[field] = suggestions[field];
        }
    });
}

// 生成图片（支持字符串或对象参数；可一次生成多图）
async function generateImage(input) {
    // 兼容老用法：传入字符串作为提示词；亦可传入对象 { prompt, n, size, ... }
    const opts = (typeof input === 'string') ? { prompt: input } : (input || {});
    const prompt = (opts.prompt || '').trim();
    if (!prompt) {
        showNotification('请输入图片描述', 'error');
        return;
    }
    
    if (isOfflineMode) {
        showNotification('图片生成功能需要后端服务支持', 'warning');
        addBotMessage(`您想生成图片："${prompt}"。此功能需要启动后端服务并配置DashScope API密钥。请参考README.md了解如何设置。`);
        return;
    }
    
    if (!userSession || !userSession.id) {
        showNotification('会话未初始化，请刷新页面', 'error');
        return;
    }
    
    try {
        showNotification('正在生成图片，请稍候...', 'info');
        
        const response = await fetch(`${API_BASE_URL}/chat/generate-image`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                sessionId: userSession.id,
                prompt,
                stepContext: opts.stepContext || normalizeStepContext(currentStep),
                model: opts.model || 'wanx2.1-t2i-turbo',
                n: Number(opts.n || 1),
                size: opts.size || '512*512',
                style: opts.style || 'auto',
                refImageUrl: opts.refImageUrl,
                refStrength: opts.refStrength,
                refMode: opts.refMode,
                negativePrompt: opts.negativePrompt
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            showNotification('图片生成成功！', 'success');
            
            // 显示生成的图片（优先使用后端本地地址）
            displayGeneratedImages(data.images, prompt);
            
            // 将生成结果写入统一的本地历史键，供 4/5 页读取
            try {
                const urls = Array.isArray(data.images)
                  ? data.images.map(img => {
                        try { return resolveImageUrl(img); } catch (e) { return (img && img.url) || img; }
                    }).filter(Boolean)
                  : [];
                if (urls.length > 0) {
                    // 1) 追加到历史列表（带时间戳与提示词）
                    const historyRaw = localStorage.getItem('critithink_images_history') || '[]';
                    const history = JSON.parse(historyRaw);
                    const ts = Date.now();
                    const items = urls.map(u => ({ url: u, prompt: prompt || '', ts }));
                    const nextHistory = Array.isArray(history) ? history.concat(items) : items;
                    localStorage.setItem('critithink_images_history', JSON.stringify(nextHistory));

                    // 2) 兼容旧键：generatedImages（仅存 URL，去重）
                    const legacyRaw = localStorage.getItem('generatedImages') || '[]';
                    const legacy = JSON.parse(legacyRaw);
                    const merged = Array.isArray(legacy) ? legacy.concat(urls) : urls.slice();
                    const dedup = Array.from(new Set(merged));
                    localStorage.setItem('generatedImages', JSON.stringify(dedup));
                }
            } catch (e) {
                console.warn('写入本地图片历史失败', e);
            }

            // 添加图片消息到聊天
            const imageMessage = `我为您生成了图片：${prompt}`;
            addBotMessage(imageMessage);
            
            // 在聊天中显示图片
            data.images.forEach(image => {
                const url = resolveImageUrl(image);
                addImageToChat(url, prompt);
            });
            try { await savePageSnapshot({ reason: 'generateImage', payload: { prompt } }); } catch (e) {}
        } else {
            throw new Error(data.error || '图片生成失败');
        }
    } catch (error) {
        console.error('生成图片失败:', error);
        showNotification('图片生成失败，请重试', 'error');
    }
}

// 在聊天中显示图片
function addImageToChat(imageUrl, prompt) {
    const chatMessages = document.getElementById('chatMessages');
    const imageDiv = document.createElement('div');
    imageDiv.className = 'message bot-message image-message';
    const isPage4 = typeof location !== 'undefined' && (location.pathname.endsWith('4.html') || location.pathname.endsWith('/4.html'));
    const actionsHtml = isPage4
      ? `<button class="image-action-btn save-btn" title="选择" onclick="selectImage('${imageUrl}')">选择</button>`
      : `<button class="image-action-btn download-btn" title="下载" onclick="downloadImage('${imageUrl}')">下载</button>
         <button class="image-action-btn save-btn" title="选择" onclick="selectImage('${imageUrl}')">选择</button>`;
    imageDiv.innerHTML = `
        <div class="message-avatar">
            <img src="assets/CT.svg" alt="AI头像" class="bot-avatar">
        </div>
        <div class="message-content image-content">
            <div class="image-actions">${actionsHtml}</div>
            <img src="${imageUrl}" alt="${prompt}" class="chat-image" onclick="openImageModal('${imageUrl}', '${prompt}')">
            <p class="image-caption">${prompt}</p>
        </div>
        <div class="message-time">${new Date().toLocaleTimeString()}</div>
    `;
    
    chatMessages.appendChild(imageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// 显示生成的图片
function displayGeneratedImages(images, prompt) {
    const gallery = document.getElementById('imageGallery');
    if (gallery && Array.isArray(images)) {
        images.forEach(img => {
            const url = resolveImageUrl(img);
            const item = document.createElement('div');
            item.style.display = 'flex';
            item.style.flexDirection = 'column';
            item.style.alignItems = 'center';
            item.style.gap = '6px';
            item.classList.add('image-content');
            const isPage4 = typeof location !== 'undefined' && (location.pathname.endsWith('4.html') || location.pathname.endsWith('/4.html'));
            const actionsHtml = isPage4
              ? `<button class="image-action-btn save-btn" title="选择" onclick="selectImage('${url}')">选择</button>`
              : `<button class="image-action-btn download-btn" title="下载" onclick="downloadImage('${url}')">下载</button>
                 <button class="image-action-btn save-btn" title="选择" onclick="selectImage('${url}')">选择</button>`;
            item.innerHTML = `
                <div class="image-actions">${actionsHtml}</div>
                <img src="${url}" alt="${prompt}" style="width: 100%; border-radius: 8px; cursor: pointer;" onclick="openImageModal('${url}', '${prompt}')">
                <span class="caption" style="font-size: 12px; color: #666;">${prompt}</span>
            `;
            gallery.appendChild(item);
        });
    } else {
        console.log('生成的图片:', images);
    }
}

// 生成四图到固定槽位
// 已移除 generateImagesGrid（四图生成）以清理3页固定槽位逻辑

// 打开图片模态框
function openImageModal(imageUrl, prompt) {
    const modal = document.createElement('div');
    modal.className = 'image-modal';
    modal.innerHTML = `
        <div class="image-modal-content">
            <span class="image-modal-close" onclick="closeImageModal()">&times;</span>
            <img src="${imageUrl}" alt="${prompt}" style="max-width: 90%; max-height: 90%;">
            <p style="text-align: center; margin-top: 10px;">${prompt}</p>
        </div>
    `;
    
    document.body.appendChild(modal);
    modal.style.display = 'flex';
}

// 关闭图片模态框
function closeImageModal() {
    const modal = document.querySelector('.image-modal');
    if (modal) {
        modal.remove();
    }
}

// 下载生成的图片（跨域兼容：优先blob下载，失败则新开标签）
async function downloadImage(url) {
    const imageUrl = typeof url === 'string' ? url : resolveImageUrl(url);
    try {
        const res = await fetch(imageUrl, { cache: 'no-cache' });
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = 'generated-image.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
        showNotification('图片已开始下载');
    } catch (e) {
        // 回退：直接打开新标签，用户可手动保存
        window.open(imageUrl, '_blank');
        showNotification('已在新标签打开图片，可手动保存');
    }
}

// 选择图片作为 4.html 的参考预览
function selectImage(url) {
    const imageUrl = typeof url === 'string' ? url : resolveImageUrl(url);
    try {
        localStorage.setItem('selectedReferenceImageUrl', imageUrl);
        // 同步保存到图片库（供 5.html 自动读取展示）
        try {
            if (typeof saveImage === 'function') {
                saveImage(imageUrl);
            } else {
                // 兜底：直接写入默认会话列表
                const session = JSON.parse(localStorage.getItem('critithink_session') || '{}');
                const sid = session && session.id ? session.id : 'default';
                const key = `critithink_saved_${sid}`;
                const existing = JSON.parse(localStorage.getItem(key) || '[]');
                existing.push({ url: imageUrl, ts: Date.now() });
                localStorage.setItem(key, JSON.stringify(existing));
            }
        } catch (e) {
            console.warn('自动保存到图片库失败', e);
        }
        showNotification('已选择并保存到图片库（5.html 可见）');
    } catch (e) {
        console.warn('保存选择图片到本地失败', e);
    }
}

// 保存图片到本地存储（按会话分组）
function saveImage(url, prompt) {
    const imageUrl = typeof url === 'string' ? url : resolveImageUrl(url);
    const key = userSession && userSession.id ? `critithink_saved_${userSession.id}` : 'critithink_saved_default';
    try {
        const existing = JSON.parse(localStorage.getItem(key) || '[]');
        // 去重：若已存在相同 URL，则不重复写入
        const has = existing.some(it => it && it.url === imageUrl);
        if (!has) {
            existing.push({ url: imageUrl, prompt: prompt || '', ts: Date.now() });
            localStorage.setItem(key, JSON.stringify(existing));
        }
        showNotification('已保存图片到本地');
    } catch (err) {
        console.warn('保存图片失败:', err);
        showNotification('保存失败', 'warning');
    }
}

// 生成最终报告
async function generateFinalReport() {
    if (!userSession || !userSession.id) {
        showNotification('会话未初始化，请刷新页面', 'error');
        return;
    }
    
    try {
        showNotification('正在生成报告，请稍候...', 'info');
        
        const response = await fetch(`${API_BASE_URL}/reports/generate/${userSession.id}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        const data = await response.json();
        
        if (data.success) {
            showNotification('报告生成成功！', 'success');
            showFinalReport(data.reportContent);
        } else {
            throw new Error(data.error || '报告生成失败');
        }
    } catch (error) {
        console.error('生成报告失败:', error);
        showNotification('报告生成失败，请重试', 'error');
    }
}

// 显示最终报告
function showFinalReport(report) {
    // 创建报告模态框
    const modal = document.createElement('div');
    modal.className = 'report-modal';
    modal.innerHTML = `
        <div class="report-content">
            <div class="report-header">
                <h2>设计思维报告</h2>
                <button class="close-btn">&times;</button>
            </div>
            <div class="report-body">
                ${report}
            </div>
            <div class="report-actions">
                <button class="btn-primary download-btn">下载报告</button>
                <button class="btn-secondary share-btn">分享报告</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    // 绑定关闭事件
    modal.querySelector('.close-btn').addEventListener('click', () => {
        modal.remove();
    });
    
    // 绑定下载事件
    modal.querySelector('.download-btn').addEventListener('click', () => {
        downloadReport(report);
    });
}

// 下载报告
function downloadReport(report) {
    const blob = new Blob([report], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `设计思维报告_${userSession.productName || '未命名'}_${new Date().toISOString().split('T')[0]}.html`;
    a.click();
    URL.revokeObjectURL(url);
}

// 显示通知
function showNotification(message) {
    const notification = document.createElement('div');
    notification.className = 'notification';
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #6B76FF;
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        z-index: 1000;
        animation: slideIn 0.3s ease;
    `;
    
    document.body.appendChild(notification);
    
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// 防抖函数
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

// 添加CSS动画
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    
    @keyframes slideOut {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(100%); opacity: 0; }
    }
    
    .report-modal {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.5);
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 1000;
    }
    
    .report-content {
        background: white;
        border-radius: 15px;
        width: 90%;
        max-width: 800px;
        max-height: 90%;
        overflow: hidden;
        display: flex;
        flex-direction: column;
    }
    
    .report-header {
        padding: 20px;
        border-bottom: 1px solid #eee;
        display: flex;
        justify-content: space-between;
        align-items: center;
    }
    
    .report-body {
        padding: 20px;
        overflow-y: auto;
        flex: 1;
    }
    
    .report-actions {
        padding: 20px;
        border-top: 1px solid #eee;
        display: flex;
        gap: 15px;
        justify-content: center;
    }
    
    .close-btn {
        background: none;
        border: none;
        font-size: 24px;
        cursor: pointer;
        color: #999;
    }
    
    .close-btn:hover {
        color: #333;
    }
    
    .image-modal {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.8);
        display: none;
        justify-content: center;
        align-items: center;
        z-index: 1001;
    }
    
    .image-modal-content {
        position: relative;
        text-align: center;
    }
    
    .image-modal-close {
        position: absolute;
        top: -30px;
        right: -30px;
        color: white;
        font-size: 30px;
        cursor: pointer;
        background: rgba(0, 0, 0, 0.5);
        border-radius: 50%;
        width: 40px;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    
    .image-message .message-content {
        max-width: 80%;
    }
    .chat-image {
        width: 100%;
        max-width: 100%;
        border-radius: 8px;
        cursor: pointer;
    }
    .image-caption {
        margin-top: 8px;
        font-size: 0.9em;
        color: #666;
    }
    /* 生成图片上的右上操作按钮（侧栏图库与聊天图片通用） */
    .image-content { position: relative; }
    .image-actions {
      position: absolute;
      top: 8px;
      right: 8px;
      display: flex;
      gap: 6px;
      z-index: 3;
    }
    .image-action-btn {
      font-size: 12px;
      line-height: 1;
      padding: 6px 10px;
      border: 1px solid #D9D9D9;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.92);
      color: #333;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0,0,0,0.12);
    }
    .image-action-btn:hover { background: #F5F5F5; }
`;
document.head.appendChild(style);
// 页面快照保存助手：在关键交互后将页面状态保存到后端或本地
async function savePageSnapshot(meta) {
    try {
        const sessionId = (userSession && userSession.id) ? userSession.id : null;
        if (!sessionId) return;
        const stepContext = (typeof normalizeStepContext === 'function') ? normalizeStepContext(currentStep) : (currentStep || 'emerge');
        const pagePath = (typeof location !== 'undefined' && location.pathname) ? location.pathname : 'unknown';
        const payload = (meta && meta.payload) ? meta.payload : {
            reason: meta && meta.reason,
            form: {
                productName: userSession.productName || '',
                productForm: userSession.productForm || '',
                productFunction: userSession.productFunction || '',
                userGender: userSession.userGender || '',
                userAge: userSession.userAge || '',
                userIdentity: userSession.userIdentity || '',
                sdgGoal: userSession.sdgGoal || ''
            },
            chat: Array.isArray(chatHistory) ? chatHistory.slice(Math.max(0, chatHistory.length - 20)) : [],
            images: JSON.parse(localStorage.getItem('critithink_images_history') || '[]').slice(-10)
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
        console.warn('保存页面快照失败', e);
    }
}
// 解析图片显示地址：优先使用后端本地静态路径，兼容多种后端键名
function resolveImageUrl(img) {
    try {
        // 字符串直接返回
        if (typeof img === 'string') return img;

        const serverBase = (window.API_BASE_URL || '').replace(/\/?api$/, '');
        // 优先使用后端提供的绝对地址
        if (img && img.absoluteUrl) return img.absoluteUrl;
        // 其次尝试后端相对路径（需要拼接服务地址）
        if (img && img.relativePath) return `${serverBase}/${String(img.relativePath).replace(/^\//, '')}`;
        // 兼容不同字段命名
        if (img && img.imageUrl) return img.imageUrl;
        if (img && img.image_url) return img.image_url;
        if (img && img.url) return img.url;
        return '';
    } catch (e) {
        // 兜底处理：尽量返回常见字段
        try { return (img && (img.absoluteUrl || img.imageUrl || img.image_url || img.url)) || ''; } catch (_) { return ''; }
    }
}
