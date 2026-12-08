import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");

const app = express();
const PORT = Number(process.env.PORT || 3001);
const DEFAULT_MODEL = process.env.GEMINI_RECEIPT_MODEL || "gemini-3.5-flash-lite";
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
const MAX_BOT_TOKEN = process.env.MAX_BOT_TOKEN?.trim() || "";
const REQUIRE_MESSENGER_AUTH =
  process.env.REQUIRE_MESSENGER_AUTH === "true" ||
  Boolean(TELEGRAM_BOT_TOKEN || MAX_BOT_TOKEN);

const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 20);
const MAX_AUTH_AGE_SECONDS = 24 * 60 * 60;

app.set("trust proxy", true);
app.use(express.json({ limit: "15mb" }));

/**
 * Простой in-memory rate limiter по IP для защиты квоты Gemini API.
 */
const rateBuckets = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const key = ip || "unknown";
  const bucket = rateBuckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    const fresh = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateBuckets.set(key, fresh);
    // Периодически подчищаем старые бакеты
    if (rateBuckets.size > 2000) {
      for (const [k, v] of rateBuckets.entries()) {
        if (now >= v.resetAt) rateBuckets.delete(k);
      }
    }
    return { allowed: true, remaining: RATE_LIMIT_MAX - 1, retryAfterSec: 0 };
  }

  if (bucket.count >= RATE_LIMIT_MAX) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  bucket.count += 1;
  return { allowed: true, remaining: RATE_LIMIT_MAX - bucket.count, retryAfterSec: 0 };
}

/**
 * Проверяет HMAC-SHA256 подпись initData от Telegram WebApp или MAX Bridge.
 */
export function verifyMessengerInitData(initData, botToken) {
  if (!initData || !botToken) return false;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return false;

    const authDate = Number(params.get("auth_date") || 0);
    if (!Number.isFinite(authDate) || authDate <= 0) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec - authDate > MAX_AUTH_AGE_SECONDS) return false;

    params.delete("hash");
    const pairs = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");

    const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
    const expectedHex = crypto.createHmac("sha256", secretKey).update(pairs).digest("hex");

    const actualBuf = Buffer.from(hash, "hex");
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

function authorizeServerKeyUsage(req) {
  if (!REQUIRE_MESSENGER_AUTH) return { ok: true };

  const platform = req.header("x-messenger-platform")?.trim();
  const initData = req.header("x-messenger-init-data")?.trim();
  if (!initData) {
    return {
      ok: false,
      message:
        "Для использования серверного AI-распознавания открой приложение внутри Telegram или MAX (или укажи свой Gemini API Key в настройках).",
    };
  }

  if (platform === "telegram" && TELEGRAM_BOT_TOKEN) {
    if (verifyMessengerInitData(initData, TELEGRAM_BOT_TOKEN)) return { ok: true };
  } else if (platform === "max" && MAX_BOT_TOKEN) {
    if (verifyMessengerInitData(initData, MAX_BOT_TOKEN)) return { ok: true };
  } else {
    // Если платформа не уточнена или задан только один токен — проверяем оба доступных
    if (
      (TELEGRAM_BOT_TOKEN && verifyMessengerInitData(initData, TELEGRAM_BOT_TOKEN)) ||
      (MAX_BOT_TOKEN && verifyMessengerInitData(initData, MAX_BOT_TOKEN))
    ) {
      return { ok: true };
    }
  }

  return {
    ok: false,
    message: "Недействительная или устаревшая подпись сессии Telegram/MAX.",
  };
}

const RECEIPT_SCHEMA = {
  type: "object",
  properties: {
    merchant: {
      type: "string",
      description: "Название магазина, кафе или бара, если видно на чеке.",
    },
    items: {
      type: "array",
      description: "Список товарных позиций и блюд из чека (без строк ИТОГО, НДС, СДАЧА, ОПЛАТА).",
      items: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Короткое понятное название позиции на языке чека.",
          },
          quantity: {
            type: "number",
            description: "Количество единиц или вес (если не указано — 1).",
          },
          unitPrice: {
            type: "number",
            description: "Цена за единицу в валюте чека.",
          },
          totalPrice: {
            type: "number",
            description: "Итоговая стоимость этой позиции с учётом количества и скидок.",
          },
        },
        required: ["name", "quantity", "unitPrice", "totalPrice"],
      },
    },
    receiptTotal: {
      type: "number",
      description: "Общая сумма чека (ИТОГО), если указана на чеке.",
    },
  },
  required: ["items"],
};

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    authRequired: REQUIRE_MESSENGER_AUTH,
    defaultModel: DEFAULT_MODEL,
  });
});

