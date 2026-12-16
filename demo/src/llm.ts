// BYOK 生成引擎：用户自带 API Key，浏览器直连模型接口。
//
// - Gemini：官方 generativelanguage.googleapis.com，Key 走 x-goog-api-key 头，
//   用 responseSchema 约束结构化输出。
// - Anthropic Claude：官方 api.anthropic.com/v1/messages，x-api-key 鉴权，
//   带 anthropic-dangerous-direct-browser-access 头支持浏览器直连；
//   JSON 形状说明 + 客户端校验。注意 Claude Pro/Max 订阅不含 API 额度，
//   需在 Claude Console 单独开通按量付费的 API Key。
// - OpenAI 兼容：POST {baseUrl}/chat/completions，Bearer 鉴权，
//   json_object 模式 + 形状说明，客户端再做字段校验。
// Key 只从 localStorage 读、只发往用户所选接口，不进仓库、不进构建产物。
//
// 生成流程与空间版 server/src/actions.ts 对齐：制作人读法 + 四槽位并行，
// 每条过 conceptIssues 质量门，不合格带缺项重试一次。

import {
  CONCEPT_JSON_SHAPE,
  PRODUCER_SYSTEM,
  READING_JSON_SHAPE,
  SLOTS,
  VARIANT_JSON_SHAPE,
  conceptIssues,
  sourceBrief,
} from "./producer";
import { nextId } from "./store";
import {
  currentKey,
  keyMismatchHint,
  type Basis,
  type Concept,
  type ConceptDraft,
  type Generation,
  type Mode,
  type Settings,
} from "./types";

const DURATIONS = [5, 10, 20, 40] as const;
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

type SchemaKind = "concept" | "reading" | "variant";

const JSON_SHAPES: Record<SchemaKind, string> = {
  concept: CONCEPT_JSON_SHAPE,
  reading: READING_JSON_SHAPE,
  variant: VARIANT_JSON_SHAPE,
};

// Gemini responseSchema（OpenAPI 子集）。durationMin 用 INTEGER + 说明约束，
// 客户端再吸附到 5/10/20/40。
const GEMINI_CONCEPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING", description: "节目名，中文，有记忆点" },
    format: { type: "STRING", description: "形态短名" },
    durationMin: {
      type: "INTEGER",
      description: "推荐时长，只能是 5、10、20、40 之一",
    },
    durationReason: { type: "STRING", description: "为什么是这个时长，一两句中文" },
    audienceFit: { type: "STRING", description: "适合谁、在什么场景听，一句话中文" },
    hook: { type: "STRING", description: "冷开场钩子一句话中文" },
    dimensions: {
      type: "OBJECT",
      properties: {
        format: { type: "STRING" },
        hosts: { type: "STRING" },
        voice: { type: "STRING" },
        tone: { type: "STRING" },
        music: { type: "STRING" },
        speed: { type: "STRING" },
      },
      required: ["format", "hosts", "voice", "tone", "music", "speed"],
    },
    prompt: {
      type: "STRING",
      description:
        "可直接粘贴进 NotebookLM Custom Prompt 的完整英文提示词，含冷开场、分章、结尾回扣、六维与准确性护栏",
    },
  },
  required: [
    "title",
    "format",
    "durationMin",
    "durationReason",
    "audienceFit",
    "hook",
    "dimensions",
    "prompt",
  ],
};

const GEMINI_SCHEMAS: Record<SchemaKind, unknown> = {
  concept: {
    type: "OBJECT",
    properties: { concept: GEMINI_CONCEPT_SCHEMA },
    required: ["concept"],
  },
  reading: {
    type: "OBJECT",
    properties: { reading: { type: "STRING" } },
    required: ["reading"],
  },
  variant: {
    type: "OBJECT",
    properties: {
      reading: { type: "STRING" },
      concept: GEMINI_CONCEPT_SCHEMA,
    },
    required: ["reading", "concept"],
  },
};

