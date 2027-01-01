import { test, expect } from "@playwright/test";
import {
  createServer,
  type IncomingMessage,
  type Server,
} from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FetchLike } from "../lib/outbound-webmention-delivery";
import { runOutboundWebmentions } from "../lib/publication-notifications";
import { writeOutboundWebMentionStateIfChanged } from "../lib/outbound-webmentions-file";

const listen = (server: Server): Promise<number> =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Server did not expose a TCP address"));
        return;
      }
      resolve(address.port);
    });
  });

const close = (server: Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.closeAllConnections();
    server.close((error) => (error ? reject(error) : resolve()));
  });

const readBody = (request: IncomingMessage) =>
  new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });

test("sends only new pairs through a local HTTP server and retries failures", async () => {
  const postId = "20260101-integration";
  const requests: { method: string; path: string }[] = [];
  const posts: {
    path: string;
    source: string | null;
    target: string | null;
  }[] = [];
  let failPostStatus = 503;

  const targetServer = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      requests.push({ method: request.method ?? "", path: url.pathname });

      if (
        request.method === "GET" &&
        (url.pathname === "/new" || url.pathname === "/fail")
      ) {
        const endpoint =
          url.pathname === "/new" ? "/webmention-new" : "/webmention-fail";
        response.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          link: `<${endpoint}>; rel="webmention"`,
        });
        response.end("<html><body></body></html>");
        return;
      }

      if (
        request.method === "POST" &&
        (url.pathname === "/webmention-new" ||
          url.pathname === "/webmention-fail")
      ) {
        const params = new URLSearchParams(await readBody(request));
        posts.push({
          path: url.pathname,
          source: params.get("source"),
          target: params.get("target"),
        });
        response.writeHead(
          url.pathname === "/webmention-fail" ? failPostStatus : 202,
        );
        response.end();
        return;
      }

      response.writeHead(404);
      response.end();
    })().catch((error: unknown) => {
      response.writeHead(500);
      response.end(error instanceof Error ? error.message : String(error));
    });
  });

  let sourceUrl = "";
  let legacyTarget = "";
  let newTarget = "";
  let failTarget = "";
  const siteServer = createServer((request, response) => {
    if (request.method === "GET" && request.url === `/posts/${postId}`) {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
      });
      response.end(
        `<html><body><article class="h-entry"><div class="e-content"><a href="${legacyTarget}">legacy</a><a href="${newTarget}">new</a><a href="${failTarget}">fail</a></div></article></body></html>`,
      );
      return;
    }
    response.writeHead(404);
    response.end();
  });

  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "publication-notifications-integration-"),
  );
  const postsDir = path.join(temporaryDirectory, "posts");
  const statePath = path.join(
    temporaryDirectory,
    "lib/data/outbound-webmentions.json",
  );
  fs.mkdirSync(postsDir, { recursive: true });

  let sitePort = 0;
  let targetPort = 0;
  try {
    sitePort = await listen(siteServer);
    targetPort = await listen(targetServer);
    sourceUrl = `http://127.0.0.1:${sitePort}/posts/${postId}`;
    legacyTarget = `http://127.0.0.1:${targetPort}/legacy`;
    newTarget = `http://127.0.0.1:${targetPort}/new`;
    failTarget = `http://127.0.0.1:${targetPort}/fail`;

    fs.writeFileSync(
      path.join(postsDir, `${postId}.md`),
      [
        "---",
        'title: "Integration"',
        "published: '2026-01-01T00:00:00+09:00'",
        "updated: '2026-01-01T00:00:00+09:00'",
        "---",
        `[legacy](${legacyTarget})`,
        `[new](${newTarget})`,
        `[fail](${failTarget})`,
        "",
      ].join("\n"),
      "utf8",
    );
    writeOutboundWebMentionStateIfChanged(
      {
        version: 1,
        entries: [
          {
            source: sourceUrl,
            target: legacyTarget,
            status: "legacy",
          },
        ],
      },
      statePath,
    );

    const localFetch: FetchLike = (input, init) => {
      const url = new URL(input);
      if (url.hostname !== "127.0.0.1") {
        return Promise.reject(
          new Error(`Unexpected external request: ${input}`),
        );
      }
      return fetch(input, init);
    };

    const first = await runOutboundWebmentions({
      postsDir,
      statePath,
      siteUrl: `http://127.0.0.1:${sitePort}`,
      fetchImpl: localFetch,
      verificationAttempts: 2,
      verificationRetryDelayMs: 1,
    });
    expect(first.failures).toHaveLength(1);
    expect(first.failures[0]).toMatchObject({
      source: sourceUrl,
      target: failTarget,
    });
    expect(first.state.entries).toEqual([
      { source: sourceUrl, target: legacyTarget, status: "legacy" },
      {
        source: sourceUrl,
        target: newTarget,
        status: "delivered",
        endpoint: `http://127.0.0.1:${targetPort}/webmention-new`,
      },
    ]);
    expect(requests.some((request) => request.path === "/legacy")).toBe(false);
    expect(
      posts.filter((post) => post.path === "/webmention-new"),
    ).toEqual([
      {
        path: "/webmention-new",
        source: sourceUrl,
        target: newTarget,
      },
    ]);
    expect(
      posts.filter((post) => post.path === "/webmention-fail"),
    ).toEqual([
      {
        path: "/webmention-fail",
        source: sourceUrl,
        target: failTarget,
      },
    ]);

    failPostStatus = 202;
    const second = await runOutboundWebmentions({
      postsDir,
      statePath,
      siteUrl: `http://127.0.0.1:${sitePort}`,
      fetchImpl: localFetch,
      verificationAttempts: 2,
      verificationRetryDelayMs: 1,
    });
    expect(second.failures).toEqual([]);
    expect(second.state.entries).toEqual([
      {
        source: sourceUrl,
        target: failTarget,
        status: "delivered",
        endpoint: `http://127.0.0.1:${targetPort}/webmention-fail`,
      },
      { source: sourceUrl, target: legacyTarget, status: "legacy" },
      {
        source: sourceUrl,
        target: newTarget,
        status: "delivered",
        endpoint: `http://127.0.0.1:${targetPort}/webmention-new`,
      },
    ]);
    expect(
      posts.filter((post) => post.path === "/webmention-new"),
    ).toHaveLength(1);
    expect(
      posts.filter((post) => post.path === "/webmention-fail"),
    ).toHaveLength(2);
    expect(requests.some((request) => request.path === "/legacy")).toBe(false);

    const requestsBeforeThirdRun = requests.length;
    const postsBeforeThirdRun = posts.length;
    const third = await runOutboundWebmentions({
      postsDir,
      statePath,
      siteUrl: `http://127.0.0.1:${sitePort}`,
      fetchImpl: localFetch,
    });
    expect(third.failures).toEqual([]);
    expect(third.stateChanged).toBe(false);
    expect(requests).toHaveLength(requestsBeforeThirdRun);
    expect(posts).toHaveLength(postsBeforeThirdRun);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    await Promise.all([close(siteServer), close(targetServer)]);
  }
});
