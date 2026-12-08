export type AppStep = "people" | "receipt" | "summary";

export type PlatformKind = "telegram" | "max" | "web";

export interface Participant {
  id: string;
  index: number;
  name: string;
  color: string;
}

export interface ReceiptItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  /** Список ID участников, между которыми делится позиция. */
  participantIds: string[];
  /** Целевое количество участников в текущем выборе (например, 1 или 2, пока пользователь кликает). */
  pendingTargetCount?: number | null;
}

export interface ParticipantBreakdownItem {
  itemId: string;
  name: string;
  shareAmount: number;
  shareRatioLabel: string;
}

export interface ParticipantSummary {
  participant: Participant;
  subtotal: number;
  tipAmount: number;
  total: number;
  items: ParticipantBreakdownItem[];
}

export interface SplitCalculationResult {
  summaries: ParticipantSummary[];
  receiptSubtotal: number;
  tipTotal: number;
  grandTotal: number;
}

export interface SettlementTransfer {
  from: Participant;
  to: Participant;
  amount: number;
}
