const fs = require('fs');
const path = require('path');

class FileDatabase {
  constructor() {
    this.storagePath = path.join(__dirname, 'data', 'storage.json');
    this.data = null;
    this.userSessionsDirty = false;
    // 新增：当聊天或快照更新时触发持久化写入
    this.fullDirty = false;
  }

  async init() {
    await this.#ensureDir();
    this.#load();
  }

  async close() {
    this.#save();
  }

  // --- Public API compatible with previous Database ---
  async run(sql, params = []) {
    sql = normalize(sql);
    // 标记非会话表的写操作需要持久化
    if (sql.startsWith('insert into step_progress') ||
        sql.startsWith('update step_progress') ||
        sql.startsWith('insert into generated_images') ||
        sql.startsWith('insert into final_reports') ||
        sql.startsWith('update final_reports') ||
        sql.startsWith('delete from final_reports')) {
      this.fullDirty = true;
    }
    // INSERTS
    if (sql === 'insert into user_sessions (id) values (?)') {
      const id = params[0];
      const now = nowISO();
      this.#assertUnique('user_sessions', 'id', id);
      this.data.user_sessions.push({
        id,
        created_at: now,
        updated_at: now,
        current_step: 'emerge',
        product_name: null,
        product_form: null,
        product_function: null,
        user_pain: null,
        user_needs: null,
        user_persona: null,
        // 第二页用户画像字段
        target_audience: null,
        behavioral_characteristics: null,
        consumption_behavior: null,
        media_habits: null,
        pain_points: null,
        cognitive_preferences: null,
        design_concept: null,
        visual_style: null,
        key_features: null,
        design_details: null,
        user_interface: null,
        interaction: null,
        final_design: null,
        design_rationale: null,
        advantages: null,
        product_report: null,
        market_analysis: null,
        implementation: null,
        is_completed: false
      });
      this.userSessionsDirty = true;
      this.#save();
      return { id, changes: 1 };
    }

    if (sql === 'insert into step_progress (session_id, step_name) values (?, ?)') {
      const [session_id, step_name] = params;
      const now = nowISO();
      this.data.seq.step_progress += 1;
      const id = this.data.seq.step_progress;
      this.data.step_progress.push({
        id,
        session_id,
        step_name,
        is_completed: false,
        completion_data: null,
        completed_at: null,
        created_at: now
      });
      this.#save();
      return { id, changes: 1 };
    }

    if (sql.startsWith('update user_sessions set')) {
      // params: values for fields in SET (excluding updated_at), then sessionId
      const sessionId = params[params.length - 1];
      const session = this.#findById('user_sessions', sessionId);
      if (!session) return { changes: 0 };
      const setFields = parseSetFields(sql);
      for (let i = 0; i < setFields.length; i++) {
        const field = setFields[i];
        if (field === 'updated_at') continue;
        session[field] = params[i];
      }
      session.updated_at = nowISO();
      this.userSessionsDirty = true;
      this.#save();
      return { changes: 1 };
    }

    if (sql.startsWith('update step_progress')) {
      // params: [stepName, stepName, sessionId]
      const [stepName, _dup, sessionId] = params;
      let changes = 0;
      for (const sp of this.data.step_progress) {
        if (sp.session_id === sessionId && sp.step_name === stepName) {
          if (!sp.is_completed) {
            sp.is_completed = true;
            changes++;
          }
          if (!sp.completed_at) {
            sp.completed_at = nowISO();
          }
        }
      }
      this.#save();
      return { changes };
    }

    if (sql === 'delete from user_sessions where id = ?') {
      const sessionId = params[0];
      const before = this.data.user_sessions.length;
      this.data.user_sessions = this.data.user_sessions.filter(s => s.id !== sessionId);
      const removed = before - this.data.user_sessions.length;
      if (removed > 0) {
        // cascade delete
        this.data.chat_messages = this.data.chat_messages.filter(m => m.session_id !== sessionId);
        this.data.generated_images = this.data.generated_images.filter(img => img.session_id !== sessionId);
        this.data.step_progress = this.data.step_progress.filter(sp => sp.session_id !== sessionId);
        this.data.final_reports = this.data.final_reports.filter(fr => fr.session_id !== sessionId);
        this.data.snapshots = this.data.snapshots.filter(sp => sp.session_id !== sessionId);
      }
      this.userSessionsDirty = true;
      this.#save();
      return { changes: removed };
    }

    if (sql.startsWith('insert into chat_messages')) {
      const [session_id, message_type, message_content, step_context] = params;
      this.data.seq.chat_messages += 1;
      const id = this.data.seq.chat_messages;
      this.data.chat_messages.push({
        id,
        session_id,
        message_type,
        message_content,
        step_context,
        created_at: nowISO()
      });
      // 持久化聊天记录
      this.fullDirty = true;
      this.#save();
      return { id, changes: 1 };
    }

    if (sql.startsWith('insert into generated_images')) {
      const [session_id, step_context, prompt, image_url, image_path, model_used, generation_params] = params;
      this.data.seq.generated_images += 1;
      const id = this.data.seq.generated_images;
      this.data.generated_images.push({
        id,
        session_id,
        step_context,
        prompt,
        image_url,
        image_path,
        model_used,
        generation_params,
        created_at: nowISO()
      });
      this.#save();
      return { id, changes: 1 };
    }

    if (sql === 'insert into snapshots (session_id, step_context, page_path, payload) values (?, ?, ?, ?)') {
      const [session_id, step_context, page_path, payload] = params;
      if (!this.data.seq.snapshots) this.data.seq.snapshots = 0;
      this.data.seq.snapshots += 1;
      const id = this.data.seq.snapshots;
      this.data.snapshots = this.data.snapshots || [];
      this.data.snapshots.push({
        id,
        session_id,
        step_context,
        page_path,
        payload,
        created_at: nowISO()
      });
      // 持久化快照
      this.fullDirty = true;
      this.#save();
      return { id, changes: 1 };
    }

    if (sql === 'update user_sessions set is_completed = true, updated_at = current_timestamp where id = ?') {
      const sessionId = params[0];
      const session = this.#findById('user_sessions', sessionId);
      if (!session) return { changes: 0 };
      session.is_completed = true;
      session.updated_at = nowISO();
      this.userSessionsDirty = true;
      this.#save();
      return { changes: 1 };
    }

    if (sql === 'delete from chat_messages where session_id = ?') {
      const sessionId = params[0];
      const before = this.data.chat_messages.length;
      this.data.chat_messages = this.data.chat_messages.filter(m => m.session_id !== sessionId);
      const changes = before - this.data.chat_messages.length;
      // 删除聊天记录后持久化
      if (changes > 0) {
        this.fullDirty = true;
        this.#save();
      }
      return { changes };
    }

    // final_reports insert
    if (sql === 'insert into final_reports (session_id, report_content) values (?, ?)') {
      const [session_id, report_content] = params;
      const exists = this.data.final_reports.find(fr => fr.session_id === session_id);
      if (exists) {
        throw new Error(`Duplicate final_reports.session_id=${session_id}`);
      }
      this.data.seq.final_reports += 1;
      const id = this.data.seq.final_reports;
      this.data.final_reports.push({
        id,
        session_id,
        report_content,
        report_format: 'html',
        generated_at: nowISO()
      });
      this.#save();
      return { id, changes: 1 };
    }

    // final_reports update
    if (sql === 'update final_reports set report_content = ?, generated_at = current_timestamp where session_id = ?') {
      const [report_content, session_id] = params;
      const fr = this.data.final_reports.find(r => r.session_id === session_id);
      if (!fr) return { changes: 0 };
      fr.report_content = report_content;
      fr.generated_at = nowISO();
      this.#save();
      return { changes: 1 };
    }

    if (sql === 'delete from final_reports where session_id = ?') {
      const sessionId = params[0];
      const before = this.data.final_reports.length;
      this.data.final_reports = this.data.final_reports.filter(r => r.session_id !== sessionId);
      const changes = before - this.data.final_reports.length;
      this.#save();
      return { changes };
    }

    // Transactions are no-op in file storage
    if (sql === 'begin transaction' || sql === 'commit' || sql === 'rollback') {
      return { changes: 0 };
    }

    throw new Error('Unsupported SQL in file storage: ' + sql);
  }

