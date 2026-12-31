import { test, expect } from "@playwright/test";
import type { FetchLike } from "../lib/outbound-webmention-delivery";
import { verifyPublishedLinks } from "../lib/outbound-webmention-verification";

const source = "https://nawashiro.dev/posts/example";

const htmlResponse = (body: string) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

const page = (content: string, outside = "") =>
  `<html><body>${outside}<article class="h-entry"><div class="e-content">${content}</div></article></body></html>`;

test("verifies targets present in the published article content", async () => {
  const fetchMock: FetchLike = async (url) => {
    expect(url).toBe(source);
    return htmlResponse(
      page(
        '<a href="https://one.example/a">one</a><a href="https://two.example/two">two</a>',
        '<nav><a href="https://nav.example/">nav</a></nav>',
      ),
    );
  };

  await expect(
    verifyPublishedLinks(
      source,
      ["https://one.example/a", "https://two.example/two"],
      { fetchImpl: fetchMock },
    ),
  ).resolves.toEqual({
    verifiedTargets: ["https://one.example/a", "https://two.example/two"],
    failedTargets: [],
  });
});

test("retries until the published content includes the new link", async () => {
  let calls = 0;
  const delays: number[] = [];
  const fetchMock: FetchLike = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response("not found", { status: 404 });
    }
    return htmlResponse(page('<a href="https://new.example/">new</a>'));
  };

  await expect(
    verifyPublishedLinks(source, ["https://new.example/"], {
      fetchImpl: fetchMock,
      attempts: 2,
      retryDelayMs: 25,
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
    }),
  ).resolves.toEqual({
    verifiedTargets: ["https://new.example/"],
    failedTargets: [],
  });
  expect(calls).toBe(2);
  expect(delays).toEqual([25]);
});

test("leaves a missing link unverified after the attempt limit", async () => {
  let calls = 0;
  const fetchMock: FetchLike = async () => {
    calls += 1;
    return htmlResponse(page('<a href="https://old.example/">old</a>'));
  };

  const result = await verifyPublishedLinks(
    source,
    ["https://new.example/"],
    {
      fetchImpl: fetchMock,
      attempts: 3,
      retryDelayMs: 5,
      sleep: async () => {},
    },
  );

  expect(calls).toBe(3);
  expect(result.verifiedTargets).toEqual([]);
  expect(result.failedTargets).toEqual([
    {
      target: "https://new.example/",
      reason: "Published article content does not contain the target URL",
    },
  ]);
});

test("does not verify links that are only outside div.e-content", async () => {
  const fetchMock: FetchLike = async () =>
    htmlResponse(
      page(
        '<a href="https://inside.example/">inside</a>',
        '<nav><a href="https://outside.example/">outside</a></nav><p><a href="https://outside.example/">again</a></p>',
      ),
    );

  const result = await verifyPublishedLinks(
    source,
    ["https://outside.example/", "https://inside.example/"],
    {
      fetchImpl: fetchMock,
      attempts: 2,
      retryDelayMs: 0,
      sleep: async () => {},
    },
  );

  expect(result.verifiedTargets).toEqual(["https://inside.example/"]);
  expect(result.failedTargets).toEqual([
    {
      target: "https://outside.example/",
      reason: "Published article content does not contain the target URL",
    },
  ]);
});
