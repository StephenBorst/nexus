// Social reactions (SocialBar): what a reader sees is a word and a line mark, never an
// emoji. The keys below are the stored / wire values the lab-api already allowlists and
// counts (workers/nexus-lab-api/routes-feed.mjs ALLOWED_EMOJIS), so existing reaction
// counts, who-reacted lists and signed toggles keep working untouched. A key is data,
// not display copy: render reactionLabel(key), never the key itself.
// Run: node --test app/lib/socialReactions.test.mjs

// The one-tap Like. Its button already wears a line-flame SVG; this is only its key.
export const LIKE_REACTION = "🔥";

// The add-a-reaction picker, in order. Short words so the chips wrap cleanly at 360px.
export const REACTION_PICKER = [
  { key: "🚀", label: "Moon" },
  { key: "📈", label: "Up" },
  { key: "📉", label: "Down" },
  { key: "💎", label: "Hold" },
  { key: "🎯", label: "Called" },
  { key: "💀", label: "Rekt" },
];

// No longer offered in the picker, but counts stored under these keys still render
// as chips (and stay toggleable off) under their word.
export const LEGACY_REACTIONS = [
  { key: "✅", label: "Hit" },
  { key: "❌", label: "Miss" },
];

const LABELS = new Map(
  [{ key: LIKE_REACTION, label: "Like" }, ...REACTION_PICKER, ...LEGACY_REACTIONS].map((r) => [r.key, r.label]),
);

/** The word shown for a stored reaction key. An unknown key never renders raw. */
export function reactionLabel(key) {
  return LABELS.get(key) ?? "React";
}
