import { test, expect } from "@playwright/test";
import {
  deliverOutboundWebMentions,
  discoverWebMentionEndpoint,
  postWebMention,
  type FetchLike,
} from "../lib/outbound-webmention-delivery";

const htmlResponse = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });

test("discovers a relative endpoint from the Link header", async () => {
  const fetchMock: FetchLike = async () =>
    htmlResponse("<html></html>", {
      link: '<https://other.example/>; rel="other", </wm>; rel="nofollow webmention"',
    });

  await expect(
    discoverWebMentionEndpoint("https://target.example/page", {
      fetchImpl: fetchMock,
    }),
  ).resolves.toEqual({
    status: "found",
    endpoint: "https://target.example/wm",
  });
});

test("discovers endpoints from link and anchor elements in document order", async () => {
  const linkMock: FetchLike = async () =>
    htmlResponse(
      '<html><head><link rel="webmention" href="/from-link"></head><body><a rel="webmention" href="/from-anchor">x</a></body></html>',
    );
  const anchorMock: FetchLike = async () =>
    htmlResponse(
      '<html><body><a rel="webmention" href="wm/anchor">x</a></body></html>',
    );

  await expect(
    discoverWebMentionEndpoint("https://target.example/page", {
      fetchImpl: linkMock,
    }),
  ).resolves.toEqual({
    status: "found",
    endpoint: "https://target.example/from-link",
  });
  await expect(
    discoverWebMentionEndpoint("https://target.example/page", {
      fetchImpl: anchorMock,
    }),
  ).resolves.toEqual({
    status: "found",
    endpoint: "https://target.example/wm/anchor",
  });
});

test("resolves a relative endpoint against the URL after redirects", async () => {
  const fetchMock: FetchLike = async (url) => {
    if (url === "https://example.com/start") {
      return new Response(null, {
        status: 301,
        headers: { location: "/final/page" },
      });
    }
    if (url === "https://example.com/final/page") {
      return htmlResponse(
        '<html><head><link rel="webmention" href="wm"></head></html>',
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  await expect(
    discoverWebMentionEndpoint("https://example.com/start", {
      fetchImpl: fetchMock,
    }),
  ).resolves.toEqual({
    status: "found",
    endpoint: "https://example.com/final/wm",
  });
});

test("reports no endpoint as unsupported", async () => {
  const fetchMock: FetchLike = async () =>
    htmlResponse("<html><body>No endpoint here</body></html>");

  await expect(
    discoverWebMentionEndpoint("https://target.example/page", {
      fetchImpl: fetchMock,
    }),
  ).resolves.toEqual({ status: "unsupported" });
});

test("reports network failures, timeouts, and server errors as transient", async () => {
  const failingFetch: FetchLike = async () => {
    throw new Error("network down");
  };
  const pendingFetch: FetchLike = () => new Promise<Response>(() => {});
  const serverErrorFetch: FetchLike = async () =>
    new Response(null, { status: 503 });

  await expect(
    discoverWebMentionEndpoint("https://target.example/", {
      fetchImpl: failingFetch,
    }),
  ).resolves.toMatchObject({ status: "transient" });
  await expect(
    discoverWebMentionEndpoint("https://target.example/", {
      fetchImpl: pendingFetch,
      timeoutMs: 10,
    }),
  ).resolves.toMatchObject({ status: "transient" });
  await expect(
    discoverWebMentionEndpoint("https://target.example/", {
      fetchImpl: serverErrorFetch,
    }),
  ).resolves.toMatchObject({ status: "transient" });
});

test("enforces redirect and response body limits", async () => {
  let redirectCalls = 0;
  const redirectFetch: FetchLike = async () => {
    redirectCalls += 1;
    return new Response(null, {
      status: 302,
      headers: { location: "/next" },
    });
  };
  const largeBodyFetch: FetchLike = async () =>
    htmlResponse("<html><body>This body is too large</body></html>");

  await expect(
    discoverWebMentionEndpoint("https://target.example/start", {
      fetchImpl: redirectFetch,
      maxRedirects: 2,
    }),
  ).resolves.toMatchObject({ status: "transient" });
  expect(redirectCalls).toBe(3);

  await expect(
    discoverWebMentionEndpoint("https://target.example/", {
      fetchImpl: largeBodyFetch,
      maxBodyBytes: 16,
    }),
  ).resolves.toMatchObject({ status: "transient" });
});

test("posts source and target as a form-encoded request", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchMock: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 202 });
  };

  await expect(
    postWebMention(
      "https://endpoint.example/wm",
      "https://nawashiro.dev/posts/example",
      "https://target.example/page?x=1&y=2",
      { fetchImpl: fetchMock },
    ),
  ).resolves.toEqual({
    status: "delivered",
    endpoint: "https://endpoint.example/wm",
  });

  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://endpoint.example/wm");
  expect(calls[0].init?.method).toBe("POST");
  expect(new Headers(calls[0].init?.headers).get("content-type")).toBe(
    "application/x-www-form-urlencoded",
  );
  const body = new URLSearchParams(String(calls[0].init?.body));
  expect(body.get("source")).toBe("https://nawashiro.dev/posts/example");
  expect(body.get("target")).toBe("https://target.example/page?x=1&y=2");
});

