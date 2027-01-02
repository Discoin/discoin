import { useLocation } from "preact-iso";
import type { AdminBot } from "../../api/types.js";
import { useSession } from "../../components/session/SessionProvider.jsx";
import { useAction, type ActionState } from "../../lib/useAction.js";

const OWNER_PATH = "/owner";

interface ViewAsOwner {
  state: ActionState;
  viewAsOwnerOf: (bot: AdminBot) => void;
}

export function useViewAsOwner(): ViewAsOwner {
  const session = useSession();
  const { route } = useLocation();
  const action = useAction();

  function viewAsOwnerOf(bot: AdminBot) {
    void action.run(async () => {
      await session.viewAsOwner(bot.ownerId);
      route(OWNER_PATH);

      return `You now see Discoin as the owner of ${bot.name}.`;
    });
  }

  return { state: action.state, viewAsOwnerOf };
}
