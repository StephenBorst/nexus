// ── Paper wallets and judgment signatures the pipeline recorded (machine-written) ──────────────────────
// WRITTEN BY tools/pipeline/records.mjs (the daily watcher, docs/routines/pipeline-watch.md). Do not edit by hand.
// Each entry copies a signed record from lab-api (paperClaim.mjs / paperJudgePage.mjs) into git, with its signature,
// so the record survives the KV and anyone can recover the signer. readPipeline.mjs and paperJudge.mjs read these;
// an entry written by hand in those files always wins. pipelineRecords.test.mjs re-checks every signature.

export const PAPER_WALLET_RECORDS = Object.freeze({
  btc_lead_lag: Object.freeze({"at":"2026-11-27T23:05:07.091Z","by":"0x53ce7f1b24bab64a3e4a38e177cae55a47dd9d33","sig":"0xa43534196f1938febf76417c535ec49ebd779e4067bf7fec5b503134a84b54220083ec6ba473b13e7334ad3f4bcd3b3ed270c4841124b70aa1e73e3637e3c41c1c","sigTs":1795820704493,"startedAt":"2026-11-27T21:02:47.245Z","wallet":"0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb"}),
});

export const JUDGMENT_RECORDS = Object.freeze({
  btc_lead_lag: Object.freeze({"doc":"docs/research/paper-judgment-btc-lead-lag.md","feeBps":2.5,"pageSha256":"65c8738b78b8ba0712562426217f6a10e91a8cbef0ca9940b4adf1908d359ebc","signature":"signed","signedAt":"2026-11-27T23:05:07.091Z","signedBy":"0x53ce7f1b24bab64a3e4a38e177cae55a47dd9d33","signedSig":"0x64d0a6c702fc2c89bdf527788c5acd1e609ffe8a7bfe456b3b40b21b7f7dd69c16eaf66dd4d981fd546b255271264b881b1a47e1b6474ba4179d981f8924fed41b","signedSigTs":1795820754360,"tradesAtSigning":0,"wallet":"0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb"}),
});
