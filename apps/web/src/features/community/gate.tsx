/*
 * What a signed-out visitor sees where the community needs an account:
 * a line on why, then sign in or create an account, coming back here.
 */
import { SiteLink } from "../site/kit/editable";
import { signInHref, signUpHref } from "../site/paywall/actions";

export function SignInCard({ path, text }: { path: string; text: string }) {
  return (
    <div className="cm-gate">
      <p>{text}</p>
      <div className="cm-actions">
        <SiteLink
          href={signInHref(path)}
          className="site-btn"
          data-variant="dark"
        >
          Sign in
        </SiteLink>
        <SiteLink
          href={signUpHref(path)}
          className="site-btn"
          data-variant="outline-dark"
        >
          Create an account
        </SiteLink>
      </div>
    </div>
  );
}
