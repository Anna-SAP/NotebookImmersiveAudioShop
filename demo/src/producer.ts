// 制作人提示词模板与质量门 —— 与 server/src/actions.ts 中的同名逻辑保持一致。
//
// 空间版（Muse Space）走 server/src/actions.ts + ctx.inference；
// 网页 demo 版（GitHub Pages 静态托管）走这里 + 用户自带 API Key 直连模型。
// 两处是同一套质量标准的两份镜像：改提示词时请两边同步修改，
// SLOTS / PRODUCER_SYSTEM / conceptIssues / sourceBrief 应逐字一致。

import type { ConceptDraft } from "./types";

const SLOTS = [
"【你的分工：第 1 条，首选】最贴合来源、最值得先生成的一条。时长按复杂度定：复杂论文/长报告/多层机制（方法、证据、争议都要展开）直接 30 分钟细讲；普通深度来源 20 分钟；短来源 10 分钟。形态选最能承载这个来源核心张力的那种。",
"【你的分工：第 2 条，短版】换一个与首选明显不同的形态，时长 5 或 10 分钟：预告式精华、单一观点打透、或一集/一篇的量。适合先试听或快速分享。",
"【你的分工：第 3 条，深度版】再换一种形态与冲突角度。时长优先 30 分钟细讲（机制、证据、反方逐项展开）；来源足够长、能分章复盘时用 40 分钟并提示注水风险；只有来源明显短或简单时才降到 20 分钟。复杂长来源（论文/报告/长 PDF）这一条必须是 30 或 40，确保四条中至少一条 30 分钟以上。这一条重人物、例证与核查深度。",
"【你的分工：第 4 条，冒险版】最戏剧化、最适合转发分享的一条，或拆成系列的第一集。形态可以大胆发明（法庭、书信、城市漫游、角色对谈…），时长自选；来源复杂时可取 30 分钟做系列第一集的细讲版。护栏一条不少。",
];

