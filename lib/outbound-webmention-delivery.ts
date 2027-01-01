import { parse } from "parse5";

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export type OutboundWebMentionHttpOptions = {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxRedirects?: number;
  maxBodyBytes?: number;
  userAgent?: string;
};

export type EndpointDiscoveryResult =
  | { status: "found"; endpoint: string }
  | { status: "unsupported" }
  | { status: "transient"; reason: string };

export type OutboundWebMentionDeliveryResult =
  | { status: "delivered"; endpoint: string }
  | { status: "unsupported" }
  | { status: "rejected"; endpoint: string }
  | { status: "transient"; reason: string };

export type OutboundWebMentionPair = {
  source: string;
  target: string;
};

export type OutboundWebMentionDeliveryOptions =
  OutboundWebMentionHttpOptions & {
    concurrency?: number;
  };

export type HtmlDocumentResult =
  | { status: "ok"; html: string; finalUrl: URL }
  | { status: "transient"; reason: string };

type HtmlNode = {
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: HtmlNode[];
};

type FetchPageResult = {
  response: Response;
  finalUrl: URL;
};

class TransientHttpError extends Error {}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_DELIVERY_CONCURRENCY = 4;
const DEFAULT_USER_AGENT =
  "nawashiro.dev-webmention/1.0 (+https://nawashiro.dev)";
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const isHttpUrl = (url: URL) =>
  url.protocol === "http:" || url.protocol === "https:";

const discardResponseBody = async (response: Response) => {
  try {
    await response.body?.cancel();
  } catch {}
};

const fetchWithTimeout = async (
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TransientHttpError(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      fetchImpl(url, { ...init, signal: controller.signal }),
      timeout,
    ]);
  } catch (error) {
    if (error instanceof TransientHttpError) throw error;
    throw new TransientHttpError(
      `Request failed for ${url}: ${getErrorMessage(error)}`,
    );
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

const fetchPageWithLimits = async (
  targetUrl: URL,
  fetchImpl: FetchLike,
  options: {
    timeoutMs: number;
    maxRedirects: number;
    userAgent: string;
  },
): Promise<FetchPageResult> => {
  let currentUrl = targetUrl;

  for (let redirectCount = 0; ; redirectCount += 1) {
    const response = await fetchWithTimeout(
      fetchImpl,
      currentUrl.toString(),
      {
        method: "GET",
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "User-Agent": options.userAgent,
        },
        redirect: "manual",
      },
      options.timeoutMs,
    );

    if (!REDIRECT_STATUSES.has(response.status)) {
      return { response, finalUrl: currentUrl };
    }

    await discardResponseBody(response);
    const location = response.headers.get("location");
    if (!location) {
      throw new TransientHttpError(
        `Redirect response from ${currentUrl.toString()} has no Location header`,
      );
    }
    if (redirectCount >= options.maxRedirects) {
      throw new TransientHttpError(
        `Too many redirects while fetching ${targetUrl.toString()}`,
      );
    }

    let nextUrl: URL;
    try {
      nextUrl = new URL(location, currentUrl);
    } catch {
      throw new TransientHttpError(
        `Invalid redirect location from ${currentUrl.toString()}`,
      );
    }
    if (!isHttpUrl(nextUrl)) {
      throw new TransientHttpError(
        `Redirected to a non-HTTP(S) URL from ${currentUrl.toString()}`,
      );
    }
    currentUrl = nextUrl;
  }
};

const readResponseText = async (
  response: Response,
  maxBodyBytes: number,
): Promise<string> => {
  const contentLength = response.headers.get("content-length");
  if (contentLength) {
    const declaredLength = Number(contentLength);
    if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
      await discardResponseBody(response);
      throw new TransientHttpError(
        `Response body exceeds ${maxBodyBytes} bytes`,
      );
    }
  }

  const reader = response.body?.getReader();
  if (!reader) {
    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch (error) {
      throw new TransientHttpError(
        `Response body could not be read: ${getErrorMessage(error)}`,
      );
    }
    if (buffer.byteLength > maxBodyBytes) {
      throw new TransientHttpError(
        `Response body exceeds ${maxBodyBytes} bytes`,
      );
    }
    return new TextDecoder().decode(buffer);
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBodyBytes) {
        await reader.cancel();
        throw new TransientHttpError(
          `Response body exceeds ${maxBodyBytes} bytes`,
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof TransientHttpError) throw error;
    throw new TransientHttpError(
      `Response body could not be read: ${getErrorMessage(error)}`,
    );
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
};

