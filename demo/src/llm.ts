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
// 生成流程与空间版 server/src/actions.ts 对齐：先单路蒸馏出制作简报+读法，
// 再逐条顺序生成四槽位（每路重试，单条失败不拖垮整组）。
// 空间版因正式环境单请求超时改为客户端串联五步短 action；demo 浏览器直连无此限制，流程与提示词保持对齐。

import {
  CONCEPT_JSON_SHAPE,
  DISTILL_JSON_SHAPE,
  DISTILL_SYSTEM,
  PRODUCER_SYSTEM,
  SLOTS,
  VARIANT_JSON_SHAPE,
  compressSource,
  conceptIssues,
  ensureDurationEnforcement,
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

const DURATIONS = [5, 10, 20, 30, 40] as const;
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

type SchemaKind = "concept" | "distill" | "variant";

const JSON_SHAPES: Record<SchemaKind, string> = {
  concept: CONCEPT_JSON_SHAPE,
  distill: DISTILL_JSON_SHAPE,
  variant: VARIANT_JSON_SHAPE,
};

// Gemini responseSchema（OpenAPI 子集）。durationMin 用 INTEGER + 说明约束，
// 客户端再吸附到 5/10/20/30/40。
const GEMINI_CONCEPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING", description: "节目名，中文，有记忆点" },
    format: { type: "STRING", description: "形态短名" },
    durationMin: {
      type: "INTEGER",
      description: "推荐时长，只能是 5、10、20、30、40 之一；复杂论文/长报告的细讲档取 30，足够长才 40",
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
  distill: {
    type: "OBJECT",
    properties: {
      reading: {
        type: "STRING",
        description: "制作人读法，中文严格 3-5 句、120-250 字，不要写成摘要",
      },
      digest: {
        type: "STRING",
        description:
          "制作简报，中文 1400-2400 字：核心张力、关键数字与出处、人物立场、图注发现、场景原话、争议与证据强弱、章节候选",
      },
    },
    required: ["reading", "digest"],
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
  system: string = PRODUCER_SYSTEM,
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
          systemInstruction: { parts: [{ text: system }] },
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
  system: string = PRODUCER_SYSTEM,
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
          { role: "system", content: system },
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
      return callOpenAiCompatible(settings, user, kind, false, system);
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
      description: "推荐时长，只能是 5、10、20、30、40 之一；复杂论文/长报告的细讲档取 30，足够长才 40",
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
  distill: {
    type: "object",
    properties: {
      reading: {
        type: "string",
        description: "制作人读法，中文严格 3-5 句、120-250 字，不要写成摘要",
      },
      digest: {
        type: "string",
        description:
          "制作简报，中文 1400-2400 字：核心张力、关键数字与出处、人物立场、图注发现、场景原话、争议与证据强弱、章节候选",
      },
    },
    required: ["reading", "digest"],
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
  system: string = PRODUCER_SYSTEM,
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
        system,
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
  system: string = PRODUCER_SYSTEM,
): Promise<unknown> {
  if (!currentKey(settings).trim())
    return Promise.reject(new Error("还没填 API Key，先在上方设置里填好再生成。"));
  const mismatch = keyMismatchHint(settings);
  if (mismatch) return Promise.reject(new Error(mismatch));
  if (settings.provider === "gemini") return callGemini(settings, user, kind, system);
  if (settings.provider === "anthropic")
    return callAnthropic(settings, user, kind, system);
  return callOpenAiCompatible(settings, user, kind, true, system);
}

async function withRetry<T>(
  attempts: number,
  fn: (attempt: number) => Promise<T>,
  onRetry?: () => void,
): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      lastError = e;
      // Key/模型名这类配置错误重试也没用，直接抛。
      if (e instanceof Error && /API Key|找不到这个模型|还没填|请切换|填错接口/.test(e.message))
        throw e;
      if (attempt < attempts) {
        onRetry?.();
        await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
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

function distillOf(raw: unknown): { reading: string; digest: string } {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const digest = asString(obj.digest);
  if (!digest) throw new Error("模型没有返回制作简报，请重试一次。");
  return { reading: asString(obj.reading).slice(0, 600), digest };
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

/** 生成进度事件：step 0=蒸馏简报，1–4=首选/短版/深度版/冒险版。
 * generation 是当前已完成部分的快照，界面据此让构思逐条出现。 */
export interface GenerateProgress {
  step: number;
  status: "running" | "retrying" | "done" | "failed";
  generation: Generation | null;
}

export async function generateConcepts(
  settings: Settings,
  args: GenerateArgs,
  onProgress?: (progress: GenerateProgress) => void,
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

  // 阶段一：单路蒸馏（按段压缩到 24k，重试时降到 14k）出简报+读法；
  // 阶段二只拿简报写四条构思，不再每路携带 16k 原文。
  onProgress?.({ step: 0, status: "running", generation: null });
  let distilled: ReturnType<typeof distillOf>;
  try {
    distilled = distillOf(
      await withRetry(
        2,
        (attempt) =>
      callModel(
        settings,
        `${sourceBrief({
          title,
          sourceType: args.sourceType,
          audience: args.audience,
          language: args.language,
          body: compressSource(bodyForModel, attempt === 2 ? 14000 : 20000),
          basis,
        })}\n\n四条构思的分工是：首选（20 或 30 分钟按复杂度）、短版（换形态的精华版）、深度版（30/40 分钟细讲，重人物与核查）、冒险版（最适合分享或系列第一集）。请先写制作人读法（不要写死具体分钟数，时长以每条卡片为准），再写制作简报。`,
        "distill",
          DISTILL_SYSTEM,
        ),
        () => onProgress?.({ step: 0, status: "retrying", generation: null }),
      ),
    );
  } catch (e) {
    onProgress?.({ step: 0, status: "failed", generation: null });
    throw e;
  }
  const generation: Generation = {
    id: nextId(),
    sourceTitle: title,
    sourceType: args.sourceType,
    audience: args.audience,
    language: args.language,
    sourceInput: args.body.slice(0, 30000),
    sourceUrl,
    basis,
    reading: distilled.reading,
    createdAt: new Date().toISOString(),
    concepts: [],
  };
  onProgress?.({ step: 0, status: "done", generation: { ...generation, concepts: [] } });
  const brief = sourceBrief({
    title,
    sourceType: args.sourceType,
    audience: args.audience,
    language: args.language,
    body: `【制作简报（已从来源蒸馏，NotebookLM 里有来源全文；构思只依据简报里的事实，数字与专名照简报写，不要编造简报之外的细节）】\n${distilled.digest.slice(0, 4000)}`,
    basis,
  });

  const settled: Array<ConceptDraft | null> = [null, null, null, null];
  const avoidNote = () => {
    const taken = settled.filter((c): c is ConceptDraft => c != null);
    if (taken.length === 0) return "";
    return `\n\n【避重复】已经生成的构思是：${taken
      .map((c) => `《${c.title}》（${c.format}，${c.durationMin} 分钟，钩子：${c.hook}）`)
      .join("；")}。你的形态、冷开场事件与时长尽量与它们拉开，不要用同一个开场事件。`;
  };
  const isComplexLong =
    bodyForModel.length > 6000 || /论文|报告|教材|杂志/.test(args.sourceType);
  const durationNote = (i: number) =>
    isComplexLong && i === 2
      ? "\n\n【硬性时长要求】本来源是复杂长来源，这条深度版 durationMin 必须是 30 或 40（优先 30 分钟细讲，足够长能分章复盘才 40），提示词按细讲档真扩容：30 分钟最多 5 章、40 分钟最多 6 章，每章场景/机制/证据/反方四段展开、每章标注约略分钟数与口播字数、各章分钟合计正好等于目标并写合计式、LENGTH AND PACING 段写明总口播字数下限（30 分钟约 7,800 字、40 分钟约 10,400 字）与 do not finish early 及超前填法、结尾前全长复盘。不许给 20 分钟。"
      : isComplexLong && i === 0
        ? "\n\n本来源是复杂长来源，首选可直接取 30 分钟细讲（机制与证据都展开），不必压回 20 分钟；取 30 时提示词按细讲档真扩容（最多 5 章、每章四段展开、标注约略分钟数与口播字数、分钟合计=30 并写合计式、总口播约 7,800 字下限、do not finish early、结尾前全长复盘）。"
        : "";
  const slotConcept = (i: number, attempts: number) =>
    withRetry(
      attempts,
      async () =>
        ensureDurationEnforcement(conceptOf(
          await callModel(
            settings,
            `${brief}\n\n${SLOTS[i]}${avoidNote()}${durationNote(i)}\n只写这一条构思。`,
            "concept",
          ),
        )),
      () =>
        onProgress?.({
          step: i + 1,
          status: "retrying",
          generation: { ...generation, concepts: [...generation.concepts] },
        }),
    );
  for (let i = 0; i < settled.length; i++) {
    onProgress?.({
      step: i + 1,
      status: "running",
      generation: { ...generation, concepts: [...generation.concepts] },
    });
    try {
      settled[i] = await slotConcept(i, 2);
      const draft = settled[i];
      if (draft) generation.concepts.push(toConcept(draft, null, null));
      onProgress?.({
        step: i + 1,
        status: "done",
        generation: { ...generation, concepts: [...generation.concepts] },
      });
    } catch {
      // 单条最终失败不拖垮整组，下面在读法里如实说明。
      onProgress?.({
        step: i + 1,
        status: "failed",
        generation: { ...generation, concepts: [...generation.concepts] },
      });
    }
  }
  const rawDrafts = settled.filter((c): c is ConceptDraft => c != null);
  if (rawDrafts.length < 2)
    throw new Error(
      "生成构思失败，模型服务可能正忙或超时。你的输入都还在，请稍等片刻再点一次生成；若反复失败，可以把来源内容缩短一些，或改用「标题+简介」模式。",
    );

  const drafts = rawDrafts;
  if (drafts.length < 4)
    generation.reading = `${distilled.reading}（有 ${4 - drafts.length} 条构思这次没生成出来，已先给出其余 ${drafts.length} 条；可以用「微调变体」补，或重新生成。）`;
  return generation;
}

export async function refineConcept(
  settings: Settings,
  generation: Generation,
  parent: Concept,
  instruction: string,
  targetDuration: number | null,
  onRetry?: () => void,
): Promise<Concept> {
  const brief = sourceBrief({
    title: generation.sourceTitle,
    sourceType: generation.sourceType,
    audience: generation.audience,
    language: generation.language,
    body: compressSource(generation.sourceInput, 8000),
    basis: generation.basis,
  });
  const durationNote = targetDuration
    ? `\n目标时长：${targetDuration} 分钟（总口播字数下限约 ${targetDuration * 260} 字，中文 260 字/分钟；各章分钟分配合计正好等于 ${targetDuration} 并写合计式；LENGTH AND PACING 段写明 do not finish early 与超前填法——进度超前用证据细节与反方讨论填满而非提前收尾；结尾前做一次全长复盘。按这个时长重构章节密度，不要只是把原稿拉长或压缩，更不许只改开头分钟数。${targetDuration >= 30? "这是细讲档：真扩容——30 分钟最多 5 章、40 分钟最多 6 章，每章场景/机制/证据/反方四段展开，图注/表格逐项讲、补方法细节与局限，每章标注约略分钟数与口播字数；提示词篇幅随之增长（30 分钟约 3300-4600 字符、40 分钟约 4000-5400）。禁止靠放慢语速、重复、寒暄凑时长。": ""}）`
    : "";

  let raw: unknown;
  try {
    raw = await withRetry(
      2,
      () =>
        callModel(
          settings,
          `${brief}\n\n\n节目名：《${parent.title}》\n形态：${parent.format}\n时长：${parent.durationMin} 分钟\n现有提示词：\n${parent.prompt}\n\n\n${instruction}${durationNote}\n\n请在现有构思基础上迭代出一条变体：保留它成立的核心（张力、好钩子、好结构），只按要求改变该变的部分，并把连带受影响的六维一起调整到位。不要推倒重来，也不要只换形容词。`,
          "variant",
        ),
      onRetry,
    );
  } catch (e) {
    if (e instanceof Error && /API Key|找不到这个模型|还没填|请切换|填错接口/.test(e.message))
      throw e;
    throw new Error("生成变体失败，模型服务可能正忙或超时。你的微调要求都还在，请稍等片刻再试一次。");
  }
  let concept = conceptOf(raw);
  const issues = conceptIssues(concept);
  if (issues.length > 0) {
    try {
      raw = await withRetry(2, () =>
        callModel(
          settings,
          `${brief}\n\n${instruction}${durationNote}\n\n你上一版变体有这些问题，请修好后重新给出：\n${issues.join("\n")}\n\n上一版提示词：\n${concept.prompt}`,
          "variant",
        ),
      );
      concept = conceptOf(raw);
    } catch {
      // 修复失败保留原变体，不整体报错。
    }
  }
  if (targetDuration) concept.durationMin = targetDuration;
  concept = ensureDurationEnforcement(concept);
  return toConcept(concept, parent.id, instruction);
}
