import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { C } from "@/config/theme";

// ── SortPill — one compact control for "what order is this list in" ────────────
// The pill shows the current choice; the list itself is the device's own picker (a real <select> laid over the pill), so it
// opens as a wheel on a phone and reads right to a screen reader. The select's text is 16px, invisible: under that iOS zooms
// the page when it opens. `dir` + `onDir` add a second tap that flips the order.
export function SortPill<T extends string>({ label, options, value, onChange, dir, onDir }: {
  label: string;
  options: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  dir?: "asc" | "desc";
  onDir?: () => void;
}) {
  const now = options.find((o) => o.id === value) ?? options[0];
  const Arrow = dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <span className="nx-sort-pill">
      <span className="nx-sort-pick nx-hit">
        <span aria-hidden="true" style={{ color: C.text.bright }}>{now.label}</span>
        <ArrowUpDown size={12} strokeWidth={2} aria-hidden="true" style={{ color: C.text.muted, flexShrink: 0 }} />
        <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </span>
      {onDir && (
        <button type="button" className="nx-hit nx-sort-dir" onClick={onDir} aria-label={dir === "asc" ? "Lowest first. Flip the order" : "Highest first. Flip the order"}>
          <Arrow size={13} strokeWidth={2} aria-hidden="true" style={{ color: C.text.fog }} />
        </button>
      )}
    </span>
  );
}
