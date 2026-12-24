import test from "node:test";
import assert from "node:assert/strict";
import { sniffImageType } from "./chartUpload.mjs";
test("sniffImageType reads magic bytes, rejects disguised content", () => {
  assert.equal(sniffImageType(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1])), "image/png");
  assert.equal(sniffImageType(new Uint8Array([0xff,0xd8,0xff,0xe0])), "image/jpeg");
  assert.equal(sniffImageType(new TextEncoder().encode("GIF89a..")), "image/gif");
  assert.equal(sniffImageType(new TextEncoder().encode("RIFFxxxxWEBP")), "image/webp");
  assert.equal(sniffImageType(new TextEncoder().encode("<html><script>")), null);
  assert.equal(sniffImageType(new Uint8Array([])), null);
});