  async get(sql, params = []) {
    sql = normalize(sql);

    // user_sessions by id
    if (sql === 'select * from user_sessions where id = ?') {
      const id = params[0];
      return clone(this.#findById('user_sessions', id));
    }
    if (sql === 'select id from user_sessions where id = ?') {
      const id = params[0];
      const s = this.#findById('user_sessions', id);
      return s ? { id: s.id } : undefined;
    }
    if (sql === 'select product_name from user_sessions where id = ?') {
      const id = params[0];
      const s = this.#findById('user_sessions', id);
      return s ? { product_name: s.product_name } : undefined;
    }
    if (sql === 'select id, current_step from user_sessions where id = ?') {
      const id = params[0];
      const s = this.#findById('user_sessions', id);
      return s ? { id: s.id, current_step: s.current_step } : undefined;
    }

    // counts
    if (sql.startsWith('select count(*) as count from user_sessions')) {
      // optional where is_completed = ?
      let rows = this.data.user_sessions;
      if (sql.includes('where is_completed = ?')) {
        const flag = !!params[0];
        rows = rows.filter(r => !!r.is_completed === flag);
      }
      return { count: rows.length };
    }
    if (sql === 'select count(*) as count from chat_messages where session_id = ?') {
      const id = params[0];
      return { count: this.data.chat_messages.filter(m => m.session_id === id).length };
    }
    if (sql === 'select count(*) as count from final_reports') {
      return { count: this.data.final_reports.length };
    }

    // final_reports by session
    if (sql === 'select * from final_reports where session_id = ?') {
      const id = params[0];
      const r = this.data.final_reports.find(fr => fr.session_id === id);
      return r ? clone(r) : undefined;
    }

    if (sql === 'select id, session_id, step_context, page_path, payload, created_at from snapshots where session_id = ? order by created_at desc limit 1 offset 0') {
      const sessionId = params[0];
      const rows = (this.data.snapshots || [])
        .filter(s => s.session_id === sessionId)
        .sort(byDate('created_at', true));
      return rows.length ? clone(rows[0]) : undefined;
    }
    if (sql === 'select id, session_id, step_context, page_path, payload, created_at from snapshots where session_id = ? and step_context = ? order by created_at desc limit 1 offset 0') {
      const [sessionId, stepContext] = params;
      const rows = (this.data.snapshots || [])
        .filter(s => s.session_id === sessionId && s.step_context === stepContext)
        .sort(byDate('created_at', true));
      return rows.length ? clone(rows[0]) : undefined;
    }

    throw new Error('Unsupported SQL in file storage: ' + sql);
  }

  async all(sql, params = []) {
    sql = normalize(sql);

    // step_progress list
    if (sql === 'select * from step_progress where session_id = ? order by created_at') {
      const sessionId = params[0];
      return this.data.step_progress
        .filter(sp => sp.session_id === sessionId)
        .sort(byDate('created_at'))
        .map(clone);
    }

    // chat_messages variants
    if (sql.startsWith('select * from chat_messages where session_id = ? order by created_at')) {
      const sessionId = params[0];
      let rows = this.data.chat_messages.filter(m => m.session_id === sessionId);
      const desc = sql.includes('desc');
      rows = rows.sort(byDate('created_at', desc));
      if (sql.includes('limit 10')) {
        rows = rows.slice(0, 10);
      }
      return rows.map(clone);
    }

    if (sql.startsWith('select id, message_type, message_content, step_context, created_at from chat_messages where session_id = ? order by created_at asc')) {
      const [sessionId, limit, offset] = params;
      let rows = this.data.chat_messages
        .filter(m => m.session_id === sessionId)
        .sort(byDate('created_at'));
      const start = Number(offset) || 0;
      const end = start + (Number(limit) || rows.length);
      rows = rows.slice(start, end);
      return rows.map(m => ({
        id: m.id,
        message_type: m.message_type,
        message_content: m.message_content,
        step_context: m.step_context,
        created_at: m.created_at
      }));
    }

    // user_sessions list (management)
    if (sql.startsWith('select id, created_at, updated_at, current_step, product_name, is_completed from user_sessions')) {
      const hasWhere = sql.includes('where is_completed = ?');
      const desc = true; // ORDER BY updated_at DESC
      let rows = this.data.user_sessions.slice();
      const paramsCopy = params.slice();
      let limit, offset;
      if (hasWhere) {
        const flag = !!paramsCopy.shift();
        rows = rows.filter(r => !!r.is_completed === flag);
      }
      limit = Number(paramsCopy.shift());
      offset = Number(paramsCopy.shift());
      rows = rows.sort(byDate('updated_at', desc));
      rows = rows.slice(offset, offset + limit);
      return rows.map(r => ({
        id: r.id,
        created_at: r.created_at,
        updated_at: r.updated_at,
        current_step: r.current_step,
        product_name: r.product_name,
        is_completed: r.is_completed
      }));
    }

    // generated_images list for reports
    if (sql === 'select * from generated_images where session_id = ? order by created_at') {
      const sessionId = params[0];
      return this.data.generated_images
        .filter(img => img.session_id === sessionId)
        .sort(byDate('created_at'))
        .map(clone);
    }

    // generated_images list for API
    if (sql.startsWith('select id, step_context, prompt, image_url, image_path, model_used, generation_params, created_at from generated_images')) {
      // supports optional step_context filter
      const hasStepFilter = sql.includes('where session_id = ? and step_context = ?');
      let sessionId, stepContext, limit, offset;
      if (hasStepFilter) {
        [sessionId, stepContext, limit, offset] = params;
      } else {
        [sessionId, limit, offset] = params;
      }
      let rows = this.data.generated_images.filter(img => img.session_id === sessionId);
      if (hasStepFilter) rows = rows.filter(img => img.step_context === stepContext);
      rows = rows.sort(byDate('created_at', true)); // DESC
      rows = rows.slice(Number(offset) || 0, (Number(offset) || 0) + (Number(limit) || rows.length));
      return rows.map(img => ({
        id: img.id,
        step_context: img.step_context,
        prompt: img.prompt,
        image_url: img.image_url,
        image_path: img.image_path,
        model_used: img.model_used,
        generation_params: img.generation_params,
        created_at: img.created_at
      }));
    }

    // reports list (join)
    if (sql.startsWith('select fr.session_id, fr.generated_at, us.product_name, us.created_at as session_created_at, us.current_step from final_reports fr join user_sessions us on fr.session_id = us.id')) {
      const [limit, offset] = params;
      let rows = this.data.final_reports
        .map(fr => {
          const us = this.#findById('user_sessions', fr.session_id);
          return {
            session_id: fr.session_id,
            generated_at: fr.generated_at,
            product_name: us ? us.product_name : null,
            session_created_at: us ? us.created_at : null,
            current_step: us ? us.current_step : null
          };
        })
        .sort(byDate('generated_at', true));
      rows = rows.slice(Number(offset) || 0, (Number(offset) || 0) + (Number(limit) || rows.length));
      return rows;
    }

    if (sql.startsWith('select id, session_id, step_context, page_path, payload, created_at from snapshots where session_id = ?')) {
      const hasStep = sql.includes('and step_context = ?');
      let sessionId, stepContext, limit, offset;
      if (hasStep) {
        [sessionId, stepContext, limit, offset] = params;
      } else {
        [sessionId, limit, offset] = params;
      }
      let rows = (this.data.snapshots || []).filter(s => s.session_id === sessionId);
      if (hasStep) rows = rows.filter(s => s.step_context === stepContext);
      rows = rows.sort(byDate('created_at', true));
      rows = rows.slice(Number(offset) || 0, (Number(offset) || 0) + (Number(limit) || rows.length));
      return rows.map(clone);
    }

    throw new Error('Unsupported SQL in file storage: ' + sql);
  }

  // --- Helpers ---
  #ensureDir() {
    return new Promise((resolve, reject) => {
      const dir = path.dirname(this.storagePath);
      fs.mkdir(dir, { recursive: true }, err => (err ? reject(err) : resolve()));
    });
  }

