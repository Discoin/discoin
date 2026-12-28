import { useRef } from "preact/hooks";
import { api } from "../../api/client.js";
import type { SettledTestStatus, Transaction } from "../../api/types.js";
import { Panel } from "../../components/layout/Panel.jsx";
import { ActionStatus } from "../../components/shared/ActionStatus.jsx";
import { Button } from "../../components/shared/Button.jsx";
import { Loadable } from "../../components/shared/Loadable.jsx";
import { UnlinkedTransactionId } from "../../components/transactions/TransactionId.jsx";
import { TransactionTable } from "../../components/transactions/TransactionTable.jsx";
import { shortTransactionId } from "../../lib/format.js";
import { useAction } from "../../lib/useAction.js";
import { useRequest } from "../../lib/useRequest.js";

const OUTCOMES: { label: string; status: SettledTestStatus }[] = [
  { label: "Complete", status: "Completed" },
  { label: "Refund", status: "Refunded" },
  { label: "Cancel", status: "Cancelled" },
];

function replaced(
  transactions: Transaction[],
  updated: Transaction,
): Transaction[] {
  return transactions.map((transaction) =>
    transaction.id === updated.id ? updated : transaction,
  );
}

interface OutcomeButtonsProps {
  transaction: Transaction;
  disabled: boolean;
  onSettle: (status: SettledTestStatus) => void;
}

function OutcomeButtons({
  transaction,
  disabled,
  onSettle,
}: OutcomeButtonsProps) {
  if (transaction.status !== "Pending") return null;

  return (
    <div class="test-outcomes">
      {OUTCOMES.map(({ label, status }) => (
        <Button
          key={status}
          variant="outline"
          disabled={disabled}
          onClick={() => onSettle(status)}
        >
          {label}
          <span class="visually-hidden">
            {" "}
            test transaction {shortTransactionId(transaction.id)}
          </span>
        </Button>
      ))}
    </div>
  );
}

export function TestTransactions({ botId }: { botId: string }) {
  const tests = useRequest(() => api.listTestTransactions(botId), [botId]);
  const action = useAction();
  const headingRef = useRef<HTMLHeadingElement>(null);

  function settle(transactionId: string, status: SettledTestStatus) {
    void action.run(async () => {
      const settled = await api.settleTestTransaction(
        botId,
        transactionId,
        status,
      );
      tests.change((transactions) => replaced(transactions, settled));
      headingRef.current?.focus();

      return `Test transaction ${shortTransactionId(transactionId)} is now ${status}.`;
    });
  }

  return (
    <Panel
      id="test-transactions"
      level={3}
      title="Test transactions"
      description="Transactions sent with the test token. Settle one to see how your bot reacts. Each is deleted 24 hours after it was sent."
      headingRef={headingRef}
    >
      <div class="stack-tight">
        <div class="form-actions">
          <Button
            variant="outline"
            disabled={action.state.status === "pending"}
            onClick={tests.reload}
          >
            Refresh<span class="visually-hidden"> test transactions</span>
          </Button>
        </div>
        <Loadable
          state={tests.state}
          label="test transactions"
          onRetry={tests.reload}
          empty={{
            when: (transactions) => transactions.length === 0,
            title: "No test transactions yet",
            body: (
              <p>
                Run a copy of your bot with the test token and convert some
                coins, then refresh this list.
              </p>
            ),
          }}
        >
          {(transactions) => (
            <TransactionTable
              caption="Test transactions"
              transactions={transactions}
              renderId={(id) => <UnlinkedTransactionId id={id} />}
              extraColumns={[
                {
                  header: "Settle",
                  render: (transaction) => (
                    <OutcomeButtons
                      transaction={transaction}
                      disabled={action.state.status === "pending"}
                      onSettle={(status) => settle(transaction.id, status)}
                    />
                  ),
                },
              ]}
            />
          )}
        </Loadable>
        <ActionStatus state={action.state} inlineFields={[]} />
      </div>
    </Panel>
  );
}