function friendlyHttpError(status: number, detail: string): Error {
  const tail = detail ? `（${detail.slice(0, 200)}）` : "";
  if (status === 401 || status === 403)
    return new Error(`API Key 无效或无权限（HTTP ${status}），请检查设置里的 Key。${tail}`);
  if (status === 404)
    return new Error(`找不到这个模型（HTTP 404），请检查设置里的模型名。${tail}`);
  if (status === 429)
    return new Error(`接口限流或额度不足（HTTP 429），稍等一会儿再试。${tail}`);
  return new Error(`模型接口返回错误（HTTP ${status}）。${tail}`);
}

async function readErrorDetail(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof data.error === "string") return data.error;
    return data.error?.message ?? data.message ?? "";
  } catch {
    return "";
  }
}

function networkError(e: unknown): Error {
  if (e instanceof DOMException && e.name === "AbortError")
    return new Error("请求超时，模型还没返回。可以重试，或换一个更快的模型。");
  return new Error(
    "连不上模型接口。可能是网络问题，或该接口不支持浏览器直连（CORS）。Gemini 官方接口支持直连；OpenAI 兼容接口请确认其支持 CORS。",
  );
}

/** 从模型文本里抠出 JSON（容忍代码围栏与前后缀文字）。 */
function parseJsonText(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    try {
      return JSON.parse(cleaned.replace(/,\s*([}\]])/g, "$1"));
    } catch {
      // 继续下面的截取尝试
    }
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // 落到下面的统一报错
      }
    }
    throw new Error("模型返回的内容不是可解析的 JSON，请重试一次。");
  }
}

async function callGemini(
  settings: Settings,
  user: string,
  kind: SchemaKind,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(
      `${GEMINI_BASE}/models/${encodeURIComponent(settings.model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": currentKey(settings),
        },
        signal: AbortSignal.timeout(300_000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: PRODUCER_SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: GEMINI_SCHEMAS[kind],
          },
        }),
      },
    );
  } catch (e) {
    throw networkError(e);
  }
  if (!res.ok) throw friendlyHttpError(res.status, await readErrorDetail(res));
  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    promptFeedback?: { blockReason?: string };
  };
  if (data.promptFeedback?.blockReason)
    throw new Error(`请求被 Gemini 安全策略拦截（${data.promptFeedback.blockReason}）。`);
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("");
  if (!text) throw new Error("Gemini 没有返回内容，请重试一次。");
  return parseJsonText(text);
}

async function callOpenAiCompatible(
  settings: Settings,
  user: string,
  kind: SchemaKind,
  useJsonMode = true,
): Promise<unknown> {
  const base = settings.baseUrl.replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${currentKey(settings)}`,
      },
      signal: AbortSignal.timeout(300_000),
      body: JSON.stringify({
        model: settings.model,
        temperature: 0.9,
        ...(useJsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: PRODUCER_SYSTEM },
          { role: "user", content: `${user}\n\n${JSON_SHAPES[kind]}` },
        ],
      }),
    });
  } catch (e) {
    throw networkError(e);
  }
  if (!res.ok) {
    const detail = await readErrorDetail(res);
    // 个别兼容接口不支持 response_format：去掉后重试一次。
    if (useJsonMode && res.status === 400 && /response_format|json_object/i.test(detail))
      return callOpenAiCompatible(settings, user, kind, false);
    throw friendlyHttpError(res.status, detail);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text) throw new Error("模型没有返回内容，请重试一次。");
  return parseJsonText(text);
}

const ANTHROPIC_BASE = "https://api.anthropic.com/v1";

function anthropicHeaders(apiKey: string): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2026-10-21",
    // Anthropic 官方的浏览器直连开关：没有这个头会被 CORS 预检拦下。
    "anthropic-dangerous-direct-browser-access": "true",
  };
}

