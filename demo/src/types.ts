// Demo 版数据结构：与空间版 server actions 的输出形状保持一致，
// 只是存储从 SQLite 换成本机浏览器 localStorage，生成从 ctx.inference
// 换成用户自带 API Key 直连模型接口。

export type Basis = "text" | "fetched" | "description";
export type Mode = "text" | "url" | "description";

export interface Dimensions {
  format: string;
  hosts: string;
  voice: string;
  tone: string;
  music: string;
  speed: string;
}

/** 模型产出的一条构思（落库前）。 */
export interface ConceptDraft {
  title: string;
  format: string;
  durationMin: number;
  durationReason: string;
  audienceFit: string;
  hook: string;
  dimensions: Dimensions;
  prompt: string;
}

export interface Concept extends ConceptDraft {
  id: number;
  parentId: number | null;
  variantNote: string | null;
  isFavorite: boolean;
  createdAt: string;
}

export interface Generation {
  id: number;
  sourceTitle: string;
  sourceType: string;
  audience: string;
  language: string;
  /** 用户原始输入（文本 / URL / 简介），微调变体时作上下文。只存本机。 */
  sourceInput: string;
  sourceUrl: string | null;
  basis: Basis;
  reading: string;
  createdAt: string;
  concepts: Concept[];
}

export type Provider = "gemini" | "anthropic" | "openai";

export interface Settings {
  provider: Provider;
  /** 各接口各自的 API Key（切换接口不串 Key）。只存本机 localStorage。 */
  apiKeys: Record<Provider, string>;
  model: string;
  /** OpenAI 兼容接口的 base URL（Gemini 时忽略）。 */
  baseUrl: string;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: "gemini",
  apiKeys: { gemini: "", anthropic: "", openai: "" },
  model: "gemini-4-hydrogen",
  baseUrl: "https://api.openai.com/v1",
};

export const PROVIDER_DEFAULT_MODEL: Record<Provider, string> = {
  gemini: "gemini-4-hydrogen",
  anthropic: "claude-fable-5-2",
  openai: "gpt-4o-mini",
};

/** 当前所选接口的 Key。 */
export function currentKey(settings: Settings): string {
  return settings.apiKeys[settings.provider] ?? "";
}

/** Key 前缀与接口明显不匹配时的提示（防把 Claude Key 发给 Gemini 之类）。 */
export function keyMismatchHint(settings: Settings): string | null {
  const key = currentKey(settings).trim();
  if (!key) return null;
  if (settings.provider !== "anthropic" && key.startsWith("sk-ant-"))
    return "这把 Key 看起来是 Anthropic 的（sk-ant- 开头），但当前选的不是 Claude 接口。请切换到「Claude（Anthropic 官方）」，或换上当前接口的 Key。";
  if (settings.provider === "anthropic" && !key.startsWith("sk-ant-"))
    return "Claude 接口的 Key 应以 sk-ant- 开头，当前这把不像 Anthropic Key，请检查是否填错接口。";
  if (settings.provider === "gemini" && key.startsWith("sk-"))
    return "这把 Key 看起来不是 Gemini 的（Gemini Key 通常以 AIza 开头），请检查是否填错接口。";
  return null;
}
