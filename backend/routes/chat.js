const express = require('express');
const { body, validationResult } = require('express-validator');
const database = require('../database');
const aiService = require('../services/aiService');

const router = express.Router();

// 发送聊天消息
router.post('/message', [
    body('sessionId').isUUID(),
    body('message').isLength({ min: 1, max: 1000 }),
    body('stepContext').optional().isIn(['emerge', 'empathy', 'practice', 'refine', 'elaborate', 'expand'])
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                success: false,
                error: '输入数据验证失败',
                details: errors.array()
            });
        }

        const { sessionId, message, stepContext } = req.body;

        // 检查会话是否存在
        const session = await database.get(
            'SELECT * FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        if (!session) {
            return res.status(404).json({
                success: false,
                error: '会话不存在'
            });
        }

        // 保存用户消息
        await database.run(
            'INSERT INTO chat_messages (session_id, message_type, message_content, step_context) VALUES (?, ?, ?, ?)',
            [sessionId, 'user', message, stepContext || session.current_step]
        );

        // 获取聊天历史（最近10条消息）
        const chatHistory = await database.all(
            'SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at DESC LIMIT 10',
            [sessionId]
        );

        // 生成AI回复
        const aiResponse = await aiService.generateChatResponse(message, {
            currentStep: stepContext || session.current_step,
            userSession: session,
            chatHistory: chatHistory.reverse() // 按时间正序
        });

        // 保存AI回复
        await database.run(
            'INSERT INTO chat_messages (session_id, message_type, message_content, step_context) VALUES (?, ?, ?, ?)',
            [sessionId, 'bot', aiResponse, stepContext || session.current_step]
        );

        res.json({
            success: true,
            userMessage: {
                type: 'user',
                content: message,
                timestamp: new Date().toISOString()
            },
            botMessage: {
                type: 'bot',
                content: aiResponse,
                timestamp: new Date().toISOString()
            }
        });
    } catch (error) {
        console.error('发送消息失败:', error);
        res.status(500).json({
            success: false,
            error: '发送消息失败',
            details: error?.message || String(error)
        });
    }
});

// 获取聊天历史
router.get('/history/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;
        const { limit = 50, offset = 0 } = req.query;

        // 检查会话是否存在
        const session = await database.get(
            'SELECT id FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        if (!session) {
            return res.status(404).json({
                success: false,
                error: '会话不存在'
            });
        }

        const messages = await database.all(
            `SELECT id, message_type, message_content, step_context, created_at 
             FROM chat_messages 
             WHERE session_id = ? 
             ORDER BY created_at ASC 
             LIMIT ? OFFSET ?`,
            [sessionId, parseInt(limit), parseInt(offset)]
        );

        const totalCount = await database.get(
            'SELECT COUNT(*) as count FROM chat_messages WHERE session_id = ?',
            [sessionId]
        );

        res.json({
            success: true,
            messages: messages.map(msg => ({
                id: msg.id,
                type: msg.message_type,
                content: msg.message_content,
                stepContext: msg.step_context,
                timestamp: msg.created_at
            })),
            pagination: {
                limit: parseInt(limit),
                offset: parseInt(offset),
                total: totalCount.count
            }
        });
    } catch (error) {
        console.error('获取聊天历史失败:', error);
        res.status(500).json({
            success: false,
            error: '获取聊天历史失败'
        });
    }
});

