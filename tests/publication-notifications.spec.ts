import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FetchLike } from "../lib/outbound-webmention-delivery";
import {
  readOutboundWebMentionState,
  writeOutboundWebMentionStateIfChanged,
} from "../lib/outbound-webmentions-file";
import type { OutboundWebMentionState } from "../lib/outbound-webmentions";
import { runOutboundWebmentions } from "../lib/publication-notifications";

const siteUrl = "https://site.example";
const postId = "20260101-example";
const source = `${siteUrl}/posts/${postId}`;
const postFileName = `${postId}.md`;
const a = "https://a.example/a";
const b = "https://b.example/b";
const c = "https://c.example/c";
const d = "https://d.example/d";
const bEndpoint = "https://b.example/wm";
const cEndpoint = "https://c.example/wm";

type FetchCall = {
  url: string;
  method: string;
  target: string | null;
  body: string | null;
};

const htmlResponse = (body: string) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

const publicPage = (targets: string[]) =>
  `<html><body><article class="h-entry"><div class="e-content">${targets
    .map((target) => `<a href="${target}">link</a>`)
    .join("")}</div></article></body></html>`;

const postMarkdown = (targets: string[]) =>
  [
    "---",
    'title: "Example"',
    "published: '2026-01-01T00:00:00+09:00'",
    "updated: '2026-01-01T00:00:00+09:00'",
    "---",
    ...targets.map((target) => `[link](${target})`),
    "",
  ].join("\n");

const createWorkspace = (
  posts: Record<string, string>,
  state: OutboundWebMentionState,
) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "publication-notifications-test-"),
  );
  const postsDir = path.join(directory, "posts");
  fs.mkdirSync(postsDir, { recursive: true });
  for (const [fileName, content] of Object.entries(posts)) {
    fs.writeFileSync(path.join(postsDir, fileName), content, "utf8");
  }
  const statePath = path.join(
    directory,
    "lib/data/outbound-webmentions.json",
  );
  writeOutboundWebMentionStateIfChanged(state, statePath);
  return {
    postsDir,
    statePath,
    cleanup: () => fs.rmSync(directory, { recursive: true, force: true }),
  };
};

const recordCall = (
  calls: FetchCall[],
  url: string,
  init?: RequestInit,
): string => {
  const method = init?.method ?? "GET";
  const body = init?.body ? String(init.body) : null;
  const target = body ? new URLSearchParams(body).get("target") : null;
  calls.push({ url, method, target, body });
  return method;
};

test("legacy pairs make no network requests and leave the post untouched", async () => {
  const workspace = createWorkspace(
    { [postFileName]: postMarkdown([a]) },
    {
      version: 1,
      entries: [{ source, target: a, status: "legacy" }],
    },
  );
  const postPath = path.join(workspace.postsDir, postFileName);
  const originalPost = fs.readFileSync(postPath, "utf8");
  let calls = 0;

  try {
    const result = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: async () => {
        calls += 1;
        throw new Error("unexpected request");
      },
    });

    expect(calls).toBe(0);
    expect(result.failures).toEqual([]);
    expect(result.stateChanged).toBe(false);
    expect(result.state).toEqual({
      version: 1,
      entries: [{ source, target: a, status: "legacy" }],
    });
    expect(fs.readFileSync(postPath, "utf8")).toBe(originalPost);
  } finally {
    workspace.cleanup();
  }
});

test("sends only a new pair once and then only links added later", async () => {
  const calls: FetchCall[] = [];
  let liveTargets = [a, b];
  const targets = new Map([
    [b, bEndpoint],
    [c, cEndpoint],
  ]);
  const fetchMock: FetchLike = async (url, init) => {
    const method = recordCall(calls, url, init);
    if (method === "GET" && url === source) {
      return htmlResponse(publicPage(liveTargets));
    }
    if (method === "GET" && targets.has(url)) {
      return htmlResponse(
        '<html><head><link rel="webmention" href="/wm"></head></html>',
      );
    }
    if (method === "POST") {
      const target = new URLSearchParams(String(init?.body)).get("target");
      if (target && targets.get(target) === url) {
        return new Response(null, { status: 202 });
      }
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
  const workspace = createWorkspace(
    { [postFileName]: postMarkdown([a, b]) },
    {
      version: 1,
      entries: [{ source, target: a, status: "legacy" }],
    },
  );
  const postPath = path.join(workspace.postsDir, postFileName);

  try {
    const first = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
    });
    expect(first.failures).toEqual([]);
    expect(first.stateChanged).toBe(true);
    expect(first.state).toEqual({
      version: 1,
      entries: [
        { source, target: a, status: "legacy" },
        { source, target: b, status: "delivered", endpoint: bEndpoint },
      ],
    });
    expect(calls).toEqual([
      { url: source, method: "GET", target: null, body: null },
      { url: b, method: "GET", target: null, body: null },
      { url: bEndpoint, method: "POST", target: b, body: expect.any(String) },
    ]);
    expect(fs.readFileSync(postPath, "utf8")).toBe(postMarkdown([a, b]));

    calls.length = 0;
    const unchanged = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
    });
    expect(calls).toEqual([]);
    expect(unchanged.failures).toEqual([]);
    expect(unchanged.stateChanged).toBe(false);
    expect(unchanged.state).toEqual(first.state);

    fs.writeFileSync(postPath, postMarkdown([a, b, c]), "utf8");
    liveTargets = [a, b, c];
    calls.length = 0;
    const extended = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
    });
    expect(extended.failures).toEqual([]);
    expect(extended.stateChanged).toBe(true);
    expect(extended.state).toEqual({
      version: 1,
      entries: [
        { source, target: a, status: "legacy" },
        { source, target: b, status: "delivered", endpoint: bEndpoint },
        { source, target: c, status: "delivered", endpoint: cEndpoint },
      ],
    });
    expect(calls).toEqual([
      { url: source, method: "GET", target: null, body: null },
      { url: c, method: "GET", target: null, body: null },
      { url: cEndpoint, method: "POST", target: c, body: expect.any(String) },
    ]);
    expect(fs.readFileSync(postPath, "utf8")).toBe(postMarkdown([a, b, c]));
  } finally {
    workspace.cleanup();
  }
});

