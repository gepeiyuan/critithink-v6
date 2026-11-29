// 移除原生 sqlite3 依赖与未使用的模块
// const sqlite3 = require('sqlite3').verbose();
// const path = require('path');
// const fs = require('fs');
const FileDatabase = require('./fileDatabase');

class Database {
    constructor() {
        this.impl = new FileDatabase();
    }

    async init() {
        await this.impl.init();
    }

    async createTables() {
        // 文件存储不需要显式建表
        return;
    }

    run(sql, params = []) { return this.impl.run(sql, params); }
    get(sql, params = []) { return this.impl.get(sql, params); }
    all(sql, params = []) { return this.impl.all(sql, params); }
    beginTransaction() { return this.impl.run('BEGIN TRANSACTION'); }
    commit() { return this.impl.run('COMMIT'); }
    rollback() { return this.impl.run('ROLLBACK'); }
    close() { return this.impl.close(); }

    async getStats() {
        // 简化：基于文件数据统计
        const sessions = await this.all('SELECT id, created_at, updated_at, current_step, product_name, is_completed FROM user_sessions ORDER BY updated_at DESC LIMIT ? OFFSET ?', [Number.MAX_SAFE_INTEGER, 0]);
        const messages = await this.all('SELECT id, message_type, message_content, step_context, created_at FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC LIMIT ? OFFSET ?', ['__all__', Number.MAX_SAFE_INTEGER, 0]);
        const images = await this.all('SELECT id, step_context, prompt, image_url, image_path, model_used, generation_params, created_at FROM generated_images WHERE session_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?', ['__all__', Number.MAX_SAFE_INTEGER, 0]);
        const reports = await this.get('SELECT COUNT(*) as count FROM final_reports');
        return { sessions: sessions.length, messages: messages.length, images: images.length, reports: reports.count };
    }

    async cleanup(daysOld = 30) { return 0; }
}

const database = new Database();
module.exports = database;