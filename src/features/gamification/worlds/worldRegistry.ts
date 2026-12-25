/**
 * Hunter System — Unique World Presentation Registry & Asset Manifest
 * Presentation-only adapters mapped 1:1 to real registered GameThemeId values.
 * Never mutates domain IDs, XP math, rank thresholds, or Firestore schemas.
 */

import type { GameThemeId } from '../gameMode/gameModeStore.ts';

export type WorldTabId = 'status' | 'quests' | 'dungeons' | 'legion' | 'shop' | 'replay';

export interface WorldAssetRecord {
  id: string;
  src: string;
  alt: string;
  decorative: boolean;
  aspectRatio: string;
  focalPoint: string;
  loading: 'eager' | 'lazy';
  version: string;
}

export interface WorldPaletteTokens {
  voidBg: string;
  surfaceGlass: string;
  surfaceElevated: string;
  borderSubtle: string;
  borderActive: string;
  primaryAccent: string;
  secondaryAccent: string;
  goldAccent: string;
  scrimGradient: string;
  heroGlow: string;
}

export interface WorldTabMetaphor {
  heading: string;
  subtitle: string;
  badgeText: string;
}

export interface WorldPresentationAdapter {
  worldId: GameThemeId;
  environmentTag: string;
  heroSubtitle: string;
  heroAsset: WorldAssetRecord;
  frameStyle: 'obsidian-bevel' | 'cursed-seal' | 'ancient-grace' | 'cyber-bracket' | 'architect-clean';
  frameClassName: string;
  plateClassName: string;
  palette: WorldPaletteTokens;
  tabMetaphors: Record<WorldTabId, WorldTabMetaphor>;
}

