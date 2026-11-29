const express = require('express');
const { body, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');
const database = require('../database');

const router = express.Router();

// 创建新会话
router.post('/create', async (req, res) => {
    try {
        const sessionId = uuidv4();
        
        await database.run(
            'INSERT INTO user_sessions (id) VALUES (?)',
            [sessionId]
        );

        // 初始化步骤进度
        const steps = ['emerge', 'empathy', 'practice', 'refine', 'elaborate', 'expand'];
        for (const step of steps) {
            await database.run(
                'INSERT INTO step_progress (session_id, step_name) VALUES (?, ?)',
                [sessionId, step]
            );
        }

        res.json({
            success: true,
            sessionId,
            message: '会话创建成功'
        });
    } catch (error) {
        console.error('创建会话失败:', error);
        res.status(500).json({
            success: false,
            error: '创建会话失败'
        });
    }
});

// 获取会话信息
router.get('/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;
        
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

        // 获取步骤进度
        const stepProgress = await database.all(
            'SELECT * FROM step_progress WHERE session_id = ? ORDER BY created_at',
            [sessionId]
        );

        // 获取聊天历史
        const chatHistory = await database.all(
            'SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at',
            [sessionId]
        );

        res.json({
            success: true,
            session: {
                ...session,
                stepProgress,
                chatHistory
            }
        });
    } catch (error) {
        console.error('获取会话失败:', error);
        res.status(500).json({
            success: false,
            error: '获取会话失败'
        });
    }
});

// 更新会话数据
router.put('/:sessionId', [
    body('currentStep').optional().isIn(['emerge', 'empathy', 'practice', 'refine', 'elaborate', 'expand']),
    body('productName').optional().isLength({ max: 100 }),
    body('productForm').optional().isLength({ max: 200 }),
    body('productFunction').optional().isLength({ max: 500 }),
    // 第二页用户画像字段
    body('targetAudience').optional().isLength({ max: 500 }),
    body('behavioralCharacteristics').optional().isLength({ max: 500 }),
    body('consumptionBehavior').optional().isLength({ max: 500 }),
    body('mediaHabits').optional().isLength({ max: 500 }),
    body('painPoints').optional().isLength({ max: 500 }),
    body('cognitivePreferences').optional().isLength({ max: 500 })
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

        const { sessionId } = req.params;
        const updateData = req.body;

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

        // 构建更新SQL
        const updateFields = [];
        const updateValues = [];

        const fieldMapping = {
            currentStep: 'current_step',
            productName: 'product_name',
            productForm: 'product_form',
            productFunction: 'product_function',
            userPain: 'user_pain',
            userNeeds: 'user_needs',
            userPersona: 'user_persona',
            // 第二页用户画像字段
            targetAudience: 'target_audience',
            behavioralCharacteristics: 'behavioral_characteristics',
            consumptionBehavior: 'consumption_behavior',
            mediaHabits: 'media_habits',
            painPoints: 'pain_points',
            cognitivePreferences: 'cognitive_preferences',
            designConcept: 'design_concept',
            visualStyle: 'visual_style',
            keyFeatures: 'key_features',
            designDetails: 'design_details',
            userInterface: 'user_interface',
            interaction: 'interaction',
            finalDesign: 'final_design',
            designRationale: 'design_rationale',
            advantages: 'advantages',
            productReport: 'product_report',
            marketAnalysis: 'market_analysis',
            implementation: 'implementation',
            isCompleted: 'is_completed'
        };

        for (const [key, value] of Object.entries(updateData)) {
            if (fieldMapping[key] && value !== undefined) {
                updateFields.push(`${fieldMapping[key]} = ?`);
                updateValues.push(value);
            }
        }

        if (updateFields.length === 0) {
            return res.status(400).json({
                success: false,
                error: '没有有效的更新字段'
            });
        }

        // 添加更新时间
        updateFields.push('updated_at = CURRENT_TIMESTAMP');
        updateValues.push(sessionId);

        const sql = `UPDATE user_sessions SET ${updateFields.join(', ')} WHERE id = ?`;
        await database.run(sql, updateValues);

        // 如果更新了当前步骤，同时更新步骤进度
        if (updateData.currentStep) {
            await database.run(
                `UPDATE step_progress 
                 SET is_completed = CASE 
                     WHEN step_name = ? THEN TRUE 
                     ELSE is_completed 
                 END,
                 completed_at = CASE 
                     WHEN step_name = ? AND completed_at IS NULL THEN CURRENT_TIMESTAMP 
                     ELSE completed_at 
                 END
                 WHERE session_id = ?`,
                [updateData.currentStep, updateData.currentStep, sessionId]
            );
        }

        res.json({
            success: true,
            message: '会话更新成功'
        });
    } catch (error) {
        console.error('更新会话失败:', error);
        res.status(500).json({
            success: false,
            error: '更新会话失败'
        });
    }
});

