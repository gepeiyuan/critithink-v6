const axios = require('axios');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

class AIService {
    constructor() {
        this.apiKey = process.env.DASHSCOPE_API_KEY;
        this.baseUrl = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis';
        // 新增：对话问答模型配置
        this.chatBaseUrl = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation';
        this.chatModel = process.env.CHAT_MODEL || 'qwen-turbo';
        this.headers = {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
            'X-DashScope-Async': 'enable'
        };
        // 对话接口不需要异步头
        this.chatHeaders = {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json'
        };
        this.maxRetries = 3;
        this.retryDelay = 2000; // 2秒
    }

    // 生成图片
    async generateImage(options = {}) {
        const {
            prompt,
            model = 'wanx2.1-t2i-turbo',
            n = 1,
            size = '512*512',
            style = 'auto',
            sessionId,
            stepContext,
            // img2img/参考图增强参数
            refImageUrl,
            refStrength,
            refMode,
            negativePrompt,
            skipDownload = true
        } = options;

        if (!this.apiKey) {
            throw new Error('DASHSCOPE_API_KEY 未配置');
        }

        if (!prompt) {
            throw new Error('prompt 参数是必需的');
        }

        try {
            // 构建请求参数（支持参考图与反向提示词）
            const payload = this.buildPayload({ model, prompt, n, size, style, refImageUrl, refStrength, refMode, negativePrompt });
            
            // 提交任务
            const taskId = await this.submitTask(payload);
            
            // 轮询任务状态
            const result = await this.pollTaskStatus(taskId);
            
            // 根据配置选择是否下载图片（下载会阻塞响应）
            const savedImages = skipDownload
                ? (result.output.results || []).map((r, i) => ({
                    url: r.url,
                    localPath: null,
                    fileName: null,
                    relativePath: null
                }))
                : await this.downloadImages(result.output.results, sessionId, stepContext);
            
            return {
                success: true,
                taskId,
                images: savedImages,
                prompt,
                model,
                generationParams: {
                    n,
                    size,
                    style,
                    ...(refImageUrl ? { refImageUrl } : {}),
                    ...(typeof refStrength === 'number' ? { refStrength } : {}),
                    ...(refMode ? { refMode } : {}),
                    ...(negativePrompt ? { negativePrompt } : {})
                }
            };
        } catch (error) {
            console.error('图片生成失败:', error);
            throw new Error(`图片生成失败: ${error.message}`);
        }
    }

    // 构建请求载荷
    buildPayload({ model, prompt, n, size, style, refImageUrl, refStrength, refMode, negativePrompt }) {
        const basePayload = {
            model: model,
            input: {
                prompt: prompt
            },
            parameters: {
                n: n,
                size: size
            }
        };

        // 反向提示词（可选）
        if (negativePrompt && typeof negativePrompt === 'string' && negativePrompt.trim()) {
            basePayload.input.negative_prompt = negativePrompt.trim();
        }

        // 参考图 img2img（text2image 支持参考图）
        if (refImageUrl && typeof refImageUrl === 'string' && refImageUrl.startsWith('http')) {
            // 注意：ref_image 必须为公网可访问的URL（DashScope侧可下载）
            basePayload.input.ref_image = refImageUrl;
            // 可选强度与模式
            if (typeof refStrength === 'number') {
                basePayload.parameters.ref_strength = refStrength; // 常见范围 [0,1]
            }
            if (refMode && (refMode === 'repaint' || refMode === 'refonly')) {
                basePayload.parameters.ref_mode = refMode; // 内容重绘/仅参考风格
            }
        }

        // 根据模型类型调整参数
        if (model === 'wanx-v1') {
            if (style && style !== 'auto') {
                basePayload.parameters.style = style;
            }
        } else if (model === 'wanx2.1-t2i-turbo') {
            // wanx2.1-t2i-turbo 模型的特殊参数
            basePayload.parameters.seed = Math.floor(Math.random() * 1000000);
        }

        return basePayload;
    }

    // 提交任务
    async submitTask(payload) {
        let attempt = 0;
        const maxRetries = this.maxRetries;
        while (attempt <= maxRetries) {
            try {
                const response = await axios.post(this.baseUrl, payload, {
                    headers: this.headers,
                    timeout: 30000
                });

                if (response.data.output && response.data.output.task_id) {
                    return response.data.output.task_id;
                } else {
                    throw new Error('任务提交失败，未获取到task_id');
                }
            } catch (error) {
                const status = error.response?.status;
                const errorMsg = error.response?.data?.message || error.message || '任务提交失败';
                const isRateLimited = status === 429 || /rate limit|too many requests/i.test(String(errorMsg));

                if (isRateLimited && attempt < maxRetries) {
                    const delay = this.retryDelay * Math.pow(2, attempt) + Math.floor(Math.random() * 500);
                    console.warn(`DashScope 限流，${delay}ms后重试 (attempt ${attempt + 1}/${maxRetries})`);
                    await this.sleep(delay);
                    attempt++;
                    continue;
                }
                if (error.response) {
                    throw new Error(`API错误: ${errorMsg}`);
                }
                throw error;
            }
        }
        throw new Error('API错误: Requests rate limit exceeded, 请稍后再试');
    }

