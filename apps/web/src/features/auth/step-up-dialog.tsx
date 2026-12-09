/*
 * The passkey step-up's dialog (step-up-prompt.tsx), mounted once at the
 * router's root. Only an admin change asks for it, so its code loads when
 * a prompt opens, never with a visitor's page.
 */
import { lazy, Suspense } from "react";
import { useStepUpPrompt } from "../../lib/step-up";

const PasskeyStepUp = lazy(() => import("./step-up-prompt"));

/** Answers the server's passkey step-up wherever an admin change is made. */
export function StepUpDialog() {
  const prompt = useStepUpPrompt();
  return prompt ? (
    <Suspense fallback={null}>
      <PasskeyStepUp prompt={prompt} />
    </Suspense>
  ) : null;
}
