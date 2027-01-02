import { useLocation } from "preact-iso";
import type { CurrentUser } from "../../api/types.js";
import { useAction } from "../../lib/useAction.js";
import { ActionStatus } from "../shared/ActionStatus.jsx";
import { Button } from "../shared/Button.jsx";
import { displayName } from "./Avatar.jsx";
import { useCurrentUser, useSession } from "./SessionProvider.jsx";
import "./ViewingBanner.scss";

const ADMIN_PATH = "/admin";

function OwnerView({ user }: { user: CurrentUser }) {
  const session = useSession();
  const { route } = useLocation();
  const action = useAction();

  function stop() {
    void action.run(async () => {
      await session.stopViewingAsOwner();
      route(ADMIN_PATH);

      return "You are back to your own view.";
    });
  }

  return (
    <section class="viewing-banner" aria-label="Viewing as a bot owner">
      <div class="viewing-banner__row">
        <p>
          You see Discoin as <strong>{displayName(user)}</strong>. Every change
          you make is logged.
        </p>
        <Button
          variant="outline"
          disabled={action.state.status === "pending"}
          onClick={stop}
        >
          Stop viewing
        </Button>
        <ActionStatus state={action.state} inlineFields={[]} />
      </div>
    </section>
  );
}

export function ViewingBanner() {
  const user = useCurrentUser();
  if (user === null || !user.viewedByAdmin) return null;

  return <OwnerView user={user} />;
}
