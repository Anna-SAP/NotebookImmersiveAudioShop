// localStorage 持久化：设置（含 API Key）与历史/收藏。
// 数据只存在用户自己的浏览器里，不经过任何服务器。

import { DEFAULT_SETTINGS, type Generation, type Settings } from "./types";

const SETTINGS_KEY = "nias:settings:v1";
const HISTORY_KEY = "nias:generations:v1";
const MAX_GENERATIONS = 30;

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings> & {
      apiKey?: unknown;
    };
    const provider =
      parsed.provider === "openai" || parsed.provider === "anthropic"
        ? parsed.provider
        : "gemini";
    const apiKeys = { ...DEFAULT_SETTINGS.apiKeys };
    if (parsed.apiKeys && typeof parsed.apiKeys === "object") {
      for (const k of ["gemini", "anthropic", "openai"] as const) {
        const v = parsed.apiKeys[k];
        if (typeof v === "string") apiKeys[k] = v;
      }
    } else if (typeof parsed.apiKey === "string" && parsed.apiKey) {
      // 旧版单 Key 迁移：按前缀归位，避免 Claude Key 被发给 Gemini。
      if (parsed.apiKey.startsWith("sk-ant-")) apiKeys.anthropic = parsed.apiKey;
      else apiKeys[provider] = parsed.apiKey;
    }
    return {
      provider,
      apiKeys,
      model:
        typeof parsed.model === "string" && parsed.model
          ? // 旧默认模型已淘汰：存量设置自动迁到最新默认。
            parsed.model === "gemini-2.5-flash"
            ? DEFAULT_SETTINGS.model
            : parsed.model
          : DEFAULT_SETTINGS.model,
      baseUrl:
        typeof parsed.baseUrl === "string" && parsed.baseUrl
          ? parsed.baseUrl
          : DEFAULT_SETTINGS.baseUrl,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 隐私模式等场景下 localStorage 可能不可用；设置仅在本次会话生效。
  }
}

export function loadHistory(): Generation[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (g): g is Generation =>
        typeof g === "object" &&
        g !== null &&
        typeof (g as Generation).id === "number" &&
        Array.isArray((g as Generation).concepts),
    );
  } catch {
    return [];
  }
}

/** 保存历史（最新在前，最多保留 MAX_GENERATIONS 组）。返回是否成功落盘。 */
export function saveHistory(generations: Generation[]): boolean {
  const trimmed = generations.slice(0, MAX_GENERATIONS);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
    return true;
  } catch {
    // 配额不足时逐步丢弃最旧的组再试。
    for (let keep = trimmed.length - 1; keep >= 1; keep--) {
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed.slice(0, keep)));
        return true;
      } catch {
        continue;
      }
    }
    return false;
  }
}

let lastId = 0;
/** 本机唯一 id（毫秒时间戳 + 单调递增，避免同毫秒碰撞）。 */
export function nextId(): number {
  const now = Date.now();
  lastId = now > lastId ? now : lastId + 1;
  return lastId;
}
