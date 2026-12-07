import { OTPInput, type SlotProps } from "input-otp";
import { Check, Eye, EyeOff, Minus } from "lucide-react";
import {
  Checkbox as CheckboxPrimitive,
  Label as LabelPrimitive,
  RadioGroup as RadioGroupPrimitive,
  Switch as SwitchPrimitive,
} from "radix-ui";
import {
  type ComponentProps,
  type ReactNode,
  useId,
  useMemo,
  useState,
} from "react";
import { cn } from "../lib/utils";

// Framer's inputs: 30px, a faint fill instead of a border, 7px side padding.
// `lg` inputs (40px, 14px text) are for sign-in, onboarding and checkout.
const field =
  "w-full min-w-0 rounded-md border border-transparent bg-input text-(--fr-input-text) outline-none transition-[border-color,box-shadow,background-color] duration-(--duration-fast) placeholder:text-(--fr-input-placeholder) focus:border-(--fr-input-border-active) disabled:text-(--fr-input-text-disabled) aria-invalid:border-destructive aria-invalid:focus:ring-destructive/15";
const large =
  "h-10 rounded-[10px] border-(--fr-card-border) bg-panel px-3 text-(length:--fr-font-size-lg) shadow-[0_1px_2px_rgb(0_0_0/0.04)] focus:border-tint focus:ring-3 focus:ring-tint/15";

type InputSize = "default" | "lg";

export function Input({
  className,
  type = "text",
  inputSize = "default",
  ...props
}: ComponentProps<"input"> & { inputSize?: InputSize }) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(
        field,
        inputSize === "lg" ? large : "h-7.5 px-[7px] pb-px",
        className,
      )}
      {...props}
    />
  );
}

/** An input with an icon or text fixed at either end. */
export function InputGroup({
  leading,
  trailing,
  className,
  inputSize = "default",
  ...props
}: ComponentProps<"input"> & {
  leading?: ReactNode;
  trailing?: ReactNode;
  inputSize?: InputSize;
}) {
  return (
    <div
      data-slot="input-group"
      className={cn("relative flex w-full items-center", className)}
    >
      {leading && (
        <span className="pointer-events-none absolute left-0 flex h-full items-center pl-2.5 text-(--fr-text-muted) [&_svg]:size-3.5">
          {leading}
        </span>
      )}
      <Input
        inputSize={inputSize}
        className={cn(
          leading && (inputSize === "lg" ? "pl-9" : "pl-7.5"),
          trailing && (inputSize === "lg" ? "pr-11" : "pr-9"),
        )}
        {...props}
      />
      {trailing && (
        <span className="absolute right-0 flex h-full items-center pr-1.5 text-(--fr-text-muted)">
          {trailing}
        </span>
      )}
    </div>
  );
}

/**
 * A password field with a show/hide toggle and a caps-lock warning, so people
 * can check what they typed instead of retyping it.
 */
export function PasswordInput({
  inputSize = "default",
  className,
  onKeyUp,
  ...props
}: Omit<ComponentProps<"input">, "type"> & { inputSize?: InputSize }) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  return (
    <div className={cn("grid gap-1.5", className)}>
      <InputGroup
        inputSize={inputSize}
        type={visible ? "text" : "password"}
        spellCheck={false}
        autoCapitalize="none"
        onKeyUp={(event) => {
          setCapsLock(event.getModifierState?.("CapsLock") ?? false);
          onKeyUp?.(event);
        }}
        trailing={
          <button
            type="button"
            onClick={() => setVisible((value) => !value)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
            className={cn(
              "flex items-center justify-center rounded-sm text-(--fr-text-muted) hover:bg-button hover:text-foreground",
              inputSize === "lg" ? "size-8 [&_svg]:size-4" : "size-6",
            )}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        }
        {...props}
      />
      {capsLock && (
        <span className="text-[11px] text-warning" role="status">
          Caps Lock is on
        </span>
      )}
    </div>
  );
}

const strengthLabels = ["Too short", "Weak", "Fair", "Good", "Strong"];

/** A rough 0–4 score: length first, then variety. The server has the say. */
export function passwordScore(password: string, minLength = 12) {
  if (password.length < minLength) return 0;
  let score = 1;
  if (password.length >= minLength + 4) score++;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) =>
    pattern.test(password),
  ).length;
  if (kinds >= 2) score++;
  if (kinds >= 3 || password.length >= 20) score++;
  return Math.min(4, score);
}

