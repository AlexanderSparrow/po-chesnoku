import { Minus, Plus, ArrowRight, Users } from "lucide-react";
import type { Participant } from "../types";
import { getParticipantBadge } from "../lib/splitMath";
import { triggerHaptic } from "../lib/messenger";

interface PeopleStepProps {
  participants: Participant[];
  onChangeCount: (nextCount: number) => void;
  onRenameParticipant: (id: string, name: string) => void;
  onNext: () => void;
}

const PRESET_COUNTS = [2, 3, 4, 5, 6];

export function PeopleStep({
  participants,
  onChangeCount,
  onRenameParticipant,
  onNext,
}: PeopleStepProps) {
  const count = participants.length;

  const setCount = (n: number) => {
    triggerHaptic("light");
    onChangeCount(Math.max(2, Math.min(12, n)));
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <section className="rounded-2xl bg-[var(--bg-card)] p-5 shadow-xs border border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold leading-tight">Сколько человек?</h2>
              <p className="text-xs text-[var(--text-muted)]">
                От 2 до 12 участников компании
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Уменьшить количество участников"
              onClick={() => setCount(count - 1)}
              disabled={count <= 2}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-lg font-medium transition active:scale-95 disabled:opacity-40 cursor-pointer"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center text-xl font-bold tabular-nums">{count}</span>
            <button
              type="button"
              aria-label="Увеличить количество участников"
              onClick={() => setCount(count + 1)}
              disabled={count >= 12}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-lg font-medium transition active:scale-95 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          {PRESET_COUNTS.map((n) => {
            const active = count === n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => setCount(n)}
                className={`flex-1 rounded-xl py-2 text-sm font-semibold tabular-nums transition cursor-pointer ${
                  active
                    ? "bg-[var(--accent)] text-white shadow-xs"
                    : "bg-[var(--bg-subtle)] text-[var(--text-main)] hover:opacity-85"
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl bg-[var(--bg-card)] p-5 shadow-xs border border-[var(--border-subtle)]">
        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="text-sm font-semibold">Имена участников</h3>
          <span className="text-xs text-[var(--text-muted)]">необязательно</span>
        </div>

        <div className="space-y-2.5">
          {participants.map((p) => (
            <div key={p.id} className="flex items-center gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-2xs"
                style={{ backgroundColor: p.color }}
              >
                {getParticipantBadge(p)}
              </div>
              <input
                type="text"
                value={p.name}
                maxLength={24}
                onChange={(e) => onRenameParticipant(p.id, e.target.value)}
                placeholder={`Участник ${p.index}`}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3.5 py-2.5 text-sm outline-none transition focus:border-[var(--accent)]"
              />
            </div>
          ))}
        </div>
      </section>

      <button
        type="button"
        onClick={() => {
          triggerHaptic("medium");
          onNext();
        }}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-5 py-4 text-base font-semibold text-white shadow-sm transition active:scale-[0.99] cursor-pointer"
      >
        <span>Дальше — к чеку</span>
        <ArrowRight className="h-5 w-5" />
      </button>
    </div>
  );
}
