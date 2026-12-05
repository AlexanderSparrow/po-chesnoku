import { parseReceiptText, type ParsedReceiptDraftItem } from "./splitMath";

export type OcrMode = "auto" | "gemini" | "local";

export interface ReceiptParseResult {
  items: ParsedReceiptDraftItem[];
  merchant?: string | null;
  engine: "gemini" | "tesseract";
  modelUsed?: string;
}

export interface HealthStatus {
  ok: boolean;
  geminiConfigured: boolean;
  defaultModel: string;
}

export async function fetchApiHealth(): Promise<HealthStatus> {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("health check failed");
    return (await res.json()) as HealthStatus;
  } catch {
    return { ok: false, geminiConfigured: false, defaultModel: "gemini-3.5-flash-lite" };
  }
}

/**
 * Сжимает фото чека до max 1600px по длинной стороне для быстрого и дешёвого распознавания.
 */
export async function compressImageToBase64(
  file: File,
  maxDimension = 1600,
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Не удалось прочитать изображение"));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D недоступен");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
    return { base64, mimeType: "image/jpeg", previewUrl: dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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
    engine: "gemini",
    modelUsed: payload.modelUsed,
  };
}

export async function parseReceiptLocally(
  dataUrl: string,
  onProgress?: (progress: number) => void,
): Promise<ReceiptParseResult> {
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
    } = await worker.recognize(dataUrl);
    const items = parseReceiptText(text);
    return {
      items,
      engine: "tesseract",
    };
  } finally {
    await worker.terminate();
  }
}
