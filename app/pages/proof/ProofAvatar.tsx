import { useEffect, useMemo, useState } from "react";
import { avatarInitials, avatarSigil, safeAvatarSrc } from "@/lib/proofAvatar.mjs";
import { C, MONO } from "@/config/theme";

const NEXUS_MARK_SRC = "/logo-mark.png";

type ProofAvatarProps = {
  src?: string | null;
  name?: string;
  seed?: string;
  variant?: "default" | "engine";
  size?: number;
  isMobile?: boolean;
};

/** Subtle monochrome geometric hairline motif behind deterministic Obsidian Mercury monograms. */
function SigilBackdrop({ motif, rotate }: { motif: string; rotate: number }) {
  const stroke = "rgba(255,255,255,0.14)";
  const faint = "rgba(255,255,255,0.08)";
  return (
    <svg
      viewBox="0 0 36 36"
      width="100%"
      height="100%"
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, pointerEvents: "none", display: "block" }}
    >
      <g transform={`rotate(${rotate} 18 18)`}>
        {motif === "orbit" && (
          <>
            <circle cx="18" cy="18" r="13.5" fill="none" stroke={faint} strokeWidth="0.9" />
            <path d="M 6.5 18 A 11.5 11.5 0 0 1 18 6.5" fill="none" stroke={stroke} strokeWidth="1" strokeLinecap="round" />
          </>
        )}
        {motif === "diamond" && (
          <>
            <rect x="9.5" y="9.5" width="17" height="17" rx="2.5" transform="rotate(45 18 18)" fill="none" stroke={faint} strokeWidth="0.9" />
            <line x1="18" y1="4.5" x2="18" y2="8.5" stroke={stroke} strokeWidth="1" strokeLinecap="round" />
            <line x1="18" y1="27.5" x2="18" y2="31.5" stroke={stroke} strokeWidth="1" strokeLinecap="round" />
          </>
        )}
        {motif === "facets" && (
          <>
            <line x1="5" y1="26" x2="26" y2="5" stroke={faint} strokeWidth="0.9" />
            <line x1="10" y1="31" x2="31" y2="10" stroke={faint} strokeWidth="0.9" />
            <circle cx="18" cy="18" r="13" fill="none" stroke={stroke} strokeWidth="0.8" strokeDasharray="3 5" />
          </>
        )}
        {motif === "crosshair" && (
          <>
            <circle cx="18" cy="18" r="12.5" fill="none" stroke={faint} strokeWidth="0.8" />
            <line x1="18" y1="3.5" x2="18" y2="7.5" stroke={stroke} strokeWidth="0.9" />
            <line x1="18" y1="28.5" x2="18" y2="32.5" stroke={stroke} strokeWidth="0.9" />
            <line x1="3.5" y1="18" x2="7.5" y2="18" stroke={stroke} strokeWidth="0.9" />
            <line x1="28.5" y1="18" x2="32.5" y2="18" stroke={stroke} strokeWidth="0.9" />
          </>
        )}
      </g>
    </svg>
  );
}

/**
 * Circular Obsidian Mercury avatar for /proof rows.
 * Priority: 1) uploaded image URL (with error fallback), 2) official white Nexus mark for house engine callers,
 * 3) deterministic brushed obsidian/mercury monogram + geometric sigil derived from name/seed.
 */
export default function ProofAvatar({
  src,
  name = "",
  seed = "",
  variant = "default",
  size,
  isMobile = false,
}: ProofAvatarProps) {
  const px = size ?? (isMobile ? 32 : 36);
  const cleanSrc = safeAvatarSrc(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

  const showImg = Boolean(cleanSrc) && !failed;
  const sigil = useMemo(() => avatarSigil(seed || name), [seed, name]);
  const initials = useMemo(() => avatarInitials(name, seed), [name, seed]);
  const fontSize = px <= 24 ? 9 : px <= 32 ? 11 : 12;

  const discStyle: React.CSSProperties = {
    position: "relative",
    width: px,
    height: px,
    minWidth: px,
    minHeight: px,
    borderRadius: "50%",
    overflow: "hidden",
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
    backgroundImage: showImg
      ? undefined
      : variant === "engine"
        ? `radial-gradient(circle at 30% 22%, rgba(255,255,255,0.13), rgba(255,255,255,0.03) 52%, rgba(0,0,0,0.45) 100%), linear-gradient(155deg, ${C.surface}, ${C.inset})`
        : `radial-gradient(circle at ${sigil.lightX}% ${sigil.lightY}%, rgba(255,255,255,${sigil.highlightAlpha}), rgba(255,255,255,0.02) 56%, rgba(0,0,0,0.48) 100%), linear-gradient(${sigil.angle}deg, ${C.surface}, ${C.inset})`,
  };

  if (showImg) {
    return (
      <span className="nx-avatar-ring" style={discStyle} aria-hidden="true">
        <img
          src={cleanSrc!}
          alt=""
          width={px}
          height={px}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      </span>
    );
  }

  if (variant === "engine") {
    return (
      <span className="nx-avatar-ring" style={discStyle} aria-hidden="true">
        <img
          src={NEXUS_MARK_SRC}
          alt=""
          width={Math.round(px * 0.6)}
          height={Math.round(px * 0.6)}
          decoding="async"
          style={{ width: "60%", height: "60%", objectFit: "contain", display: "block", position: "relative", zIndex: 1 }}
        />
      </span>
    );
  }

  return (
    <span className="nx-avatar-ring" style={discStyle} aria-hidden="true">
      <SigilBackdrop motif={sigil.motif} rotate={sigil.rotate} />
      <span
        style={{
          position: "relative",
          zIndex: 1,
          fontFamily: MONO,
          fontSize,
          fontWeight: 700,
          letterSpacing: initials.length > 1 ? "0.02em" : "0",
          lineHeight: 1,
          color: C.text.bright,
          userSelect: "none",
        }}
      >
        {initials}
      </span>
    </span>
  );
}
