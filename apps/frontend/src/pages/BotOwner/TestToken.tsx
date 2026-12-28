import { api } from "../../api/client.js";
import { ShowOnceSecret, type ShowOnceCopy } from "./ShowOnceSecret.jsx";

const TEST_TOKEN_COPY: ShowOnceCopy = {
  label: "Test token",
  missing: "This bot has no test token yet.",
  kept: "This bot already has a test token. Discoin only shows it once, when it's made.",
  createLabel: "Create test token",
  created: "Test token created. Copy it into the test copy of your bot.",
  regenerated:
    "Test token regenerated. Update the test copy of your bot with the new one.",
  warning:
    "The old test token stops working right away. The API token stays as it is.",
  confirmLabel: "Regenerate test token",
  cancelLabel: "Keep current test token",
  dismissLabel: "I've copied the test token",
};

interface TestTokenProps {
  botId: string;
  hasToken: boolean;
}

export function TestToken({ botId, hasToken }: TestTokenProps) {
  return (
    <ShowOnceSecret
      exists={hasToken}
      issue={() => api.regenerateTestToken(botId)}
      copy={TEST_TOKEN_COPY}
    />
  );
}
