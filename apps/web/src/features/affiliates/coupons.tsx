/*
 * Coupon codes (PRD 45): a code like ADA20 for podcasts and video, where a
 * link can't be clicked. A customer who types it at checkout gets the group's
 * discount and is credited to the affiliate, cookie or not. Affiliates manage
 * their own here; admins manage anyone's with the same panel.
 */
import {
  type AffiliateCoupon,
  type CouponList,
  couponCodeSchema,
  couponListSchema,
  describeDiscount,
} from "@repo/contracts";
import { Badge, Button, Panel, Switch } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { QueryError } from "../../components/query-state";
import { api, post } from "../../lib/api";
import { formatCount } from "./copy";
import { CopyButton } from "./links";

const couponsKey = (basePath: string) => ["affiliates", "coupons", basePath];

/**
 * A code to offer: the affiliate's name in capitals with the discount (ADA20),
 * or with where it'll be said (ADAPOD, ADAYT) once that one is made.
 */
export function suggestCode(
  code: string | null,
  percentOff: number,
  taken: string[] = [],
) {
  // Referral codes are a name and a random tail (ada-1f2e3d): keep the name.
  const name = (code ?? "").split("-")[0] ?? "";
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const stem = letters.slice(0, 12) || "SAVE";
  const options = [percentOff, "POD", "YT", "LIVE", "VIP"].map(
    (end) => `${stem}${end}`,
  );
  return options.find((option) => !taken.includes(option)) ?? "";
}

function CouponCard({
  coupon,
  busy,
  offOnly,
  onToggle,
}: {
  coupon: AffiliateCoupon;
  busy: boolean;
  // A code can be turned off but not on (the affiliate isn't approved).
  offOnly: boolean;
  onToggle: (active: boolean) => void;
}) {
  return (
    <li
      className="grid content-start gap-2 rounded-(--fr-radius-card) border border-border border-dashed bg-(--fr-card) p-3"
      aria-label={coupon.code}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`font-[600] font-mono text-[18px] tracking-[0.06em] ${coupon.active ? "text-foreground" : "text-(--fr-text-muted) line-through"}`}
        >
          {coupon.code}
        </span>
        <CopyButton text={coupon.code} label="Copy" variant="ghost" />
      </div>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        {describeDiscount(coupon.discount)}
        {" · "}
        {formatCount(coupon.customers)} customer
        {coupon.customers === 1 ? "" : "s"}
      </p>
      <div className="flex items-center justify-between gap-2">
        {coupon.active ? (
          <Badge variant="success">Working</Badge>
        ) : (
          <Badge variant="neutral">Turned off</Badge>
        )}
        <Switch
          aria-label={`${coupon.code} works at checkout`}
          checked={coupon.active}
          disabled={busy || (offOnly && !coupon.active)}
          onCheckedChange={onToggle}
        />
      </div>
    </li>
  );
}

export function CouponsPanel({
  basePath,
  code,
  admin = false,
  frozen = false,
}: {
  // /api/affiliates/me/coupons, or an admin's path for one affiliate.
  basePath: string;
  // The affiliate's referral code, to suggest a first coupon code from.
  code: string | null;
  admin?: boolean;
  // The affiliate isn't approved: their codes stay off and none can be made.
  frozen?: boolean;
}) {
  const inputId = useId();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: couponsKey(basePath),
    queryFn: ({ signal }) => api(basePath, couponListSchema, signal),
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const settle = (done: string) => (list: CouponList) => {
    queryClient.setQueryData(couponsKey(basePath), list);
    setError("");
    setMessage(done);
  };
  const fail = (failure: Error) => {
    setMessage("");
    setError(failure.message);
  };
  const create = useMutation({
    mutationFn: (value: string) =>
      post(basePath, couponListSchema, { code: value }),
    onSuccess: (list, value) => {
      setDraft("");
      settle(`${value} works at checkout now.`)(list);
    },
    onError: fail,
  });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      post(
        `${basePath}/${encodeURIComponent(id)}`,
        couponListSchema,
        { active },
        "PATCH",
      ),
    onSuccess: (list, { active }) =>
      settle(active ? "Code turned on." : "Code turned off.")(list),
    onError: fail,
  });
  const busy = create.isPending || toggle.isPending;
  const data = query.data;
  if (query.error && !data)
    return (
      <section className="wide" aria-label="Coupon codes">
        <Panel title="Coupon codes">
          <QueryError error={query.error} retry={() => void query.refetch()} />
        </Panel>
      </section>
    );
  if (!data) return null;
  const { coupons, discount, limit, available } = data;
  const full = coupons.length >= limit;
  const taken = coupons.map((coupon) => coupon.code);
  const value =
    draft ??
    (coupons.length === 0 && discount
      ? suggestCode(code, discount.percentOff, taken)
      : "");
  const preview = couponCodeSchema.safeParse(value);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!preview.success) {
      setError(preview.error.issues[0]?.message ?? "Check the code");
      return;
    }
    setMessage("");
    create.mutate(preview.data);
  };
  const who = admin ? "their" : "your";
  return (
    <section className="wide" aria-label="Coupon codes">
      <Panel title="Coupon codes">
        <p className="helper">
          For podcasts and video, where nobody can click a link. Whoever types{" "}
          {who} code at checkout
          {discount ? ` gets ${describeDiscount(discount)}` : ""} and is
          credited to {admin ? "them" : "you"}, even without {who} link.
        </p>
        {coupons.length > 0 && (
          <ul className="grid grid-cols-3 gap-2.5 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {coupons.map((coupon) => (
              <CouponCard
                key={coupon.id}
                coupon={coupon}
                busy={busy}
                offOnly={frozen}
                onToggle={(active) => toggle.mutate({ id: coupon.id, active })}
              />
            ))}
          </ul>
        )}
        {frozen ? (
          <p>Codes stay off while the affiliate isn't approved.</p>
        ) : !available ? (
          <p>Coupon codes turn on once Stripe is set up.</p>
        ) : !discount ? (
          <p>
            {admin
              ? "Their group has no coupon discount. Set one in the group's settings to make codes."
              : "Your group doesn't offer coupon codes yet."}
          </p>
        ) : full ? (
          <p>
            That's all {limit} codes. Turn one off rather than making another.
          </p>
        ) : (
          <form noValidate onSubmit={submit} className="grid gap-2 pt-3">
            <label htmlFor={inputId}>
              {coupons.length ? "Another code" : "Your first code"}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={inputId}
                name="code"
                value={value}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={20}
                autoComplete="off"
                spellCheck={false}
                className="max-w-[240px] font-mono uppercase tracking-[0.06em]"
                placeholder={suggestCode(code, discount.percentOff, taken)}
              />
              <Button type="submit" disabled={busy || !value}>
                Make code
              </Button>
            </div>
            <p className="helper" aria-live="polite">
              {preview.success
                ? `Customers type ${preview.data} at checkout for ${describeDiscount(discount)}. ${coupons.length} of ${limit} codes used.`
                : "3 to 20 letters or digits. Short and easy to say out loud works best."}
            </p>
          </form>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="helper" role="status">
            {message}
          </p>
        )}
      </Panel>
    </section>
  );
}
