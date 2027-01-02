import type { DiscoinApi } from "../api/client.js";

interface LoggedChange {
  action: string;
  field?: string;
}

export const LOGGED_OWNER_CHANGES = {
  pauseExchanges: { action: "Paused exchanges" },
  resumeExchanges: { action: "Resumed exchanges" },
  requireWholePayouts: { action: "Turned whole amounts on" },
  allowDecimalPayouts: { action: "Turned whole amounts off" },
  setExchangeCommand: {
    action: "Saved the exchange command",
    field: "exchangeCommand",
  },
  setDailyCap: { action: "Saved the incoming daily cap", field: "dailyCap" },
} satisfies Partial<Record<keyof DiscoinApi, LoggedChange>>;

type LoggedMethod = keyof typeof LOGGED_OWNER_CHANGES;
type Change = (targetId: string, value: string | number) => Promise<void>;

export type LogChange = (
  action: string,
  targetId: string,
  details: Record<string, unknown>,
) => void;

export function loggingOwnerChanges(
  api: DiscoinApi,
  log: LogChange,
): DiscoinApi {
  const logged = Object.entries(LOGGED_OWNER_CHANGES).map(
    ([name, { action, ...rest }]) => {
      const save = api[name as LoggedMethod] as Change;
      const field = "field" in rest ? rest.field : undefined;

      const saveAndLog: Change = async (targetId, value) => {
        await save(targetId, value);
        log(action, targetId, field === undefined ? {} : { [field]: value });
      };

      return [name, saveAndLog];
    },
  );

  return { ...api, ...(Object.fromEntries(logged) as Partial<DiscoinApi>) };
}
