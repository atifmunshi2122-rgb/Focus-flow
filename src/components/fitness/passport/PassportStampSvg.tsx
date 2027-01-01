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
        <path d="M60 5 L106 18.5 V62 C106 88.5, 87 106, 60 115 C33 106, 14 88.5, 14 62 V18.5 Z" />
      );
    case 'octagon':
      return (
        <polygon points="38.5,6.5 81.5,6.5 113.5,38.5 113.5,81.5 81.5,113.5 38.5,113.5 6.5,81.5 6.5,38.5" />
      );
    case 'hex':
      return (
        <polygon points="60,5 108.5,32.5 108.5,87.5 60,115 11.5,87.5 11.5,32.5" />
      );
    case 'scallop': {
      // 18-point luxury collector wax-seal scallop silhouette
      const pts: string[] = [];
      for (let i = 0; i < 36; i++) {
        const angle = (Math.PI * 2 * i) / 36 - Math.PI / 2;
        const r = i % 2 === 0 ? 55 : 50.2;
        const x = 60 + Math.cos(angle) * r;
        const y = 60 + Math.sin(angle) * r;
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      return <polygon points={pts.join(' ')} />;
    }
    case 'circle':
    default:
      return <circle cx="60" cy="60" r="53.5" />;
  }
}

function getMidBevelPath(shape: StampSealShape): React.ReactNode {
  switch (shape) {
    case 'shield':
      return (
        <path d="M60 10.5 L100.5 22.5 V61.5 C100.5 85, 84 100.5, 60 109 C36 100.5, 19.5 85, 19.5 61.5 V22.5 Z" />
      );
    case 'octagon':
      return (
        <polygon points="40.5,11.5 79.5,11.5 108.5,40.5 108.5,79.5 79.5,108.5 40.5,108.5 11.5,79.5 11.5,40.5" />
      );
    case 'hex':
      return (
        <polygon points="60,10.5 103.5,35 103.5,85 60,109.5 16.5,85 16.5,35" />
      );
    case 'scallop':
    case 'circle':
    default:
      return <circle cx="60" cy="60" r="47.5" />;
  }
}

function getInnerWellPath(shape: StampSealShape): React.ReactNode {
  switch (shape) {
    case 'shield':
      return (
        <path d="M60 15 L96 25.5 V61 C96 81.5, 81.5 96, 60 104 C38.5 96, 24 81.5, 24 61 V25.5 Z" />
      );
    case 'octagon':
      return (
        <polygon points="42.5,15.5 77.5,15.5 104.5,42.5 104.5,77.5 77.5,104.5 42.5,104.5 15.5,77.5 15.5,42.5" />
      );
    case 'hex':
      return (
        <polygon points="60,15 99,37 99,83 60,105 21,83 21,37" />
      );
    case 'scallop':
    case 'circle':
    default:
      return <circle cx="60" cy="60" r="43.5" />;
  }
}

