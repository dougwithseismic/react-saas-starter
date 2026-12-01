import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach } from "vitest";

afterEach(() => {
  cleanup();
  globalThis.localStorage?.clear();
});

// A destroyed ProseMirror view with DOM changes still queued flushes them on
// a 20 ms timer it can't cancel, and the flush reads `document`. Waiting it
// out before the file's jsdom is torn down keeps that timer from throwing
// "document is not defined" into the run.
afterAll(() => new Promise((resolve) => setTimeout(resolve, 50)));
