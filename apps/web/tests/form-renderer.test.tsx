/*
 * The form as visitors send it (PRD 87, part A): Try again with Turnstile on
 * waits for a fresh token (a token is good for one send) and sends the same
 * attempt, so the server stores it once; a form deleted mid-fill says it's
 * closed; a screen's links do only what that screen can; and a closed form
 * still counts a view, marked closed. Turnstile and the API are stubbed.
 */
import {
  defaultFormScreen,
  defaultFormSettings,
  type FormDefinition,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { submitForm } from "../src/features/forms/api";
import { FormRenderer } from "../src/features/forms/renderer";
import { resolver } from "../src/features/site/resolver";
import { analytics } from "../src/lib/analytics";
import { ApiError } from "../src/lib/auth-client";

vi.mock("../src/features/forms/api", async (original) => ({
  ...(await original<typeof import("../src/features/forms/api")>()),
  submitForm: vi.fn(),
}));
const send = vi.mocked(submitForm);

const definition: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [{ id: "fname", key: "name", type: "text", label: "Name" }],
    },
  ],
  settings: defaultFormSettings,
};

/** Every view is on screen at once. */
class OnScreen {
  constructor(private callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    this.callback(
      [{ isIntersecting: true, target } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

/** Turnstile's widgets, in the order they were drawn. */
let widgets: { callback: (token: string) => void }[] = [];

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", OnScreen);
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  );
  widgets = [];
  window.turnstile = {
    render: (_element, options) => {
      widgets.push(options as (typeof widgets)[number]);
      return `widget-${widgets.length}`;
    },
    remove: vi.fn(),
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  send.mockReset();
  window.turnstile = undefined;
});

function renderForm(props: Partial<ComponentProps<typeof FormRenderer>> = {}) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <FormRenderer
        definition={definition}
        formId="form_1"
        resolver={resolver}
        {...props}
      />
    </QueryClientProvider>,
  );
}

const sentWith = (call: number) =>
  send.mock.calls[call]?.[1] as Parameters<typeof submitForm>[1];

describe("sending a form", () => {
  it("tries again with a fresh Turnstile token and the same attempt", async () => {
    const user = userEvent.setup();
    send
      .mockRejectedValueOnce(new ApiError("Down", 500))
      .mockResolvedValueOnce({ ok: true, id: "sub_1" });
    renderForm({ turnstileSiteKey: "site-key" });

    await user.type(screen.getByLabelText("Name"), "Ada");
    expect(widgets).toHaveLength(1);
    act(() => widgets[0]?.callback("token-1"));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("heading", { name: "Your answers weren't sent" }),
    ).toBeVisible();
    expect(sentWith(0).turnstileToken).toBe("token-1");
    const attempt = sentWith(0).attempt;
    expect(attempt).toMatch(/^[0-9a-f-]{36}$/);
    // The server's fault, not the network's.
    expect(
      screen.getByText(
        "Something went wrong on our side. Try again in a moment.",
      ),
    ).toBeVisible();

    // The spent token is gone: the Error screen draws a new check, and Try
    // again waits for it instead of sending the old one.
    expect(widgets).toHaveLength(2);
    await user.click(screen.getByRole("link", { name: "Try again" }));
    expect(
      screen.getByText("Sending again once the check below is done."),
    ).toBeVisible();
    expect(send).toHaveBeenCalledTimes(1);

    act(() => widgets[1]?.callback("token-2"));
    expect(
      await screen.findByRole("heading", { name: "Thanks, we've got it" }),
    ).toBeVisible();
    expect(send).toHaveBeenCalledTimes(2);
    expect(sentWith(1).turnstileToken).toBe("token-2");
    expect(sentWith(1).attempt).toBe(attempt);
    expect(sentWith(1).answers).toEqual({ name: "Ada" });
  });

  it("starts a new attempt once an answer changes", async () => {
    const user = userEvent.setup();
    send
      .mockRejectedValueOnce(new ApiError("Down", 500))
      .mockResolvedValueOnce({ ok: true, id: "sub_1" });
    renderForm();
    await user.type(screen.getByLabelText("Name"), "Ada");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await user.click(
      await screen.findByRole("link", { name: "Back to your answers" }),
    );
    await user.type(screen.getByLabelText("Name"), " L");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("heading", { name: "Thanks, we've got it" });
    expect(sentWith(1).answers).toEqual({ name: "Ada L" });
    expect(sentWith(1).attempt).not.toBe(sentWith(0).attempt);
  });

  it("says a form deleted while it was filled in is closed", async () => {
    const user = userEvent.setup();
    send.mockRejectedValueOnce(new ApiError("Not found", 404));
    renderForm();
    await user.type(screen.getByLabelText("Name"), "Ada");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByRole("heading", { name: "This form is closed" }),
    ).toBeVisible();
    expect(screen.queryByRole("link", { name: "Try again" })).toBeNull();
  });

  it("ignores a link a screen can't act on", async () => {
    const user = userEvent.setup();
    send.mockResolvedValue({ ok: true, id: "sub_1" });
    const success = defaultFormScreen("success", definition.settings);
    for (const node of Object.values(success))
      if (node.props.href === "#form-reset")
        node.props = { ...node.props, href: "#form-retry", label: "Again" };
    renderForm({ screens: { success } });
    await user.type(screen.getByLabelText("Name"), "Ada");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await user.click(await screen.findByRole("link", { name: "Again" }));
    // Thank you can't send again: nothing happens.
    expect(send).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { name: "Thanks, we've got it" }),
    ).toBeVisible();
  });
});

