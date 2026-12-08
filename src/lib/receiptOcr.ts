import { getMessengerInitData } from "./messenger";
import { parseReceiptDetailed, type ParsedReceiptDraftItem } from "./splitMath";

export type OcrMode = "auto" | "gemini" | "local";

export interface ReceiptParseResult {
  items: ParsedReceiptDraftItem[];
  merchant?: string | null;
  receiptTotal?: number | null;
  engine: "gemini" | "tesseract";
  modelUsed?: string;
}

export interface HealthStatus {
  ok: boolean;
  geminiConfigured: boolean;
  authRequired: boolean;
  defaultModel: string;
}

export async function fetchApiHealth(): Promise<HealthStatus> {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("health check failed");
    return (await res.json()) as HealthStatus;
  } catch {
    return {
      ok: false,
      geminiConfigured: false,
      authRequired: false,
      defaultModel: "gemini-3.5-flash-lite",
    };
  }
}

async function loadImageElement(source: File | string): Promise<HTMLImageElement> {
  const isFile = typeof source !== "string";
  const url = isFile ? URL.createObjectURL(source) : source;
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Не удалось прочитать изображение"));
      el.src = url;
    });
  } finally {
    if (isFile) URL.revokeObjectURL(url);
  }
}

/**
 * Сжимает и при необходимости поворачивает фото чека (0/90/180/270°) для быстрого распознавания.
 */
export async function prepareReceiptImage(
  source: File | string,
  rotateDeg = 0,
  maxDimension = 1600,
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const img = await loadImageElement(source);
  const normDeg = ((rotateDeg % 360) + 360) % 360;
  const swapAxes = normDeg === 90 || normDeg === 270;

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const drawW = Math.max(1, Math.round(img.width * scale));
  const drawH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = swapAxes ? drawH : drawW;
  canvas.height = swapAxes ? drawW : drawH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D недоступен");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((normDeg * Math.PI) / 180);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
  return { base64, mimeType: "image/jpeg", previewUrl: dataUrl };
}

/**
 * Мягко повышает контрастность в оттенках серого для бледных термочеков перед локальным OCR.
 */
async function preprocessForLocalOcr(dataUrl: string): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;

  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;

  // Гистограмма яркости для мягкого линейного растяжения контраста (1%..99%)
  const hist = new Uint32Array(256);
  const totalPixels = canvas.width * canvas.height;
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    hist[lum]++;
  }

  let low = 0;
  let high = 255;
  let acc = 0;
  const lowTarget = totalPixels * 0.01;
  const highTarget = totalPixels * 0.99;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc <= lowTarget) low = i;
    if (acc <= highTarget) high = i;
  }

  const span = Math.max(20, high - low);
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const stretched = Math.max(0, Math.min(255, ((lum - low) * 255) / span));
    // Умеренная S-кривая, чтобы убрать серый фон термобумаги и сделать шрифт чётче
    const enhanced =
      stretched > 185 ? Math.min(255, stretched + 30) : stretched < 110 ? Math.max(0, stretched - 25) : stretched;
    data[i] = enhanced;
    data[i + 1] = enhanced;
    data[i + 2] = enhanced;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL("image/png");
}

export async function parseReceiptWithGemini(params: {
  base64: string;
  mimeType: string;
  apiKey?: string;
  model?: string;
}): Promise<ReceiptParseResult> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.apiKey?.trim()) {
    headers["x-gemini-api-key"] = params.apiKey.trim();
  }

  const auth = getMessengerInitData();
  if (auth) {
    headers["x-messenger-platform"] = auth.platform;
    headers["x-messenger-init-data"] = auth.initData;
  }

  const res = await fetch("/api/parse-receipt", {
    method: "POST",
    headers,
    body: JSON.stringify({
      imageBase64: params.base64,
      mimeType: params.mimeType,
      model: params.model,
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.message || `Ошибка Gemini API (${res.status})`);
  }

  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    merchant: payload.merchant || null,
    receiptTotal: typeof payload.receiptTotal === "number" ? payload.receiptTotal : null,
    engine: "gemini",
    modelUsed: payload.modelUsed,
  };
}

export async function parseReceiptLocally(
  dataUrl: string,
  onProgress?: (progress: number) => void,
): Promise<ReceiptParseResult> {
  const enhancedUrl = await preprocessForLocalOcr(dataUrl);
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("rus+eng", undefined, {
    logger: (m) => {
      if (m.status === "recognizing text" && typeof m.progress === "number") {
        onProgress?.(Math.round(m.progress * 100));
      }
    },
  });

  try {
    const {
      data: { text },
    } = await worker.recognize(enhancedUrl);
    const parsed = parseReceiptDetailed(text);
    return {
      items: parsed.items,
      receiptTotal: parsed.receiptTotal,
      engine: "tesseract",
    };
  } finally {
    await worker.terminate();
  }
}