export const WORLD_PRESENTATION_REGISTRY: Record<GameThemeId, WorldPresentationAdapter> = {
  solo_leveling: {
    worldId: 'solo_leveling',
    environmentTag: 'SHADOW MONARCH REALM',
    heroSubtitle: 'Moonlit ruins & crystalline shadow gates. Every completed block strengthens your Hunter Dossier.',
    heroAsset: {
      id: 'sl-world-hero-desktop',
      src: '/assets/hunter-worlds/solo-leveling-hero.svg',
      alt: 'Original dark-fantasy moonlit ruins with a glowing blue-violet shadow gate and lone hunter silhouette',
      decorative: true,
      aspectRatio: '16/6',
      focalPoint: '72% 45%',
      loading: 'eager',
      version: '1.0.0',
    },
    frameStyle: 'obsidian-bevel',
    frameClassName: 'rounded-2xl border bg-[#080D1F]/92 shadow-[0_14px_40px_rgba(4,7,20,0.55)]',
    plateClassName: 'rounded-xl border border-sky-400/25 bg-[#0C1329]/88 backdrop-blur-md',
    palette: {
      voidBg: '#060917',
      surfaceGlass: 'rgba(10, 16, 36, 0.86)',
      surfaceElevated: 'rgba(17, 25, 52, 0.92)',
      borderSubtle: 'rgba(148, 163, 184, 0.22)',
      borderActive: 'rgba(56, 189, 248, 0.62)',
      primaryAccent: '#38BDF8',
      secondaryAccent: '#8B5CF6',
      goldAccent: '#F59E0B',
      scrimGradient: 'linear-gradient(90deg, rgba(5,8,22,0.92) 0%, rgba(7,12,30,0.74) 55%, rgba(5,8,22,0.48) 100%)',
      heroGlow: 'radial-gradient(circle at 75% 40%, rgba(124,58,237,0.28), transparent 60%)',
    },
    tabMetaphors: {
      status: {
        heading: 'Hunter Dossier & Status Observatory',
        subtitle: 'Allocate real stat points and inspect your ascending Hunter Rank monument.',
        badgeText: 'DOSSIER',
      },
      quests: {
        heading: 'Mission Briefing Chamber',
        subtitle: 'Track live daily directives, active weekend subjugation, and co-op squad raids.',
        badgeText: 'BRIEFING',
      },
      dungeons: {
        heading: 'Gate Map & Relic Vault',
        subtitle: 'Open ranked project gates and deploy earned drops from your focus expeditions.',
        badgeText: 'EXPEDITION',
      },
      legion: {
        heading: 'Shadow Legion Archive',
        subtitle: 'Extract and inspect your summoned Shadow Soldiers on obsidian plinths.',
        badgeText: 'ARCHIVE',
      },
      shop: {
        heading: 'Relic Exchange & Title Gallery',
        subtitle: 'Spend earned coins on streak protection and equip unlocked leaderboard titles.',
        badgeText: 'EXCHANGE',
      },
      replay: {
        heading: 'Chronicle of the Week',
        subtitle: 'Deterministic weekly archive across Focus, Study OS, Finance, and Hunter standing.',
        badgeText: 'CHRONICLE',
      },
    },
  },
  jujutsu_kaisen: {
    worldId: 'jujutsu_kaisen',
    environmentTag: 'CURSED DOMAIN BARRIER',
    heroSubtitle: 'Channel disciplined focus into Cursed Energy, Binding Vows, and Sorcerer Grade promotions.',
    heroAsset: {
      id: 'jjk-world-hero-desktop',
      src: '/assets/hunter-worlds/jujutsu-kaisen-hero.svg',
      alt: 'Original stylized twilight shrine gate surrounded by violet and crimson geometric domain barrier rings',
      decorative: true,
      aspectRatio: '16/6',
      focalPoint: '74% 48%',
      loading: 'eager',
      version: '1.0.0',
    },
    frameStyle: 'cursed-seal',
    frameClassName: 'rounded-2xl border bg-[#120821]/92 shadow-[0_14px_40px_rgba(14,4,26,0.6)]',
    plateClassName: 'rounded-xl border border-purple-400/30 bg-[#1A0D2E]/88 backdrop-blur-md',
    palette: {
      voidBg: '#0B0614',
      surfaceGlass: 'rgba(20, 10, 36, 0.86)',
      surfaceElevated: 'rgba(30, 14, 52, 0.92)',
      borderSubtle: 'rgba(192, 132, 252, 0.22)',
      borderActive: 'rgba(168, 85, 247, 0.68)',
      primaryAccent: '#A855F7',
      secondaryAccent: '#F43F5E',
      goldAccent: '#FBBF24',
      scrimGradient: 'linear-gradient(90deg, rgba(11,6,20,0.92) 0%, rgba(22,10,38,0.72) 55%, rgba(11,6,20,0.45) 100%)',
      heroGlow: 'radial-gradient(circle at 75% 45%, rgba(244,63,94,0.22), transparent 60%)',
    },
    tabMetaphors: {
      status: {
        heading: 'Sorcerer Grade Registry',
        subtitle: 'Balance Cursed Energy stats and climb from Grade 4 to Special Grade.',
        badgeText: 'GRADE SEAL',
      },
      quests: {
        heading: 'Binding Vow Shrine',
        subtitle: 'Honor daily vows and exorcise weekend disaster threats with your squad.',
        badgeText: 'VOW BOARD',
      },
      dungeons: {
        heading: 'Domain Curtains & Cursed Tools',
        subtitle: 'Construct study domains and activate collected cursed relics.',
        badgeText: 'DOMAIN',
      },
      legion: {
        heading: 'Shikigami Summoning Circle',
        subtitle: 'Bind milestone Shikigami allies to reinforce your focus attributes.',
        badgeText: 'SHIKIGAMI',
      },
      shop: {
        heading: 'Cursed Vault & Sorcerer Titles',
        subtitle: 'Exchange Cursed Shards for protective scrolls and equipable titles.',
        badgeText: 'CURSED VAULT',
      },
      replay: {
        heading: 'Mission Scroll — Weekly Chronicle',
        subtitle: 'Deterministic weekly record of your focus hours, savings, and mastery.',
        badgeText: 'SCROLL',
      },
    },
  },
  soulsborne: {
    worldId: 'soulsborne',
    environmentTag: 'SANCTUARY OF GRACE',
    heroSubtitle: 'Kindle the bonfire through relentless study, breach Fog Gates, and claim Great Runes.',
    heroAsset: {
      id: 'sb-world-hero-desktop',
      src: '/assets/hunter-worlds/soulsborne-hero.svg',
      alt: 'Original ruined gothic stone arches lit by a warm golden site of grace beam and drifting embers',
      decorative: true,
      aspectRatio: '16/6',
      focalPoint: '72% 52%',
      loading: 'eager',
      version: '1.0.0',
    },
    frameStyle: 'ancient-grace',
    frameClassName: 'rounded-2xl border bg-[#16100A]/94 shadow-[0_14px_40px_rgba(10,7,4,0.65)]',
    plateClassName: 'rounded-xl border border-amber-400/28 bg-[#1F160E]/88 backdrop-blur-md',
    palette: {
      voidBg: '#0E0B09',
      surfaceGlass: 'rgba(26, 19, 13, 0.88)',
      surfaceElevated: 'rgba(38, 27, 17, 0.92)',
      borderSubtle: 'rgba(217, 119, 6, 0.24)',
      borderActive: 'rgba(245, 158, 11, 0.68)',
      primaryAccent: '#F59E0B',
      secondaryAccent: '#FDE68A',
      goldAccent: '#FBBF24',
      scrimGradient: 'linear-gradient(90deg, rgba(14,11,9,0.93) 0%, rgba(24,17,11,0.74) 55%, rgba(14,11,9,0.45) 100%)',
      heroGlow: 'radial-gradient(circle at 72% 55%, rgba(245,158,11,0.24), transparent 58%)',
    },
    tabMetaphors: {
      status: {
        heading: 'Site of Grace — Tarnished Ledger',
        subtitle: 'Channel Runes into core attributes and ascend toward Elden Lord.',
        badgeText: 'GRACE',
      },
      quests: {
        heading: 'Oath Tablet & Great Enemy Fog',
        subtitle: 'Fulfill daily oaths and challenge weekend Great Bosses solo or in co-op.',
        badgeText: 'OATHS',
      },
      dungeons: {
        heading: 'Fog Gates & Sacred Relics',
        subtitle: 'Cross project fog gates and invoke earned flasks and talismans.',
        badgeText: 'FOG GATES',
      },
      legion: {
        heading: 'Spirit Ash Bell & Summons',
        subtitle: 'Call forth Spirit Ashes earned from disciplined focus milestones.',
        badgeText: 'SPIRIT ASH',
      },
      shop: {
        heading: 'Roundtable Merchant & Titles',
        subtitle: 'Trade Runes for streak protection and claim honored titles.',
        badgeText: 'MERCHANT',
      },
      replay: {
        heading: 'Tarnished Chronicle',
        subtitle: 'Weekly remembrance across focus blocks, finances, and resolved mistakes.',
        badgeText: 'REMEMBRANCE',
      },
    },
  },
  cyberpunk: {
    worldId: 'cyberpunk',
    environmentTag: 'NETRUNNER RIG // v2.5',
    heroSubtitle: 'Overclock your neural focus, breach project mainframes, and stack Eddies on the grid.',
    heroAsset: {
      id: 'cp-world-hero-desktop',
      src: '/assets/hunter-worlds/cyberpunk-hero.svg',
      alt: 'Original neon magenta and cyan futuristic skyline over a perspective cybergrid with HUD reticle',
      decorative: true,
      aspectRatio: '16/6',
      focalPoint: '76% 44%',
      loading: 'eager',
      version: '1.0.0',
    },
    frameStyle: 'cyber-bracket',
    frameClassName: 'rounded-xl border bg-[#0A0C1D]/94 shadow-[0_14px_40px_rgba(6,7,20,0.65)]',
    plateClassName: 'rounded-lg border border-pink-500/35 bg-[#12122B]/88 backdrop-blur-md',
    palette: {
      voidBg: '#070815',
      surfaceGlass: 'rgba(13, 15, 34, 0.88)',
      surfaceElevated: 'rgba(22, 18, 46, 0.92)',
      borderSubtle: 'rgba(236, 72, 153, 0.25)',
      borderActive: 'rgba(236, 72, 153, 0.72)',
      primaryAccent: '#EC4899',
      secondaryAccent: '#22D3EE',
      goldAccent: '#FACC15',
      scrimGradient: 'linear-gradient(90deg, rgba(7,8,21,0.94) 0%, rgba(18,10,34,0.75) 55%, rgba(7,8,21,0.45) 100%)',
      heroGlow: 'radial-gradient(circle at 75% 44%, rgba(34,211,238,0.22), transparent 58%)',
    },
    tabMetaphors: {
      status: {
        heading: 'Cyberdeck Telemetry & RAM Specs',
        subtitle: 'Allocate hardware points and climb from Script Kiddie to Netrunner Legend.',
        badgeText: 'TELEMETRY',
      },
      quests: {
        heading: 'Active Gigs & Mainframe Breach',
        subtitle: 'Clear daily fixer contracts and coordinate crew raids on the weekend mainframe.',
        badgeText: 'CONTRACTS',
      },
      dungeons: {
        heading: 'Target Servers & Cyberware Deck',
        subtitle: 'Queue high-value project breaches and deploy collected software boosters.',
        badgeText: 'SERVERS',
      },
      legion: {
        heading: 'Daemon Deck Repository',
        subtitle: 'Compile and slot milestone Daemons to permanently boost deck stats.',
        badgeText: 'DAEMONS',
      },
      shop: {
        heading: 'Ripperdoc Exchange & Street Cred',
        subtitle: 'Spend Eddies on streak firewalls and equip street-cred handles.',
        badgeText: 'RIPPERDOC',
      },
      replay: {
        heading: 'Weekly Grid Telemetry Log',
        subtitle: 'Deterministic weekly dump of peak focus windows, cashflow, and rank.',
        badgeText: 'LOG DUMP',
      },
    },
  },
  minimal_rpg: {
    worldId: 'minimal_rpg',
    environmentTag: 'QUIET OBSERVATORY',
    heroSubtitle: 'Clean, distraction-free RPG progression with calm emerald aesthetics and clear milestones.',
    heroAsset: {
      id: 'min-world-hero-desktop',
      src: '/assets/hunter-worlds/minimal-rpg-hero.svg',
      alt: 'Original calm emerald mountain silhouette with minimal geometric constellation lines',
      decorative: true,
      aspectRatio: '16/6',
      focalPoint: '75% 42%',
      loading: 'eager',
      version: '1.0.0',
    },
    frameStyle: 'architect-clean',
    frameClassName: 'rounded-2xl border bg-[#071715]/92 shadow-[0_12px_34px_rgba(3,14,13,0.5)]',
    plateClassName: 'rounded-xl border border-emerald-400/25 bg-[#0C211E]/86 backdrop-blur-md',
    palette: {
      voidBg: '#061414',
      surfaceGlass: 'rgba(10, 28, 26, 0.86)',
      surfaceElevated: 'rgba(14, 38, 34, 0.92)',
      borderSubtle: 'rgba(52, 211, 153, 0.22)',
      borderActive: 'rgba(16, 185, 129, 0.62)',
      primaryAccent: '#10B981',
      secondaryAccent: '#14B8A6',
      goldAccent: '#F59E0B',
      scrimGradient: 'linear-gradient(90deg, rgba(6,20,20,0.92) 0%, rgba(10,28,26,0.72) 55%, rgba(6,20,20,0.45) 100%)',
      heroGlow: 'radial-gradient(circle at 75% 42%, rgba(16,185,129,0.22), transparent 58%)',
    },
    tabMetaphors: {
      status: {
        heading: 'Focus Profile & Mastery Ladder',
        subtitle: 'Balanced progression across focus stamina, study intelligence, and consistency.',
        badgeText: 'PROFILE',
      },
      quests: {
        heading: 'Daily Checklist & Weekly Goal',
        subtitle: 'Clear 4 daily habits and chip away at your weekly capstone milestone.',
        badgeText: 'GOALS',
      },
      dungeons: {
        heading: 'Active Projects & Boost Items',
        subtitle: 'Track multi-session project goals and activate earned focus items.',
        badgeText: 'PROJECTS',
      },
      legion: {
        heading: 'Companion Roster',
        subtitle: 'Unlock calm study companions tied to your real milestones.',
        badgeText: 'COMPANIONS',
      },
      shop: {
        heading: 'Rewards Exchange & Titles',
        subtitle: 'Redeem earned Credits for streak shields and clean profile titles.',
        badgeText: 'REWARDS',
      },
      replay: {
        heading: 'Sunday Focus Summary',
        subtitle: 'Clear deterministic weekly review of focus hours, cashflow, and mastery.',
        badgeText: 'SUMMARY',
      },
    },
  },
};

export function resolveWorldPresentation(themeId: GameThemeId): WorldPresentationAdapter {
  return WORLD_PRESENTATION_REGISTRY[themeId] ?? WORLD_PRESENTATION_REGISTRY.solo_leveling;
}
