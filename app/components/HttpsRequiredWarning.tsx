import { canUseEmbeddedWallet } from '@/utils/https-detection';
import { getRuntimeConfig } from '@/utils/runtime-config';
import { C, SURFACE } from '@/config/theme';

// Smoky Obsidian Mercury: obsidian surfaces, silver/bone text. Amber (C.warn)
// appears only on the lock mark — this is a genuine warning, nothing else.
export const HttpsRequiredWarning = () => {
  const privyAppId = getRuntimeConfig('VITE_PRIVY_APP_ID');

  if (!privyAppId || canUseEmbeddedWallet()) {
    return null;
  }

  const handleSwitchToHttps = () => {
    const httpsUrl = window.location.href.replace(/^http:/, 'https:');
    window.location.href = httpsUrl;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: SURFACE.canvas }}
    >
      <div className="max-w-2xl w-full">
        <div
          className="rounded-2xl overflow-hidden"
          style={{ background: SURFACE.raised, border: `1px solid ${C.border}` }}
        >
          {/* Header */}
          <div className="p-6 text-center" style={{ borderBottom: `1px solid ${C.border}` }}>
            <div
              className="w-20 h-20 mx-auto mb-4 rounded-full flex items-center justify-center"
              style={{ background: SURFACE.recessed, border: `1px solid ${C.warn}` }}
            >
              <svg className="w-12 h-12" style={{ color: C.warn }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h1 className="text-3xl font-bold mb-2" style={{ color: C.text.bright }}>
              HTTPS Required
            </h1>
            <p className="text-lg" style={{ color: C.text.fog }}>
              Secure connection needed to continue
            </p>
          </div>

          <div className="p-8 space-y-6">
            <div className="space-y-4" style={{ color: C.text.fog }}>
              <p className="text-lg">
                This application requires a <span className="font-semibold" style={{ color: C.text.bright }}>secure HTTPS connection</span> for embedded wallet functionality.
              </p>

              <div
                className="rounded-lg p-4"
                style={{ background: SURFACE.recessed, border: `1px solid ${C.border}` }}
              >
                <p>
                  <strong style={{ color: C.text.bright }}>GitHub Pages Deployment:</strong> SSL certificates can take up to 24 hours to be created after deployment. Please wait for the certificate to be ready, then use the HTTPS URL below.
                </p>
              </div>
            </div>

            <div className="pt-4">
              <button
                onClick={handleSwitchToHttps}
                className="nx-pill-silver w-full min-h-[44px] px-8 py-4 rounded-full text-[#f4f4f5] font-semibold text-lg transition-all"
              >
                Switch to HTTPS
              </button>

              <p className="text-center text-sm mt-3" style={{ color: C.text.muted }}>
                You will be redirected to: <span style={{ color: C.accent }}>{window.location.href.replace(/^http:/, 'https:')}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
