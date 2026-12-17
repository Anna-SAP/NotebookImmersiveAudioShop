// PDF 文本提取：浏览器本地用 pdf.js 解析，不上传任何服务器。
// 扫描版（图片）PDF 没有文本层，会如实报错引导改用标题+简介。

export interface PdfExtract {
  text: string;
  pages: number;
  truncated: boolean;
}

const MAX_CHARS = 30000;

export async function extractPdfText(file: File): Promise<PdfExtract> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url"))
    .default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  const parts: string[] = [];
  let chars = 0;
  let truncated = false;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (pageText) {
      parts.push(`【第 ${i} 页】${pageText}`);
      chars += pageText.length;
    }
    if (chars > MAX_CHARS) {
      truncated = i < doc.numPages;
      break;
    }
  }
  await task.destroy();
  const text = parts.join("\n\n").slice(0, MAX_CHARS);
  if (text.replace(/【第 \d+ 页】/g, "").trim().length < 50)
    throw new Error(
      "这份 PDF 几乎提取不到文字，可能是扫描图片版。请改用「标题+简介」描述它，或先 OCR 后粘贴文本。",
    );
  return { text, pages: doc.numPages, truncated };
}
