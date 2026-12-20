// 网页 demo 版 UI：与空间版 client/src/App.tsx 同一套界面与交互，
// 区别只在数据层——生成走 BYOK 直连（llm.ts），历史/收藏存 localStorage（store.ts），
// 并多了一个 API Key 设置面板。改界面时两边请同步。

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AudioLines,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Eye,
  EyeOff,
  FileUp,
  History,
  KeyRound,
  Link2,
  Loader2,
  Sparkles,
  Star,
  Trash2,
  Wand2,
} from "lucide-react";
import { generateConcepts, refineConcept, testConnection } from "./llm";
import { extractPdfText } from "./pdf";
import { loadHistory, loadSettings, saveHistory, saveSettings } from "./store";
import {
  PROVIDER_DEFAULT_MODEL,
  currentKey,
  keyMismatchHint,
  type Concept,
  type Generation,
  type Mode,
  type Provider,
  type Settings,
} from "./types";

const SOURCE_TYPES = [
  "杂志/报告",
  "PDF/论文/教材",
  "网站/文章",
  "视频教学",
  "脱口秀",
  "短文/帖子",
  "会话/访谈",
  "剧集",
  "电影",
  "小说/故事",
  "语言材料",
  "其他",
];
const AUDIENCES = ["自己学习", "分享给朋友", "通勤路上听", "睡前听", "和妈妈一起听", "工作复盘"];
const LANGUAGES = ["简体中文", "English", "中英双语", "跟随来源语言"];
const REFINE_PRESETS = [
  "换一个节目形态，核心张力不变",
  "加真实冲突：让主持人每章至少交锋一次",
  "加一个人物故事做情感落点",
  "更适合分享转发：钩子更狠、金句更集中",
  "更克制更专业：减少戏剧化、加强证据",
 "扩到 30 分钟细讲：加章，机制/证据/反方逐项展开",
];
const GENERATING_LINES = [
  "在读你的来源，蒸馏核心张力与关键数字…",
  "简报好了，在设计冷开场：45 秒内立住冲突…",
  "在铸角：谁叙事、谁质疑、谁守证据…",
  "在排音乐：标点不当墙纸，关键数字前退场…",
  "在核对护栏：不虚构、不冒充、数字标出处…",
  "四条构思快好了，正在拉开形态与时长…",
];

const BASIS_LABEL: Record<Generation["basis"], string> = {
  text: "基于你粘贴的全文构思",
  fetched: "已抓取链接正文构思",
  description: "仅凭标题与简介构思（未读到正文）",
};

function EqBars() {
  return (
    <span className="flex h-5 items-center gap-[3px]" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <span
          key={i}
          className="eq-bar w-[3px] rounded-full bg-[var(--accent)]"
          style={{ height: `${8 + ((i * 5) % 12)}px`, animationDelay: `${i * 0.13}s` }}
        />
      ))}
    </span>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
}

