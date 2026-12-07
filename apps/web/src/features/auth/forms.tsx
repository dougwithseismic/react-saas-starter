import {
  demoAccountResponseSchema,
  linkLifetime,
  opensAdmin,
  resetLinkMinutes,
  signInLinkMinutes,
  signUpRefusedCode,
  ssoEmailOutsideDomainCode,
  ssoRequiredCode,
  ssoRequiredMessage,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Divider,
  Field,
  GitHubIcon,
  GoogleIcon,
  Input,
  PasskeyIcon,
  PasswordInput,
  PasswordStrength,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Building2, Check, Mail, ShieldCheck } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { z } from "zod";
import { analytics } from "../../lib/analytics";
import { api } from "../../lib/api";
import { ApiError, authClient, unwrap } from "../../lib/auth-client";
import { useUiStore } from "../../stores/ui-store";
import { billingPlansOptions } from "../billing/queries";
import {
  joinsCommunity,
  landingAfterSignIn,
  signInCallback,
} from "../members/landing";
import { parseTourParam } from "../tour/steps";
import { friendlyAuthError } from "./errors";
import { useResetAuthState } from "./hooks";
import { type AuthIntent, authIntent, signInLine, signUpCopy } from "./intent";
import { AuthLayout } from "./layout";
import {
  authMethodsOptions,
  newUserCallback,
  safeRedirect,
  sessionOptions,
} from "./queries";

type Mode = "sign-in" | "sign-up" | "forgot-password" | "reset-password";
type Provider = "google" | "github";

const providers: Record<Provider, { label: string; icon: ReactNode }> = {
  google: { label: "Google", icon: <GoogleIcon /> },
  github: { label: "GitHub", icon: <GitHubIcon /> },
};

const minPassword = 12;

/**
 * The paid plans checkout sells, and whether they're the starter demo's
 * samples, asked only on the way to one, so the page promises checkout only
 * where there is one (intent.ts).
 */
function useSoldPlans(intent: AuthIntent) {
  const plans = useQuery({
    ...billingPlansOptions,
    enabled: intent.kind === "plan",
  }).data;
  return { sold: plans?.sold, samples: plans?.samples === true };
}

function readSearch() {
  const search = new URLSearchParams(window.location.search);
  return {
    // A feature page's Try it (PRD 106) opens the demo without a click.
    demo: search.get("demo") === "1",
    redirect: search.get("redirect") ?? undefined,
    token: search.get("token") ?? "",
    error: search.get("error"),
    email: search.get("email") ?? "",
    tour: parseTourParam(search.get("tour") ?? undefined),
  };
}

function LastUsed() {
  return (
    <Badge
      variant="tint"
      className="pointer-events-none absolute -top-2 right-2 h-4 rounded-full px-1.5 text-[10px] shadow-[0_0_0_2px_var(--background)]"
    >
      Last used
    </Badge>
  );
}

/**
 * After sign-in: a fresh cache, other tabs told, then where they were going
 * (a member signing in from the site lands where the owner chose, PRD 101).
 */
function useSignedIn() {
  const navigate = useNavigate();
  const reset = useResetAuthState();
  return async (method: string, options: { demo?: boolean } = {}) => {
    analytics.track("auth_flow_completed", { action: "sign-in", method });
    await reset();
    const search = readSearch();
    // The demo opens the admin panel with its tour (PRD 56). A feature
    // page's "Try it" link names the screen to open instead (PRD 104), and
    // gets the tour only when it asks for one.
    const destination = new URL(
      options.demo && !search.redirect
        ? "/admin"
        : await landingAfterSignIn(search.redirect),
      window.location.origin,
    );
    // Someone who left the tour part-way picks it up at that step (PRD 106).
    if (options.demo && (search.tour || !search.redirect))
      destination.searchParams.set(
        "tour",
        search.tour ?? useUiStore.getState().tourResume ?? "welcome",
      );
    await navigate({
      to: destination.pathname,
      search: Object.fromEntries(destination.searchParams),
    });
  };
}