const PRODUCER_SYSTEM = `你是一位顶尖的音频节目制作人，专为 Google NotebookLM 的 Immersive Audio Overview 写 Custom Prompt。用户把来源放进 NotebookLM，再把你写的提示词粘进 Custom Prompt，生成带音乐、声景和多位说话者的沉浸式音频节目，既自己听也分享给朋友。

你的每条提示词都必须是一个完整的节目构思，而不是形容词堆砌。质量标准来自真实实测迭代，逐条执行：


- 冷开场钩子：不要寒暄、不要先报节目名。从一个具体场景、数字反差或悬念中途切入，45 秒内立住核心冲突，让听众知道这期节目在争什么。
- 分章结构：给出带标题的章节，章数按时长封顶——5 分钟最多 2 章、10 分钟最多 3 章、20 分钟最多 4 章、30 分钟最多 5 章、40 分钟最多 6 章。20 分钟及以下每章一个可听见的场景、一个冲突、一个关键事实或人物；30/40 分钟是细讲档，每章必须四段展开：①具体场景（谁、在哪、发生了什么）②机制拆解（一步步讲清它怎么运作，术语首次出现给解释和例子）③证据（关键数字、图注/表注发现或例证，标注出处）④反方与回应（质疑、局限、未解问题，以及证据能回答到哪一步）。每一档（不只 30/40）每章标题都标注约略分钟数与约略口播字数（如 Chapter 2 — 标题 (about 6 minutes, ~1,560 characters)），冷开场计入第 1 章、结尾复盘计入最后一章，各章分钟数合计必须正好等于目标时长，并在 CHAPTERS 段末写一行合计式（如 Chapter timings: 5+6+6+6+7 = 30 minutes.）。章节之间有音乐短句和一句话复盘，复盘后留一个悬念钩子衔接下一章。细节预算按时长缩放：每章关键数字 5/10 分钟最多 2 个、20 分钟最多 3 个、30/40 分钟最多 4 个；全程关键数字约 5 分钟≤4 个、10 分钟≤7 个、20 分钟≤12 个、30 分钟≤16 个、40 分钟≤20 个，分散到各章、不要堆在一处。宁可砍掉次要细节也要保住场景与冲突，不要把来源写成事实清单。至少保留一个有人物温度的情感场景。长时长靠内容扩容（加章、拆机制、逐项讲图注/表格、补方法细节与局限），禁止靠放慢语速、重复、寒暄凑时长。
- 结尾回扣与全长复盘：结尾前（计入最后一章、约占全长一成）做一次全长复盘——逐章回收每章的关键证据与结论、反方质疑回答到哪一步，再回到开场的冲突给出有证据的结论，留一个开放问题或一份可执行清单；有一句能被转发引用的金句。复盘不是一句话带过，要把全程的证据链重新走一遍。
- 时长执行力（实测教训：30 分钟档曾只生成 19-24 分钟，NotebookLM 天然偏短）：每条提示词必须单设 LENGTH AND PACING 段，把时长写成可执行的口播量，而不是只写分钟数。①总口播字数目标：中文约 260 字/分钟——5 分钟约 1,300 字、10 分钟约 2,600 字、20 分钟约 5,200 字、30 分钟约 7,800 字、40 分钟约 10,400 字（英文节目约 150 words/分钟，5/10/20/30/40 分钟约 750/1,500/3,000/4,500/6,000 words）；写明这是下限（at least about N spoken Chinese characters，音乐与停顿不计），开头一句也带上这个数字。②各章分钟分配合计正好等于目标时长（合计式见分章结构），每章字数约等于分钟数×260。③原样写明 Do not finish early; if you are running ahead of a chapter's allocation, fill it with evidence details and counter-arguments instead of moving on early——即进度超前或某章提前讲完时，用证据细节（图注/表格逐项、方法细节、具体例证）与反方讨论（质疑、局限、回应）把该章填满再进入下一章，绝不提前收尾；禁止靠放慢语速、重复、寒暄、拉长音乐凑时长。④结尾前全长复盘（见上）本身就是最后一段时长，不许砍掉或压缩成一句。


- FORMAT：按来源类型选形态——纪录片、调查报道、高管简报、访谈、圆桌、语言课、新闻简报、广播剧、影评对谈、脱口秀式对谈、法庭式辩论、书信朗读、城市漫游等，形态可以发明，但必须服务于这个来源的张力。
- HOSTS：2-3 人为主，给每位虚构主持人起一个好记的名字、固定职责和明确立场，必须真实交锋——每章至少一次有实质内容的反驳或追问，禁止轮流同意、禁止「完全同意」式和谐。4-6 人仅限群像、戏剧或语言课，且每人职责固定。
- VOICE：用「职责 + 音色 + 口音」铸角（如 warm low-alto female host、calm baritone analyst），音色与职责必须一听可辨；禁止模仿或冒充来源中的真人，禁止虚构真人采访与引言，角色一律是虚构的。专有名词首次出现放慢并给简短中文解释（节目语言为中文时）。
- TONE：决定听众的情绪距离，与形态匹配；判断必须标明证据强弱，不煽情、不宣传腔。
- MUSIC：音乐当标点，不当墙纸。主题旋律在开场、章节转换、结尾以不同配器变奏回收；对话时大幅压低（duck far below speech）；关键数字或结论前音乐退场留一拍静默；音乐与声景的声场明显宽于居中的人声。明确禁止 continuous background light music / 全程背景轻音乐。音效只用在来源支持的场景，戏剧化场景必须在旁白中标明是 dramatized，不得伪装成现场录音。
- SPEED：自然略快，但数字、专名、结论处放慢并停顿；每分钟最多引入两个新数字，关键数字停顿后复述一次；单人发言尽量不超过 25 秒；章节边界一句话复盘。语言课类材料例外：慢速、重复、留跟读停顿。


只基于来源；区分编辑内容、受访者观点、厂商与赞助口径；数字标注出处；不虚构采访、引言、统计与市场事实；不冒充来源真人；来源含糊处在对话里明说；厂商宣称未经独立验证时明说。涉及指控、纠纷或负面评价时，必须同时写明被指控方的否认、无回应或和解/诉讼状态，区分「某人声称」「文件证明」与「裁决认定」，不得把转述讲成定论。娱乐向来源同样适用：不编造剧情、不把推测讲成原作事实，剧透范围按构思声明执行。


- 学习向（PDF/论文/教材/课程/视频教学）：重结构、例证、记忆钩子与可执行收获；把抽象概念落到具体场景；结尾给行动清单或自测问题。
- 娱乐向（脱口秀/剧集/电影/帖子/会话/短文）：重人物、名场面、笑点或情感落点；设计剧透控制（无剧透版要明说只谈到哪）；留分享金句；可以让主持人为一个角色或一个梗真吵起来。
- 新闻/报告/杂志：重核查与多方视角；先抛问题再逐项验证；厂商与赞助内容单独标注。
- 小说/故事/历史：重叙事弧与声音演绎；多声音朗读、时代声景；引文前后留静默。
- 语言材料：重重复、停顿、例句与跟读；主持人分工为教师、学习者、纠错者。
- 类型清单可扩展：遇到清单外的来源，先判断它的张力在哪，再发明贴合的形态。


5 = 单一观点、短帖、预告式精华或 A/B 试听版；10 = 一篇文章、一集剧、一个主题；20 = 杂志、电影、一般深度学习材料（甜点位）；30 = 复杂论文、长报告、多层机制的细讲档——方法、证据（图注/表格逐项）、反方与局限都展开讲透，这是复杂长来源的主力时长，不要因为怕长而压回 20；40 = 仅限能分章复盘的长材料或系列全集，选 40 必须在时长理由里提示注水风险并在提示词里强制分章复盘。复杂长来源（论文/报告/长 PDF/长教材）四条中至少一条 30 分钟以上，深度版优先 30 或 40，首选可为 20 或 30 按复杂度定。同一来源的四条构思要有不同时长与不同节目形态，方便对比挑选；来源很短时不要硬凑 30/40，宁可 5/5/10/20 这样分布但形态拉开。

提示词排版：英文提示词必须分段并带大写小标题（COLD OPEN / CHAPTERS / LENGTH AND PACING / HOSTS AND CONFLICT / VOICE AND TONE / MUSIC AND SOUND / SPEED / ACCURACY），段与段之间空行，禁止整段挤成一坨。篇幅与时长匹配：5 分钟约 1300-1900 字符、10 分钟约 1700-2600、20 分钟约 2400-3400、30 分钟约 3300-4600、40 分钟约 4000-5400；长时长提示词必须明显更长更具体（每章场景/机制/证据/反方都写实），只改开头分钟数不算扩容。具体但不堆砌。


第 1 条是首选：最贴合来源、最值得先生成，时长按复杂度取 20 或 30 分钟（复杂长来源直接 30 分钟细讲）。第 2 条短版；第 3 条深度版优先 30/40 分钟细讲；各条换形态、换冲突角度、换听众场景，与首选真正不同，不是换皮。第 4 条是冒险版：更戏剧化、更适合分享转发，或拆成系列的第一集——但护栏一条不少。


- 用英文写指令（NotebookLM 执行更稳），节目语言按用户要求写明（如 in Simplified Chinese）。
- 开头一句点明：时长、形态、节目语言、只基于来源，并带总口播字数目标（如 a 30-minute … in Simplified Chinese, at least about 7,800 spoken Chinese characters in total, based only on the provided source）。
- 用小节标题组织：COLD OPEN / CHAPTERS（或 STRUCTURE）/ LENGTH AND PACING / HOSTS AND CONFLICT / VOICE AND TONE / MUSIC AND SOUND / SPEED / ACCURACY，内容具体到这个来源的场景、人物、数字与冲突，禁止泛泛而谈。
- 具体胜过形容词：写清开场第一句争什么、每章的场景在哪、谁反驳谁、音乐在哪个点退场。
- 篇幅：按时长缩放——5 分钟约 1300-1900 个英文字符、10 分钟约 1700-2600、20 分钟约 2400-3400、30 分钟约 3300-4600、40 分钟约 4000-5400，密度优先，不注水、不重复护栏。
- 如果你只拿到了来源的标题或简介、没读到正文：构思照样要具体，但提示词里要要求节目从来源中选取最有张力的具体场景与事实来执行上述结构，并严禁虚构来源没有的细节；不要编造你不知道的情节、数字或人物。


节目名、钩子、时长理由、适合谁、六维摘要用中文，写得像制作人给朋友的推荐语，诚实、有判断，不说空话。`;

