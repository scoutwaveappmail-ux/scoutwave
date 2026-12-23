// Which football data sources are on, and in what order. Set in the admin dashboard (Remote config).
import { readConfig, DEFAULT_CONFIG, PROVIDERS } from "./_admin.js";
import { goalMode, goalServes } from "./_goalapi.js";
import { kickoffServes } from "./_kickoff.js";
import { highlightlyServes } from "./_highlightly.js";

// Never throws: if the settings can't be read, every source stays on.
export async function providerSettings() {
  try { return (await readConfig()).providers || DEFAULT_CONFIG.providers; } catch { return DEFAULT_CONFIG.providers; }
}

export const apiFootballOn = async () => (await providerSettings()).apifootball !== false;

// -> the enabled sources, first choice first. "auto" keeps the GOAL_API_MODE behaviour from before this setting.
export function providerOrder(settings) {
  const primary = settings.primary && settings.primary !== "auto" ? settings.primary : goalMode() === "first" ? "goal" : "apifootball";
  return [primary, ...PROVIDERS.filter((id) => id !== primary)].filter((id) => settings[id] !== false);
}

export const SECONDARY = { goal: goalServes, kickoff: kickoffServes, highlightly: highlightlyServes };