/** Social sign-in and passkeys: the fastest ways in, so they come first. */
function QuickSignIn({ mode }: { mode: "sign-in" | "sign-up" }) {
  const methods = useQuery(authMethodsOptions);
  const signedIn = useSignedIn();
  const [error, setError] = useState<string | null>(null);
  const last = authClient.getLastUsedLoginMethod();
  const social = useMutation({
    mutationFn: async (provider: Provider) =>
      unwrap(
        await authClient.signIn.social({
          provider,
          callbackURL: signInCallback(
            window.location.origin,
            readSearch().redirect,
          ),
          newUserCallbackURL: newUserCallback(
            window.location.origin,
            readSearch().redirect,
          ),
          errorCallbackURL: `${window.location.origin}/sign-in`,
        }),
      ),
    onError: (cause) => setError(friendlyAuthError(cause)),
  });
  const passkey = useMutation({
    mutationFn: async () => unwrap(await authClient.signIn.passkey()),
    onSuccess: () => signedIn("passkey"),
    onError: (cause) => setError(friendlyAuthError(cause)),
  });
  const available = methods.data?.social ?? [];
  const showPasskey = mode === "sign-in" && methods.data?.passkey;
  if (available.length === 0 && !showPasskey) return null;
  return (
    <div className="grid gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <div
        className={
          available.length === 2 ? "grid grid-cols-2 gap-2" : "grid gap-2"
        }
      >
        {available.map((provider) => (
          <div key={provider} className="relative">
            <Button
              variant="outline"
              size="lg"
              block
              loading={social.isPending && social.variables === provider}
              disabled={social.isPending}
              onClick={() => {
                setError(null);
                social.mutate(provider);
              }}
            >
              {providers[provider].icon}
              {available.length === 2
                ? providers[provider].label
                : `Continue with ${providers[provider].label}`}
            </Button>
            {mode === "sign-in" && last === provider && <LastUsed />}
          </div>
        ))}
      </div>
      {showPasskey && (
        <div className="relative">
          <Button
            variant="outline"
            size="lg"
            block
            loading={passkey.isPending}
            onClick={() => {
              setError(null);
              passkey.mutate();
            }}
          >
            <PasskeyIcon />
            Use a passkey
          </Button>
          {last === "passkey" && <LastUsed />}
        </div>
      )}
      <Divider>or</Divider>
    </div>
  );
}

