import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  calculateSplit,
  calculateTransfers,
  createParticipants,
  formatSummaryMessage,
  parseReceiptDetailed,
  parseReceiptText,
} from "../src/lib/splitMath.ts";
import { verifyMessengerInitData } from "../server/index.mjs";

test("calculateSplit divides evenly and preserves exact total to kopecks", () => {
  const people = createParticipants(3, "Саша");
  const items = [
    {
      id: "1",
      name: "Пицца",
      quantity: 1,
      unitPrice: 100,
      totalPrice: 100,
      participantIds: ["p-1", "p-2", "p-3"],
    },
    {
      id: "2",
      name: "Салат",
      quantity: 1,
      unitPrice: 500,
      totalPrice: 500,
      participantIds: ["p-2"],
    },
    {
      id: "3",
      name: "Сет на двоих",
      quantity: 1,
      unitPrice: 300,
      totalPrice: 300,
      participantIds: ["p-1", "p-3"],
    },
  ];

  const res = calculateSplit(people, items, 10);
  assert.equal(res.receiptSubtotal, 900);
  assert.equal(res.tipTotal, 90);
  assert.equal(res.grandTotal, 990);

  const sumTotals = Math.round(
    res.summaries.reduce((acc, s) => acc + s.total, 0) * 100,
  );
  assert.equal(sumTotals, 99000);
  assert.equal(res.summaries[0].participant.name, "Саша");
});

test("parseReceiptText extracts Russian receipt lines and skips totals/metadata", () => {
  const raw = `
    ООО "ХМЕЛЬ И СОЛОД"
    ИНН 7701234567
    1. Пицца Пепперони 890.00
    Пиво Светлое 2 x 320,00 = 640,00
    Салат Цезарь 540 ₽
    ИТОГО 2070.00
    НАЛИЧНЫМИ 2100.00
    СДАЧА 30.00
  `;

  const detailed = parseReceiptDetailed(raw);
  assert.equal(detailed.items.length, 3);
  assert.equal(detailed.receiptTotal, 2070);
  assert.equal(detailed.items[0].name, "Пицца Пепперони");
  assert.equal(detailed.items[0].totalPrice, 890);
  assert.equal(detailed.items[1].name, "Пиво Светлое");
  assert.equal(detailed.items[1].quantity, 2);
  assert.equal(detailed.items[1].totalPrice, 640);
  assert.equal(detailed.items[2].name, "Салат Цезарь");
  assert.equal(detailed.items[2].totalPrice, 540);
});

test("parseReceiptDetailed handles 54-FZ OCR output and extracts multiline ИТОГО", () => {
  const realOcr = `
    ООО "РОМАШКА"
    101000, Россия, г. Москва, ул. Примерная, д. 1
    MHH: 7700000001
    1. ХЛЕБ БОРОДИНСКИЙ 400T шт
    2.0 x 54.50 = 109.00
    НДС 10%
    9.91
    2. МОЛОКО 3.2% 930МЛ шт
    1.0 х 89.90 = 89.90
    3. КОФЕ ЗЕРНО 1КГ шт
    1.0 х 1 249.00 = 1 249.00
    4. Доставка шт
    1.0 х 199.00 = 199.00
    ИТОГО:
    1 646.90
    № ФД: 42718
    Версия ФФД: 1.2
  `;
  const detailed = parseReceiptDetailed(realOcr);
  assert.equal(detailed.items.length, 4);
  assert.equal(detailed.receiptTotal, 1646.9);
  assert.equal(detailed.items[2].name, "КОФЕ ЗЕРНО 1КГ шт");
  assert.equal(detailed.items[2].unitPrice, 1249);
  assert.equal(detailed.items[2].totalPrice, 1249);
});

test("parseReceiptText handles English restaurant bill and stops at taxes/TOTAL", () => {
  const bill = `
    TABLE #7
    CARPACCIO 10.00
    SPARKLING DR. 6.00
    CREME BRULEE 6.00
    GST TAXSUBTOTAL 22.00
    GST TAX 1.54
    TOTAL 23.54
  `;
  const detailed = parseReceiptDetailed(bill);
  assert.equal(detailed.items.length, 3);
  assert.equal(detailed.receiptTotal, 23.54);
  assert.equal(parseReceiptText(bill).length, 3);
});

test("calculateTransfers and formatSummaryMessage compute payer transfers", () => {
  const people = createParticipants(3, "Аня");
  const items = [
    {
      id: "1",
      name: "Кофе",
      quantity: 1,
      unitPrice: 300,
      totalPrice: 300,
      participantIds: ["p-1", "p-2", "p-3"],
    },
  ];
  const res = calculateSplit(people, items, 0);
  const transfers = calculateTransfers(res.summaries, "p-1");
  assert.equal(transfers.length, 2);
  assert.equal(transfers[0].from.id, "p-2");
  assert.equal(transfers[0].to.id, "p-1");
  assert.equal(transfers[0].amount, 100);

  const text = formatSummaryMessage(res, 0, true, "p-1");
  assert.match(text, /По-чесноку/);
  assert.match(text, /Переводы \(оплатил: Аня\)/);
  assert.match(text, /Участник 2 → Аня: 100 ₽/);
});

test("verifyMessengerInitData validates Telegram/MAX HMAC-SHA256 signatures", () => {
  const botToken = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11";
  const authDate = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
    user: JSON.stringify({ id: 12345, first_name: "Alex" }),
  });

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secret).update(dataCheckString).digest("hex");
  params.set("hash", hash);

  assert.equal(verifyMessengerInitData(params.toString(), botToken), true);
  assert.equal(verifyMessengerInitData(params.toString(), "wrong-token"), false);

  params.set("auth_date", String(authDate - 48 * 3600));
  assert.equal(verifyMessengerInitData(params.toString(), botToken), false);
});