// 删除会话
router.delete('/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;

        const result = await database.run(
            'DELETE FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        if (result.changes === 0) {
            return res.status(404).json({
                success: false,
                error: '会话不存在'
            });
        }

        res.json({
            success: true,
            message: '会话删除成功'
        });
    } catch (error) {
        console.error('删除会话失败:', error);
        res.status(500).json({
            success: false,
            error: '删除会话失败'
        });
    }
});

// 获取所有会话列表（用于管理）
router.get('/', async (req, res) => {
    try {
        const { page = 1, limit = 20, completed } = req.query;
        const offset = (page - 1) * limit;

        let whereClause = '';
        const params = [];

        if (completed !== undefined) {
            whereClause = 'WHERE is_completed = ?';
            params.push(completed === 'true');
        }

        const sessions = await database.all(
            `SELECT id, created_at, updated_at, current_step, product_name, is_completed 
             FROM user_sessions 
             ${whereClause}
             ORDER BY updated_at DESC 
             LIMIT ? OFFSET ?`,
            [...params, parseInt(limit), offset]
        );

        const totalCount = await database.get(
            `SELECT COUNT(*) as count FROM user_sessions ${whereClause}`,
            params
        );

        res.json({
            success: true,
            sessions,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: totalCount.count,
                totalPages: Math.ceil(totalCount.count / limit)
            }
        });
    } catch (error) {
        console.error('获取会话列表失败:', error);
        res.status(500).json({
            success: false,
            error: '获取会话列表失败'
        });
    }
});

// 完成步骤
router.post('/:sessionId/complete-step', [
    body('stepName').isIn(['emerge', 'empathy', 'practice', 'refine', 'elaborate', 'expand']),
    body('completionData').optional().isObject()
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

        const { sessionId } = req.params;
        const { stepName, completionData } = req.body;

        await database.run(
            `UPDATE step_progress 
             SET is_completed = TRUE, 
                 completion_data = ?, 
                 completed_at = CURRENT_TIMESTAMP 
             WHERE session_id = ? AND step_name = ?`,
            [JSON.stringify(completionData || {}), sessionId, stepName]
        );

        res.json({
            success: true,
            message: '步骤完成标记成功'
        });
    } catch (error) {
        console.error('标记步骤完成失败:', error);
        res.status(500).json({
            success: false,
            error: '标记步骤完成失败'
        });
    }
});

// 页面快照保存
router.post('/:sessionId/snapshot', [
    body('stepContext').optional().isIn(['emerge', 'empathy', 'practice', 'refine', 'elaborate', 'expand']),
    body('pagePath').optional().isLength({ max: 200 }),
    body('payload').optional().isObject()
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ success: false, error: '输入数据验证失败', details: errors.array() });
        }
        const { sessionId } = req.params;
        const { stepContext, pagePath, payload } = req.body;

        const exists = await database.get('SELECT id FROM user_sessions WHERE id = ?', [sessionId]);
        if (!exists) {
            return res.status(404).json({ success: false, error: '会话不存在' });
        }

        const result = await database.run(
            'INSERT INTO snapshots (session_id, step_context, page_path, payload) VALUES (?, ?, ?, ?)',
            [sessionId, stepContext || null, pagePath || null, JSON.stringify(payload || {})]
        );

        res.json({ success: true, id: result.id });
    } catch (error) {
        console.error('保存快照失败:', error);
        res.status(500).json({ success: false, error: '保存快照失败' });
    }
});

// 页面快照列表/最新
router.get('/:sessionId/snapshot', async (req, res) => {
    try {
        const { sessionId } = req.params;
        const { step, limit = 10, offset = 0, latest } = req.query;

        const exists = await database.get('SELECT id FROM user_sessions WHERE id = ?', [sessionId]);
        if (!exists) {
            return res.status(404).json({ success: false, error: '会话不存在' });
        }

        const nLimit = parseInt(limit);
        const nOffset = parseInt(offset);
        let snapshots;
        if (latest === 'true') {
            if (step) {
                const row = await database.get(
                    'SELECT id, session_id, step_context, page_path, payload, created_at FROM snapshots WHERE session_id = ? AND step_context = ? ORDER BY created_at DESC LIMIT 1 OFFSET 0',
                    [sessionId, step]
                );
                snapshots = row ? [row] : [];
            } else {
                const row = await database.get(
                    'SELECT id, session_id, step_context, page_path, payload, created_at FROM snapshots WHERE session_id = ? ORDER BY created_at DESC LIMIT 1 OFFSET 0',
                    [sessionId]
                );
                snapshots = row ? [row] : [];
            }
        } else if (step) {
            snapshots = await database.all(
                'SELECT id, session_id, step_context, page_path, payload, created_at FROM snapshots WHERE session_id = ? AND step_context = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
                [sessionId, step, nLimit, nOffset]
            );
        } else {
            snapshots = await database.all(
                'SELECT id, session_id, step_context, page_path, payload, created_at FROM snapshots WHERE session_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
                [sessionId, nLimit, nOffset]
            );
        }

        res.json({ success: true, snapshots });
    } catch (error) {
        console.error('获取快照失败:', error);
        res.status(500).json({ success: false, error: '获取快照失败' });
    }
});

module.exports = router;