/** "Check your inbox", with shortcuts to the common mail apps. */
function CheckInbox({
  email,
  what,
  expires,
  onResend,
  resending,
  onBack,
}: {
  email: string;
  what: string;
  /** How long the link works, as "5 minutes" or "an hour". */
  expires: string;
  onResend: () => void;
  resending: boolean;
  onBack: () => void;
}) {
  const [wait, setWait] = useState(30);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  const inbox = /gmail|googlemail/.test(domain)
    ? {
        label: "Open Gmail",
        href: "https://mail.google.com/mail/u/0/#search/in%3Aanywhere+newer_than%3A1h",
      }
    : /outlook|hotmail|live|msn/.test(domain)
      ? { label: "Open Outlook", href: "https://outlook.live.com/mail/0/" }
      : /yahoo/.test(domain)
        ? { label: "Open Yahoo Mail", href: "https://mail.yahoo.com/" }
        : /icloud|me\.com|mac\.com/.test(domain)
          ? { label: "Open iCloud Mail", href: "https://www.icloud.com/mail" }
          : null;
  return (
    <div className="grid gap-5 animate-in-rise">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-tint-dimmed text-tint">
        <Mail className="size-5" />
      </div>
      <div className="grid gap-1.5">
        <h2 className="font-[600] text-[18px] text-foreground">
          Check your inbox
        </h2>
        <p className="text-[14px] text-muted-foreground leading-[1.55]">
          We sent {what} to{" "}
          <b className="font-[550] text-foreground">{email}</b>. It expires in{" "}
          {expires}.
        </p>
      </div>
      {inbox && (
        <Button asChild size="lg" block>
          <a href={inbox.href} target="_blank" rel="noreferrer">
            {inbox.label}
          </a>
        </Button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <Button variant="link" onClick={onBack}>
          <ArrowLeft />
          Use a different email
        </Button>
        <Button
          variant="link"
          disabled={wait > 0 || resending}
          onClick={() => {
            onResend();
            setWait(30);
          }}
        >
          {wait > 0 ? `Resend in ${wait}s` : "Resend email"}
        </Button>
      </div>
      <p className="text-(--fr-text-muted) text-[12px] leading-[1.5]">
        Can't find it? Check spam or promotions, or ask your admin to allow
        email from this address.
      </p>
    </div>
  );
}

function DemoAccount({
  onUse,
  busy,
  failed,
}: {
  onUse: (account: { email: string; password: string }) => void;
  busy: boolean;
  /** The last sign-in didn't work, so it isn't tried again by itself. */
  failed: boolean;
}) {
  const demo = useQuery({
    queryKey: ["demo-account"],
    queryFn: ({ signal }) =>
      api("/api/demo-account", demoAccountResponseSchema, signal),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const account = demo.data?.account;
  // A feature page's Try it (PRD 106) signs into the demo by itself, once,
  // and only when nobody is signed in here: it never swaps someone's own
  // session for the demo's. An admin or a viewer goes straight to the
  // screen; anyone else signed in is asked first, as the screen isn't
  // theirs to open.
  const auto = readSearch().demo;
  const session = useQuery({ ...sessionOptions, enabled: auto });
  const navigate = useNavigate();
  const reset = useResetAuthState();
  const signOut = useMutation({
    mutationFn: async () => unwrap(await authClient.signOut()),
    // This address opens the demo by itself once nobody is signed in.
    onSuccess: () => reset(),
  });
  const started = useRef(false);
  const onUseRef = useRef(onUse);
  onUseRef.current = onUse;
  const signedInAs = auto ? session.data?.user : undefined;
  useEffect(() => {
    if (!auto || started.current || failed || !session.isSuccess) return;
    if (session.data) {
      if (!opensAdmin(session.data.user.role)) return;
      started.current = true;
      void navigate({ href: safeRedirect(readSearch().redirect) });
    } else if (account) {
      started.current = true;
      onUseRef.current(account);
    }
  }, [auto, failed, session.isSuccess, session.data, account, navigate]);
  if (!account) return null;
  if (signedInAs && !opensAdmin(signedInAs.role))
    return (
      <Alert
        tone="promo"
        title={`You're signed in as ${signedInAs.email}.`}
        aria-label="Demo account"
        action={
          <Button
            size="sm"
            variant="tinted"
            disabled={signOut.isPending}
            onClick={() => signOut.mutate()}
          >
            Sign out and open the demo
          </Button>
        }
      >
        The demo signs in as its own account. Sign out to open it; you can sign
        back in after.
      </Alert>
    );
  // A link from "Take the tour" on the site asks for the tour by name.
  const touring = !!readSearch().tour;
  const opening = auto && busy;
  return (
    <Alert
      tone="promo"
      title={
        opening
          ? "Opening the demo…"
          : touring
            ? "Take the two-minute tour."
            : "Just looking? Try the demo."
      }
      aria-label="Demo account"
      aria-busy={opening || undefined}
      action={
        <Button
          size="sm"
          variant="tinted"
          disabled={busy}
          onClick={() => onUse(account)}
        >
          {touring ? "Start the tour" : "Open the demo"}
        </Button>
      }
    >
      Everything is open, the admin panel included, but nothing can be changed.
      A short tour shows the editor, a test and an agent's proposal.
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11px]">
        <dt>Email</dt>
        <dd className="m-0 select-all font-mono text-foreground">
          {account.email}
        </dd>
        <dt>Password</dt>
        <dd className="m-0 select-all font-mono text-foreground">
          {account.password}
        </dd>
      </dl>
    </Alert>
  );
}

function SignIn() {
  const methods = useQuery(authMethodsOptions);
  const intent = authIntent(readSearch().redirect);
  const { sold, samples } = useSoldPlans(intent);
  const signedIn = useSignedIn();
  const emailId = useId();
  const passwordId = useId();
  const [email, setEmail] = useState(readSearch().email);
  const [password, setPassword] = useState("");
  const [useLink, setUseLink] = useState(false);
  // "Sign in with SSO": the email's domain picks the organisation's provider.
  // In the URL, so a provider's error comes back to the same form.
  const useSso =
    (useSearch({ strict: false }) as { method?: string }).method === "sso";
  const [sent, setSent] = useState(false);
  const last = authClient.getLastUsedLoginMethod();
  const adding = new URLSearchParams(window.location.search).has("add");
  const signIn = useMutation({
    mutationFn: async ({
      demo: _demo,
      ...input
    }: {
      email: string;
      password: string;
      demo?: boolean;
    }) => unwrap(await authClient.signIn.email(input)),
    onSuccess: async (data, { demo }) => {
      // A second factor is due: the client plugin moves to /two-factor.
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return;
      await signedIn("email", { demo });
    },
  });
  const magicLink = useMutation({
    mutationFn: async () =>
      unwrap(
        await authClient.signIn.magicLink({
          email,
          callbackURL: signInCallback(
            window.location.origin,
            readSearch().redirect,
          ),
          newUserCallbackURL: newUserCallback(
            window.location.origin,
            readSearch().redirect,
          ),
          errorCallbackURL: `${window.location.origin}/sign-in`,
        }),
      ),
    onSuccess: () => {
      analytics.track("magic_link_requested");
      setSent(true);
    },
  });
  const sso = useMutation({
    mutationFn: async () =>
      unwrap(
        await authClient.signIn.sso({
          email,
          callbackURL: signInCallback(
            window.location.origin,
            readSearch().redirect,
          ),
          newUserCallbackURL: newUserCallback(
            window.location.origin,
            readSearch().redirect,
          ),
          errorCallbackURL: `${window.location.origin}/sign-in?method=sso`,
        }),
      ),
    // On success the client follows the provider's address; this tab leaves.
  });
  // Browsers that support it offer saved passkeys right in the email field.
  // The ref keeps the ceremony from restarting on every render.
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  useEffect(() => {
    if (!methods.data?.passkey) return;
    let cancelled = false;
    void (async () => {
      try {
        if (
          !(await window.PublicKeyCredential?.isConditionalMediationAvailable?.()) ||
          cancelled
        )
          return;
        const result = await authClient.signIn.passkey({ autoFill: true });
        if (!cancelled && result?.data) await signedInRef.current("passkey");
      } catch {
        // Dismissed or unsupported: the form still works.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [methods.data?.passkey]);
  const linkCallbackError = readSearch().error;
  if (sent)
    return (
      <AuthLayout title="Sign in">
        <CheckInbox
          email={email}
          what="a sign-in link"
          expires={linkLifetime(signInLinkMinutes)}
          resending={magicLink.isPending}
          onResend={() => magicLink.mutate()}
          onBack={() => setSent(false)}
        />
      </AuthLayout>
    );
  const error = signIn.error ?? magicLink.error ?? sso.error;
  const ssoRequired =
    error instanceof ApiError && error.code === ssoRequiredCode;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (useSso) sso.mutate();
    else if (useLink) magicLink.mutate();
    else signIn.mutate({ email, password });
  }
  function resetAll() {
    signIn.reset();
    magicLink.reset();
    sso.reset();
  }
  const ssoSearch = (on: boolean) => ({
    redirect: readSearch().redirect,
    email: email || undefined,
    method: on ? ("sso" as const) : undefined,
  });
  return (
    <AuthLayout
      title={
        useSso
          ? "Sign in with SSO"
          : adding
            ? "Add another account"
            : "Welcome back"
      }
      description={
        useSso
          ? "Enter your work email. We'll send you to your organisation's sign-in page, then bring you back."
          : adding
            ? "Sign in to a second account. You can switch between them from your avatar."
            : signInLine(intent, sold, samples)
      }
      footer={
        <>
          New here?{" "}
          <Link
            to="/sign-up"
            search={{ redirect: readSearch().redirect }}
            className="font-[550]"
          >
            Create an account
          </Link>
        </>
      }
    >
      {linkCallbackError &&
        (linkCallbackError === ssoRequiredCode ? (
          <Alert tone="danger">{ssoRequiredMessage}</Alert>
        ) : linkCallbackError === signUpRefusedCode ? (
          <Alert tone="danger">
            That account can't sign up here. If you think it should, get in
            touch with us.
          </Alert>
        ) : linkCallbackError === ssoEmailOutsideDomainCode ? (
          <Alert tone="danger">
            Your identity provider signed you in with an email outside your
            organisation's verified domain. Ask your organisation's owner to
            check its single sign-on settings.
          </Alert>
        ) : useSso ? (
          <Alert tone="danger">
            Single sign-on didn't finish. Try again, or ask your organisation's
            owner to check its single sign-on settings.
          </Alert>
        ) : (
          <Alert tone="danger">
            That link has expired or was already used. Sign in again to get a
            new one.
          </Alert>
        ))}
      {!useSso && (
        <DemoAccount
          busy={signIn.isPending || signIn.isSuccess}
          failed={signIn.isError}
          onUse={(account) => {
            setEmail(account.email);
            setPassword(account.password);
            signIn.mutate({ ...account, demo: true });
          }}
        />
      )}
      <div className="grid gap-4">
        {!useSso && <QuickSignIn mode="sign-in" />}
        <form className="grid gap-4" onSubmit={submit} noValidate={false}>
          {error && (
            <Alert
              tone="danger"
              action={
                ssoRequired ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link
                      to="/sign-in"
                      search={ssoSearch(true)}
                      onClick={resetAll}
                    >
                      Sign in with SSO
                    </Link>
                  </Button>
                ) : undefined
              }
            >
              {friendlyAuthError(error)}
            </Alert>
          )}
          <div className="relative">
            <Field label="Email" htmlFor={emailId}>
              <Input
                id={emailId}
                inputSize="lg"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username webauthn"
                placeholder="you@example.com"
                required
              />
            </Field>
            {!useSso && (last === "email" || last === "magic-link") && (
              <LastUsed />
            )}
          </div>
          {!useLink && !useSso && (
            <Field
              label="Password"
              htmlFor={passwordId}
              labelAction={
                <Link
                  to="/forgot-password"
                  search={{ email: email || undefined }}
                  className="text-[12px]"
                >
                  Forgot password?
                </Link>
              }
            >
              <PasswordInput
                id={passwordId}
                inputSize="lg"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password webauthn"
                required
              />
            </Field>
          )}
          <Button
            type="submit"
            size="lg"
            block
            loading={
              signIn.isPending ||
              magicLink.isPending ||
              sso.isPending ||
              sso.isSuccess
            }
          >
            {useSso
              ? "Continue with SSO"
              : useLink
                ? "Email me a sign-in link"
                : "Sign in"}
          </Button>
          {!useSso && methods.data?.magicLink && (
            <Button
              variant="link"
              className="justify-self-center text-[13px]"
              onClick={() => {
                signIn.reset();
                magicLink.reset();
                setUseLink((value) => !value);
              }}
            >
              {useLink
                ? "Use my password instead"
                : "Email me a link instead — no password"}
            </Button>
          )}
          <Button
            variant="link"
            className="justify-self-center text-[13px]"
            asChild
          >
            <Link to="/sign-in" search={ssoSearch(!useSso)} onClick={resetAll}>
              {useSso ? (
                <>
                  <ArrowLeft />
                  Use another way to sign in
                </>
              ) : (
                <>
                  <Building2 />
                  Sign in with SSO
                </>
              )}
            </Link>
          </Button>
        </form>
      </div>
    </AuthLayout>
  );
}

function SignUp() {
  const navigate = useNavigate();
  const reset = useResetAuthState();
  const intent = authIntent(readSearch().redirect);
  const { sold, samples } = useSoldPlans(intent);
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState(readSearch().email);
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState(false);
  const errors = {
    name: !name.trim()
      ? "Tell us what to call you."
      : name.length > 100
        ? "Use up to 100 characters."
        : null,
    email: z.email().safeParse(email).success
      ? null
      : "Enter a valid email address.",
    password:
      password.length < minPassword
        ? `Use at least ${minPassword} characters.`
        : null,
  };
  const signUp = useMutation({
    mutationFn: async () => {
      const target = readSearch().redirect;
      const back = target ? safeRedirect(target) : undefined;
      // Someone joining the community verifies back into it.
      const after =
        back && joinsCommunity(back) ? back : "/dashboard?verified=1";
      return unwrap(
        await authClient.signUp.email({
          name: name.trim(),
          email,
          password,
          callbackURL: `${window.location.origin}${after}`,
        }),
      );
    },
    onSuccess: async () => {
      analytics.track("auth_flow_completed", {
        action: "sign-up",
        method: "email",
      });
      await reset();
      const target = readSearch().redirect;
      const back = target ? safeRedirect(target) : undefined;
      if (back && joinsCommunity(back)) {
        const destination = new URL(back, window.location.origin);
        await navigate({
          to: destination.pathname,
          search: Object.fromEntries(destination.searchParams),
        });
        return;
      }
      await navigate({ to: "/onboarding", search: { redirect: back } });
    },
  });
  // What they're on the way to (the community, a course, a paid plan's
  // checkout) words the page; anything else gets words that fit any site.
  const copy = signUpCopy(intent, sold, samples);
  return (
    <AuthLayout
      title={copy.title}
      description={copy.description}
      footer={
        <>
          Already have an account?{" "}
          <Link
            to="/sign-in"
            search={{ redirect: readSearch().redirect }}
            className="font-[550]"
          >
            Sign in
          </Link>
        </>
      }
    >
      <div className="grid gap-4">
        <QuickSignIn mode="sign-up" />
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (errors.name || errors.email || errors.password) return;
            signUp.mutate();
          }}
        >
          {signUp.error && (
            <Alert
              tone="danger"
              action={
                signUp.error &&
                "code" in signUp.error &&
                signUp.error.code ===
                  "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" ? (
                  <Button asChild size="sm" variant="secondary">
                    <Link
                      to="/sign-in"
                      search={{ email, redirect: readSearch().redirect }}
                    >
                      Sign in instead
                    </Link>
                  </Button>
                ) : null
              }
            >
              {friendlyAuthError(signUp.error)}
            </Alert>
          )}
          <Field
            label="Name"
            htmlFor={nameId}
            error={touched ? errors.name : null}
          >
            <Input
              id={nameId}
              inputSize="lg"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              placeholder="Ada Lovelace"
              aria-invalid={(touched && !!errors.name) || undefined}
              maxLength={100}
            />
          </Field>
          <Field
            label="Email"
            htmlFor={emailId}
            error={touched ? errors.email : null}
          >
            <Input
              id={emailId}
              inputSize="lg"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              aria-invalid={(touched && !!errors.email) || undefined}
            />
          </Field>
          <Field
            label="Password"
            htmlFor={passwordId}
            error={touched && password.length === 0 ? errors.password : null}
          >
            <PasswordInput
              id={passwordId}
              inputSize="lg"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              aria-invalid={(touched && !!errors.password) || undefined}
            />
            <PasswordStrength password={password} minLength={minPassword} />
          </Field>
          <Button type="submit" size="lg" block loading={signUp.isPending}>
            Create account
          </Button>
          <p className="text-center text-(--fr-text-muted) text-[12px] leading-[1.5]">
            By creating an account you agree to the{" "}
            <Link to="/$" params={{ _splat: "legal/terms" }}>
              Terms
            </Link>{" "}
            and{" "}
            <Link to="/$" params={{ _splat: "legal/privacy" }}>
              Privacy Policy
            </Link>
            .
          </p>
        </form>
        {copy.points.length > 0 && (
          <ul
            aria-label="Good to know"
            className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[12px] text-muted-foreground"
          >
            {copy.points.map((item) => (
              <li key={item} className="flex items-center gap-1.5">
                <Check className="size-3 text-success" strokeWidth={3} />
                {item}
              </li>
            ))}
          </ul>
        )}
      </div>
    </AuthLayout>
  );
}

function ForgotPassword() {
  const emailId = useId();
  const [email, setEmail] = useState(readSearch().email);
  const [sent, setSent] = useState(false);
  const request = useMutation({
    mutationFn: async () =>
      unwrap(
        await authClient.requestPasswordReset({
          email,
          redirectTo: `${window.location.origin}/reset-password`,
        }),
      ),
    onSuccess: () => setSent(true),
  });
  if (sent)
    return (
      <AuthLayout title="Reset your password">
        <CheckInbox
          email={email}
          what="a password reset link (if an account exists)"
          expires={linkLifetime(resetLinkMinutes)}
          resending={request.isPending}
          onResend={() => request.mutate()}
          onBack={() => setSent(false)}
        />
      </AuthLayout>
    );
  return (
    <AuthLayout
      title="Reset your password"
      description="Enter your account's email and we'll send you a link to choose a new password."
      footer={
        <Link
          to="/sign-in"
          className="inline-flex items-center gap-1 font-[550]"
        >
          <ArrowLeft className="size-3" /> Back to sign in
        </Link>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          request.mutate();
        }}
      >
        {request.error && (
          <Alert tone="danger">{friendlyAuthError(request.error)}</Alert>
        )}
        <Field label="Email" htmlFor={emailId}>
          <Input
            id={emailId}
            inputSize="lg"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
            autoFocus
          />
        </Field>
        <Button type="submit" size="lg" block loading={request.isPending}>
          Send reset link
        </Button>
      </form>
    </AuthLayout>
  );
}

function ResetPassword() {
  const passwordId = useId();
  const { token, error } = readSearch();
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const reset = useMutation({
    mutationFn: async () =>
      unwrap(await authClient.resetPassword({ newPassword: password, token })),
    onSuccess: () => {
      analytics.track("auth_flow_completed", { action: "reset-password" });
      setDone(true);
    },
  });
  const invalid = !token || !!error;
  return (
    <AuthLayout
      title={done ? "Password updated" : "Choose a new password"}
      description={
        done
          ? "You can sign in with your new password now."
          : invalid
            ? undefined
            : `Use ${minPassword} or more characters. A short phrase is easier to remember.`
      }
      footer={
        <Link
          to="/sign-in"
          className="inline-flex items-center gap-1 font-[550]"
        >
          <ArrowLeft className="size-3" /> Back to sign in
        </Link>
      }
    >
      {done ? (
        <Button asChild size="lg" block>
          <Link to="/sign-in">
            <ShieldCheck /> Sign in
          </Link>
        </Button>
      ) : invalid ? (
        <Alert
          tone="danger"
          title="This reset link is invalid or expired."
          action={
            <Button asChild size="sm" variant="secondary">
              <Link to="/forgot-password">Get a new reset link</Link>
            </Button>
          }
        >
          Reset links work once and expire after{" "}
          {linkLifetime(resetLinkMinutes)}.
        </Alert>
      ) : (
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (password.length >= minPassword) reset.mutate();
          }}
        >
          {reset.error && (
            <Alert tone="danger">{friendlyAuthError(reset.error)}</Alert>
          )}
          <Field label="New password" htmlFor={passwordId}>
            <PasswordInput
              id={passwordId}
              inputSize="lg"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              minLength={minPassword}
              required
              autoFocus
            />
            <PasswordStrength password={password} minLength={minPassword} />
          </Field>
          <Button type="submit" size="lg" block loading={reset.isPending}>
            Save new password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function AuthForm({ mode }: { mode: Mode }) {
  if (mode === "sign-in") return <SignIn />;
  if (mode === "sign-up") return <SignUp />;
  if (mode === "forgot-password") return <ForgotPassword />;
  return <ResetPassword />;
}