test("keeps transient failures unrecorded and retries only those pairs", async () => {
  const calls: FetchCall[] = [];
  let cPostStatus = 503;
  const targets = new Map([
    [b, bEndpoint],
    [c, cEndpoint],
  ]);
  const fetchMock: FetchLike = async (url, init) => {
    const method = recordCall(calls, url, init);
    if (method === "GET" && url === source) {
      return htmlResponse(publicPage([b, c]));
    }
    if (method === "GET" && targets.has(url)) {
      return htmlResponse(
        '<html><head><link rel="webmention" href="/wm"></head></html>',
      );
    }
    if (method === "POST") {
      if (url === bEndpoint) return new Response(null, { status: 202 });
      if (url === cEndpoint) {
        return new Response(null, { status: cPostStatus });
      }
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
  const workspace = createWorkspace(
    { [postFileName]: postMarkdown([b, c]) },
    { version: 1, entries: [] },
  );

  try {
    const first = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
      verificationAttempts: 1,
    });
    expect(first.failures).toHaveLength(1);
    expect(first.failures[0]).toMatchObject({ source, target: c });
    expect(first.state.entries).toEqual([
      { source, target: b, status: "delivered", endpoint: bEndpoint },
    ]);
    expect(first.stateChanged).toBe(true);
    expect(readOutboundWebMentionState(workspace.statePath)).toEqual(
      first.state,
    );
    expect(
      calls
        .filter((call) => call.method === "POST")
        .map((call) => call.target)
        .sort(),
    ).toEqual([b, c].sort());

    cPostStatus = 202;
    calls.length = 0;
    const second = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
      verificationAttempts: 1,
    });
    expect(second.failures).toEqual([]);
    expect(second.state.entries).toEqual([
      { source, target: b, status: "delivered", endpoint: bEndpoint },
      { source, target: c, status: "delivered", endpoint: cEndpoint },
    ]);
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(
      calls.find((call) => call.method === "POST")?.target,
    ).toBe(c);
  } finally {
    workspace.cleanup();
  }
});

test("does not send when the published article does not contain the link", async () => {
  const calls: FetchCall[] = [];
  const fetchMock: FetchLike = async (url, init) => {
    const method = recordCall(calls, url, init);
    if (method === "GET" && url === source) {
      return htmlResponse(publicPage([]));
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
  const workspace = createWorkspace(
    { [postFileName]: postMarkdown([d]) },
    { version: 1, entries: [] },
  );
  const postPath = path.join(workspace.postsDir, postFileName);

  try {
    const result = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
      verificationAttempts: 2,
      verificationRetryDelayMs: 5,
      verificationSleep: async () => {},
    });

    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toMatchObject({ source, target: d });
    expect(result.state.entries).toEqual([]);
    expect(result.stateChanged).toBe(false);
    expect(calls).toEqual([
      { url: source, method: "GET", target: null, body: null },
      { url: source, method: "GET", target: null, body: null },
    ]);
    expect(fs.readFileSync(postPath, "utf8")).toBe(postMarkdown([d]));
  } finally {
    workspace.cleanup();
  }
});

test("records unsupported and rejected targets and does not retry them", async () => {
  const calls: FetchCall[] = [];
  const unsupportedTarget = "https://unsupported.example/u";
  const rejectedTarget = "https://rejected.example/r";
  const rejectedEndpoint = "https://rejected.example/wm";
  const fetchMock: FetchLike = async (url, init) => {
    const method = recordCall(calls, url, init);
    if (method === "GET" && url === source) {
      return htmlResponse(publicPage([unsupportedTarget, rejectedTarget]));
    }
    if (method === "GET" && url === unsupportedTarget) {
      return htmlResponse("<html><body>no endpoint</body></html>");
    }
    if (method === "GET" && url === rejectedTarget) {
      return htmlResponse(
        '<html><head><link rel="webmention" href="/wm"></head></html>',
      );
    }
    if (method === "POST" && url === rejectedEndpoint) {
      return new Response(null, { status: 400 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
  const workspace = createWorkspace(
    {
      [postFileName]: postMarkdown([unsupportedTarget, rejectedTarget]),
    },
    { version: 1, entries: [] },
  );

  try {
    const result = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
      verificationAttempts: 1,
    });

    expect(result.failures).toEqual([]);
    expect(result.state.entries).toEqual([
      {
        source,
        target: rejectedTarget,
        status: "rejected",
        endpoint: rejectedEndpoint,
      },
      {
        source,
        target: unsupportedTarget,
        status: "unsupported",
      },
    ]);

    calls.length = 0;
    const second = await runOutboundWebmentions({
      postsDir: workspace.postsDir,
      statePath: workspace.statePath,
      siteUrl,
      fetchImpl: fetchMock,
    });
    expect(calls).toEqual([]);
    expect(second.stateChanged).toBe(false);
  } finally {
    workspace.cleanup();
  }
});
