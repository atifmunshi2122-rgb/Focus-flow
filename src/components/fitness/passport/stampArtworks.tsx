import React from 'react';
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
 * 24 genuinely distinct, original vector illustrations — one per stamp in STAMP_CATALOG.
 * Coordinate system: 120x120 medallion canvas, focal center (60, 57), safe art radius ~31.
 * Zero emojis, zero external URLs.
 */
export const STAMP_ARTWORK_REGISTRY: Record<string, StampArtworkMeta> = {
  // ─── 1. WALKING ───────────────────────────────────────────────────────────
  st_walk_1: {
    stampId: 'st_walk_1',
    code: 'WLK-01',
    sealShape: 'circle',
    ariaLabel: 'Precision athletic walking shoe stepping onto a milestone pebble trail',
    renderArt: (p) => (
      <g>
        {/* Ground horizon & milestone pebbles */}
        <path d="M29 74 Q60 71 91 74" stroke={p.secondary} strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
        <ellipse cx="42" cy="77" rx="3.2" ry="1.3" fill={p.accent} opacity="0.5" />
        <ellipse cx="52" cy="78" rx="2" ry="0.9" fill={p.accent} opacity="0.35" />
        {/* Forward motion breeze arcs */}
        <path d="M31 54 C35 51, 39 51, 42 52" stroke={p.catAccent} strokeWidth="1.3" strokeLinecap="round" fill="none" opacity="0.7" />
        <path d="M29 60 C34 58, 37 58, 40 59" stroke={p.catAccent} strokeWidth="1.1" strokeLinecap="round" fill="none" opacity="0.5" />
        {/* Detailed athletic walking shoe profile */}
        <path
          d="M39 63 L43 47 C44 45 47 45 49 48 C52 52 56 53 60 51 L65 49 C67 48 69 50 71 54 L83 59 C87 60.5 89 63.5 88 66.5 L87 68 L39 68 Z"
          fill={p.primary}
          fillOpacity="0.16"
          stroke={p.primary}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Sculpted midsole & tread notches */}
        <path
          d="M38 68 L88 68 C88 70.5 85.5 72 82 72 L42 72 C39 72 37.5 70.5 38 68 Z"
          fill={p.catAccent}
          fillOpacity="0.28"
          stroke={p.accent}
          strokeWidth="1.5"
        />
        <path d="M46 72 L47 70 M54 72 L55 70 M62 72 L63 70 M70 72 L71 70 M78 72 L79 70" stroke={p.wellBottom} strokeWidth="1.2" />
        {/* Laces & side chevron */}
        <path d="M62 52 L66 55 M66 54 L70 57 M70 56 L74 59" stroke={p.accent} strokeWidth="1.4" strokeLinecap="round" />
        <path d="M48 61 L58 58 L64 62" stroke={p.catAccent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        {/* Ankle collar detail */}
        <path d="M44 48 C46 52 50 54 55 53" stroke={p.secondary} strokeWidth="1.3" fill="none" />
      </g>
    ),
  },

  st_walk_5: {
    stampId: 'st_walk_5',
    code: 'WLK-05',
    sealShape: 'circle',
    ariaLabel: 'Winding mountain trail leading toward a rising sun with cairn stones',
    renderArt: (p) => (
      <g>
        {/* Rising sun & subtle rays */}
        <circle cx="60" cy="41" r="7.5" fill={p.catAccent} fillOpacity="0.25" stroke={p.accent} strokeWidth="1.6" />
        <path
          d="M60 29 V31.5 M49 33 L51 35 M71 33 L69 35 M45 41 H48 M72 41 H75"
          stroke={p.accent}
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.75"
        />
        {/* Layered rolling hills */}
        <path
          d="M28 60 Q43 44 58 54 Q73 43 92 60 L92 75 Q60 80 28 75 Z"
          fill={p.primary}
          fillOpacity="0.12"
          stroke={p.secondary}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M29 66 Q47 55 64 63 Q78 57 91 66"
          fill="none"
          stroke={p.primary}
          strokeWidth="1.6"
          opacity="0.7"
        />
        {/* S-curve winding walking path */}
        <path
          d="M55 76 C48 70, 68 65, 62 59 C58 55, 57 52, 60 48.5"
          fill="none"
          stroke={p.primary}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M55 76 C48 70, 68 65, 62 59 C58 55, 57 52, 60 48.5"
          fill="none"
          stroke={p.catAccent}
          strokeWidth="1.2"
          strokeDasharray="2.5 2.5"
          strokeLinecap="round"
        />
        {/* Trail marker cairn stones on right */}
        <ellipse cx="77" cy="70" rx="4.5" ry="2" fill={p.primary} fillOpacity="0.28" stroke={p.primary} strokeWidth="1.2" />
        <ellipse cx="77" cy="67" rx="3.2" ry="1.5" fill={p.catAccent} fillOpacity="0.3" stroke={p.accent} strokeWidth="1.1" />
        <ellipse cx="77" cy="64.6" rx="1.9" ry="1.1" fill={p.primary} stroke={p.primary} strokeWidth="0.9" />
      </g>
    ),
  },

  st_walk_15: {
    stampId: 'st_walk_15',
    code: 'WLK-15',
    sealShape: 'circle',
    ariaLabel: 'Expedition topographic compass medallion framed by twin stride footprints',
    renderArt: (p) => (
      <g>
        {/* Topographic contour rings */}
        <path d="M31 46 C40 37, 80 37, 89 46" fill="none" stroke={p.secondary} strokeWidth="1" opacity="0.45" />
        <path d="M29 66 C41 75, 79 75, 91 66" fill="none" stroke={p.secondary} strokeWidth="1" opacity="0.45" />
        {/* Central expedition compass dial */}
        <circle cx="60" cy="56" r="17" fill={p.wellBottom} stroke={p.primary} strokeWidth="1.8" />
        <circle cx="60" cy="56" r="13" fill="none" stroke={p.catAccent} strokeWidth="1" strokeDasharray="1.8 2.2" />
        {/* Compass needle */}
        <polygon points="60,41 64,56 60,59 56,56" fill={p.catAccent} stroke={p.primary} strokeWidth="1" strokeLinejoin="round" />
        <polygon points="60,71 64,56 60,53 56,56" fill={p.secondary} fillOpacity="0.5" stroke={p.secondary} strokeWidth="1" strokeLinejoin="round" />
        <circle cx="60" cy="56" r="2.2" fill={p.primary} />
        {/* Left footprint */}
        <path
          d="M36 53 C34 48, 38 45, 40 48 C41.5 51, 40 55, 38 56 C36.5 56.5, 36.5 54.5, 36 53 Z"
          fill={p.primary}
          fillOpacity="0.3"
          stroke={p.primary}
          strokeWidth="1.2"
        />
        <ellipse cx="38.5" cy="60.5" rx="2" ry="2.6" fill={p.primary} fillOpacity="0.3" stroke={p.primary} strokeWidth="1.1" />
        {/* Right footprint */}
        <path
          d="M84 59 C86 54, 82 51, 80 54 C78.5 57, 80 61, 82 62 C83.5 62.5, 83.5 60.5, 84 59 Z"
          fill={p.primary}
          fillOpacity="0.3"
          stroke={p.primary}
          strokeWidth="1.2"
        />
        <ellipse cx="81.5" cy="66.5" rx="2" ry="2.6" fill={p.primary} fillOpacity="0.3" stroke={p.primary} strokeWidth="1.1" />
        {/* Cardinal chevron ticks */}
        <path d="M60 35 V38 M60 74 V77" stroke={p.accent} strokeWidth="1.5" strokeLinecap="round" />
      </g>
    ),
  },

  // ─── 2. RUNNING ───────────────────────────────────────────────────────────
  st_run_1: {
    stampId: 'st_run_1',
    code: 'RUN-01',
    sealShape: 'shield',
    ariaLabel: 'Dynamic sprinter silhouette in full stride with aerodynamic speed lines',
    renderArt: (p) => (
      <g>
        {/* Speed lines */}
        <path d="M29 44 H44 M27 52 H40 M31 60 H42" stroke={p.catAccent} strokeWidth="1.6" strokeLinecap="round" opacity="0.75" />
        {/* Track baseline */}
        <path d="M32 76 L88 76" stroke={p.secondary} strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />
        {/* Head */}
        <circle cx="67" cy="39" r="4.8" fill={p.primary} />
        {/* Torso & dynamic arms */}
        <path
          d="M64 45 L56 57 M53 47 L62 47 L73 53 M62 47 L52 53 L47 50"
          stroke={p.primary}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Dynamic legs in sprint stride */}
        <path
          d="M56 57 L68 62 L76 74 M56 57 L47 65 L39 71"
          stroke={p.primary}
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Accent energy arc behind stride */}
        <path d="M74 44 C82 50, 84 61, 80 70" fill="none" stroke={p.accent} strokeWidth="1.4" strokeDasharray="3 3" opacity="0.7" />
      </g>
    ),
  },

  st_run_5: {
    stampId: 'st_run_5',
    code: 'RUN-05',
    sealShape: 'shield',
    ariaLabel: 'Perspective stadium track lanes converging toward a winged athletic crest',
    renderArt: (p) => (
      <g>
        {/* Perspective stadium running track lanes */}
        <path d="M34 75 L51 50 M47 76 L56 50 M60 76 L60 50 M73 76 L64 50 M86 75 L69 50" stroke={p.secondary} strokeWidth="1.4" opacity="0.75" />
        <path d="M38 69 H82 M44 61 H76 M49 54 H71" stroke={p.catAccent} strokeWidth="1.1" strokeDasharray="3 3" opacity="0.6" />
        {/* Winged runner crest at horizon */}
        <path
          d="M60 47 C52 44, 42 40, 35 33 C42 35, 49 36, 56 39 C51 35, 46 31, 41 28 C49 31, 55 34, 60 39 C65 34, 71 31, 79 28 C74 31, 69 35, 64 39 C71 36, 78 35, 85 33 C78 40, 68 44, 60 47 Z"
          fill={p.catAccent}
          fillOpacity="0.28"
          stroke={p.primary}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="60" cy="43" r="3.2" fill={p.primary} stroke={p.wellBottom} strokeWidth="1" />
      </g>
    ),
  },

  st_run_15: {
    stampId: 'st_run_15',
    code: 'RUN-15',
    sealShape: 'shield',
    ariaLabel: 'Mechanical chronograph stopwatch framed by twin laurel leaves and finish ribbon',
    renderArt: (p) => (
      <g>
        {/* Top crown & side pushers */}
        <rect x="56" y="31" width="8" height="4.5" rx="1.2" fill={p.accent} />
        <path d="M60 35.5 V39" stroke={p.accent} strokeWidth="2" />
        <path d="M71 37 L74 34" stroke={p.accent} strokeWidth="2.2" strokeLinecap="round" />
        <path d="M49 37 L46 34" stroke={p.accent} strokeWidth="2.2" strokeLinecap="round" />
        {/* Chronograph bezel */}
        <circle cx="60" cy="57" r="18" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.2" />
        <circle cx="60" cy="57" r="14" fill="none" stroke={p.catAccent} strokeWidth="1.1" strokeDasharray="1.5 2.8" />
        {/* Split sector & hands */}
        <path d="M60 57 L60 46 A11 11 0 0 1 70 53 Z" fill={p.catAccent} fillOpacity="0.28" />
        <path d="M60 57 L60 45" stroke={p.primary} strokeWidth="2" strokeLinecap="round" />
        <path d="M60 57 L69 53" stroke={p.catAccent} strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="60" cy="57" r="2.3" fill={p.accent} />
        {/* Twin side laurel blades */}
        <path d="M36 69 C32 61, 32 51, 37 44" fill="none" stroke={p.accent} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M84 69 C88 61, 88 51, 83 44" fill="none" stroke={p.accent} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M33 57 L37 54 M34 63 L38 61 M87 57 L83 54 M86 63 L82 61" stroke={p.accent} strokeWidth="1.3" strokeLinecap="round" />
      </g>
    ),
  },

  // ─── 3. CYCLING ───────────────────────────────────────────────────────────
  st_cycle_1: {
    stampId: 'st_cycle_1',
    code: 'CYC-01',
    sealShape: 'octagon',
    ariaLabel: 'Detailed multi-spoke racing bicycle wheel with geared cassette hub and road line',
    renderArt: (p) => (
      <g>
        {/* Outer tire & aero rim */}
        <circle cx="60" cy="55" r="21" fill="none" stroke={p.primary} strokeWidth="3.2" />
        <circle cx="60" cy="55" r="16.5" fill="none" stroke={p.catAccent} strokeWidth="1.3" />
        {/* Spokes (8-spoke radial pattern) */}
        <g stroke={p.secondary} strokeWidth="1.15" opacity="0.85">
          <line x1="60" y1="38.5" x2="60" y2="71.5" />
          <line x1="43.5" y1="55" x2="76.5" y2="55" />
          <line x1="48.3" y1="43.3" x2="71.7" y2="66.7" />
          <line x1="71.7" y1="43.3" x2="48.3" y2="66.7" />
        </g>
        {/* Geared hub & cassette */}
        <circle cx="60" cy="55" r="6" fill={p.wellBottom} stroke={p.accent} strokeWidth="1.8" />
        <circle cx="60" cy="55" r="2.2" fill={p.primary} />
        {/* Road horizon */}
        <path d="M30 78 H90" stroke={p.catAccent} strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
        <path d="M37 78 L42 75 M78 78 L83 75" stroke={p.secondary} strokeWidth="1.1" opacity="0.55" />
      </g>
    ),
  },

  st_cycle_5: {
    stampId: 'st_cycle_5',
    code: 'CYC-05',
    sealShape: 'octagon',
    ariaLabel: 'Road cycling silhouette climbing a switchback mountain pass beneath alpine peaks',
    renderArt: (p) => (
      <g>
        {/* Alpine mountain peaks */}
        <path
          d="M28 56 L46 35 L58 49 L70 33 L92 56"
          fill={p.primary}
          fillOpacity="0.1"
          stroke={p.secondary}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M42 40 L46 43 L50 40 M66 38 L70 41 L74 38" stroke={p.primary} strokeWidth="1.1" opacity="0.65" fill="none" />
        {/* Road bike silhouette on climb */}
        <g transform="translate(0, 6)">
          <circle cx="44" cy="63" r="8" fill="none" stroke={p.primary} strokeWidth="2.1" />
          <circle cx="76" cy="57" r="8" fill="none" stroke={p.primary} strokeWidth="2.1" />
          {/* Frame diamond */}
          <path
            d="M44 63 L58 60 L68 48 L51 51 Z M58 60 L51 47 M68 48 L76 57 M68 48 L72 45 C75 44 76 47 73 48"
            fill="none"
            stroke={p.catAccent}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Saddle */}
          <path d="M48 47 H55" stroke={p.primary} strokeWidth="2.2" strokeLinecap="round" />
        </g>
        {/* Ascending road slope */}
        <path d="M30 77 L90 67" stroke={p.accent} strokeWidth="1.5" strokeDasharray="4 3" opacity="0.7" />
      </g>
    ),
  },

  // ─── 4. SPORTS (6 DISTINCT BALL / RACKET / FIELD SPORTS) ──────────────────
  st_football: {
    stampId: 'st_football',
    code: 'SPT-FB',
    sealShape: 'shield',
    ariaLabel: 'Classic pentagon-panel football resting over a pitch arc',
    renderArt: (p) => (
      <g>
        {/* Pitch center arc */}
        <path d="M31 73 Q60 66 89 73" fill="none" stroke={p.catAccent} strokeWidth="1.4" opacity="0.65" />
        {/* Football sphere */}
        <circle cx="60" cy="54" r="19" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.2" />
        {/* Center pentagon */}
        <polygon
          points="60,46 67.5,51.5 64.6,60 55.4,60 52.5,51.5"
          fill={p.catAccent}
          fillOpacity="0.35"
          stroke={p.primary}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Seam lines to outer panels */}
        <path
          d="M60 46 V36 M67.5 51.5 L77 48 M64.6 60 L71 69 M55.4 60 L49 69 M52.5 51.5 L43 48"
          stroke={p.primary}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        {/* Outer edge pentagon accents */}
        <path d="M55 36 L60 39 L65 36 M76 44 L77 48 L79 52 M44 44 L43 48 L41 52" stroke={p.secondary} strokeWidth="1.3" fill="none" />
      </g>
    ),
  },

  st_cricket: {
    stampId: 'st_cricket',
    code: 'SPT-CR',
    sealShape: 'shield',
    ariaLabel: 'Carved willow cricket bat crossed with three wooden stumps, bails, and stitched cricket ball',
    renderArt: (p) => (
      <g>
        {/* Three wooden stumps & bails */}
        <g stroke={p.secondary} strokeWidth="2.1" strokeLinecap="round">
          <line x1="53" y1="40" x2="53" y2="74" />
          <line x1="60" y1="40" x2="60" y2="74" />
          <line x1="67" y1="40" x2="67" y2="74" />
        </g>
        <path d="M51 39 H59 M61 39 H69" stroke={p.accent} strokeWidth="2" strokeLinecap="round" />
        {/* Angled willow cricket bat */}
        <g transform="rotate(-32 60 58)">
          <rect x="57.8" y="30" width="4.4" height="14" rx="1.6" fill={p.secondary} stroke={p.primary} strokeWidth="1.2" />
          <path
            d="M55 44 H65 L66 73 C66 75.5 63.5 77 60 77 C56.5 77 54 75.5 54 73 Z"
            fill={p.wellBottom}
            stroke={p.primary}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Bat spine ridge */}
          <line x1="60" y1="46" x2="60" y2="74" stroke={p.catAccent} strokeWidth="1.3" opacity="0.85" />
        </g>
        {/* Stitched leather cricket ball */}
        <circle cx="77" cy="64" r="6.8" fill={p.catAccent} fillOpacity="0.32" stroke={p.primary} strokeWidth="1.7" />
        <path d="M72.5 59.5 Q77 64 81.5 68.5" stroke={p.primary} strokeWidth="1.2" strokeDasharray="1.6 1.4" fill="none" />
      </g>
    ),
  },

  st_badminton: {
    stampId: 'st_badminton',
    code: 'SPT-BD',
    sealShape: 'shield',
    ariaLabel: 'Feathered badminton shuttlecock in flight above crossed strung rackets',
    renderArt: (p) => (
      <g>
        {/* Crossed badminton rackets */}
        <g stroke={p.secondary} strokeWidth="1.7" fill="none">
          <ellipse cx="47" cy="48" rx="9" ry="12" transform="rotate(-30 47 48)" stroke={p.primary} />
          <line x1="53" y1="58" x2="67" y2="76" stroke={p.primary} strokeWidth="2.1" strokeLinecap="round" />
          <ellipse cx="73" cy="48" rx="9" ry="12" transform="rotate(30 73 48)" stroke={p.primary} />
          <line x1="67" y1="58" x2="53" y2="76" stroke={p.primary} strokeWidth="2.1" strokeLinecap="round" />
        </g>
        {/* Feathered shuttlecock focal emblem */}
        <path
          d="M60 56 L51 36 L56 38 L60 34 L64 38 L69 36 Z"
          fill={p.wellBottom}
          stroke={p.catAccent}
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <line x1="60" y1="35" x2="60" y2="55" stroke={p.primary} strokeWidth="1.1" opacity="0.7" />
        <line x1="55" y1="38" x2="58" y2="55" stroke={p.primary} strokeWidth="1" opacity="0.55" />
        <line x1="65" y1="38" x2="62" y2="55" stroke={p.primary} strokeWidth="1" opacity="0.55" />
        <path d="M55.5 55.5 A4.5 4.5 0 0 0 64.5 55.5 Z" fill={p.primary} stroke={p.primary} strokeWidth="1.3" />
      </g>
    ),
  },

  st_basketball: {
    stampId: 'st_basketball',
    code: 'SPT-BB',
    sealShape: 'shield',
    ariaLabel: 'Ribbed basketball dropping cleanly into a netted hoop rim',
    renderArt: (p) => (
      <g>
        {/* Basketball */}
        <circle cx="60" cy="47" r="14.5" fill={p.catAccent} fillOpacity="0.22" stroke={p.primary} strokeWidth="2.1" />
        <path d="M45.5 47 H74.5 M60 32.5 V61.5" stroke={p.primary} strokeWidth="1.4" />
        <path d="M50 36 C56 42, 56 52, 50 58 M70 36 C64 42, 64 52, 70 58" fill="none" stroke={p.primary} strokeWidth="1.4" />
        {/* Hoop rim */}
        <line x1="43" y1="64" x2="77" y2="64" stroke={p.accent} strokeWidth="2.6" strokeLinecap="round" />
        {/* Diamond mesh net */}
        <path
          d="M46 64 L50 76 H70 L74 64 M51 64 L56 76 M60 64 V76 M69 64 L64 76 M48 70 H72"
          fill="none"
          stroke={p.secondary}
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </g>
    ),
  },

  st_volleyball: {
    stampId: 'st_volleyball',
    code: 'SPT-VB',
    sealShape: 'shield',
    ariaLabel: 'Curved-panel competition volleyball rising above a woven court net',
    renderArt: (p) => (
      <g>
        {/* Curved-panel volleyball */}
        <circle cx="60" cy="48" r="16" fill={p.wellBottom} stroke={p.primary} strokeWidth="2.1" />
        <path d="M47 39 C54 44, 62 45, 74 41" fill="none" stroke={p.catAccent} strokeWidth="1.5" />
        <path d="M45 52 C53 50, 61 52, 71 60" fill="none" stroke={p.primary} strokeWidth="1.5" />
        <path d="M60 32 C61 42, 56 53, 49 60" fill="none" stroke={p.primary} strokeWidth="1.5" />
        <path d="M67 34 C66 43, 68 52, 74 55" fill="none" stroke={p.secondary} strokeWidth="1.3" />
        {/* Woven court net below */}
        <line x1="30" y1="68" x2="90" y2="68" stroke={p.accent} strokeWidth="2.2" strokeLinecap="round" />
        <path
          d="M34 68 V76 M44 68 V76 M54 68 V76 M66 68 V76 M76 68 V76 M86 68 V76 M34 73 H86"
          stroke={p.secondary}
          strokeWidth="1.2"
          opacity="0.7"
        />
      </g>
    ),
  },

  st_tt: {
    stampId: 'st_tt',
    code: 'SPT-TT',
    sealShape: 'shield',
    ariaLabel: 'Table tennis paddle with spinning ping-pong ball arcing over a court net',
    renderArt: (p) => (
      <g>
        {/* Paddle angled */}
        <g transform="rotate(-28 56 54)">
          <ellipse cx="56" cy="49" rx="14.5" ry="15.5" fill={p.catAccent} fillOpacity="0.24" stroke={p.primary} strokeWidth="2.1" />
          <path d="M45 59 H67" stroke={p.accent} strokeWidth="1.6" />
          <path d="M52.5 63 L51 77 H61 L59.5 63 Z" fill={p.wellBottom} stroke={p.primary} strokeWidth="1.8" strokeLinejoin="round" />
        </g>
        {/* Spin arc & ping-pong ball */}
        <path d="M45 36 C56 29, 71 31, 79 40" fill="none" stroke={p.accent} strokeWidth="1.4" strokeDasharray="3 2.5" strokeLinecap="round" />
        <circle cx="81" cy="44" r="5" fill={p.primary} stroke={p.wellBottom} strokeWidth="1.2" />
        {/* Table edge line */}
        <line x1="32" y1="75" x2="88" y2="75" stroke={p.secondary} strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
      </g>
    ),
  },

  // ─── 5. WATER SPORTS ──────────────────────────────────────────────────────
  st_swim_1: {
    stampId: 'st_swim_1',
    code: 'AQA-01',
    sealShape: 'circle',
    ariaLabel: 'Freestyle swimmer slicing through sculpted hydrodynamic wave crests',
    renderArt: (p) => (
      <g>
        {/* Swimmer head & forward freestyle reach */}
        <circle cx="71" cy="46" r="4.6" fill={p.primary} />
        <path
          d="M36 56 C46 48, 56 44, 65 49 L79 54"
          fill="none"
          stroke={p.primary}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M54 47 C57 38, 66 36, 72 40" fill="none" stroke={p.accent} strokeWidth="2.4" strokeLinecap="round" />
        {/* Layered hydrodynamic wave crests */}
        <path
          d="M28 60 Q38 54 48 60 T68 60 T88 60"
          fill="none"
          stroke={p.catAccent}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M30 67 Q40 62 50 67 T70 67 T90 67"
          fill="none"
          stroke={p.primary}
          strokeWidth="1.8"
          strokeLinecap="round"
          opacity="0.75"
        />
        <path
          d="M35 74 Q45 70 55 74 T75 74 T85 74"
          fill="none"
          stroke={p.secondary}
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.55"
        />
      </g>
    ),
  },

  // ─── 6. MOVEMENT & MOBILITY ───────────────────────────────────────────────
  st_mob_1: {
    stampId: 'st_mob_1',
    code: 'MOB-01',
    sealShape: 'circle',
    ariaLabel: 'Balanced seated mobility figure centered inside a serene radiating breath halo',
    renderArt: (p) => (
      <g>
        {/* Serene breath halo rings */}
        <circle cx="60" cy="52" r="21" fill="none" stroke={p.catAccent} strokeWidth="1" strokeDasharray="2 3" opacity="0.55" />
        <circle cx="60" cy="52" r="14" fill={p.catAccent} fillOpacity="0.12" stroke={p.secondary} strokeWidth="1.2" opacity="0.6" />
        {/* Seated posture silhouette */}
        <circle cx="60" cy="40" r="4.5" fill={p.primary} />
        <path
          d="M60 46 V60 M60 50 L49 58 M60 50 L71 58"
          stroke={p.primary}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Crossed lotus legs */}
        <path
          d="M44 68 C48 61, 55 61, 60 65 C65 61, 72 61, 76 68 C70 72, 50 72, 44 68 Z"
          fill={p.catAccent}
          fillOpacity="0.24"
          stroke={p.primary}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Mat horizon */}
        <line x1="36" y1="75" x2="84" y2="75" stroke={p.secondary} strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
      </g>
    ),
  },

  st_mob_5: {
    stampId: 'st_mob_5',
    code: 'MOB-05',
    sealShape: 'circle',
    ariaLabel: 'Flowing overhead crescent-reach stretch silhouette framed by kinetic ribbon arcs',
    renderArt: (p) => (
      <g>
        {/* Kinetic flow ribbons */}
        <path d="M32 68 C30 46, 46 31, 69 34" fill="none" stroke={p.catAccent} strokeWidth="1.7" strokeLinecap="round" opacity="0.75" />
        <path d="M88 46 C90 66, 74 79, 51 76" fill="none" stroke={p.secondary} strokeWidth="1.4" strokeDasharray="3 3" strokeLinecap="round" />
        {/* Crescent stretch figure */}
        <circle cx="61" cy="42" r="4.3" fill={p.primary} />
        <path
          d="M52 34 C58 37, 64 41, 69 49 C64 55, 57 60, 50 66 L41 73 M58 58 L69 64 L78 73"
          fill="none"
          stroke={p.primary}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Alignment accent nodes */}
        <circle cx="52" cy="34" r="2.2" fill={p.accent} />
        <circle cx="78" cy="73" r="2.2" fill={p.accent} />
      </g>
    ),
  },

  st_mob_10: {
    stampId: 'st_mob_10',
    code: 'MOB-10',
    sealShape: 'circle',
    ariaLabel: 'Vitruvian equilibrium movement figure inside interlocking balance rings',
    renderArt: (p) => (
      <g>
        {/* Interlocking sacred-geometry balance rings */}
        <circle cx="60" cy="56" r="21" fill="none" stroke={p.catAccent} strokeWidth="1.4" opacity="0.7" />
        <rect x="44" y="40" width="32" height="32" fill="none" stroke={p.secondary} strokeWidth="1.2" opacity="0.65" />
        {/* Vitruvian balance figure */}
        <circle cx="60" cy="44" r="3.8" fill={p.primary} />
        <path
          d="M42 50 H78 M46 44 L60 51 L74 44 M60 50 V61 M60 61 L51 74 M60 61 L69 74"
          stroke={p.primary}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Core stability center diamond */}
        <polygon points="60,52 63,56 60,60 57,56" fill={p.catAccent} />
      </g>
    ),
  },

  // ─── 7. HOME WORKOUT ──────────────────────────────────────────────────────
  st_hw_1: {
    stampId: 'st_hw_1',
    code: 'STR-01',
    sealShape: 'hex',
    ariaLabel: 'Precision knurled hex dumbbell angled across a forged diamond crest',
    renderArt: (p) => (
      <g>
        {/* Forged diamond backdrop */}
        <polygon
          points="60,33 83,56 60,79 37,56"
          fill={p.catAccent}
          fillOpacity="0.12"
          stroke={p.secondary}
          strokeWidth="1.4"
        />
        {/* Angled precision hex dumbbell */}
        <g transform="rotate(-35 60 56)">
          {/* Center knurled bar */}
          <rect x="47" y="53.5" width="26" height="5" rx="1.5" fill={p.secondary} stroke={p.primary} strokeWidth="1.4" />
          <path d="M54 53.5 V58.5 M58 53.5 V58.5 M62 53.5 V58.5 M66 53.5 V58.5" stroke={p.wellBottom} strokeWidth="1" />
          {/* Left plates */}
          <rect x="37" y="45" width="6.5" height="22" rx="2" fill={p.wellBottom} stroke={p.primary} strokeWidth="2" />
          <rect x="43.5" y="48" width="4.5" height="16" rx="1.5" fill={p.catAccent} fillOpacity="0.35" stroke={p.primary} strokeWidth="1.6" />
          {/* Right plates */}
          <rect x="76.5" y="45" width="6.5" height="22" rx="2" fill={p.wellBottom} stroke={p.primary} strokeWidth="2" />
          <rect x="72" y="48" width="4.5" height="16" rx="1.5" fill={p.catAccent} fillOpacity="0.35" stroke={p.primary} strokeWidth="1.6" />
        </g>
      </g>
    ),
  },

  st_hw_5: {
    stampId: 'st_hw_5',
    code: 'STR-05',
    sealShape: 'hex',
    ariaLabel: 'Competition cast-iron kettlebell flanked by strength chevron bars',
    renderArt: (p) => (
      <g>
        {/* Flanking strength chevrons */}
        <path d="M35 48 L30 56 L35 64 M85 48 L90 56 L85 64" fill="none" stroke={p.catAccent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {/* Kettlebell handle */}
        <path
          d="M50 48 V41 C50 35.5 54 33 60 33 C66 33 70 35.5 70 41 V48"
          fill="none"
          stroke={p.primary}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* Kettlebell cast-iron bell body */}
        <path
          d="M45 50 C41 55, 41 66, 46 72 C49 75, 53 76, 60 76 C67 76, 71 75, 74 72 C79 66, 79 55, 75 50 Z"
          fill={p.wellBottom}
          stroke={p.primary}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Engraved emblem on bell */}
        <polygon points="60,55 66,62 60,69 54,62" fill={p.catAccent} fillOpacity="0.32" stroke={p.accent} strokeWidth="1.4" />
        <line x1="48" y1="53" x2="72" y2="53" stroke={p.secondary} strokeWidth="1.2" opacity="0.7" />
      </g>
    ),
  },

  st_routine_creator: {
    stampId: 'st_routine_creator',
    code: 'STR-CR',
    sealShape: 'hex',
    ariaLabel: 'Architect blueprint sheet with drafted workout plan lines and precision drafting compass',
    renderArt: (p) => (
      <g>
        {/* Blueprint card */}
        <rect x="38" y="36" width="44" height="40" rx="4" fill={p.wellBottom} stroke={p.primary} strokeWidth="2" />
        {/* Blueprint grid lines */}
        <path d="M44 46 H70 M44 53 H64 M44 60 H60 M44 67 H56" stroke={p.catAccent} strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="74" cy="46" r="1.8" fill={p.accent} />
        <circle cx="74" cy="53" r="1.8" fill={p.accent} />
        {/* Drafting compass / creator spark */}
        <path d="M68 56 L61 73 M68 56 L75 73" stroke={p.primary} strokeWidth="2" strokeLinecap="round" />
        <circle cx="68" cy="55" r="2.6" fill={p.catAccent} stroke={p.primary} strokeWidth="1.2" />
        <path d="M63 67 Q68 70 73 67" fill="none" stroke={p.accent} strokeWidth="1.3" />
      </g>
    ),
  },

  // ─── 8. MULTI-ACTIVITY ────────────────────────────────────────────────────
  st_multi_sport_3: {
    stampId: 'st_multi_sport_3',
    code: 'MLT-03',
    sealShape: 'octagon',
    ariaLabel: 'Tri-crest championship chalice trophy with laurel handles and three faceted stars',
    renderArt: (p) => (
      <g>
        {/* Handles */}
        <path d="M44 42 C36 42, 36 55, 45 56" fill="none" stroke={p.accent} strokeWidth="2.1" strokeLinecap="round" />
        <path d="M76 42 C84 42, 84 55, 75 56" fill="none" stroke={p.accent} strokeWidth="2.1" strokeLinecap="round" />
        {/* Chalice cup */}
        <path
          d="M44 38 H76 L73 54 C71.5 60, 66.5 64, 60 64 C53.5 64, 48.5 60, 47 54 Z"
          fill={p.catAccent}
          fillOpacity="0.22"
          stroke={p.primary}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Stem & tiered pedestal */}
        <line x1="60" y1="64" x2="60" y2="71" stroke={p.primary} strokeWidth="2.6" />
        <path d="M49 75 H71 L68 71 H52 Z" fill={p.primary} fillOpacity="0.3" stroke={p.primary} strokeWidth="1.7" strokeLinejoin="round" />
        {/* Three faceted discipline stars inside cup */}
        <circle cx="53" cy="49" r="2.2" fill={p.accent} />
        <polygon points="60,42 61.8,46.5 66.5,47 63,50 64,54.5 60,52 56,54.5 57,50 53.5,47 58.2,46.5" fill={p.primary} />
        <circle cx="67" cy="49" r="2.2" fill={p.accent} />
      </g>
    ),
  },

  st_all_round_5: {
    stampId: 'st_all_round_5',
    code: 'MLT-05',
    sealShape: 'octagon',
    ariaLabel: 'Five-pointed grand explorer astrolabe compass rose with gilded orbital rings',
    renderArt: (p) => (
      <g>
        {/* Outer orbital astrolabe rings */}
        <circle cx="60" cy="56" r="21" fill="none" stroke={p.accent} strokeWidth="1.5" strokeDasharray="3 2.5" />
        <circle cx="60" cy="56" r="15" fill={p.catAccent} fillOpacity="0.14" stroke={p.secondary} strokeWidth="1.2" />
        {/* 5-pointed sovereign explorer star */}
        <polygon
          points="60,34 65.5,49 81,49.5 68.5,59 73,74 60,65 47,74 51.5,59 39,49.5 54.5,49"
          fill={p.wellBottom}
          stroke={p.primary}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Inner faceted star */}
        <polygon
          points="60,42 63,52 72,52.5 65,58 67.5,67 60,62 52.5,67 55,58 48,52.5 57,52"
          fill={p.catAccent}
          fillOpacity="0.38"
          stroke={p.accent}
          strokeWidth="1.1"
        />
        <circle cx="60" cy="56" r="3" fill={p.primary} />
      </g>
    ),
  },

  // ─── 9. SPECIAL EDITION ───────────────────────────────────────────────────
  st_founding_explorer: {
    stampId: 'st_founding_explorer',
    code: 'SPC-01',
    sealShape: 'scallop',
    ariaLabel: 'Founding Explorer collector seal with eight-point celestial star and heraldic wings',
    renderArt: (p) => (
      <g>
        {/* Twin heraldic wings */}
        <path
          d="M46 57 C37 54, 31 48, 29 41 C35 43, 41 45, 47 48 C39 46, 34 45, 31 49 C36 52, 41 54, 46 57 Z"
          fill={p.catAccent}
          fillOpacity="0.28"
          stroke={p.accent}
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <path
          d="M74 57 C83 54, 89 48, 91 41 C85 43, 79 45, 73 48 C81 46, 86 45, 89 49 C84 52, 79 54, 74 57 Z"
          fill={p.catAccent}
          fillOpacity="0.28"
          stroke={p.accent}
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        {/* Faceted 8-point celestial founder star */}
        <polygon
          points="60,33 64,46 76,40 69,52 82,56 69,60 76,72 64,66 60,79 56,66 44,72 51,60 38,56 51,52 44,40 56,46"
          fill={p.wellBottom}
          stroke={p.primary}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <circle cx="60" cy="56" r="8.5" fill={p.catAccent} fillOpacity="0.32" stroke={p.accent} strokeWidth="1.4" />
        {/* Roman numeral I inside core */}
        <path d="M57.5 52.5 H62.5 M60 52.5 V59.5 M57.5 59.5 H62.5" stroke={p.primary} strokeWidth="1.6" strokeLinecap="round" />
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
}) => (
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
      <linearGradient id="ff-cover-gold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#fef3c7" />
        <stop offset="45%" stopColor="#d4af37" />
        <stop offset="100%" stopColor="#926c15" />
      </linearGradient>
    </defs>
    {/* Outer filigree ring */}
    <circle cx="60" cy="60" r="54" stroke="url(#ff-cover-gold)" strokeWidth="1.2" strokeDasharray="2 3" opacity="0.7" />
    <circle cx="60" cy="60" r="47" stroke="url(#ff-cover-gold)" strokeWidth="1.8" opacity="0.9" />
    {/* Laurel wreath arcs */}
    <path d="M27 82 C16 66, 17 44, 30 30" stroke="url(#ff-cover-gold)" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M93 82 C104 66, 103 44, 90 30" stroke="url(#ff-cover-gold)" strokeWidth="1.8" strokeLinecap="round" />
    <path
      d="M21 56 L27 53 M22 65 L28 63 M25 74 L31 72 M99 56 L93 53 M98 65 L92 63 M95 74 L89 72"
      stroke="url(#ff-cover-gold)"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    {/* Heraldic shield */}
    <path
      d="M60 22 L83 31 V58 C83 74, 73 86, 60 94 C47 86, 37 74, 37 58 V31 Z"
      fill="rgba(212, 175, 55, 0.08)"
      stroke="url(#ff-cover-gold)"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />
    {/* Athletic globe meridians inside shield */}
    <circle cx="60" cy="56" r="16" stroke="url(#ff-cover-gold)" strokeWidth="1.4" opacity="0.85" />
    <ellipse cx="60" cy="56" rx="8" ry="16" stroke="url(#ff-cover-gold)" strokeWidth="1.1" opacity="0.7" />
    <line x1="44" y1="56" x2="76" y2="56" stroke="url(#ff-cover-gold)" strokeWidth="1.1" opacity="0.7" />
    <path d="M47 47 Q60 51 73 47 M47 65 Q60 61 73 65" stroke="url(#ff-cover-gold)" strokeWidth="1" opacity="0.65" />
    {/* Crown star at apex */}
    <polygon points="60,26 62,31 67,31.5 63,34.5 64.5,39 60,36.5 55.5,39 57,34.5 53,31.5 58,31" fill="url(#ff-cover-gold)" />
    {/* Bottom ribbon chevron */}
    <path d="M43 97 L60 103 L77 97" stroke="url(#ff-cover-gold)" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