// Anthropic 用 output_config.format 结构化输出拿 JSON（新模型拒绝
// 强制 tool_choice，2026-12-17 实测 400）。Schema 与 Gemini 版同形。
const ANTHROPIC_CONCEPT_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "节目名，中文，有记忆点" },
    format: { type: "string", description: "形态短名" },
    durationMin: {
      type: "integer",
      description: "推荐时长，只能是 5、10、20、40 之一",
    },
    durationReason: { type: "string", description: "为什么是这个时长，一两句中文" },
    audienceFit: { type: "string", description: "适合谁、在什么场景听，一句话中文" },
    hook: { type: "string", description: "冷开场钩子一句话中文" },
    dimensions: {
      type: "object",
      properties: {
        format: { type: "string" },
        hosts: { type: "string" },
        voice: { type: "string" },
        tone: { type: "string" },
        music: { type: "string" },
        speed: { type: "string" },
      },
      required: ["format", "hosts", "voice", "tone", "music", "speed"],
    },
    prompt: {
      type: "string",
      description:
        "可直接粘贴进 NotebookLM Custom Prompt 的完整英文提示词，含冷开场、分章、结尾回扣、六维与准确性护栏",
    },
  },
  required: [
    "title",
    "format",
    "durationMin",
    "durationReason",
    "audienceFit",
    "hook",
    "dimensions",
    "prompt",
  ],
};

const ANTHROPIC_SCHEMAS: Record<SchemaKind, unknown> = {
  concept: {
    type: "object",
    properties: { concept: ANTHROPIC_CONCEPT_SCHEMA },
    required: ["concept"],
  },
  reading: {
    type: "object",
    properties: { reading: { type: "string" } },
    required: ["reading"],
  },
  variant: {
    type: "object",
    properties: {
      reading: { type: "string" },
      concept: ANTHROPIC_CONCEPT_SCHEMA,
    },
    required: ["reading", "concept"],
  },
};

/** 给 schema 的每个 object 补 additionalProperties:false（结构化输出要求）。 */
function strictSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictSchema);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>))
      out[k] = strictSchema(v);
    if (out.type === "object" && out.properties)
      out.additionalProperties = false;
    return out;
  }
  return node;
}

async function callAnthropic(
  settings: Settings,
  user: string,
  kind: SchemaKind,
): Promise<unknown> {
  // Fable/Opus/Sonnet 新模型拒绝强制 tool_choice（400），官方替代是
  // output_config.format 结构化输出：回复被约束为符合 schema 的 JSON。
  let res: Response;
  try {
    res = await fetch(`${ANTHROPIC_BASE}/messages`, {
      method: "POST",
      headers: anthropicHeaders(currentKey(settings)),
      signal: AbortSignal.timeout(300_000),
      body: JSON.stringify({
        model: settings.model,
        max_tokens: 32000,
        system: PRODUCER_SYSTEM,
        output_config: {
          format: {
            type: "json_schema",
            schema: strictSchema(ANTHROPIC_SCHEMAS[kind]),
          },
        },
        messages: [{ role: "user", content: user }],
      }),
    });
  } catch (e) {
    throw networkError(e);
  }
  if (!res.ok) throw friendlyHttpError(res.status, await readErrorDetail(res));
  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string; input?: unknown }>;
    stop_reason?: string;
  };
  const toolBlock = (data.content ?? []).find((b) => b.type === "tool_use");
  if (toolBlock && toolBlock.input && typeof toolBlock.input === "object")
    return toolBlock.input;
  const text = (data.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("");
  if (!text)
    throw new Error(
      `Claude 没有返回结构化内容（stop_reason: ${data.stop_reason ?? "未知"}），请重试一次。`,
    );
  try {
    return parseJsonText(text);
  } catch {
    throw new Error(
      `Claude 返回内容不可解析（stop_reason: ${data.stop_reason ?? "未知"}，开头：${text.slice(0, 120)}），请重试一次。`,
    );
  }
}

function callModel(
  settings: Settings,
  user: string,
  kind: SchemaKind,
): Promise<unknown> {
  if (!currentKey(settings).trim())
    return Promise.reject(new Error("还没填 API Key，先在上方设置里填好再生成。"));
  const mismatch = keyMismatchHint(settings);
  if (mismatch) return Promise.reject(new Error(mismatch));
  if (settings.provider === "gemini") return callGemini(settings, user, kind);
  if (settings.provider === "anthropic") return callAnthropic(settings, user, kind);
  return callOpenAiCompatible(settings, user, kind);
}

