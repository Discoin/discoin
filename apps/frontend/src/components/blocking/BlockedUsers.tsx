import { useRef, useState } from "preact/hooks";
import type { BlockListApi } from "../../api/client.js";
import type { BlockedUser } from "../../api/types.js";
import { formatTimestamp } from "../../lib/format.js";
import { useAction } from "../../lib/useAction.js";
import { useRequest } from "../../lib/useRequest.js";
import { ActionStatus } from "../shared/ActionStatus.jsx";
import { BlockUserForm } from "./BlockUserForm.jsx";
import { Button } from "../shared/Button.jsx";
import { Dialog } from "../shared/Dialog.jsx";
import { EmptyState } from "../shared/EmptyState.jsx";
import { Loadable } from "../shared/Loadable.jsx";
import { TableFrame } from "../shared/TableFrame.jsx";
import "./BlockedUsers.scss";
import "../shared/DataTable.scss";
import "../layout/Panel.scss";

interface BlockedUsersProps {
  blockList: BlockListApi;
  scope: string;
}

export function BlockedUsers({ blockList, scope }: BlockedUsersProps) {
  const request = useRequest(() => blockList.list(), [blockList]);

  return (
    <Loadable
      state={request.state}
      label="blocked users"
      onRetry={request.reload}
    >
      {(users) => (
        <BlockedUsersEditor
          blockList={blockList}
          scope={scope}
          users={users}
          onChange={request.update}
        />
      )}
    </Loadable>
  );
}

type Unblock = () => Promise<void>;

function unblockOf(
  blockList: BlockListApi,
  user: BlockedUser,
): Unblock | undefined {
  const { unblockFromBot } = blockList;
  const { botId, userId } = user;
  if (user.level === blockList.level) return () => blockList.unblock(userId);
  if (unblockFromBot === undefined || botId === null) return undefined;

  return () => unblockFromBot(botId, userId);
}

function scopeOf(user: BlockedUser): string {
  return user.level === "global" ? "everywhere" : `from ${user.blockedFrom}`;
}

function readOnlyLabel(user: BlockedUser): string {
  return user.level === "global"
    ? "Blocked by Discoin admins"
    : `Blocked ${scopeOf(user)}`;
}

function BlockerCell({ user }: { user: BlockedUser }) {
  return (
    <td>
      {user.blockedBy}
      <span class="blocked-users__blocker-role">
        {user.level === "global" ? "Discoin admin" : user.blockedFrom}
      </span>
    </td>
  );
}

interface ActionCellProps {
  user: BlockedUser;
  unblock: Unblock | undefined;
  pending: boolean;
  onUnblock: (user: BlockedUser, unblock: Unblock) => void;
}

function ActionCell({ user, unblock, pending, onUnblock }: ActionCellProps) {
  if (unblock === undefined) {
    return (
      <td>
        <span class="blocked-users__badge">{readOnlyLabel(user)}</span>
      </td>
    );
  }

  return (
    <td>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => onUnblock(user, unblock)}
      >
        Unblock
        <span class="visually-hidden">
          {" "}
          {user.userId} {scopeOf(user)}
        </span>
      </Button>
    </td>
  );
}

interface BlockedUsersEditorProps extends BlockedUsersProps {
  users: BlockedUser[];
  onChange: (users: BlockedUser[]) => void;
}

function BlockedUsersEditor({
  blockList,
  scope,
  users,
  onChange,
}: BlockedUsersEditorProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const action = useAction();
  const openerRef = useRef<HTMLButtonElement>(null);
  const pending = action.state.status === "pending";
  const closeDialog = () => setDialogOpen(false);
  const showsBlockers = blockList.level === "global";

  function finishBlock(blocked: BlockedUser) {
    onChange([blocked, ...users]);
    closeDialog();
  }

  function focusOpener() {
    const opener = openerRef.current;
    if (opener === null) throw new Error("The block button didn't render");

    opener.focus();
  }

  function lift(unblocked: BlockedUser, unblock: Unblock) {
    void action.run(async () => {
      await unblock();
      onChange(users.filter((user) => user !== unblocked));
      focusOpener();

      return `Unblocked ${unblocked.userId} ${scopeOf(unblocked)}.`;
    });
  }

  return (
    <div class="stack-tight">
      <div class="blocked-users__toolbar">
        <Button
          ref={openerRef}
          variant="danger"
          onClick={() => setDialogOpen(true)}
        >
          Block a user
        </Button>
        <ActionStatus state={action.state} inlineFields={[]} />
      </div>
      {dialogOpen && (
        <Dialog title={`Block a user ${scope}`} onClose={closeDialog}>
          <BlockUserForm
            blockList={blockList}
            scope={scope}
            onBlocked={finishBlock}
            onCancel={closeDialog}
          />
        </Dialog>
      )}
      {users.length === 0 ? (
        <EmptyState title="Nobody is blocked">
          <p>Users you block show up here.</p>
        </EmptyState>
      ) : (
        <TableFrame label="Blocked users">
          <table class="data-table">
            <caption class="visually-hidden">Blocked users</caption>
            <thead>
              <tr>
                <th scope="col">Discord user ID</th>
                <th scope="col">Reason</th>
                {showsBlockers && <th scope="col">Blocked by</th>}
                <th scope="col">Blocked</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={`${user.level}-${user.blockedFrom}-${user.userId}`}>
                  <td class="data-table__number">{user.userId}</td>
                  <td class="blocked-users__reason">{user.reason}</td>
                  {showsBlockers && <BlockerCell user={user} />}
                  <td class="data-table__number">
                    {formatTimestamp(user.blockedAt)}
                  </td>
                  <ActionCell
                    user={user}
                    unblock={unblockOf(blockList, user)}
                    pending={pending}
                    onUnblock={lift}
                  />
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </div>
  );
}
