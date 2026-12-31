import { seedOutboundWebMentionsFromGitRef } from "../lib/outbound-webmentions-seed";
import { writeOutboundWebMentionStateIfChanged } from "../lib/outbound-webmentions-file";

const main = async (): Promise<void> => {
  const ref = process.argv[2];
  if (!ref || process.argv.length > 3) {
    console.error(
      "Usage: npm run publication:seed -- <git-ref>",
    );
    process.exitCode = 1;
    return;
  }

  const state = await seedOutboundWebMentionsFromGitRef(ref, {
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
  });
  const changed = writeOutboundWebMentionStateIfChanged(state);
  console.log(
    `Seeded ${state.entries.length} legacy outbound Webmentions from ${ref}${
      changed ? "" : " (unchanged)"
    }.`,
  );
};

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Seed failed",
  );
  process.exitCode = 1;
});
