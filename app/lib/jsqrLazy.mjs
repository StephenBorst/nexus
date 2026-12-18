// First-load trim (2026-12-18): Orderly's ui-scaffold imports the QR decoder `jsqr` (~44 KB gzip) up front for its
// "scan to link device" camera dialog, so every route downloaded it before drawing. vite.config.ts (firstLoadTrims,
// JSQR_LAZY_IMPORTERS) hands ui-scaffold this stand-in instead. The scanner calls jsQR once per animation frame and
// keeps scanning on a null result, so: the first call starts loading the real decoder and answers null ("no code in
// this frame"); once it has loaded every call goes straight to it. A failed load is retried on a later frame.
export function makeLazyJsQR(load) {
  let real = null;
  let loading = null;
  const start = () => {
    if (!loading) {
      loading = Promise.resolve()
        .then(load)
        .then((m) => {
          const fn = typeof m === "function" ? m : (m && (m.default || m.jsQR));
          if (typeof fn !== "function") throw new Error("jsqr: no decoder in the module");
          real = fn;
          return fn;
        })
        .catch((e) => { loading = null; throw e; });
    }
    return loading;
  };
  function jsQR(data, width, height, options) {
    if (real) return real(data, width, height, options);
    start().catch(() => {});
    return null;
  }
  jsQR.preload = start;
  return jsQR;
}

const jsQR = makeLazyJsQR(() => import("jsqr"));
export default jsQR;
