import { X } from "lucide-react";
import type { OcrMode } from "../lib/receiptOcr";

export type ThemePreference = "auto" | "light" | "dark";

interface SettingsModalProps {
  open: boolean;
  ocrMode: OcrMode;
  userApiKey: string;
  geminiModel: string;
  geminiConfiguredOnServer: boolean;
  theme: ThemePreference;
  onChangeOcrMode: (mode: OcrMode) => void;
  onChangeApiKey: (key: string) => void;
  onChangeModel: (model: string) => void;
  onChangeTheme: (theme: ThemePreference) => void;
  onClose: () => void;
}

const MODELS = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (самая дешёвая и быстрая)" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite (сверхбыстрая)" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen (максимум точности)" },
];

export function SettingsModal({
  open,
  ocrMode,
  userApiKey,
  geminiModel,
  geminiConfiguredOnServer,
  theme,
  onChangeOcrMode,
  onChangeApiKey,
  onChangeModel,
  onChangeTheme,
  onClose,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-card)] p-5 shadow-xl border border-[var(--border-subtle)] space-y-4 animate-fade-up">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">Настройки распознавания и темы</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
            Движок распознавания чеков
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ["auto", "Авто"],
                ["gemini", "Gemini AI"],
                ["local", "Локальный"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeOcrMode(val)}
                className={`rounded-xl py-2 text-xs font-semibold cursor-pointer ${
                  ocrMode === val
                    ? "bg-[var(--accent)] text-white"
                    : "bg-[var(--bg-subtle)] text-[var(--text-main)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
            {geminiConfiguredOnServer
              ? "На сервере уже настроен GEMINI_API_KEY — распознавание работает сразу."
              : "Ключ на сервере не задан: без своего ключа сработает бесплатный локальный OCR прямо в браузере."}
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
            Модель Gemini
          </label>
          <select
            value={geminiModel}
            onChange={(e) => onChangeModel(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2.5 text-xs outline-none focus:border-[var(--accent)]"
          >
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
            Свой Gemini API Key (опционально, хранится в браузере)
          </label>
          <input
            type="password"
            value={userApiKey}
            onChange={(e) => onChangeApiKey(e.target.value)}
            placeholder="AIza..."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2.5 text-xs outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
            Оформление
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ["auto", "Как в чате"],
                ["light", "Светлая"],
                ["dark", "Тёмная"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeTheme(val)}
                className={`rounded-xl py-2 text-xs font-semibold cursor-pointer ${
                  theme === val
                    ? "bg-[var(--accent)] text-white"
                    : "bg-[var(--bg-subtle)] text-[var(--text-main)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-2xl bg-[var(--accent)] py-3 text-sm font-semibold text-white cursor-pointer"
        >
          Готово
        </button>
      </div>
    </div>
  );
}
