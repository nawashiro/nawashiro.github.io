import { parse } from "parse5";
import {
  fetchHtmlDocument,
  type OutboundWebMentionHttpOptions,
} from "./outbound-webmention-delivery";
import { canonicalizeOutboundUrl } from "./outbound-webmentions";

export type VerifyPublishedLinksOptions = OutboundWebMentionHttpOptions & {
  attempts?: number;
  retryDelayMs?: number;
  sleep?: (milliseconds: number) => Promise<void>;
};

export type VerifyPublishedLinksResult = {
  verifiedTargets: string[];
  failedTargets: { target: string; reason: string }[];
};

type HtmlNode = {
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: HtmlNode[];
};

const DEFAULT_ATTEMPTS = 5;
const DEFAULT_RETRY_DELAY_MS = 1000;

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

const getAttribute = (node: HtmlNode, name: string): string | null => {
  const attribute = node.attrs?.find(
    (candidate) => candidate.name.toLowerCase() === name,
  );
  return attribute ? attribute.value : null;
};

const findContentElement = (node: HtmlNode): HtmlNode | null => {
  if (node.tagName === "div") {
    const classes = (getAttribute(node, "class") ?? "")
      .split(/\s+/)
      .filter(Boolean);
    if (classes.includes("e-content")) return node;
  }

  for (const child of node.childNodes ?? []) {
    const found = findContentElement(child);
    if (found) return found;
  }

  return null;
};

const collectAnchorKeys = (
  node: HtmlNode,
  baseUrl: URL,
  keys: Set<string>,
) => {
  if (node.tagName === "a") {
    const href = getAttribute(node, "href");
    if (href) {
      try {
        const key = canonicalizeOutboundUrl(new URL(href, baseUrl).toString());
        if (key) keys.add(key);
      } catch {}
    }
  }

  for (const child of node.childNodes ?? []) {
    collectAnchorKeys(child, baseUrl, keys);
  }
};

export const verifyPublishedLinks = async (
  sourceUrl: string,
  targets: string[],
  options: VerifyPublishedLinksOptions = {},
): Promise<VerifyPublishedLinksResult> => {
  if (targets.length === 0) {
    return { verifiedTargets: [], failedTargets: [] };
  }

  const {
    attempts = DEFAULT_ATTEMPTS,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    sleep = wait,
    ...httpOptions
  } = options;
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new Error("Verification attempts must be a positive integer");
  }

  const normalizedTargets = targets.map((target) => ({
    target,
    key: canonicalizeOutboundUrl(target),
  }));
  let foundKeys = new Set<string>();
  let lastFailureReason = "Published page has not been verified";

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const page = await fetchHtmlDocument(sourceUrl, httpOptions);

    if (page.status === "ok") {
      const document = parse(page.html) as unknown as HtmlNode;
      const content = findContentElement(document);
      if (!content) {
        foundKeys = new Set();
        lastFailureReason = "Published page does not contain div.e-content";
      } else {
        const keys = new Set<string>();
        collectAnchorKeys(content, page.finalUrl, keys);
        foundKeys = keys;
        lastFailureReason =
          "Published article content does not contain the target URL";

        if (
          normalizedTargets.every(
            ({ key }) => key !== null && foundKeys.has(key),
          )
        ) {
          break;
        }
      }
    } else {
      lastFailureReason = page.reason;
    }

    if (attempt < attempts - 1) {
      await sleep(retryDelayMs);
    }
  }

  const verifiedTargets: string[] = [];
  const failedTargets: { target: string; reason: string }[] = [];
  for (const { target, key } of normalizedTargets) {
    if (key !== null && foundKeys.has(key)) {
      verifiedTargets.push(target);
    } else {
      failedTargets.push({
        target,
        reason: key === null ? "Invalid target URL" : lastFailureReason,
      });
    }
  }

  return { verifiedTargets, failedTargets };
};
