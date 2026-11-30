/*
 * A form as visitors fill it in (PRD 73), shared by the Form block and the
 * builder's preview. Steps show one at a time with a progress bar; rules
 * show and hide fields as answers change; each step is checked with the
 * same validator the server runs before Next or Send. A failed send keeps
 * every answer, and the server's messages land under their fields. After
 * sending, when sending fails and while it's closed, the form shows its
 * designed screens (PRD 87, part A).
 */
import type { Resolver } from "@craftjs/core";
import {
  checkFormAnswers,
  type FormAnswers,
  type FormDefinition,
  type FormField,
  type FormScreenAction,
  type FormScreens,
  type FormValue,
  formScreenActionsFor,
  formScreenContent,
  formVisibility,
  isContentField,
  isFilled,
  ratingRange,
} from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown, Star } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { analytics } from "../../lib/analytics";
import { ApiError } from "../../lib/auth-client";
import { problem, useFormTimer, visitContext } from "../audience/api";
import { Honeypot, Spinner } from "../audience/fields";
import { ButtonArrow } from "../site/kit/glyph";
import { prefersReducedMotion } from "../site/kit/motion";
import { useOverlayForm } from "../site/overlays/context";
import { clickIds, submitForm } from "./api";
import { FileField, type FileItem } from "./file-field";
import { FormScreen } from "./screen";
import "./forms.css";

export type FormMode = "live" | "preview" | "editing";

type Props = {
  definition: FormDefinition;
  /** The form's id: where answers go and what events name. */
  formId?: string;
  tone?: "light" | "dark";
  /** live posts; preview runs everything but sends nothing; editing is inert. */
  mode?: FormMode;
  turnstileSiteKey?: string | null;
  /** Closed, or over its daily cap: the Closed screen shows instead. */
  closed?: boolean;
  /** The designed screens; a missing one shows its default. */
  screens?: FormScreens | null;
  /**
   * The blocks screens are drawn with (the site's resolver). Needed
   * wherever the form can be sent or closed, so not when editing.
   */
  resolver?: Resolver;
  /** Preview only: a send fails, to show the Error screen. */
  failSends?: boolean;
  /** Editing: the step on the canvas, the selected field and how to pick one. */
  editStep?: string;
  selected?: string | null;
  onSelect?: (fieldId: string) => void;
};