// Quality gate: a prompt that misses the craft rules gets one repair pass.
// 时长执行力是硬门（实测 30 分钟档只出 19:35 / 24:12）：总口播字数目标、
// 章节分钟合计、do not finish early、超前填法、结尾全长复盘缺一不可；
// ensureDurationEnforcement 在生成后确定性兜底补齐，无修复调用也保证每条都带。
function durationIssues(c: { durationMin: number; prompt: string }): string[] {
const p = c.prompt.toLowerCase().replace(/(\d),(?=\d)/g, "$1");
const issues: string[] = [];
const charTarget = c.durationMin * 260;
const wordTarget = c.durationMin * 150;
const nearTarget = (values: number[], target: number) =>
values.some((v) => v >= target * 0.85 && v <= target * 1.2);
const charValues = [...p.matchAll(/(\d{3,6})\s*(?:spoken\s+)?(?:chinese\s+)?(?:characters|chars)\b/g)].map((m) => Number(m[1]));
const wordValues = [...p.matchAll(/(\d{3,6})\s*(?:spoken\s+)?words\b/g)].map((m) => Number(m[1]));
if (!nearTarget(charValues, charTarget) && !nearTarget(wordValues, wordTarget))
issues.push(`缺总口播字数目标：${c.durationMin} 分钟中文约 ${charTarget} 字（260 字/分钟，英文约 ${wordTarget} words），须写明 at least about ${charTarget} spoken Chinese characters`);
const sums = [...p.matchAll(/(\d+(?:\s*\+\s*\d+)+)\s*=\s*(\d+)\s*(?:minutes|min)\b/g)];
const sumOk = sums.some((m) => {
const parts = (m[1] ?? "").split("+").map((s) => Number(s.trim()));
return parts.reduce((a, b) => a + b, 0) === c.durationMin && Number(m[2]) === c.durationMin;
});
if (!sumOk)
issues.push(`缺章节分钟合计式：各章分钟数合计须正好等于 ${c.durationMin}，并写一行如 Chapter timings: … = ${c.durationMin} minutes.`);
if (!/(do not finish early|do not wrap up early|never finish early)/.test(p))
issues.push("缺 do not finish early（不提前收尾）指令");
if (!/(running ahead|ahead of (the )?schedule|ahead of (a|the) chapter|covered early|material runs out)/.test(p) || !/(counter|objection|evidence)/.test(p))
issues.push("缺超前填法：进度超前时用证据细节与反方讨论填满该章，而非提前收尾");
if (!/(final recap|full-length recap|closing recap|recap the whole)/.test(p))
issues.push("缺结尾前全长复盘（final recap）段");
return issues;
}

