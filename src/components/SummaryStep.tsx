import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  RotateCcw,
  Send,
} from "lucide-react";
import type { SplitCalculationResult } from "../types";
import {
  calculateTransfers,
  formatMoney,
  formatSummaryMessage,
  getParticipantBadge,
  getParticipantLabel,
} from "../lib/splitMath";
import { shareSummaryText, triggerHaptic } from "../lib/messenger";

interface SummaryStepProps {
  result: SplitCalculationResult;
  tipPercent: number;
  paidById: string | null;
  onSelectPayer: (id: string | null) => void;
  onEditReceipt: () => void;
  onResetAll: () => void;
}

export function SummaryStep({
  result,
  tipPercent,
  paidById,
  onSelectPayer,
  onEditReceipt,
  onResetAll,
}: SummaryStepProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const transfers = calculateTransfers(result.summaries, paidById);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopy = async () => {
    triggerHaptic("medium");
    const text = formatSummaryMessage(result, tipPercent, true, paidById);
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback("Скопировано в буфер!");
      setTimeout(() => setCopyFeedback(null), 2200);
    } catch {
      setCopyFeedback("Не удалось скопировать");
      setTimeout(() => setCopyFeedback(null), 2200);
    }
  };

  const handleShare = async () => {
    triggerHaptic("medium");
    const text = formatSummaryMessage(result, tipPercent, true, paidById);
    const status = await shareSummaryText(text);
    if (status === "copied") {
      setCopyFeedback("Текст скопирован — вставь в чат!");
      setTimeout(() => setCopyFeedback(null), 2400);
    }
  };

  return (
    <div className="space-y-4 pb-8 animate-fade-up">
      {/* Общая карточка */}
      <section className="rounded-2xl bg-[var(--bg-card)] p-5 shadow-xs border border-[var(--border-subtle)] flex items-center justify-between">
        <div>
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Общий счёт{tipPercent > 0 ? ` (включая чаевые ${tipPercent}%)` : ""}
          </div>
          <div className="mt-0.5 text-2xl font-extrabold tabular-nums">
            {formatMoney(result.grandTotal)}
          </div>
        </div>
        <button
          type="button"
          onClick={onEditReceipt}
          className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs font-semibold hover:opacity-85 cursor-pointer"
        >
          Изменить чек
        </button>
      </section>

      {/* Кто оплатил счёт */}
      <section className="rounded-2xl bg-[var(--bg-card)] p-4 shadow-xs border border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
          <CreditCard className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Кто оплатил счёт? (для переводов)</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              onSelectPayer(null);
            }}
            className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              paidById === null
                ? "bg-[var(--accent)] text-white"
                : "bg-[var(--bg-subtle)] text-[var(--text-main)]"
            }`}
          >
            Не указывать
          </button>

          {result.summaries.map(({ participant: p }) => {
            const active = paidById === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onSelectPayer(active ? null : p.id);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? "text-white shadow-2xs"
                    : "bg-[var(--bg-subtle)] text-[var(--text-main)]"
                }`}
                style={active ? { backgroundColor: p.color } : undefined}
              >
                <span
                  className="flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: active ? "rgba(255,255,255,0.25)" : p.color }}
                >
                  {getParticipantBadge(p)}
                </span>
                <span>{getParticipantLabel(p, true)}</span>
              </button>
            );
          })}
        </div>

        {transfers.length > 0 && (
          <div className="mt-2 rounded-xl bg-[var(--bg-app)] p-3 border border-[var(--border-subtle)] space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Переводы
            </div>
            {transfers.map((tr) => (
              <div
                key={`${tr.from.id}-${tr.to.id}`}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <span>{getParticipantLabel(tr.from, true)}</span>
                  <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" />
                  <span>{getParticipantLabel(tr.to, true)}</span>
                </span>
                <span className="font-bold tabular-nums text-[var(--accent)]">
                  {formatMoney(tr.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Карточки по каждому участнику */}
      <section className="space-y-2.5">
        {result.summaries.map((s) => {
          const isOpen = Boolean(expandedIds[s.participant.id]);
          const isPayer = paidById === s.participant.id;
          return (
            <div
              key={s.participant.id}
              className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-xs overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleExpand(s.participant.id)}
                className="flex w-full items-center justify-between gap-3 p-4 text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: s.participant.color }}
                  >
                    {getParticipantBadge(s.participant)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold">
                        {getParticipantLabel(s.participant)}
                      </span>
                      {isPayer && (
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          Платил
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {s.items.length === 0
                        ? "Нет выбранных позиций"
                        : `${s.items.length} поз. · подробнее`}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-lg font-extrabold tabular-nums">
                    {formatMoney(s.total)}
                  </span>
                  {s.items.length > 0 &&
                    (isOpen ? (
                      <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                    ))}
                </div>
              </button>

              {isOpen && s.items.length > 0 && (
                <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-app)]/50 px-4 py-3 space-y-1.5">
                  {s.items.map((item) => (
                    <div
                      key={`${s.participant.id}-${item.itemId}`}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate text-[var(--text-main)]">
                        {item.name}{" "}
                        <span className="text-[var(--text-muted)]">
                          ({item.shareRatioLabel})
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {formatMoney(item.shareAmount)}
                      </span>
                    </div>
                  ))}
                  {s.tipAmount > 0 && (
                    <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-[var(--border-subtle)]">
                      <span className="text-[var(--text-muted)]">
                        Чаевые ({tipPercent}%)
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatMoney(s.tipAmount)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Действия */}
      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] py-3.5 text-sm font-semibold shadow-xs transition active:scale-[0.98] cursor-pointer"
        >
          {copyFeedback ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
          <span>{copyFeedback ? "Готово" : "Скопировать"}</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.98] cursor-pointer"
        >
          <Send className="h-4 w-4" />
          <span>В чат</span>
        </button>
      </div>

      {copyFeedback && (
        <p className="text-center text-xs font-medium text-emerald-600 dark:text-emerald-400">
          {copyFeedback}
        </p>
      )}

      <button
        type="button"
        onClick={() => {
          triggerHaptic("light");
          onResetAll();
        }}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span>Начать новый чек</span>
      </button>
    </div>
  );
}
