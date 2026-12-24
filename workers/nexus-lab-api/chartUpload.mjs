// Magic-byte sniff for chart uploads: the declared Content-Type is client
// input, so the stored/served type comes from the bytes themselves.
export function sniffImageType(buf) {
  const b = new Uint8Array(buf);
  if (b.length >= 8 && b[0]===0x89 && b[1]===0x50 && b[2]===0x4e && b[3]===0x47 && b[4]===0x0d && b[5]===0x0a && b[6]===0x1a && b[7]===0x0a) return "image/png";
  if (b.length >= 3 && b[0]===0xff && b[1]===0xd8 && b[2]===0xff) return "image/jpeg";
  if (b.length >= 6 && String.fromCharCode(...b.slice(0,6)).startsWith("GIF8")) return "image/gif";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0,4))==="RIFF" && String.fromCharCode(...b.slice(8,12))==="WEBP") return "image/webp";
  return null;
}
export const CHART_IMG_TTL_SEC = 30 * 24 * 3600;
