import fs from "node:fs";
import path from "node:path";
import { extractPostLinks } from "./post-links";
import {
  deliverOutboundWebMentions,
  type FetchLike,
  type OutboundWebMentionHttpOptions,
} from "./outbound-webmention-delivery";
import { verifyPublishedLinks } from "./outbound-webmention-verification";
import {
  outboundPairKey,
  sortOutboundWebMentionEntries,
  type OutboundWebMentionEntry,
  type OutboundWebMentionState,
} from "./outbound-webmentions";
import {
  OUTBOUND_WEBMENTION_STATE_PATH,
  readOutboundWebMentionState,
  writeOutboundWebMentionStateIfChanged,
} from "./outbound-webmentions-file";
import { getPostCanonicalUrl, resolveSiteUrl } from "./site-url";

export type PublicationNotificationFailure = {
  source: string;
  target: string;
  reason: string;
};

export type RunOutboundWebmentionsOptions = {
  postsDir?: string;
  statePath?: string;
  siteUrl?: string;
  fetchImpl?: FetchLike;
  concurrency?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  maxBodyBytes?: number;
  userAgent?: string;
  verificationAttempts?: number;
  verificationRetryDelayMs?: number;
  verificationSleep?: (milliseconds: number) => Promise<void>;
};

export type RunOutboundWebmentionsResult = {
  state: OutboundWebMentionState;
  failures: PublicationNotificationFailure[];
  stateChanged: boolean;
};

export async function runOutboundWebmentions(
  options: RunOutboundWebmentionsOptions = {},
): Promise<RunOutboundWebmentionsResult> {
  const postsDir = options.postsDir ?? path.join(process.cwd(), "posts");
  const statePath = options.statePath ?? OUTBOUND_WEBMENTION_STATE_PATH;
  const siteUrl = resolveSiteUrl(options.siteUrl);

  const state = readOutboundWebMentionState(statePath);
  const entries = new Map<string, OutboundWebMentionEntry>();
  for (const entry of state.entries) {
    const key = outboundPairKey(entry.source, entry.target);
    if (key) entries.set(key, entry);
  }

  const httpOptions: OutboundWebMentionHttpOptions = {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    maxRedirects: options.maxRedirects,
    maxBodyBytes: options.maxBodyBytes,
    userAgent: options.userAgent,
  };
  const failures: PublicationNotificationFailure[] = [];
  let stateChanged = false;

  const postFiles = fs
    .readdirSync(postsDir)
    .filter((fileName) => fileName.endsWith(".md"))
    .sort();

  for (const fileName of postFiles) {
    const id = fileName.replace(/\.md$/, "");
    const source = getPostCanonicalUrl(id, siteUrl);
    const fileContents = fs.readFileSync(path.join(postsDir, fileName), "utf8");
    const targets = await extractPostLinks(fileContents, source);

    const unresolvedTargets: string[] = [];
    for (const target of targets) {
      const key = outboundPairKey(source, target);
      if (key && !entries.has(key)) {
        unresolvedTargets.push(target);
      }
    }
    if (unresolvedTargets.length === 0) continue;

    const verification = await verifyPublishedLinks(source, unresolvedTargets, {
      ...httpOptions,
      attempts: options.verificationAttempts,
      retryDelayMs: options.verificationRetryDelayMs,
      sleep: options.verificationSleep,
    });
    for (const failure of verification.failedTargets) {
      failures.push({ source, target: failure.target, reason: failure.reason });
    }

    const pairs = verification.verifiedTargets.map((target) => ({
      source,
      target,
    }));
    if (pairs.length === 0) continue;

    const deliveries = await deliverOutboundWebMentions(pairs, {
      ...httpOptions,
      concurrency: options.concurrency,
    });

    let postChanged = false;
    deliveries.forEach((delivery, index) => {
      const { source: pairSource, target } = pairs[index];
      const key = outboundPairKey(pairSource, target);
      if (!key) return;

      if (delivery.status === "delivered" || delivery.status === "rejected") {
        entries.set(key, {
          source: pairSource,
          target,
          status: delivery.status,
          endpoint: delivery.endpoint,
        });
        postChanged = true;
      } else if (delivery.status === "unsupported") {
        entries.set(key, {
          source: pairSource,
          target,
          status: "unsupported",
        });
        postChanged = true;
      } else {
        failures.push({
          source: pairSource,
          target,
          reason: delivery.reason,
        });
      }
    });

    if (postChanged) {
      const nextState: OutboundWebMentionState = {
        version: 1,
        entries: sortOutboundWebMentionEntries([...entries.values()]),
      };
      stateChanged =
        writeOutboundWebMentionStateIfChanged(nextState, statePath) ||
        stateChanged;
    }
  }

  return {
    state: {
      version: 1,
      entries: sortOutboundWebMentionEntries([...entries.values()]),
    },
    failures,
    stateChanged,
  };
}
