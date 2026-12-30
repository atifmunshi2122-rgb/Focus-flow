import React, { useId } from 'react';
import type { StampCategory, StampRarity } from '../../../types/fitnessPassport.ts';
import {
  CATEGORY_VISUAL_SYSTEM,
  LOCKED_VISUAL_PALETTE,
  RARITY_VISUAL_SYSTEM,
  type StampSealShape,
} from './passportTheme.ts';
import { resolveStampArtwork } from './stampArtworks.tsx';

export interface PassportStampSvgProps {
  stampId?: string;
  iconKey: string;
  category?: StampCategory;
  rarity: StampRarity;
  unlocked: boolean;
  size?: number;
  title?: string;
  showCode?: boolean;
  className?: string;
}

function getOuterSealPath(shape: StampSealShape): React.ReactNode {
  switch (shape) {
    case 'shield':
      return (
        <path d="M60 7 L104 20 V62 C104 87, 86 104, 60 113 C34 104, 16 87, 16 62 V20 Z" />
      );
    case 'octagon':
      return (
        <polygon points="39,8 81,8 112,39 112,81 81,112 39,112 8,81 8,39" />
      );
    case 'hex':
      return (
        <polygon points="60,7 107,33 107,87 60,113 13,87 13,33" />
      );
    case 'scallop': {
      // 16-point luxury wax-seal scallop silhouette
      const pts: string[] = [];
      for (let i = 0; i < 32; i++) {
        const angle = (Math.PI * 2 * i) / 32 - Math.PI / 2;
        const r = i % 2 === 0 ? 54 : 49.5;
        const x = 60 + Math.cos(angle) * r;
        const y = 60 + Math.sin(angle) * r;
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      return <polygon points={pts.join(' ')} />;
    }
    case 'circle':
    default:
      return <circle cx="60" cy="60" r="52" />;
  }
}

function getInnerWellPath(shape: StampSealShape): React.ReactNode {
  switch (shape) {
    case 'shield':
      return (
        <path d="M60 14 L97 25 V61 C97 82, 82 97, 60 105 C38 97, 23 82, 23 61 V25 Z" />
      );
    case 'octagon':
      return (
        <polygon points="42,15 78,15 105,42 105,78 78,105 42,105 15,78 15,42" />
      );
    case 'hex':
      return (
        <polygon points="60,14 100,36.5 100,83.5 60,106 20,83.5 20,36.5" />
      );
    case 'scallop':
    case 'circle':
    default:
      return <circle cx="60" cy="60" r="44.5" />;
  }
}

/**
 * Ultra-premium original SVG collectible medallion for each of the 24 Fitness Passport stamps.
 * Features bespoke per-stamp artwork, silhouette differentiation, progressive rarity metalwork,
 * and an engraved muted locked state. Zero emojis, zero remote assets.
 */
export const PassportStampSvg: React.FC<PassportStampSvgProps> = ({
  stampId,
  iconKey,
  category,
  rarity,
  unlocked,
  size = 86,
  title,
  showCode = true,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const artwork = resolveStampArtwork(stampId, iconKey);
  const rarityTheme = RARITY_VISUAL_SYSTEM[rarity];
  const categoryTheme = category ? CATEGORY_VISUAL_SYSTEM[category] : null;
  const sealShape = artwork.sealShape;

  const ringGradId = `ff-ring-${uid}`;
  const wellGradId = `ff-well-${uid}`;
  const sheenGradId = `ff-sheen-${uid}`;
  const clipId = `ff-clip-${uid}`;

  const metalPrimary = unlocked ? rarityTheme.ringPrimary : LOCKED_VISUAL_PALETTE.ringPrimary;
  const metalSecondary = unlocked ? rarityTheme.ringSecondary : LOCKED_VISUAL_PALETTE.ringSecondary;
  const metalHighlight = unlocked ? rarityTheme.ringHighlight : LOCKED_VISUAL_PALETTE.ringHighlight;
  const wellTop = unlocked ? rarityTheme.wellTop : LOCKED_VISUAL_PALETTE.wellTop;
  const wellBottom = unlocked ? rarityTheme.wellBottom : LOCKED_VISUAL_PALETTE.wellBottom;

  const artPalette = unlocked
    ? {
        primary: rarityTheme.artPrimary,
        secondary: rarityTheme.artSecondary,
        accent: rarityTheme.artAccent,
        catAccent: categoryTheme?.accent || rarityTheme.ringPrimary,
        wellBottom,
        unlocked: true,
      }
    : {
        primary: LOCKED_VISUAL_PALETTE.artPrimary,
        secondary: LOCKED_VISUAL_PALETTE.artSecondary,
        accent: LOCKED_VISUAL_PALETTE.artAccent,
        catAccent: LOCKED_VISUAL_PALETTE.artSecondary,
        wellBottom,
        unlocked: false,
      };

  const ornamentLevel = unlocked ? rarityTheme.ornamentLevel : 0;
  const accessibleLabel = title
    ? `${title} — ${unlocked ? `${rarityTheme.label} stamp unlocked` : 'Locked stamp'}: ${artwork.ariaLabel}`
    : `${artwork.ariaLabel} (${unlocked ? 'Unlocked' : 'Locked'})`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={accessibleLabel}
      className={`select-none shrink-0 transition-transform duration-300 ${className}`.trim()}
      style={{
        filter: unlocked ? `drop-shadow(0 6px 14px ${rarityTheme.glowRgba})` : undefined,
      }}
    >
      <defs>
        <linearGradient id={ringGradId} x1="12%" y1="8%" x2="88%" y2="92%">
          <stop offset="0%" stopColor={metalHighlight} />
          <stop offset="45%" stopColor={metalPrimary} />
          <stop offset="100%" stopColor={metalSecondary} />
        </linearGradient>

        <radialGradient id={wellGradId} cx="42%" cy="32%" r="72%">
          <stop offset="0%" stopColor={wellTop} />
          <stop offset="100%" stopColor={wellBottom} />
        </radialGradient>

        <linearGradient id={sheenGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="38%" stopColor="#ffffff" stopOpacity="0.04" />
          <stop offset="65%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor={metalHighlight} stopOpacity="0.12" />
        </linearGradient>

        <clipPath id={clipId}>{getInnerWellPath(sealShape)}</clipPath>
      </defs>

      {/* Outer metallic bezel */}
      <g
        fill={`url(#${wellGradId})`}
        stroke={`url(#${ringGradId})`}
        strokeWidth={unlocked ? '3.4' : '2'}
        strokeDasharray={unlocked ? undefined : '4.5 3.2'}
      >
        {getOuterSealPath(sealShape)}
      </g>

      {/* Recessed inner medallion well */}
      <g
        fill={`url(#${wellGradId})`}
        stroke={metalPrimary}
        strokeWidth="1.15"
        strokeOpacity={unlocked ? '0.65' : '0.35'}
      >
        {getInnerWellPath(sealShape)}
      </g>

      {/* Clipped interior lighting, guilloché & artwork */}
      <g clipPath={`url(#${clipId})`}>
        {/* Subtle guilloché sunburst rays for Legendary (5) & Special Edition (6) */}
        {ornamentLevel >= 5 && (
          <g stroke={metalHighlight} strokeWidth="0.65" opacity="0.16">
            {Array.from({ length: 16 }).map((_, idx) => {
              const angle = (Math.PI * 2 * idx) / 16;
              const x2 = 60 + Math.cos(angle) * 52;
              const y2 = 60 + Math.sin(angle) * 52;
              return <line key={idx} x1="60" y1="60" x2={x2.toFixed(1)} y2={y2.toFixed(1)} />;
            })}
          </g>
        )}

        {/* Double filigree ring for Epic (4+) */}
        {ornamentLevel >= 4 && (
          <circle
            cx="60"
            cy="58"
            r="36.5"
            fill="none"
            stroke={metalHighlight}
            strokeWidth="0.85"
            strokeDasharray="1.8 2.6"
            opacity="0.48"
          />
        )}

        {/* Category subtle ambient core glow when unlocked */}
        {unlocked && (
          <circle
            cx="60"
            cy="56"
            r="28"
            fill={artPalette.catAccent}
            opacity="0.09"
          />
        )}

        {/* Bespoke per-stamp vector artwork */}
        <g opacity={unlocked ? 1 : 0.34}>
          {artwork.renderArt(artPalette)}
        </g>

        {/* Diagonal metallic specular glass sheen on unlocked stamps */}
        {unlocked && (
          <rect x="0" y="0" width="120" height="120" fill={`url(#${sheenGradId})`} />
        )}
      </g>

      {/* Cardinal / corner ornamental rivets for Rare (3+) */}
      {ornamentLevel >= 3 && (
        <g fill={metalHighlight} opacity="0.9">
          <circle cx="60" cy="12.5" r="1.7" />
          <circle cx="105.5" cy="60" r="1.5" />
          <circle cx="14.5" cy="60" r="1.5" />
        </g>
      )}

      {/* Top crown diamond for Legendary (5) & Special Edition (6) */}
      {ornamentLevel >= 5 && (
        <polygon
          points="60,8 63.5,12.5 60,17 56.5,12.5"
          fill={metalHighlight}
          stroke={metalSecondary}
          strokeWidth="0.8"
        />
      )}

      {/* Bottom engraved stamp plate: Serial Code when unlocked, Precision Padlock when locked */}
      {unlocked ? (
        showCode && (
          <g>
            <rect
              x="36"
              y="88.5"
              width="48"
              height="13.5"
              rx="6.75"
              fill={wellBottom}
              stroke={metalPrimary}
              strokeWidth="1.15"
            />
            <text
              x="60"
              y="97.8"
              textAnchor="middle"
              fontSize="7.4"
              fontWeight="700"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
              fill={metalHighlight}
              letterSpacing="1.1"
            >
              {artwork.code}
            </text>
          </g>
        )
      ) : (
        <g>
          <rect
            x="40"
            y="88"
            width="40"
            height="14"
            rx="7"
            fill="#0b101b"
            stroke="#334155"
            strokeWidth="1"
          />
          {/* Minimal precision padlock vector (no emoji) */}
          <path
            d="M49.5 94 V92.5 C49.5 91.1 50.6 90 52 90 C53.4 90 54.5 91.1 54.5 92.5 V94"
            fill="none"
            stroke="#64748b"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
          <rect x="48.5" y="94" width="7" height="4.8" rx="1.1" fill="#64748b" />
          <text
            x="66"
            y="97.4"
            textAnchor="middle"
            fontSize="6.4"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
            fill="#64748b"
            letterSpacing="0.8"
          >
            LOCK
          </text>
        </g>
      )}
    </svg>
  );
};
