// PDF 文本提取：浏览器本地用 pdf.js 解析，不上传任何服务器。
// 扫描版（图片）PDF 没有文本层，会如实报错引导改用标题+简介。
//
// 长 PDF 智能抽样（>3 万字时）：不再只取开头，而是保留
// ① 开头页（摘要/引言）② 全部图注/表注 ③ 结尾页（结论/讨论）
// ④ 中段均匀抽页，拼成带页码标注的节选。图面本身读不到，
// 图注是图的信息底线，故全保留。

export interface PdfExtract {
  text: string;
  pages: number;
  /** true 表示做了智能抽样（原文超长）。 */
  sampled: boolean;
}

const MAX_CHARS = 30000;

function extractCaptions(pageTexts: string[], budget: number): string[] {
  // 只认图注式开头：Figure 15 | … / Table 1. … / 图 1：… / 图 1 标题…
  // 正文引用（Figure 15a)、(Figure 15;、Figure 15 shows…）不算图注。
  // 旧版正则用惰性匹配找下一条图注，超过 1200 字的长图注整条匹配失败
  // 被丢弃，数到的反而是正文引用片段——67 页论文的 Figure 15 图注
  // （约 1700 字）就这样丢了。现按图注开头定位、取到本页末尾。
  const startRe =
    /(?:Figure|Fig\.|Table|图|表)\s*\d+(?:\.\d+)?\s*(?:[|:.：]\s*|(?=[A-Z\u4e00-\u9fff]))(?=[A-Z\u4e00-\u9fff])/g;
  const found = new Map<string, string>();
  pageTexts.forEach((t, i) => {
    const starts = [...t.matchAll(startRe)];
    starts.forEach((m, k) => {
      const from = m.index ?? 0;
      const to = starts[k + 1]?.index ?? t.length;
      const cap = t.slice(from, Math.min(to, from + 2000)).trim();
      const label = cap
        .match(/^(?:Figure|Fig\.|Table|图|表)\s*\d+(?:\.\d+)?/)?.[0]
        .replace(/\s+/g, " ");
      if (!label || cap.length < 40) return;
      // 同一图注在目录/附录重复出现时，只留最长的一条。
      const prev = found.get(label);
      if (!prev || cap.length > prev.length)
        found.set(label, `【第 ${i + 1} 页图注】${cap}`);
    });
  });
  const captions = [...found.values()];
  const total = captions.join("\n\n").length;
  if (total <= budget) return captions;
  // 图注总长超预算时按条数均分截断：每条图注的标题与开头都进节选，
  // 而不是排在后面的图注（如 Figure 15）被整条切掉。
  const perCaption = Math.max(200, Math.floor(budget / captions.length) - 2);
  return captions.map((c) =>
    c.length > perCaption ? `${c.slice(0, perCaption - 1)}…` : c,
  );
}

function smartSample(pageTexts: string[]): string {
  const n = pageTexts.length;
  const sections: string[] = [
    `【智能抽样说明】原文共 ${n} 页、约 ${pageTexts.join("").length} 字，超长。以下为节选：开头页（摘要/引言）+ 全部图注/表注 + 结尾页（结论）+ 中段均匀抽页。图面本身未读，图注已全保留。`,
  ];
  let budget = MAX_CHARS - (sections[0]?.length ?? 0);

  const take = (label: string, text: string, cap: number) => {
    const slice = text.slice(0, Math.min(cap, budget));
    if (slice.trim().length < 50) return;
    sections.push(`${label}\n${slice}`);
    budget -= slice.length + label.length + 2;
  };

  // ① 开头 3 页（标题/摘要/引言），预算 4000
  take(
    "【开头页】",
    pageTexts.slice(0, 3).map((t, i) => `【第 ${i + 1} 页】${t}`).join("\n\n"),
    4000,
  );
  // ② 全部图注/表注，预算 18000（图注是图的信息底线，优先）
  const captions = extractCaptions(pageTexts, 18000);
  if (captions.length)
    take("【全部图注/表注】", captions.join("\n\n"), 18000);
  // ③ 结尾 3 页（结论/讨论），预算 4000
  take(
    "【结尾页】",
    pageTexts
      .slice(-3)
      .map((t, i) => `【第 ${n - 2 + i} 页】${t}`)
      .join("\n\n"),
    4000,
  );
  // ④ 中段均匀抽页填满剩余预算
  if (budget > 1000 && n > 6) {
    const mid = pageTexts.slice(3, -3);
    const perPage = 1500;
    const count = Math.max(1, Math.floor(budget / perPage));
    const step = Math.max(1, Math.floor(mid.length / count));
    const picked: string[] = [];
    for (let i = 0; i < mid.length && picked.length < count; i += step)
      picked.push(`【第 ${i + 4} 页】${(mid[i] ?? "").slice(0, perPage)}`);
    take("【中段抽页】", picked.join("\n\n"), budget);
  }
  return sections.join("\n\n").slice(0, MAX_CHARS);
}

export async function extractPdfText(file: File): Promise<PdfExtract> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url"))
    .default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  const pageTexts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pageTexts.push(
      content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    );
  }
  const pages = doc.numPages;
  await task.destroy();
  const full = pageTexts
    .map((t, i) => (t ? `【第 ${i + 1} 页】${t}` : ""))
    .filter(Boolean)
    .join("\n\n");
  if (full.replace(/【第 \d+ 页】/g, "").trim().length < 50)
    throw new Error(
      "这份 PDF 几乎提取不到文字，可能是扫描图片版。请改用「标题+简介」描述它，或先 OCR 后粘贴文本。",
    );
  if (full.length <= MAX_CHARS)
    return { text: full, pages, sampled: false };
  return { text: smartSample(pageTexts), pages, sampled: true };
}
