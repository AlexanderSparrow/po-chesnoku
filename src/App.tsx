import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Receipt, Settings } from "lucide-react";
import type { AppStep, Participant, PlatformKind, ReceiptItem } from "./types";
import { calculateSplit, createParticipants } from "./lib/splitMath";
import { initMessengerBridge, syncBackButton } from "./lib/messenger";
import { fetchApiHealth, type OcrMode } from "./lib/receiptOcr";
import { PeopleStep } from "./components/PeopleStep";
import { ReceiptStep } from "./components/ReceiptStep";
import { SummaryStep } from "./components/SummaryStep";
import { SettingsModal, type ThemePreference } from "./components/SettingsModal";

const STORAGE_KEY = "po_chesnoku_settings_v1";
const DRAFT_KEY = "po_chesnoku_draft_v1";

interface SavedSettings {
  ocrMode: OcrMode;
  userApiKey: string;
  geminiModel: string;
  theme: ThemePreference;
}

interface SavedDraft {
  step: AppStep;
  participants: Participant[];
  items: ReceiptItem[];
  tipPercent: number;
  paidById: string | null;
  expectedTotal: number | null;
  merchantName: string | null;
}

function loadSettings(): SavedSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedSettings>;
      return {
        ocrMode: parsed.ocrMode || "auto",
        userApiKey: parsed.userApiKey || "",
        geminiModel: parsed.geminiModel || "gemini-3.5-flash-lite",
        theme: parsed.theme || "auto",
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    ocrMode: "auto",
    userApiKey: "",
    geminiModel: "gemini-3.5-flash-lite",
    theme: "auto",
  };
}

function loadDraft(): SavedDraft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedDraft>;
      if (Array.isArray(parsed.participants) && parsed.participants.length >= 2) {
        const items = Array.isArray(parsed.items) ? parsed.items : [];
        const step: AppStep =
          parsed.step === "summary" && items.length > 0
            ? "summary"
            : parsed.step === "receipt"
              ? "receipt"
              : "people";
        return {
          step,
          participants: parsed.participants,
          items,
          tipPercent: typeof parsed.tipPercent === "number" ? parsed.tipPercent : 0,
          paidById: typeof parsed.paidById === "string" ? parsed.paidById : null,
          expectedTotal: typeof parsed.expectedTotal === "number" ? parsed.expectedTotal : null,
          merchantName: typeof parsed.merchantName === "string" ? parsed.merchantName : null,
        };
      }
    }
  } catch {
    // ignore draft errors
  }
  return {
    step: "people",
    participants: createParticipants(3),
    items: [],
    tipPercent: 0,
    paidById: null,
    expectedTotal: null,
    merchantName: null,
  };
}

