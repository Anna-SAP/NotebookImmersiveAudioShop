# NotebookLM 音频提示词工坊

把任意来源（PDF/论文/教材、网站/文章、视频教学、脱口秀、短文/帖子、会话/访谈、剧集、电影、小说、语言材料等）转化成可直接粘贴进 Google NotebookLM **Immersive Audio Overview → Custom Prompt** 的完整节目提示词。

一次生成四条构思——首选、短版、深度版、冒险版——形态与时长拉开，每条附 5 / 10 / 20 / 40 分钟时长推荐及理由、适合谁听、冷开场钩子、六维摘要（Format / Hosts / Voice / Tone / Music / Speed）和一键复制的英文 Custom Prompt。历史与收藏自动保存，每条构思可继续做 V1→V2 式微调变体（换形态、加冲突、加人物故事、改时长或自定义要求）。

## 在线 demo（GitHub Pages）

**https://anna-sap.github.io/NotebookImmersiveAudioShop/**

打开链接即可用，无需安装。这是纯静态页面、没有后端服务器，所以生成采用 **BYOK（自带 API Key）**：

1. 在页面顶部「模型接口设置」里填你自己的 API Key。默认是 Gemini 官方接口——没有 Key 的话去 [Google AI Studio 的 API Keys 页](https://aistudio.google.com/apikey) 免费创建一个；也可以切换到 Claude（Anthropic 官方接口，默认 claude-fable-5-2；注意 Claude Pro/Max 订阅不含 API 额度，需在 Claude Console 单独开通按量付费 Key）或 OpenAI 兼容接口（填 Base URL + Key + 模型名，需支持浏览器直连/CORS）。
2. 点「测试连接」确认 Key 可用，然后照常输入来源生成。
3. Key 只保存在你这台设备的浏览器里（localStorage），只发往你选的模型接口，不经过任何第三方服务器，也不会出现在仓库或构建产物里。历史与收藏同样只存在本机浏览器，换设备或清缓存会消失。
4. 一次生成会并行调用模型 5 次（制作人读法 + 四条构思），质量门不合格时还会自动重试；请留意你的额度与限流。没填 Key 时页面会明确提示，不会假装生成。

### CI：合并到 main 自动发布

`.github/workflows/deploy-pages.yml`：每次推送/合并到 `main`（或手动 workflow_dispatch）自动触发——在 `demo/` 里 `bun install --frozen-lockfile` + `bun run build`（含 TypeScript 类型检查），然后用 GitHub 官方 Pages 流程（configure-pages → upload-pages-artifact → deploy-pages）发布。构建失败 workflow 变红、不会发布半成品，线上保留上一个成功版本。首次运行会尝试自动启用 Pages；若失败，去仓库 Settings → Pages 把 Source 选为 "GitHub Actions" 后重跑即可。

## 输入方式

- **粘贴文本**：文章、帖子、对话记录、字幕、笔记；也可上传纯文本文件（txt / md / srt / vtt 等，2MB 以内）。
- **贴链接**：抓取页面正文后构思；抓不到正文时会降级为仅凭标题/简介构思，并在结果区如实标注。注意网页 demo 版由浏览器直接抓取，多数站点会因 CORS 抓不到，届时请把正文粘贴进来；Muse 空间版是服务端抓取，成功率更高。
- **标题 + 简介**：适合 PDF、剧集、电影等拿不到全文的来源。

再选来源类型、给谁听（自己学习 / 分享给朋友 / 通勤 / 睡前 / 和妈妈一起听 / 工作复盘）和节目语言即可生成。

## 提示词质量标准（核心）

生成逻辑内化了两轮真实实测迭代（V1 提示词包与一期 19:47 成片的 V2 复盘），要点：

- 冷开场 45 秒内立住核心冲突，不寒暄、不先报节目名；
- 分章结构：每章一个可听见的场景、一个冲突、一个关键事实或人物；
- 主持人 2–3 人、各有职责与立场、每章至少一次真实交锋，禁止轮流同意；
- 音乐当标点不当墙纸：主题变奏回收、对话时压低、关键数字前退场留静默；
- 语速约束：每分钟最多两个新数字、单人发言尽量不超过 25 秒；
- 准确性护栏：只基于来源、区分编辑/受访者/厂商赞助口径、数字标出处、不虚构采访与引言、不冒充真人；
- 按来源类型差异化（学习向重结构与可执行收获，娱乐向重人物与名场面并做剧透控制，等等）；
- 时长逻辑：5 = 单一观点/预告式精华，10 = 一篇/一集/一个主题，20 = 深度材料甜点位，40 = 仅限能分章复盘的长材料并提示注水风险。

还有一道质量门（`conceptIssues`）：生成的提示词若缺冷开场、分章、音乐压低/退场、准确性护栏、主持人交锋或语速约束，会自动带缺项重试一次。空间版与 demo 版共用同一套标准（见下「两份镜像」）。

## 两种运行形态

| | Muse 空间版 | 网页 demo 版（本仓库 CI 发布） |
|---|---|---|
| 入口 | Muse 里的 Space | https://anna-sap.github.io/NotebookImmersiveAudioShop/ |
| 生成 | Muse 运行时 `ctx.inference`，无需 Key | BYOK：用户自带 Gemini / Claude / OpenAI 兼容 Key，浏览器直连 |
| 历史/收藏 | SQLite（`app.db`，随 Space 保存） | 本机浏览器 localStorage |
| 贴链接抓正文 | 服务端抓取 | 浏览器抓取，受 CORS 限制，多数站点需改粘贴文本 |
| 代码 | `client/` + `server/` + `drizzle/` | `demo/`（独立 Vite 工程） |

**两份镜像**：制作人提示词模板、四槽位分工、质量门在空间版是 `server/src/actions.ts`，在 demo 版是 `demo/src/producer.ts`，应逐字一致；界面同理（`client/src/App.tsx` ↔ `demo/src/App.tsx`，demo 多了 Key 设置面板）。改一处请同步另一处。

## 技术栈

- **空间版**：Muse TypeScript Web Artifact（Space），`space.json` 为其元数据（slug：`notebooklm-yin-pin-ti-shi-ci-gong-fang`）。前端 React 19 + TanStack Query + Tailwind CSS v4 + lucide-react；后端 `@hatch/space-sdk` typed server actions；数据 SQLite + Drizzle ORM（`generations` / `concepts` 两表）；构建 Bun（`packageManager: bun@1.3.10`）。
- **demo 版**：`demo/` 独立工程，React 19 + Vite 6 + Tailwind CSS v4 + lucide-react（全部公开 npm 依赖，无 Muse 私有包），相对路径构建（`base: "./"`）适配 Pages 项目子路径。生成在 `demo/src/llm.ts`（Gemini `generateContent` + `responseSchema`；Anthropic `v1/messages` 浏览器直连；OpenAI 兼容 `chat/completions` + JSON 模式 + 客户端校验）。

## 目录结构与关键文件

```
.
├── .github/workflows/
│   └── deploy-pages.yml      # CI：main 推送 → 构建 demo → 发布 GitHub Pages
├── demo/                     # 网页 demo（静态站点，CI 构建对象）
│   ├── index.html
│   ├── vite.config.ts        # base "./" 相对路径
│   ├── package.json / bun.lock
│   └── src/
│       ├── App.tsx           # UI（空间版移植 + API Key 设置面板）
│       ├── producer.ts       # ★ 提示词模板镜像（与 server/src/actions.ts 同步）
│       ├── llm.ts            # BYOK 生成引擎（Gemini / Claude / OpenAI 兼容直连）
│       ├── store.ts          # localStorage 设置与历史
│       ├── types.ts
│       ├── main.tsx
│       └── theme.css
├── client/                   # Muse 空间版前端
│   ├── index.html
│   ├── build.mjs             # 客户端打包（委托 @hatch/space-sdk/build）
│   ├── tsconfig.json
│   └── src/
│       ├── App.tsx           # 全部 UI：输入台、四条构思卡、历史/收藏、微调变体
│       ├── api.ts            # 类型化 RPC 客户端（类型直取 server actions）
│       ├── main.tsx          # React 入口（QueryClientProvider + safe-area 根节点）
│       ├── theme.css         # 主题 token（浅/深色）、波形刻度、等宽提示词样式
│       └── globals.d.ts
├── server/                   # Muse 空间版后端
│   ├── tsconfig.json
│   └── src/
│       ├── actions.ts        # ★ 生成逻辑与质量标准所在：PRODUCER_SYSTEM 提示词模板、
│       │                     #   四槽位分工（SLOTS）、conceptIssues 质量门、URL 抓取、
│       │                     #   generateConcepts / refineConcept / listHistory /
│       │                     #   toggleFavorite / deleteGeneration 五个 action
│       └── schema.ts         # Drizzle 数据模型（generations / concepts）
├── drizzle/
│   ├── 0001_initial.sql
│   ├── 0002_generations_and_concepts.sql
│   └── meta/_journal.json    # 迁移日志
├── space.json                # Muse Space 元数据（名称、入口、runtime）
├── package.json              # 空间版依赖与脚本（build / typecheck）
├── bun.lock / bunfig.toml    # Bun 锁文件与安装配置（空间版）
├── tsconfig.base.json        # 共享 TypeScript 配置（strict 等）
├── DATA-PLAN.md              # 数据来源与设计意图记录（含质量标准出处）
├── AGENTS.md                 # 在 Muse 中迭代本 Space 的约定
└── README.md
```

想改提示词质量，先看 `PRODUCER_SYSTEM`（制作人系统提示词）、`SLOTS`（四条构思的分工）和 `conceptIssues`（质量门）——空间版在 `server/src/actions.ts`，demo 版在 `demo/src/producer.ts`，两边同步；想改界面与交互，看两边的 `App.tsx`。

## 本地运行 / 构建

### 网页 demo（任何环境可跑）

```bash
cd demo
bun install          # 或 npm install
bun run dev          # 本地开发
bun run build        # 类型检查 + 构建到 demo/dist（CI 用的就是这个）
bun run preview      # 预览构建产物
```

`demo/dist` 是纯静态文件，任意静态服务器托管即可（含 GitHub Pages 子路径）。

### Muse 空间版

空间版依赖 Muse 运行时提供的 `@hatch/space-sdk`（根 `package.json` 中为本地 `file:` 路径，由 Muse 环境注入；`lucide-react` 亦为运行时固定的本地包），因此根目录 `bun install` 在 Muse 之外会失败，这属预期——这也是 CI 只构建 `demo/` 的原因。

- **在 Muse 中迭代（推荐）**：把本仓库代码放回 Muse 的 Space 目录后，通过 Muse 的构建/审计流程发布；不要手改构建产物。
- 根 `package.json` 脚本（在 Muse 环境内可用）：`bun run build`（build:server + build:client）、`bun run typecheck`。

## 数据与隐私说明

本仓库只含源码与配置，不含数据库、用户输入、生成历史或任何密钥/令牌。空间版运行时数据（`app.db`）由 Muse 平台管理，不随代码走；demo 版的 API Key 与历史只存在访客自己的浏览器里，构建产物中没有任何 Key。

## 双端同步约定

本工具两个形态、同一套工艺，迭代必须双端同步，不允许只改一边：

- **Muse 原生空间版**（右侧 Preview）：`client/` + `server/src/actions.ts`，生成靠 Muse 运行时。
- **GitHub Pages demo 版**：`demo/`，生成靠访客自带 Key。

同步规则：

1. 提示词工艺（`PRODUCER_SYSTEM` / `SLOTS` / `conceptIssues` / `sourceBrief`）在 `server/src/actions.ts` 与 `demo/src/producer.ts` 逐字镜像，改一处必须改另一处。
2. 每次迭代的完整闭环：改代码 → 构建验证 → 推送 main（CI 自动部署 Pages）→ 原生空间重新构建发布 → 两端各验一次。
3. 只改 demo 专属（BYOK、localStorage、CI）或只改空间专属（运行时、数据库）时，在提交信息里注明单端改动及原因。
