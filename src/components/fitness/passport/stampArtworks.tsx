import React, { useId } from 'react';
import type { StampCategory } from '../../../types/fitnessPassport.ts';
import type { StampSealShape } from './passportTheme.ts';

export interface StampArtPalette {
  primary: string;
  secondary: string;
  accent: string;
  catAccent: string;
  wellBottom: string;
  unlocked: boolean;
}

export interface StampArtworkMeta {
  stampId: string;
  code: string;
  sealShape: StampSealShape;
  ariaLabel: string;
  renderArt: (p: StampArtPalette) => React.ReactNode;
}

/**
 * 24 individually art-directed, embossed luxury medallion illustrations — one per stamp in STAMP_CATALOG.
 * Coordinate system: 120x120 medallion canvas, focal center (60, 56), safe art radius ~31.
 * Zero emojis, zero external URLs.
 */
export const STAMP_ARTWORK_REGISTRY: Record<string, StampArtworkMeta> = {
  // ─── 1. WALKING ───────────────────────────────────────────────────────────
  st_walk_1: {
    stampId: 'st_walk_1',
    code: 'WLK-01',
    sealShape: 'circle',
    ariaLabel: 'Sculpted athletic walking shoe stepping onto an engraved milestone trail marker',
    renderArt: (p) => (
      <g>
        {/* Horizon baseplate & contact shadow */}
        <path d="M27 74.5 Q60 70.5 93 74.5" stroke={p.secondary} strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
        <ellipse cx="62" cy="73.5" rx="22" ry="2.2" fill={p.wellBottom} opacity="0.7" />
        <ellipse cx="38" cy="77.2" rx="3.4" ry="1.2" fill={p.accent} opacity="0.45" />
        <ellipse cx="47" cy="78.4" rx="2" ry="0.8" fill={p.accent} opacity="0.32" />
        {/* Delicate stride breeze lines */}
        <path d="M29 52 C34 49, 39 49, 43 50.5" stroke={p.catAccent} strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.72" />
        <path d="M27 58 C32 56, 36 56, 39.5 57" stroke={p.accent} strokeWidth="1" strokeLinecap="round" fill="none" opacity="0.52" />
        <path d="M31 63.5 C34 62.5, 36 62.5, 38 63" stroke={p.secondary} strokeWidth="0.9" strokeLinecap="round" fill="none" opacity="0.45" />
        {/* Embossed athletic walking shoe upper */}
        <path
          d="M38 62.5 L42.5 46 C43.8 43.8 47.2 44.2 49.2 47.2 C52 51.5 56 52.8 60.5 50.5 L65.5 48 C67.8 47.2 69.8 49.2 71.5 53 L83.5 58 C87.8 59.8 89.8 63.2 88.6 66.8 L87.5 68 H38.5 Z"
          fill={p.primary}
          fillOpacity="0.22"
          stroke={p.primary}
          strokeWidth="1.85"
          strokeLinejoin="round"
        />
        {/* Toe cap & heel counter overlay */}
        <path
          d="M73 53.8 C75 58, 76.5 63, 77 67.5 H87.5 L88.4 66 C89.2 63 87 60 83 58.3 Z"
          fill={p.accent}
          fillOpacity="0.22"
          stroke={p.secondary}
          strokeWidth="1"
        />
        <path
          d="M39 62.5 L42.8 48 C45 50 47.5 53.5 47 67.5 H38.5 Z"
          fill={p.secondary}
          fillOpacity="0.28"
        />
        {/* Sculpted midsole with shock cushion & tread */}
        <path
          d="M37.5 67.6 H88.5 C88.5 70.6 86 72.2 82.2 72.2 H41.5 C38.5 72.2 37 70.6 37.5 67.6 Z"
          fill={p.catAccent}
          fillOpacity="0.34"
          stroke={p.accent}
          strokeWidth="1.4"
        />
        <path d="M44 72.2 L45.2 69.8 M52 72.2 L53 69.8 M60 72.2 L61 69.8 M68 72.2 L69 69.8 M76 72.2 L77 69.8" stroke={p.wellBottom} strokeWidth="1.15" />
        {/* Precision laces & aerodynamic side wing */}
        <path d="M61.5 51.5 L65.5 54.5 M65.5 53.2 L69.5 56.2 M69.5 55 L73.5 58" stroke={p.accent} strokeWidth="1.35" strokeLinecap="round" />
        <path d="M47 61 L58.5 57.2 L65.5 61.5 L57 60.8 Z" fill={p.catAccent} fillOpacity="0.7" stroke={p.primary} strokeWidth="0.8" strokeLinejoin="round" />
        {/* Highlight edge along collar */}
        <path d="M44.5 46.8 C46.5 51 50.5 53.2 55.5 52.2" stroke={p.primary} strokeWidth="1.1" fill="none" opacity="0.85" />
      </g>
    ),
  },

  st_walk_5: {
    stampId: 'st_walk_5',
    code: 'WLK-05',
    sealShape: 'circle',
    ariaLabel: 'Panoramic mountain trail rising toward a radiant horizon sun with pine ridge and cairn stones',
    renderArt: (p) => (
      <g>
        {/* Radiant sunrise halo */}
        <circle cx="60" cy="40.5" r="12" fill={p.catAccent} fillOpacity="0.10" />
        <circle cx="60" cy="40.5" r="7.2" fill={p.catAccent} fillOpacity="0.28" stroke={p.accent} strokeWidth="1.5" />
        <path
          d="M60 28 V30.8 M48 32.5 L50.2 34.7 M72 32.5 L69.8 34.7 M43.5 40.5 H46.8 M73.2 40.5 H76.5 M53.5 30 L54.6 32.2 M66.5 30 L65.4 32.2"
          stroke={p.accent}
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.78"
        />
        {/* Far alpine peak ridge */}
        <path
          d="M27 59 L40 46 L50 53 L60 48 L70 53 L80 45 L93 59 L93 74 Q60 79 27 74 Z"
          fill={p.secondary}
          fillOpacity="0.22"
          stroke={p.secondary}
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        {/* Mid-ground rolling valley */}
        <path
          d="M27 65 Q43 52 59 61 Q75 53 93 65 L93 75 Q60 80 27 75 Z"
          fill={p.wellBottom}
          stroke={p.primary}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Silhouette pine trees on left ridge */}
        <g fill={p.primary} opacity="0.8">
          <polygon points="37,54 33.8,61 40.2,61" />
          <polygon points="43,57 40.5,63 45.5,63" opacity="0.75" />
        </g>
        {/* Sculpted S-curve expedition trail */}
        <path
          d="M54 76.5 C46 69.5, 69 64.5, 62.5 58.2 C58 54, 57 51.5, 60 48.2"
          fill="none"
          stroke={p.primary}
          strokeWidth="3.8"
          strokeLinecap="round"
        />
        <path
          d="M54 76.5 C46 69.5, 69 64.5, 62.5 58.2 C58 54, 57 51.5, 60 48.2"
          fill="none"
          stroke={p.catAccent}
          strokeWidth="1.3"
          strokeDasharray="2.4 2.4"
          strokeLinecap="round"
        />
        {/* Milestone cairn stone stack on right */}
        <ellipse cx="77.5" cy="71" rx="5.2" ry="2.1" fill={p.primary} fillOpacity="0.34" stroke={p.primary} strokeWidth="1.15" />
        <ellipse cx="77.5" cy="67.6" rx="3.7" ry="1.6" fill={p.catAccent} fillOpacity="0.36" stroke={p.accent} strokeWidth="1.1" />
        <ellipse cx="77.5" cy="64.8" rx="2.2" ry="1.15" fill={p.primary} stroke={p.primary} strokeWidth="0.9" />
      </g>
    ),
  },

  st_walk_15: {
    stampId: 'st_walk_15',
    code: 'WLK-15',
    sealShape: 'circle',
    ariaLabel: 'Sovereign expedition topographic compass medallion framed by twin embossed stride footprints',
    renderArt: (p) => (
      <g>
        {/* Engraved topographic contour elevation lines */}
        <path d="M29 44 C39 34, 81 34, 91 44" fill="none" stroke={p.secondary} strokeWidth="0.9" opacity="0.45" />
        <path d="M31 48 C41 40, 79 40, 89 48" fill="none" stroke={p.secondary} strokeWidth="0.7" strokeDasharray="2 2" opacity="0.35" />
        <path d="M28 67 C40 77, 80 77, 92 67" fill="none" stroke={p.secondary} strokeWidth="0.9" opacity="0.45" />
        {/* Outer compass ring with degree ticks */}
        <circle cx="60" cy="56" r="19" fill={p.wellBottom} stroke={p.primary} strokeWidth="1.8" />
        <circle cx="60" cy="56" r="15.5" fill="none" stroke={p.catAccent} strokeWidth="0.9" strokeDasharray="1.4 2.1" />
        <path
          d="M60 35.5 V39 M60 73 V76.5 M40.5 56 H43.5 M76.5 56 H79.5"
          stroke={p.accent}
          strokeWidth="1.35"
          strokeLinecap="round"
        />
        {/* Four-point secondary compass rose */}
        <polygon points="48.5,44.5 60,52.5 71.5,44.5 63.5,56 71.5,67.5 60,59.5 48.5,67.5 56.5,56" fill={p.secondary} fillOpacity="0.28" stroke={p.secondary} strokeWidth="0.75" />
        {/* Primary dual-tone magnetic needle */}
        <polygon points="60,39.5 64.2,56 60,59 55.8,56" fill={p.catAccent} stroke={p.primary} strokeWidth="1" strokeLinejoin="round" />
        <polygon points="60,72.5 64.2,56 60,53 55.8,56" fill={p.secondary} fillOpacity="0.52" stroke={p.secondary} strokeWidth="0.9" strokeLinejoin="round" />
        <circle cx="60" cy="56" r="2.8" fill={p.primary} stroke={p.wellBottom} strokeWidth="0.9" />
        {/* Left embossed footprint */}
        <path
          d="M34.5 52.5 C32.5 47.2, 36.8 44, 38.8 47.5 C40.4 50.5, 39 54.5, 36.8 55.5 C35.2 56, 35 54, 34.5 52.5 Z"
          fill={p.primary}
          fillOpacity="0.34"
          stroke={p.primary}
          strokeWidth="1.15"
        />
        <ellipse cx="37.2" cy="60.4" rx="2.1" ry="2.7" fill={p.primary} fillOpacity="0.34" stroke={p.primary} strokeWidth="1.05" />
        {/* Right embossed footprint */}
        <path
          d="M85.5 59.5 C87.5 54.2, 83.2 51, 81.2 54.5 C79.6 57.5, 81 61.5, 83.2 62.5 C84.8 63, 85 61, 85.5 59.5 Z"
          fill={p.primary}
          fillOpacity="0.34"
          stroke={p.primary}
          strokeWidth="1.15"
        />
        <ellipse cx="82.8" cy="67.4" rx="2.1" ry="2.7" fill={p.primary} fillOpacity="0.34" stroke={p.primary} strokeWidth="1.05" />
      </g>
    ),
  },

  // ─── 2. RUNNING ───────────────────────────────────────────────────────────
  st_run_1: {
    stampId: 'st_run_1',
    code: 'RUN-01',
    sealShape: 'shield',
    ariaLabel: 'Sculpted sprinter bursting off a track line with aerodynamic slipstream ribbons',
    renderArt: (p) => (
      <g>
        {/* Layered aerodynamic speed ribbons */}
        <path d="M27 42.5 H44.5" stroke={p.catAccent} strokeWidth="1.7" strokeLinecap="round" opacity="0.82" />
        <path d="M25 50.5 H39.5" stroke={p.accent} strokeWidth="1.35" strokeLinecap="round" opacity="0.68" />
        <path d="M29 58.5 H41" stroke={p.secondary} strokeWidth="1.15" strokeLinecap="round" opacity="0.55" />
        {/* Track baseline with lane tick marks */}
        <path d="M30 76 H90" stroke={p.secondary} strokeWidth="1.7" strokeLinecap="round" opacity="0.72" />
        <path d="M34 79 H86" stroke={p.catAccent} strokeWidth="0.9" strokeDasharray="4 3" opacity="0.48" />
        {/* Starting energy halo arc behind stride */}
        <path d="M72.5 40 C83.5 47, 86.5 60, 81 71.5" fill="none" stroke={p.accent} strokeWidth="1.35" strokeDasharray="3 2.5" opacity="0.72" />
        {/* Sprinter head & dynamic torso */}
        <circle cx="67.5" cy="38.5" r="4.9" fill={p.primary} stroke={p.wellBottom} strokeWidth="0.8" />
        <path
          d="M64.5 44.8 L56 57.2"
          stroke={p.primary}
          strokeWidth="4.4"
          strokeLinecap="round"
        />
        {/* Dynamic pumping arms */}
        <path
          d="M62.5 46.8 L74 52.8 L78.5 49"
          stroke={p.primary}
          strokeWidth="2.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M62.5 46.8 L51.5 52.5 L45.5 49"
          stroke={p.accent}
          strokeWidth="2.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Driving sprint stride legs */}
        <path
          d="M56 57.2 L68.5 61.5 L77 74.5"
          stroke={p.primary}
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M56 57.2 L47 65.5 L37.5 72"
          stroke={p.primary}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </g>
    ),
  },

  st_run_5: {
    stampId: 'st_run_5',
    code: 'RUN-05',
    sealShape: 'shield',
    ariaLabel: 'Perspective stadium track lanes converging toward a winged Olympic victory crest',
    renderArt: (p) => (
      <g>
        {/* Perspective track surface */}
        <polygon points="31,76 49,49.5 71,49.5 89,76" fill={p.catAccent} fillOpacity="0.10" />
        <path d="M32 76 L50 49.5 M46 76.5 L55.5 49.5 M60 76.5 L60 49.5 M74 76.5 L64.5 49.5 M88 76 L70 49.5" stroke={p.secondary} strokeWidth="1.45" opacity="0.78" />
        {/* Distance meter bars across track */}
        <path d="M37 70 H83 M43 62 H77 M48.5 55 H71.5" stroke={p.catAccent} strokeWidth="1.05" strokeDasharray="3 2.5" opacity="0.62" />
        {/* Layered winged athletic victory crest */}
        <path
          d="M60 47.5 C51 44.5, 41 40, 33 32 C41 34, 48.5 35.5, 55.5 38.5 C50 34, 45 29.8, 39.5 26.8 C48.5 30, 55 33.5, 60 39 C65 33.5, 71.5 30, 80.5 26.8 C75 29.8, 70 34, 64.5 38.5 C71.5 35.5, 79 34, 87 32 C79 40, 69 44.5, 60 47.5 Z"
          fill={p.catAccent}
          fillOpacity="0.32"
          stroke={p.primary}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Inner feather ribs */}
        <path d="M55 41 L43 34.5 M65 41 L77 34.5" stroke={p.accent} strokeWidth="1" opacity="0.75" strokeLinecap="round" />
        {/* Center victory medallion pin */}
        <circle cx="60" cy="43" r="4.2" fill={p.wellBottom} stroke={p.primary} strokeWidth="1.5" />
        <polygon points="60,40.2 61.1,42.3 63.3,42.5 61.6,44 62.1,46.2 60,45 57.9,46.2 58.4,44 56.7,42.5 58.9,42.3" fill={p.primary} />
      </g>
    ),
  },

  st_run_15: {
    stampId: 'st_run_15',
    code: 'RUN-15',
    sealShape: 'shield',
    ariaLabel: 'Mechanical precision chronograph stopwatch framed by victory laurel branches',
    renderArt: (p) => (
      <g>
        {/* Top crown knob & twin side pushers */}
        <rect x="55.5" y="29.5" width="9" height="4.8" rx="1.3" fill={p.accent} stroke={p.primary} strokeWidth="0.9" />
        <path d="M60 34.3 V38.2" stroke={p.accent} strokeWidth="2.2" />
        <path d="M71.5 37 L75 33.5" stroke={p.accent} strokeWidth="2.4" strokeLinecap="round" />
        <path d="M48.5 37 L45 33.5" stroke={p.accent} strokeWidth="2.4" strokeLinecap="round" />
        {/* Outer chronograph stepped bezel */}
        <circle cx="60" cy="56.5" r="19" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.2" />
        <circle cx="60" cy="56.5" r="15.4" fill="none" stroke={p.secondary} strokeWidth="1" />
        {/* Tachymeter ticks */}
        <path
          d="M60 41.8 V44 M60 69 V71.2 M45.2 56.5 H47.5 M72.5 56.5 H74.8 M49.5 46 L51.2 47.7 M70.5 46 L68.8 47.7 M49.5 67 L51.2 65.3 M70.5 67 L68.8 65.3"
          stroke={p.accent}
          strokeWidth="1.15"
          strokeLinecap="round"
        />
        {/* Split-sector enamel sweep */}
        <path d="M60 56.5 L60 44.5 A12 12 0 0 1 71 51.8 Z" fill={p.catAccent} fillOpacity="0.34" />
        {/* Sub-second dial */}
        <circle cx="60" cy="63.5" r="3.4" fill="none" stroke={p.secondary} strokeWidth="0.85" />
        <line x1="60" y1="63.5" x2="62.2" y2="62.2" stroke={p.accent} strokeWidth="0.9" strokeLinecap="round" />
        {/* Primary hands */}
        <path d="M60 56.5 L60 44.2" stroke={p.primary} strokeWidth="2.1" strokeLinecap="round" />
        <path d="M60 56.5 L69.8 52.5" stroke={p.catAccent} strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="60" cy="56.5" r="2.4" fill={p.accent} stroke={p.wellBottom} strokeWidth="0.8" />
        {/* Victory laurel wreath arcs */}
        <path d="M35.5 70 C30.5 61.5, 30.8 50.5, 36.8 42.5" fill="none" stroke={p.accent} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M84.5 70 C89.5 61.5, 89.2 50.5, 83.2 42.5" fill="none" stroke={p.accent} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M31.8 50.5 L36.2 48.2 M31 57.5 L35.8 55 M32.5 64 L37 61.8 M88.2 50.5 L83.8 48.2 M89 57.5 L84.2 55 M87.5 64 L83 61.8" stroke={p.accent} strokeWidth="1.35" strokeLinecap="round" />
      </g>
    ),
  },

  // ─── 3. CYCLING ───────────────────────────────────────────────────────────
  st_cycle_1: {
    stampId: 'st_cycle_1',
    code: 'CYC-01',
    sealShape: 'octagon',
    ariaLabel: 'Precision-machined racing bicycle aero wheel with tangential spokes and geared cassette hub',
    renderArt: (p) => (
      <g>
        {/* Outer treaded tire & deep-section aero carbon rim */}
        <circle cx="60" cy="54.5" r="22" fill="none" stroke={p.primary} strokeWidth="3.4" />
        <circle cx="60" cy="54.5" r="18.2" fill="none" stroke={p.catAccent} strokeWidth="1.6" />
        <circle cx="60" cy="54.5" r="15.8" fill="none" stroke={p.secondary} strokeWidth="0.9" strokeDasharray="3 2.5" />
        {/* 12-spoke precision radial/tangential wheel */}
        <g stroke={p.secondary} strokeWidth="1.05" opacity="0.82">
          <line x1="60" y1="36.5" x2="60" y2="72.5" />
          <line x1="42" y1="54.5" x2="78" y2="54.5" />
          <line x1="47.3" y1="41.8" x2="72.7" y2="67.2" />
          <line x1="72.7" y1="41.8" x2="47.3" y2="67.2" />
          <line x1="51" y1="39" x2="69" y2="70" opacity="0.55" />
          <line x1="69" y1="39" x2="51" y2="70" opacity="0.55" />
        </g>
        {/* Valve stem */}
        <line x1="60" y1="36.8" x2="60" y2="41" stroke={p.accent} strokeWidth="1.6" strokeLinecap="round" />
        {/* Geared cassette hub */}
        <circle cx="60" cy="54.5" r="7.2" fill={p.wellBottom} stroke={p.accent} strokeWidth="1.8" />
        <circle cx="60" cy="54.5" r="4.5" fill="none" stroke={p.catAccent} strokeWidth="1" strokeDasharray="1.8 1.5" />
        <circle cx="60" cy="54.5" r="2.2" fill={p.primary} />
        {/* Open road horizon & speed tick */}
        <path d="M28 79 H92" stroke={p.catAccent} strokeWidth="1.6" strokeLinecap="round" opacity="0.72" />
        <path d="M35 79 L41 75.5 M79 79 L85 75.5" stroke={p.secondary} strokeWidth="1.1" opacity="0.6" />
      </g>
    ),
  },

  st_cycle_5: {
    stampId: 'st_cycle_5',
    code: 'CYC-05',
    sealShape: 'octagon',
    ariaLabel: 'Road racing bicycle climbing an alpine switchback pass below faceted snow-capped peaks',
    renderArt: (p) => (
      <g>
        {/* Faceted alpine peaks */}
        <path
          d="M27 56.5 L45 33 L58 48.5 L71 31 L93 56.5"
          fill={p.secondary}
          fillOpacity="0.18"
          stroke={p.secondary}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Sunlit snow-cap facets */}
        <polygon points="45,33 50.5,39.5 46,41.5 42.5,39" fill={p.primary} fillOpacity="0.32" />
        <polygon points="71,31 77.5,39 72,41.5 67.5,38.5" fill={p.primary} fillOpacity="0.32" />
        {/* Road bike silhouette ascending climb */}
        <g transform="translate(0, 6.5)">
          <circle cx="43.5" cy="63" r="8.8" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.1" />
          <circle cx="43.5" cy="63" r="5.5" fill="none" stroke={p.secondary} strokeWidth="0.9" strokeDasharray="2 2" />
          <circle cx="76.5" cy="56.5" r="8.8" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.1" />
          <circle cx="76.5" cy="56.5" r="5.5" fill="none" stroke={p.secondary} strokeWidth="0.9" strokeDasharray="2 2" />
          {/* Aero diamond frame */}
          <path
            d="M43.5 63 L58 60 L68.5 47.5 L51 51 Z M58 60 L50.5 46 M68.5 47.5 L76.5 56.5 M68.5 47.5 L73 44.5 C76 43.5 77 46.5 74 47.8"
            fill="none"
            stroke={p.catAccent}
            strokeWidth="2.05"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="58" cy="60" r="2.2" fill={p.accent} />
          {/* Saddle */}
          <path d="M47 46 H55.5" stroke={p.primary} strokeWidth="2.3" strokeLinecap="round" />
        </g>
        {/* Ascending switchback road */}
        <path d="M28 79 L92 68.5" stroke={p.accent} strokeWidth="1.5" strokeDasharray="4.2 3" opacity="0.72" />
      </g>
    ),
  },

  // ─── 4. SPORTS (6 DISTINCT EMBOSSED SPORT MEDALLIONS) ────────────────────
  st_football: {
    stampId: 'st_football',
    code: 'SPT-FB',
    sealShape: 'shield',
    ariaLabel: 'Sculpted classic pentagon-panel football poised above a stadium pitch arc',
    renderArt: (p) => (
      <g>
        {/* Stadium pitch center arc */}
        <path d="M28 73.5 Q60 65.5 92 73.5" fill="none" stroke={p.catAccent} strokeWidth="1.4" opacity="0.68" />
        <ellipse cx="60" cy="73.5" rx="14" ry="2.2" fill={p.wellBottom} opacity="0.65" />
        {/* Sculpted football sphere */}
        <circle cx="60" cy="53.5" r="19.5" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.2" />
        {/* Subtle spherical shading crescent */}
        <path d="M43 62 A19.5 19.5 0 0 0 77 62 A21 16 0 0 1 43 62 Z" fill={p.secondary} fillOpacity="0.22" />
        {/* Center embossed pentagon */}
        <polygon
          points="60,44.5 68.2,50.5 65.1,59.8 54.9,59.8 51.8,50.5"
          fill={p.catAccent}
          fillOpacity="0.42"
          stroke={p.primary}
          strokeWidth="1.65"
          strokeLinejoin="round"
        />
        {/* Stitched seam lines */}
        <path
          d="M60 44.5 V34.8 M68.2 50.5 L77.8 46.8 M65.1 59.8 L71.5 69 M54.9 59.8 L48.5 69 M51.8 50.5 L42.2 46.8"
          stroke={p.primary}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        {/* Outer panel accents */}
        <path d="M54 35.2 L60 38.5 L66 35.2 M76 42.5 L77.8 46.8 L79.2 51.5 M44 42.5 L42.2 46.8 L40.8 51.5 M45.5 66.5 L48.5 69 L53 71.5 M74.5 66.5 L71.5 69 L67 71.5" stroke={p.secondary} strokeWidth="1.25" fill="none" strokeLinejoin="round" />
      </g>
    ),
  },

  st_cricket: {
    stampId: 'st_cricket',
    code: 'SPT-CR',
    sealShape: 'shield',
    ariaLabel: 'Carved English willow cricket bat crossed over three wooden stumps, bails, and stitched leather ball',
    renderArt: (p) => (
      <g>
        {/* Crease line */}
        <line x1="34" y1="75" x2="86" y2="75" stroke={p.secondary} strokeWidth="1.25" opacity="0.55" />
        {/* Three turned wooden stumps & resting bails */}
        <g stroke={p.secondary} strokeWidth="2.3" strokeLinecap="round">
          <line x1="52.5" y1="39.5" x2="52.5" y2="74.5" />
          <line x1="60" y1="39.5" x2="60" y2="74.5" />
          <line x1="67.5" y1="39.5" x2="67.5" y2="74.5" />
        </g>
        <path d="M50.5 38.2 H59.2 M60.8 38.2 H69.5" stroke={p.accent} strokeWidth="2.1" strokeLinecap="round" />
        {/* Carved angled willow cricket bat */}
        <g transform="rotate(-33 60 57)">
          {/* Wrapped rubber grip handle */}
          <rect x="57.7" y="29" width="4.6" height="14.5" rx="1.6" fill={p.secondary} stroke={p.primary} strokeWidth="1.25" />
          <path d="M58 32.5 H62 M58 35.5 H62 M58 38.5 H62" stroke={p.wellBottom} strokeWidth="0.9" />
          {/* Sculpted willow blade */}
          <path
            d="M54.5 43.5 H65.5 L66.5 72.5 C66.5 75.6 63.8 77.2 60 77.2 C56.2 77.2 53.5 75.6 53.5 72.5 Z"
            fill={p.wellBottom}
            stroke={p.primary}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M55 44.5 H60 V76 C57 76 54.5 74.8 54.5 72.2 Z" fill={p.primary} fillOpacity="0.16" />
          {/* Raised spine ridge */}
          <line x1="60" y1="45" x2="60" y2="74.5" stroke={p.catAccent} strokeWidth="1.45" opacity="0.9" />
        </g>
        {/* Stitched leather cricket ball */}
        <circle cx="77.5" cy="63.5" r="7.2" fill={p.catAccent} fillOpacity="0.38" stroke={p.primary} strokeWidth="1.7" />
        <path d="M72.6 58.6 Q77.5 63.5 82.4 68.4" stroke={p.primary} strokeWidth="1.25" strokeDasharray="1.5 1.3" fill="none" />
        <path d="M73.8 57.5 Q78.6 62.4 83.4 67.3" stroke={p.accent} strokeWidth="0.85" fill="none" opacity="0.6" />
      </g>
    ),
  },

  st_badminton: {
    stampId: 'st_badminton',
    code: 'SPT-BD',
    sealShape: 'shield',
    ariaLabel: 'Feathered tournament badminton shuttlecock soaring above crossed strung rackets',
    renderArt: (p) => (
      <g>
        {/* Crossed strung rackets */}
        <g stroke={p.secondary} fill="none">
          {/* Left racket */}
          <ellipse cx="46.5" cy="48.5" rx="9.2" ry="12.5" transform="rotate(-30 46.5 48.5)" stroke={p.primary} strokeWidth="1.75" />
          <path d="M40 46 L52 53 M42 42 L53 49 M43 53 L49 42" stroke={p.secondary} strokeWidth="0.7" opacity="0.5" />
          <line x1="53" y1="58.5" x2="66.5" y2="76.5" stroke={p.primary} strokeWidth="2.2" strokeLinecap="round" />
          {/* Right racket */}
          <ellipse cx="73.5" cy="48.5" rx="9.2" ry="12.5" transform="rotate(30 73.5 48.5)" stroke={p.primary} strokeWidth="1.75" />
          <path d="M80 46 L68 53 M78 42 L67 49 M77 53 L71 42" stroke={p.secondary} strokeWidth="0.7" opacity="0.5" />
          <line x1="67" y1="58.5" x2="53.5" y2="76.5" stroke={p.primary} strokeWidth="2.2" strokeLinecap="round" />
        </g>
        {/* Sculpted feathered shuttlecock */}
        <path
          d="M60 56.5 L49.5 34.5 L54.8 37 L60 32.5 L65.2 37 L70.5 34.5 Z"
          fill={p.wellBottom}
          stroke={p.catAccent}
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        {/* Individual feather quill vanes */}
        <line x1="60" y1="33.5" x2="60" y2="55.5" stroke={p.primary} strokeWidth="1.15" opacity="0.82" />
        <line x1="54.8" y1="37" x2="58.2" y2="55.5" stroke={p.primary} strokeWidth="1" opacity="0.65" />
        <line x1="65.2" y1="37" x2="61.8" y2="55.5" stroke={p.primary} strokeWidth="1" opacity="0.65" />
        <path d="M53.5 44 H66.5 M55 49 H65" stroke={p.accent} strokeWidth="0.95" opacity="0.7" />
        {/* Rounded cork base */}
        <path d="M55.2 55.5 A4.8 4.8 0 0 0 64.8 55.5 Z" fill={p.primary} stroke={p.primary} strokeWidth="1.2" />
      </g>
    ),
  },

  st_basketball: {
    stampId: 'st_basketball',
    code: 'SPT-BB',
    sealShape: 'shield',
    ariaLabel: 'Ribbed leather basketball descending cleanly into a metallic rim and diamond-mesh hoop net',
    renderArt: (p) => (
      <g>
        {/* Basketball with embossed channel seams */}
        <circle cx="60" cy="46.5" r="15" fill={p.catAccent} fillOpacity="0.28" stroke={p.primary} strokeWidth="2.1" />
        <path d="M45 46.5 H75 M60 31.5 V61.5" stroke={p.primary} strokeWidth="1.4" />
        <path d="M49.5 35.5 C55.8 41.5, 55.8 51.5, 49.5 57.5 M70.5 35.5 C64.2 41.5, 64.2 51.5, 70.5 57.5" fill="none" stroke={p.primary} strokeWidth="1.4" />
        {/* Specular highlight curve */}
        <path d="M50.5 38 A12 12 0 0 1 60 34" fill="none" stroke={p.accent} strokeWidth="1" opacity="0.55" strokeLinecap="round" />
        {/* Metallic hoop rim & bracket */}
        <line x1="42" y1="64" x2="78" y2="64" stroke={p.accent} strokeWidth="2.9" strokeLinecap="round" />
        <line x1="44" y1="63" x2="76" y2="63" stroke={p.primary} strokeWidth="0.9" strokeLinecap="round" opacity="0.65" />
        {/* Woven diamond mesh net */}
        <path
          d="M45.5 64.5 L50 76.5 H70 L74.5 64.5 M50.5 64.5 L56.5 76.5 M60 64.5 V76.5 M69.5 64.5 L63.5 76.5 M47.5 70.5 H72.5"
          fill="none"
          stroke={p.secondary}
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
      </g>
    ),
  },

  st_volleyball: {
    stampId: 'st_volleyball',
    code: 'SPT-VB',
    sealShape: 'shield',
    ariaLabel: 'Curved-panel competition volleyball rising cleanly above a tensioned court net',
    renderArt: (p) => (
      <g>
        {/* Competition volleyball */}
        <circle cx="60" cy="47.5" r="16.5" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.15" />
        <path d="M46.2 38.5 C54 44, 62.5 44.5, 74.8 40.5" fill="none" stroke={p.catAccent} strokeWidth="1.6" />
        <path d="M44.5 51.5 C53 49.5, 61 52, 71.5 60" fill="none" stroke={p.primary} strokeWidth="1.55" />
        <path d="M60 31 C61 42, 56 53.5, 48.5 60.5" fill="none" stroke={p.primary} strokeWidth="1.55" />
        <path d="M67.2 33.2 C66.2 42.5, 68.2 51.8, 74.5 55.2" fill="none" stroke={p.secondary} strokeWidth="1.3" />
        <path d="M48 44 C53 47, 57 49.5, 59 54" fill="none" stroke={p.accent} strokeWidth="1" opacity="0.55" />
        {/* Tensioned court net & top tape */}
        <line x1="29" y1="68" x2="91" y2="68" stroke={p.accent} strokeWidth="2.6" strokeLinecap="round" />
        <line x1="29" y1="67" x2="91" y2="67" stroke={p.primary} strokeWidth="0.85" opacity="0.7" />
        <path
          d="M34 68.5 V76.5 M44 68.5 V76.5 M54 68.5 V76.5 M66 68.5 V76.5 M76 68.5 V76.5 M86 68.5 V76.5 M34 73 H86"
          stroke={p.secondary}
          strokeWidth="1.2"
          opacity="0.72"
        />
      </g>
    ),
  },

  st_tt: {
    stampId: 'st_tt',
    code: 'SPT-TT',
    sealShape: 'shield',
    ariaLabel: 'Competition table tennis paddle with curved spin trajectory and ping-pong ball over court edge',
    renderArt: (p) => (
      <g>
        {/* Angled tournament paddle */}
        <g transform="rotate(-28 55.5 54)">
          <ellipse cx="55.5" cy="48.5" rx="14.8" ry="15.8" fill={p.catAccent} fillOpacity="0.28" stroke={p.primary} strokeWidth="2.15" />
          {/* Edge tape & rubber bevel */}
          <ellipse cx="55.5" cy="48.5" rx="12.2" ry="13.2" fill="none" stroke={p.accent} strokeWidth="0.85" opacity="0.45" />
          <path d="M44.5 58.8 H66.5" stroke={p.accent} strokeWidth="1.6" />
          {/* Flared wood handle */}
          <path d="M52 63 L50.2 77.2 H60.8 L59 63 Z" fill={p.wellBottom} stroke={p.primary} strokeWidth="1.85" strokeLinejoin="round" />
          <line x1="55.5" y1="64" x2="55.5" y2="76" stroke={p.secondary} strokeWidth="1.1" opacity="0.7" />
        </g>
        {/* Dynamic spin arc & ping-pong ball */}
        <path d="M43 35 C55 27.5, 72 30, 80.5 39.5" fill="none" stroke={p.accent} strokeWidth="1.45" strokeDasharray="3 2.3" strokeLinecap="round" />
        <circle cx="81.8" cy="43.8" r="5.2" fill={p.primary} stroke={p.wellBottom} strokeWidth="1.2" />
        <circle cx="80.2" cy="42.2" r="1.4" fill={p.wellBottom} opacity="0.2" />
        {/* Table horizon & net tick */}
        <line x1="30" y1="75.5" x2="90" y2="75.5" stroke={p.secondary} strokeWidth="1.5" strokeLinecap="round" opacity="0.68" />
      </g>
    ),
  },

  // ─── 5. WATER SPORTS ──────────────────────────────────────────────────────
  st_swim_1: {
    stampId: 'st_swim_1',
    code: 'AQA-01',
    sealShape: 'circle',
    ariaLabel: 'Freestyle swimmer slicing cleanly across three layered hydrodynamic wave crests',
    renderArt: (p) => (
      <g>
        {/* Spray droplets near arm entry */}
        <circle cx="78.5" cy="41.5" r="1.3" fill={p.accent} opacity="0.78" />
        <circle cx="82.5" cy="45" r="1" fill={p.catAccent} opacity="0.65" />
        {/* Swimmer head & outstretched freestyle stroke */}
        <circle cx="71.5" cy="45.5" r="4.7" fill={p.primary} stroke={p.wellBottom} strokeWidth="0.8" />
        <path
          d="M35 56 C45.5 47.5, 56 43.5, 65.5 48.5 L79.5 53.5"
          fill="none"
          stroke={p.primary}
          strokeWidth="3.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M53.5 46.8 C57 37, 66.5 34.8, 73.2 39.2" fill="none" stroke={p.accent} strokeWidth="2.45" strokeLinecap="round" />
        {/* Layered sculpted hydrodynamic waves */}
        <path
          d="M26 60 Q36 53.5 46 60 T66 60 T86 60"
          fill="none"
          stroke={p.catAccent}
          strokeWidth="2.35"
          strokeLinecap="round"
        />
        <path
          d="M29 67.5 Q39 62 49 67.5 T69 67.5 T89 67.5"
          fill="none"
          stroke={p.primary}
          strokeWidth="1.85"
          strokeLinecap="round"
          opacity="0.78"
        />
        <path
          d="M34 74.5 Q44 70 54 74.5 T74 74.5 T86 74.5"
          fill="none"
          stroke={p.secondary}
          strokeWidth="1.35"
          strokeLinecap="round"
          opacity="0.58"
        />
      </g>
    ),
  },

  // ─── 6. MOVEMENT & MOBILITY ───────────────────────────────────────────────
  st_mob_1: {
    stampId: 'st_mob_1',
    code: 'MOB-01',
    sealShape: 'circle',
    ariaLabel: 'Balanced seated lotus mobility figure centered within a radiating breath halo',
    renderArt: (p) => (
      <g>
        {/* Concentric breath halo rings */}
        <circle cx="60" cy="52" r="22" fill="none" stroke={p.catAccent} strokeWidth="0.95" strokeDasharray="2 3" opacity="0.58" />
        <circle cx="60" cy="52" r="14.5" fill={p.catAccent} fillOpacity="0.14" stroke={p.secondary} strokeWidth="1.15" opacity="0.65" />
        {/* Lotus halo petal tips */}
        <path d="M60 29 L62 32.5 H58 Z" fill={p.accent} opacity="0.7" />
        {/* Seated posture silhouette */}
        <circle cx="60" cy="39.5" r="4.6" fill={p.primary} stroke={p.wellBottom} strokeWidth="0.8" />
        <path
          d="M60 45.8 V60.2 M60 49.8 L48.5 58 M60 49.8 L71.5 58"
          stroke={p.primary}
          strokeWidth="2.9"
          strokeLinecap="round"
        />
        {/* Crossed lotus legs */}
        <path
          d="M43 68.2 C47.5 60.5, 54.8 60.5, 60 65 C65.2 60.5, 72.5 60.5, 77 68.2 C70.5 72.5, 49.5 72.5, 43 68.2 Z"
          fill={p.catAccent}
          fillOpacity="0.28"
          stroke={p.primary}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Grounded mat line */}
        <line x1="35" y1="75.5" x2="85" y2="75.5" stroke={p.secondary} strokeWidth="1.4" strokeLinecap="round" opacity="0.62" />
      </g>
    ),
  },

  st_mob_5: {
    stampId: 'st_mob_5',
    code: 'MOB-05',
    sealShape: 'circle',
    ariaLabel: 'Flowing crescent-reach stretch silhouette framed by golden-ratio kinetic ribbon arcs',
    renderArt: (p) => (
      <g>
        {/* Kinetic flow arcs */}
        <path d="M31 68 C28.5 45.5, 45.5 30, 69.5 33.5" fill="none" stroke={p.catAccent} strokeWidth="1.75" strokeLinecap="round" opacity="0.78" />
        <path d="M89 45.5 C91 66.5, 74.5 80, 50.5 76.5" fill="none" stroke={p.secondary} strokeWidth="1.35" strokeDasharray="3 2.8" strokeLinecap="round" />
        {/* Crescent stretch figure */}
        <circle cx="61" cy="41.5" r="4.4" fill={p.primary} stroke={p.wellBottom} strokeWidth="0.8" />
        <path
          d="M51.5 33.5 C57.8 36.8, 64 40.8, 69 49 C63.8 55.2, 57 60.5, 50 66.5 L40.5 73.2 M58 58.5 L69.5 64.2 L78.5 73.2"
          fill="none"
          stroke={p.primary}
          strokeWidth="3.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Alignment node markers */}
        <circle cx="51.5" cy="33.5" r="2.4" fill={p.accent} stroke={p.wellBottom} strokeWidth="0.7" />
        <circle cx="78.5" cy="73.2" r="2.4" fill={p.accent} stroke={p.wellBottom} strokeWidth="0.7" />
        <circle cx="40.5" cy="73.2" r="1.9" fill={p.catAccent} />
      </g>
    ),
  },

  st_mob_10: {
    stampId: 'st_mob_10',
    code: 'MOB-10',
    sealShape: 'circle',
    ariaLabel: 'Vitruvian equilibrium movement figure centered inside interlocking sacred-geometry rings',
    renderArt: (p) => (
      <g>
        {/* Sacred-geometry balance ring & inscribed square */}
        <circle cx="60" cy="56" r="21.5" fill="none" stroke={p.catAccent} strokeWidth="1.4" opacity="0.76" />
        <rect x="44" y="40" width="32" height="32" fill="none" stroke={p.secondary} strokeWidth="1.15" opacity="0.68" />
        <circle cx="60" cy="56" r="16" fill="none" stroke={p.accent} strokeWidth="0.7" strokeDasharray="1.8 2.4" opacity="0.5" />
        {/* Vitruvian balance figure */}
        <circle cx="60" cy="43.8" r="3.9" fill={p.primary} />
        <path
          d="M41.5 50 H78.5 M45.5 43.8 L60 51 L74.5 43.8 M60 50 V61.5 M60 61.5 L50.5 74.5 M60 61.5 L69.5 74.5"
          stroke={p.primary}
          strokeWidth="2.55"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Core stability faceted diamond */}
        <polygon points="60,51.5 63.4,56 60,60.5 56.6,56" fill={p.catAccent} stroke={p.primary} strokeWidth="0.8" />
      </g>
    ),
  },

  // ─── 7. HOME WORKOUT ──────────────────────────────────────────────────────
  st_hw_1: {
    stampId: 'st_hw_1',
    code: 'STR-01',
    sealShape: 'hex',
    ariaLabel: 'Forged knurled hex dumbbell angled across a beveled diamond crest',
    renderArt: (p) => (
      <g>
        {/* Forged beveled diamond backdrop */}
        <polygon
          points="60,31.5 84.5,56 60,80.5 35.5,56"
          fill={p.catAccent}
          fillOpacity="0.14"
          stroke={p.secondary}
          strokeWidth="1.4"
        />
        <polygon
          points="60,36 80,56 60,76 40,56"
          fill="none"
          stroke={p.accent}
          strokeWidth="0.75"
          opacity="0.45"
        />
        {/* Angled precision knurled dumbbell */}
        <g transform="rotate(-35 60 56)">
          {/* Center knurled steel bar */}
          <rect x="46.5" y="53.4" width="27" height="5.2" rx="1.5" fill={p.secondary} stroke={p.primary} strokeWidth="1.4" />
          <path d="M53 53.4 V58.6 M57 53.4 V58.6 M61 53.4 V58.6 M65 53.4 V58.6 M69 53.4 V58.6" stroke={p.wellBottom} strokeWidth="1" />
          {/* Left cast weight plates */}
          <rect x="36" y="44.2" width="7" height="23.6" rx="2.2" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.05" />
          <rect x="43" y="47.5" width="4.6" height="17" rx="1.5" fill={p.catAccent} fillOpacity="0.42" stroke={p.primary} strokeWidth="1.6" />
          {/* Right cast weight plates */}
          <rect x="77" y="44.2" width="7" height="23.6" rx="2.2" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.05" />
          <rect x="72.4" y="47.5" width="4.6" height="17" rx="1.5" fill={p.catAccent} fillOpacity="0.42" stroke={p.primary} strokeWidth="1.6" />
        </g>
      </g>
    ),
  },

  st_hw_5: {
    stampId: 'st_hw_5',
    code: 'STR-05',
    sealShape: 'hex',
    ariaLabel: 'Competition cast-iron kettlebell flanked by forged strength chevron bars',
    renderArt: (p) => (
      <g>
        {/* Flanking forged strength chevrons */}
        <path d="M35.5 47 L29.5 56 L35.5 65 M84.5 47 L90.5 56 L84.5 65" fill="none" stroke={p.catAccent} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        {/* Heavy cast-iron kettlebell handle */}
        <path
          d="M49.5 48 V40.5 C49.5 34.8 53.8 32 60 32 C66.2 32 70.5 34.8 70.5 40.5 V48"
          fill="none"
          stroke={p.primary}
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        {/* Kettlebell body */}
        <path
          d="M44.5 49.5 C40 55, 40 66.5, 45.5 72.5 C48.5 75.5, 53 76.5, 60 76.5 C67 76.5, 71.5 75.5, 74.5 72.5 C80 66.5, 80 55, 75.5 49.5 Z"
          fill={p.wellBottom}
          stroke={p.primary}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Shoulder specular highlight */}
        <line x1="47.5" y1="53" x2="72.5" y2="53" stroke={p.secondary} strokeWidth="1.25" opacity="0.72" />
        {/* Engraved diamond crest on cast bell */}
        <polygon points="60,55.2 66.8,62.5 60,69.8 53.2,62.5" fill={p.catAccent} fillOpacity="0.36" stroke={p.accent} strokeWidth="1.45" />
        <circle cx="60" cy="62.5" r="2" fill={p.primary} />
      </g>
    ),
  },

  st_routine_creator: {
    stampId: 'st_routine_creator',
    code: 'STR-CR',
    sealShape: 'hex',
    ariaLabel: 'Architectural workout blueprint plate with precision drafting compass and registration lines',
    renderArt: (p) => (
      <g>
        {/* Blueprint tablet */}
        <rect x="37" y="35.5" width="46" height="41" rx="4.5" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.05" />
        {/* Header bar & ruled plan lines */}
        <line x1="37" y1="42.5" x2="83" y2="42.5" stroke={p.secondary} strokeWidth="1" opacity="0.6" />
        <path d="M43 49.5 H69.5 M43 56 H63 M43 62.5 H59 M43 69 H55" stroke={p.catAccent} strokeWidth="1.65" strokeLinecap="round" />
        <circle cx="74" cy="49.5" r="1.9" fill={p.accent} />
        <circle cx="74" cy="56" r="1.9" fill={p.accent} />
        {/* Precision drafting compass */}
        <path d="M68 57.5 L60.5 74.5 M68 57.5 L75.5 74.5" stroke={p.primary} strokeWidth="2.1" strokeLinecap="round" />
        <circle cx="68" cy="56.5" r="2.8" fill={p.catAccent} stroke={p.primary} strokeWidth="1.2" />
        <path d="M62.8 68 Q68 71 73.2 68" fill="none" stroke={p.accent} strokeWidth="1.35" />
      </g>
    ),
  },

  // ─── 8. MULTI-ACTIVITY ────────────────────────────────────────────────────
  st_multi_sport_3: {
    stampId: 'st_multi_sport_3',
    code: 'MLT-03',
    sealShape: 'octagon',
    ariaLabel: 'Tri-star championship chalice trophy with sculpted handles and tiered pedestal plinth',
    renderArt: (p) => (
      <g>
        {/* Sculpted laurel handles */}
        <path d="M43.5 41.5 C34.5 41.5, 34.5 55.5, 45 56.5" fill="none" stroke={p.accent} strokeWidth="2.2" strokeLinecap="round" />
        <path d="M76.5 41.5 C85.5 41.5, 85.5 55.5, 75 56.5" fill="none" stroke={p.accent} strokeWidth="2.2" strokeLinecap="round" />
        {/* Championship chalice cup */}
        <path
          d="M43.5 37.5 H76.5 L73.2 54 C71.8 60.5, 66.8 64.2, 60 64.2 C53.2 64.2, 48.2 60.5, 46.8 54 Z"
          fill={p.catAccent}
          fillOpacity="0.28"
          stroke={p.primary}
          strokeWidth="2.15"
          strokeLinejoin="round"
        />
        <line x1="45" y1="40.5" x2="75" y2="40.5" stroke={p.accent} strokeWidth="1" opacity="0.55" />
        {/* Turned stem & tiered pedestal */}
        <line x1="60" y1="64.2" x2="60" y2="71.2" stroke={p.primary} strokeWidth="2.9" />
        <path d="M48 76 H72 L68.5 71.2 H51.5 Z" fill={p.primary} fillOpacity="0.34" stroke={p.primary} strokeWidth="1.75" strokeLinejoin="round" />
        {/* Three discipline stars */}
        <circle cx="52.5" cy="49.5" r="2.2" fill={p.accent} />
        <polygon points="60,42.5 61.9,47 66.7,47.5 63.1,50.7 64.1,55.3 60,52.8 55.9,55.3 56.9,50.7 53.3,47.5 58.1,47" fill={p.primary} />
        <circle cx="67.5" cy="49.5" r="2.2" fill={p.accent} />
      </g>
    ),
  },

  st_all_round_5: {
    stampId: 'st_all_round_5',
    code: 'MLT-05',
    sealShape: 'octagon',
    ariaLabel: 'Sovereign five-pointed explorer astrolabe compass rose with gilded orbital rings',
    renderArt: (p) => (
      <g>
        {/* Celestial astrolabe orbital rings */}
        <circle cx="60" cy="56" r="22" fill="none" stroke={p.accent} strokeWidth="1.45" strokeDasharray="3 2.5" />
        <circle cx="60" cy="56" r="15.5" fill={p.catAccent} fillOpacity="0.16" stroke={p.secondary} strokeWidth="1.15" />
        {/* 5-pointed sovereign explorer star */}
        <polygon
          points="60,33 65.8,48.5 82,49 69,59 73.5,74.8 60,65.2 46.5,74.8 51,59 38,49 54.2,48.5"
          fill={p.wellBottom}
          stroke={p.primary}
          strokeWidth="2.05"
          strokeLinejoin="round"
        />
        {/* Inner faceted star inlay */}
        <polygon
          points="60,41.5 63.2,51.8 73,52.2 65.2,58.2 67.8,67.5 60,62.2 52.2,67.5 54.8,58.2 47,52.2 56.8,51.8"
          fill={p.catAccent}
          fillOpacity="0.44"
          stroke={p.accent}
          strokeWidth="1.1"
        />
        <circle cx="60" cy="56" r="3.2" fill={p.primary} stroke={p.wellBottom} strokeWidth="0.8" />
      </g>
    ),
  },

  // ─── 9. SPECIAL EDITION ───────────────────────────────────────────────────
  st_founding_explorer: {
    stampId: 'st_founding_explorer',
    code: 'SPC-01',
    sealShape: 'scallop',
    ariaLabel: 'Founding Explorer collector seal with layered heraldic wings and eight-point celestial star',
    renderArt: (p) => (
      <g>
        {/* Subtle orbital dot halo */}
        <circle cx="60" cy="56" r="24.5" fill="none" stroke={p.accent} strokeWidth="0.85" strokeDasharray="1.4 3.2" opacity="0.58" />
        {/* Twin layered heraldic wings */}
        <path
          d="M46 57.5 C36.5 54.2, 30 47.8, 28 40 C34.5 42.2, 40.8 44.5, 47.2 48 C38.5 45.8, 33.5 44.8, 30.2 49 C35.5 52.2, 40.8 54.5, 46 57.5 Z"
          fill={p.catAccent}
          fillOpacity="0.34"
          stroke={p.accent}
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
        <path
          d="M74 57.5 C83.5 54.2, 90 47.8, 92 40 C85.5 42.2, 79.2 44.5, 72.8 48 C81.5 45.8, 86.5 44.8, 89.8 49 C84.5 52.2, 79.2 54.5, 74 57.5 Z"
          fill={p.catAccent}
          fillOpacity="0.34"
          stroke={p.accent}
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
        {/* Faceted 8-point celestial founder star */}
        <polygon
          points="60,32 64.2,45.5 77,39 69.5,51.8 83,56 69.5,60.2 77,73 64.2,66.5 60,80 55.8,66.5 43,73 50.5,60.2 37,56 50.5,51.8 43,39 55.8,45.5"
          fill={p.wellBottom}
          stroke={p.primary}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        {/* Inner rose-gold enameled core */}
        <circle cx="60" cy="56" r="9.2" fill={p.catAccent} fillOpacity="0.36" stroke={p.accent} strokeWidth="1.5" />
        {/* Engraved Roman numeral I */}
        <path d="M57 52.2 H63 M60 52.2 V59.8 M57 59.8 H63" stroke={p.primary} strokeWidth="1.75" strokeLinecap="round" />
      </g>
    ),
  },
};