export function App() {
  const initialSettings = useMemo(() => loadSettings(), []);
  const initialDraft = useMemo(() => loadDraft(), []);

  const [step, setStep] = useState<AppStep>(initialDraft.step);
  const [platform, setPlatform] = useState<PlatformKind>("web");
  const [bridgeTheme, setBridgeTheme] = useState<"light" | "dark" | undefined>(undefined);

  const [participants, setParticipants] = useState<Participant[]>(initialDraft.participants);
  const [items, setItems] = useState<ReceiptItem[]>(initialDraft.items);
  const [tipPercent, setTipPercent] = useState<number>(initialDraft.tipPercent);
  const [paidById, setPaidById] = useState<string | null>(initialDraft.paidById);
  const [expectedTotal, setExpectedTotal] = useState<number | null>(initialDraft.expectedTotal);
  const [merchantName, setMerchantName] = useState<string | null>(initialDraft.merchantName);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ocrMode, setOcrMode] = useState<OcrMode>(initialSettings.ocrMode);
  const [userApiKey, setUserApiKey] = useState(initialSettings.userApiKey);
  const [geminiModel, setGeminiModel] = useState(initialSettings.geminiModel);
  const [theme, setTheme] = useState<ThemePreference>(initialSettings.theme);
  const [geminiConfiguredOnServer, setGeminiConfiguredOnServer] = useState(false);

  // Инициализация Telegram / MAX Bridge
  useEffect(() => {
    const cleanup = initMessengerBridge((snap) => {
      setPlatform(snap.platform);
      if (snap.colorScheme) setBridgeTheme(snap.colorScheme);
      if (snap.userName) {
        setParticipants((prev) => {
          if (prev.length > 0 && !prev[0].name.trim()) {
            return prev.map((p, idx) => (idx === 0 ? { ...p, name: snap.userName! } : p));
          }
          return prev;
        });
      }
    });
    return cleanup;
  }, []);

  // Проверка серверного статуса Gemini API
  useEffect(() => {
    fetchApiHealth().then((h) => {
      setGeminiConfiguredOnServer(h.geminiConfigured);
      if (h.defaultModel && !localStorage.getItem(STORAGE_KEY)) {
        setGeminiModel(h.defaultModel);
      }
    });
  }, []);

  // Сохранение настроек
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ocrMode, userApiKey, geminiModel, theme }),
      );
    } catch {
      // ignore
    }
  }, [ocrMode, userApiKey, geminiModel, theme]);

  // Автосохранение черновика (чтобы при сворачивании мини-аппа ничего не потерялось)
  useEffect(() => {
    try {
      const payload: SavedDraft = {
        step,
        participants,
        items,
        tipPercent,
        paidById,
        expectedTotal,
        merchantName,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }, [step, participants, items, tipPercent, paidById, expectedTotal, merchantName]);

  // Синхронизация светлой/тёмной темы
  useEffect(() => {
    const prefersDark =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const isDark =
      theme === "dark" ||
      (theme === "auto" && (bridgeTheme ? bridgeTheme === "dark" : prefersDark));

    document.documentElement.classList.toggle("dark", Boolean(isDark));
  }, [theme, bridgeTheme]);

  const goBack = useCallback(() => {
    setStep((prev) => (prev === "summary" ? "receipt" : "people"));
  }, []);

  // Системная кнопка "Назад" в Telegram и MAX
  useEffect(() => {
    return syncBackButton(step !== "people", goBack);
  }, [step, goBack]);

  const handleChangeCount = (nextCount: number) => {
    setParticipants((prev) => {
      const next = createParticipants(nextCount);
      const merged = next.map((p, idx) => (prev[idx] ? { ...p, name: prev[idx].name } : p));
      const prevAll = prev.map((p) => p.id);
      const nextAll = merged.map((p) => p.id);
      const nextValidSet = new Set(nextAll);

      setPaidById((currentPayer) =>
        currentPayer && nextValidSet.has(currentPayer) ? currentPayer : null,
      );

      setItems((prevItems) =>
        prevItems.map((item) => {
          const wasAll =
            item.participantIds.length === prevAll.length &&
            prevAll.every((id) => item.participantIds.includes(id));
          if (wasAll) {
            return { ...item, participantIds: [...nextAll], pendingTargetCount: null };
          }
          const filtered = item.participantIds.filter((id) => nextValidSet.has(id));
          return {
            ...item,
            participantIds: filtered.length > 0 ? filtered : [...nextAll],
            pendingTargetCount: null,
          };
        }),
      );

      return merged;
    });
  };

  const handleRenameParticipant = (id: string, name: string) => {
    setParticipants((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));
  };

  const handleResetAll = () => {
    setItems([]);
    setTipPercent(0);
    setPaidById(null);
    setExpectedTotal(null);
    setMerchantName(null);
    setStep("people");
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  const splitResult = useMemo(
    () => calculateSplit(participants, items, tipPercent),
    [participants, items, tipPercent],
  );

  const platformBadge =
    platform === "telegram" ? "TG" : platform === "max" ? "MAX" : "Web";

  const stepsMeta: Array<{ id: AppStep; label: string; disabled?: boolean }> = [
    { id: "people", label: "1. Компания" },
    { id: "receipt", label: "2. Чек" },
    { id: "summary", label: "3. Итоги", disabled: items.length === 0 },
  ];

  return (
    <div className="min-h-dvh bg-[var(--bg-app)] text-[var(--text-main)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/90 backdrop-blur-md">
        <div className="mx-auto max-w-md px-4 pt-3 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {step !== "people" ? (
                <button
                  type="button"
                  aria-label="Назад"
                  onClick={goBack}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : (
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-2xs">
                  <Receipt className="h-4 w-4" />
                </div>
              )}

              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="text-base font-extrabold tracking-tight">По-чесноку</h1>
                  <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    {platformBadge}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Честный сплит чека на компанию
                </p>
              </div>
            </div>

            <button
              type="button"
              aria-label="Настройки"
              onClick={() => setSettingsOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>

          {/* Навигация по шагам */}
          <nav className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--bg-subtle)] p-1">
            {stepsMeta.map((s) => {
              const active = step === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={s.disabled}
                  onClick={() => setStep(s.id)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    active
                      ? "bg-[var(--bg-card)] text-[var(--text-main)] shadow-2xs"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 pt-4">
        {step === "people" && (
          <PeopleStep
            participants={participants}
            onChangeCount={handleChangeCount}
            onRenameParticipant={handleRenameParticipant}
            onNext={() => setStep("receipt")}
          />
        )}

        {step === "receipt" && (
          <ReceiptStep
            participants={participants}
            items={items}
            tipPercent={tipPercent}
            expectedTotal={expectedTotal}
            merchantName={merchantName}
            ocrMode={ocrMode}
            geminiConfiguredOnServer={geminiConfiguredOnServer}
            userApiKey={userApiKey}
            geminiModel={geminiModel}
            onSetItems={setItems}
            onSetTipPercent={setTipPercent}
            onSetReceiptMeta={({ expectedTotal: nextTotal, merchantName: nextMerchant }) => {
              setExpectedTotal(nextTotal);
              setMerchantName(nextMerchant);
            }}
            onGoSummary={() => setStep("summary")}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}

        {step === "summary" && (
          <SummaryStep
            result={splitResult}
            tipPercent={tipPercent}
            paidById={paidById}
            onSelectPayer={setPaidById}
            onEditReceipt={() => setStep("receipt")}
            onResetAll={handleResetAll}
          />
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        ocrMode={ocrMode}
        userApiKey={userApiKey}
        geminiModel={geminiModel}
        geminiConfiguredOnServer={geminiConfiguredOnServer}
        theme={theme}
        onChangeOcrMode={setOcrMode}
        onChangeApiKey={setUserApiKey}
        onChangeModel={setGeminiModel}
        onChangeTheme={setTheme}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
export default App;
