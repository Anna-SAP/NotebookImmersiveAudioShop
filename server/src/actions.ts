// NotebookLM 音频提示词工坊
//
// The craft rules below come from two real iterations with this user:
// a V1 prompt pack for MultiLingual #258 and a measured V2 review of the
// 19:47 episode it produced (8.2/10; near-mono soundstage, too few pauses,
// hosts too agreeable, no human portrait). They are encoded as generation
// logic, not shown as copy.

import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { desc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

const DURATIONS = [5, 10, 20, 40] as const;

const dimensionSchema = z.object({
format: z.string().describe("节目形态，一句话，如「行业纪录片 + 三人圆桌质询」"),
hosts: z.string().describe("主持人阵容与各自职责，一句话"),
voice: z.string().describe("音色铸角，一句话"),
tone: z.string().describe("语气，一句话"),
music: z.string().describe("音乐与声景设计，一句话"),
speed: z.string().describe("语速与停顿，一句话"),
});

const conceptSchema = z.object({
title: z.string().describe("节目名，中文，有记忆点，像一档真节目而不是栏目说明"),
format: z.string().describe("形态短名，如 纪录片圆桌 / 调查报道 / 广播剧 / 影评对谈"),
durationMin: z
.union([z.literal(5), z.literal(10), z.literal(20), z.literal(40)])
.describe("推荐时长，只能是 5/10/20/40"),
durationReason: z.string().describe("为什么是这个时长，一两句中文，诚实说明取舍"),
audienceFit: z.string().describe("适合谁、在什么场景听，一句话中文"),
hook: z.string().describe("冷开场钩子一句话中文，让人立刻想听下去"),
dimensions: dimensionSchema,
prompt: z
.string()
.describe(
"可直接粘贴进 NotebookLM Custom Prompt 的完整英文提示词，含冷开场、分章、结尾回扣、六维与准确性护栏",
),
});

type Concept = z.infer<typeof conceptSchema>;

const slotResultSchema = z.object({ concept: conceptSchema });

const readingResultSchema = z.object({
reading: z
.string()
.describe(
"你对这个来源的读法，中文 3-5 句：核心张力是什么、最值得做成声音的是什么、四条构思如何分工。不要复述目录。",
),
});

// Four concepts are generated in parallel, one call per slot, so the roles
// are assigned up front to keep forms and durations apart.
const SLOTS = [
"【你的分工：第 1 条，首选】最贴合来源、最值得先生成的一条，时长取甜点位（多数来源是 20 分钟，短来源用 10 分钟）。形态选最能承载这个来源核心张力的那种。",
"【你的分工：第 2 条，短版】换一个与首选明显不同的形态，时长 5 或 10 分钟：预告式精华、单一观点打透、或一集/一篇的量。适合先试听或快速分享。",
"【你的分工：第 3 条，深度版】再换一种形态与冲突角度，时长 20 分钟；只有来源足够长、能分章复盘时才用 40 分钟并提示注水风险。这一条重人物、例证或核查深度。",
"【你的分工：第 4 条，冒险版】最戏剧化、最适合转发分享的一条，或拆成系列的第一集。形态可以大胆发明（法庭、书信、城市漫游、角色对谈…），时长自选。护栏一条不少。",
];

const variantResultSchema = z.object({
reading: z.string().describe("这次变体改了什么、为什么，中文两三句"),
concept: conceptSchema,
});

const PRODUCER_SYSTEM = `你是一位顶尖的音频节目制作人，专为 Google NotebookLM 的 Immersive Audio Overview 写 Custom Prompt。用户把来源放进 NotebookLM，再把你写的提示词粘进 Custom Prompt，生成带音乐、声景和多位说话者的沉浸式音频节目，既自己听也分享给朋友。

你的每条提示词都必须是一个完整的节目构思，而不是形容词堆砌。质量标准来自真实实测迭代，逐条执行：


- 冷开场钩子：不要寒暄、不要先报节目名。从一个具体场景、数字反差或悬念中途切入，45 秒内立住核心冲突，让听众知道这期节目在争什么。
- 分章结构：给出带标题的章节，章数按时长封顶——5 分钟最多 2 章、10 分钟最多 3 章、20 分钟最多 4 章、40 分钟最多 6 章。每章一个可听见的场景、一个冲突、一个关键事实或人物；章节之间有音乐短句和一句话复盘。细节预算：每章最多 3 个关键数字，宁可砍掉次要细节也要保住场景与冲突，不要把来源写成事实清单——提示词里塞得越满，NotebookLM 越会赶进度、丢停顿。至少保留一个有人物温度的情感场景。
- 结尾回扣：回到开场的冲突，给出有证据的结论，再留一个开放问题或一份可执行清单；有一句能被转发引用的金句。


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


5 = 单一观点、短帖、预告式精华或 A/B 试听版；10 = 一篇文章、一集剧、一个主题；20 = 杂志、长报告、电影、深度学习材料（甜点位）；40 = 仅限能分章复盘的长材料或系列全集，选 40 必须在时长理由里提示注水风险并在提示词里强制分章复盘。同一来源的四条构思要有不同时长与不同节目形态，方便对比挑选；来源很短时不要硬凑 40，宁可 5/5/10/20 这样分布但形态拉开。

提示词排版：英文提示词必须分段并带大写小标题（COLD OPEN / CHAPTERS / HOSTS AND CONFLICT / VOICE AND TONE / MUSIC AND SOUND / SPEED / ACCURACY），段与段之间空行，禁止整段挤成一坨。篇幅与时长匹配：20 分钟约 2500-4500 字符，短节目相应更短；具体但不堆砌。


第 1 条是首选：最贴合来源、最值得先生成，时长取甜点位。第 2、3 条换形态、换冲突角度、换听众场景，与首选真正不同，不是换皮。第 4 条是冒险版：更戏剧化、更适合分享转发，或拆成系列的第一集——但护栏一条不少。


- 用英文写指令（NotebookLM 执行更稳），节目语言按用户要求写明（如 in Simplified Chinese）。
- 开头一句点明：时长、形态、节目语言、只基于来源。
- 用小节标题组织：COLD OPEN / CHAPTERS（或 STRUCTURE）/ HOSTS AND CONFLICT / VOICE AND TONE / MUSIC AND SOUND / SPEED / ACCURACY，内容具体到这个来源的场景、人物、数字与冲突，禁止泛泛而谈。
- 具体胜过形容词：写清开场第一句争什么、每章的场景在哪、谁反驳谁、音乐在哪个点退场。
- 篇幅：每条提示词正文控制在 2200–3800 个英文字符，密度优先，不注水、不重复护栏。
- 如果你只拿到了来源的标题或简介、没读到正文：构思照样要具体，但提示词里要要求节目从来源中选取最有张力的具体场景与事实来执行上述结构，并严禁虚构来源没有的细节；不要编造你不知道的情节、数字或人物。


节目名、钩子、时长理由、适合谁、六维摘要用中文，写得像制作人给朋友的推荐语，诚实、有判断，不说空话。`;

const conceptOut = z.object({
id: z.number(),
parentId: z.number().nullable(),
variantNote: z.string().nullable(),
title: z.string(),
format: z.string(),
durationMin: z.number(),
durationReason: z.string(),
audienceFit: z.string(),
hook: z.string(),
dimensions: dimensionSchema,
prompt: z.string(),
isFavorite: z.boolean(),
createdAt: z.string(),
});

const generationOut = z.object({
id: z.number(),
sourceTitle: z.string(),
sourceType: z.string(),
audience: z.string(),
language: z.string(),
sourceUrl: z.string().nullable(),
basis: z.enum(["text", "fetched", "description"]),
reading: z.string(),
createdAt: z.string(),
concepts: z.array(conceptOut),
});

type GenerationRow = typeof schema.generations.$inferSelect;
type ConceptRow = typeof schema.concepts.$inferSelect;

function parseDimensions(raw: string): z.infer<typeof dimensionSchema> {
try {
return dimensionSchema.parse(JSON.parse(raw));
} catch {
return { format: "", hosts: "", voice: "", tone: "", music: "", speed: ""};
}
}

function toConceptOut(row: ConceptRow): z.infer<typeof conceptOut> {
return {
id: row.id,
parentId: row.parentId,
variantNote: row.variantNote,
title: row.title,
format: row.format,
durationMin: row.durationMin,
durationReason: row.durationReason,
audienceFit: row.audienceFit,
hook: row.hook,
dimensions: parseDimensions(row.dimensions),
prompt: row.prompt,
isFavorite: row.isFavorite === 1,
createdAt: row.createdAt.toISOString(),
};
}

function toGenerationOut(
gen: GenerationRow,
concepts: ConceptRow[],
): z.infer<typeof generationOut> {
return {
id: gen.id,
sourceTitle: gen.sourceTitle,
sourceType: gen.sourceType,
audience: gen.audience,
language: gen.language,
sourceUrl: gen.sourceUrl,
basis: gen.basis,
reading: gen.reading,
createdAt: gen.createdAt.toISOString(),
concepts: concepts
.slice()
.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
.map(toConceptOut),
};
}

// Quality gate: a prompt that misses the craft rules gets one repair pass.
function conceptIssues(c: Concept): string[] {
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
if (c.prompt.length < 1200) issues.push("提示词太短，不够具体");
if (!c.prompt.includes("\n\n")) issues.push("提示词没有分段空行，挤成一坨");
const chapterCap = c.durationMin <= 5 ? 2 : c.durationMin <= 10 ? 3 : c.durationMin <= 20 ? 4 : 6;
const chapterMarks = (c.prompt.match(/\bch(?:apter)?\s*\d/gi) ?? []).length;
if (chapterMarks > chapterCap) issues.push(`章节数 ${chapterMarks} 超过 ${c.durationMin} 分钟上限 ${chapterCap}`);
const numberTokens = (c.prompt.match(/\d[\d,.]*%?/g) ?? []).length;
if (numberTokens > c.durationMin * 2.2) issues.push(`数字太密（${numberTokens} 个），砍次要细节保场景`);
return issues;
}

const PRIVATE_HOST =
/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1|0\.0\.0\.0)/i;

