// Where help and the legal pages live: one copy for the phone menu, the desktop footer, the crash screen and the PRO card.
// The privacy page is on the landing (nexus-landing privacy.html). Trading runs on Orderly, so its terms are the ones linked.
// The address and the X account are the ones already public on that page and in /.well-known/security.txt (test-pinned).
export const SUPPORT_EMAIL = "nexustradinglabs@proton.me";
export const SUPPORT_X = "https://x.com/nexustradinglab";
export const SITE_LINKS = Object.freeze([
  { id: "support", label: "Support", href: `mailto:${SUPPORT_EMAIL}` },
  { id: "privacy", label: "Privacy", href: "https://nexustradinglabs.com/privacy" },
  { id: "terms", label: "Orderly terms", href: "https://orderly.network/docs/introduction/terms-of-service" },
  { id: "licenses", label: "Licenses", href: "/licenses.html" },
]);
