/*
 并发压测脚本：创建 36 个会话并并发发送聊天消息
 用法：
   BACKEND_URL=http://localhost:3000 node scripts/loadtest.js
   或通过 npm: npm run loadtest
*/

const axios = require('axios');

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';
const USERS = parseInt(process.env.USERS || '36', 10);
const MESSAGES_PER_USER = parseInt(process.env.MSGS || '2', 10);

async function createSession() {
  const url = `${BACKEND_URL}/api/session/create`;
  const res = await axios.post(url, {});
  return res.data.sessionId;
}

async function sendMessage(sessionId, i) {
  const url = `${BACKEND_URL}/api/chat/message`;
  const payload = {
    sessionId,
    message: `并发压测消息 #${i}`,
    stepContext: 'emerge'
  };
  const res = await axios.post(url, payload, { timeout: 15000 });
  return res.data;
}

async function run() {
  console.log(`开始并发压测：${USERS} 人，每人 ${MESSAGES_PER_USER} 条消息`);
  const start = Date.now();

  // 并发创建会话
  const sessionPromises = Array.from({ length: USERS }, () => createSession());
  const sessions = await Promise.all(sessionPromises);
  console.log(`会话创建完成：${sessions.length} 个`);

  // 并发发送消息
  let success = 0;
  let failed = 0;
  const messageJobs = [];
  for (const sessionId of sessions) {
    for (let i = 1; i <= MESSAGES_PER_USER; i++) {
      messageJobs.push(
        sendMessage(sessionId, i)
          .then(() => { success++; })
          .catch(err => {
            failed++;
            const status = err.response?.status;
            const msg = err.response?.data?.details || err.response?.data?.error || err.message;
            console.error(`会话 ${sessionId} 发送失败: status=${status} msg=${msg}`);
          })
      );
    }
  }

  await Promise.all(messageJobs);

  const duration = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`压测完成，用时 ${duration}s，成功 ${success}，失败 ${failed}`);
}

run().catch(err => {
  console.error('压测运行异常:', err.message);
  process.exit(1);
});