/**
 * Luxury die-struck collectible medallion SVG for each of the 24 Fitness Passport stamps.
 * Features multi-layered metallic bezels, machined coin edges, recessed enamel wells,
 * progressive rarity ornamentation, bespoke per-stamp artwork, and an engraved graphite locked state.
 * Zero emojis, zero remote assets, collision-free scoped SVG IDs.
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

  const bezelGradId = `ff-bz-${uid}`;
  const bevelGradId = `ff-bv-${uid}`;
  const wellGradId = `ff-wl-${uid}`;
  const sheenGradId = `ff-sh-${uid}`;
  const domeGradId = `ff-dm-${uid}`;
  const clipId = `ff-cp-${uid}`;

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
    ? `${title} — ${unlocked ? `${rarityTheme.label} ${rarityTheme.metalName} stamp unlocked` : 'Locked stamp'}: ${artwork.ariaLabel}`
    : `${artwork.ariaLabel} (${unlocked ? 'Unlocked' : 'Locked'})`;

  const showMilledEdge = sealShape === 'circle' || sealShape === 'scallop';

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
        {/* Multi-stop anisotropic metallic outer bezel */}
        <linearGradient id={bezelGradId} x1="10%" y1="5%" x2="90%" y2="95%">
          <stop offset="0%" stopColor={metalHighlight} />
          <stop offset="28%" stopColor={metalPrimary} />
          <stop offset="56%" stopColor={metalSecondary} />
          <stop offset="82%" stopColor={metalPrimary} />
          <stop offset="100%" stopColor={metalHighlight} stopOpacity="0.92" />
        </linearGradient>

        {/* Inverted inner chamfer bevel for realistic recessed 3D coin step */}
        <linearGradient id={bevelGradId} x1="88%" y1="88%" x2="12%" y2="12%">
          <stop offset="0%" stopColor={metalHighlight} stopOpacity="0.72" />
          <stop offset="45%" stopColor={metalSecondary} stopOpacity="0.95" />
          <stop offset="100%" stopColor={metalPrimary} stopOpacity="0.88" />
        </linearGradient>

        {/* Deep enamel interior well */}
        <radialGradient id={wellGradId} cx="38%" cy="28%" r="76%">
          <stop offset="0%" stopColor={wellTop} />
          <stop offset="68%" stopColor={wellBottom} />
          <stop offset="100%" stopColor="#05080f" />
        </radialGradient>

        {/* Diagonal brushed metallic specular sheen */}
        <linearGradient id={sheenGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.20" />
          <stop offset="30%" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="52%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="80%" stopColor={metalHighlight} stopOpacity="0.05" />
          <stop offset="100%" stopColor={metalHighlight} stopOpacity="0.14" />
        </linearGradient>

        {/* Domed enamel top-hemisphere glass arc */}
        <radialGradient id={domeGradId} cx="50%" cy="18%" r="55%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={unlocked ? '0.16' : '0.07'} />
          <stop offset="60%" stopColor="#ffffff" stopOpacity="0.02" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>

        <clipPath id={clipId}>{getInnerWellPath(sealShape)}</clipPath>
      </defs>

      {/* Layer 1: Dark coin perimeter base */}
      <g
        fill={metalSecondary}
        stroke="#05080f"
        strokeWidth="1.2"
      >
        {getOuterSealPath(sealShape)}
      </g>

      {/* Layer 2: Brushed metallic outer bezel */}
      <g
        fill={`url(#${bezelGradId})`}
        stroke={unlocked ? metalHighlight : '#64748b'}
        strokeWidth={unlocked ? '0.85' : '0.6'}
        strokeOpacity={unlocked ? '0.55' : '0.35'}
      >
        {getOuterSealPath(sealShape)}
      </g>

      {/* Layer 3: Precision-machined coin reeding ticks (circular & scalloped seals) */}
      {showMilledEdge && (
        <g stroke={metalSecondary} strokeWidth={unlocked ? '0.9' : '0.7'} opacity={unlocked ? '0.62' : '0.38'}>
          {Array.from({ length: 36 }).map((_, idx) => {
            const angle = (Math.PI * 2 * idx) / 36;
            const r1 = sealShape === 'scallop' ? 48.2 : 48.4;
            const r2 = sealShape === 'scallop' ? 50.0 : 52.3;
            const x1 = 60 + Math.cos(angle) * r1;
            const y1 = 60 + Math.sin(angle) * r1;
            const x2 = 60 + Math.cos(angle) * r2;
            const y2 = 60 + Math.sin(angle) * r2;
            return (
              <line
                key={idx}
                x1={x1.toFixed(1)}
                y1={y1.toFixed(1)}
                x2={x2.toFixed(1)}
                y2={y2.toFixed(1)}
              />
            );
          })}
        </g>
      )}

      {/* Layer 4: Inverted chamfered mid-bevel ring for physical depth */}
      <g
        fill={`url(#${bevelGradId})`}
        stroke={unlocked ? metalSecondary : '#1e293b'}
        strokeWidth="0.9"
      >
        {getMidBevelPath(sealShape)}
      </g>

      {/* Layer 5: Recessed dark enamel interior well */}
      <g
        fill={`url(#${wellGradId})`}
        stroke={unlocked ? metalPrimary : '#3d4859'}
        strokeWidth={unlocked ? '1.35' : '1.0'}
        strokeOpacity={unlocked ? '0.78' : '0.45'}
        strokeDasharray={unlocked ? undefined : '4.2 3'}
      >
        {getInnerWellPath(sealShape)}
      </g>

      {/* Layer 6: Clipped interior guilloché, lighting & bespoke artwork */}
      <g clipPath={`url(#${clipId})`}>
        {/* Subtle engraved inner chapter ring */}
        <circle
          cx="60"
          cy="58"
          r="39.5"
          fill="none"
          stroke={metalPrimary}
          strokeWidth="0.65"
          opacity={unlocked ? '0.32' : '0.22'}
        />

        {/* Subtle engine-turned concentric texture on Uncommon (2+) */}
        {ornamentLevel >= 2 && (
          <circle
            cx="60"
            cy="58"
            r="34.5"
            fill="none"
            stroke={metalHighlight}
            strokeWidth="0.55"
            strokeDasharray="1.2 2.4"
            opacity="0.24"
          />
        )}

        {/* Radial guilloché sunburst lathe lines for Legendary (5) & Special Edition (6) */}
        {ornamentLevel >= 5 && (
          <g stroke={metalHighlight} strokeWidth="0.55" opacity="0.16">
            {Array.from({ length: 24 }).map((_, idx) => {
              const angle = (Math.PI * 2 * idx) / 24;
              const x2 = 60 + Math.cos(angle) * 52;
              const y2 = 58 + Math.sin(angle) * 52;
              return <line key={idx} x1="60" y1="58" x2={x2.toFixed(1)} y2={y2.toFixed(1)} />;
            })}
          </g>
        )}

        {/* Double filigree pearl ring for Epic (4+) */}
        {ornamentLevel >= 4 && (
          <circle
            cx="60"
            cy="58"
            r="37"
            fill="none"
            stroke={metalHighlight}
            strokeWidth="0.9"
            strokeDasharray="1.5 2.8"
            opacity="0.46"
          />
        )}

        {/* Subtle flanking lower laurel arcs inside well for Legendary (5+) */}
        {ornamentLevel >= 5 && (
          <g fill="none" stroke={metalHighlight} strokeWidth="0.9" strokeLinecap="round" opacity="0.38">
            <path d="M31 74 C24 64, 24 50, 31 40" />
            <path d="M89 74 C96 64, 96 50, 89 40" />
            <path d="M26 57 L29.5 54 M26.5 64 L30 61.5 M94 57 L90.5 54 M93.5 64 L90 61.5" />
          </g>
        )}

        {/* Restrained ambient category enamel depth */}
        {unlocked && (
          <circle
            cx="60"
            cy="56"
            r="29"
            fill={artPalette.catAccent}
            opacity="0.10"
          />
        )}

        {/* Bespoke embossed per-stamp vector artwork */}
        <g opacity={unlocked ? 1 : 0.56}>
          {artwork.renderArt(artPalette)}
        </g>

        {/* Domed top-hemisphere enamel reflection */}
        <ellipse cx="60" cy="30" rx="40" ry="24" fill={`url(#${domeGradId})`} />

        {/* Diagonal metallic specular glass sheen */}
        {unlocked && (
          <rect x="0" y="0" width="120" height="120" fill={`url(#${sheenGradId})`} />
        )}
      </g>

      {/* Layer 7: Cardinal / corner machined rivets for Rare (3+) */}
      {ornamentLevel >= 3 && (
        <g>
          <circle cx="60" cy="11.2" r="2.0" fill={metalHighlight} stroke={metalSecondary} strokeWidth="0.65" />
          <circle cx="107.2" cy="60" r="1.75" fill={metalHighlight} stroke={metalSecondary} strokeWidth="0.6" />
          <circle cx="12.8" cy="60" r="1.75" fill={metalHighlight} stroke={metalSecondary} strokeWidth="0.6" />
        </g>
      )}

      {/* Layer 8: Side faceted star rivets for Special Edition (6) */}
      {ornamentLevel >= 6 && (
        <g fill={metalHighlight} stroke={metalSecondary} strokeWidth="0.55">
          <polygon points="107.2,56.6 108.1,59.1 110.6,60 108.1,60.9 107.2,63.4 106.3,60.9 103.8,60 106.3,59.1" />
          <polygon points="12.8,56.6 13.7,59.1 16.2,60 13.7,60.9 12.8,63.4 11.9,60.9 9.4,60 11.9,59.1" />
        </g>
      )}

      {/* Layer 9: Top faceted crown diamond for Legendary (5) & Special Edition (6) */}
      {ornamentLevel >= 5 && (
        <polygon
          points="60,6.2 64.2,11.2 60,16.2 55.8,11.2"
          fill={metalHighlight}
          stroke={metalSecondary}
          strokeWidth="0.85"
        />
      )}

      {/* Layer 10: Bottom engraved beveled serial plate or precision graphite padlock */}
      {unlocked ? (
        showCode && (
          <g>
            <rect
              x="34.5"
              y="88"
              width="51"
              height="14.5"
              rx="7.25"
              fill={wellBottom}
              stroke={`url(#${bezelGradId})`}
              strokeWidth="1.25"
            />
            <line
              x1="43"
              y1="89.4"
              x2="77"
              y2="89.4"
              stroke={metalHighlight}
              strokeWidth="0.55"
              opacity="0.45"
            />
            <text
              x="60"
              y="97.8"
              textAnchor="middle"
              fontSize="7.4"
              fontWeight="700"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
              fill={metalHighlight}
              letterSpacing="1.15"
            >
              {artwork.code}
            </text>
          </g>
        )
      ) : (
        <g>
          <rect
            x="38.5"
            y="88"
            width="43"
            height="14.5"
            rx="7.25"
            fill="#0d121d"
            stroke="#475569"
            strokeWidth="1.05"
          />
          <path
            d="M49.5 94.2 V92.6 C49.5 91.2 50.6 90.1 52 90.1 C53.4 90.1 54.5 91.2 54.5 92.6 V94.2"
            fill="none"
            stroke="#8e9cb0"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <rect x="48.5" y="94.1" width="7" height="4.9" rx="1.1" fill="#8e9cb0" />
          <text
            x="66.5"
            y="97.6"
            textAnchor="middle"
            fontSize="6.4"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
            fill="#8e9cb0"
            letterSpacing="0.85"
          >
            LOCK
          </text>
        </g>
      )}
    </svg>
  );
};