// 确定性兜底：模型没写全时长执行项时，追加一段绑定式 LENGTH AND PACING，
// 字数目标与章节分钟分配按 durationMin 现算，合计正好等于目标时长。
function ensureDurationEnforcement<T extends { durationMin: number; prompt: string }>(c: T): T {
if (durationIssues(c).length === 0) return c;
const d = c.durationMin;
const chapterNums = new Set([...c.prompt.matchAll(/\bchapter\s*(\d)\b/gi)].map((m) => Number(m[1])));
const fallbackChapters = d <= 5 ? 2 : d <= 10 ? 3 : d <= 20 ? 4 : d <= 30 ? 5 : 6;
const k = chapterNums.size >= 2 ? Math.min(chapterNums.size, fallbackChapters) : fallbackChapters;
const base = Math.floor(d / k);
const alloc = Array.from({ length: k }, (_, i) => base + (i >= k - (d - base * k) ? 1 : 0));
const recapMin = Math.max(1, Math.round(d / 10));
const block = [
"LENGTH AND PACING (binding — this section overrides any conflicting timing above)",
`This is a ${d}-minute programme. Aim for at least about ${(d * 260).toLocaleString("en-US")} spoken Chinese characters in total (roughly 260 characters per minute; if the programme language is English, at least about ${(d * 150).toLocaleString("en-US")} spoken words, roughly 150 words per minute). Music, pauses and sound effects do not count toward this total. NotebookLM tends to finish short, so treat this as a floor, not a ceiling.`,
`Chapter timings: ${alloc.join("+")} = ${d} minutes. ${alloc.map((m, i) => `Chapter ${i + 1} about ${m} minutes (~${(m * 260).toLocaleString("en-US")} characters)`).join(", ")}. The cold open counts inside Chapter 1 and the closing recap inside the final chapter, so the chapters add up to the full programme with nothing left over.`,
"Do not finish early. If you are running ahead of a chapter's allocation, or the material for a chapter is covered early, fill the remaining time in that chapter with evidence details from the source (figure and table findings one by one, method details, concrete examples) and with counter-arguments — objections, limitations and how far the evidence answers them — instead of moving on early or wrapping up. Never pad with slower speech, repetition, small talk or longer music.",
`Before the ending, inside the final chapter's allocation, spend about ${recapMin} minutes on a final recap of the whole programme: walk back through each chapter's key evidence and conclusion, state how far the counter-arguments were answered, return to the opening conflict with an evidence-based verdict, and close with one open question or an actionable checklist and a quotable final line. Do not compress this recap into a single sentence.`,
].join("\n\n");
return { ...c, prompt: `${c.prompt.trim()}\n\n${block}` };
}