export function FormRenderer({
  definition,
  formId,
  tone = "light",
  mode: asked = "live",
  turnstileSiteKey,
  closed: closedProp = false,
  screens,
  resolver,
  failSends = false,
  editStep,
  selected,
  onSelect,
}: Props) {
  const id = useId();
  // In an overlay (PRD 79, part C), answers name it; its preview sends nothing.
  const overlay = useOverlayForm();
  const mode = asked === "live" && overlay?.preview ? "preview" : asked;
  const root = useRef<HTMLDivElement>(null);
  const elapsed = useFormTimer();
  const [answers, setAnswers] = useState<FormAnswers>(() =>
    defaults(definition),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  // A designed screen in place of the form: after a send, or when it failed.
  const [screen, setScreen] = useState<"success" | "error" | null>(null);
  // The server said it closed while the visitor was filling it in.
  const [closedNow, setClosedNow] = useState(false);
  // A preview's Try again, each time (it fails again while failing is on).
  const [retries, setRetries] = useState(0);
  // Turnstile's token is good for one send: each send spends it, and the
  // widget starts again (a new key) for the next one.
  const [token, setToken] = useState<string>();
  const [widget, setWidget] = useState(0);
  // A send waiting for a token (the check is still running, or wants a click).
  const [queued, setQueued] = useState(false);
  // Turnstile couldn't load or run (a blocker, say): sends go without a
  // token, and the server files them as spam rather than losing them.
  const [checkFailed, setCheckFailed] = useState(false);
  const started = useRef(false);
  const moved = useRef(false);
  const seen = useRef(false);
  // These answers' id: sent again as they are (Try again), it's the same
  // send, so the server stores it once; any change makes a new one.
  const attempt = useRef<string | undefined>(undefined);
  // File fields upload as they're picked; sending waits for them to finish.
  const uploads = useRef(new Map<string, FileItem[]>());
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const uploading = Object.values(busy).some(Boolean);
  const live = mode === "live" && Boolean(formId);
  const needsToken = live && Boolean(turnstileSiteKey) && !checkFailed;
  const settings = definition.settings;

  // Hidden fields read their address parameter once in the browser.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const found: FormAnswers = {};
    for (const field of definition.steps.flatMap((step) => step.fields))
      if (field.type === "hidden" && field.param) {
        const value = params.get(field.param);
        if (value) found[field.key] = value.slice(0, 1000);
      }
    if (Object.keys(found).length)
      setAnswers((current) => ({ ...current, ...found }));
  }, [definition]);

  // Seen once per page view, when most of it is on screen; a closed form
  // counts too, marked closed, so Results show visitors it turned away.
  useEffect(() => {
    if (!live || !root.current || !formId || seen.current) return;
    const node = root.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          seen.current = true;
          analytics.track(
            "form_viewed",
            closedProp ? { form: formId, closed: true } : { form: formId },
          );
          observer.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [live, formId, closedProp]);

  const visible = useMemo(
    () => formVisibility(definition, answers),
    [definition, answers],
  );
  const editing = mode === "editing";
  // The builder shows every step and field; rules only hide them for visitors.
  const building = editing && Boolean(onSelect);
  const steps = building
    ? definition.steps
    : definition.steps.filter((step) => visible.steps.has(step.id));
  const index = building
    ? Math.max(
        steps.findIndex((item) => item.id === editStep),
        0,
      )
    : Math.min(stepIndex, Math.max(steps.length - 1, 0));
  const step = steps[index];
  const last = index >= steps.length - 1;

  // Focus follows the step: re-run when it changes, though it isn't read.
  // A screen moves focus to its own heading.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs per step
  useEffect(() => {
    if (!moved.current || screen) return;
    root.current
      ?.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea")
      ?.focus({ preventScroll: true });
  }, [screen, index]);

  const mutation = useMutation({
    mutationFn: (turnstileToken: string | undefined) =>
      submitForm(formId ?? "", {
        answers: Object.fromEntries(
          Object.entries(answers).filter(([, value]) => value !== undefined),
        ) as Record<string, FormValue>,
        ...visitContext(),
        title: document.title.slice(0, 300),
        locale: navigator.language?.slice(0, 20),
        clickIds: clickIds(),
        nickname:
          root.current?.querySelector<HTMLInputElement>("input[name=nickname]")
            ?.value ?? "",
        elapsedMs: elapsed(),
        turnstileToken,
        ...(overlay ? { overlay: overlay.id } : {}),
        attempt: attempt.current,
      }),
  });

  function set(key: string, value: FormValue | undefined) {
    if (mode === "editing") return;
    attempt.current = undefined;
    setAnswers((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors(({ [key]: _gone, ...rest }) => rest);
    if (!started.current && live && formId && isFilled(value)) {
      started.current = true;
      analytics.track("form_started", { form: formId });
    }
  }

  /** Re-checks one field as the visitor leaves it, once it has something. */
  function blur(field: FormField) {
    if (!isFilled(answers[field.key]) || !step) return;
    const check = checkFormAnswers(definition, answers, { stepId: step.id });
    const message = check.ok ? undefined : check.errors[field.key];
    setErrors((current) => {
      const { [field.key]: _old, ...rest } = current;
      return message ? { ...rest, [field.key]: message } : rest;
    });
  }

  function focusFirst(keys: string[]) {
    const first = keys[0];
    if (!first) return;
    const node = root.current?.querySelector<HTMLElement>(
      `[data-key="${CSS.escape(first)}"] input, [data-key="${CSS.escape(first)}"] select, [data-key="${CSS.escape(first)}"] textarea`,
    );
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({
      block: "center",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "editing" || mutation.isPending || uploading || !step) return;
    const check = checkFormAnswers(definition, answers, { stepId: step.id });
    if (!check.ok) {
      setErrors(check.errors);
      focusFirst(Object.keys(check.errors));
      return;
    }
    setErrors({});
    if (!last) {
      if (live && formId)
        analytics.track("form_step_completed", { form: formId, step: step.id });
      moved.current = true;
      setDirection("forward");
      setStepIndex(index + 1);
      return;
    }
    if (!live) {
      moved.current = true;
      if (failSends) return setScreen("error");
      if (mode === "preview") overlay?.onSubmitted();
      setScreen("success");
      return;
    }
    send();
  }

  /**
   * Sends the answers; a failure shows the Error screen, answers kept. With
   * Turnstile on, it waits for a fresh token first.
   */
  function send() {
    if (needsToken && !token) {
      setQueued(true);
      return;
    }
    setQueued(false);
    setScreen(null);
    attempt.current ??= globalThis.crypto?.randomUUID?.();
    mutation.mutate(token, {
      onSettled: () => {
        setToken(undefined);
        setWidget((value) => value + 1);
      },
      onError: (error) => {
        moved.current = true;
        // Closed (or deleted) while they were filling it in: say so, not
        // "try again".
        if (
          error instanceof ApiError &&
          (error.status === 409 || error.status === 404)
        )
          setClosedNow(true);
        else setScreen("error");
      },
      onSuccess: (result) => {
        if (!result.ok) {
          setErrors(result.errors);
          // Jump back to the first step with a problem.
          const keys = Object.keys(result.errors);
          const at = steps.findIndex((candidate) =>
            candidate.fields.some((field) => keys.includes(field.key)),
          );
          if (at >= 0 && at !== index) {
            setDirection("back");
            setStepIndex(at);
          }
          setTimeout(() => focusFirst(keys), 0);
          return;
        }
        overlay?.onSubmitted();
        if (settings.redirectUrl) {
          window.location.assign(settings.redirectUrl);
          return;
        }
        moved.current = true;
        setScreen("success");
      },
    });
  }

  // The token a queued send waited for has come.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sends once per token
  useEffect(() => {
    if (queued && (token || !needsToken)) send();
  }, [queued, token, needsToken]);

  /** What a screen's form links do: send again, edit, or start over. */
  function act(action: FormScreenAction) {
    if (mode === "editing") return;
    moved.current = true;
    // Each screen's links do only what it can (Try again only on Error).
    if (!screen || !formScreenActionsFor[screen].includes(action)) return;
    if (action === "retry") {
      if (live) send();
      // The preview fails again while its failure is on.
      else {
        setScreen(failSends ? "error" : "success");
        setRetries((count) => count + 1);
      }
      return;
    }
    setQueued(false);
    mutation.reset();
    setScreen(null);
    if (action === "edit") return;
    attempt.current = undefined;
    setAnswers(defaults(definition));
    setErrors({});
    setStepIndex(0);
    uploads.current.clear();
    setBusy({});
    started.current = false;
  }

  const failCheck = useCallback(() => setCheckFailed(true), []);
  const shown = closedProp || closedNow ? "closed" : screen;
  if (shown && resolver)
    return (
      <FormScreen
        // A preview's Try again that fails again shows the screen afresh.
        key={`${shown}:${retries}`}
        ref={root}
        kind={shown}
        content={formScreenContent(shown, screens, settings)}
        resolver={resolver}
        tone={tone}
        announce={moved.current}
        onAction={act}
      >
        {mode === "preview" && shown === "success" && (
          <p className="t-sm pb-4" style={{ color: "var(--fm-faint)" }}>
            Preview: nothing was sent.
          </p>
        )}
        {mode === "preview" && shown === "error" && (
          <p className="t-sm pb-4" style={{ color: "var(--fm-faint)" }}>
            Preview: a failed send, so you can see this screen.
          </p>
        )}
        {shown === "error" && mutation.error && (
          <p className="t-sm pb-4" style={{ color: "var(--fm-faint)" }}>
            {problem(mutation.error)}
          </p>
        )}
        {/* Trying again needs a fresh check; one that wants a click shows here. */}
        {shown === "error" && needsToken && turnstileSiteKey && (
          <>
            {queued && (
              <p
                className="t-sm"
                style={{ color: "var(--fm-muted)" }}
                aria-live="polite"
              >
                Sending again once the check below is done.
              </p>
            )}
            <Turnstile
              key={widget}
              siteKey={turnstileSiteKey}
              onToken={setToken}
              onFail={failCheck}
              tone={tone}
            />
          </>
        )}
      </FormScreen>
    );

  if (!step) return null;
  // Waiting on the check counts as sending.
  const pending = mutation.isPending || queued;
  const disabled = editing;

  return (
    <div ref={root} className="fm" data-tone={tone}>
      {steps.length > 1 && settings.progress !== "none" && (
        <Progress
          kind={settings.progress}
          titles={steps.map((item, at) => item.title || `Step ${at + 1}`)}
          index={index}
        />
      )}
      <form noValidate onSubmit={submit} className="relative">
        <Honeypot />
        <div
          key={step.id}
          className={moved.current ? "fm-step-in" : undefined}
          data-direction={direction}
        >
          {(step.title || step.description) && steps.length > 1 && (
            <div className="mb-6 grid gap-2">
              {step.title && settings.progress === "none" && (
                <h3 className="t-h5" style={{ color: "var(--fm-ink)" }}>
                  {step.title}
                </h3>
              )}
              {step.description && (
                <p className="t-body" style={{ color: "var(--fm-muted)" }}>
                  {step.description}
                </p>
              )}
            </div>
          )}
          <div className="fm-grid">
            {building && step.fields.length === 0 && (
              <p className="fm-cell fm-empty t-sm">
                This step is empty. Add a field from the panel.
              </p>
            )}
            {step.fields.map((field) =>
              !building &&
              (field.type === "hidden" ||
                !visible.fields.has(field.id)) ? null : (
                <div
                  key={field.id}
                  className={editing ? "fm-cell" : "fm-cell aud-in"}
                  data-width={
                    isContentField(field.type) || field.type === "hidden"
                      ? "full"
                      : (field.width ?? "full")
                  }
                  data-key={field.key}
                  data-selected={building ? selected === field.id : undefined}
                >
                  {building && onSelect && (
                    <button
                      type="button"
                      className="fm-pick"
                      aria-label={`Edit ${field.label || field.key}`}
                      aria-pressed={selected === field.id}
                      onClick={() => onSelect(field.id)}
                    />
                  )}
                  {building && (field.showIf || field.type === "hidden") && (
                    <span className="fm-tag">
                      {field.type === "hidden"
                        ? `Hidden · ${field.param ? `?${field.param}=` : field.default || field.key}`
                        : "Shown by a rule"}
                    </span>
                  )}
                  {field.type === "hidden" ? null : (
                    <FieldInput
                      id={`${id}-${field.id}`}
                      field={field}
                      value={answers[field.key]}
                      error={errors[field.key]}
                      disabled={disabled}
                      readOnly={pending}
                      onChange={(value) => set(field.key, value)}
                      onBlur={() => blur(field)}
                      file={
                        field.type === "file"
                          ? {
                              formId,
                              mode,
                              saved: uploads.current.get(field.key),
                              onSave: (items) =>
                                uploads.current.set(field.key, items),
                              onBusy: (on) => {
                                setBusy((current) =>
                                  Boolean(current[field.key]) === on
                                    ? current
                                    : { ...current, [field.key]: on },
                                );
                                // A file on its way answers "Add a file".
                                if (on && errors[field.key])
                                  setErrors(
                                    ({ [field.key]: _gone, ...rest }) => rest,
                                  );
                              },
                            }
                          : undefined
                      }
                    />
                  )}
                </div>
              ),
            )}
          </div>
        </div>
        {last && turnstileSiteKey && live && (
          <Turnstile
            key={widget}
            siteKey={turnstileSiteKey}
            onToken={setToken}
            onFail={failCheck}
            tone={tone}
          />
        )}
        <div className="fm-actions">
          <button
            type="submit"
            aria-busy={pending || uploading || undefined}
            disabled={pending || uploading}
            className="site-btn t-btn justify-center rounded-[32px]"
            data-variant={tone === "dark" ? "light" : "dark"}
          >
            {pending || uploading ? (
              <>
                <Spinner />
                <span>{pending ? "Sending…" : "Uploading…"}</span>
              </>
            ) : (
              <>
                <span>{last ? settings.submitLabel : settings.nextLabel}</span>
                <ButtonArrow />
              </>
            )}
          </button>
          {index > 0 && (
            <button
              type="button"
              className="fm-back t-sm"
              disabled={pending || uploading}
              onClick={() => {
                moved.current = true;
                setErrors({});
                setDirection("back");
                setStepIndex(index - 1);
              }}
            >
              {settings.backLabel}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Answers a form starts with: hidden fields' fixed values. */
function defaults(definition: FormDefinition): FormAnswers {
  const found: FormAnswers = {};
  for (const field of definition.steps.flatMap((step) => step.fields))
    if (field.type === "hidden" && field.default)
      found[field.key] = field.default;
  return found;
}

function Progress({
  kind,
  titles,
  index,
}: {
  kind: "bar" | "steps";
  titles: string[];
  index: number;
}) {
  if (kind === "steps")
    return (
      <ol className="fm-steps t-sm" aria-label="Progress">
        {titles.map((title, at) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: titles can repeat
            key={at}
            data-state={at < index ? "done" : at === index ? "current" : "next"}
            aria-current={at === index ? "step" : undefined}
          >
            <span className="fm-dot">{at + 1}</span>
            <span className="max-sm:sr-only">{title}</span>
          </li>
        ))}
      </ol>
    );
  const percent = Math.round(((index + 1) / titles.length) * 100);
  return (
    <div className="fm-progress t-sm">
      <div className="fm-progress-meta">
        <span style={{ color: "var(--fm-ink)" }}>{titles[index]}</span>
        <span>
          Step {index + 1} of {titles.length}
        </span>
      </div>
      <div
        className="fm-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label="Progress"
      >
        <span style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function FieldInput({
  id,
  field,
  value,
  error,
  disabled,
  readOnly,
  onChange,
  onBlur,
  file,
}: {
  id: string;
  field: FormField;
  value: FormValue | undefined;
  error?: string;
  disabled: boolean;
  readOnly: boolean;
  onChange: (value: FormValue | undefined) => void;
  onBlur: () => void;
  file?: {
    formId?: string;
    mode: FormMode;
    saved?: FileItem[];
    onSave: (items: FileItem[]) => void;
    onBusy: (busy: boolean) => void;
  };
}) {
  if (field.type === "heading")
    return (
      <h3 className="t-h5" style={{ color: "var(--fm-ink)" }}>
        {field.label}
      </h3>
    );
  if (field.type === "paragraph")
    return (
      <p
        className="t-body whitespace-pre-line"
        style={{ color: "var(--fm-muted)" }}
      >
        {field.label}
      </p>
    );
  const errorId = `${id}-error`;
  const helpId = `${id}-help`;
  const described =
    [error ? errorId : null, field.help ? helpId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const aria = {
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": described,
    "aria-required": field.required || undefined,
  };
  const label = (
    <span className="fm-label t-sm">
      {field.label}
      {field.required && (
        <span className="fm-required" aria-hidden="true">
          *
        </span>
      )}
    </span>
  );
  const after = (
    <>
      {field.help && (
        <span id={helpId} className="fm-help t-sm">
          {field.help}
        </span>
      )}
      {error && (
        <span id={errorId} role="alert" className="fm-error t-sm aud-in">
          {error}
        </span>
      )}
    </>
  );
  const text =
    typeof value === "string" || typeof value === "number" ? String(value) : "";

  if (field.type === "file" && file)
    return (
      <FileField
        id={id}
        field={field}
        {...file}
        disabled={disabled || readOnly}
        invalid={Boolean(error)}
        describedBy={described}
        label={label}
        after={after}
        onChange={onChange}
      />
    );

  if (field.type === "checkbox")
    return (
      <div>
        <label className="fm-consent t-sm">
          <input
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
            {...aria}
          />
          <span>
            {field.label}
            {field.required && (
              <span className="fm-required" aria-hidden="true">
                *
              </span>
            )}
          </span>
        </label>
        {after}
      </div>
    );

  if (field.type === "radio" || field.type === "checkboxes") {
    const many = field.type === "checkboxes";
    const picked = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? [value]
        : [];
    return (
      <fieldset {...aria} aria-describedby={described}>
        <legend>{label}</legend>
        <div className="fm-chips t-body">
          {(field.options ?? []).map((option) => (
            <label key={option.value} className="fm-chip">
              <input
                type={many ? "checkbox" : "radio"}
                name={id}
                value={option.value}
                checked={picked.includes(option.value)}
                disabled={disabled}
                onChange={(event) => {
                  if (!many) return onChange(option.value);
                  const next = event.target.checked
                    ? [...picked, option.value]
                    : picked.filter((item) => item !== option.value);
                  onChange(next.length ? next : undefined);
                }}
              />
              {option.label || option.value}
            </label>
          ))}
        </div>
        {after}
      </fieldset>
    );
  }

  if (field.type === "rating") {
    const { min, max } = ratingRange(field);
    const numbers = Array.from({ length: max - min + 1 }, (_, at) => min + at);
    const current =
      typeof value === "number" ? value : value ? Number(value) : null;
    const stars = min === 1 && max <= 5;
    return (
      <fieldset aria-describedby={described}>
        <legend>{label}</legend>
        {stars ? (
          <div className="fm-stars">
            {numbers.map((number) => (
              <label
                key={number}
                className="fm-star"
                data-on={current !== null && number <= current}
                title={`${number} of ${max}`}
              >
                <input
                  type="radio"
                  name={id}
                  value={number}
                  checked={current === number}
                  disabled={disabled}
                  aria-label={`${number} of ${max}`}
                  onChange={() => onChange(number)}
                />
                <Star size={26} fill="currentColor" strokeWidth={0} />
              </label>
            ))}
          </div>
        ) : (
          <div className="fm-scale t-sm">
            {numbers.map((number) => (
              <label key={number} className="fm-chip">
                <input
                  type="radio"
                  name={id}
                  value={number}
                  checked={current === number}
                  disabled={disabled}
                  onChange={() => onChange(number)}
                />
                {number}
              </label>
            ))}
          </div>
        )}
        {(field.lowLabel || field.highLabel) && (
          <div className="fm-scale-ends t-sm">
            <span>{field.lowLabel}</span>
            <span>{field.highLabel}</span>
          </div>
        )}
        {after}
      </fieldset>
    );
  }

  let control: ReactNode;
  const common = {
    id,
    name: field.key,
    disabled,
    readOnly,
    placeholder: field.placeholder ?? "",
    className: "fm-input t-body",
    onBlur,
    ...aria,
  };
  if (field.type === "textarea")
    control = (
      <textarea
        {...common}
        value={text}
        maxLength={field.maxLength ?? 10_000}
        onChange={(event) => onChange(event.target.value || undefined)}
      />
    );
  else if (field.type === "select")
    control = (
      <div className="fm-select">
        <select
          {...common}
          value={text}
          onChange={(event) => onChange(event.target.value || undefined)}
        >
          <option value="">{field.placeholder || "Choose…"}</option>
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label || option.value}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" size={18} />
      </div>
    );
  else
    control = (
      <input
        {...common}
        type={inputType[field.type] ?? "text"}
        inputMode={field.type === "number" ? "decimal" : undefined}
        autoComplete={autoComplete[field.key] ?? autoCompleteByType[field.type]}
        min={field.type === "number" ? field.min : undefined}
        max={field.type === "number" ? field.max : undefined}
        maxLength={
          field.type === "number" || field.type === "date"
            ? undefined
            : (field.maxLength ?? 1000)
        }
        value={text}
        onChange={(event) => onChange(event.target.value || undefined)}
      />
    );
  return (
    <label htmlFor={id} className="flex flex-col">
      {label}
      {control}
      {after}
    </label>
  );
}

const inputType: Partial<Record<FormField["type"], string>> = {
  email: "email",
  phone: "tel",
  number: "number",
  url: "url",
  date: "date",
};
const autoCompleteByType: Partial<Record<FormField["type"], string>> = {
  email: "email",
  phone: "tel",
  url: "url",
};
const autoComplete: Record<string, string> = {
  name: "name",
  full_name: "name",
  first_name: "given-name",
  last_name: "family-name",
  company: "organization",
  job_title: "organization-title",
  country: "country-name",
};

declare global {
  interface Window {
    turnstile?: {
      render: (
        element: HTMLElement,
        options: Record<string, unknown>,
      ) => string;
      remove: (id: string) => void;
    };
  }
}

/** Cloudflare Turnstile, loaded only on forms that need it. */
function Turnstile({
  siteKey,
  onToken,
  onFail,
  tone,
}: {
  siteKey: string;
  onToken: (token: string | undefined) => void;
  /** It couldn't load or run. */
  onFail: () => void;
  tone: "light" | "dark";
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let widget: string | undefined;
    let cancelled = false;
    const mount = () => {
      if (cancelled || !box.current || !window.turnstile) return;
      widget = window.turnstile.render(box.current, {
        sitekey: siteKey,
        theme: tone === "dark" ? "dark" : "light",
        callback: (token: string) => onToken(token),
        "expired-callback": () => onToken(undefined),
        "error-callback": () => {
          onFail();
          return true;
        },
      });
    };
    let script: HTMLScriptElement | null = null;
    if (window.turnstile) mount();
    else {
      const src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script = document.querySelector<HTMLScriptElement>(
        `script[src="${src}"]`,
      );
      if (!script) {
        script = document.createElement("script");
        script.src = src;
        script.async = true;
        document.head.append(script);
      }
      script.addEventListener("load", mount);
      script.addEventListener("error", onFail);
    }
    return () => {
      cancelled = true;
      script?.removeEventListener("load", mount);
      script?.removeEventListener("error", onFail);
      if (widget) window.turnstile?.remove(widget);
    };
  }, [siteKey, onToken, onFail, tone]);
  return <div ref={box} className="mt-6" />;
}