    // 轮询任务状态
    async pollTaskStatus(taskId) {
        const statusUrl = `https://dashscope.aliyuncs.com/api/v1/tasks/${taskId}`;
        let attempts = 0;
        const maxAttempts = 60; // 最多等待5分钟

        while (attempts < maxAttempts) {
            try {
                const response = await axios.get(statusUrl, {
                    headers: {
                        'Authorization': `Bearer ${this.apiKey}`
                    },
                    timeout: 10000
                });

                const status = response.data.output?.task_status;

                if (status === 'SUCCEEDED') {
                    return response.data;
                } else if (status === 'FAILED') {
                    const errorMsg = response.data.output?.message || '任务执行失败';
                    throw new Error(`任务失败: ${errorMsg}`);
                } else if (status === 'PENDING' || status === 'RUNNING') {
                    // 继续等待（缩短轮询间隔以更快获取结果）
                    await this.sleep(3000); // 等待3秒
                    attempts++;
                } else {
                    throw new Error(`未知任务状态: ${status}`);
                }
            } catch (error) {
                if (error.message.includes('任务失败') || error.message.includes('未知任务状态')) {
                    throw error;
                }
                // DashScope 任务状态查询也可能出现限流
                const status = error.response?.status;
                const errorMsg = error.response?.data?.message || error.message || '';
                const isRateLimited = status === 429 || /rate limit|too many requests/i.test(String(errorMsg));
                if (isRateLimited) {
                    const delay = 5000 + Math.floor(Math.random() * 500);
                    console.warn(`任务状态查询限流，${delay}ms后重试`);
                    await this.sleep(delay);
                    continue;
                }
                attempts++;
                if (attempts >= maxAttempts) {
                    throw new Error('任务状态查询超时');
                }
                
                await this.sleep(3000);
            }
        }

        throw new Error('任务执行超时');
    }

    // 下载并保存图片
    async downloadImages(results, sessionId, stepContext) {
        const savedImages = [];
        const imageDir = path.join(__dirname, '..', 'uploads', 'images', sessionId || 'default');

        // 确保目录存在
        if (!fs.existsSync(imageDir)) {
            fs.mkdirSync(imageDir, { recursive: true });
        }

        for (let i = 0; i < results.length; i++) {
            const imageUrl = results[i].url;
            const fileName = `${stepContext || 'generated'}_${Date.now()}_${i + 1}.png`;
            const filePath = path.join(imageDir, fileName);

            try {
                const response = await axios.get(imageUrl, {
                    responseType: 'stream',
                    timeout: 30000
                });

                const writer = fs.createWriteStream(filePath);
                response.data.pipe(writer);

                await new Promise((resolve, reject) => {
                    writer.on('finish', resolve);
                    writer.on('error', reject);
                });

                savedImages.push({
                    url: imageUrl,
                    localPath: filePath,
                    fileName: fileName,
                    relativePath: path.relative(path.join(__dirname, '..'), filePath)
                });
            } catch (error) {
                console.error(`下载图片失败 ${imageUrl}:`, error);
                // 即使下载失败，也保存URL
                savedImages.push({
                    url: imageUrl,
                    localPath: null,
                    fileName: null,
                    error: error.message
                });
            }
        }

        return savedImages;
    }