test("classifies POST responses and network failures", async () => {
  for (const status of [400, 403, 404, 422]) {
    const fetchMock: FetchLike = async () =>
      new Response(null, { status });
    await expect(
      postWebMention(
        "https://endpoint.example/wm",
        "https://nawashiro.dev/posts/example",
        "https://target.example/",
        { fetchImpl: fetchMock },
      ),
    ).resolves.toEqual({
      status: "rejected",
      endpoint: "https://endpoint.example/wm",
    });
  }

  for (const status of [408, 429, 500, 503]) {
    const fetchMock: FetchLike = async () =>
      new Response(null, { status });
    await expect(
      postWebMention(
        "https://endpoint.example/wm",
        "https://nawashiro.dev/posts/example",
        "https://target.example/",
        { fetchImpl: fetchMock },
      ),
    ).resolves.toMatchObject({ status: "transient" });
  }

  const failingFetch: FetchLike = async () => {
    throw new Error("connection reset");
  };
  const pendingFetch: FetchLike = () => new Promise<Response>(() => {});
  await expect(
    postWebMention(
      "https://endpoint.example/wm",
      "https://nawashiro.dev/posts/example",
      "https://target.example/",
      { fetchImpl: failingFetch },
    ),
  ).resolves.toMatchObject({ status: "transient" });
  await expect(
    postWebMention(
      "https://endpoint.example/wm",
      "https://nawashiro.dev/posts/example",
      "https://target.example/",
      { fetchImpl: pendingFetch, timeoutMs: 10 },
    ),
  ).resolves.toMatchObject({ status: "transient" });
});

test("delivery limits concurrent fetches", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  let postCount = 0;
  const fetchMock: FetchLike = async (_url, init) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (init?.method === "POST") {
        postCount += 1;
        return new Response(null, { status: 202 });
      }
      return htmlResponse(
        '<html><head><link rel="webmention" href="/wm"></head></html>',
      );
    } finally {
      inFlight -= 1;
    }
  };

  const pairs = Array.from({ length: 6 }, (_, index) => ({
    source: "https://nawashiro.dev/posts/example",
    target: `https://target${index}.example/`,
  }));
  const results = await deliverOutboundWebMentions(pairs, {
    fetchImpl: fetchMock,
    concurrency: 2,
  });

  expect(results.map((result) => result.status)).toEqual(
    Array.from({ length: 6 }, () => "delivered"),
  );
  expect(maxInFlight).toBe(2);
  expect(postCount).toBe(6);
});
