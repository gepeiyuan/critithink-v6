# CritiThink.ai — English design workspace

依据 `0.svg`–`6.svg` 调整的英文界面，包含完整六步流程：Emergence → Empathy → Experimentation → Elaboration → Exposition → Extension。

## 启动

1. 安装 Node.js 18 或更新版本。
2. 进入项目的 `backend` 文件夹，将 `.env.example` 复制为 `.env`，填写 `DASHSCOPE_API_KEY`。
3. 如阿里云控制台提供工作空间专属调用地址，填写 `DASHSCOPE_WORKSPACE_ID`，或直接填写完整的 `DASHSCOPE_BASE_URL`。API key、工作空间和模型必须属于相同地域；本项目默认采用北京地域的模型。
4. 在项目根目录运行：

```sh
./start-all.sh
```

浏览器打开 **http://localhost:3000**。前端和 API 由同一个服务提供，不需要另开 Python 静态服务或 ngrok。

也可以手动启动：

```sh
cd backend
npm ci
npm start
```

已有依赖时无需再次安装。密钥修改后需重启服务。没有密钥时仍可录入、保存、评分和查看页面；聊天、智能提示词、图片生成与报告生成会明确提示尚未配置，不会用假回复替代真实 API。

## API 配置

`backend/.env` 示例：

```dotenv
DASHSCOPE_API_KEY=填入你自己的密钥
DASHSCOPE_WORKSPACE_ID=
CHAT_MODEL=qwen-plus
IMAGE_MODEL=wanx2.1-t2i-turbo
IMAGE_EDIT_MODEL=wanx2.1-imageedit
PORT=3000
HOST=127.0.0.1
```

可用 `DASHSCOPE_BASE_URL` 指定完整 `/api/v1` 基础地址。请以控制台实际授权的模型名称为准。当前图片适配器使用 Wan 2.1 的异步 image-synthesis 协议，不能仅修改模型名就切换到采用不同协议的 Wan 2.6/2.7。

- 文本：`/services/aigc/text-generation/generation`
- 文生图：`/services/aigc/text2image/image-synthesis`
- 图生图：`/services/aigc/image2image/image-synthesis`，使用 `description_edit` 与 `base_image_url`
- 图片结果：`/tasks/{task_id}`，任务 ID 持久化，刷新后继续查询。

参考图支持 PNG、JPEG、WebP，最大 8 MB，每边 512–4096 像素。可以从生成历史选择参考图，也可以本地上传。图生图保留参考图尺寸；文生图提供经过约束的尺寸选项。

接口实现参考阿里云官方文档：
- [文本生成](https://www.alibabacloud.com/help/en/model-studio/text-generation)
- [Wan 文生图](https://www.alibabacloud.com/help/en/model-studio/text-to-image-v2-api-reference)
- [Wan 图像编辑](https://www.alibabacloud.com/help/en/model-studio/wanx-image-edit-api-reference)

## 使用流程

1. **Emergence**：定义名称、形态、功能，与 AI 讨论设计问题。
2. **Empathy**：填写用户画像图，生成并复制图片提示词。
3. **Experimentation**：输入正向/负向提示词，生成 1–4 张概念图；支持收藏、复制提示词、下载、删除。
4. **Elaboration**：选历史图片或上传参考图，用指令精修。
5. **Exposition**：为概念命名、说明并打分，选定最终方案。评分由用户填写，排序基于三项分数的平均值；未评分项按 0 计。
6. **Extension**：核对设计与画像，生成英文报告，预览并导出包含选定图片的独立 HTML 文件。打开导出文件后可使用浏览器“打印 → 保存为 PDF”。

每个阶段底部包含一个 **Critical checkpoint**：记录阶段目标与成功标准、已知证据与待验证假设、设计假设和人机分工、症状—原因—策略诊断链、选择/拒绝理由、伦理与权利风险、缓解措施以及最终反思。服务器还保存提示词生成/复制、生成参数、收藏、评分、选择、下载、删除和报告导出等过程轨迹，供报告生成与后续审查使用。

点击 Save 或切换步骤时保存到服务端。画像/表单输入还会保留浏览器草稿；概念标题和说明需点击 Save 或切换步骤保存。浏览器需允许本地存储。报告是生成时的快照，修改项目后需重新生成。

## 数据与旧版本

- 新版本使用 `backend/data/projects.json`，生成图片保存在 `backend/data/media/`。文件写入使用临时文件加原子重命名。
- 旧版 `backend/data/storage.json`、`uploads/` 以及旧版源码保留，不会被覆盖或自动迁移。旧版会话不自动出现在新版界面中。
- 七个 HTML 页面共用 `frontend/app.js` 和 `frontend/app.css`，不再执行旧版分页面 JS/CSS、SQL 模拟层和旧路由。
- 服务默认只监听本机地址。文件存储仅支持一个服务进程，因此 PM2 配置为单进程。
- 当前是本地工作区应用，没有用户账号登录体系。若要作为多人公网服务发布，需另行实现身份验证、权限控制和数据库存储。

## 测试

```sh
cd backend
npm test -- --runInBand
```

后端测试使用临时目录和测试提供方，不消耗 API 额度。覆盖页面、持久化、输入验证、上下文对话、无密钥错误、异步图片恢复、任务失败、评分/选图、报告与提供方错误。

浏览器回归脚本位于 `backend/scripts/browser-test.js`，需要 Playwright 和 Chrome，以及通过 `NODE_PATH` 可访问的 `sharp`。可设置 `CHROME_EXECUTABLE` 指定浏览器路径。

```sh
node backend/scripts/browser-test.js
```

已完成整套六步流程与 390、768、1479 像素宽度下的全部七页验证。测试图片和回复是隔离的固定测试数据，不会写入真实项目。

**验证边界：未配置真实 API key，因此尚未验证真实账号的模型权限、额度、地域与生成效果。测试通过不意味着可以保证所有环境中绝对没有 bug。**
