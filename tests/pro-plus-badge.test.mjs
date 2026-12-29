import assert from "node:assert/strict";
import { proPlusActive } from "../api/_account.js";
const now = Date.parse("2026-12-29T00:00:00Z");
assert.equal(proPlusActive([{ at: "2026-12-25T00:00:00Z", grant_days: 7 }], now), true);
assert.equal(proPlusActive([{ at: "2026-12-01T00:00:00Z", grant_days: 7 }], now), false);
assert.equal(proPlusActive([{ at: "2026-12-10T00:00:00Z", grant_days: 7 }, { at: "2026-12-11T00:00:00Z", grant_days: 30 }], now), true, "renewals stack");
assert.equal(proPlusActive([], now), false);
console.log("ok  the red tick lasts as long as the Pro Plus time bought");
