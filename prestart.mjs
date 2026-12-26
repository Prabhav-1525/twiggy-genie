import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

// Railway can start via npm even when the host ignores railway.json.
if (process.env.RAILWAY_SERVICE_ID) {
  if (!process.env.DATABASE_URL) throw new Error("Missing database reference");
  const require = createRequire(import.meta.url);
  execFileSync(
    process.execPath,
    [require.resolve("prisma/build/index.js"), "migrate", "deploy"],
    { stdio: "inherit" },
  );
}
