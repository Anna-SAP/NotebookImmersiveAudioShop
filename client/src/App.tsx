import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
AudioLines,
Check,
ChevronDown,
Clock3,
Copy,
FileUp,
History,
Link2,
Loader2,
Sparkles,
Star,
Trash2,
Wand2,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Generation = ApiResponse<typeof api, "listHistory">["generations"][number];
type Concept = Generation["concepts"][number];
type Mode = "text" | "url" | "description";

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
];
const GENERATING_LINES = [
  "在读你的来源，找核心张力…",
  "在设计冷开场：45 秒内立住冲突…",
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
  onRefined,
}: {
  concept: Concept;
  isLead: boolean;
  onRefined: (generation: Generation, conceptId: number) => void;
}) {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showRefine, setShowRefine] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [targetDuration, setTargetDuration] = useState<number | null>(null);
  const [refineError, setRefineError] = useState("");

  const favorite = useMutation({
    mutationFn: () => api.toggleFavorite({ conceptId: concept.id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["history"] }),
    onError: () => {},
  });

  const refine = useMutation({
    mutationFn: () =>
      api.refineConcept({
        conceptId: concept.id,
        instruction: instruction.trim(),
        targetDuration:
          targetDuration === 5 || targetDuration === 10 || targetDuration === 20 || targetDuration === 40
            ? targetDuration
            : null,
      }),
    onSuccess: (data) => {
      setInstruction("");
      setTargetDuration(null);
      setShowRefine(false);
      queryClient.invalidateQueries({ queryKey: ["history"] });
      onRefined(data.generation, data.conceptId);
    },
    onError: (e) => setRefineError(e instanceof Error ? e.message : "生成变体失败，请重试"),
  });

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
          onClick={() => favorite.mutate()}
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
                onClick={() => setInstruction(preset)}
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
            {...FIELDS.refineConcept.instruction}
            placeholder="例如：把开场换到机场场景，结尾加一份 90 天行动清单"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-sm text-[var(--dim)]">改时长：</span>
            {[null, 5, 10, 20, 40].map((d) => (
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
            disabled={refine.isPending || !instruction.trim()}
            onClick={() => {
              setRefineError("");
              refine.mutate();
            }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50"
          >
            {refine.isPending ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={16} aria-hidden="true" />
            )}
            {refine.isPending ? "正在迭代，约一分钟…" : "生成变体"}
          </button>
        </div>
      )}
    </article>
  );
}

