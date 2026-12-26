const PDF_MODULE = "./vendor/pdfjs/pdf.min.mjs";
const PDF_WORKER = "./vendor/pdfjs/pdf.worker.min.mjs";
const TESSERACT_MODULE = "./vendor/tesseract/tesseract.esm.min.js";

export const MAX_LOCAL_OCR_PAGES = 20;

export function splitTextIntoPages(text, maxLength = 6000) {
  const clean = String(text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!clean) return [];
  const pages = [];
  let remaining = clean;
  while (remaining.length) {
    if (remaining.length <= maxLength) {
      pages.push(remaining.trim());
      break;
    }
    let cut = remaining.lastIndexOf("\n\n", maxLength);
    if (cut < maxLength * 0.55) cut = remaining.lastIndexOf("\n", maxLength);
    if (cut < maxLength * 0.55) cut = remaining.lastIndexOf(" ", maxLength);
    if (cut < maxLength * 0.55) cut = maxLength;
    pages.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  return pages.map((content, index) => ({ pageNumber: index + 1, content }));
}

export function extractArchiveIdentifier(metadata) {
  const text = JSON.stringify(metadata ?? {});
  const match = text.match(
    /archive\.org\/(?:details|download)\/([a-z0-9._-]+)/iu,
  );
  return match?.[1] ?? null;
}

export async function openPdf(data) {
  const pdfjs = await import(PDF_MODULE);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(PDF_WORKER, import.meta.url).href;
  return pdfjs.getDocument({ data }).promise;
}

async function embeddedPageText(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  return content.items
    .map((item) => item.str ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function sampleEmbeddedText(pdf, sampleCount = 12) {
  const count = Math.min(pdf.numPages, sampleCount);
  let characters = 0;
  for (let pageNumber = 1; pageNumber <= count; pageNumber += 1) {
    characters += (await embeddedPageText(pdf, pageNumber)).length;
  }
  return characters;
}

export async function extractEmbeddedPages(pdf, onProgress = () => {}) {
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const content = await embeddedPageText(pdf, pageNumber);
    if (content.length >= 10) pages.push({ pageNumber, content });
    onProgress(pageNumber, pdf.numPages);
  }
  return pages;
}

export async function fetchInternetArchivePages(
  identifier,
  onProgress = () => {},
) {
  if (!/^[a-z0-9._-]+$/iu.test(identifier)) {
    throw new Error("Invalid Internet Archive identifier.");
  }
  onProgress("Downloading the public OCR companion...");
  const url = `https://archive.org/download/${identifier}/${identifier}_djvu.xml`;
  const response = await fetch(url);
  if (!response.ok) throw new Error("Public OCR companion was not available.");
  const xml = await response.text();
  onProgress("Reading the public OCR pages...");
  const documentXml = new DOMParser().parseFromString(xml, "application/xml");
  if (documentXml.querySelector("parsererror")) {
    throw new Error("The public OCR companion could not be read.");
  }
  const pages = [...documentXml.querySelectorAll("OBJECT")]
    .map((object, index) => {
      const words = [...object.querySelectorAll("WORD")]
        .map((word) => word.textContent.trim())
        .filter(Boolean);
      return { pageNumber: index + 1, content: words.join(" ") };
    })
    .filter((page) => page.content.length >= 10);
  if (!pages.length) throw new Error("The public OCR companion contained no text.");
  return pages;
}

function thresholdCanvas(source) {
  const output = document.createElement("canvas");
  output.width = source.width;
  output.height = source.height;
  const context = output.getContext("2d", { willReadFrequently: true });
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, output.width, output.height);
  const data = image.data;
  for (let index = 0; index < data.length; index += 4) {
    const gray =
      data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
    const value = gray < 178 ? 0 : 255;
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return output;
}

async function createArabicWorker(onProgress) {
  const { default: Tesseract } = await import(TESSERACT_MODULE);
  const worker = await Tesseract.createWorker("ara", 1, {
    workerPath: new URL(
      "./vendor/tesseract/worker.min.js",
      import.meta.url,
    ).href,
    langPath: new URL("./vendor/tesseract/lang/", import.meta.url).href,
    corePath: new URL("./vendor/tesseract/core/", import.meta.url).href,
    logger: (message) => {
      if (message.status === "recognizing text" && message.progress) {
        onProgress(message.progress);
      }
    },
  });
  await worker.setParameters({
    preserve_interword_spaces: "1",
    tessedit_pageseg_mode: "3",
  });
  return worker;
}

export async function ocrPdfPages(
  pdf,
  startPage,
  endPage,
  onProgress = () => {},
) {
  const start = Math.max(1, Number(startPage) || 1);
  const end = Math.min(pdf.numPages, Number(endPage) || start);
  if (end < start || end - start + 1 > MAX_LOCAL_OCR_PAGES) {
    throw new Error(`Choose between 1 and ${MAX_LOCAL_OCR_PAGES} pages.`);
  }
  let currentPage = start;
  const worker = await createArabicWorker((pageProgress) =>
    onProgress({ page: currentPage, pageProgress }),
  );
  const pages = [];
  try {
    for (let pageNumber = start; pageNumber <= end; pageNumber += 1) {
      currentPage = pageNumber;
      onProgress({ page: pageNumber, pageProgress: 0 });
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 2.4 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({
        canvasContext: canvas.getContext("2d"),
        viewport,
      }).promise;
      const cleaned = thresholdCanvas(canvas);
      const result = await worker.recognize(cleaned);
      const content = result.data.text.replace(/\s+$/gm, "").trim();
      if (content.length >= 10) pages.push({ pageNumber, content });
    }
  } finally {
    await worker.terminate();
  }
  if (!pages.length) {
    throw new Error("No readable Arabic text was found in that page range.");
  }
  return pages;
}
