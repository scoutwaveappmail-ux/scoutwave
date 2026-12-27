// The offline cache's name, worked out from what it holds, so nobody has to remember to change it.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "..");
const files = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

export function cacheVersion() {
  const hash = crypto.createHash("sha256");
  for (const file of [...files("src"), ...files("icons"), "index.html", "manifest.webmanifest"].sort()) hash.update(file).update(fs.readFileSync(path.join(root, file)));
  hash.update(fs.readFileSync(path.join(root, "sw.js"), "utf8").replace(/scoutwave-shell-[\w-]+/, ""));
  return "scoutwave-shell-" + hash.digest("hex").slice(0, 10);
}
