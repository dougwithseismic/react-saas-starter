/*
 * What a clip's recipe does with the page (PRD 89), the way a person would:
 * a cursor that glides to what it presses (eased, on a slight arc) with a
 * ripple where it clicks, typing at a human pace, smooth scrolling, and
 * held beats to read. Loads and waits happen off camera. Every wobble and
 * pause comes from a generator seeded with the clip's name, so a clip
 * records the same way every time.
 */
import type { Locator, Page } from "@playwright/test";
import type { Recorder } from "./recorder";

/**
 * The cursor and its ripple, drawn into every page above everything. A
 * string, not a function: tsx would wrap a function's inner names in a
 * helper the page doesn't have.
 */
const cursorScript = `(() => {
  const install = () => {
    if (document.getElementById("demo-cursor")) return;
    const style = document.createElement("style");
    style.textContent = \`
      #demo-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647;
        pointer-events: none; will-change: transform; }
      #demo-cursor svg { display: block; width: 26px; height: 26px;
        transform-origin: 4px 3px; transition: transform 120ms ease-out;
        filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.35)); }
      #demo-cursor.down svg { transform: scale(0.86); }
      .demo-ripple { position: fixed; z-index: 2147483646; width: 44px;
        height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
        pointer-events: none; background: rgb(99 102 241 / 0.28);
        box-shadow: 0 0 0 2px rgb(99 102 241 / 0.55);
        animation: demo-ripple 520ms cubic-bezier(0.2, 0.7, 0.3, 1) forwards; }
      @keyframes demo-ripple {
        from { transform: scale(0.3); opacity: 1; }
        to { transform: scale(1.5); opacity: 0; } }\`;
    const cursor = document.createElement("div");
    cursor.id = "demo-cursor";
    cursor.innerHTML =
      '<svg viewBox="0 0 26 26"><path d="M4 3 L4 21 L9 16.5 L12.2 23.5 L15.4 22 L12.3 15.2 L19 15.2 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    // Anything that re-renders the document can drop nodes it didn't make.
    const attach = () => {
      if (!style.isConnected) document.documentElement.append(style);
      if (!cursor.isConnected) document.documentElement.append(cursor);
    };
    const place = (x, y) => {
      attach();
      cursor.style.transform = "translate(" + (x - 4) + "px, " + (y - 3) + "px)";
    };
    // Where it was on the last page, so a new page doesn't move it.
    const remember = (value) => {
      try {
        if (value) sessionStorage.setItem("demo-cursor", value);
        return sessionStorage.getItem("demo-cursor");
      } catch {
        return null;
      }
    };
    const saved = remember(null);
    const at = saved ? saved.split(",").map(Number) : [-60, -60];
    place(at[0], at[1]);
    addEventListener("mousemove", (event) => {
      place(event.clientX, event.clientY);
      remember(event.clientX + "," + event.clientY);
    }, { capture: true, passive: true });
    addEventListener("mousedown", (event) => {
      attach();
      cursor.classList.add("down");
      const ripple = document.createElement("span");
      ripple.className = "demo-ripple";
      ripple.style.left = event.clientX + "px";
      ripple.style.top = event.clientY + "px";
      document.documentElement.append(ripple);
      setTimeout(() => ripple.remove(), 600);
    }, { capture: true, passive: true });
    addEventListener("mouseup", () => cursor.classList.remove("down"), {
      capture: true,
      passive: true,
    });
  };
  if (document.body) install();
  else document.addEventListener("DOMContentLoaded", install);
})();`;

