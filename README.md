# NotebookLM 音频提示词工坊

把任意来源（PDF/论文/教材、网站/文章、视频教学、脱口秀、短文/帖子、会话/访谈、剧集、电影、小说、语言材料等）转化成可直接粘贴进 Google NotebookLM **Immersive Audio Overview → Custom Prompt** 的完整节目提示词。

一次生成四条构思——首选、短版、深度版、冒险版——形态与时长拉开，每条附 5 / 10 / 20 / 40 分钟时长推荐及理由、适合谁听、冷开场钩子、六维摘要（Format / Hosts / Voice / Tone / Music / Speed）和一键复制的英文 Custom Prompt。历史与收藏自动保存，每条构思可继续做 V1→V2 式微调变体（换形态、加冲突、加人物故事、改时长或自定义要求）。

## 输入方式

- **粘贴文本**：文章、帖子、对话记录、字幕、笔记；也可上传纯文本文件（txt / md / srt / vtt 等，2MB 以内）。
- **贴链接**：服务端抓取页面正文后构思；抓不到正文时会降级为仅凭标题/简介构思，并在结果区如实标注。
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

服务端还有一道质量门（`conceptIssues`）：生成的提示词若缺冷开场、分章、音乐压低/退场、准确性护栏、主持人交锋或语速约束，会自动带缺项重试一次。

## 技术栈

- **运行形态**：Muse TypeScript Web Artifact（Space），`space.json` 为其元数据（slug：`notebooklm-yin-pin-ti-shi-ci-gong-fang`）。
- **前端**：React 19 + TanStack Query + Tailwind CSS v4 + lucide-react，单页应用，中文纵向排版、手机优先。
- **后端**：`@hatch/space-sdk` 的 typed server actions；生成走运行时提供的 `ctx.inference.complete`（Zod schema 约束结构化输出），四条构思并行生成（一次调用一个槽位）。
- **数据**：SQLite + Drizzle ORM；`generations`（一次生成：来源快照 + 制作人读法）与 `concepts`（每条构思，含收藏标记与父构思 id 支持变体谱系）两表。
- **构建**：Bun（`packageManager: bun@1.3.10`）。

## 目录结构与关键文件

```
.
├── client/
│   ├── index.html            # 页面入口
│   ├── build.mjs             # 客户端打包（委托 @hatch/space-sdk/build）
│   ├── tsconfig.json
│   └── src/
│       ├── App.tsx           # 全部 UI：输入台、四条构思卡、历史/收藏、微调变体
│       ├── api.ts            # 类型化 RPC 客户端（类型直取 server actions）
│       ├── main.tsx          # React 入口（QueryClientProvider + safe-area 根节点）
│       ├── theme.css         # 主题 token（浅/深色）、波形刻度、等宽提示词样式
│       └── globals.d.ts
├── server/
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
├── package.json              # 依赖与脚本（build / typecheck）
├── bun.lock / bunfig.toml    # Bun 锁文件与安装配置
├── tsconfig.base.json        # 共享 TypeScript 配置（strict 等）
├── DATA-PLAN.md              # 数据来源与设计意图记录（含质量标准出处）
├── AGENTS.md                 # 在 Muse 中迭代本 Space 的约定
└── README.md
```

想改提示词质量，先看 `server/src/actions.ts` 里的 `PRODUCER_SYSTEM`（制作人系统提示词）、`SLOTS`（四条构思的分工）和 `conceptIssues`（质量门）；想改界面与交互，看 `client/src/App.tsx`。

## 本地运行 / 构建

本应用是 Muse 平台的 TypeScript Space，依赖运行时提供的 `@hatch/space-sdk`（`package.json` 中为本地 `file:` 路径，由 Muse 环境注入；`lucide-react` 亦为运行时固定的本地包）。因此：

- **在 Muse 中迭代（推荐）**：把本仓库代码放回 Muse 的 Space 目录后，通过 Muse 的构建/审计流程发布；不要手改构建产物。
- **在普通环境查看/改代码**：可直接阅读与编辑源码；`bun install` 会因上述 `file:` 依赖在 Muse 之外无法解析而失败，这属预期。若要脱离 Muse 独立运行，需要自行替换：用等价的 RPC 层替代 `@hatch/space-sdk` 的 action/inference/db 运行时、把 `lucide-react` 换成 npm 版本，并为 `ctx.inference.complete` 接入自己的模型 API。

`package.json` 中已定义的脚本（在 Muse 环境内可用）：

```bash
bun run build       # build:server + build:client
bun run typecheck   # client 与 server 两份 tsconfig 的类型检查
```

## 数据与隐私说明

本仓库只含源码与配置，不含数据库、用户输入、生成历史或任何密钥/令牌。运行时数据（`app.db`）由 Muse 平台管理，不随代码走。