describe("counting views", () => {
  it("counts a closed form's view, marked closed", async () => {
    const track = vi.spyOn(analytics, "track");
    renderForm({ closed: true });
    await waitFor(() =>
      expect(track).toHaveBeenCalledWith("form_viewed", {
        form: "form_1",
        closed: true,
      }),
    );
  });

  it("counts an open form's view as it was", async () => {
    const track = vi.spyOn(analytics, "track");
    renderForm();
    await waitFor(() =>
      expect(track).toHaveBeenCalledWith("form_viewed", { form: "form_1" }),
    );
  });
});

// PRD 95: rating styles each say what they mean, and Other has a box.
describe("rating styles and Other", () => {
  const survey: FormDefinition = {
    steps: [
      {
        id: "s1",
        fields: [
          {
            id: "fnps",
            key: "nps",
            type: "rating",
            label: "How likely are you to recommend us?",
            min: 0,
            max: 10,
            lowLabel: "Not likely",
            highLabel: "Very likely",
          },
          {
            id: "fface",
            key: "mood",
            type: "rating",
            label: "How was it?",
            style: "faces",
          },
          {
            id: "fthumb",
            key: "helpful",
            type: "rating",
            label: "Was this page helpful?",
            style: "thumbs",
            required: true,
          },
        ],
      },
      {
        id: "s2",
        fields: [
          {
            id: "fheard",
            key: "heard",
            type: "radio",
            label: "How did you hear about us?",
            other: true,
            options: [
              { label: "Search engine", value: "search" },
              { label: "A friend or colleague", value: "friend" },
            ],
          },
        ],
      },
    ],
    settings: defaultFormSettings,
  };

  it("names every point, and thumbs down counts as an answer", async () => {
    const user = userEvent.setup();
    renderForm({ definition: survey });
    const nps = screen.getByRole("group", {
      name: "How likely are you to recommend us?",
    });
    expect(nps.querySelectorAll('input[type="radio"]')).toHaveLength(11);
    expect(screen.getByRole("radio", { name: "0: Not likely" })).toBeVisible();
    expect(
      screen.getByRole("radio", { name: "10: Very likely" }),
    ).toBeVisible();
    expect(screen.getByRole("radio", { name: "7 of 10" })).toBeVisible();
    for (const name of [
      "Very unhappy",
      "Unhappy",
      "Neutral",
      "Happy",
      "Very happy",
    ])
      expect(screen.getByRole("radio", { name })).toBeVisible();
    await user.click(screen.getByRole("radio", { name: "Happy" }));
    expect(screen.getByRole("radio", { name: "Happy" })).toBeChecked();
    // Arrow keys move along a rating, as radios do.
    await user.click(screen.getByRole("radio", { name: "Thumbs up" }));
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Thumbs down" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      await screen.findByRole("group", { name: "How did you hear about us?" }),
    ).toBeVisible();
  });

  it("shows a box for Other, focused, and sends what they typed", async () => {
    const user = userEvent.setup();
    send.mockResolvedValue({ ok: true, id: "sub_1" });
    renderForm({ definition: survey });
    await user.click(screen.getByRole("radio", { name: "Thumbs up" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByLabelText("Other: tell us more")).toBeNull();
    await user.click(await screen.findByRole("radio", { name: "Other" }));
    const box = screen.getByLabelText("Other: tell us more");
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("maxLength", "180");
    await user.type(box, "A podcast ");
    // Back and forward again: the box keeps what they typed.
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const again = await screen.findByLabelText("Other: tell us more");
    expect(again).toHaveValue("A podcast ");
    expect(again).not.toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("heading", { name: "Thanks, we've got it" });
    // As typed: the server tidies it, as it does every answer.
    expect(sentWith(0).answers).toEqual({
      helpful: 1,
      heard: "other:A podcast ",
    });
  });
});
