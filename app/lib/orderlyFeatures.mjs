// Orderly SDK built-in features we pass to OrderlyAppProvider (`features`). Since SDK 3.3 every
// feature is ON unless set to an explicit false.
//
// prediction: OFF (2026-11-06, the 3.4.0 upgrade). Orderly Predict (5-minute BTC UP/DOWN rounds)
// would otherwise appear inside the Perps market selectors, the Markets home tab and Portfolio, and
// its menus link to /predict, a page we don't have. borst decided 2026-11-06 to skip Predict.
// Orderly sunset Predict 2026-12-25 (SDK 3.5.0): `useFeatureEnabled("prediction")` now returns false
// whatever we pass and the field is @deprecated "retained for compatibility". We keep the explicit
// false anyway, so an SDK that reads the flag again still finds it off (orderlyFeatures.test.mjs pins
// both). Stale /predict and /prediction links 301 to /perp (public/_redirects).
export const ORDERLY_FEATURES = Object.freeze({ prediction: false });
