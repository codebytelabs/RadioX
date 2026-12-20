import { useState, useEffect } from 'react';
import { shouldShowReviewPrompt, dismissReviewPrompt, markReviewed, CWS_REVIEW_URL } from '@/lib/support';
import { openExternal } from '@/lib/openExternal';
import { useI18n } from '@/hooks/useI18n';
import { Star, X } from 'lucide-react';

export function ReviewPromptBanner() {
  const { t } = useI18n();
  const [show, setShow] = useState(false);

  useEffect(() => {
    void shouldShowReviewPrompt().then(setShow);
  }, []);

  if (!show) return null;

  const handleReview = () => {
    void markReviewed();
    setShow(false);
    openExternal(CWS_REVIEW_URL);
  };

  const handleDismiss = () => {
    void dismissReviewPrompt();
    setShow(false);
  };

  return (
    <div
      className="mx-4 mb-3 flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5"
      style={{ background: 'var(--rx-surface)', border: '1px solid var(--rx-border)' }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: 'var(--rx-accent-soft)', color: 'var(--rx-accent)' }}
        >
          <Star className="w-3.5 h-3.5" />
        </div>
        <p className="text-[10px] text-[var(--rx-text-faint)] leading-snug">
          <span className="text-[11px] font-medium text-[var(--rx-text)]">{t('reviewTitle', 'Enjoying RadioX?')}</span>{' '}
          {t('reviewBody', 'Leave an optional review on the Chrome Web Store.')}
        </p>
      </div>
      <div className="flex items-center gap-1 flex-shrink-0">
        <button
          type="button"
          onClick={handleReview}
          className="px-2.5 py-1 text-[10px] font-medium rounded-lg border transition-colors"
          style={{
            borderColor: 'var(--rx-border)',
            background: 'var(--rx-accent-soft)',
            color: 'var(--rx-accent)',
          }}
        >
          {t('reviewCta', 'Review RadioX')}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          className="p-1 text-[var(--rx-text-faint)] hover:text-[var(--rx-text-muted)] transition-colors"
          aria-label={t('dismissLabel', 'Dismiss')}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
