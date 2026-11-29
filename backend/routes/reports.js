const express = require('express');
const { body, validationResult } = require('express-validator');
const database = require('../database');

const router = express.Router();

// 生成最终报告
router.post('/generate/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;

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

        // 获取步骤进度
        const stepProgress = await database.all(
            'SELECT * FROM step_progress WHERE session_id = ? ORDER BY created_at',
            [sessionId]
        );

        // 获取生成的图片
        const images = await database.all(
            'SELECT * FROM generated_images WHERE session_id = ? ORDER BY created_at',
            [sessionId]
        );

        // 生成报告内容
        const reportContent = generateReportHTML(session, stepProgress, images);

        // 保存或更新报告
        const existingReport = await database.get(
            'SELECT id FROM final_reports WHERE session_id = ?',
            [sessionId]
        );

        if (existingReport) {
            await database.run(
                'UPDATE final_reports SET report_content = ?, generated_at = CURRENT_TIMESTAMP WHERE session_id = ?',
                [reportContent, sessionId]
            );
        } else {
            await database.run(
                'INSERT INTO final_reports (session_id, report_content) VALUES (?, ?)',
                [sessionId, reportContent]
            );
        }

        // 标记会话为已完成
        await database.run(
            'UPDATE user_sessions SET is_completed = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [sessionId]
        );

        res.json({
            success: true,
            reportContent,
            message: '报告生成成功'
        });
    } catch (error) {
        console.error('生成报告失败:', error);
        res.status(500).json({
            success: false,
            error: '生成报告失败'
        });
    }
});

// 获取报告
router.get('/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;

        const report = await database.get(
            'SELECT * FROM final_reports WHERE session_id = ?',
            [sessionId]
        );

        if (!report) {
            return res.status(404).json({
                success: false,
                error: '报告不存在'
            });
        }

        res.json({
            success: true,
            report: {
                sessionId: report.session_id,
                content: report.report_content,
                format: report.report_format,
                generatedAt: report.generated_at
            }
        });
    } catch (error) {
        console.error('获取报告失败:', error);
        res.status(500).json({
            success: false,
            error: '获取报告失败'
        });
    }
});

// 下载报告（HTML格式）
router.get('/:sessionId/download', async (req, res) => {
    try {
        const { sessionId } = req.params;

        const report = await database.get(
            'SELECT * FROM final_reports WHERE session_id = ?',
            [sessionId]
        );

        if (!report) {
            return res.status(404).json({
                success: false,
                error: '报告不存在'
            });
        }

        const session = await database.get(
            'SELECT product_name FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        const fileName = `${session.product_name || 'CritiThink设计报告'}_${sessionId.slice(0, 8)}.html`;

        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
        res.send(report.report_content);
    } catch (error) {
        console.error('下载报告失败:', error);
        res.status(500).json({
            success: false,
            error: '下载报告失败'
        });
    }
});

// 获取所有报告列表
router.get('/', async (req, res) => {
    try {
        const { page = 1, limit = 20 } = req.query;
        const offset = (page - 1) * limit;

        const reports = await database.all(
            `SELECT 
                fr.session_id,
                fr.generated_at,
                us.product_name,
                us.created_at as session_created_at,
                us.current_step
             FROM final_reports fr
             JOIN user_sessions us ON fr.session_id = us.id
             ORDER BY fr.generated_at DESC
             LIMIT ? OFFSET ?`,
            [parseInt(limit), offset]
        );

        const totalCount = await database.get(
            'SELECT COUNT(*) as count FROM final_reports'
        );

        res.json({
            success: true,
            reports,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: totalCount.count,
                totalPages: Math.ceil(totalCount.count / limit)
            }
        });
    } catch (error) {
        console.error('获取报告列表失败:', error);
        res.status(500).json({
            success: false,
            error: '获取报告列表失败'
        });
    }
});

// 删除报告
router.delete('/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;

        const result = await database.run(
            'DELETE FROM final_reports WHERE session_id = ?',
            [sessionId]
        );

        if (result.changes === 0) {
            return res.status(404).json({
                success: false,
                error: '报告不存在'
            });
        }

        res.json({
            success: true,
            message: '报告删除成功'
        });
    } catch (error) {
        console.error('删除报告失败:', error);
        res.status(500).json({
            success: false,
            error: '删除报告失败'
        });
    }
});