const splitOutsideQuotesAndAngles = (
  value: string,
  delimiter: string,
  respectAngles: boolean,
): string[] => {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let angled = false;
  let escaped = false;

  for (const character of value) {
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }
    if (quoted && character === "\\") {
      current += character;
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      current += character;
      continue;
    }
    if (respectAngles && !quoted) {
      if (character === "<") angled = true;
      if (character === ">") angled = false;
    }
    if (character === delimiter && !quoted && !angled) {
      parts.push(current);
      current = "";
      continue;
    }
    current += character;
  }

  if (current) parts.push(current);
  return parts;
};

const parseLinkParameters = (value: string): Map<string, string> => {
  const parameters = new Map<string, string>();

  for (const part of splitOutsideQuotesAndAngles(value, ";", false)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const equalsIndex = trimmed.indexOf("=");
    if (equalsIndex < 0) continue;

    const key = trimmed.slice(0, equalsIndex).trim().toLowerCase();
    let parameterValue = trimmed.slice(equalsIndex + 1).trim();
    if (
      parameterValue.length >= 2 &&
      parameterValue.startsWith('"') &&
      parameterValue.endsWith('"')
    ) {
      parameterValue = parameterValue
        .slice(1, -1)
        .replace(/\\(.)/g, "$1");
    }
    if (!parameters.has(key)) {
      parameters.set(key, parameterValue);
    }
  }

  return parameters;
};

const hasWebMentionRel = (value: string): boolean =>
  value
    .split(/\s+/)
    .filter(Boolean)
    .some((token) => token.toLowerCase() === "webmention");

const resolveEndpoint = (reference: string, baseUrl: URL): string | null => {
  try {
    const resolved = new URL(reference, baseUrl);
    return isHttpUrl(resolved) ? resolved.toString() : null;
  } catch {
    return null;
  }
};

export const findEndpointInLinkHeader = (
  header: string,
  baseUrl: URL,
): string | null => {
  for (const part of splitOutsideQuotesAndAngles(header, ",", true)) {
    const trimmed = part.trim();
    if (!trimmed.startsWith("<")) continue;
    const endIndex = trimmed.indexOf(">");
    if (endIndex < 0) continue;

    const reference = trimmed.slice(1, endIndex).trim();
    const parameters = parseLinkParameters(trimmed.slice(endIndex + 1));
    const rel = parameters.get("rel");
    if (!rel || !hasWebMentionRel(rel)) continue;

    const endpoint = resolveEndpoint(reference, baseUrl);
    if (endpoint) return endpoint;
  }
  return null;
};

const getAttribute = (node: HtmlNode, name: string): string | null => {
  const attribute = node.attrs?.find(
    (candidate) => candidate.name.toLowerCase() === name,
  );
  return attribute ? attribute.value : null;
};

export const findEndpointInHtml = (
  html: string,
  baseUrl: URL,
): string | null => {
  const document = parse(html) as unknown as HtmlNode;
  let endpoint: string | null = null;

  const visit = (node: HtmlNode) => {
    if (endpoint) return;

    if (node.tagName === "link" || node.tagName === "a") {
      const rel = getAttribute(node, "rel");
      const href = getAttribute(node, "href");
      if (rel && href && hasWebMentionRel(rel)) {
        endpoint = resolveEndpoint(href, baseUrl);
        if (endpoint) return;
      }
    }

    for (const child of node.childNodes ?? []) visit(child);
  };

  visit(document);
  return endpoint;
};

export const discoverWebMentionEndpoint = async (
  targetUrl: string,
  options: OutboundWebMentionHttpOptions = {},
): Promise<EndpointDiscoveryResult> => {
  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return { status: "unsupported" };
  }
  if (!isHttpUrl(target)) {
    return { status: "unsupported" };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  try {
    const { response, finalUrl } = await fetchPageWithLimits(
      target,
      fetchImpl,
      { timeoutMs, maxRedirects, userAgent },
    );

    if (response.status < 200 || response.status >= 300) {
      await discardResponseBody(response);
      if (
        response.status === 408 ||
        response.status === 429 ||
        response.status >= 500
      ) {
        return {
          status: "transient",
          reason: `Target responded with HTTP ${response.status}`,
        };
      }
      return { status: "unsupported" };
    }

    const linkHeader = response.headers.get("link");
    if (linkHeader) {
      const endpoint = findEndpointInLinkHeader(linkHeader, finalUrl);
      if (endpoint) {
        await discardResponseBody(response);
        return { status: "found", endpoint };
      }
    }

    const contentType = response.headers.get("content-type");
    if (contentType === null || /html/i.test(contentType)) {
      const html = await readResponseText(response, maxBodyBytes);
      const endpoint = findEndpointInHtml(html, finalUrl);
      return endpoint
        ? { status: "found", endpoint }
        : { status: "unsupported" };
    }

    await discardResponseBody(response);
    return { status: "unsupported" };
  } catch (error) {
    return {
      status: "transient",
      reason:
        error instanceof TransientHttpError
          ? error.message
          : getErrorMessage(error),
    };
  }
};

