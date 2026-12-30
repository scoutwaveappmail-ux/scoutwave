// Runs every tests/*.test.mjs, each in its own process:  npm test
import { spawnSync } from "node:child_process";
import fs from "node:fs";

process.env.PREDICT_ENGINE ||= "statistical"; // older tests cover the statistical models
const failed = fs.readdirSync(import.meta.dirname).filter((f) => f.endsWith(".test.mjs")).sort()
  .filter((f) => spawnSync(process.execPath, [`${import.meta.dirname}/${f}`], { stdio: "inherit" }).status !== 0);
console.log(failed.length ? `\nFAILED: ${failed.join(", ")}` : "\nAll test files passed.");
process.exit(failed.length ? 1 : 0);
