/*
 * The passkey step-up's dialog (step-up-prompt.tsx), mounted once at the
 * router's root. Only an admin change asks for it, so a visitor's page
 * never loads its code; once the session shows someone who opens the admin,
 * it loads straight away, so a prompt that opens after a deploy has
 * replaced the file doesn't reload the page mid-change. Should it still
 * fail to load, the prompt counts as dismissed (the change reports the
 * server's refusal) and the next prompt asks for the file again.
 */
import { lazy, Suspense, useEffect } from "react";
import { Optional } from "../../components/optional";
import { useStepUpPrompt } from "../../lib/step-up";

const load = () => import("./step-up-prompt");
let PasskeyStepUp = lazy(load);

/** Answers the server's passkey step-up wherever an admin change is made. */
export function StepUpDialog({ admin }: { admin: boolean }) {
  const prompt = useStepUpPrompt();
  useEffect(() => {
    if (admin) load().catch(() => {});
  }, [admin]);
  return prompt ? (
    <Optional
      key={prompt.id}
      onError={() => {
        PasskeyStepUp = lazy(load);
        prompt.settle(false);
      }}
    >
      <Suspense fallback={null}>
        <PasskeyStepUp prompt={prompt} />
      </Suspense>
    </Optional>
  ) : null;
}
