import { type ExperimentAllocation, experimentLimits } from "@repo/contracts";

// The statistics behind experiment results and the bandit. Pure functions;
// anything random takes the generator, so tests can fix the sequence.

export type Random = () => number;

export type Arm = {
  id: string;
  weight: number;
  visitors: number;
  conversions: number;
};

const z95 = 1.959963984540054;

/** Wilson score interval for a rate, 95% by default. */
export function wilson(conversions: number, visitors: number, z = z95) {
  if (visitors <= 0) return { low: 0, high: 0 };
  const p = conversions / visitors;
  const z2 = z * z;
  const denominator = 1 + z2 / visitors;
  const centre = p + z2 / (2 * visitors);
  const margin =
    z * Math.sqrt((p * (1 - p)) / visitors + z2 / (4 * visitors ** 2));
  return {
    low: Math.max(0, (centre - margin) / denominator),
    high: Math.min(1, (centre + margin) / denominator),
  };
}

/** The relative change against the control's rate; null when undefined. */
export function uplift(rate: number, controlRate: number) {
  return controlRate > 0 ? rate / controlRate - 1 : null;
}

/** A small seeded generator (mulberry32) for tests and reproducible runs. */
export function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(random: Random) {
  // Box–Muller; 1 - random() keeps the logarithm away from zero.
  const u = 1 - random();
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Gamma(shape, 1) by Marsaglia and Tsang. */
export function sampleGamma(shape: number, random: Random): number {
  if (shape < 1)
    return sampleGamma(shape + 1, random) * (1 - random()) ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(random);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = 1 - random();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

export function sampleBeta(a: number, b: number, random: Random) {
  const x = sampleGamma(a, random);
  const y = sampleGamma(b, random);
  return x / (x + y);
}

// The posterior for an arm's rate with a uniform prior.
const posterior = (arm: Pick<Arm, "visitors" | "conversions">) =>
  [
    1 + arm.conversions,
    1 + Math.max(0, arm.visitors - arm.conversions),
  ] as const;

/**
 * Monte Carlo over the arms' Beta posteriors: the chance each arm is best,
 * and the chance each beats the arm at controlIndex (null for the control).
 */
export function chances(
  arms: Pick<Arm, "visitors" | "conversions">[],
  random: Random,
  draws = 20_000,
  controlIndex = 0,
) {
  const best = arms.map(() => 0);
  const beat = arms.map(() => 0);
  if (arms.length === 0) return { best, beatControl: [] as (number | null)[] };
  const params = arms.map(posterior);
  const sample = arms.map(() => 0);
  for (let draw = 0; draw < draws; draw++) {
    let top = 0;
    for (let index = 0; index < arms.length; index++) {
      const [a, b] = params[index] as readonly [number, number];
      sample[index] = sampleBeta(a, b, random);
      if ((sample[index] as number) > (sample[top] as number)) top = index;
    }
    best[top] = (best[top] as number) + 1;
    const control = sample[controlIndex] as number;
    for (let index = 0; index < arms.length; index++)
      if ((sample[index] as number) > control)
        beat[index] = (beat[index] as number) + 1;
  }
  return {
    best: best.map((count) => count / draws),
    beatControl: beat.map((count, index) =>
      index === controlIndex ? null : count / draws,
    ),
  };
}

/** True while some arm that takes traffic has fewer than minVisitors. */
export function warmingUp(
  arms: Arm[],
  minVisitors: number = experimentLimits.minVisitors,
) {
  return arms.some((arm) => arm.weight > 0 && arm.visitors < minVisitors);
}

function byWeight(arms: Arm[], random: Random) {
  const total = arms.reduce((sum, arm) => sum + Math.max(0, arm.weight), 0);
  if (total <= 0) return arms[0];
  let point = random() * total;
  for (const arm of arms) {
    if (arm.weight <= 0) continue;
    point -= arm.weight;
    if (point < 0) return arm;
  }
  return arms.filter((arm) => arm.weight > 0).at(-1);
}

/**
 * The arm a new visitor gets. Split: by weight. Bandit: by weight until
 * every arm taking traffic has minVisitors, then Thompson sampling, one
 * draw from each arm's posterior, highest wins. Arms with weight 0 never
 * get new visitors.
 */
export function chooseArm(
  arms: Arm[],
  allocation: ExperimentAllocation,
  random: Random,
  minVisitors: number = experimentLimits.minVisitors,
): Arm | undefined {
  if (allocation === "split" || warmingUp(arms, minVisitors))
    return byWeight(arms, random);
  let chosen: Arm | undefined;
  let top = -1;
  for (const arm of arms) {
    if (arm.weight <= 0) continue;
    const [a, b] = posterior(arm);
    const draw = sampleBeta(a, b, random);
    if (draw > top) {
      top = draw;
      chosen = arm;
    }
  }
  return chosen ?? arms[0];
}

export type ArmResult = {
  id: string;
  visitors: number;
  conversions: number;
  rate: number;
  low: number;
  high: number;
  uplift: number | null;
  beatControl: number | null;
  best: number;
  share: number;
};

/**
 * Results for arms in variant order, the first being the control. share is
 * the weight while the test is not running or warming up, and the bandit's
 * chance to be picked (its chance to be best among arms taking traffic)
 * after. A winner is suggested once one arm's chance to be best reaches
 * winnerChance and every arm taking traffic has minVisitors.
 */
export function armResults(
  arms: Arm[],
  options: {
    allocation: ExperimentAllocation;
    running: boolean;
    random: Random;
    draws?: number;
    minVisitors?: number;
    winnerChance?: number;
  },
) {
  const minVisitors = options.minVisitors ?? experimentLimits.minVisitors;
  const winnerChance = options.winnerChance ?? experimentLimits.winnerChance;
  // Only arms taking traffic compete: an arm at weight 0 gets no new
  // visitors, so it is never best, never compared and never suggested.
  const live = arms.filter((arm) => arm.weight > 0);
  const controlLive = (arms[0]?.weight ?? 0) > 0;
  const liveChances = chances(live, options.random, options.draws);
  const best = arms.map((arm) => {
    const index = live.indexOf(arm);
    return index < 0 ? 0 : (liveChances.best[index] as number);
  });
  const beatControl = arms.map((arm) => {
    const index = live.indexOf(arm);
    return index <= 0 || !controlLive
      ? null
      : (liveChances.beatControl[index] ?? null);
  });
  const warm = warmingUp(arms, minVisitors);
  const bandit = options.running && options.allocation === "bandit" && !warm;
  const shares = arms.map((arm, index) =>
    bandit ? (best[index] as number) : Math.max(0, arm.weight) / 100,
  );
  const controlRate = arms[0]?.visitors
    ? (arms[0].conversions as number) / arms[0].visitors
    : 0;
  const results: ArmResult[] = arms.map((arm, index) => {
    const rate = arm.visitors > 0 ? arm.conversions / arm.visitors : 0;
    return {
      id: arm.id,
      visitors: arm.visitors,
      conversions: arm.conversions,
      rate,
      ...wilson(arm.conversions, arm.visitors),
      uplift: index === 0 ? null : uplift(rate, controlRate),
      beatControl: beatControl[index] ?? null,
      best: best[index] as number,
      share: shares[index] as number,
    };
  });
  const enough =
    live.length > 1 && live.every((arm) => arm.visitors >= minVisitors);
  const leader = results.find(
    (result, index) =>
      (arms[index]?.weight ?? 0) > 0 && result.best >= winnerChance,
  );
  return {
    arms: results,
    suggestedWinnerId: enough && leader ? leader.id : null,
  };
}

// Lanczos approximation of ln Γ(z) for z > 0.
const lanczos = [
  676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
  12.507343278686905, -0.13857109526572012, 9.984369578019572e-6,
  1.5056327351493116e-7,
];
function logGamma(z: number): number {
  if (z < 0.5)
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const shifted = z - 1;
  let sum = 0.9999999999998099;
  lanczos.forEach((c, i) => {
    sum += c / (shifted + i + 1);
  });
  const t = shifted + lanczos.length - 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (shifted + 0.5) * Math.log(t) -
    t +
    Math.log(sum)
  );
}

/** The regularised upper incomplete gamma function Q(a, x). */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const front = Math.exp(-x + a * Math.log(x) - logGamma(a));
  if (x < a + 1) {
    // Series for P(a, x).
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 500 && Math.abs(term) > Math.abs(sum) * 1e-15; n++) {
      term *= x / (a + n);
      sum += term;
    }
    return Math.max(0, 1 - sum * front);
  }
  // Continued fraction for Q(a, x) (modified Lentz).
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let n = 1; n < 500; n++) {
    const an = -n * (n - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < 1e-15) break;
  }
  return Math.min(1, front * h);
}

/** P(X ≥ x) for a chi-square distribution with df degrees of freedom. */
export function chiSquareTail(x: number, df: number) {
  return gammaQ(df / 2, x / 2);
}

/**
 * Sample ratio mismatch: the chi-square p-value of each arm's visitors
 * against its weight. A tiny p-value means assignment is broken (redirects,
 * caching, bots, a crash in one arm), so the results can't be trusted. Only
 * arms taking traffic count; null when fewer than two do or no one visited.
 */
export function sampleRatioPValue(
  arms: Pick<Arm, "weight" | "visitors">[],
): number | null {
  const live = arms.filter((arm) => arm.weight > 0);
  const visitors = live.reduce((sum, arm) => sum + arm.visitors, 0);
  const weights = live.reduce((sum, arm) => sum + arm.weight, 0);
  if (live.length < 2 || visitors === 0 || weights === 0) return null;
  const statistic = live.reduce((sum, arm) => {
    const expected = (visitors * arm.weight) / weights;
    return sum + (arm.visitors - expected) ** 2 / expected;
  }, 0);
  return chiSquareTail(statistic, live.length - 1);
}
