import { runOutboundWebmentions } from "../lib/publication-notifications";

const main = async (): Promise<void> => {
  try {
    const result = await runOutboundWebmentions();
    if (result.stateChanged) {
      console.log("Updated outbound Webmention state.");
    }
    if (result.failures.length > 0) {
      for (const failure of result.failures) {
        console.error(
          `Webmention failed: ${failure.source} -> ${failure.target}: ${failure.reason}`,
        );
      }
      process.exitCode = 1;
      return;
    }
    console.log("Outbound Webmentions complete.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
};

void main();
