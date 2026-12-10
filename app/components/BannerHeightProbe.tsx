// Mounted once in the app shell so --nx-banner-height is published on every
// page, whether or not the Copilot launcher has mounted yet. The hook owns the
// observer; this component just subscribes.
import { useBannerHeight } from "@/hooks/useBannerHeight";

export default function BannerHeightProbe() {
  useBannerHeight();
  return null;
}
