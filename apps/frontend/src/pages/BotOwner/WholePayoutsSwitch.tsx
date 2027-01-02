import { useState } from "preact/hooks";
import { api } from "../../api/client.js";
import { ActionStatus } from "../../components/shared/ActionStatus.jsx";
import { Switch } from "../../components/shared/Switch.jsx";
import { useAction } from "../../lib/useAction.js";
import { useUnsavedChanges } from "./unsavedChanges.js";

interface WholePayoutsSwitchProps {
  botId: string;
  initiallyWhole: boolean;
}

export function WholePayoutsSwitch({
  botId,
  initiallyWhole,
}: WholePayoutsSwitchProps) {
  const [whole, setWhole] = useState(initiallyWhole);
  const action = useAction();
  useUnsavedChanges("Whole amounts", {
    hasChanges: false,
    isSaving: action.state.status === "pending",
  });

  async function requireWhole(): Promise<string> {
    await api.requireWholePayouts(botId);

    return "Users now receive whole amounts only. Decimals are rounded down.";
  }

  async function allowDecimals(): Promise<string> {
    await api.allowDecimalPayouts(botId);

    return "Users can receive decimals again.";
  }

  function change(next: boolean) {
    setWhole(next);
    void action.run(async () => {
      try {
        return await (next ? requireWhole() : allowDecimals());
      } catch (error) {
        setWhole(!next);
        throw error;
      }
    });
  }

  return (
    <div class="form-stack">
      <Switch
        label="Only pay out whole amounts"
        checked={whole}
        onChange={change}
      />
      <ActionStatus state={action.state} inlineFields={[]} />
    </div>
  );
}
