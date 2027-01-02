import { useState } from "preact/hooks";
import { api } from "../../api/client.js";
import { ActionStatus } from "../../components/shared/ActionStatus.jsx";
import { Button } from "../../components/shared/Button.jsx";
import { Field } from "../../components/shared/Field.jsx";
import { useAction } from "../../lib/useAction.js";
import { useUnsavedChanges } from "./unsavedChanges.js";

interface ExchangeCommandFormProps {
  botId: string;
  initialCommand: string | null;
}

export function ExchangeCommandForm({
  botId,
  initialCommand,
}: ExchangeCommandFormProps) {
  const [savedCommand, setSavedCommand] = useState(initialCommand);
  const [command, setCommand] = useState(initialCommand ?? "");
  const action = useAction();
  const isSaving = action.state.status === "pending";
  useUnsavedChanges("Exchange command", {
    hasChanges: command.trim() !== (savedCommand ?? ""),
    isSaving,
  });

  function save(event: Event) {
    event.preventDefault();
    void action.run(async () => {
      await api.setExchangeCommand(botId, command);
      setSavedCommand(command.trim());

      return "Exchange command saved. The user guide shows it now.";
    });
  }

  function remove() {
    void action.run(async () => {
      await api.removeExchangeCommand(botId);
      setSavedCommand(null);
      setCommand("");

      return "Exchange command removed from the user guide.";
    });
  }

  return (
    <form class="form-stack" onSubmit={save}>
      <Field
        label="Command"
        autoComplete="off"
        spellcheck={false}
        value={command}
        placeholder="!exchange <amount> <currency>"
        hint="Write <amount> and <currency> where users fill in theirs."
        error={action.fieldError("exchangeCommand")}
        onInput={(event) => setCommand(event.currentTarget.value)}
      />
      <div class="form-actions">
        <Button type="submit" variant="primary" disabled={isSaving}>
          Save command
        </Button>
        {savedCommand !== null && (
          <Button variant="outline" disabled={isSaving} onClick={remove}>
            Remove command
          </Button>
        )}
      </div>
      <ActionStatus state={action.state} inlineFields={["exchangeCommand"]} />
    </form>
  );
}
