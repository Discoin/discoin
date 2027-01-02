import { api } from "../../api/client.js";
import type { AdminLogEntry } from "../../api/types.js";
import { Loadable } from "../../components/shared/Loadable.jsx";
import { TableFrame } from "../../components/shared/TableFrame.jsx";
import { formatTimestamp } from "../../lib/format.js";
import { useRequest } from "../../lib/useRequest.js";

const CAPTION = "Changes by admins";

function targetOf({ botName, currency }: AdminLogEntry): string {
  return [botName, currency].filter((name) => name !== null).join(", ");
}

function detailText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function Details({ details }: Pick<AdminLogEntry, "details">) {
  return (
    <ul class="admin-log__details">
      {Object.entries(details).map(([name, value]) => (
        <li key={name}>
          {name}: {detailText(value)}
        </li>
      ))}
    </ul>
  );
}

function LogTable({ entries }: { entries: AdminLogEntry[] }) {
  return (
    <TableFrame label={CAPTION}>
      <table class="data-table">
        <caption class="visually-hidden">{CAPTION}</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Admin</th>
            <th scope="col">Change</th>
            <th scope="col">Bot or currency</th>
            <th scope="col">Viewing as</th>
            <th scope="col">What was sent</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td>{formatTimestamp(entry.loggedAt)}</td>
              <td>{entry.adminName}</td>
              <td>{entry.action}</td>
              <td>{targetOf(entry)}</td>
              <td>{entry.ownerName}</td>
              <td>
                <Details details={entry.details} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

export function Logs() {
  const log = useRequest(() => api.listAdminLog(), []);

  return (
    <Loadable
      state={log.state}
      label="the log"
      onRetry={log.reload}
      empty={{
        when: (entries) => entries.length === 0,
        title: "No changes yet",
        body: <p>Changes by admins show up here.</p>,
      }}
    >
      {(entries) => <LogTable entries={entries} />}
    </Loadable>
  );
}
