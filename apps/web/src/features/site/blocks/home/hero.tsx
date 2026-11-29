/*
 * The home hero, measured from the reference's marketplace home: the near-black
 * band under the floating header, three dashed half-rings behind a three-line
 * Tanker title (the middle line pink, with the brand mark on its end), a
 * search box that opens the answers library, four counters whose digits roll
 * into place, and eight pastel circles holding the product's icons round the
 * rings.
 */
import { useRouter } from "@tanstack/react-router";
import { Search } from "lucide-react";
import type { CSSProperties, FormEvent } from "react";
import { toneField, toneOf } from "../../kit/brand";
import { EText, useBlockProp, useEditing } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { RollNumber } from "./shared";

export type HomeHeroProps = {
  title?: string;
  accent?: string;
  titleEnd?: string;
  placeholder?: string;
  button?: string;
  action?: string;
  stats?: { value?: string; label?: string }[];
  orbit?: { icon?: string; tone?: string }[];
};

const delay = (seconds: number) =>
  ({ "--appear-delay": `${seconds}s` }) as CSSProperties;

// The reference's counters slide in at 0.4s, the last at 0.6s.
const statDelay = (index: number, count: number) =>
  index === count - 1 && count > 1 ? 0.6 : 0.4;

/** The brand mark: an orange disc holding the square from the header's logo. */
function HeroMark() {
  return (
    <span aria-hidden="true" className="home-hero-mark">
      <span />
    </span>
  );
}

/** The search box: a real GET form to the answers library (?q=). */
function HeroSearch({ action }: { action: string }) {
  const editing = useEditing();
  const router = useRouter();
  const [placeholder] = useBlockProp<string>("placeholder");
  const [button] = useBlockProp<string>("button");
  function submit(event: FormEvent<HTMLFormElement>) {
    if (editing) {
      event.preventDefault();
      return;
    }
    if (!action.startsWith("/")) return;
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
    router.navigate({
      href: q ? `${action}?q=${encodeURIComponent(q)}` : action,
    });
  }
  return (
    <search className="home-hero-form-wrap">
      <form
        action={action}
        method="get"
        className="home-hero-form"
        onSubmit={submit}
      >
        <label className="home-hero-field">
          <span className="sr-only">{placeholder || "Search"}</span>
          <Search aria-hidden="true" size={24} strokeWidth={1.5} />
          <input
            type="search"
            name="q"
            placeholder={placeholder}
            autoComplete="off"
            maxLength={200}
            className="t-btn"
            readOnly={editing}
          />
        </label>
        <button type="submit" className="home-hero-btn t-btn">
          {editing ? (
            <EText path="button" placeholder="Search" />
          ) : (
            button || "Search"
          )}
        </button>
      </form>
    </search>
  );
}

function HomeHeroView({
  action = "/answers",
  stats = [],
  orbit = [],
}: HomeHeroProps) {
  return (
    <Block className="home-hero">
      <div className="site-wrap">
        <div className="home-hero-box">
          <div aria-hidden="true" className="home-hero-orbit">
            {orbit.slice(0, 8).map((item, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the circles sit by position
                key={i}
                className="home-hero-dot site-appear site-appear-grow"
                data-i={i + 1}
                style={delay((i % 4) * 0.2)}
              >
                <span
                  className="home-hero-dot-inner site-pulse"
                  data-tone={toneOf(item.tone, "pink")}
                >
                  <FeatureIconView name={item.icon ?? "layers"} />
                </span>
              </span>
            ))}
          </div>
          <div className="home-hero-space" />
          <div className="home-hero-wrap">
            <h1 className="home-hero-title t-hero site-appear">
              <EText path="title" className="home-hero-line" />
              <span className="home-hero-line home-hero-accent">
                <EText path="accent" />
                <HeroMark />
              </span>
              <EText path="titleEnd" className="home-hero-line" />
            </h1>
            <HeroSearch action={action} />
            <div className="home-hero-stats">
              {stats.slice(0, 4).map((_, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: counters have no ids
                  key={i}
                  className="home-hero-stat site-appear"
                  style={delay(statDelay(i, Math.min(stats.length, 4)))}
                >
                  <RollNumber
                    path={`stats.${i}.value`}
                    className="home-hero-num t-stat-lg"
                  />
                  <span aria-hidden="true" className="home-hero-rule" />
                  <EText
                    path={`stats.${i}.label`}
                    as="p"
                    className="home-hero-label t-lg"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Block>
  );
}

const fields: Field[] = [
  { type: "text", key: "title", label: "First line" },
  { type: "text", key: "accent", label: "Pink line" },
  { type: "text", key: "titleEnd", label: "Last line" },
  { type: "text", key: "placeholder", label: "Search placeholder" },
  { type: "text", key: "button", label: "Search button" },
  { type: "href", key: "action", label: "Search page" },
  {
    type: "list",
    key: "stats",
    label: "Counters",
    title: "label",
    fields: [
      { type: "text", key: "value", label: "Number" },
      { type: "text", key: "label", label: "Label" },
    ],
    make: () => ({ value: "10", label: "New counter" }),
    max: 4,
  },
  {
    type: "list",
    key: "orbit",
    label: "Circles",
    title: "icon",
    fields: [
      { type: "icon", key: "icon", label: "Icon" },
      toneField("tone", "Colour"),
    ],
    make: () => ({ icon: "sparkles", tone: "pink" }),
    max: 8,
  },
];

export const HomeHero = defineBlock(HomeHeroView, {
  label: "Home hero",
  fields,
});
