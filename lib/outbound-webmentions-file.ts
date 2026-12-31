import fs from "node:fs";
import path from "node:path";
import {
  parseOutboundWebMentionState,
  serializeOutboundWebMentionState,
  type OutboundWebMentionState,
} from "./outbound-webmentions";

export const OUTBOUND_WEBMENTION_STATE_PATH = path.join(
  process.cwd(),
  "lib/data/outbound-webmentions.json",
);

export const readOutboundWebMentionState = (
  filePath = OUTBOUND_WEBMENTION_STATE_PATH,
): OutboundWebMentionState => {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Outbound Webmention state file not found: ${filePath}`);
  }

  return parseOutboundWebMentionState(
    JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown,
  );
};

export const writeOutboundWebMentionStateIfChanged = (
  state: OutboundWebMentionState,
  filePath = OUTBOUND_WEBMENTION_STATE_PATH,
): boolean => {
  const serialized = serializeOutboundWebMentionState(state);
  const current = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8")
    : "";

  if (current === serialized) return false;

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(temporaryPath, serialized, "utf8");
  fs.renameSync(temporaryPath, filePath);
  return true;
};
