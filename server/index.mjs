import "dotenv/config";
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

app.use(express.json({ limit: "15mb" }));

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
    defaultModel: DEFAULT_MODEL,
  });
});

app.post("/api/parse-receipt", async (req, res) => {
  try {
    const headerKey = req.header("x-gemini-api-key")?.trim();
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

app.listen(PORT, () => {
  console.log(`Po-Chesnoku API listening on http://localhost:${PORT} (model: ${DEFAULT_MODEL})`);
});
