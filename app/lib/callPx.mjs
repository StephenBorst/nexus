// One price on a call's cards and pages (Feed card, trader profile, call page, share text): majors to cents, small caps to
// enough places to read. A flat toFixed(2) printed PUMP (about $0.0035) as "$0.00". The "$" is the caller's. Tested (callPx.test.mjs).

/** Decimals for a price of this size. @param {unknown} n @returns {number} */
export const pxDecimals = (n) => {
  const v = Math.abs(Number(n) || 0);
  return v >= 1 || v === 0 ? 2 : v >= 0.01 ? 4 : v >= 0.0001 ? 6 : v >= 0.000001 ? 8 : 10;
};

/** "64,100.00" · "2.42" · "0.4321" · "0.003469". Not a number = "0.00". @param {unknown} n @returns {string} */
export const callPx = (n) => {
  const dp = pxDecimals(n);
  return (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
};
