export const OUTBOUND_WEBMENTION_STATUSES = [
  "delivered",
  "unsupported",
  "rejected",
  "legacy",
] as const;

export type OutboundWebMentionStatus =
  (typeof OUTBOUND_WEBMENTION_STATUSES)[number];

export type OutboundWebMentionEntry = {
  source: string;
  target: string;
  status: OutboundWebMentionStatus;
  endpoint?: string;
};

export type OutboundWebMentionState = {
  version: 1;
  entries: OutboundWebMentionEntry[];
};

const statuses = new Set<string>(OUTBOUND_WEBMENTION_STATUSES);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const emptyOutboundWebMentionState = (): OutboundWebMentionState => ({
  version: 1,
  entries: [],
});

export const canonicalizeOutboundUrl = (value: string): string | null => {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
};

export const outboundPairKey = (
  source: string,
  target: string,
): string | null => {
  const normalizedSource = canonicalizeOutboundUrl(source);
  const normalizedTarget = canonicalizeOutboundUrl(target);
  if (!normalizedSource || !normalizedTarget) return null;
  return `${normalizedSource}\n${normalizedTarget}`;
};

const requireHttpUrl = (value: unknown, field: string): string => {
  if (typeof value !== "string" || !canonicalizeOutboundUrl(value)) {
    throw new Error(`Outbound Webmention ${field} must be an HTTP(S) URL`);
  }
  return value;
};

export const parseOutboundWebMentionState = (
  value: unknown,
): OutboundWebMentionState => {
  if (!isRecord(value)) {
    throw new Error("Outbound Webmention state must be an object");
  }
  if (value.version !== 1) {
    throw new Error("Unsupported outbound Webmention state version");
  }
  if (!Array.isArray(value.entries)) {
    throw new Error("Outbound Webmention state entries must be an array");
  }

  const seen = new Set<string>();
  const entries = value.entries.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`Outbound Webmention entry ${index} must be an object`);
    }

    const source = requireHttpUrl(entry.source, "source");
    const target = requireHttpUrl(entry.target, "target");
    if (typeof entry.status !== "string" || !statuses.has(entry.status)) {
      throw new Error(`Invalid outbound Webmention status for entry ${index}`);
    }
    const status = entry.status as OutboundWebMentionStatus;

    const key = outboundPairKey(source, target);
    if (!key) {
      throw new Error(`Invalid outbound Webmention pair for entry ${index}`);
    }
    if (seen.has(key)) {
      throw new Error("Duplicate outbound Webmention pair");
    }
    seen.add(key);

    if (status === "delivered" || status === "rejected") {
      return {
        source,
        target,
        status,
        endpoint: requireHttpUrl(entry.endpoint, "endpoint"),
      };
    }

    if (entry.endpoint !== undefined) {
      throw new Error(
        "Outbound Webmention endpoint is only allowed for delivered or rejected entries",
      );
    }

    return { source, target, status };
  });

  return { version: 1, entries };
};

export const sortOutboundWebMentionEntries = (
  entries: OutboundWebMentionEntry[],
): OutboundWebMentionEntry[] =>
  [...entries].sort((left, right) => {
    const leftKey = outboundPairKey(left.source, left.target) ?? "";
    const rightKey = outboundPairKey(right.source, right.target) ?? "";
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });

export const serializeOutboundWebMentionState = (
  state: OutboundWebMentionState,
): string => {
  const parsed = parseOutboundWebMentionState(state);
  return `${JSON.stringify(
    {
      version: parsed.version,
      entries: sortOutboundWebMentionEntries(parsed.entries),
    },
    null,
    2,
  )}\n`;
};