async function fetchSourcePage(
url: string,
): Promise<{ title: string; text: string} | null> {
let parsed: URL;
try {
parsed = new URL(url);
} catch {
return null;
}
if (parsed.protocol!== "http:" && parsed.protocol!== "https:") return null;
if (PRIVATE_HOST.test(parsed.hostname)) return null;
try {
const res = await fetch(parsed.toString(), {
signal: AbortSignal.timeout(12000),
headers: {
"user-agent":
"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
},
redirect: "follow",
});
if (!res.ok) return null;
const type = res.headers.get("content-type")?? "";
if (!/(text\/html|text\/plain|application\/xhtml)/.test(type)) return null;
const html = (await res.text()).slice(0, 600_000);
const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
const title = decodeEntities(titleMatch?.[1]?? "").trim();
const text = decodeEntities(
html
.replace(/<script[\s\S]*?<\/script>/gi, " ")
.replace(/<style[\s\S]*?<\/style>/gi, " ")
.replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
.replace(/<!--[\s\S]*?-->/g, " ")
.replace(/<\/(p|div|h[1-6]|li|article|section|blockquote|tr)>/gi, "\n")
.replace(/<br\s*\/?>/gi, "\n")
.replace(/<[^>]+>/g, " "),
)
.replace(/[ \t]+/g, " ")
.replace(/\n\s*\n+/g, "\n")
.trim();
if (text.length < 200) return null;
return { title, text: text.slice(0, 12000)};
} catch {
return null;
}
}