/** Four bars and a word, updated as people type. */
export function PasswordStrength({
  password,
  minLength = 12,
  className,
}: {
  password: string;
  minLength?: number;
  className?: string;
}) {
  const score = useMemo(
    () => passwordScore(password, minLength),
    [password, minLength],
  );
  const tone =
    score <= 1
      ? "bg-destructive"
      : score === 2
        ? "bg-warning"
        : score === 3
          ? "bg-tint"
          : "bg-success";
  const remaining = Math.max(0, minLength - password.length);
  return (
    <div className={cn("grid gap-1.5", className)} aria-live="polite">
      <div className="grid grid-cols-4 gap-1" aria-hidden>
        {[1, 2, 3, 4].map((bar) => (
          <span
            key={bar}
            className={cn(
              "h-1 rounded-full bg-(--fr-input) transition-colors duration-(--duration-base)",
              password && bar <= Math.max(1, score) && tone,
            )}
          />
        ))}
      </div>
      <span className="text-[11px] text-(--fr-text-muted)">
        {!password
          ? `Use ${minLength} or more characters.`
          : remaining > 0
            ? `${remaining} more character${remaining === 1 ? "" : "s"}`
            : `${strengthLabels[score]} password`}
      </span>
    </div>
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(field, "min-h-14 resize-y p-2 leading-[1.6]", className)}
      {...props}
    />
  );
}

export function Label({
  className,
  ...props
}: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex select-none items-center gap-2 text-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** A label stacked over its control, as on Framer's settings cards. */
export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
  labelAction,
  optional,
  find,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
  /** Point the label at a control instead of wrapping it. */
  htmlFor?: string;
  /** Something at the end of the label row, such as "Forgot password?". */
  labelAction?: ReactNode;
  optional?: boolean;
  /** The setting's key, for the admin's ⌘K bar to land on (`data-find`). */
  find?: string;
}) {
  const heading = (
    <span className="flex items-center justify-between gap-2">
      <span className="text-foreground">
        {label}
        {optional && (
          <span className="ml-1.5 text-(--fr-text-muted)">Optional</span>
        )}
      </span>
      {labelAction}
    </span>
  );
  const message = error ? (
    <span className="text-[11px] text-destructive" role="alert">
      {error}
    </span>
  ) : hint ? (
    <span className="text-[11px] text-muted-foreground leading-[1.5]">
      {hint}
    </span>
  ) : null;
  if (htmlFor || labelAction)
    return (
      <div
        data-slot="field"
        data-find={find}
        className={cn("grid gap-2", className)}
      >
        {htmlFor ? (
          <span className="flex items-center justify-between gap-2">
            <label htmlFor={htmlFor} className="block text-foreground">
              {label}
              {optional && (
                <span className="ml-1.5 text-(--fr-text-muted)">Optional</span>
              )}
            </label>
            {labelAction}
          </span>
        ) : (
          heading
        )}
        {children}
        {message}
      </div>
    );
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is a child
    <label
      data-slot="field"
      data-find={find}
      className={cn("grid gap-2", className)}
    >
      {heading}
      {children}
      {message}
    </label>
  );
}

export function Switch({
  className,
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "inline-flex h-4 w-7 shrink-0 items-center rounded-full bg-(--fr-toggle) p-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[state=checked]:bg-tint",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-3 rounded-full bg-white shadow-sm transition-transform duration-(--duration-base) ease-(--ease-out) data-[state=checked]:translate-x-3" />
    </SwitchPrimitive.Root>
  );
}