/**
 * Fallback resolver by iconKey for backward compatibility if a caller omits stampId.
 */
const ICON_KEY_FALLBACK: Record<string, string> = {
  walk: 'st_walk_1',
  run: 'st_run_1',
  cycle: 'st_cycle_1',
  football: 'st_football',
  cricket: 'st_cricket',
  badminton: 'st_badminton',
  basketball: 'st_basketball',
  volleyball: 'st_volleyball',
  tt: 'st_tt',
  swim: 'st_swim_1',
  mobility: 'st_mob_1',
  workout: 'st_hw_1',
  creator: 'st_routine_creator',
  trophy: 'st_multi_sport_3',
  compass: 'st_all_round_5',
  star: 'st_founding_explorer',
};

export function resolveStampArtwork(stampId?: string, iconKey?: string): StampArtworkMeta {
  if (stampId && STAMP_ARTWORK_REGISTRY[stampId]) {
    return STAMP_ARTWORK_REGISTRY[stampId];
  }
  if (iconKey && ICON_KEY_FALLBACK[iconKey]) {
    return STAMP_ARTWORK_REGISTRY[ICON_KEY_FALLBACK[iconKey]];
  }
  return STAMP_ARTWORK_REGISTRY.st_founding_explorer;
}

/**
 * 9 bespoke geometric SVG category motifs for category headers and activity journey items.
 */