/** 测试连接：只验证 Key 与接口可达，不消耗生成额度。 */
export async function testConnection(settings: Settings): Promise<string> {
  if (!currentKey(settings).trim()) throw new Error("先填 API Key 再测试。");
  const mismatch = keyMismatchHint(settings);
  if (mismatch) throw new Error(mismatch);
  let res: Response;
  try {
    if (settings.provider === "gemini") {
      res = await fetch(`${GEMINI_BASE}/models?pageSize=1`, {
        headers: { "x-goog-api-key": currentKey(settings) },
        signal: AbortSignal.timeout(20_000),
      });
    } else if (settings.provider === "anthropic") {
      res = await fetch(`${ANTHROPIC_BASE}/models?limit=1`, {
        headers: anthropicHeaders(currentKey(settings)),
        signal: AbortSignal.timeout(20_000),
      });
    } else {
      res = await fetch(`${settings.baseUrl.replace(/\/+$/, "")}/models`, {
        headers: { authorization: `Bearer ${currentKey(settings)}` },
        signal: AbortSignal.timeout(20_000),
      });
    }
  } catch (e) {
    throw networkError(e);
  }
  if (!res.ok) throw friendlyHttpError(res.status, await readErrorDetail(res));
  return "连接正常，Key 可用。";
}

// ---- 输出校验与吸附（不信任模型输出的形状） ----

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function snapDuration(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return 10;
  let best: number = DURATIONS[0];
  for (const d of DURATIONS) {
    if (Math.abs(d - n) < Math.abs(best - n)) best = d;
  }
  return best;
}

function coerceConcept(raw: unknown): ConceptDraft {
  const c = (raw ?? {}) as Record<string, unknown>;
  const dims = (c.dimensions ?? {}) as Record<string, unknown>;
  const concept: ConceptDraft = {
    title: asString(c.title) || "未命名节目",
    format: asString(c.format),
    durationMin: snapDuration(c.durationMin),
    durationReason: asString(c.durationReason),
    audienceFit: asString(c.audienceFit),
    hook: asString(c.hook),
    dimensions: {
      format: asString(dims.format),
      hosts: asString(dims.hosts),
      voice: asString(dims.voice),
      tone: asString(dims.tone),
      music: asString(dims.music),
      speed: asString(dims.speed),
    },
    prompt: asString(c.prompt),
  };
  if (!concept.prompt)
    throw new Error("模型返回的构思缺提示词正文，请重试一次。");
  return concept;
}

function conceptOf(raw: unknown): ConceptDraft {
  const obj = (raw ?? {}) as Record<string, unknown>;
  return coerceConcept(obj.concept ?? obj);
}

function readingOf(raw: unknown): string {
  const obj = (raw ?? {}) as Record<string, unknown>;
  return asString(obj.reading);
}

// ---- URL 抓取（浏览器端，受 CORS 限制，失败如实降级） ----

async function fetchSourcePage(
  url: string,
): Promise<{ title: string; text: string } | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(15_000),
      headers: { accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5" },
    });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!/(text\/html|text\/plain|application\/xhtml)/.test(type)) return null;
    const html = (await res.text()).slice(0, 600_000);
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc
      .querySelectorAll("script, style, noscript, nav, footer, header, aside")
      .forEach((el) => el.remove());
    const title = (doc.title ?? "").trim();
    const text = (doc.body?.textContent ?? "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n")
      .trim();
    if (text.length < 200) return null;
    return { title, text: text.slice(0, 12000) };
  } catch {
    // CORS 拦截、网络错误、超时都走这里：降级为标题/简介构思并如实标注。
    return null;
  }
}

// ---- 生成与微调（与空间版 actions 同流程） ----

export interface GenerateArgs {
  title: string;
  sourceType: string;
  audience: string;
  language: string;
  mode: Mode;
  body: string;
}

