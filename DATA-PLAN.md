# Data Plan

## Context provenance
- `请构建一个单页应用（SPA），把“来源 → NotebookLM immersive audio overview 提示词”这个流程自动化。`（verbatim 请求；核心流程）
- `每条提示词附带时长推荐。NotebookLM 目前支持 5 / 10 / 20 / 40 分钟四种时长，推荐从这四档中选择。`（verbatim 请求；时长枚举写死为 5/10/20/40，注：截图里还有 30 档，但用户明确只要四档）
- `就像你之前给的V1/V2不同迭代出来的有创意、够专业、让人惊艳的节目构思`（verbatim 请求；质量标杆来自下方两个实测文件）
- 补充标准（parent handoff）：冷开场钩子→分章→结尾回扣；六维咬合（Format/Hosts 真实交锋/Voice 铸角/Tone/Music 当标点/Speed 限量数字）；准确性护栏；按来源类型差异化；时长逻辑与多条不同时长不同形态；输入尽量全、输出一键复制附节目名/形态/时长理由/适合谁；中文纵向无横滚；保存历史与收藏、支持 V1→V2 式微调变体。
- `~/workspace/your_files/gemini-notebook-immersive-audio-prompt-pack-20261217.md`（V1 提示词包：六维定义、音乐当标点、3 人甜点位、5 分钟 A/B 法、翻车清单）——内化进生成 system prompt，不在界面复述。
- `~/workspace/your_files/immersive-audio-multilingual258-review-v2-prompt-20261217.md`（V2 复盘：8.2/10 实测、每章一场景一冲突一数字一人物、数字限量、单人发言≤25 秒、主题变奏、声场宽于人声、人物温度、系列化拆集）——同上内化。
- 官方边界（V1 文件已核实）：Google 未发布六维组合指南；Immersive 为 beta，可加音乐/音效/多说话者/口音。界面不宣称官方最佳参数。

## Tested sources
### ctx.inference.complete（生成引擎，核心）
**Used by**: generateConcepts、refineConcept
**Test command**: `bun /opt/muse/assets/spaces/ts-runtime/dist/probe-ctx.js < /tmp/probe-inference.ts`（片段为 async (ctx,z) 函数体，zod schema 约束 2 条构思）
**Sample output**: exit=0，约 62s。source_reading 准确抓出「配速把绩效感带进休闲」的核心张力；两条构思分别为《配速法庭》对抗式辩论 10 分钟（prompt 4046 字符）与《江边夜跑》三人纪录片 20 分钟（4948 字符），冷开场均为 0:00-0:45 中途切入争论、分章带时间码、明确禁止虚构。
**Processing**: 一次生成 4 条构思（首选+三种不同形态/时长），zod schema 强约束字段：节目名、形态、时长(5/10/20/40)、时长理由、适合谁、钩子一句话、六维摘要、完整英文 Custom Prompt（节目语言按用户选择，默认简体中文）。生成后服务端做质量校验（六维关键词、护栏、禁止全程背景音乐等），不合格自动重试一次并把缺项喂回模型。

### 用户提供的 URL（运行时抓取）
**Used by**: generateConcepts（输入为 URL 时）
**Test command**: 未做固定站点探针——host 由用户运行时提供，无法预先枚举，故 declared_hosts 省略。
**Processing**: 服务端 fetch 用户 URL（超时 12s、拦截 localhost/私网地址、只接受 http/https），剥离 HTML 取标题+正文前约 12000 字喂给模型；抓取失败时降级为仅凭标题/简介生成，并在结果区如实标注「未抓到正文，仅凭标题与简介构思」。提示词本身始终要求 NotebookLM 只基于其来源，抓取文本只用于贴合内容构思。

## Long-term data behavior
- **Refresh policy**: 无外部数据刷新；生成结果即时落库。
- **Growth**: generations（来源快照+读法）与 concepts（每条构思，含收藏标记、父构思 id 支持变体谱系）两表，用户可删除整组历史。
- **Ordering**: 历史按创建时间倒序；收藏筛选单独视图。
- **Time semantics**: created_at 为创建时刻，界面按查看者本地时区显示。

## Rejected approaches
- **Tried**: 模板填空式生成（按类型套 Format/Hosts 组合）
  **Why rejected**: 用户明确要求不要泛化模板填空；探针证明 inference 能产出贴合来源张力的完整节目构思。
- **Tried**: 固定 2 条构思
  **Why rejected**: 用户要「多种」且不同时长不同形态方便对比挑选；定为 4 条，变体微调再单独生成 1 条。
- **Imagery**: 无图片槽——这是制作工具，视觉靠波形刻度与排版，不需要照片或生成图。

## 2026-12-17 追加：GitHub Pages 网页 demo + CI
- 用户要求：主分支每次合并后 CI 自动构建并生成 page，任何人打开网页 demo 即可使用。仓库 Anna-SAP/NotebookImmersiveAudioShop，在线地址 https://anna-sap.github.io/NotebookImmersiveAudioShop/（parent handoff 给定）。
- 约束：空间版生成依赖 ctx.inference/ctx.db、根 package.json 有 file:/opt/hatch 与 file:/home/hatch 本地依赖，GitHub Pages 纯静态跑不了后端、CI 装不上。解法：新增 demo/ 独立 Vite 工程（公开依赖、相对路径 base "./"），空间代码不动。
- BYOK：用户自带 API Key，只存浏览器 localStorage、只直连所选接口，绝不进仓库/构建产物。Gemini 走官方 https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent（x-goog-api-key 头 + responseSchema）；另支持 OpenAI 兼容 chat/completions（Bearer + json_object + 客户端校验，接口需支持 CORS，UI 明说）。无 Key 时明确引导、不假装生成。设置面板含「获取 Key」链接 https://aistudio.google.com/apikey（2026-12-17 browser.search 结果正文提及 aistudio.google.com/apikey 为 AI Studio API Keys 页）。
- 模板镜像：demo/src/producer.ts 的 SLOTS/PRODUCER_SYSTEM/conceptIssues/sourceBrief 由脚本从 server/src/actions.ts 逐字抽取（后修正 sourceBrief 截断并复验），改提示词须两边同步（README 已注明）。
- 历史/收藏 demo 版用 localStorage（最多 30 组，配额不足时丢最旧）；URL 抓正文浏览器端受 CORS 限制，失败降级为标题/简介并在结果区如实标注、提示改粘贴文本。
- CI：.github/workflows/deploy-pages.yml，push main + workflow_dispatch；permissions contents:read/pages:write/id-token:write；concurrency group pages 不取消进行中部署；oven-sh/setup-bun + bun install --frozen-lockfile + bun run build（tsc 类型检查 + vite build）；configure-pages（enablement: true）→ upload-pages-artifact（demo/dist）→ deploy-pages。构建失败不发布。
- 本地干净验证（2026-12-17）：demo 拷至 /tmp 全新安装公开依赖，bun run build 通过（dist/index.html 0.78kB、JS 251.78kB/gzip 81.12kB、CSS 13.82kB，资源为 ./assets 相对路径）；模拟 Pages 子路径 /NotebookImmersiveAudioShop/ 静态服务，页面与 JS/CSS 均 200；产物无 Key 形字符串；--frozen-lockfile 复演通过，demo/bun.lock 已回填仓库供 CI 冻结安装。
- demo 与空间版差异：生成引擎（BYOK vs ctx.inference）、存储（localStorage vs SQLite）、链接抓取（浏览器 CORS 受限 vs 服务端）、多 Key 设置面板；界面、提示词模板、质量门、四槽位、时长逻辑一致。
