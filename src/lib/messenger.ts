import type { PlatformKind } from "../types";

interface BridgeUser {
  id?: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface BridgeThemeParams {
  bg_color?: string;
  secondary_bg_color?: string;
  text_color?: string;
  hint_color?: string;
  button_color?: string;
}

interface BridgeBackButton {
  show?: () => void;
  hide?: () => void;
  onClick?: (cb: () => void) => void;
  offClick?: (cb: () => void) => void;
}

interface BridgeHapticFeedback {
  impactOccurred?: (style: "soft" | "light" | "medium" | "heavy" | "rigid") => void;
  notificationOccurred?: (type: "error" | "success" | "warning") => void;
}

interface CommonWebApp {
  initData?: string;
  initDataUnsafe?: {
    user?: BridgeUser;
    start_param?: string;
  };
  platform?: string;
  version?: string;
  colorScheme?: "light" | "dark";
  themeParams?: BridgeThemeParams;
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
  openLink?: (url: string) => void;
  openTelegramLink?: (url: string) => void;
  shareContent?: (params: { text?: string; link?: string }) => Promise<void> | void;
  BackButton?: BridgeBackButton;
  HapticFeedback?: BridgeHapticFeedback;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: CommonWebApp };
    WebApp?: CommonWebApp;
  }
}

export interface MessengerSnapshot {
  platform: PlatformKind;
  userName?: string;
  colorScheme?: "light" | "dark";
}

function getRawBridge(): { platform: PlatformKind; app?: CommonWebApp } {
  if (typeof window === "undefined") return { platform: "web" };

  const tg = window.Telegram?.WebApp;
  if (tg && (tg.initData || (tg.platform && tg.platform !== "unknown"))) {
    return { platform: "telegram", app: tg };
  }

  const maxApp = window.WebApp;
  if (maxApp && (maxApp.initData || maxApp.platform || maxApp.version)) {
    return { platform: "max", app: maxApp };
  }

  // Fallback если скрипт Telegram подключён локально для тестов без initData
  if (tg && typeof tg.ready === "function" && window.location.search.includes("tgWebApp")) {
    return { platform: "telegram", app: tg };
  }

  return { platform: "web" };
}

export function initMessengerBridge(onReady?: (snap: MessengerSnapshot) => void): () => void {
  let initialized = false;

  const tryInit = () => {
    const { platform, app } = getRawBridge();
    if (app && !initialized) {
      initialized = true;
      try {
        app.ready?.();
        app.expand?.();
      } catch {
        // Игнорируем возможные ошибки старых версий клиентов
      }
    }

    const user = app?.initDataUnsafe?.user;
    const userName = user?.first_name?.trim() || undefined;
    const colorScheme = app?.colorScheme;

    onReady?.({ platform, userName, colorScheme });
  };

  tryInit();

  const tgScript = document.getElementById("tg-bridge-script");
  const maxScript = document.getElementById("max-bridge-script");
  tgScript?.addEventListener("load", tryInit);
  maxScript?.addEventListener("load", tryInit);

  return () => {
    tgScript?.removeEventListener("load", tryInit);
    maxScript?.removeEventListener("load", tryInit);
  };
}

export function getMessengerInitData(): { platform: PlatformKind; initData: string } | null {
  const { platform, app } = getRawBridge();
  if ((platform === "telegram" || platform === "max") && app?.initData) {
    return { platform, initData: app.initData };
  }
  return null;
}

export function triggerHaptic(style: "light" | "medium" | "heavy" = "light"): void {
  const { app } = getRawBridge();
  try {
    app?.HapticFeedback?.impactOccurred?.(style);
  } catch {
    // Без вибрации в браузере
  }
}

export function syncBackButton(visible: boolean, onBack: () => void): () => void {
  const { app } = getRawBridge();
  const btn = app?.BackButton;
  if (!btn) return () => {};

  try {
    if (visible) {
      btn.show?.();
      btn.onClick?.(onBack);
    } else {
      btn.hide?.();
    }
  } catch {
    // Игнорируем на неподдерживаемых клиентах
  }

  return () => {
    try {
      btn.offClick?.(onBack);
    } catch {
      // noop
    }
  };
}

export async function shareSummaryText(text: string): Promise<"shared" | "copied" | "failed"> {
  const { platform, app } = getRawBridge();

  if (platform === "max" && typeof app?.shareContent === "function") {
    try {
      await app.shareContent({ text });
      return "shared";
    } catch {
      // fallback ниже
    }
  }

  if (platform === "telegram" && typeof app?.openTelegramLink === "function") {
    try {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(" ")}&text=${encodeURIComponent(text)}`;
      app.openTelegramLink(shareUrl);
      return "shared";
    } catch {
      // fallback ниже
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "По-чесноку: расчёт чека", text });
      return "shared";
    } catch {
      // Пользователь отменил или Web Share недоступен — копируем
    }
  }

  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