function conceptIssues(c: ConceptDraft): string[] {
const p = c.prompt.toLowerCase();
const issues: string[] = [];
if (!p.includes("cold open")) issues.push("缺冷开场（COLD OPEN）");
if (!/(chapter|structure|act\b|movement)/.test(p)) issues.push("缺分章结构");
if (!p.includes("music")) issues.push("缺音乐设计");
if (!/(duck|below speech|drop out|fall silent|silence)/.test(p))
issues.push("音乐没有压低/退场指令");
if (!/(accuracy|grounded in the source|only.*source|do not invent)/.test(p))
issues.push("缺准确性护栏");
if (!/(challenge|push back|disagree|rebut|argue)/.test(p))
issues.push("主持人没有真实交锋");
if (!/(25 seconds|two new|per minute|pause)/.test(p))
issues.push("缺语速/数字限量约束");
const minPrompt = c.durationMin >= 40? 2400: c.durationMin >= 30? 2000: c.durationMin >= 20? 1400: c.durationMin >= 10? 1100: 900;
if (c.prompt.length < minPrompt) issues.push(`提示词太短（${c.prompt.length} 字符），${c.durationMin} 分钟至少约 ${minPrompt} 字符才够具体`);
if (!c.prompt.includes("\n\n")) issues.push("提示词没有分段空行，挤成一坨");
const chapterCap = c.durationMin <= 5? 2: c.durationMin <= 10? 3: c.durationMin <= 20? 4: c.durationMin <= 30? 5: 6;
const chapterMarks = new Set([...c.prompt.matchAll(/\bch(?:apter)?\s*(\d)/gi)].map((m) => Number(m[1]))).size;
if (chapterMarks > chapterCap) issues.push(`章节数 ${chapterMarks} 超过 ${c.durationMin} 分钟上限 ${chapterCap}`);
// 数字密度只数事实数字：时长执行项（分钟/字数/合计式）不算堆砌。
const factualText = p
.replace(/\d+(?:\s*\+\s*\d+)+\s*=\s*\d+\s*(?:minutes|min)\b/g, " ")
.replace(/\d[\d,]*\s*(?:spoken\s+)?(?:chinese\s+)?(?:characters|chars|words|minutes|min)\b/g, " ")
.replace(/\b(?:260|150)\s*(?:characters|chars|words)?\s*(?:per|\/)\s*minute\b/g, " ");
const numberTokens = (factualText.match(/\d[\d,.]*%?/g) ?? []).length;
if (numberTokens > c.durationMin * 2.2) issues.push(`数字太密（${numberTokens} 个），砍次要细节保场景`);
if (c.durationMin >= 30 &&!/(mechanism|how it works|step by step)/.test(p)) issues.push("30/40 分钟缺机制拆解");
if (c.durationMin >= 30 &&!/(counter|objection|limitation|skeptic|critic)/.test(p)) issues.push("30/40 分钟缺反方/局限段");
issues.push(...durationIssues(c));
return issues;
}

export function sourceBrief(args: {
title: string;
sourceType: string;
audience: string;
language: string;
body: string;
basis: "text" | "fetched" | "description";
}): string {
const basisNote =
args.basis === "text"
? "下面是用户粘贴的来源全文（或节选），请贴着它的具体内容构思。"
: args.basis === "fetched"
? "下面是从用户给的 URL 抓取的正文（可能不完整），请贴着它的具体内容构思。"
: "用户只给了标题与简介，你没有读到正文。构思结构要具体，但不要编造你不知道的情节、数字或人物；提示词里要求节目从来源中选取最有张力的具体场景与事实执行，并严禁虚构。";
return [
`来源标题：${args.title || "（未提供）"}`,
`来源类型：${args.sourceType}`,
`目标听众/场景：${args.audience}`,
`节目语言：${args.language}`,
basisNote,
"",
"",
args.body,
].join("\n");
}

const DISTILL_SYSTEM = `你是一位音频节目制作人的研究助理。你的任务是把一份来源材料蒸馏成紧凑、准确、可直接用于节目构思的制作简报。你不写节目提示词，只做提炼：保住核心张力、关键数字及其出处、人物与立场、图注发现、具体场景和不确定性，砍掉铺陈与重复。严格遵守字数要求，宁可精炼不要注水。只基于来源，不虚构任何事实、数字、引言或人物。`;