const isHttpUrlString = (value: string): boolean => {
  try {
    return isHttpUrl(new URL(value));
  } catch {
    return false;
  }
};

export const postWebMention = async (
  endpoint: string,
  source: string,
  target: string,
  options: OutboundWebMentionHttpOptions = {},
): Promise<
  | { status: "delivered"; endpoint: string }
  | { status: "rejected"; endpoint: string }
  | { status: "transient"; reason: string }
> => {
  if (!isHttpUrlString(endpoint)) {
    return { status: "transient", reason: "Invalid Webmention endpoint" };
  }
  if (!isHttpUrlString(source) || !isHttpUrlString(target)) {
    return { status: "transient", reason: "Invalid Webmention source or target" };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  try {
    const response = await fetchWithTimeout(
      fetchImpl,
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": userAgent,
        },
        body: new URLSearchParams({ source, target }).toString(),
        redirect: "manual",
      },
      timeoutMs,
    );
    await discardResponseBody(response);

    if (response.status >= 200 && response.status < 300) {
      return { status: "delivered", endpoint };
    }
    if (
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500
    ) {
      return {
        status: "transient",
        reason: `Webmention endpoint responded with HTTP ${response.status}`,
      };
    }
    if (response.status >= 400 && response.status < 500) {
      return { status: "rejected", endpoint };
    }
    return {
      status: "transient",
      reason: `Unexpected Webmention endpoint response: HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      status: "transient",
      reason:
        error instanceof TransientHttpError
          ? error.message
          : getErrorMessage(error),
    };
  }
};

export const deliverOutboundWebMention = async (
  source: string,
  target: string,
  options: OutboundWebMentionHttpOptions = {},
): Promise<OutboundWebMentionDeliveryResult> => {
  const discovery = await discoverWebMentionEndpoint(target, options);
  if (discovery.status !== "found") return discovery;
  return postWebMention(discovery.endpoint, source, target, options);
};

const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("Concurrency limit must be a positive integer");
  }

  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(limit, items.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    }),
  );

  return results;
};

export const deliverOutboundWebMentions = async (
  pairs: OutboundWebMentionPair[],
  options: OutboundWebMentionDeliveryOptions = {},
): Promise<OutboundWebMentionDeliveryResult[]> => {
  const { concurrency = DEFAULT_DELIVERY_CONCURRENCY, ...httpOptions } =
    options;
  return mapWithConcurrency(pairs, concurrency, (pair) =>
    deliverOutboundWebMention(pair.source, pair.target, httpOptions),
  );
};

export const fetchHtmlDocument = async (
  url: string,
  options: OutboundWebMentionHttpOptions = {},
): Promise<HtmlDocumentResult> => {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return { status: "transient", reason: `Invalid URL: ${url}` };
  }
  if (!isHttpUrl(target)) {
    return { status: "transient", reason: `URL must use HTTP(S): ${url}` };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  try {
    const { response, finalUrl } = await fetchPageWithLimits(
      target,
      fetchImpl,
      { timeoutMs, maxRedirects, userAgent },
    );
    if (response.status !== 200) {
      await discardResponseBody(response);
      return {
        status: "transient",
        reason: `Published page responded with HTTP ${response.status}`,
      };
    }

    const contentType = response.headers.get("content-type");
    if (contentType !== null && !/html/i.test(contentType)) {
      await discardResponseBody(response);
      return {
        status: "transient",
        reason: "Published page response is not HTML",
      };
    }

    const html = await readResponseText(response, maxBodyBytes);
    return { status: "ok", html, finalUrl };
  } catch (error) {
    return {
      status: "transient",
      reason:
        error instanceof TransientHttpError
          ? error.message
          : getErrorMessage(error),
    };
  }
};