export function Checkbox({
  className,
  ...props
}: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "group peer inline-flex size-3.5 shrink-0 items-center justify-center rounded-[4px] bg-(--fr-checkbox) shadow-(--fr-checkbox-shadow) outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[state=checked]:bg-tint data-[state=indeterminate]:bg-tint data-[state=checked]:shadow-none data-[state=indeterminate]:shadow-none",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="text-white">
        {/* Some picked: a dash, not a tick. */}
        <Check
          className="size-2.5 group-data-[state=indeterminate]:hidden"
          strokeWidth={3.5}
        />
        <Minus
          className="hidden size-2.5 group-data-[state=indeterminate]:block"
          strokeWidth={3.5}
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

/** A checkbox with its label and an optional line under it. */
export function CheckboxField({
  label,
  description,
  className,
  ...props
}: ComponentProps<typeof CheckboxPrimitive.Root> & {
  label: ReactNode;
  description?: ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <Checkbox id={id} className="mt-px" {...props} />
      <div className="grid gap-0.5">
        <label htmlFor={id} className="block cursor-pointer text-foreground">
          {label}
        </label>
        {description && (
          <span className="text-muted-foreground leading-[1.5]">
            {description}
          </span>
        )}
      </div>
    </div>
  );
}

export const RadioGroup = RadioGroupPrimitive.Root;

/**
 * Options as cards, each with an icon, a title and a line. Better than a
 * select when there are a few choices worth explaining.
 */
export function RadioCards({
  options,
  className,
  columns = 2,
  ...props
}: ComponentProps<typeof RadioGroupPrimitive.Root> & {
  options: {
    value: string;
    label: ReactNode;
    description?: ReactNode;
    icon?: ReactNode;
    badge?: ReactNode;
  }[];
  columns?: 1 | 2 | 3;
}) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-cards"
      className={cn(
        "grid gap-2",
        {
          1: "grid-cols-1",
          2: "grid-cols-1 sm:grid-cols-2",
          3: "grid-cols-1 sm:grid-cols-3",
        }[columns],
        className,
      )}
      {...props}
    >
      {options.map((option) => (
        <RadioGroupPrimitive.Item
          key={option.value}
          value={option.value}
          className="group relative flex items-start gap-2.5 rounded-[10px] border border-(--fr-card-border) bg-panel p-3 text-left shadow-card outline-none transition-[border-color,box-shadow,background-color] duration-(--duration-fast) hover:border-(--fr-text-muted)/40 focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-tint data-[state=checked]:bg-tint-dimmed data-[state=checked]:ring-1 data-[state=checked]:ring-tint"
        >
          {option.icon && (
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-(--fr-input) text-muted-foreground group-data-[state=checked]:bg-tint group-data-[state=checked]:text-white [&_svg]:size-3.5">
              {option.icon}
            </span>
          )}
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex items-center gap-1.5 font-[550] text-foreground">
              {option.label}
              {option.badge}
            </span>
            {option.description && (
              <span className="text-muted-foreground leading-[1.5]">
                {option.description}
              </span>
            )}
          </span>
          <span
            aria-hidden
            className="mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full shadow-(--fr-checkbox-shadow) group-data-[state=checked]:bg-tint group-data-[state=checked]:shadow-none"
          >
            <span className="size-1.5 rounded-full bg-white opacity-0 group-data-[state=checked]:opacity-100" />
          </span>
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  );
}

function OtpSlot({ char, isActive, hasFakeCaret }: SlotProps) {
  return (
    <div
      className={cn(
        "relative flex h-11 w-10 items-center justify-center rounded-[10px] border border-(--fr-card-border) bg-panel font-[550] text-[18px] text-foreground tabular-nums shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-[border-color,box-shadow] duration-(--duration-fast)",
        isActive && "border-tint ring-3 ring-tint/15",
      )}
    >
      {char}
      {hasFakeCaret && (
        <span className="absolute inset-y-3 left-1/2 w-px animate-[in-fade_1s_ease-in-out_infinite_alternate] bg-foreground" />
      )}
    </div>
  );
}

/**
 * Six boxes for a one-time code. Pasting a whole code works, and phones offer
 * the code from a text message (autocomplete="one-time-code").
 */
export function OtpInput({
  length = 6,
  className,
  ...props
}: Omit<
  ComponentProps<typeof OTPInput>,
  "maxLength" | "render" | "children"
> & { length?: number }) {
  const half = Math.ceil(length / 2);
  return (
    <OTPInput
      maxLength={length}
      inputMode="numeric"
      pattern="^[0-9]+$"
      autoComplete="one-time-code"
      containerClassName={cn("flex items-center gap-2", className)}
      render={({ slots }) => (
        <>
          <div className="flex gap-1.5">
            {slots.slice(0, half).map((slot, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed positions
              <OtpSlot key={index} {...slot} />
            ))}
          </div>
          <span aria-hidden className="h-px w-2.5 bg-(--fr-text-muted)" />
          <div className="flex gap-1.5">
            {slots.slice(half).map((slot, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed positions
              <OtpSlot key={index + half} {...slot} />
            ))}
          </div>
        </>
      )}
      {...props}
    />
  );
}

/** An input with fixed text before it, such as a site address. */
export function PrefixedInput({
  prefix,
  trailing,
  inputSize = "default",
  className,
  ...props
}: ComponentProps<"input"> & {
  prefix: ReactNode;
  trailing?: ReactNode;
  inputSize?: InputSize;
}) {
  return (
    <div
      data-slot="prefixed-input"
      className={cn(
        field,
        "flex items-center has-[input:focus]:border-(--fr-input-border-active) has-[input[aria-invalid=true]]:border-destructive",
        inputSize === "lg"
          ? cn(
              large,
              "px-0 has-[input:focus]:border-tint has-[input:focus]:ring-3 has-[input:focus]:ring-tint/15",
            )
          : "h-7.5",
        className,
      )}
    >
      <span
        className={cn(
          "shrink-0 select-none whitespace-nowrap text-(--fr-text-muted)",
          inputSize === "lg" ? "pl-3" : "pl-[7px]",
        )}
      >
        {prefix}
      </span>
      <input
        className="h-full! min-w-0 flex-1 rounded-none! border-0! bg-transparent! py-0! pr-1! pl-0! text-inherit! shadow-none! outline-none!"
        {...props}
      />
      {trailing && (
        <span className="flex shrink-0 items-center pr-2">{trailing}</span>
      )}
    </div>
  );
}