// 生成图片
router.post('/generate-image', [
    body('sessionId').isUUID(),
    body('prompt').isLength({ min: 1, max: 500 }),
    body('stepContext').optional().isIn(['emerge', 'empathy', 'practice', 'refine', 'elaborate', 'expand']),
    body('model').optional().isIn(['wanx-v1', 'wanx2.1-t2i-turbo']),
    body('n').optional().isInt({ min: 1, max: 4 }),
    // 与 DashScope 实际支持的尺寸保持一致，避免后续 API 失败
    body('size').optional().isIn(['512*512', '1024*1024', '720*1280', '1280*720', '768*1152']),
    body('style').optional().isString(),
    // img2img / 参考图可选参数
    body('refImageUrl').optional().isURL(),
    body('refStrength').optional().isFloat({ min: 0, max: 1 }),
    body('refMode').optional().isIn(['repaint', 'refonly']),
    body('negativePrompt').optional().isLength({ max: 500 })
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                success: false,
                error: '输入数据验证失败',
                details: errors.array()
            });
        }

        const {
            sessionId,
            prompt,
            stepContext,
            model = 'wanx-v1',
            n = 1,
            size = '1024*1024',
            style = 'auto',
            refImageUrl,
            refStrength,
            refMode,
            negativePrompt
        } = req.body;

        // 检查会话是否存在
        const session = await database.get(
            'SELECT id, current_step FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        if (!session) {
            return res.status(404).json({
                success: false,
                error: '会话不存在'
            });
        }

        // 生成图片
        const result = await aiService.generateImage({
            prompt,
            model,
            n,
            size,
            style,
            sessionId,
            stepContext: stepContext || session.current_step,
            refImageUrl,
            refStrength,
            refMode,
            negativePrompt,
            // 跳过后端下载以加快响应速度
            skipDownload: true
        });

        // 保存图片记录到数据库
        for (const image of result.images) {
            await database.run(
                `INSERT INTO generated_images 
                 (session_id, step_context, prompt, image_url, image_path, model_used, generation_params) 
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    sessionId,
                    stepContext || session.current_step,
                    prompt,
                    image.url,
                    image.localPath,
                    model,
                    JSON.stringify(result.generationParams)
                ]
            );
        }

        res.json({
            success: true,
            taskId: result.taskId,
            images: result.images.map(img => {
                const serverBase = `${req.protocol}://${req.get('host')}`;
                const abs = img.relativePath ? `${serverBase}/${img.relativePath.replace(/^\\/,'')}` : undefined;
                return {
                    url: img.url,
                    fileName: img.fileName,
                    relativePath: img.relativePath,
                    absoluteUrl: abs
                };
            }),
            prompt,
            model,
            generationParams: result.generationParams
        });
    } catch (error) {
        console.error('生成图片失败:', error);
        res.status(500).json({
            success: false,
            error: error.message || '生成图片失败'
        });
    }
});

// 获取会话的生成图片历史
router.get('/images/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;
        const { stepContext, limit = 20 } = req.query;

        // 检查会话是否存在
        const session = await database.get(
            'SELECT id FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        if (!session) {
            return res.status(404).json({
                success: false,
                error: '会话不存在'
            });
        }

        let whereClause = 'WHERE session_id = ?';
        const params = [sessionId];

        if (stepContext) {
            whereClause += ' AND step_context = ?';
            params.push(stepContext);
        }

        const images = await database.all(
            `SELECT id, step_context, prompt, image_url, image_path, model_used, generation_params, created_at
             FROM generated_images 
             ${whereClause}
             ORDER BY created_at DESC 
             LIMIT ?`,
            [...params, parseInt(limit)]
        );

        res.json({
            success: true,
            images: images.map(img => ({
                id: img.id,
                stepContext: img.step_context,
                prompt: img.prompt,
                imageUrl: img.image_url,
                imagePath: img.image_path,
                modelUsed: img.model_used,
                generationParams: img.generation_params ? JSON.parse(img.generation_params) : {},
                createdAt: img.created_at
            }))
        });
    } catch (error) {
        console.error('获取图片历史失败:', error);
        res.status(500).json({
            success: false,
            error: '获取图片历史失败'
        });
    }
});

// 清除聊天历史
router.delete('/history/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;

        // 检查会话是否存在
        const session = await database.get(
            'SELECT id FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        if (!session) {
            return res.status(404).json({
                success: false,
                error: '会话不存在'
            });
        }

        const result = await database.run(
            'DELETE FROM chat_messages WHERE session_id = ?',
            [sessionId]
        );

        res.json({
            success: true,
            message: `已清除 ${result.changes} 条聊天记录`
        });
    } catch (error) {
        console.error('清除聊天历史失败:', error);
        res.status(500).json({
            success: false,
            error: '清除聊天历史失败'
        });
    }
});

module.exports = router;