function toConcept(
  draft: ConceptDraft,
  parentId: number | null,
  variantNote: string | null,
): Concept {
  return {
    ...draft,
    id: nextId(),
    parentId,
    variantNote,
    isFavorite: false,
    createdAt: new Date().toISOString(),
  };
}

export async function generateConcepts(
  settings: Settings,
  args: GenerateArgs,
): Promise<Generation> {
  let basis: Basis = "text";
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
      bodyForModel = `URL：${sourceUrl}\n（页面正文未能抓取到——浏览器直连受 CORS 限制，多数站点抓不到。用户补充的标题/简介见上。）`;
    }
  } else if (args.mode === "description") {
    basis = "description";
  }
  if (!title) {
    title =
      basis === "description" && args.mode === "url"
        ? (sourceUrl ?? "未命名来源")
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

  const [readingRaw, ...slotRaws] = await Promise.all([
    callModel(
      settings,
      `${brief}\n\n四条构思的分工是：首选（甜点位时长）、短版（换形态的精华版）、深度版（重人物与核查）、冒险版（最适合分享或系列第一集）。请写你的制作人读法；不要在读法里写死具体分钟数，时长以每条卡片为准。`,
      "reading",
    ),
    ...SLOTS.map((slot) =>
      callModel(settings, `${brief}\n\n${slot}\n只写这一条构思。`, "concept"),
    ),
  ]);

  const drafts = await Promise.all(
    slotRaws.map(async (raw, i) => {
      const concept = conceptOf(raw);
      const issues = conceptIssues(concept);
      if (issues.length === 0) return concept;
      const repaired = await callModel(
        settings,
        `${brief}\n\n${SLOTS[i]}\n\n你上一版这条构思有这些问题，请修好后重新给出完整的一条：\n${issues.join("\n")}\n\n上一版提示词：\n${concept.prompt}`,
        "concept",
      );
      return conceptOf(repaired);
    }),
  );

  return {
    id: nextId(),
    sourceTitle: title,
    sourceType: args.sourceType,
    audience: args.audience,
    language: args.language,
    sourceInput: args.body.slice(0, 30000),
    sourceUrl,
    basis,
    reading: readingOf(readingRaw),
    createdAt: new Date().toISOString(),
    concepts: drafts.map((d) => toConcept(d, null, null)),
  };
}

export async function refineConcept(
  settings: Settings,
  generation: Generation,
  parent: Concept,
  instruction: string,
  targetDuration: number | null,
): Promise<Concept> {
  const brief = sourceBrief({
    title: generation.sourceTitle,
    sourceType: generation.sourceType,
    audience: generation.audience,
    language: generation.language,
    body: generation.sourceInput.slice(0, 12000),
    basis: generation.basis,
  });
  const durationNote = targetDuration
    ? `\n目标时长：${targetDuration} 分钟（按这个时长重构章节密度，不要只是把原稿拉长或压缩）。`
    : "";

  let raw = await callModel(
    settings,
    `${brief}\n\n\n节目名：《${parent.title}》\n形态：${parent.format}\n时长：${parent.durationMin} 分钟\n现有提示词：\n${parent.prompt}\n\n\n${instruction}${durationNote}\n\n请在现有构思基础上迭代出一条变体：保留它成立的核心（张力、好钩子、好结构），只按要求改变该变的部分，并把连带受影响的六维一起调整到位。不要推倒重来，也不要只换形容词。`,
    "variant",
  );
  let concept = conceptOf(raw);
  const issues = conceptIssues(concept);
  if (issues.length > 0) {
    raw = await callModel(
      settings,
      `${brief}\n\n${instruction}${durationNote}\n\n你上一版变体有这些问题，请修好后重新给出：\n${issues.join("\n")}\n\n上一版提示词：\n${concept.prompt}`,
      "variant",
    );
    concept = conceptOf(raw);
  }
  if (targetDuration) concept.durationMin = targetDuration;
  return toConcept(concept, parent.id, instruction);
}
