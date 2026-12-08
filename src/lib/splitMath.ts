import type {
  Participant,
  ParticipantSummary,
  ReceiptItem,
  SettlementTransfer,
  SplitCalculationResult,
} from "../types";

export const PARTICIPANT_COLORS = [
  "#e85d2a", // хурма / терракота
  "#2563eb", // кобальт
  "#059669", // изумруд
  "#9333ea", // аметист
  "#d97706", // янтарь
  "#db2777", // малина
  "#0891b2", // бирюза
  "#4f46e5", // индиго
  "#65a30d", // лайм
  "#dc2626", // кармин
  "#0d9488", // тил
  "#7c3aed", // фиолет
];

export function createParticipants(count: number, firstUserName?: string): Participant[] {
  const safeCount = Math.max(2, Math.min(12, count));
  return Array.from({ length: safeCount }, (_, i) => ({
    id: `p-${i + 1}`,
    index: i + 1,
    name: i === 0 && firstUserName ? firstUserName : "",
    color: PARTICIPANT_COLORS[i % PARTICIPANT_COLORS.length],
  }));
}

export function getParticipantLabel(p: Participant, short = false): string {
  const trimmed = p.name.trim();
  if (trimmed) return trimmed;
  return short ? `${p.index}-й` : `Участник ${p.index}`;
}

export function getParticipantBadge(p: Participant): string {
  const trimmed = p.name.trim();
  if (!trimmed) return String(p.index);
  return trimmed.slice(0, 2).toUpperCase();
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(value: number): string {
  const rounded = roundMoney(value);
  const hasKopecks = Math.abs(rounded - Math.round(rounded)) > 0.001;
  return `${rounded.toLocaleString("ru-RU", {
    minimumFractionDigits: hasKopecks ? 2 : 0,
    maximumFractionDigits: 2,
  })} ₽`;
}

/**
 * Делит сумму в копейках между N участниками так, чтобы сумма долей
 * строго совпадала с исходной суммой до копейки.
 */
function splitCentsExactly(totalCents: number, count: number, offsetSeed: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_, idx) => {
    const shifted = (idx + offsetSeed) % count;
    return base + (shifted < remainder ? 1 : 0);
  });
}

export function calculateSplit(
  participants: Participant[],
  items: ReceiptItem[],
  tipPercent = 0,
): SplitCalculationResult {
  const validIds = new Set(participants.map((p) => p.id));
  const map = new Map<string, ParticipantSummary>();

  for (const p of participants) {
    map.set(p.id, {
      participant: p,
      subtotal: 0,
      tipAmount: 0,
      total: 0,
      items: [],
    });
  }

  let receiptSubtotalCents = 0;

  items.forEach((item, itemIdx) => {
    const assigned = item.participantIds.filter((id) => validIds.has(id));
    const effectiveIds = assigned.length > 0 ? assigned : participants.map((p) => p.id);
    const totalCents = Math.max(0, Math.round(item.totalPrice * 100));
    receiptSubtotalCents += totalCents;

    const shares = splitCentsExactly(totalCents, effectiveIds.length, itemIdx % effectiveIds.length);
    const ratioLabel =
      effectiveIds.length === participants.length
        ? `на всех (${effectiveIds.length})`
        : effectiveIds.length === 1
          ? "целиком"
          : `1/${effectiveIds.length}`;

    effectiveIds.forEach((pid, idx) => {
      const entry = map.get(pid);
      if (!entry) return;
      const share = shares[idx] / 100;
      entry.subtotal = roundMoney(entry.subtotal + share);
      entry.items.push({
        itemId: item.id,
        name: item.name,
        shareAmount: share,
        shareRatioLabel: ratioLabel,
      });
    });
  });

  const receiptSubtotal = receiptSubtotalCents / 100;
  const tipTotalCents =
    tipPercent > 0 ? Math.round((receiptSubtotalCents * tipPercent) / 100) : 0;

  // Распределяем чаевые пропорционально доле каждого участника, с точностью до копейки
  const summaries = participants.map((p) => map.get(p.id)!);
  if (tipTotalCents > 0 && receiptSubtotalCents > 0) {
    let distributedTipCents = 0;
    const rawTips = summaries.map((s) => {
      const subCents = Math.round(s.subtotal * 100);
      const exact = (tipTotalCents * subCents) / receiptSubtotalCents;
      const floored = Math.floor(exact);
      distributedTipCents += floored;
      return { summary: s, floored, frac: exact - floored };
    });
    const leftover = tipTotalCents - distributedTipCents;
    const byFrac = [...rawTips].sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < leftover; i++) {
      if (byFrac[i]) byFrac[i].floored += 1;
    }
    for (const row of rawTips) {
      row.summary.tipAmount = row.floored / 100;
    }
  }

  for (const s of summaries) {
    s.total = roundMoney(s.subtotal + s.tipAmount);
  }

  const tipTotal = tipTotalCents / 100;
  const grandTotal = roundMoney(receiptSubtotal + tipTotal);

  return {
    summaries,
    receiptSubtotal,
    tipTotal,
    grandTotal,
  };
}

