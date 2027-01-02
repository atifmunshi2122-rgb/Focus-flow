import React from 'react';

interface PublicLegalFooterProps {
  onOpenCookieSettings?: () => void;
  compact?: boolean;
}

export const PublicLegalFooter: React.FC<PublicLegalFooterProps> = ({
  onOpenCookieSettings,
  compact = false,
}) => {
  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <footer
      aria-label="Legal and Privacy Links"
      className={`w-full border-t border-[var(--ff-border-color)]/60 ${
        compact ? 'py-3 px-4' : 'py-5 px-4 sm:px-6'
      } text-[11px] text-[var(--ff-text-muted)]`}
    >
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center sm:justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <a
            href="/privacy"
            onClick={(e) => {
              e.preventDefault();
              navigate('/privacy');
            }}
            className="hover:text-[var(--ff-text-primary)] underline-offset-2 hover:underline"
          >
            Privacy Policy
          </a>
          <a
            href="/terms"
            onClick={(e) => {
              e.preventDefault();
              navigate('/terms');
            }}
            className="hover:text-[var(--ff-text-primary)] underline-offset-2 hover:underline"
          >
            Terms &amp; Conditions
          </a>
          <a
            href="/contact"
            onClick={(e) => {
              e.preventDefault();
              navigate('/contact');
            }}
            className="hover:text-[var(--ff-text-primary)] underline-offset-2 hover:underline"
          >
            Contact &amp; Grievance
          </a>
          <a
            href="/third-party-services"
            onClick={(e) => {
              e.preventDefault();
              navigate('/third-party-services');
            }}
            className="hover:text-[var(--ff-text-primary)] underline-offset-2 hover:underline"
          >
            Third-Party Services
          </a>
          <a
            href="/data-retention"
            onClick={(e) => {
              e.preventDefault();
              navigate('/data-retention');
            }}
            className="hover:text-[var(--ff-text-primary)] underline-offset-2 hover:underline"
          >
            Data Retention
          </a>
          {onOpenCookieSettings && (
            <button
              type="button"
              onClick={onOpenCookieSettings}
              className="hover:text-[var(--ff-text-primary)] underline-offset-2 hover:underline cursor-pointer"
            >
              Cookie Preferences
            </button>
          )}
        </div>
        <div className="text-[10px] opacity-80">
          FocusFlow · Virtual Rewards Only (No Real-Money E-Commerce)
        </div>
      </div>
    </footer>
  );
};