export const CategoryMotifIcon: React.FC<{
  category: StampCategory;
  color?: string;
  size?: number;
  className?: string;
}> = ({ category, color = 'currentColor', size = 18, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {category === 'walking' && (
        <>
          <path d="M4 17c4-1 7-4 8-8 1-3 4-4 8-3" />
          <circle cx="7" cy="12" r="1.5" fill={color} />
          <circle cx="15" cy="15" r="1.5" fill={color} />
        </>
      )}
      {category === 'running' && (
        <>
          <path d="M4 15h6l3-8 3 6 4-3" />
          <path d="M3 19h18" opacity="0.55" />
        </>
      )}
      {category === 'cycling' && (
        <>
          <circle cx="6.5" cy="16" r="3.5" />
          <circle cx="17.5" cy="16" r="3.5" />
          <path d="M6.5 16l4-7h4l3 7M10.5 9l1.5 7" />
        </>
      )}
      {category === 'sports' && (
        <>
          <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
          <polygon points="12,8 14.5,11.5 12,15 9.5,11.5" fill={color} fillOpacity="0.25" />
        </>
      )}
      {category === 'water_sports' && (
        <>
          <path d="M3 11c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
          <path d="M3 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
          <circle cx="12" cy="6.5" r="2" />
        </>
      )}
      {category === 'movement' && (
        <>
          <circle cx="12" cy="12" r="8" strokeDasharray="2.5 2.5" />
          <circle cx="12" cy="7.5" r="1.8" fill={color} />
          <path d="M7.5 13.5c2.5-1.5 6.5-1.5 9 0M9 17c1.8-1 4.2-1 6 0" />
        </>
      )}
      {category === 'home_workout' && (
        <>
          <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" />
          <path d="M8.5 12h7M9.5 9.5v5M14.5 9.5v5" />
        </>
      )}
      {category === 'multi_activity' && (
        <>
          <polygon points="12,3 14.6,9 21,9.6 16,13.8 17.5,20 12,16.6 6.5,20 8,13.8 3,9.6 9.4,9" />
          <circle cx="12" cy="12" r="2" fill={color} />
        </>
      )}
      {category === 'special_edition' && (
        <>
          <path d="M12 2l2.2 6.2L20 6l-3.8 5.2L22 14l-6.2 1.8L18 22l-6-4-6 4 2.2-6.2L2 14l5.8-2.8L4 6l5.8 2.2z" />
          <circle cx="12" cy="12" r="2.2" fill={color} />
        </>
      )}
    </svg>
  );
};