  #load() {
    if (fs.existsSync(this.storagePath)) {
      try {
        const fileContent = JSON.parse(fs.readFileSync(this.storagePath, 'utf-8'));
        // 从磁盘加载 user_sessions、chat_messages、snapshots，其它数据结构仅内存维护
        const fromDiskUserSessions = Array.isArray(fileContent.user_sessions) ? fileContent.user_sessions : [];
        const fromDiskChat = Array.isArray(fileContent.chat_messages) ? fileContent.chat_messages : [];
        const fromDiskSnapshots = Array.isArray(fileContent.snapshots) ? fileContent.snapshots : [];
        const fromDiskImages = Array.isArray(fileContent.generated_images) ? fileContent.generated_images : [];
        const fromDiskSteps = Array.isArray(fileContent.step_progress) ? fileContent.step_progress : [];
        const fromDiskReports = Array.isArray(fileContent.final_reports) ? fileContent.final_reports : [];

        // 从磁盘恢复 seq，如不存在则根据已存数据推断
        const fromDiskSeq = fileContent.seq || {};
        const maxId = (arr) => arr.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
        const chatSeq = Number(fromDiskSeq.chat_messages || 0) || maxId(fromDiskChat);
        const snapSeq = Number(fromDiskSeq.snapshots || 0) || maxId(fromDiskSnapshots);
        const imgSeq = Number(fromDiskSeq.generated_images || 0) || maxId(fromDiskImages);
        const stepSeq = Number(fromDiskSeq.step_progress || 0) || maxId(fromDiskSteps);
        const reportSeq = Number(fromDiskSeq.final_reports || 0) || maxId(fromDiskReports);

        this.data = {
          user_sessions: fromDiskUserSessions,
          chat_messages: fromDiskChat,
          generated_images: fromDiskImages,
          step_progress: fromDiskSteps,
          final_reports: fromDiskReports,
          snapshots: fromDiskSnapshots,
          seq: { chat_messages: chatSeq, generated_images: imgSeq, step_progress: stepSeq, final_reports: reportSeq, snapshots: snapSeq }
        };
        return;
      } catch (e) {
        console.warn('存储文件解析失败，创建新文件');
      }
    }
    // 初始化内存结构，但不写入磁盘（只在首次产生 user_sessions 变更时才会写入）
    this.data = {
      user_sessions: [],
      chat_messages: [],
      generated_images: [],
      step_progress: [],
      final_reports: [],
      snapshots: [],
      seq: { chat_messages: 0, generated_images: 0, step_progress: 0, final_reports: 0, snapshots: 0 }
    };
  }

  #save() {
    // 持久化所有核心数据结构，确保重启后数据完整
    if (!this.userSessionsDirty && !this.fullDirty) return;
    const toPersist = {
      user_sessions: this.data.user_sessions,
      chat_messages: this.data.chat_messages,
      generated_images: this.data.generated_images,
      step_progress: this.data.step_progress,
      final_reports: this.data.final_reports,
      snapshots: this.data.snapshots,
      // 持久化所有计数器
      seq: {
        chat_messages: this.data.seq.chat_messages || 0,
        generated_images: this.data.seq.generated_images || 0,
        step_progress: this.data.seq.step_progress || 0,
        final_reports: this.data.seq.final_reports || 0,
        snapshots: this.data.seq.snapshots || 0
      }
    };
    fs.writeFileSync(this.storagePath, JSON.stringify(toPersist, null, 2), 'utf-8');
    this.userSessionsDirty = false;
    this.fullDirty = false;
  }

  #assertUnique(table, key, value) {
    if (this.data[table].some(row => row[key] === value)) {
      throw new Error(`Duplicate ${table}.${key}=${value}`);
    }
  }

  #findById(table, id) {
    return this.data[table].find(row => row.id === id);
  }
}

// --- utility functions ---
function nowISO() { return new Date().toISOString(); }
function clone(obj) { return obj ? JSON.parse(JSON.stringify(obj)) : undefined; }
function byDate(field, desc = false) {
  return (a, b) => {
    const ta = Date.parse(a[field] || '');
    const tb = Date.parse(b[field] || '');
    return desc ? (tb - ta) : (ta - tb);
  };
}
function normalize(sql) {
  return sql
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
function parseSetFields(sql) {
  // sql: update user_sessions set a = ?, b = ?, updated_at = current_timestamp where id = ?
  const lower = normalize(sql);
  const setPart = lower.split(' set ')[1].split(' where ')[0];
  return setPart.split(',').map(s => s.trim().split('=')[0].trim());
}

module.exports = FileDatabase;
