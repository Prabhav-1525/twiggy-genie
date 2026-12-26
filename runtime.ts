import "dotenv/config";
import { randomBytes } from "node:crypto";
export const isolated = process.argv.some((x) =>
  ["--verify", "--evaluate", "--browser", "--live-eval"].includes(x),
);
export const dbPort = isolated ? 55441 : 55440;
if (isolated) {
  process.env.DATABASE_URL = "";
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
  process.env.PORT = "3101";
  process.env.BASE_URL = "http://127.0.0.1:3101";
  if (!process.argv.includes("--live-eval"))
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  else if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY)
    throw Error(
      "Set GOOGLE_GENERATIVE_AI_API_KEY in .env before running live evaluations.",
    );
}
export const localDb =
  "postgresql://postgres:postgres@127.0.0.1:" +
  dbPort +
  "/postgres?connection_limit=1&sslmode=disable";
