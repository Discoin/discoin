import { api } from "../../api/client.js";

export interface DailyCap {
  field: "dailyCap" | "dailyOutgoingCap";
  name: string;
  verb: string;
  description: string;
  save: (currencyId: string, cap: number) => Promise<void>;
  remove: (currencyId: string) => Promise<void>;
}

export const DAILY_CAPS: DailyCap[] = [
  {
    field: "dailyCap",
    name: "Incoming daily cap",
    verb: "receive",
    description:
      "The most one user can receive in this currency over 24 hours.",
    save: (currencyId, cap) => api.setDailyCap(currencyId, cap),
    remove: (currencyId) => api.removeDailyCap(currencyId),
  },
  {
    field: "dailyOutgoingCap",
    name: "Outgoing daily cap",
    verb: "send",
    description:
      "The most one user can send out of this currency over 24 hours.",
    save: (currencyId, cap) => api.setDailyOutgoingCap(currencyId, cap),
    remove: (currencyId) => api.removeDailyOutgoingCap(currencyId),
  },
];
