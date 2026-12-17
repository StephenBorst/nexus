// ── A page's boot snapshot as its own fixed layer (borst 2026-12-17) ─────────────────────────────────────────────────
// The page Function writes a static copy of the page OUTSIDE #root (labBootSnapshot.mjs): React never touches it, so
// there is nothing to hydrate and nothing to mismatch, and the provider's loading spinner can't replace it (the old
// in-root swap went content → spinner → content). It covers the screen (fixed, opaque) until the page's own content
// commits and calls dismissBootLayer(); a CSS animation hides it after BOOT_LAYER_CAP_S whatever happens, so a crash or
// a stalled chunk is never hidden for long. Removing a fixed layer moves nothing: no layout shift. Shared with /proof
// once that page moves to it.

export const BOOT_LAYER_ATTR = "data-nx-boot-layer";
export const BOOT_LAYER_CAP_S = 30;

/** Remove every boot layer on the page; a no-op when there is none (or no document). Returns how many it removed. */
export function dismissBootLayer(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || typeof doc.querySelectorAll !== "function") return 0;
  let n = 0;
  try {
    for (const el of Array.from(doc.querySelectorAll(`[${BOOT_LAYER_ATTR}]`))) { el.remove(); n += 1; }
  } catch { /* never break the page over a placeholder */ }
  return n;
}

/** The layer's opening tag + its own style (the cap). `inner` is trusted HTML the caller escaped. */
export function bootLayerHtml(id, inner, { canvas, bright }) {
  const name = `${id}-cap`;
  // the style rides INSIDE the layer, so one remove() takes both
  return `<div id="${id}" ${BOOT_LAYER_ATTR}="" aria-hidden="true" style="position:fixed;inset:0;z-index:2147483000;overflow:hidden;`
    + `background:${canvas};color:${bright};font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">`
    + `<style>@keyframes ${name}{to{visibility:hidden}}#${id}{animation:${name} 0s linear ${BOOT_LAYER_CAP_S}s forwards}</style>`
    + `${inner}</div>`;
}

/** Insert a layer right before `<div id="root">`. No root in the expected place = the HTML unchanged. */
export function withBootLayer(html, layer) {
  if (!layer || typeof html !== "string") return html;
  const at = html.indexOf('<div id="root">');
  if (at < 0 || html.indexOf('<div id="root">', at + 1) >= 0) return html;
  return html.slice(0, at) + layer + html.slice(at);
}
