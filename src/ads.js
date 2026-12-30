// Adsterra display units. Pure helpers, shared by the app and the tests.
// Each unit is an Adsterra "iframe" banner with a fixed size. The key is public (it is in every page that shows
// the ad). The units are never put in the app's own page: components/AdSlot.js loads each one in a sandboxed
// frame (/ads/frame.html) so ad code cannot read the app's session, favourites or account.
export const AD_UNITS = {
  banner320: { key: "fe6a843a62111ad4fc7829c5589cffd1", w: 320, h: 50 },
  banner468: { key: "12408bf6d2be80a6abc1d7bc687bc1eb", w: 468, h: 60 },
  banner728: { key: "e8f045f3e9b1cc2f921cbc805683b334", w: 728, h: 90 },
  rect300: { key: "f4094d4ac31a22ab3b7a8de2b50fd359", w: 300, h: 250 },
  tower160x300: { key: "ae2a12eea7f080f1540d7256caf95e84", w: 160, h: 300 },
  tower160x600: { key: "c23fb4a4c5bc10f0561ef24315dce700", w: 160, h: 600 },
};

export const isAdKey = (k) => typeof k === "string" && Object.values(AD_UNITS).some((u) => u.key === k);

// Which unit fits a space `width` px wide. "banner" is the thin strip, "rect" the box.
// Returns null when nothing fits (a space narrower than the smallest unit).
export function pickUnit(kind, width) {
  if (kind === "rect") return width >= AD_UNITS.rect300.w ? AD_UNITS.rect300 : null;
  if (width >= AD_UNITS.banner728.w) return AD_UNITS.banner728;
  if (width >= AD_UNITS.banner468.w) return AD_UNITS.banner468;
  if (width >= AD_UNITS.banner320.w) return AD_UNITS.banner320;
  return null;
}

// The frame is served from its own subdomain (same Vercel project), so ad code gets working storage
// there but can never reach the app's sign-in or page.
export const AD_ORIGIN = "https://ads.myscoutwave.com";
export const frameUrl = (unit) => AD_ORIGIN + "/ads/frame.html?k=" + unit.key;