const IGNORED_LINE_RE =
  /^(?:итого|подытог|всего|к\s+оплате|сумма|cymma|скидка|ндс|hac|наличн\S*|безнал\S*|карта|банковской\s+картой|электронн\S*|сдача|оплата|чек|касс\S*|кассир|официант|стол|гост\S*|смена|инн|мнн|ккт|фн|фд|фп|ффд|версия\s+ффд|рн\s+ккт|приход|офд|сайт|спасибо|дата|время|тел\.?|адрес|qr|ооо|ип|ао|товар|услуга|полный\s+расч[её]т|эл\.\s*адрес|subtotal|total|tax|gst|vat|liquor\s+tax|service\s+charge|gratuity|tip|balance|amount\s+due|cash|change|card|thank\s+you)(?:\s|$|:|\.)/i;

const FOOTER_START_RE =
  /^(?:итого|к\s+оплате|всего\s+к\s+оплате|total|subtotal|gst\s+taxsubtotal|amount\s+due)(?:\s|$|:)/i;

const TAX_OR_SUBTOTAL_CONTAINS_RE =
  /\b(?:taxsubtotal|subtotal|gst\s+tax|liquor\s+tax|sales\s+tax|vat)\b/i;

const ADDRESS_OR_META_RE =
  /(?:^\d{6}[,\s]|(?:^|[\s,])(?:ул\.|пр\.|пер\.|бул\.|д\.|корп\.|стр\.|кв\.|оф\.)\s*\d|^(?:№|n|#)\s*(?:фд|фн|фп|ккт|чек)\b|\b(?:инн|фн|фд|фп|ккт)\s*[:#№]?\s*\d{4,}|\bwww\.|@)/i;

const MONEY_RE_STR = String.raw`(?:\d{1,3}(?:[ \u00A0]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
const QTY_PRICE_LINE_RE = new RegExp(
  String.raw`^(.+?)\s+(\d+(?:[.,]\d+)?)\s*[xх*×]\s*(${MONEY_RE_STR})\s*(?:=\s*(${MONEY_RE_STR}))?\s*(?:₽|руб\.?|р\.?)?$`,
  "i",
);
const NEXT_QTY_LINE_RE = new RegExp(
  String.raw`^(\d+(?:[.,]\d+)?)\s*(?:шт\.?|кг|л|г|мл)?\s*[xх*×]\s*(${MONEY_RE_STR})\s*(?:=?\s*(${MONEY_RE_STR}))?\s*(?:₽|руб\.?|р\.?)?$`,
  "i",
);
const SIMPLE_ITEM_LINE_RE = new RegExp(
  String.raw`^(.+?)\s+(${MONEY_RE_STR})\s*(?:₽|руб\.?|р\.?)?$`,
  "i",
);

export interface ParsedReceiptDraftItem {
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ParsedReceiptDetails {
  items: ParsedReceiptDraftItem[];
  receiptTotal: number | null;
}

const RECEIPT_TOTAL_LINE_RE = new RegExp(
  String.raw`^(?:итого|всего\s+к\s+оплате|к\s+оплате|total|grand\s+total)(?:\s*[:=]\s*|\s+)(?:=\s*)?(${MONEY_RE_STR})\s*(?:₽|руб\.?|р\.?|eur|usd|\$)?$`,
  "i",
);

const RECEIPT_TOTAL_HEADER_RE = /^(?:итого|всего\s+к\s+оплате|к\s+оплате|total|grand\s+total)\s*:?$/i;

const STANDALONE_MONEY_RE = new RegExp(
  String.raw`^=?\s*(${MONEY_RE_STR})\s*(?:₽|руб\.?|р\.?)?$`,
  "i",
);

/**
 * Извлекает позиции и итоговую сумму из текста чека (OCR или копипаст ОФД).
 */
export function parseReceiptDetailed(rawText: string): ParsedReceiptDetails {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 2);

  const results: ParsedReceiptDraftItem[] = [];
  let receiptTotal: number | null = null;
  let inFooter = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Ищем сумму ИТОГО / TOTAL (на той же строке или на следующей)
    if (receiptTotal === null) {
      const sameLineTotal = line.match(RECEIPT_TOTAL_LINE_RE);
      if (sameLineTotal) {
        const val = parseNum(sameLineTotal[1]);
        if (val > 0 && val < 5_000_000) receiptTotal = val;
      } else if (RECEIPT_TOTAL_HEADER_RE.test(line) && lines[i + 1]) {
        const nextMoney = lines[i + 1].match(STANDALONE_MONEY_RE);
        if (nextMoney) {
          const val = parseNum(nextMoney[1]);
          if (val > 0 && val < 5_000_000) receiptTotal = val;
        }
      }
    }

    // После "ИТОГО" / "TOTAL" в кассовых чеках идут только оплаты/налоги/ФН/ФД
    if (FOOTER_START_RE.test(line)) {
      inFooter = true;
      continue;
    }
    if (inFooter) continue;
    if (
      IGNORED_LINE_RE.test(line) ||
      ADDRESS_OR_META_RE.test(line) ||
      TAX_OR_SUBTOTAL_CONTAINS_RE.test(line)
    ) {
      continue;
    }

    // Паттерн 1: "Название 2 x 1 249.00 = 2 498.00"
    const qtyPriceMatch = line.match(QTY_PRICE_LINE_RE);
    if (qtyPriceMatch) {
      const name = cleanItemName(qtyPriceMatch[1]);
      const qty = parseNum(qtyPriceMatch[2]);
      const unit = parseNum(qtyPriceMatch[3]);
      const total = qtyPriceMatch[4] ? parseNum(qtyPriceMatch[4]) : roundMoney(qty * unit);
      if (isValidItemName(name) && total > 0 && total < 500_000) {
        results.push({
          name,
          quantity: qty > 0 ? qty : 1,
          unitPrice: unit > 0 ? unit : total,
          totalPrice: total,
        });
        continue;
      }
    }

    // Паттерн 2: название на текущей строке, а "2 x 150 = 300" на следующей (частый формат 54-ФЗ)
    const nextLine = lines[i + 1];
    if (nextLine) {
      const nextQtyMatch = nextLine.match(NEXT_QTY_LINE_RE);
      if (nextQtyMatch) {
        const name = cleanItemName(line);
        const qty = parseNum(nextQtyMatch[1]);
        const unit = parseNum(nextQtyMatch[2]);
        const total = nextQtyMatch[3] ? parseNum(nextQtyMatch[3]) : roundMoney(qty * unit);
        if (isValidItemName(name) && total > 0 && total < 500_000) {
          results.push({
            name,
            quantity: qty > 0 ? qty : 1,
            unitPrice: unit > 0 ? unit : total,
            totalPrice: total,
          });
          i += 1;
          continue;
        }
      }
    }

    // Паттерн 3: "Название ... 450.00" или "Название 450₽"
    const simpleMatch = line.match(SIMPLE_ITEM_LINE_RE);
    if (simpleMatch) {
      const name = cleanItemName(simpleMatch[1]);
      const total = parseNum(simpleMatch[2]);
      // Отсекаем строки вроде "д. 1" или "Смена 286 Чек 69", где нет явной цены с копейками/валютой и мало контекста
      const hasDecimalOrCurrency = /[.,]\d{2}|₽|руб/i.test(line);
      if (
        isValidItemName(name) &&
        !IGNORED_LINE_RE.test(name) &&
        !ADDRESS_OR_META_RE.test(name) &&
        total > 0 &&
        total < 500_000 &&
        (hasDecimalOrCurrency || results.length > 0)
      ) {
        results.push({
          name,
          quantity: 1,
          unitPrice: total,
          totalPrice: total,
        });
      }
    }
  }

  return { items: results, receiptTotal };
}

export function parseReceiptText(rawText: string): ParsedReceiptDraftItem[] {
  return parseReceiptDetailed(rawText).items;
}

export function calculateTransfers(
  summaries: ParticipantSummary[],
  payerId: string | null,
): SettlementTransfer[] {
  if (!payerId) return [];
  const payer = summaries.find((s) => s.participant.id === payerId)?.participant;
  if (!payer) return [];

  return summaries
    .filter((s) => s.participant.id !== payer.id && s.total > 0)
    .map((s) => ({
      from: s.participant,
      to: payer,
      amount: s.total,
    }));
}

function isValidItemName(name: string): boolean {
  // Название обязано содержать хотя бы две буквы (отсекает голые суммы вида "1 646.90")
  return /[a-zа-яё]{2,}/i.test(name) && !IGNORED_LINE_RE.test(name);
}

function parseNum(raw: string): number {
  const normalized = raw.replace(/[\s\u00A0]/g, "").replace(",", ".");
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? roundMoney(n) : 0;
}

function cleanItemName(raw: string): string {
  return raw
    .replace(/^\d+[.)]\s*/, "")
    .replace(/[.=*_—–-]+$/, "")
    .trim();
}

export function formatSummaryMessage(
  result: SplitCalculationResult,
  tipPercent: number,
  includeDetails = true,
  payerId: string | null = null,
): string {
  const lines: string[] = [
    "🧾 Расчёт чека «По-чесноку»",
    `Всего по чеку: ${formatMoney(result.grandTotal)}${
      tipPercent > 0 ? ` (включая чаевые ${tipPercent}%)` : ""
    }`,
    "",
  ];

  const transfers = calculateTransfers(result.summaries, payerId);
  if (transfers.length > 0) {
    const payerName = getParticipantLabel(transfers[0].to);
    lines.push(`💸 Переводы (оплатил: ${payerName}):`);
    for (const tr of transfers) {
      lines.push(`• ${getParticipantLabel(tr.from)} → ${payerName}: ${formatMoney(tr.amount)}`);
    }
    lines.push("");
  }

  for (const s of result.summaries) {
    const label = getParticipantLabel(s.participant);
    lines.push(`• ${label}: ${formatMoney(s.total)}`);
    if (includeDetails && s.items.length > 0) {
      for (const item of s.items) {
        lines.push(`   — ${item.name} (${item.shareRatioLabel}): ${formatMoney(item.shareAmount)}`);
      }
      if (s.tipAmount > 0) {
        lines.push(`   — чаевые: ${formatMoney(s.tipAmount)}`);
      }
    }
  }

  return lines.join("\n");
}

export const DEMO_RECEIPT_TOTAL = 4660;

export const DEMO_RECEIPT_ITEMS: ParsedReceiptDraftItem[] = [
  { name: "Пицца Пепперони 35см", quantity: 1, unitPrice: 890, totalPrice: 890 },
  { name: "Пиво разливное Светлое 0.5", quantity: 4, unitPrice: 320, totalPrice: 1280 },
  { name: "Сет закусок к пиву", quantity: 1, unitPrice: 1150, totalPrice: 1150 },
  { name: "Салат Цезарь с курицей", quantity: 1, unitPrice: 540, totalPrice: 540 },
  { name: "Картофель фри с соусом", quantity: 2, unitPrice: 245, totalPrice: 490 },
  { name: "Лимонад Маракуйя 0.4", quantity: 1, unitPrice: 310, totalPrice: 310 },
];