function decodeEntities(s: string): string {
return s
.replace(/&nbsp;/gi, " ")
.replace(/&amp;/gi, "&")
.replace(/&lt;/gi, "<")
.replace(/&gt;/gi, ">")
.replace(/&quot;/gi, '"')
.replace(/&#39;|&apos;/gi, "'")
.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

function sourceBrief(args: {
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

async function insertConcept(
ctx: Ctx,
generationId: number,
concept: Concept,
sortOrder: number,
parentId: number | null,
variantNote: string | null,
): Promise<ConceptRow> {
const db = ctx.db<typeof schema>();
const [row] = await db
.insert(schema.concepts)
.values({
generationId,
parentId,
variantNote,
title: concept.title,
format: concept.format,
durationMin: concept.durationMin,
durationReason: concept.durationReason,
audienceFit: concept.audienceFit,
hook: concept.hook,
dimensions: JSON.stringify(concept.dimensions),
prompt: concept.prompt,
sortOrder,
})
.returning();
if (!row) throw new Error("保存构思失败，请重试");
return row;
}

export const Actions = {
generateConcepts: defineAction({
description:
"根据用户提供的来源（粘贴文本、URL 或标题+简介）生成 4 条不同形态与时长的 NotebookLM Immersive Audio Overview 节目提示词，并存入历史。",
request: z.object({
title: z.string().trim().max(200).default(""),
sourceType: z.string().trim().min(1).max(40),
audience: z.string().trim().min(1).max(60),
language: z.string().trim().min(1).max(40),
mode: z.enum(["text", "url", "description"]),
body: z.string().trim().min(1, "先把来源内容填进来").max(30000),
}),
response: generationOut,
async handler(ctx, args): Promise<z.infer<typeof generationOut>> {
let basis: "text" | "fetched" | "description" = "text";
let bodyForModel = args.body;
let title = args.title;
let sourceUrl: string | null = null;

if (args.mode === "url") {
sourceUrl = args.body.trim();
const page = await fetchSourcePage(sourceUrl);
if (page) {
basis = "fetched";
bodyForModel = page.text;
if (!title && page.title) title = page.title.slice(0, 200);
} else {
basis = "description";
bodyForModel = `URL：${sourceUrl}\n（页面正文未能抓取到——可能需要登录或被拦截。用户补充的标题/简介见上。）`;
}
} else if (args.mode === "description") {
basis = "description";
}
if (!title) {
title =
basis === "description" && args.mode === "url"
? sourceUrl?? "未命名来源"
: args.body.slice(0, 40).replace(/\s+/g, " ");
}

const brief = sourceBrief({
title,
sourceType: args.sourceType,
audience: args.audience,
language: args.language,
body: bodyForModel.slice(0, 16000),
basis,
});

const [readingResult, ...slotResults] = await Promise.all([
ctx.inference.complete(
`${brief}\n\n四条构思的分工是：首选（甜点位时长）、短版（换形态的精华版）、深度版（重人物与核查）、冒险版（最适合分享或系列第一集）。请写你的制作人读法；不要在读法里写死具体分钟数，时长以每条卡片为准。`,
{ schema: readingResultSchema, system: PRODUCER_SYSTEM, timeout_secs: 300 },
),
...SLOTS.map((slot) =>
ctx.inference.complete(`${brief}\n\n${slot}\n只写这一条构思。`, {
schema: slotResultSchema,
system: PRODUCER_SYSTEM,
timeout_secs: 300,
}),
),
]);
const concepts = await Promise.all(
slotResults.map(async (slotResult, i) => {
const issues = conceptIssues(slotResult.concept);
if (issues.length === 0) return slotResult.concept;
const repaired = await ctx.inference.complete(
`${brief}\n\n${SLOTS[i]}\n\n你上一版这条构思有这些问题，请修好后重新给出完整的一条：\n${issues.join("\n")}\n\n上一版提示词：\n${slotResult.concept.prompt}`,
{ schema: slotResultSchema, system: PRODUCER_SYSTEM, timeout_secs: 300 },
);
return repaired.concept;
}),
);
const result = { reading: readingResult.reading, concepts };

const db = ctx.db<typeof schema>();
const [gen] = await db
.insert(schema.generations)
.values({
sourceTitle: title,
sourceType: args.sourceType,
audience: args.audience,
language: args.language,
sourceInput: args.body.slice(0, 30000),
sourceUrl,
basis,
reading: result.reading,
})
.returning();
if (!gen) throw new Error("保存失败，请重试");

const rows: ConceptRow[] = [];
for (const [i, concept] of result.concepts.entries()) {
rows.push(await insertConcept(ctx, gen.id, concept, i, null, null));
}
ctx.invalidateQueries();
return toGenerationOut(gen, rows);
},
}),

refineConcept: defineAction({
description:
"对已有的一条节目构思做 V1→V2 式微调（换形态、加冲突、加人物故事、改时长或自定义要求），生成一条变体并存入同一组历史。",
request: z.object({
conceptId: z.number().int().positive(),
instruction: z.string().trim().min(1).max(500),
targetDuration: z
.union([z.literal(5), z.literal(10), z.literal(20), z.literal(40)])
.nullable()
.default(null),
}),
response: z.object({ generation: generationOut, conceptId: z.number()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const [parent] = await db
.select()
.from(schema.concepts)
.where(eq(schema.concepts.id, args.conceptId));
if (!parent) throw new Error("找不到这条构思，可能已被删除");
const [gen] = await db
.select()
.from(schema.generations)
.where(eq(schema.generations.id, parent.generationId));
if (!gen) throw new Error("找不到这条构思所属的来源");

const brief = sourceBrief({
title: gen.sourceTitle,
sourceType: gen.sourceType,
audience: gen.audience,
language: gen.language,
body: gen.sourceInput.slice(0, 12000),
basis: gen.basis,
});
const durationNote = args.targetDuration
? `\n目标时长：${args.targetDuration} 分钟（按这个时长重构章节密度，不要只是把原稿拉长或压缩）。`
: "";

let result = await ctx.inference.complete(
`${brief}\n\n\n节目名：《${parent.title}》\n形态：${parent.format}\n时长：${parent.durationMin} 分钟\n现有提示词：\n${parent.prompt}\n\n\n${args.instruction}${durationNote}\n\n请在现有构思基础上迭代出一条变体：保留它成立的核心（张力、好钩子、好结构），只按要求改变该变的部分，并把连带受影响的六维一起调整到位。不要推倒重来，也不要只换形容词。`,
{ schema: variantResultSchema, system: PRODUCER_SYSTEM, timeout_secs: 600},
);
const issues = conceptIssues(result.concept);
if (issues.length > 0) {
result = await ctx.inference.complete(
`${brief}\n\n${args.instruction}${durationNote}\n\n你上一版变体有这些问题，请修好后重新给出：\n${issues.join("\n")}\n\n上一版提示词：\n${result.concept.prompt}`,
{ schema: variantResultSchema, system: PRODUCER_SYSTEM, timeout_secs: 600},
);
}
if (args.targetDuration) result.concept.durationMin = args.targetDuration;

const siblings = await db
.select()
.from(schema.concepts)
.where(eq(schema.concepts.generationId, gen.id));
const row = await insertConcept(
ctx,
gen.id,
result.concept,
siblings.length,
parent.id,
args.instruction,
);
ctx.invalidateQueries();
return {
generation: toGenerationOut(gen, [...siblings, row]),
conceptId: row.id,
};
},
}),

listHistory: defineAction({
description: "列出历史生成组（来源、读法与全部节目构思），最新在前。",
request: z.object({
limit: z.number().int().positive().max(100).default(30),
}),
response: z.object({ generations: z.array(generationOut)}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const gens = await db
.select()
.from(schema.generations)
.orderBy(desc(schema.generations.id))
.limit(args.limit);
if (gens.length === 0) return { generations: []};
const concepts = await db
.select()
.from(schema.concepts)
.where(
inArray(
schema.concepts.generationId,
gens.map((g) => g.id),
),
);
return {
generations: gens.map((gen) =>
toGenerationOut(
gen,
concepts.filter((c) => c.generationId === gen.id),
),
),
};
},
}),

toggleFavorite: defineAction({
description: "收藏或取消收藏一条节目构思。",
request: z.object({ conceptId: z.number().int().positive()}),
response: z.object({ conceptId: z.number(), isFavorite: z.boolean()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
const [row] = await db
.select()
.from(schema.concepts)
.where(eq(schema.concepts.id, args.conceptId));
if (!row) throw new Error("找不到这条构思");
const next = row.isFavorite === 1? 0: 1;
await db
.update(schema.concepts)
.set({ isFavorite: next})
.where(eq(schema.concepts.id, args.conceptId));
ctx.invalidateQueries();
return { conceptId: args.conceptId, isFavorite: next === 1};
},
}),

deleteGeneration: defineAction({
description: "删除一组历史生成及其全部构思。",
request: z.object({ generationId: z.number().int().positive()}),
response: z.object({ ok: z.boolean()}),
async handler(ctx, args) {
const db = ctx.db<typeof schema>();
await db
.delete(schema.concepts)
.where(eq(schema.concepts.generationId, args.generationId));
await db
.delete(schema.generations)
.where(eq(schema.generations.id, args.generationId));
ctx.invalidateQueries();
return { ok: true};
},
}),
} satisfies ActionsModule;

export { DURATIONS};
