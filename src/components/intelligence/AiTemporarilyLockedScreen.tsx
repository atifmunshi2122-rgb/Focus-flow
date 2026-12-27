import React from 'react';
import { Lock, ArrowLeft } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

export const AI_LOCKED_TITLE = 'AI Temporarily Locked';
export const AI_LOCKED_DESCRIPTION =
  'AI features are temporarily unavailable. Your existing AI configuration and integrations have been preserved. We will enable them again when development resumes.';

/**
 * Shown on direct navigation or deep links to AI routes (`ai_command`, `son_gemini`)
 * while `AI_FEATURES_ENABLED` is `false`.
 * Does not mount AI views, initialize sessions, or perform any network requests.
 */
export const AiTemporarilyLockedScreen: React.FC = () => {
  const { setCurrentTab } = useApp();

  return (
    <div
      className="flex min-h-[55vh] items-center justify-center p-4 sm:p-6"
      data-testid="ai-temporarily-locked-screen"
    >
      <ThemeCard className="w-full max-w-lg p-6 sm:p-8 text-center space-y-4">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]">
          <Lock className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-black tracking-tight text-[var(--ff-text-primary)]">
            {AI_LOCKED_TITLE}
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed text-[var(--ff-text-muted)]">
            {AI_LOCKED_DESCRIPTION}
          </p>
        </div>
        <div className="pt-2">
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => setCurrentTab('dashboard')}
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1.5 inline" aria-hidden="true" />
            Back to Dashboard
          </ThemeButton>
        </div>
      </ThemeCard>
    </div>
  );
};

export default AiTemporarilyLockedScreen;