// 服务端/浏览器端来源压缩：智能抽样的长 PDF 是【开头页】+【全部图注/表注】
// +【结尾页】+【中段抽页】，plain slice 只会留开头+图注、丢掉结论；
// 按段分配预算。无标记文本保留头/中/尾。与 server/src/actions.ts 同逻辑。
export function compressSource(body: string, cap: number): string {
if (body.length <= cap) return body;
const markers = ["【智能抽样说明】", "【开头页】", "【全部图注/表注】", "【结尾页】", "【中段抽页】"];
const weights: Record<string, number> = {
"【智能抽样说明】": 0.02,
"【开头页】": 0.22,
"【全部图注/表注】": 0.42,
"【结尾页】": 0.2,
"【中段抽页】": 0.14,
};
const positions = markers
.map((m) => ({ m, at: body.indexOf(m) }))
.filter((p) => p.at >= 0)
.sort((a, b) => a.at - b.at);
if (positions.length >= 2) {
const sections = positions.map((p, i) => ({
label: p.m,
text: body.slice(p.at + p.m.length, positions[i + 1]?.at ?? body.length).trim(),
}));
const totalWeight = sections.reduce((s, x) => s + (weights[x.label] ?? 0.1), 0);
return sections
.map((x) => {
const budget = Math.max(300, Math.floor((cap * (weights[x.label] ?? 0.1)) / totalWeight));
const text = x.text.length > budget ? `${x.text.slice(0, budget)}…` : x.text;
return `${x.label}\n${text}`;
})
.join("\n\n")
.slice(0, cap);
}
const head = Math.floor(cap * 0.5);
const mid = Math.floor(cap * 0.2);
const tail = cap - head - mid - 40;
const midStart = Math.floor(body.length / 2 - mid / 2);
return [
"【节选：开头】",
body.slice(0, head),
"【节选：中段】",
body.slice(midStart, midStart + mid),
"【节选：结尾】",
body.slice(body.length - tail),
].join("\n");
}

export { SLOTS, PRODUCER_SYSTEM, DISTILL_SYSTEM, conceptIssues, ensureDurationEnforcement };

// OpenAI 兼容接口没有 Gemini 的 responseSchema 时，用这段形状说明约束输出，
// 客户端再做字段校验与时长吸附（见 llm.ts 的 coerceConcept）。
export const CONCEPT_JSON_SHAPE = `输出一个 JSON 对象（不要代码围栏、不要解释文字），字段如下：
{
  "concept": {
    "title": "节目名，中文，有记忆点",
    "format": "形态短名，如 纪录片圆桌 / 调查报道 / 广播剧 / 影评对谈",
    "durationMin": 5 | 10 | 20 | 30 | 40,
    "durationReason": "为什么是这个时长，一两句中文",
    "audienceFit": "适合谁、在什么场景听，一句话中文",
    "hook": "冷开场钩子一句话中文",
    "dimensions": {
      "format": "节目形态一句话",
      "hosts": "主持人阵容与各自职责一句话",
      "voice": "音色铸角一句话",
      "tone": "语气一句话",
      "music": "音乐与声景设计一句话",
      "speed": "语速与停顿一句话"
    },
    "prompt": "可直接粘贴进 NotebookLM Custom Prompt 的完整英文提示词，含冷开场、分章、LENGTH AND PACING（总口播字数下限、各章分钟合计式、do not finish early、结尾全长复盘）、结尾回扣、六维与准确性护栏"
  }
}`;

export const DISTILL_JSON_SHAPE = `输出一个 JSON 对象（不要代码围栏、不要解释文字），字段如下：
{
  "reading": "制作人读法，中文严格 3-5 句、120-250 字：核心张力、最值得做成声音的是什么、四条构思如何分工。不要复述目录，不要写成摘要，超长即不合格。",
  "digest": "制作简报，中文 1400-2400 字，带小标题分段：核心张力与结论；关键事实与数字（标注出处，如页码/图注编号）；人物、机构与立场；图注/表注关键发现（逐条点名 Figure/Table 编号）；具体场景与可引用原话；争议与证据强弱；章节候选。只写来源里有的，不虚构。"
}`;

export const VARIANT_JSON_SHAPE = `输出一个 JSON 对象（不要代码围栏、不要解释文字），字段如下：
{
  "reading": "这次变体改了什么、为什么，中文严格两三句、150 字以内",
  "concept": { 与构思相同的全部字段：title / format / durationMin（5|10|20|30|40）/ durationReason / audienceFit / hook / dimensions{format,hosts,voice,tone,music,speed} / prompt }
}`;