// 生成报告HTML内容的函数
function generateReportHTML(session, stepProgress, images) {
    const stepNames = {
        emerge: '涌现',
        empathy: '同理心',
        practice: '实践',
        refine: '细化',
        elaborate: '阐述',
        expand: '扩展'
    };

    const completedSteps = stepProgress.filter(step => step.is_completed);
    const stepImages = images.reduce((acc, img) => {
        if (!acc[img.step_context]) acc[img.step_context] = [];
        acc[img.step_context].push(img);
        return acc;
    }, {});

    return `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>CritiThink.ai 设计报告 - ${session.product_name || '未命名产品'}</title>
    <style>
        body {
            font-family: 'Microsoft YaHei', Arial, sans-serif;
            line-height: 1.6;
            color: #333;
            max-width: 1200px;
            margin: 0 auto;
            padding: 20px;
            background: #f8f9fa;
        }
        .report-container {
            background: white;
            border-radius: 12px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.1);
            overflow: hidden;
        }
        .report-header {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 40px;
            text-align: center;
        }
        .report-header h1 {
            margin: 0;
            font-size: 2.5em;
            font-weight: 300;
        }
        .report-header .subtitle {
            margin-top: 10px;
            font-size: 1.2em;
            opacity: 0.9;
        }
        .report-content {
            padding: 40px;
        }
        .section {
            margin-bottom: 40px;
            padding-bottom: 30px;
            border-bottom: 1px solid #eee;
        }
        .section:last-child {
            border-bottom: none;
        }
        .section-title {
            font-size: 1.8em;
            color: #667eea;
            margin-bottom: 20px;
            padding-bottom: 10px;
            border-bottom: 2px solid #667eea;
        }
        .product-info {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 20px;
            margin-bottom: 30px;
        }
        .info-card {
            background: #f8f9fa;
            padding: 20px;
            border-radius: 8px;
            border-left: 4px solid #667eea;
        }
        .info-card h3 {
            margin: 0 0 10px 0;
            color: #667eea;
        }
        .step-progress {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
            gap: 20px;
            margin-bottom: 30px;
        }
        .step-card {
            background: #f8f9fa;
            padding: 20px;
            border-radius: 8px;
            border: 2px solid #e9ecef;
        }
        .step-card.completed {
            border-color: #28a745;
            background: #f8fff9;
        }
        .step-card h4 {
            margin: 0 0 10px 0;
            color: #333;
        }
        .step-status {
            display: inline-block;
            padding: 4px 12px;
            border-radius: 20px;
            font-size: 0.8em;
            font-weight: bold;
        }
        .status-completed {
            background: #28a745;
            color: white;
        }
        .status-pending {
            background: #6c757d;
            color: white;
        }
        .images-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 20px;
            margin-top: 20px;
        }
        .image-card {
            background: white;
            border-radius: 8px;
            overflow: hidden;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        .image-card img {
            width: 100%;
            height: 200px;
            object-fit: cover;
        }
        .image-info {
            padding: 15px;
        }
        .image-info h5 {
            margin: 0 0 5px 0;
            font-size: 0.9em;
            color: #667eea;
        }
        .image-info p {
            margin: 0;
            font-size: 0.8em;
            color: #666;
            line-height: 1.4;
        }
        .summary-stats {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
            gap: 20px;
            margin-bottom: 30px;
        }
        .stat-card {
            text-align: center;
            padding: 20px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            border-radius: 8px;
        }
        .stat-number {
            font-size: 2em;
            font-weight: bold;
            margin-bottom: 5px;
        }
        .stat-label {
            font-size: 0.9em;
            opacity: 0.9;
        }
        .report-footer {
            background: #f8f9fa;
            padding: 30px;
            text-align: center;
            color: #666;
            border-top: 1px solid #eee;
        }
        @media print {
            body { background: white; }
            .report-container { box-shadow: none; }
        }
    </style>
</head>
<body>
    <div class="report-container">
        <div class="report-header">
            <h1>CritiThink.ai 设计报告</h1>
            <div class="subtitle">${session.product_name || '未命名产品'}</div>
            <div class="subtitle">生成时间: ${new Date().toLocaleString('zh-CN')}</div>
        </div>

        <div class="report-content">
            <!-- 项目概览 -->
            <div class="section">
                <h2 class="section-title">项目概览</h2>
                <div class="summary-stats">
                    <div class="stat-card">
                        <div class="stat-number">${completedSteps.length}</div>
                        <div class="stat-label">已完成步骤</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-number">${images.length}</div>
                        <div class="stat-label">生成图片</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-number">${Math.ceil((new Date() - new Date(session.created_at)) / (1000 * 60 * 60 * 24))}</div>
                        <div class="stat-label">设计天数</div>
                    </div>
                </div>

                <div class="product-info">
                    <div class="info-card">
                        <h3>产品名称</h3>
                        <p>${session.product_name || '未填写'}</p>
                    </div>
                    <div class="info-card">
                        <h3>产品形态</h3>
                        <p>${session.product_form || '未填写'}</p>
                    </div>
                    <div class="info-card">
                        <h3>产品功能</h3>
                        <p>${session.product_function || '未填写'}</p>
                    </div>
                </div>
            </div>

            <!-- 设计步骤进度 -->
            <div class="section">
                <h2 class="section-title">设计步骤进度</h2>
                <div class="step-progress">
                    ${stepProgress.map(step => `
                        <div class="step-card ${step.is_completed ? 'completed' : ''}">
                            <h4>${stepNames[step.step_name] || step.step_name}</h4>
                            <span class="step-status ${step.is_completed ? 'status-completed' : 'status-pending'}">
                                ${step.is_completed ? '已完成' : '待完成'}
                            </span>
                            ${step.completed_at ? `<p style="margin-top: 10px; font-size: 0.8em; color: #666;">完成时间: ${new Date(step.completed_at).toLocaleString('zh-CN')}</p>` : ''}
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- 设计内容详情 -->
            <div class="section">
                <h2 class="section-title">设计内容详情</h2>
                ${session.user_pain ? `
                    <div class="info-card">
                        <h3>用户痛点</h3>
                        <p>${session.user_pain}</p>
                    </div>
                ` : ''}
                ${session.user_needs ? `
                    <div class="info-card">
                        <h3>用户需求</h3>
                        <p>${session.user_needs}</p>
                    </div>
                ` : ''}
                ${session.design_concept ? `
                    <div class="info-card">
                        <h3>设计理念</h3>
                        <p>${session.design_concept}</p>
                    </div>
                ` : ''}
                ${session.key_features ? `
                    <div class="info-card">
                        <h3>核心功能</h3>
                        <p>${session.key_features}</p>
                    </div>
                ` : ''}
                ${session.design_rationale ? `
                    <div class="info-card">
                        <h3>设计理由</h3>
                        <p>${session.design_rationale}</p>
                    </div>
                ` : ''}
                ${session.advantages ? `
                    <div class="info-card">
                        <h3>产品优势</h3>
                        <p>${session.advantages}</p>
                    </div>
                ` : ''}
            </div>

            <!-- 生成的图片 -->
            ${images.length > 0 ? `
                <div class="section">
                    <h2 class="section-title">设计图片</h2>
                    ${Object.entries(stepImages).map(([stepName, stepImgs]) => `
                        <h3>${stepNames[stepName] || stepName} 阶段图片</h3>
                        <div class="images-grid">
                            ${stepImgs.map(img => `
                                <div class="image-card">
                                    <img src="${img.image_url}" alt="${img.prompt}" onerror="this.style.display='none'">
                                    <div class="image-info">
                                        <h5>${img.model_used}</h5>
                                        <p>${img.prompt}</p>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    `).join('')}
                </div>
            ` : ''}
        </div>

        <div class="report-footer">
            <p>本报告由 CritiThink.ai 自动生成</p>
            <p>会话ID: ${session.id}</p>
        </div>
    </div>
</body>
</html>
    `;
}

module.exports = router;