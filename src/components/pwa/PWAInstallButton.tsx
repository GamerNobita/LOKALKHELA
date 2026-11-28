import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useLanguage } from '../../i18n/LanguageContext';
import { Button } from '../ui/Button';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useLanguage();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <Button
        variant="primary"
        size={compact ? 'sm' : 'md'}
        onClick={install}
        aria-label={t.installApp}
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{t.installApp}</span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          variant="secondary"
          size={compact ? 'sm' : 'md'}
          onClick={() => setShowIOSGuide(true)}
          aria-label={t.installOnIOS}
        >
          <Share className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t.installOnIOS}</span>
        </Button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#111C33] border border-white/15 p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h3 id="ios-install-title" className="text-lg font-semibold text-white">
                  Install LocalKhela on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-white hover:bg-white/5"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="space-y-2 text-sm text-[#CBD5E1] list-decimal list-inside">
                <li>Tap the Share icon in the Safari toolbar.</li>
                <li>Scroll down and tap Add to Home Screen.</li>
                <li>Confirm LocalKhela to launch in full screen.</li>
              </ol>
              <Button variant="primary" fullWidth onClick={() => setShowIOSGuide(false)}>
                Got it
              </Button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
