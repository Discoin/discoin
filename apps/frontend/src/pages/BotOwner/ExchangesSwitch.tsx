import { useState } from "preact/hooks";
import { api } from "../../api/client.js";
import { ActionStatus } from "../../components/shared/ActionStatus.jsx";
import { Button } from "../../components/shared/Button.jsx";
import { useAction } from "../../lib/useAction.js";
import { useUnsavedChanges } from "./unsavedChanges.js";

interface ExchangesSwitchProps {
  botId: string;
  initiallyPaused: boolean;
}

export function ExchangesSwitch({
  botId,
  initiallyPaused,
}: ExchangesSwitchProps) {
  const [paused, setPaused] = useState(initiallyPaused);
  const action = useAction();
  const isSaving = action.state.status === "pending";
  useUnsavedChanges("Exchanges", { hasChanges: false, isSaving });

  async function pause(): Promise<string> {
    await api.pauseExchanges(botId);
    setPaused(true);

    return "Exchanges paused. New transactions are turned down.";
  }

  async function resume(): Promise<string> {
    await api.resumeExchanges(botId);
    setPaused(false);

    return "Exchanges resumed. New transactions go through again.";
  }

  return (
    <div class="form-stack">
      <p>{paused ? "Exchanges are paused." : "Exchanges are running."}</p>
      <div class="form-actions">
        <Button
          variant={paused ? "primary" : "secondary"}
          disabled={isSaving}
          onClick={() => void action.run(paused ? resume : pause)}
        >
          {paused ? "Resume exchanges" : "Pause exchanges"}
        </Button>
      </div>
      <ActionStatus state={action.state} inlineFields={[]} />
    </div>
  );
}
