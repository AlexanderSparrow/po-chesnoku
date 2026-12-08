import { useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  Scissors,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import type { Participant, ReceiptItem } from "../types";
import {
  DEMO_RECEIPT_ITEMS,
  DEMO_RECEIPT_TOTAL,
  formatMoney,
  getParticipantBadge,
  getParticipantLabel,
  parseReceiptDetailed,
  roundMoney,
} from "../lib/splitMath";
import {
  parseReceiptLocally,
  parseReceiptWithGemini,
  prepareReceiptImage,
  type OcrMode,
} from "../lib/receiptOcr";
import { triggerHaptic } from "../lib/messenger";

interface ReceiptStepProps {
  participants: Participant[];
  items: ReceiptItem[];
  tipPercent: number;
  expectedTotal: number | null;
  merchantName: string | null;
  ocrMode: OcrMode;
  geminiConfiguredOnServer: boolean;
  userApiKey: string;
  geminiModel: string;
  onSetItems: (items: ReceiptItem[]) => void;
  onSetTipPercent: (tip: number) => void;
  onSetReceiptMeta: (meta: { expectedTotal: number | null; merchantName: string | null }) => void;
  onGoSummary: () => void;
  onOpenSettings: () => void;
}

const TIP_OPTIONS = [0, 5, 10, 15];

export function ReceiptStep({
  participants,
  items,
  tipPercent,
  expectedTotal,
  merchantName,
  ocrMode,
  geminiConfiguredOnServer,
  userApiKey,
  geminiModel,
  onSetItems,
  onSetTipPercent,
  onSetReceiptMeta,
  onGoSummary,
  onOpenSettings,
}: ReceiptStepProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState<string>("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);

  // Режим вставки текста / ручного добавления
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");

  const allParticipantIds = participants.map((p) => p.id);
  const totalReceipt = items.reduce((acc, it) => acc + it.totalPrice, 0);
  const hasGeminiKey = geminiConfiguredOnServer || Boolean(userApiKey.trim());

  const makeItemsFromDraft = (
    drafts: Array<{ name: string; quantity: number; unitPrice: number; totalPrice: number }>,
  ): ReceiptItem[] =>
    drafts.map((d, idx) => ({
      id: `item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: d.name,
      quantity: d.quantity,
      unitPrice: d.unitPrice,
      totalPrice: d.totalPrice,
      participantIds: [...allParticipantIds],
      pendingTargetCount: null,
    }));

  const runScanOnSource = async (source: File | string, rotateDeg = 0) => {
    setScanError(null);
    setIsScanning(true);
    setScanStatus(rotateDeg ? "Поворачиваем фото…" : "Сжимаем фото чека…");

    try {
      const { base64, mimeType, previewUrl } = await prepareReceiptImage(source, rotateDeg);
      setReceiptPreview(previewUrl);

      const shouldTryGemini =
        ocrMode === "gemini" || (ocrMode === "auto" && hasGeminiKey);

      if (shouldTryGemini) {
        setScanStatus(`Распознаём через Gemini (${geminiModel})…`);
        try {
          const res = await parseReceiptWithGemini({
            base64,
            mimeType,
            apiKey: userApiKey,
            model: geminiModel,
          });
          if (res.items.length === 0) {
            throw new Error("Не удалось найти товарные строки на чеке");
          }
          onSetReceiptMeta({
            merchantName: res.merchant ?? null,
            expectedTotal: res.receiptTotal ?? null,
          });
          onSetItems(makeItemsFromDraft(res.items));
          triggerHaptic("medium");
          return;
        } catch (err) {
          if (ocrMode === "gemini") {
            throw err;
          }
          setScanStatus("Gemini недоступен, переключаемся на локальный OCR…");
        }
      }

      setScanStatus("Локальное распознавание (рус/eng)…");
      const localRes = await parseReceiptLocally(previewUrl, (pct) => {
        setScanStatus(`Локальный OCR: ${pct}%`);
      });

      if (localRes.items.length === 0) {
        throw new Error(
          "Локальный OCR не смог чётко выделить позиции. Попробуй повернуть фото на 90°, вставь текст чека или включи Gemini AI в настройках.",
        );
      }
      onSetReceiptMeta({
        merchantName: null,
        expectedTotal: localRes.receiptTotal ?? null,
      });
      onSetItems(makeItemsFromDraft(localRes.items));
      triggerHaptic("medium");
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Ошибка распознавания чека");
    } finally {
      setIsScanning(false);
      setScanStatus("");
    }
  };

  const handleFilePicked = (file: File) => runScanOnSource(file, 0);

  const handleRotatePreview = () => {
    if (!receiptPreview || isScanning) return;
    triggerHaptic("light");
    void runScanOnSource(receiptPreview, 90);
  };

  const loadDemoReceipt = () => {
    triggerHaptic("light");
    setScanError(null);
    onSetReceiptMeta({
      merchantName: "Бар «Хмель и Солод» (демо)",
      expectedTotal: DEMO_RECEIPT_TOTAL,
    });
    onSetItems(makeItemsFromDraft(DEMO_RECEIPT_ITEMS));
  };

  const handleParsePasted = () => {
    const parsed = parseReceiptDetailed(pasteText);
    if (parsed.items.length === 0) {
      setScanError("В тексте не найдено строк формата «Название 350.00».");
      return;
    }
    setScanError(null);
    if (parsed.receiptTotal !== null && items.length === 0) {
      onSetReceiptMeta({ merchantName, expectedTotal: parsed.receiptTotal });
    }
    onSetItems([...items, ...makeItemsFromDraft(parsed.items)]);
    setPasteText("");
    setShowPasteBox(false);
    triggerHaptic("medium");
  };

  const handleAddManual = () => {
    const cleanName = newName.trim() || "Позиция";
    const price = Number.parseFloat(newPrice.replace(",", "."));
    if (!Number.isFinite(price) || price <= 0) return;

    const added: ReceiptItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      quantity: 1,
      unitPrice: roundMoney(price),
      totalPrice: roundMoney(price),
      participantIds: [...allParticipantIds],
      pendingTargetCount: null,
    };
    onSetItems([...items, added]);
    setNewName("");
    setNewPrice("");
    setShowAddForm(false);
    triggerHaptic("light");
  };

  const updateItem = (id: string, patch: Partial<ReceiptItem>) => {
    onSetItems(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const removeItem = (id: string) => {
    triggerHaptic("light");
    onSetItems(items.filter((it) => it.id !== id));
    if (expandedId === id) setExpandedId(null);
  };

  const splitItemByUnits = (item: ReceiptItem) => {
    const qty = Math.round(item.quantity);
    if (qty <= 1 || qty > 15) return;
    triggerHaptic("medium");
    const singlePrice = roundMoney(item.totalPrice / qty);
    const expanded: ReceiptItem[] = Array.from({ length: qty }, (_, idx) => ({
      id: `${item.id}-u${idx + 1}`,
      name: `${item.name} (${idx + 1}/${qty})`,
      quantity: 1,
      unitPrice: singlePrice,
      totalPrice:
        idx === qty - 1
          ? roundMoney(item.totalPrice - singlePrice * (qty - 1))
          : singlePrice,
      participantIds: [...item.participantIds],
      pendingTargetCount: null,
    }));
    const idx = items.findIndex((x) => x.id === item.id);
    const next = [...items];
    next.splice(idx, 1, ...expanded);
    onSetItems(next);
    setEditingId(null);
  };

  /**
   * Пользователь выбирает количество человек ("Все (N)", "2", "1"...)
   */
  const handleSelectSplitCount = (item: ReceiptItem, targetCount: number) => {
    triggerHaptic("light");
    if (targetCount >= participants.length) {
      updateItem(item.id, {
        participantIds: [...allParticipantIds],
        pendingTargetCount: null,
      });
      setExpandedId(null);
      return;
    }

    // Если уже выбрано ровно столько участников, оставляем их; иначе сбрасываем для быстрого клика 1..targetCount
    const keepExisting =
      item.participantIds.length === targetCount ? item.participantIds : [];
    updateItem(item.id, {
      participantIds: keepExisting,
      pendingTargetCount: targetCount,
    });
  };

  /**
   * Пользователь тапает по конкретному участнику ("1-й", "2-й", "3-й")
   */
  const handleToggleParticipant = (item: ReceiptItem, participantId: string) => {
    triggerHaptic("light");
    const target = item.pendingTargetCount ?? null;

    if (target && target < participants.length) {
      const exists = item.participantIds.includes(participantId);
      let nextIds: string[];
      if (exists) {
        nextIds = item.participantIds.filter((id) => id !== participantId);
      } else {
        // Если уже было выбрано >= target (например, при переключении), заменяем с чистого листа или добавляем до target
        nextIds =
          item.participantIds.length >= target
            ? [participantId]
            : [...item.participantIds, participantId];
      }

      if (nextIds.length === target) {
        updateItem(item.id, {
          participantIds: nextIds,
          pendingTargetCount: null,
        });
        setExpandedId(null);
      } else {
        updateItem(item.id, {
          participantIds: nextIds,
          pendingTargetCount: target,
        });
      }
      return;
    }

    // Обычный свободный тоггл участников
    const exists = item.participantIds.includes(participantId);
    const nextIds = exists
      ? item.participantIds.filter((id) => id !== participantId)
      : [...item.participantIds, participantId];

    // Не позволяем оставить 0 участников без явного режима выбора
    if (nextIds.length === 0) return;
    updateItem(item.id, { participantIds: nextIds, pendingTargetCount: null });
  };

  // Быстрые кнопки количества человек: для <= 5 показываем все [N, N-1 ... 1], иначе [N, 3, 2, 1]
  const countButtons =
    participants.length <= 5
      ? Array.from({ length: participants.length }, (_, idx) => participants.length - idx)
      : [participants.length, 3, 2, 1];

  return (
    <div className="space-y-4 pb-24 animate-fade-up">
      {/* Блок сканирования чека */}
      <section className="rounded-2xl bg-[var(--bg-card)] p-4 shadow-xs border border-[var(--border-subtle)]">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFilePicked(f);
            e.target.value = "";
          }}
        />

        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>
              {hasGeminiKey && ocrMode !== "local"
                ? `ИИ-распознавание (${geminiModel})`
                : "Локальный OCR (бесплатно)"}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
          >
            Настроить OCR
          </button>
        </div>

        <button
          type="button"
          disabled={isScanning}
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[var(--accent)] px-4 py-3.5 text-sm font-semibold text-white shadow-xs transition active:scale-[0.99] disabled:opacity-70 cursor-pointer"
        >
          {isScanning ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{scanStatus || "Распознаём чек…"}</span>
            </>
          ) : (
            <>
              <Camera className="h-4 w-4" />
              <span>Сфотографировать или выбрать чек</span>
            </>
          )}
        </button>

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={loadDemoReceipt}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2 text-xs font-medium transition hover:opacity-85 cursor-pointer"
          >
            <Wand2 className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Демо-чек</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowPasteBox((v) => !v);
              setShowAddForm(false);
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2 text-xs font-medium transition hover:opacity-85 cursor-pointer"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span>Текст чека</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setShowPasteBox(false);
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2 text-xs font-medium transition hover:opacity-85 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Позиция</span>
          </button>
        </div>

        {receiptPreview && (
          <div className="mt-3 flex items-center gap-3 rounded-xl bg-[var(--bg-app)] p-2 border border-[var(--border-subtle)]">
            <img
              src={receiptPreview}
              alt="Превью чека"
              className="h-12 w-12 rounded-lg object-cover shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">
                {merchantName || "Загруженный чек"}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Нажми на любую позицию ниже, чтобы разделить
              </p>
            </div>
            <button
              type="button"
              disabled={isScanning}
              onClick={handleRotatePreview}
              title="Повернуть чек на 90° и распознать заново"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] font-semibold hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
            >
              <RotateCw className="h-3 w-3" />
              <span>90°</span>
            </button>
          </div>
        )}

        {scanError && (
          <div className="mt-3 rounded-xl bg-red-500/10 px-3 py-2.5 text-xs text-red-600 dark:text-red-400">
            {scanError}
          </div>
        )}

        {showPasteBox && (
          <div className="mt-3 space-y-2 rounded-xl bg-[var(--bg-app)] p-3 border border-[var(--border-subtle)]">
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"Вставь строки из чека ОФД или заметки:\nПицца Пепперони 890\nПиво 2 x 320 = 640"}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 text-xs outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={handleParsePasted}
              className="w-full rounded-lg bg-[var(--accent)] py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Разобрать строки
            </button>
          </div>
        )}

        {showAddForm && (
          <div className="mt-3 flex gap-2 rounded-xl bg-[var(--bg-app)] p-3 border border-[var(--border-subtle)]">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Название"
              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs outline-none focus:border-[var(--accent)]"
            />
            <input
              type="number"
              inputMode="decimal"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              placeholder="Сумма ₽"
              className="w-24 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs tabular-nums outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={handleAddManual}
              className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Ок
            </button>
          </div>
        )}
      </section>

      {/* Список позиций чека */}
      {items.length > 0 ? (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Позиции ({items.length}) — тапни, чтобы поделить
            </h3>
            <span className="text-xs font-semibold tabular-nums">
              {formatMoney(totalReceipt)}
            </span>
          </div>

          {expectedTotal !== null && expectedTotal > 0 && (
            <div
              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                Math.abs(totalReceipt - expectedTotal) < 0.02
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
              }`}
            >
              {Math.abs(totalReceipt - expectedTotal) < 0.02 ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Сходится с итогом чека ({formatMoney(expectedTotal)})</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    Сумма позиций ({formatMoney(totalReceipt)}) отличается от итога чека (
                    {formatMoney(expectedTotal)}) на{" "}
                    {formatMoney(Math.abs(expectedTotal - totalReceipt))}
                  </span>
                </>
              )}
            </div>
          )}

          {items.map((item) => {
            const isExpanded = expandedId === item.id;
            const isEditing = editingId === item.id;
            const assignedParticipants = participants.filter((p) =>
              item.participantIds.includes(p.id),
            );
            const isAll = assignedParticipants.length === participants.length;
            const needMore =
              item.pendingTargetCount &&
              item.participantIds.length < item.pendingTargetCount
                ? item.pendingTargetCount - item.participantIds.length
                : 0;

            const perPerson =
              assignedParticipants.length > 0
                ? item.totalPrice / assignedParticipants.length
                : item.totalPrice;

            return (
              <div
                key={item.id}
                className={`rounded-2xl bg-[var(--bg-card)] border transition ${
                  isExpanded
                    ? "border-[var(--accent)] shadow-sm"
                    : "border-[var(--border-subtle)] shadow-xs"
                }`}
              >
                {/* Заголовок карточки позиции (тап раскрывает делёжку) */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    triggerHaptic("light");
                    setExpandedId(isExpanded ? null : item.id);
                    if (isExpanded) setEditingId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setExpandedId(isExpanded ? null : item.id);
                    }
                  }}
                  className="flex items-start justify-between gap-3 p-3.5 cursor-pointer select-none"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold leading-snug break-words">
                        {item.name}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {needMore > 0 ? (
                        <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          Выбери ещё {needMore} чел.
                        </span>
                      ) : isAll ? (
                        <span className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                          На всех ({participants.length}) · по {formatMoney(perPerson)}
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1">
                          {assignedParticipants.map((p) => (
                            <span
                              key={p.id}
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                              style={{ backgroundColor: p.color }}
                            >
                              {getParticipantLabel(p, true)}
                            </span>
                          ))}
                          <span className="text-[11px] text-[var(--text-muted)] tabular-nums ml-0.5">
                            {assignedParticipants.length > 1
                              ? `по ${formatMoney(perPerson)}`
                              : "целиком"}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold tabular-nums">
                      {formatMoney(item.totalPrice)}
                    </div>
                    {item.quantity > 1 && (
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {item.quantity} × {formatMoney(item.unitPrice)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Раскрывающаяся панель делёжки по тапу */}
                {isExpanded && (
                  <div className="border-t border-[var(--border-subtle)] px-3.5 py-3 space-y-3 bg-[var(--bg-app)]/50 rounded-b-2xl">
                    <div>
                      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        На сколько человек делим?
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {countButtons.map((n) => {
                          const isAllBtn = n === participants.length;
                          const isActive =
                            item.pendingTargetCount === n ||
                            (!item.pendingTargetCount &&
                              item.participantIds.length === n);
                          return (
                            <button
                              key={n}
                              type="button"
                              onClick={() => handleSelectSplitCount(item, n)}
                              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                                isActive
                                  ? "bg-[var(--accent)] text-white"
                                  : "bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] hover:border-[var(--accent)]"
                              }`}
                            >
                              {isAllBtn ? `Все (${n})` : `На ${n}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Кто конкретно (появляется и для точного выбора 1/2/..., и для ручного переключения) */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                          {item.pendingTargetCount
                            ? `Кто именно? (выбери ${item.pendingTargetCount})`
                            : "Кто платит:"}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {participants.map((p) => {
                          const selected = item.participantIds.includes(p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleToggleParticipant(item, p.id)}
                              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition active:scale-95 cursor-pointer ${
                                selected
                                  ? "text-white shadow-2xs"
                                  : "bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)]"
                              }`}
                              style={selected ? { backgroundColor: p.color } : undefined}
                            >
                              <span
                                className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                                  selected
                                    ? "bg-white/25 text-white"
                                    : "text-white"
                                }`}
                                style={!selected ? { backgroundColor: p.color } : undefined}
                              >
                                {selected ? <Check className="h-2.5 w-2.5" /> : getParticipantBadge(p)}
                              </span>
                              <span>{getParticipantLabel(p, true)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Дополнительные действия с позицией */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(isEditing ? null : item.id)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-card)] cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Править</span>
                        </button>
                        {Math.round(item.quantity) > 1 && Math.round(item.quantity) <= 15 && (
                          <button
                            type="button"
                            onClick={() => splitItemByUnits(item)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-card)] cursor-pointer"
                          >
                            <Scissors className="h-3 w-3" />
                            <span>Разбить по 1 шт ({Math.round(item.quantity)})</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-red-500 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Удалить</span>
                      </button>
                    </div>

                    {isEditing && (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => updateItem(item.id, { name: e.target.value })}
                          className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
                        />
                        <input
                          type="number"
                          inputMode="decimal"
                          value={item.totalPrice}
                          onChange={(e) => {
                            const val = Number.parseFloat(e.target.value);
                            if (Number.isFinite(val) && val >= 0) {
                              updateItem(item.id, {
                                totalPrice: roundMoney(val),
                                unitPrice: roundMoney(val / Math.max(1, item.quantity)),
                              });
                            }
                          }}
                          className="w-24 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs tabular-nums outline-none focus:border-[var(--accent)]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Чаевые */}
          <div className="rounded-2xl bg-[var(--bg-card)] p-3.5 border border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[var(--text-muted)]">Чаевые сверху</span>
            <div className="flex gap-1.5">
              {TIP_OPTIONS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    onSetTipPercent(pct);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition cursor-pointer ${
                    tipPercent === pct
                      ? "bg-[var(--accent)] text-white"
                      : "bg-[var(--bg-subtle)] text-[var(--text-main)]"
                  }`}
                >
                  {pct === 0 ? "Нет" : `+${pct}%`}
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
          Загрузи фото чека, нажми «Демо-чек» или добавь позиции вручную — затем тапай по каждой позиции, чтобы выбрать, кто за неё скидывается.
        </div>
      )}

      {/* Нижняя панель итога */}
      {items.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border-subtle)] bg-[var(--bg-card)]/95 backdrop-blur-md px-4 py-3 pb-[calc(0.75rem+var(--safe-bottom))]">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Итого к разделу</div>
              <div className="text-base font-bold tabular-nums">
                {formatMoney(roundMoney(totalReceipt * (1 + tipPercent / 100)))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic("medium");
                onGoSummary();
              }}
              className="rounded-xl bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white shadow-sm transition active:scale-[0.98] cursor-pointer"
            >
              Посчитать по-чесноку
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