function ConceptCard({
  concept,
  isLead,
  onToggleFavorite,
  onRefine,
}: {
  concept: Concept;
  isLead: boolean;
  onToggleFavorite: (conceptId: number) => void;
  onRefine: (
    concept: Concept,
    instruction: string,
    targetDuration: number | null,
  ) => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showRefine, setShowRefine] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [targetDuration, setTargetDuration] = useState<number | null>(null);
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState("");

  const dims: Array<[string, string]> = [
    ["形态", concept.dimensions.format],
    ["主持", concept.dimensions.hosts],
    ["声音", concept.dimensions.voice],
    ["语气", concept.dimensions.tone],
    ["音乐", concept.dimensions.music],
    ["语速", concept.dimensions.speed],
  ];

  return (
    <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-sm font-semibold text-[var(--on-accent)]">
          <Clock3 size={14} aria-hidden="true" />
          {concept.durationMin} 分钟
        </span>
        <span className="rounded-full border border-[var(--border)] px-2.5 py-1 text-sm text-[var(--dim)]">
          {concept.format}
        </span>
        {isLead && (
          <span className="rounded-full bg-[var(--teal)] px-2.5 py-1 text-sm font-medium text-white">
            首选 · 先生成这条
          </span>
        )}
        {concept.parentId != null && (
          <span className="rounded-full border border-[var(--teal)] px-2.5 py-1 text-sm text-[var(--teal)]">
            变体{concept.variantNote ? `：${concept.variantNote}` : ""}
          </span>
        )}
        <button
          type="button"
          aria-label={concept.isFavorite ? `取消收藏《${concept.title}》` : `收藏《${concept.title}》`}
          aria-pressed={concept.isFavorite}
          onClick={() => onToggleFavorite(concept.id)}
          className="ml-auto flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--dim)]"
        >
          <Star
            size={17}
            aria-hidden="true"
            className={concept.isFavorite ? "fill-[var(--accent)] text-[var(--accent)]" : ""}
          />
        </button>
      </div>

      <h3 className="font-display mt-3 text-2xl leading-snug text-[var(--text)]">
        《{concept.title}》
      </h3>
      <p className="mt-1.5 text-base leading-relaxed text-[var(--text)]">{concept.hook}</p>
      <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
        <span className="font-medium text-[var(--text)]">为什么 {concept.durationMin} 分钟：</span>
        {concept.durationReason}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        <span className="font-medium text-[var(--text)]">适合谁：</span>
        {concept.audienceFit}
      </p>

      <dl className="mt-4 grid grid-cols-1 gap-x-5 gap-y-2 border-t border-[var(--border)] pt-3 min-[480px]:grid-cols-2">
        {dims.map(([label, value]) => (
          <div key={label} className="flex gap-2 text-sm leading-relaxed">
            <dt className="shrink-0 font-semibold text-[var(--accent-strong)]">{label}</dt>
            <dd className="text-[var(--dim)]">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={async () => {
            const ok = await copyText(concept.prompt);
            if (ok) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)]"
        >
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied ? "已复制，去粘贴吧" : "复制提示词"}
        </button>
        <button
          type="button"
          aria-expanded={showPrompt}
          onClick={() => setShowPrompt((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--text)]"
        >
          {showPrompt ? "收起提示词" : "查看完整提示词"}
          <ChevronDown
            size={15}
            aria-hidden="true"
            className={showPrompt ? "rotate-180 transition-transform" : "transition-transform"}
          />
        </button>
        <button
          type="button"
          aria-expanded={showRefine}
          onClick={() => setShowRefine((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--text)]"
        >
          <Wand2 size={15} aria-hidden="true" />
          微调变体
        </button>
      </div>

      {showPrompt && (
        <div className="mt-3 rounded-[var(--radius)] bg-[var(--surface-2)] p-3.5">
          <p className="prompt-text text-[13px] leading-relaxed text-[var(--text)]">
            {concept.prompt}
          </p>
          <p className="mt-3 border-t border-[var(--border)] pt-2 text-xs text-[var(--dim)]">
            在 NotebookLM 里选 Immersive → Custom，把上面整段粘进 Custom Prompt，Length 选{" "}
            {concept.durationMin} min。
          </p>
        </div>
      )}

      {showRefine && (
        <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] p-3.5">
          <p className="text-sm font-medium text-[var(--text)]">在这条基础上迭代（V1 → V2）</p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {REFINE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
 setInstruction(preset);
 if (preset.startsWith("扩到 30")) setTargetDuration(30);
}}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  instruction === preset
                    ? "border-[var(--accent)] bg-[var(--surface-2)] text-[var(--text)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
          <label className="mt-3 block text-sm text-[var(--dim)]" htmlFor={`refine-${concept.id}`}>
            或写你自己的微调要求
          </label>
          <textarea
            id={`refine-${concept.id}`}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="例如：把开场换到机场场景，结尾加一份 90 天行动清单"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-sm text-[var(--dim)]">改时长：</span>
            {[null, 5, 10, 20, 30, 40].map((d) => (
              <button
                key={String(d)}
                type="button"
                aria-pressed={targetDuration === d}
                onClick={() => setTargetDuration(d)}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  targetDuration === d
                    ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {d == null ? "保持" : `${d} 分钟`}
              </button>
            ))}
          </div>
          {refineError && (
            <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
              {refineError}
            </p>
          )}
          <button
            type="button"
            disabled={refining || !instruction.trim()}
            onClick={async () => {
              setRefineError("");
              setRefining(true);
              try {
                await onRefine(concept, instruction.trim(), targetDuration);
                setInstruction("");
                setTargetDuration(null);
                setShowRefine(false);
              } catch (e) {
                setRefineError(e instanceof Error ? e.message : "生成变体失败，请重试");
              } finally {
                setRefining(false);
              }
            }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50"
          >
            {refining ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={16} aria-hidden="true" />
            )}
            {refining ? "正在迭代，约一分钟…" : "生成变体"}
          </button>
        </div>
      )}
    </article>
  );
}

function GenerationBlock({
  generation,
  highlightId,
  showDelete,
  onToggleFavorite,
  onRefine,
  onDelete,
}: {
  generation: Generation;
  highlightId: number | null;
  showDelete: boolean;
  onToggleFavorite: (conceptId: number) => void;
  onRefine: (
    generation: Generation,
    concept: Concept,
    instruction: string,
    targetDuration: number | null,
  ) => Promise<void>;
  onDelete: (generationId: number) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const date = new Date(generation.createdAt).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <section aria-label={`来源：${generation.sourceTitle}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="font-display text-xl text-[var(--text)]">{generation.sourceTitle}</h2>
        <span className="text-sm text-[var(--dim)]">
          {generation.sourceType} · {generation.audience} · {generation.language} · {date}
        </span>
        {showDelete &&
          (confirmDelete ? (
            <span className="ml-auto inline-flex items-center gap-2 text-sm">
              <span className="text-[var(--danger)]">删除这一组？</span>
              <button
                type="button"
                onClick={() => onDelete(generation.id)}
                className="rounded-full bg-[var(--danger)] px-3 py-1 font-medium text-white"
              >
                删除
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-full border border-[var(--border)] px-3 py-1 text-[var(--dim)]"
              >
                取消
              </button>
            </span>
          ) : (
            <button
              type="button"
              aria-label={`删除历史：${generation.sourceTitle}`}
              onClick={() => setConfirmDelete(true)}
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--dim)]"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          ))}
      </div>
      <p className="mt-1 text-xs text-[var(--dim)]">
        {BASIS_LABEL[generation.basis]}
        {generation.basis === "description" && generation.sourceUrl
          ? "（浏览器直连抓取受 CORS 限制；想要贴合正文，请把文章内容粘贴到「粘贴文本」）"
          : ""}
        {generation.sourceUrl ? (
          <>
            {" · "}
            <a
              href={generation.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent-strong)] underline"
            >
              原链接
            </a>
          </>
        ) : null}
      </p>
      <div className="mt-3 rounded-[var(--radius)] border-l-4 border-[var(--accent)] bg-[var(--surface)] p-4">
        <p className="text-sm font-semibold tracking-wide text-[var(--accent-strong)]">
          制作人读法
        </p>
        <p className="mt-1 text-base leading-relaxed text-[var(--text)]">{generation.reading}</p>
      </div>
      <div className="mt-4 flex flex-col gap-4">
        {generation.concepts.map((concept, i) => (
          <div
            key={concept.id}
            className={
              highlightId === concept.id
                ? "rounded-[var(--radius)] outline-2 outline-[var(--teal)]"
                : undefined
            }
          >
            <ConceptCard
              concept={concept}
              isLead={i === 0}
              onToggleFavorite={onToggleFavorite}
              onRefine={(c, instruction, targetDuration) =>
                onRefine(generation, c, instruction, targetDuration)
              }
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function SettingsPanel({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (settings: Settings) => void;
}) {
  const [open, setOpen] = useState(!currentKey(settings));
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const update = (patch: Partial<Settings>) => {
    setStatus(null);
    onChange({ ...settings, ...patch });
  };

  const switchProvider = (provider: Provider) => {
    // 模型名还是上一个接口的默认值时，顺手换成新接口的默认值。
    const model =
      settings.model === PROVIDER_DEFAULT_MODEL[settings.provider]
        ? PROVIDER_DEFAULT_MODEL[provider]
        : settings.model;
    update({ provider, model });
  };

  return (
    <section
      aria-label="API Key 设置"
      className="mt-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 text-left"
      >
        <KeyRound size={18} className="text-[var(--accent)]" aria-hidden="true" />
        <span className="text-base font-semibold">模型接口设置（自带 Key）</span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            currentKey(settings)
              ? "bg-[var(--teal)] text-white"
              : "border border-[var(--danger)] text-[var(--danger)]"
          }`}
        >
          {currentKey(settings) ? "已填 Key" : "未填 Key，不能生成"}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={`ml-auto text-[var(--dim)] ${open ? "rotate-180 transition-transform" : "transition-transform"}`}
        />
      </button>

      {open && (
        <div className="mt-4">
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            这是纯静态网页 demo，没有后端服务器：生成靠你自己的 API Key，浏览器直连模型接口。
            Key 只保存在这台设备的浏览器里（localStorage），只发往你选的接口，不经过任何第三方。
          </p>

          <div className="mt-4 flex flex-wrap gap-1.5" role="radiogroup" aria-label="接口类型">
            {(
              [
                ["gemini", "Gemini（官方接口）"],
                ["anthropic", "Claude（Anthropic 官方）"],
                ["openai", "OpenAI 兼容接口"],
              ] as Array<[Provider, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={settings.provider === value}
                onClick={() => switchProvider(value)}
                className={`rounded-full border px-3.5 py-1.5 text-sm ${
                  settings.provider === value
                    ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="mt-4 block text-sm font-medium" htmlFor="api-key">
            API Key
          </label>
          <div className="relative mt-1">
            <input
              id="api-key"
              type={showKey ? "text" : "password"}
              value={currentKey(settings)}
              onChange={(e) =>
                update({
                  apiKeys: {
                    ...settings.apiKeys,
                    [settings.provider]: e.target.value.trim(),
                  },
                })
              }
              autoComplete="off"
              spellCheck={false}
              placeholder={
                settings.provider === "gemini"
                  ? "粘贴你的 Gemini API Key"
                  : settings.provider === "anthropic"
                    ? "粘贴你的 Anthropic API Key（sk-ant-…）"
                    : "粘贴你的 API Key"
              }
              className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-3 pr-11 text-base outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dim)]"
            >
              {showKey ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
            </button>
          </div>
          {settings.provider === "gemini" && (
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
              没有 Key？去{" "}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--accent-strong)] underline"
              >
                Google AI Studio 的 API Keys 页
              </a>{" "}
              免费创建一个，粘贴到这里即可。
            </p>
          )}

          {keyMismatchHint(settings) && (
            <p className="mt-1.5 text-xs leading-relaxed text-red-600">
              {keyMismatchHint(settings)}
            </p>
          )}
          {settings.provider === "anthropic" && (
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
              注意：Claude Pro / Max 订阅不含 API 额度，不能直接当 Key 用。需去{" "}
              <a
                href="https://platform.claude.com/settings/keys"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--accent-strong)] underline"
              >
                Claude Console
              </a>{" "}
              单独开通按量付费的 API Key（Fable 5.2 约 $8/$40 每百万 tokens，
              Opus 5.5 约 $4/$20；一次生成 5 次调用，留意花费）。
            </p>
          )}

          {settings.provider === "openai" && (
            <>
              <label className="mt-4 block text-sm font-medium" htmlFor="base-url">
                接口地址（Base URL）
              </label>
              <input
                id="base-url"
                value={settings.baseUrl}
                onChange={(e) => update({ baseUrl: e.target.value.trim() })}
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://api.openai.com/v1"
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]"
              />
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
                需支持浏览器直连（CORS）的兼容接口；不支持的接口会连接失败，请改用 Gemini。
              </p>
            </>
          )}

          <label className="mt-4 block text-sm font-medium" htmlFor="model-name">
            模型
          </label>
          {/* 预设模型常显为 chips：datalist 会按已输入文字过滤，
              输入框已有值时只剩匹配项，看起来像没有其他模型。 */}
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="预设模型">
            {(settings.provider === "gemini"
              ? [
                  ["gemini-4-hydrogen", "Hydrogen（快）"],
                  ["gemini-4-neon", "Neon"],
                  ["gemini-4-carbon", "Carbon（强）"],
                  ["gemini-flash-latest", "Flash Latest"],
                ]
              : settings.provider === "anthropic"
                ? [
                    ["claude-fable-5-2", "Fable 5.2（最强）"],
                    ["claude-opus-5-5", "Opus 5.5"],
                    ["claude-sonnet-5-5", "Sonnet 5.5"],
                  ]
                : [
                    ["gpt-4o-mini", "gpt-4o-mini"],
                    ["gpt-4o", "gpt-4o"],
                  ]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={settings.model === value}
                onClick={() => update({ model: value })}
                className={`rounded-full border px-3 py-1 text-sm ${
                  settings.model === value
                    ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            id="model-name"
            value={settings.model}
            onChange={(e) => update({ model: e.target.value.trim() })}
            autoComplete="off"
            spellCheck={false}
            placeholder={PROVIDER_DEFAULT_MODEL[settings.provider]}
            className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]"
          />
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
            一次生成会并行调用模型 5 次（读法 + 四条构思），质量门不合格时还会重试；请留意你的额度与限流。
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testing || !currentKey(settings)}
              onClick={async () => {
                setTesting(true);
                setStatus(null);
                try {
                  const text = await testConnection(settings);
                  setStatus({ ok: true, text });
                } catch (e) {
                  setStatus({
                    ok: false,
                    text: e instanceof Error ? e.message : "连接失败，请检查设置。",
                  });
                } finally {
                  setTesting(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-sm disabled:opacity-50"
            >
              {testing && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
              {testing ? "测试中…" : "测试连接"}
            </button>
            {currentKey(settings) && (
              <button
                type="button"
                onClick={() =>
                  update({
                    apiKeys: { ...settings.apiKeys, [settings.provider]: "" },
                  })
                }
                className="rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--danger)]"
              >
                清除 Key
              </button>
            )}
            {status && (
              <span
                role="status"
                className={`text-sm ${status.ok ? "text-[var(--teal)]" : "text-[var(--danger)]"}`}
              >
                {status.text}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [generations, setGenerations] = useState<Generation[]>(() => loadHistory());
  const [mode, setMode] = useState<Mode>("text");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sourceType, setSourceType] = useState("网站/文章");
  const [customType, setCustomType] = useState("");
  const [audience, setAudience] = useState("分享给朋友");
  const [language, setLanguage] = useState("简体中文");
  const [formError, setFormError] = useState("");
  const [tab, setTab] = useState<"result" | "history" | "favorites">("result");
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [generating, setGenerating] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [fileNote, setFileNote] = useState("");
  const [genLine, setGenLine] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveHistory(generations);
  }, [generations]);

  useEffect(() => {
    if (!generating) return;
    setGenLine(0);
    const t = window.setInterval(
      () => setGenLine((v) => Math.min(v + 1, GENERATING_LINES.length - 1)),
      16000,
    );
    return () => window.clearInterval(t);
  }, [generating]);

  const current = generations.find((g) => g.id === currentId) ?? null;

  const favorites = useMemo(
    () =>
      generations.flatMap((gen) =>
        gen.concepts.filter((c) => c.isFavorite).map((concept) => ({ gen, concept })),
      ),
    [generations],
  );

  const toggleFavorite = (conceptId: number) => {
    setGenerations((prev) =>
      prev.map((gen) => ({
        ...gen,
        concepts: gen.concepts.map((c) =>
          c.id === conceptId ? { ...c, isFavorite: !c.isFavorite } : c,
        ),
      })),
    );
  };

  const deleteGeneration = (generationId: number) => {
    setGenerations((prev) => prev.filter((g) => g.id !== generationId));
    if (currentId === generationId) setCurrentId(null);
  };

  const handleRefine = async (
    generation: Generation,
    concept: Concept,
    instruction: string,
    targetDuration: number | null,
  ) => {
    const variant = await refineConcept(
      settings,
      generation,
      concept,
      instruction,
      targetDuration,
    );
    setGenerations((prev) =>
      prev.map((gen) =>
        gen.id === generation.id
          ? { ...gen, concepts: [...gen.concepts, variant] }
          : gen,
      ),
    );
    setCurrentId(generation.id);
    setHighlightId(variant.id);
    setTab("result");
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const isPdf =
      file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (isPdf) {
      if (file.size > 50_000_000) {
        setFormError("PDF 太大了（50MB 以内），请压缩或拆分后再上传。");
        return;
      }
      setExtracting(true);
      setFormError("");
      try {
        const { text, pages, sampled } = await extractPdfText(file);
        setMode("text");
        setBody(text);
        setSourceType("PDF/论文/教材");
        if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
        setFileNote(
          `已在浏览器本地提取《${file.name}》共 ${pages} 页${sampled ? "，原文超长已智能抽样（开头+全部图注+结尾+中段抽页，约 " + text.length + " 字）" : "、约 " + text.length + " 字"}，文件没有上传到任何服务器。`,
        );
      } catch (err) {
        setFormError(
          err instanceof Error ? err.message : "PDF 解析失败，请换一份试试。",
        );
      } finally {
        setExtracting(false);
      }
      return;
    }
    if (file.size > 2_000_000) {
      setFormError("文件太大了，请节选关键部分粘贴进来（2MB 以内）。");
      return;
    }
    const text = await file.text();
    setMode("text");
    setBody(text.slice(0, 30000));
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
    setFileNote(`已载入《${file.name}》。`);
    setFormError("");
  };

  const submit = async () => {
    if (!currentKey(settings).trim()) {
      setFormError("先在上方「模型接口设置」里填你的 API Key，填好就能生成。");
      settingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (!body.trim()) {
      setFormError(
        mode === "url"
          ? "先把链接粘进来。"
          : mode === "description"
            ? "先写几句这个来源讲什么、有什么看点。"
            : "先把来源内容粘进来，或上传一个文本文件。",
      );
      return;
    }
    if (mode === "url" && !/^https?:\/\//i.test(body.trim())) {
      setFormError("链接要以 http:// 或 https:// 开头。");
      return;
    }
    setFormError("");
    setGenerating(true);
    try {
      const generation = await generateConcepts(settings, {
        title: title.trim(),
        sourceType: sourceType === "其他" && customType.trim() ? customType.trim() : sourceType,
        audience,
        language,
        mode,
        body: body.trim(),
      });
      setGenerations((prev) => [generation, ...prev]);
      setCurrentId(generation.id);
      setHighlightId(null);
      setTab("result");
      window.setTimeout(
        () => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        80,
      );
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "生成失败，请稍后再试一次");
    } finally {
      setGenerating(false);
    }
  };

  const modeTabs: Array<[Mode, string, string]> = [
    ["text", "粘贴文本", "文章、帖子、会话、字幕…"],
    ["url", "贴链接", "尝试抓取正文（受 CORS 限制）"],
    ["description", "标题+简介", "剧集、电影，或没读到正文时"],
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <main className="mx-auto w-full max-w-3xl px-4 pb-16">
        <header className="pt-6">
          <div className="flex items-center gap-2.5">
            <AudioLines size={22} className="text-[var(--accent)]" aria-hidden="true" />
            <p className="text-sm font-medium tracking-wide text-[var(--dim)]">
              来源 → 节目提示词 → NotebookLM Immersive
            </p>
            <span className="ml-auto rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs text-[var(--dim)]">
              网页 demo · 自带 Key
            </span>
          </div>
          <h1 className="font-display mt-2 text-3xl leading-tight">
            把任何来源，做成一档值得听的节目
          </h1>
          <p className="mt-2 text-base leading-relaxed text-[var(--dim)]">
            丢进来一份材料，拿到四条不同形态、不同时长的完整节目构思——冷开场、分章、主持人交锋、音乐标点、准确性护栏都写好了，复制粘进
            NotebookLM 的 Custom Prompt 就能生成。
          </p>
          <div className="wave-strip mt-4" aria-hidden="true" />
        </header>

        <div ref={settingsRef} className="scroll-mt-4">
          <SettingsPanel settings={settings} onChange={setSettings} />
        </div>

        {/* 输入台 */}
        <section
          aria-label="输入来源"
          className="mt-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
        >
          <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label="输入方式">
            {modeTabs.map(([value, label, hint]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                onClick={() => setMode(value)}
                className={`rounded-[var(--radius)] border px-2 py-2.5 text-left ${
                  mode === value
                    ? "border-[var(--accent)] bg-[var(--surface-2)]"
                    : "border-[var(--border)]"
                }`}
              >
                <span className="block text-base font-semibold">{label}</span>
                <span className="mt-0.5 block text-xs leading-snug text-[var(--dim)]">{hint}</span>
              </button>
            ))}
          </div>

          <label className="mt-4 block text-sm font-medium" htmlFor="source-title">
            标题 <span className="font-normal text-[var(--dim)]">（可选，帮节目起名更准）</span>
          </label>
          <input
            id="source-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="例如：MultiLingual 杂志 2026 年 12 月号"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]"
          />

          <label className="mt-4 block text-sm font-medium" htmlFor="source-body">
            {mode === "text" ? "来源内容" : mode === "url" ? "链接" : "这个来源讲什么、有什么看点"}
          </label>
          {mode === "url" ? (
            <>
              <div className="relative mt-1">
                <Link2
                  size={17}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dim)]"
                  aria-hidden="true"
                />
                <input
                  id="source-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  inputMode="url"
                  maxLength={30000}
                  placeholder="https://…"
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-9 pr-3 text-base outline-none focus:border-[var(--accent)]"
                />
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
                网页版由浏览器直接抓取，多数站点会因 CORS 抓不到正文，届时会降级为凭标题/简介构思并标注；想要贴合正文，请把文章内容粘到「粘贴文本」。
              </p>
            </>
          ) : (
            <textarea
              id="source-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={mode === "text" ? 7 : 5}
              maxLength={30000}
              placeholder={
                mode === "text"
                  ? "把文章、帖子、对话记录、字幕或笔记粘进来。内容越具体，节目构思越贴合。"
                  : "例如：一部讲县城青年回乡开咖啡馆的国产剧，共 24 集，主角和父亲的和解是主线，第三集有场很出圈的吵架戏。想做无剧透版分享给朋友。"
              }
              className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-base leading-relaxed outline-none focus:border-[var(--accent)]"
            />
          )}
          {mode !== "url" && (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm"
              >
                <FileUp size={15} aria-hidden="true" />
                {extracting ? "正在提取 PDF 文字…" : "上传 PDF / 文本文件"}
              </button>
              <span className="text-xs text-[var(--dim)]">
                PDF 在浏览器本地提取文字（不上传服务器）；也支持 txt / md / srt / vtt
              </span>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,application/pdf,.txt,.md,.markdown,.srt,.vtt,.csv,.json,text/plain"
                className="hidden"
                aria-label="选择 PDF 或文本文件"
                onChange={onFile}
              />
            </div>
          )}

          {fileNote && (
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">{fileNote}</p>
          )}

          <p className="mt-5 text-sm font-medium">来源类型</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SOURCE_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={sourceType === t}
                onClick={() => setSourceType(t)}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  sourceType === t
                    ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          {sourceType === "其他" && (
            <input
              value={customType}
              onChange={(e) => setCustomType(e.target.value)}
              maxLength={40}
              aria-label="自定义来源类型"
              placeholder="写下它的类型，例如：播客逐字稿 / 家族口述史 / 游戏剧情"
              className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]"
            />
          )}

          <div className="mt-5 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2">
            <div>
              <p className="text-sm font-medium">给谁听</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {AUDIENCES.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={audience === a}
                    onClick={() => setAudience(a)}
                    className={`rounded-full border px-3 py-1.5 text-sm ${
                      audience === a
                        ? "border-[var(--teal)] bg-[var(--teal)] font-semibold text-white"
                        : "border-[var(--border)] text-[var(--dim)]"
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-sm font-medium" htmlFor="language">
                节目语言
              </label>
              <select
                id="language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {formError && (
            <p role="alert" className="mt-4 text-sm text-[var(--danger)]">
              {formError}
            </p>
          )}

          <button
            type="button"
            onClick={submit}
            disabled={generating}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3.5 text-base font-semibold text-[var(--on-accent)] disabled:opacity-60"
          >
            {generating ? (
              <>
                <EqBars />
                <span>{GENERATING_LINES[genLine]}</span>
              </>
            ) : (
              <>
                <Sparkles size={18} aria-hidden="true" />
                生成四条节目构思
              </>
            )}
          </button>
          <p className="mt-2 text-center text-xs text-[var(--dim)]">
            {generating
              ? "四条完整构思需要约 1–3 分钟（长材料先蒸馏再构思），别关页面。"
              : currentKey(settings)
                ? "每条附 5 / 10 / 20 / 30 / 40 分钟时长推荐，形态各不相同；复杂论文会有 30 分钟细讲版。"
                : "先填好上方 API Key 才能生成；没有 Key 时不会假装生成。"}
          </p>
        </section>

        {/* 结果 / 历史 / 收藏 */}
        <div className="mt-8 flex gap-1.5" role="tablist" aria-label="结果与历史">
          {(
            [
              ["result", "本次结果"],
              ["history", "历史"],
              ["favorites", `收藏${favorites.length ? ` (${favorites.length})` : ""}`],
            ] as Array<["result" | "history" | "favorites", string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm ${
                tab === value
                  ? "border-[var(--accent)] bg-[var(--surface-2)] font-semibold"
                  : "border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              {value === "history" && <History size={15} aria-hidden="true" />}
              {value === "favorites" && <Star size={15} aria-hidden="true" />}
              {label}
            </button>
          ))}
        </div>

        <div ref={resultRef} className="mt-5 scroll-mt-4">
          {tab === "result" &&
            (current ? (
              <GenerationBlock
                generation={current}
                highlightId={highlightId}
                showDelete={false}
                onToggleFavorite={toggleFavorite}
                onRefine={handleRefine}
                onDelete={deleteGeneration}
              />
            ) : (
              <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-6 text-center">
                <AudioLines size={28} className="mx-auto text-[var(--dim)]" aria-hidden="true" />
                <p className="mt-3 text-base text-[var(--dim)]">
                  还没有构思。填好 API Key，把来源丢进上面的输入台，
                  <br />
                  第一条首选会告诉你先生成哪一档时长。
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMode("description");
                    setTitle("城市夜跑文化观察");
                    setBody(
                      "一篇关于城市夜跑文化的短文：下班后沿江跑步的人群、配速焦虑、跑团社交。有人为掉队焦虑，有人把跑团当成下班后唯一的社交场。",
                    );
                    setSourceType("短文/帖子");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="mt-4 rounded-full border border-[var(--border)] px-4 py-2 text-sm"
                >
                  填个示例试试
                </button>
              </div>
            ))}

          {tab === "history" &&
            (generations.length === 0 ? (
              <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-6 text-center text-[var(--dim)]">
                还没有历史。生成过的构思保存在这台设备的浏览器里，方便复用和迭代。
              </p>
            ) : (
              <div className="flex flex-col gap-10">
                {generations.map((gen) => (
                  <GenerationBlock
                    key={gen.id}
                    generation={gen}
                    highlightId={null}
                    showDelete
                    onToggleFavorite={toggleFavorite}
                    onRefine={handleRefine}
                    onDelete={deleteGeneration}
                  />
                ))}
              </div>
            ))}

          {tab === "favorites" &&
            (favorites.length === 0 ? (
              <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-6 text-center text-[var(--dim)]">
                还没有收藏。点节目卡右上角的星星，把想反复用的构思收进来。
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {favorites.map(({ gen, concept }) => (
                  <div key={concept.id}>
                    <p className="mb-1.5 text-sm text-[var(--dim)]">来自：{gen.sourceTitle}</p>
                    <ConceptCard
                      concept={concept}
                      isLead={false}
                      onToggleFavorite={toggleFavorite}
                      onRefine={(c, instruction, targetDuration) =>
                        handleRefine(gen, c, instruction, targetDuration)
                      }
                    />
                  </div>
                ))}
              </div>
            ))}
        </div>

        <footer className="mt-12 border-t border-[var(--border)] pt-4 text-sm leading-relaxed text-[var(--dim)]">
          <p>
            用法：NotebookLM 里选 Immersive → Custom，粘贴提示词，Length 按卡片推荐选。先用 5
            分钟试听声音与音乐，满意再放大到推荐时长；复杂论文选 30 分钟细讲版（机制/证据/反方都展开），40 分钟只给能分章复盘的长材料。只改提示词开头的分钟数没用——长版靠加章和细节扩容，工坊已按细讲档写好。
          </p>
          <p className="mt-2">
            网页 demo 说明：纯静态页面，生成用你自己的 API Key 直连模型接口；历史与收藏只存在这台设备的浏览器里，换设备或清缓存会消失。
          </p>
        </footer>
      </main>
    </div>
  );
}