/** A small seeded generator (mulberry32), from the clip's name. */
export function seeded(seed: string) {
  let state = 0;
  for (const char of seed)
    state = (Math.imul(state, 31) + char.charCodeAt(0)) | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

export class Director {
  private x = -60;
  private y = -60;
  private readonly random: () => number;

  constructor(
    readonly page: Page,
    readonly recorder: Recorder,
    readonly origin: string,
    seed: string,
  ) {
    this.random = seeded(seed);
  }

  static async prepare(page: Page) {
    await page.addInitScript({ content: cursorScript });
  }

  /** Opens a path off camera, ready when `ready` shows. */
  async open(path: string, ready: Locator | string) {
    await this.recorder.offCamera(async () => {
      await this.page.goto(new URL(path, this.origin).href, {
        waitUntil: "load",
      });
      await this.ready(ready);
      await this.settle();
    });
  }

  /** Waits off camera for `ready` to show. */
  async waitFor(ready: Locator | string, timeout = 20_000) {
    await this.recorder.offCamera(() => this.ready(ready, timeout));
  }

  private async ready(ready: Locator | string, timeout = 20_000) {
    const locator =
      typeof ready === "string" ? this.page.locator(ready) : ready;
    await locator
      .filter({ visible: true })
      .first()
      .waitFor({ state: "visible", timeout });
  }

  /** Fonts, images in view and a frame or two for layout. */
  async settle() {
    await this.page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter((image) => {
            const box = image.getBoundingClientRect();
            return box.bottom > 0 && box.top < innerHeight && !image.complete;
          })
          .map(
            (image) =>
              new Promise((resolve) => {
                image.addEventListener("load", resolve, { once: true });
                image.addEventListener("error", resolve, { once: true });
              }),
          ),
      );
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    await sleep(250);
  }

  /** A held beat, to read what's on screen. */
  async hold(ms = 1200) {
    await sleep(ms);
  }

  caption(text: string) {
    this.recorder.caption(text);
  }

  poster() {
    this.recorder.poster();
  }

  /** Glides the cursor to a point: eased, on a slight arc. */
  async moveTo(x: number, y: number) {
    // The first time, it comes in from below and to the left.
    const first = this.x < 0;
    const fromX = first ? x - 180 : this.x;
    const fromY = first ? y + 140 : this.y;
    if (first) await this.page.mouse.move(fromX, fromY);
    const distance = Math.hypot(x - fromX, y - fromY);
    if (distance < 2) return;
    const ms = Math.min(1050, Math.max(380, 260 + distance * 0.55));
    const steps = Math.max(12, Math.round(ms / 16));
    const bend = (this.random() < 0.5 ? -1 : 1) * Math.min(48, distance * 0.09);
    const normalX = -(y - fromY) / distance;
    const normalY = (x - fromX) / distance;
    const began = Date.now();
    for (let step = 1; step <= steps; step++) {
      const t = ease(step / steps);
      const arc = Math.sin(Math.PI * t) * bend;
      await this.page.mouse.move(
        fromX + (x - fromX) * t + normalX * arc,
        fromY + (y - fromY) * t + normalY * arc,
      );
      await sleep(began + (ms * step) / steps - Date.now());
    }
    this.x = x;
    this.y = y;
  }

  /**
   * Scrolls smoothly until `target` is in the middle of the screen (in
   * whatever scrolls it: the window, or a panel of its own).
   */
  async scrollTo(target: Locator, block: "center" | "start" = "center") {
    const element = target.filter({ visible: true }).first();
    await element.evaluate((node, where) => {
      node.scrollIntoView({ behavior: "smooth", block: where });
    }, block);
    // Done when it stops moving.
    let last = Number.NaN;
    for (let tries = 0; tries < 40; tries++) {
      await sleep(120);
      const top = (await element.boundingBox())?.y ?? 0;
      if (Math.abs(top - last) < 0.5) break;
      last = top;
    }
    await sleep(160);
  }

  /** Scrolls what's under the middle of the screen by `by` pixels. */
  async scrollBy(by: number) {
    await this.page.evaluate((top) => {
      let node = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      while (node && node !== document.documentElement) {
        const { overflowY } = getComputedStyle(node);
        if (
          (overflowY === "auto" || overflowY === "scroll") &&
          node.scrollHeight > node.clientHeight
        )
          return node.scrollBy({ top, behavior: "smooth" });
        node = node.parentElement;
      }
      window.scrollBy({ top, behavior: "smooth" });
    }, by);
    await sleep(Math.min(1400, 350 + Math.abs(by) * 0.9));
  }

  /** Where on `target` the cursor goes: near its middle, never exactly. */
  private async pointOn(target: Locator) {
    const element = target.filter({ visible: true }).first();
    await element.waitFor({ state: "visible" });
    const inView = await element.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return box.top >= 72 && box.bottom <= innerHeight - 24;
    });
    if (!inView) await this.scrollTo(element);
    const box = await element.boundingBox();
    if (!box) throw new Error("Nothing to point at");
    const jitter = () => (this.random() - 0.5) * 0.24;
    return {
      x: box.x + box.width * (0.5 + jitter()),
      y: box.y + box.height * (0.5 + jitter() * 0.6),
    };
  }

  /** Points at `target` without pressing, as when showing it. */
  async point(target: Locator) {
    const { x, y } = await this.pointOn(target);
    await this.moveTo(x, y);
    await sleep(180 + this.random() * 120);
  }

  /** Glides to `target` and clicks it, with a ripple. */
  async click(target: Locator) {
    await this.point(target);
    await this.page.mouse.down();
    await sleep(70 + this.random() * 40);
    await this.page.mouse.up();
    await sleep(260);
  }

  /** Clicks into a field and types `text` at a person's pace. */
  async type(target: Locator, text: string, { clear = false } = {}) {
    await this.click(target);
    if (clear) {
      await this.page.keyboard.press("ControlOrMeta+A");
      await this.page.keyboard.press("Backspace");
      await sleep(160);
    }
    for (const char of text) {
      await this.page.keyboard.type(char);
      let pause = 45 + this.random() * 75;
      if (char === " ") pause += 30 + this.random() * 40;
      if (/[.,!?]/.test(char)) pause += 120 + this.random() * 120;
      await sleep(pause);
    }
    await sleep(240);
  }

  async press(key: string) {
    await this.page.keyboard.press(key);
    await sleep(220);
  }
}