/**
 * Custom original FocusFlow Luxury Sports Passport Cover Insignia.
 * Winged athletic globe & heraldic laurel crest embossed in metallic gold foil.
 */
export const PassportCoverCrestSvg: React.FC<{ size?: number; className?: string }> = ({
  size = 84,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `ff-cover-gold-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      role="img"
      aria-label="FocusFlow Athletic Federation Official Passport Crest"
      className={className}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff1c9" />
          <stop offset="35%" stopColor="#d9a742" />
          <stop offset="70%" stopColor="#a67c22" />
          <stop offset="100%" stopColor="#f2cd79" />
        </linearGradient>
      </defs>
      {/* Outer filigree ring */}
      <circle cx="60" cy="60" r="54" stroke={`url(#${gradId})`} strokeWidth="1.2" strokeDasharray="2 3" opacity="0.72" />
      <circle cx="60" cy="60" r="47" stroke={`url(#${gradId})`} strokeWidth="1.8" opacity="0.92" />
      {/* Laurel wreath arcs */}
      <path d="M27 82 C16 66, 17 44, 30 30" stroke={`url(#${gradId})`} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M93 82 C104 66, 103 44, 90 30" stroke={`url(#${gradId})`} strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M21 56 L27 53 M22 65 L28 63 M25 74 L31 72 M99 56 L93 53 M98 65 L92 63 M95 74 L89 72"
        stroke={`url(#${gradId})`}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* Heraldic shield */}
      <path
        d="M60 22 L83 31 V58 C83 74, 73 86, 60 94 C47 86, 37 74, 37 58 V31 Z"
        fill="rgba(217, 167, 66, 0.08)"
        stroke={`url(#${gradId})`}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Athletic globe meridians inside shield */}
      <circle cx="60" cy="56" r="16" stroke={`url(#${gradId})`} strokeWidth="1.4" opacity="0.88" />
      <ellipse cx="60" cy="56" rx="8" ry="16" stroke={`url(#${gradId})`} strokeWidth="1.1" opacity="0.72" />
      <line x1="44" y1="56" x2="76" y2="56" stroke={`url(#${gradId})`} strokeWidth="1.1" opacity="0.72" />
      <path d="M47 47 Q60 51 73 47 M47 65 Q60 61 73 65" stroke={`url(#${gradId})`} strokeWidth="1" opacity="0.68" />
      {/* Crown star at apex */}
      <polygon points="60,26 62,31 67,31.5 63,34.5 64.5,39 60,36.5 55.5,39 57,34.5 53,31.5 58,31" fill={`url(#${gradId})`} />
      {/* Bottom ribbon chevron */}
      <path d="M43 97 L60 103 L77 97" stroke={`url(#${gradId})`} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
};