app.post("/api/parse-receipt", async (req, res) => {
  try {
    const limit = checkRateLimit(req.ip);
    if (!limit.allowed) {
      res.setHeader("Retry-After", String(limit.retryAfterSec));
      return res.status(429).json({
        error: "RATE_LIMIT_EXCEEDED",
        message: `Слишком много запросов. Попробуй снова через ${limit.retryAfterSec} сек.`,
      });
    }

    const headerKey = req.header("x-gemini-api-key")?.trim();
    if (!headerKey) {
      const auth = authorizeServerKeyUsage(req);
      if (!auth.ok) {
        return res.status(401).json({
          error: "MESSENGER_AUTH_REQUIRED",
          message: auth.message,
        });
      }
    }

    const apiKey = headerKey || process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      return res.status(400).json({
        error: "GEMINI_API_KEY_MISSING",
        message:
          "Ключ Gemini API не настроен на сервере. Добавь GEMINI_API_KEY в .env, введи ключ в настройках или используй локальный OCR.",
      });
    }

    const { imageBase64, mimeType, model } = req.body ?? {};
    if (!imageBase64 || typeof imageBase64 !== "string") {
      return res.status(400).json({
        error: "INVALID_IMAGE",
        message: "Не передано изображение чека.",
      });
    }

    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "");
    const safeMime =
      typeof mimeType === "string" && mimeType.startsWith("image/")
        ? mimeType
        : "image/jpeg";

    const selectedModel =
      typeof model === "string" && model.trim() ? model.trim() : DEFAULT_MODEL;

    const client = new GoogleGenAI({ apiKey });

    const prompt = [
      "Ты — точный парсер кассовых и ресторанных чеков (включая чеки на русском языке).",
      "Извлеки ВСЕ купленные товары/блюда/напитки в массив items.",
      "Правила:",
      "1) Не включай служебные строки: ИТОГО, ВСЕГО, К ОПЛАТЕ, НАЛИЧНЫМИ, БЕЗНАЛИЧНЫМИ, КАРТА, СДАЧА, НДС, ИНН, ФН, ФД, ФП, Кассир.",
      "2) Если на чеке указана скидка на конкретную позицию — укажи итоговую цену (totalPrice) уже после скидки.",
      "3) Если у позиции указано количество (например, '3 x 150.00 = 450.00' или '0.450 x 320 = 144.00'), передай quantity, unitPrice и totalPrice.",
      "4) Числа возвращай без пробелов и знаков валюты.",
    ].join("\n");

    const interaction = await client.interactions.create({
      model: selectedModel,
      store: false,
      input: [
        { type: "text", text: prompt },
        {
          type: "image",
          data: cleanBase64,
          mime_type: safeMime,
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: RECEIPT_SCHEMA,
      },
    });

    const rawOutput = interaction.output_text;
    if (!rawOutput) {
      return res.status(502).json({
        error: "EMPTY_MODEL_OUTPUT",
        message: "Модель не вернула распознанный текст.",
      });
    }

    const parsed = JSON.parse(rawOutput);
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((item) => {
            const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
            const totalPrice = Number(item.totalPrice) > 0 ? Number(item.totalPrice) : 0;
            const unitPrice =
              Number(item.unitPrice) > 0
                ? Number(item.unitPrice)
                : quantity > 0
                  ? Math.round((totalPrice / quantity) * 100) / 100
                  : totalPrice;
            return {
              name: String(item.name || "Позиция").trim(),
              quantity,
              unitPrice,
              totalPrice,
            };
          })
          .filter((item) => item.name && item.totalPrice > 0)
      : [];

    return res.json({
      merchant: parsed.merchant || null,
      receiptTotal: typeof parsed.receiptTotal === "number" ? parsed.receiptTotal : null,
      modelUsed: selectedModel,
      items,
    });
  } catch (err) {
    console.error("[parse-receipt] error:", err);
    const msg = err instanceof Error ? err.message : "Ошибка распознавания чека";
    return res.status(500).json({
      error: "GEMINI_PARSE_FAILED",
      message: msg,
    });
  }
});

if (process.env.NODE_ENV === "production") {
  app.use(express.static(distDir));
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  app.listen(PORT, () => {
    console.log(
      `Po-Chesnoku API listening on http://localhost:${PORT} (model: ${DEFAULT_MODEL}, authRequired: ${REQUIRE_MESSENGER_AUTH})`,
    );
  });
}