    // 生成聊天回复（改为调用问答对话模型）
    async generateChatResponse(message, context = {}) {
        const { currentStep, userSession, chatHistory } = context;
        const forceLocal = process.env.CHAT_FORCE_LOCAL === 'true';

        if (forceLocal) {
            return this.generateRuleBasedResponse(message, currentStep, userSession);
        }
        // 本地开发/测试环境回退：未配置 API key 时使用规则引擎回复
        if (!this.apiKey) {
            return this.generateRuleBasedResponse(message, currentStep, userSession);
        }

        // 根据当前步骤设置系统提示（与前端步骤保持一致）
        const stepPrompts = {
            emerge: '你是设计思维导师，帮助用户探索和定义问题，聚焦核心需求与机会。',
            empathy: '你是用户研究专家，围绕目标用户的痛点与需求展开同理心分析。',
            practice: '你是原型与实验教练，指导用户进行快速试错与验证。',
            refine: '你是体验优化顾问，帮助用户迭代细化方案与交互细节。',
            elaborate: '你是方案阐述助理，明确价值主张与实现路径并梳理论证。',
            expand: '你是产品策略顾问，思考扩展性、商业模式与未来演进方向。'
        };
        const systemPrompt = stepPrompts[currentStep] || '你是AI设计助手，为用户提供专业的设计建议和指导。';

        // 将历史记录转换为对话消息格式（保留最近10条）
        const recent = Array.isArray(chatHistory) ? chatHistory.slice(-10) : [];
        const historyMessages = recent.map(m => ({
            role: m.message_type === 'user' ? 'user' : 'assistant',
            content: m.message_content || m.content || m.message || ''
        }));

        const messages = [
            { role: 'system', content: systemPrompt },
            ...historyMessages,
            { role: 'user', content: message }
        ];

        const payload = {
            model: this.chatModel,
            input: { messages },
            parameters: { result_format: 'message' }
        };

        try {
            const response = await axios.post(this.chatBaseUrl, payload, {
                headers: this.chatHeaders,
                timeout: 30000
            });

            // 解析返回内容（兼容不同返回结构）
            const output = response.data && response.data.output ? response.data.output : null;
            let assistantText = '';
            if (output?.choices?.[0]?.message?.content) {
                assistantText = output.choices[0].message.content;
            } else if (output?.text) {
                assistantText = output.text;
            } else if (response.data?.result) {
                assistantText = response.data.result;
            } else {
                assistantText = JSON.stringify(response.data);
            }

            return assistantText;
        } catch (error) {
            const apiMsg = error.response?.data?.message || error.response?.data || error.message;
            console.error('对话模型调用失败, 将回退到本地规则回复:', apiMsg);
            // 失败回退：除非显式禁用，默认回退到本地规则回复以保证并发压测稳定
            const disableFallback = process.env.CHAT_FALLBACK_ON_ERROR === 'false';
            if (!disableFallback) {
                return this.generateRuleBasedResponse(message, currentStep, userSession);
            }
            throw new Error(`对话模型调用失败: ${apiMsg}`);
        }
    }

    // 基于规则的回复生成（可以后续替换为更高级的对话模型）
    generateRuleBasedResponse(message, currentStep, userSession) {
        const responses = {
            emerge: [
                '很有趣的想法！让我们深入探讨一下这个问题的核心。你觉得现有的解决方案有什么不足之处？',
                '这个痛点很值得关注。能告诉我更多关于你遇到这个问题的具体场景吗？',
                '好的观察！让我们从用户的角度来思考，什么样的解决方案会让他们感到惊喜？'
            ],
            empathy: [
                '了解用户的真实需求很重要。你觉得目标用户在使用现有产品时最大的困扰是什么？',
                '让我们换位思考一下，如果你是用户，你最希望产品能解决什么问题？',
                '用户的情感需求也很重要，除了功能性需求，他们还希望获得什么样的体验？'
            ],
            practice: [
                '现在让我们开始动手实践！你打算如何验证这个设计想法？',
                '原型制作是个好方法。你觉得应该从哪个核心功能开始？',
                '用户测试能帮我们发现问题。你计划如何收集用户反馈？'
            ],
            refine: [
                '设计的细节很重要。让我们看看如何优化用户体验？',
                '这个功能很不错！我们可以考虑如何让它更加直观易用。',
                '从可用性来看，还有哪些地方可以改进？'
            ],
            elaborate: [
                '让我们详细梳理一下整个设计方案。你觉得最核心的价值主张是什么？',
                '技术实现方面需要考虑哪些因素？',
                '这个设计如何与用户的日常使用场景结合？'
            ],
            expand: [
                '很棒的设计！让我们思考一下如何扩展到更大的市场。',
                '商业模式也很重要，你觉得这个产品的盈利点在哪里？',
                '未来还可以增加哪些功能来提升竞争力？'
            ]
        };

        const stepResponses = responses[currentStep] || responses.emerge;
        const randomResponse = stepResponses[Math.floor(Math.random() * stepResponses.length)];
        
        return randomResponse;
    }

    // 工具函数：延时
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    // 验证API密钥
    async validateApiKey() {
        try {
            const testPayload = {
                model: 'wanx-v1',
                input: {
                    prompt: 'test'
                },
                parameters: {
                    n: 1,
                    size: '512*512'
                }
            };

            await axios.post(this.baseUrl, testPayload, {
                headers: this.headers,
                timeout: 10000
            });

            return true;
        } catch (error) {
            console.error('API密钥验证失败:', error.response?.data || error.message);
            return false;
        }
    }
}

module.exports = new AIService();