function GenerationBlock({
  generation,
  highlightId,
  onRefined,
  showDelete,
}: {
  generation: Generation;
  highlightId: number | null;
  onRefined: (generation: Generation, conceptId: number) => void;
  showDelete: boolean;
}) {
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const del = useMutation({
    mutationFn: () => api.deleteGeneration({ generationId: generation.id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["history"] }),
    onError: () => {},
  });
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
                onClick={() => del.mutate()}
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
            <ConceptCard concept={concept} isLead={i === 0} onRefined={onRefined} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("text");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sourceType, setSourceType] = useState("网站/文章");
  const [customType, setCustomType] = useState("");
  const [audience, setAudience] = useState("分享给朋友");
  const [language, setLanguage] = useState("简体中文");
  const [formError, setFormError] = useState("");
  const [tab, setTab] = useState<"result" | "history" | "favorites">("result");
  const [current, setCurrent] = useState<Generation | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [genLine, setGenLine] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const history = useQuery({
    queryKey: ["history"],
    queryFn: () => api.listHistory({ limit: 30 }),
  });

  const generate = useMutation({
    mutationFn: () =>
      api.generateConcepts({
        title: title.trim(),
        sourceType: sourceType === "其他" && customType.trim() ? customType.trim() : sourceType,
        audience,
        language,
        mode,
        body: body.trim(),
      }),
    onSuccess: (data) => {
      setCurrent(data);
      setHighlightId(null);
      setTab("result");
      queryClient.invalidateQueries({ queryKey: ["history"] });
      window.setTimeout(
        () => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        80,
      );
    },
    onError: (e) =>
      setFormError(e instanceof Error ? e.message : "生成失败，请稍后再试一次"),
  });

  useEffect(() => {
    if (!generate.isPending) return;
    setGenLine(0);
    const t = window.setInterval(
      () => setGenLine((v) => Math.min(v + 1, GENERATING_LINES.length - 1)),
      16000,
    );
    return () => window.clearInterval(t);
  }, [generate.isPending]);

  const favorites = useMemo(() => {
    const gens = history.data?.generations ?? [];
    return gens.flatMap((gen) =>
      gen.concepts
        .filter((c) => c.isFavorite)
        .map((concept) => ({ gen, concept })),
    );
  }, [history.data]);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2_000_000) {
      setFormError("文件太大了，请节选关键部分粘贴进来（2MB 以内）。");
      return;
    }
    const text = await file.text();
    setMode("text");
    setBody(text.slice(0, 30000));
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
    setFormError("");
  };

  const submit = () => {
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
    generate.mutate();
  };

  const handleRefined = (generation: Generation, conceptId: number) => {
    setCurrent(generation);
    setHighlightId(conceptId);
    setTab("result");
  };

  const modeTabs: Array<[Mode, string, string]> = [
    ["text", "粘贴文本", "文章、帖子、会话、字幕…"],
    ["url", "贴链接", "自动抓取正文构思"],
    ["description", "标题+简介", "PDF、剧集、电影等"],
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-16">
        <header className="pt-6">
          <div className="flex items-center gap-2.5">
            <AudioLines size={22} className="text-[var(--accent)]" aria-hidden="true" />
            <p className="text-sm font-medium tracking-wide text-[var(--dim)]">
              来源 → 节目提示词 → NotebookLM Immersive
            </p>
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
            {...FIELDS.generateConcepts.title}
            placeholder="例如：MultiLingual 杂志 2026 年 12 月号"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]"
          />

          <label className="mt-4 block text-sm font-medium" htmlFor="source-body">
            {mode === "text" ? "来源内容" : mode === "url" ? "链接" : "这个来源讲什么、有什么看点"}
          </label>
          {mode === "url" ? (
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
                {...FIELDS.generateConcepts.body}
                placeholder="https://…"
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-9 pr-3 text-base outline-none focus:border-[var(--accent)]"
              />
            </div>
          ) : (
            <textarea
              id="source-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={mode === "text" ? 7 : 5}
              {...FIELDS.generateConcepts.body}
              placeholder={
                mode === "text"
                  ? "把文章、帖子、对话记录、字幕或笔记粘进来。内容越具体，节目构思越贴合。"
                  : "例如：一部讲县城青年回乡开咖啡馆的国产剧，共 24 集，主角和父亲的和解是主线，第三集有场很出圈的吵架戏。想做无剧透版分享给朋友。"
              }
              className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-base leading-relaxed outline-none focus:border-[var(--accent)]"
            />
          )}
          {mode === "text" && (
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm"
              >
                <FileUp size={15} aria-hidden="true" />
                上传文本文件
              </button>
              <span className="text-xs text-[var(--dim)]">txt / md / srt / vtt 等纯文本，PDF 请用「标题+简介」</span>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.md,.markdown,.srt,.vtt,.csv,.json,text/plain"
                className="hidden"
                aria-label="选择文本文件"
                onChange={onFile}
              />
            </div>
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
              {...FIELDS.generateConcepts.sourceType}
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
            disabled={generate.isPending}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3.5 text-base font-semibold text-[var(--on-accent)] disabled:opacity-60"
          >
            {generate.isPending ? (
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
            {generate.isPending
              ? "四条完整构思需要约 1–2 分钟，别关页面。"
              : "每条附 5 / 10 / 20 / 40 分钟时长推荐，形态各不相同。"}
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
                onRefined={handleRefined}
                showDelete={false}
              />
            ) : (
              <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-6 text-center">
                <AudioLines size={28} className="mx-auto text-[var(--dim)]" aria-hidden="true" />
                <p className="mt-3 text-base text-[var(--dim)]">
                  还没有构思。把来源丢进上面的输入台，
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
            (history.isPending ? (
              <p className="flex items-center gap-2 text-[var(--dim)]">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" /> 正在加载历史…
              </p>
            ) : history.isError ? (
              <p role="alert" className="text-[var(--danger)]">
                历史加载失败，下拉刷新或稍后再试。
              </p>
            ) : (history.data?.generations.length ?? 0) === 0 ? (
              <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-6 text-center text-[var(--dim)]">
                还没有历史。生成过的构思都会保存在这里，方便复用和迭代。
              </p>
            ) : (
              <div className="flex flex-col gap-10">
                {history.data?.generations.map((gen) => (
                  <GenerationBlock
                    key={gen.id}
                    generation={gen}
                    highlightId={null}
                    onRefined={handleRefined}
                    showDelete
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
                    <ConceptCard concept={concept} isLead={false} onRefined={handleRefined} />
                  </div>
                ))}
              </div>
            ))}
        </div>

        <footer className="mt-12 border-t border-[var(--border)] pt-4 text-sm leading-relaxed text-[var(--dim)]">
          <p>
            用法：NotebookLM 里选 Immersive → Custom，粘贴提示词，Length 按卡片推荐选。先用 5
            分钟试听声音与音乐，满意再放大到推荐时长；40 分钟只给能分章复盘的长材料。
          </p>
        </footer>
      </main>
    </div>
  );
}
