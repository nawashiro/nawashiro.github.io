import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseOutboundWebMentionState,
  serializeOutboundWebMentionState,
  type OutboundWebMentionEntry,
  type OutboundWebMentionState,
} from "../lib/outbound-webmentions";
import {
  readOutboundWebMentionState,
  writeOutboundWebMentionStateIfChanged,
} from "../lib/outbound-webmentions-file";

const source = "https://nawashiro.dev/posts/example";

const entry = (
  overrides: Partial<OutboundWebMentionEntry>,
): OutboundWebMentionEntry => ({
  source,
  target: "https://target.example/",
  status: "legacy",
  ...overrides,
});

test("outbound state serializes entries deterministically and round-trips", () => {
  const state: OutboundWebMentionState = {
    version: 1,
    entries: [
      entry({ target: "https://z.example/", status: "delivered", endpoint: "https://z.example/wm" }),
      entry({ target: "https://a.example/", status: "unsupported" }),
      entry({ source: "https://nawashiro.dev/posts/other", status: "legacy" }),
      entry({ target: "https://rejected.example/", status: "rejected", endpoint: "https://rejected.example/wm" }),
    ],
  };

  const serialized = serializeOutboundWebMentionState(state);
  const parsed = parseOutboundWebMentionState(JSON.parse(serialized) as unknown);

  expect(serialized.endsWith("\n")).toBe(true);
  expect(parsed).toEqual({
    version: 1,
    entries: [
      entry({ target: "https://a.example/", status: "unsupported" }),
      entry({ target: "https://rejected.example/", status: "rejected", endpoint: "https://rejected.example/wm" }),
      entry({ target: "https://z.example/", status: "delivered", endpoint: "https://z.example/wm" }),
      entry({ source: "https://nawashiro.dev/posts/other", status: "legacy" }),
    ],
  });
  expect(serializeOutboundWebMentionState(parsed)).toBe(serialized);
});

test("outbound state rejects unknown versions, statuses, URLs, and endpoints", () => {
  expect(() =>
    parseOutboundWebMentionState({ version: 2, entries: [] }),
  ).toThrow("version");
  expect(() =>
    parseOutboundWebMentionState({
      version: 1,
      entries: [entry({ status: "failed" as never })],
    }),
  ).toThrow("status");
  expect(() =>
    parseOutboundWebMentionState({
      version: 1,
      entries: [entry({ target: "mailto:someone@example.com" })],
    }),
  ).toThrow("target");
  expect(() =>
    parseOutboundWebMentionState({
      version: 1,
      entries: [entry({ status: "delivered" })],
    }),
  ).toThrow("endpoint");
  expect(() =>
    parseOutboundWebMentionState({
      version: 1,
      entries: [entry({ status: "legacy", endpoint: "https://example.com/wm" })],
    }),
  ).toThrow("endpoint");
});

test("outbound state rejects duplicate normalized pairs", () => {
  expect(() =>
    parseOutboundWebMentionState({
      version: 1,
      entries: [
        entry({ target: "https://target.example/" }),
        entry({ target: "https://target.example" }),
      ],
    }),
  ).toThrow("Duplicate");
});

test("outbound state reader fails when the state file is missing", () => {
  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "outbound-webmention-state-test-"),
  );
  const missing = path.join(temporaryDirectory, "outbound-webmentions.json");

  try {
    expect(() => readOutboundWebMentionState(missing)).toThrow("not found");
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("outbound state writer reports no change for identical canonical data", () => {
  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "outbound-webmention-state-test-"),
  );
  const statePath = path.join(temporaryDirectory, "outbound-webmentions.json");
  const state: OutboundWebMentionState = {
    version: 1,
    entries: [
      entry({ target: "https://b.example/" }),
      entry({ target: "https://a.example/", status: "unsupported" }),
    ],
  };

  try {
    expect(writeOutboundWebMentionStateIfChanged(state, statePath)).toBe(true);
    expect(writeOutboundWebMentionStateIfChanged(state, statePath)).toBe(false);
    expect(readOutboundWebMentionState(statePath)).toEqual({
      version: 1,
      entries: [
        entry({ target: "https://a.example/", status: "unsupported" }),
        entry({ target: "https://b.example/" }),
      ],
    });
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
