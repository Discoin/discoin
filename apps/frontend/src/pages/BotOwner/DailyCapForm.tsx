import { useState } from "preact/hooks";
import type { Currency } from "../../api/types.js";
import { ActionStatus } from "../../components/shared/ActionStatus.jsx";
import { Button } from "../../components/shared/Button.jsx";
import { Field } from "../../components/shared/Field.jsx";
import { Switch } from "../../components/shared/Switch.jsx";
import { parseAmount } from "../../lib/converter.js";
import { formatAmount } from "../../lib/format.js";
import { useAction } from "../../lib/useAction.js";
import type { DailyCap } from "./dailyCaps.js";
import { noticingDeactivation } from "./inactiveRefusal.js";
import { useUnsavedChanges } from "./unsavedChanges.js";

interface DailyCapFormProps {
  dailyCap: DailyCap;
  currency: Currency;
  initialCap: number | null;
  onDeactivated: () => void;
}

interface CapChoice {
  limited: boolean;
  capText: string;
}

function choiceOf(cap: number | null): CapChoice {
  return { limited: cap !== null, capText: cap === null ? "" : String(cap) };
}

export function DailyCapForm({
  dailyCap,
  currency,
  initialCap,
  onDeactivated,
}: DailyCapFormProps) {
  const [saved, setSaved] = useState(() => choiceOf(initialCap));
  const [limited, setLimited] = useState(saved.limited);
  const [capText, setCapText] = useState(saved.capText);
  const action = useAction();
  useUnsavedChanges(dailyCap.name, {
    hasChanges:
      limited !== saved.limited || (limited && capText !== saved.capText),
    isSaving: action.state.status === "pending",
  });

  async function saveCap(): Promise<string> {
    const cap = parseAmount(capText);
    await noticingDeactivation(dailyCap.save(currency.id, cap), onDeactivated);
    setSaved({ limited: true, capText });

    return `Each user can now ${dailyCap.verb} up to ${formatAmount(cap)} ${currency.abbreviation} per day.`;
  }

  async function removeCap(): Promise<string> {
    await noticingDeactivation(dailyCap.remove(currency.id), onDeactivated);
    setSaved({ limited: false, capText });

    return `${dailyCap.name} removed. Users can ${dailyCap.verb} any amount.`;
  }

  function save(event: Event) {
    event.preventDefault();
    void action.run(limited ? saveCap : removeCap);
  }

  return (
    <form class="form-stack" onSubmit={save}>
      <Switch
        label={`Limit how much one user can ${dailyCap.verb} per day`}
        checked={limited}
        onChange={setLimited}
      />
      {limited && (
        <Field
          label={`${dailyCap.name} per user`}
          inputMode="decimal"
          autoComplete="off"
          value={capText}
          suffix={currency.abbreviation}
          hint="Counts the last 24 hours of Pending and Completed transactions. A bigger trade is turned down, with the most the user can still send."
          error={action.fieldError(dailyCap.field)}
          onInput={(event) => setCapText(event.currentTarget.value)}
        />
      )}
      <div class="form-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={action.state.status === "pending"}
        >
          Save {dailyCap.name.toLowerCase()}
        </Button>
      </div>
      <ActionStatus state={action.state} inlineFields={[dailyCap.field]} />
    </form>
  );
}
