import React, { useState, useEffect, useRef, useCallback } from 'react';
import './App.css';
import { GameItem, ScanRoot, PlatformInfo, VirusTotalReport, AppUpdateCheckResult, CatalogSyncResult, CatalogInfo } from './types';
import {
  FileEdit,
  FolderPlus,
  FolderOpen,
  Trash2,
  Gamepad2,
  Tv,
  Disc,
  Save,
  ExternalLink,
  X,
  Calendar,
  Code2,
  Cpu,
  Sparkles,
  Layers,
  Image as ImageIcon,
  Settings,
  Search,
  Compass,
  Download,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  Copy,
  Check,
  Shield,
  Key,
  Smartphone,
  Keyboard,
  Monitor,
  Database,
  ArrowUpDown,
  Menu,
  Star,
  Upload,
  Archive,
  Clock,
  Terminal,
  Palette,
  FolderHeart,
  Plus,
  Link2,
  Play,
  EyeOff,
  Eye,
  User,
  ChevronLeft
} from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useGamepadNavigation, PadAction } from './hooks/useGamepadNavigation';
import { MOCK_GAMES } from './mockData';
import { PhysicalMediaCard } from './components/PhysicalMedia';
import { ArtworkManagerModal } from './components/ArtworkManagerModal';
import { handleModalPad } from './features/gamepad/modalNavigation';
import { currentArea, enterArea, focusNewContent, handleMainPad, playFocusedGame, syncFocusWithModal, trackFocus } from './features/gamepad/mainNavigation';
import { handleSelectMenu } from './features/gamepad/selectMenu';
import { useAutoCovers } from './features/library/useAutoCovers';
import { AppearanceControls } from './features/settings/AppearanceControls';
import { ShortcutsHelp } from './features/settings/ShortcutsHelp';
import type { BigPictureStyle, CardDensity, UiAccent, UiSkin } from './features/settings/appearance';
import { EditGameModal } from './components/EditGameModal';
import { getDeveloperHistory } from './data/developerHistory';
import { CURIOSITIES, getRandomCuriosity, Curiosity } from './data/curiosities';
import { CuriosityCard, CuriosityToast, playCuriosityChime } from './components/CuriosityCard';
import { hasCommunityPort, isAbandonware } from './utils/gameClassification';
import { groupReleaseAssets } from './utils/assetMatcher';
import { findSaga, listSagas, matchesSaga } from './utils/sagas';
import { StudioMemorial } from './components/StudioMemorial';
import { WhatsNew } from './features/updates/WhatsNew';
import { APP_VERSION, hasUnseenNews, markNewsSeen } from './features/updates/news';
import { consoleIconByName } from './features/station/consoleIcons';
import { GameStation, GameStationHandle } from './features/station/GameStation';
import { ConsoleSettings } from './features/station/ConsoleSettings';
import { androidBridge } from './features/station/android';
import { BigPicture, BigPictureHandle } from './features/bigpicture/BigPicture';
import {
  DownloadScan,
  GameLaunchOptions,
  describeDownloadScan,
  getVirusTotalVerdict,
  isHttpsUrl,
  isLocalPath,
  isScanRunning,
  isTrustedPackageUrl,
  pickEditableMetadata,
  sanitizeCustomMetadata,
  sanitizeLaunchOptions,
} from './utils/security';

interface GitHubReleaseAsset {
  name: string;
  size: number;
  download_url: string;
  browser_download_url?: string;
  digest?: string | null;
}

interface GitHubReleaseInfo {
  tag_name: string;
  name?: string | null;
  url: string;
  published_at?: string | null;
  prerelease: boolean;
  assets: GitHubReleaseAsset[];
}

interface GitHubUpdateCheck {
  status:
    | 'up_to_date'
    | 'update_available'
    | 'comparison_unavailable'
    | 'installed_version_unknown'
    | 'no_releases'
    | 'repo_not_found'
    | 'repo_unavailable_dmca';
  current_version?: string | null;
  latest_version?: string | null;
  releases: GitHubReleaseInfo[];
}

interface VirusTotalAnalysis {
  status: string;
  positives: number;
  total: number;
}

interface ExtractedPackage {
  path: string;
  scripts: string[];
}

type SettingsTab = 'library' | 'consoles' | 'covers' | 'appearance' | 'updates' | 'security' | 'shortcuts';

interface DeadRepoEntry {
  id: string;
  title: string;
  projectTitle: string;
  repositoryUrl: string;
  status: 'repo_not_found' | 'repo_unavailable_dmca';
}

interface BatchHealthReport {
  scope: 'library' | 'catalog';
  checked: number;
  active: number;
  updates: number;
  noReleases: number;
  dead: DeadRepoEntry[];
  rateLimited: boolean;
}

interface CachedRepoReleaseSummary {
  latestVersion: string | null;
  currentVersion: string | null;
  status: GitHubUpdateCheck['status'];
  checkedAt: number;
}

interface CatalogProjectOption {
  id: string;
  gameId: string;
  projectTitle: string;
  method: GameItem['method'];
  author?: string | null;
  repositoryUrl?: string | null;
  features: string[];
  technicalNotes?: string | null;
  supportedPlatforms: string[];
  supportedPlatformsComplete: boolean;
  installed: boolean;
}

interface CatalogSupportedGame {
  id: string;
  title: string;
  releaseYear?: number | null;
  originalPlatform: string;
  boxArtUrl?: string | null;
}

interface CatalogCompatibleGame {
  id: string;
  title: string;
  originalPlatform: string;
  releaseYear?: number | null;
  boxArtUrl?: string | null;
  status?: string | null;
  version?: string | null;
  notes?: string | null;
}

interface CatalogPort extends CatalogProjectOption {
  title: string;
  originalPlatform: string;
  releaseYear?: number | null;
  developer?: string | null;
  synopsis?: string | null;
  boxArtUrl?: string | null;
  projectArtUrl?: string | null;
  mergeGroupId?: string | null;
  projectOptions?: CatalogProjectOption[];
  subGames?: CatalogSupportedGame[];
  supportedGames?: CatalogCompatibleGame[];
}

const getShortConsoleBadge = (originalPlatform: string): string => {
  const first = (originalPlatform.split('/')[0] || originalPlatform).trim().toLowerCase();
  if (first.includes('playstation 2') || first === 'ps2') return 'PS2';
  if (first.includes('playstation 3') || first === 'ps3') return 'PS3';
  if (first.includes('playstation 4') || first === 'ps4') return 'PS4';
  if (first.includes('playstation 5') || first === 'ps5') return 'PS5';
  if (first.includes('playstation portable') || first === 'psp') return 'PSP';
  if (first.includes('vita')) return 'VITA';
  if (first.includes('playstation') || first === 'ps1' || first === 'psx') return 'PS1';
  if (first.includes('xbox 360') || first === '360') return '360';
  if (first.includes('xbox one')) return 'XB1';
  if (first.includes('xbox')) return 'XBOX';
  if (first.includes('switch 2')) return 'SW2';
  if (first.includes('switch')) return 'SW';
  if (first.includes('wii u')) return 'WIIU';
  if (first.includes('wii')) return 'WII';
  if (first.includes('gamecube') || first === 'gc') return 'GC';
  if (first.includes('nintendo 64') || first === 'n64') return 'N64';
  if (first.includes('3ds')) return '3DS';
  if (first.includes('ds')) return 'NDS';
  if (first.includes('game boy advance') || first === 'gba') return 'GBA';
  if (first.includes('game boy')) return 'GB';
  if (first.includes('super nintendo') || first === 'snes') return 'SNES';
  if (first.includes('nintendo entertainment') || first === 'nes') return 'NES';
  if (first.includes('dreamcast')) return 'DC';
  if (first.includes('saturn')) return 'SAT';
  if (first.includes('genesis') || first.includes('mega drive')) return 'GEN';
  if (first.includes('arcade') || first.includes('mame') || first.includes('cps')) return 'ARC';
  if (first.includes('dos')) return 'DOS';
  if (first.includes('amiga')) return 'AMIGA';
  if (first.includes('pc') || first.includes('windows')) return 'PC';
  return first.slice(0, 4).toUpperCase() || 'PORT';
};

const getRepoHostLabel = (url?: string | null): string => {
  if (!url) return 'Ver Repositorio';
  const low = url.toLowerCase();
  if (low.includes('gitlab.com')) return 'Repositorio en GitLab';
  if (low.includes('github.com')) return 'Repositorio en GitHub';
  if (low.includes('codeberg.org')) return 'Repositorio en Codeberg';
  return 'Ver Repositorio';
};

const formatShortOsLabel = (os: string): string => {
  if (os === 'windows') return 'Win';
  if (os === 'macos') return 'Mac';
  if (os === 'linux') return 'Linux';
  if (os === 'android') return 'Android';
  if (os === 'ios') return 'iOS';
  return os;
};

const isOptionDead = (
  option: { id: string; technicalNotes?: string | null },
  releaseChecks: Record<string, GitHubUpdateCheck>
): boolean => {
  const st = releaseChecks[option.id]?.status;
  if (st === 'repo_not_found' || st === 'repo_unavailable_dmca') return true;
  return Boolean(option.technicalNotes?.includes('HTTP 404') || option.technicalNotes?.includes('DMCA'));
};

/** Repository gone, or without any download yet: listed apart from the main catalog. */
const isOptionPending = (
  option: { id: string; technicalNotes?: string | null },
  releaseChecks: Record<string, GitHubUpdateCheck>
): boolean =>
  isOptionDead(option, releaseChecks) || Boolean(option.technicalNotes?.includes('Todavía no publica descargas'));

const getLatestReleaseTimestamp = (check?: GitHubUpdateCheck): number => {
  const pub = check?.releases?.[0]?.published_at;
  if (!pub) return 0;
  const t = Date.parse(pub);
  return Number.isNaN(t) ? 0 : t;
};

const sortProjectOptionsByFreshness = <
  T extends { id: string; installed: boolean; technicalNotes?: string | null; supportedPlatforms?: string[] }
>(
  entries: T[],
  releaseChecks: Record<string, GitHubUpdateCheck>
): T[] => {
  return [...entries].sort((a, b) => {
    if (a.installed !== b.installed) return a.installed ? -1 : 1;
    const aDead = isOptionDead(a, releaseChecks);
    const bDead = isOptionDead(b, releaseChecks);
    if (aDead !== bDead) return aDead ? 1 : -1;
    const aTs = getLatestReleaseTimestamp(releaseChecks[a.id]);
    const bTs = getLatestReleaseTimestamp(releaseChecks[b.id]);
    if (aTs !== bTs) return bTs - aTs;
    const aDesktop = (a.supportedPlatforms ?? []).some((p) => p === 'windows' || p === 'linux' || p === 'macos');
    const bDesktop = (b.supportedPlatforms ?? []).some((p) => p === 'windows' || p === 'linux' || p === 'macos');
    if (aDesktop !== bDesktop) return aDesktop ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
};

const groupCatalogPortEntries = (
  ports: CatalogPort[],
  releaseChecks: Record<string, GitHubUpdateCheck> = {}
): CatalogPort[] => {
  const groups = new Map<string, CatalogPort[]>();
  [...ports].sort((a, b) => a.id.localeCompare(b.id)).forEach((port) => {
    const key = port.mergeGroupId ? `group:${port.mergeGroupId}` : `project:${port.id}`;
    groups.set(key, [...(groups.get(key) ?? []), port]);
  });

  return Array.from(groups.values()).map((rawEntries) => {
    if (rawEntries.length < 2) return rawEntries[0];

    const entries = sortProjectOptionsByFreshness(rawEntries, releaseChecks);
    const primary = entries[0];
    const originalPlatform = Array.from(new Set(entries.flatMap((entry) =>
      entry.originalPlatform.split('/').map((platform) => platform.trim()).filter(Boolean)
    ))).join(' / ');
    const supportedPlatforms = Array.from(new Set(entries.flatMap((entry) => entry.supportedPlatforms ?? [])));
    const isCpsRecompCollection = primary.mergeGroupId === 'cps1-cps2-recomp-collection' && entries.every((entry) =>
      entry.projectTitle === primary.projectTitle && entry.repositoryUrl === primary.repositoryUrl
    );

    if (isCpsRecompCollection) {
      const supportedGames = entries
        .map((entry) => ({
          id: entry.gameId,
          title: entry.title,
          releaseYear: entry.releaseYear,
          originalPlatform: entry.originalPlatform,
          boxArtUrl: entry.boxArtUrl,
        }))
        .sort((a, b) => a.title.localeCompare(b.title, 'es'));

      return {
        ...primary,
        title: primary.projectTitle,
        projectTitle: `Colección CPS-1 / CPS-2 · ${supportedGames.length} juegos`,
        originalPlatform: 'Arcade',
        releaseYear: null,
        developer: 'Capcom',
        synopsis: 'Un solo launcher reúne ports recompilados de varios juegos arcade. Cada título necesita su propio ROM set compatible, aportado por el usuario.',
        boxArtUrl: primary.projectArtUrl || primary.boxArtUrl,
        installed: entries.some((entry) => entry.installed),
        supportedPlatforms,
        supportedPlatformsComplete: entries.every((entry) => entry.supportedPlatformsComplete),
        projectOptions: undefined,
        subGames: supportedGames,
      };
    }

    const platformListsMatch = entries.every((entry) =>
      entry.supportedPlatformsComplete &&
      [...(entry.supportedPlatforms ?? [])].sort().join('|') === [...(primary.supportedPlatforms ?? [])].sort().join('|')
    );

    // Prefer a clean base title without platform-only suffixes (e.g. "(Switch 2)", "(PS4)")
    // when a unified group merges multi-platform ports like Ocarina of Time.
    const cleanUnifiedTitle = (() => {
      const noPlatformSuffix = entries
        .map((e) => e.title)
        .filter((t) => !/\((Switch 2|Switch Remake|PS4|PS2|PC|Xbox|Android)\)\s*$/i.test(t));
      if (noPlatformSuffix.length > 0) {
        return noPlatformSuffix.sort((a, b) => a.length - b.length)[0];
      }
      return primary.title;
    })();

    return {
      ...primary,
      title: cleanUnifiedTitle,
      installed: entries.some((entry) => entry.installed),
      originalPlatform,
      supportedPlatforms,
      supportedPlatformsComplete: platformListsMatch,
      projectOptions: entries.map(({ id, gameId, projectTitle, method, author, repositoryUrl, features, technicalNotes, supportedPlatforms, supportedPlatformsComplete, installed }) => ({
        id, gameId, projectTitle, method, author, repositoryUrl, features, technicalNotes, supportedPlatforms, supportedPlatformsComplete, installed,
      })),
    };
  });
};

type CatalogSortOption =
  | 'default'
  | 'alpha-asc'
  | 'alpha-desc'
  | 'year-desc'
  | 'year-asc'
  | 'platform'
  | 'installed-first';

type CatalogStatusFilter = 'all' | 'installed' | 'available' | 'pending';
type CatalogTargetFilter =
  | 'all'
  | 'multiplatform'
  | 'windows' | 'android' | 'linux' | 'macos'
  | 'windows-only' | 'android-only' | 'linux-only' | 'macos-only'
  | 'unknown';

interface DownloadedCatalogZip {
  path: string;
  bytes: number;
  sha256: string;
}

// Missing box art for locally added abandonware only. Metadata remains untouched.
const ABANDONWARE_COVERS: Record<string, string> = {
  'unidentified-jet-set-radio': 'https://cdn.wikimg.net/en/strategywiki/images/thumb/c/c4/Jet_Set_Radio_JP_box.jpg/1200px-Jet_Set_Radio_JP_box.jpg',
  'unidentified-true-crime---nyc': 'https://cdn.mobygames.com/covers/8018564-true-crime-new-york-city-windows-front-cover.jpg',
  'unidentified-true-crime---streets-of-la': 'https://cdn.wikimg.net/en/strategywiki/images/7/7e/True_Crime_Streets_of_LA_Box.jpg',
  'unidentified-scarface---the-world-is-yours': 'https://bdjogos.com.br/capas/15110-scarface-the-world-is-yours-pc-capa-1.jpg',
  'unidentified-reservoir-dogs': 'https://cdn.mobygames.com/covers/5283911-reservoir-dogs-windows-front-cover.jpg',
  'unidentified-legend---hand-of-god': 'https://cdn.mobygames.com/covers/6129479-legend-hand-of-god-windows-front-cover.jpg',
  'unidentified-the-godfather-ii': 'https://images.launchbox-app.com/37242899-ed38-439a-a4d3-f8bccad01483.jpg',
};

const GithubIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    style={{ display: 'inline-block', verticalAlign: 'middle' }}
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
    />
  </svg>
);

// HowLongToBeat does not offer an official public API. Keep this empty instead
// Optional, source-backed preservation metadata. Unknown values are omitted.
const HLTB_DATA: Record<string, { main: string; extra: string; comp: string; size: string; region: string; genre: string; publisher: string }> = {};

interface ConsoleDefinition {
  name: string;
  logo: string;
  /** Only appears in Game Station: there are no ports for it. */
  stationOnly?: boolean;
}

interface BrandDefinition {
  id: string;
  name: string;
  companyLogo: string;
  brandLogo: string;
  accentColor: string;
  glowColor: string;
  consoles: ConsoleDefinition[];
}

type LibraryQuickFilter = 'all' | 'favorites' | 'recent' | 'hidden';
type LibrarySortOption = 'alpha-asc' | 'alpha-desc' | 'recent' | 'year-desc' | 'platform';
/** Used until the user picks a folder. */
const DEFAULT_ROOT_PATH = '~/Games/Ports';

interface UserCollection {
  id: string;
  name: string;
  emoji: string;
  gameIds: string[];
}

interface SmartCollectionDef {
  id: string;
  name: string;
  emoji: string;
}

const SMART_COLLECTIONS: SmartCollectionDef[] = [
  { id: 'smart-horror', name: 'Terror & Culto', emoji: '👻' },
  { id: 'smart-ea', name: 'Era Dorada EA', emoji: '🏆' },
  { id: 'smart-retro', name: 'Retro Clásicos', emoji: '🕹️' },
  { id: 'smart-sports', name: 'Deportes & Carreras', emoji: '⚽' },
  { id: 'smart-fighting', name: 'Peleas & Fighting', emoji: '🥊' },
  { id: 'smart-android', name: 'Nativos Android', emoji: '📱' },
  { id: 'smart-macos', name: 'Nativos macOS', emoji: '🍎' },
];

const HORROR_KEYWORDS = [
  'resident evil', 'silent hill', 'clock tower', 'haunting ground', 'rule of rose',
  'fatal frame', 'project zero', 'eternal darkness', 'p.t.', 'deadly premonition',
  'alone in the dark', 'parasite eve', 'dino crisis', 'forbidden siren', 'outbreak',
];

const EA_KEYWORDS = [
  'def jam', 'fifa', 'need for speed', 'nfs', 'burnout', 'nba street',
  'rumble racing', 'black', 'skate', 'dante\'s inferno', 'ssx', 'tiger woods',
];

const SPORTS_RACING_KEYWORDS = [
  'fifa', 'need for speed', 'nfs', 'burnout', 'midnight club', 'gran turismo',
  'forza', 'outrun', 'mario kart', 'rumble racing', 'skate', 'ssx', 'nba street',
  'tony hawk', 'ridge racer', 'wipeout', 'f-zero', 'mario tennis', 'mario strikers',
  'wave race', 'crazy taxi', 'jet moto', 'motogp', 'rally', 'racing', 'golf',
  'snowboard', 'crash team racing', 'diddy kong racing', 'micro machines',
];

const FIGHTING_KEYWORDS = [
  'street fighter', 'tekken', 'def jam', 'mortal kombat', 'smash', 'all-stars',
  'marvel vs', 'x-men vs', 'soulcalibur', 'smackdown', 'wwe', 'king of fighters',
  'fatal fury', 'dragon ball', 'budokai', 'tenkaichi', 'virtua fighter',
  'dead or alive', 'killer instinct', 'darkstalkers', 'guilty gear', 'fight',
];

const RETRO_PLATFORMS = [
  'nes', 'famicom', 'snes', 'super nintendo', 'n64', 'nintendo 64',
  'ps1', 'psx', 'genesis', 'mega drive', 'megadrive', 'gba', 'game boy',
  'arcade', 'mame', 'cps', 'dos', 'ms-dos', 'amiga', 'saturn', 'dreamcast',
];

const COLLECTION_EMOJIS = ['🎮', '👻', '🏆', '🏎️', '⚽', '🥊', '⚔️', '🧩', '🔥', '⭐', '📱', '🍎', '🕹️', '💎'];

function matchesSmartCollection(
  collectionId: string,
  item: {
    title: string;
    id: string;
    projectTitle?: string;
    originalPlatform?: string;
    releaseYear?: number | null;
    supportedPlatforms?: string[];
  }
): boolean {
  const blob = `${item.id} ${item.title} ${item.projectTitle || ''}`.toLowerCase();
  if (collectionId === 'smart-horror') {
    return HORROR_KEYWORDS.some((kw) => blob.includes(kw));
  }
  if (collectionId === 'smart-ea') {
    return EA_KEYWORDS.some((kw) => {
      if (kw === 'black') {
        return /\bblack\b/.test(blob) && !blob.includes('black ops') && !blob.includes('black mesa');
      }
      return blob.includes(kw);
    });
  }
  if (collectionId === 'smart-retro') {
    if (item.releaseYear && item.releaseYear > 0 && item.releaseYear <= 2000) return true;
    const plat = (item.originalPlatform || '').toLowerCase();
    if (RETRO_PLATFORMS.some((rp) => plat.includes(rp))) return true;
    return /\bplaystation\b/.test(plat) && !/\bplaystation\s*[2345]/.test(plat);
  }
  if (collectionId === 'smart-sports') {
    return SPORTS_RACING_KEYWORDS.some((kw) => blob.includes(kw));
  }
  if (collectionId === 'smart-fighting') {
    return FIGHTING_KEYWORDS.some((kw) => blob.includes(kw));
  }
  if (collectionId === 'smart-android') {
    return Boolean(item.supportedPlatforms?.includes('android'));
  }
  if (collectionId === 'smart-macos') {
    return Boolean(item.supportedPlatforms?.includes('macos'));
  }
  return false;
}

interface ArrowCarouselProps {
  className?: string;
  trackClassName?: string;
  scrollStep?: number;
  children: React.ReactNode;
}

const ArrowCarousel: React.FC<ArrowCarouselProps> = ({
  className = '',
  trackClassName = '',
  scrollStep = 300,
  children,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollByDir = (dir: -1 | 1) => {
    trackRef.current?.scrollBy({ left: dir * scrollStep, behavior: 'smooth' });
  };
  return (
    <div className={`arrow-carousel ${className}`}>
      <button
        type="button"
        className="carousel-arrow-btn is-left"
        onClick={() => scrollByDir(-1)}
        aria-label="Desplazar a la izquierda"
        title="Anterior"
      >
        <ChevronLeft size={16} />
      </button>
      <div ref={trackRef} className={`horizontal-arrow-track ${trackClassName}`}>
        {children}
      </div>
      <button
        type="button"
        className="carousel-arrow-btn is-right"
        onClick={() => scrollByDir(1)}
        aria-label="Desplazar a la derecha"
        title="Siguiente"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
};

function splitCliArgs(raw: string): string[] {
  const args: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    args.push(match[1] ?? match[2] ?? match[3]);
  }
  return args;
}

const BRANDS: BrandDefinition[] = [
  {
    id: 'sony',
    name: 'Sony PlayStation',
    companyLogo: '/assets/logos/sony.svg',
    brandLogo: '/assets/logos/playstation.png',
    accentColor: '#0070d1',
    glowColor: 'rgba(0, 112, 209, 0.45)',
    consoles: [
      { name: 'PlayStation', logo: '/assets/logos/ps1.svg' },
      { name: 'PlayStation 2', logo: '/assets/logos/playstation2.svg' },
      { name: 'PlayStation 3', logo: '/assets/logos/playstation3.svg' },
      { name: 'PlayStation 4', logo: '/assets/logos/playstation.png' },
      { name: 'PSP', logo: '/assets/logos/playstation.png' },
      { name: 'PS Vita', logo: '/assets/logos/playstation.png' }
    ]
  },
  {
    id: 'nintendo',
    name: 'Nintendo',
    companyLogo: '/assets/logos/nintendo.svg',
    brandLogo: '/assets/logos/nintendo.svg',
    accentColor: '#e60012',
    glowColor: 'rgba(230, 0, 18, 0.35)',
    consoles: [
      { name: 'NES', logo: '/assets/logos/nintendo.svg' },
      { name: 'SNES', logo: '/assets/logos/nintendo.svg' },
      { name: 'Nintendo 64', logo: '/assets/logos/n64.svg' },
      { name: 'GameCube', logo: '/assets/logos/gamecube.svg' },
      { name: 'Wii', logo: '/assets/logos/wii.svg' },
      { name: 'Wii U', logo: '/assets/logos/wii.svg' },
      { name: 'Nintendo Switch', logo: '/assets/logos/nintendo.svg' },
      { name: 'Nintendo Switch 2', logo: '/assets/logos/nintendo.svg' },
      { name: 'Game Boy', logo: '/assets/logos/gameboy.svg' },
      { name: 'Game Boy Color', logo: '/assets/logos/gameboy.svg', stationOnly: true },
      { name: 'GBA', logo: '/assets/logos/gameboy.svg' },
      { name: 'Nintendo DS', logo: '/assets/logos/nintendo.svg' },
      { name: 'Nintendo 3DS', logo: '/assets/logos/nintendo.svg' },
      { name: 'Virtual Boy', logo: '/assets/logos/nintendo.svg', stationOnly: true }
    ]
  },
  {
    id: 'xbox',
    name: 'Microsoft Xbox',
    companyLogo: '/assets/logos/microsoft.svg',
    brandLogo: '/assets/logos/xbox.png',
    accentColor: '#107c41',
    glowColor: 'rgba(16, 124, 65, 0.45)',
    consoles: [
      { name: 'Xbox', logo: '/assets/logos/xbox.png' },
      { name: 'Xbox 360', logo: '/assets/logos/xbox360.svg' }
    ]
  },
  {
    id: 'sega',
    name: 'SEGA',
    companyLogo: '/assets/logos/pc.svg',
    brandLogo: '/assets/logos/pc.svg',
    accentColor: '#0089cf',
    glowColor: 'rgba(0, 137, 207, 0.4)',
    consoles: [
      { name: 'Sega Genesis', logo: '/assets/logos/pc.svg' },
      { name: 'Dreamcast', logo: '/assets/logos/pc.svg' },
      { name: 'Sega Saturn', logo: '/assets/logos/pc.svg' },
      { name: 'Master System', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Game Gear', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Sega CD', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Sega 32X', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'SG-1000', logo: '/assets/logos/pc.svg', stationOnly: true }
    ]
  },
  {
    id: 'pc',
    name: 'PC & Arcade',
    companyLogo: '/assets/logos/pc.svg',
    brandLogo: '/assets/logos/pc.svg',
    accentColor: '#00adef',
    glowColor: 'rgba(0, 173, 239, 0.35)',
    consoles: [
      { name: 'PC / Windows', logo: '/assets/logos/pc.svg' },
      { name: 'Arcade', logo: '/assets/logos/pc.svg' },
      { name: 'DOS', logo: '/assets/logos/pc.svg' },
      { name: 'Amiga', logo: '/assets/logos/pc.svg' },
      { name: 'Commodore 64', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'MSX', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'ScummVM', logo: '/assets/logos/pc.svg', stationOnly: true }
    ]
  },
  {
    id: 'atari',
    name: 'Atari',
    companyLogo: '/assets/logos/pc.svg',
    brandLogo: '/assets/logos/pc.svg',
    accentColor: '#d9534f',
    glowColor: 'transparent',
    consoles: [
      { name: 'Atari 2600', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Atari 5200', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Atari 7800', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Atari Lynx', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Atari Jaguar', logo: '/assets/logos/pc.svg', stationOnly: true }
    ]
  },
  {
    id: 'nec-snk',
    name: 'NEC y SNK',
    companyLogo: '/assets/logos/pc.svg',
    brandLogo: '/assets/logos/pc.svg',
    accentColor: '#e2803a',
    glowColor: 'transparent',
    consoles: [
      { name: 'PC Engine', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Neo Geo Pocket', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Neo Geo CD', logo: '/assets/logos/pc.svg', stationOnly: true }
    ]
  },
  {
    id: 'others',
    name: 'Otras consolas',
    companyLogo: '/assets/logos/pc.svg',
    brandLogo: '/assets/logos/pc.svg',
    accentColor: '#58b7c7',
    glowColor: 'transparent',
    consoles: [
      { name: 'WonderSwan', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: '3DO', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'ColecoVision', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Intellivision', logo: '/assets/logos/pc.svg', stationOnly: true },
      { name: 'Vectrex', logo: '/assets/logos/pc.svg', stationOnly: true }
    ]
  }
];

function getPhysicalMedia(platform: string): { type: 'cartridge' | 'disc'; label: string } {
  // Match the same primary platform used by the 3D box profile. Checking the
  // entire joined list would classify Amiga/DOS Lotus as a cartridge just
  // because a later entry mentions Sega Genesis.
  const p = (platform.split(/[,/|;]/, 1)[0] || '').trim().toLowerCase();
  if (/\b(game boy|nintendo 64|n64|gba|snes|nes|genesis|mega drive|megadrive)\b/.test(p)) {
    return { type: 'cartridge', label: 'Cartucho Físico' };
  }
  if (p.includes('amiga') || p.includes('dos')) {
    return { type: 'disc', label: 'Disquete / CD-ROM' };
  }
  if (p.includes('pc') || p.includes('windows')) {
    return { type: 'disc', label: 'Caja PC / DVD' };
  }
  return { type: 'disc', label: 'Disco Óptico' };
}

function formatMethodName(method: string): string {
  switch (method) {
    case 'DECOMP_NATIVE':
      return 'Decompilación Nativa C/C++';
    case 'STATIC_RECOMP':
      return 'Recompilación Estática';
    case 'PORT':
      return 'Port Nativo de PC';
    case 'HYBRID':
      return 'Motor Híbrido';
    default:
      return method;
  }
}

/** Cards are not real buttons because they contain others. */
const clickWithKeyboard = (event: React.KeyboardEvent<HTMLElement>) => {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  event.currentTarget.click();
};

export const App: React.FC = () => {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  const [games, setGames] = useState<GameItem[]>([]);
  const [activeView, setActiveView] = useState<'library' | 'explore' | 'station'>('library');
  const stationRef = useRef<GameStationHandle>(null);
  const [stationCounts, setStationCounts] = useState<Record<string, number>>({});
  const [activeCuriosity, setActiveCuriosity] = useState<Curiosity | null>(null);
  const [curiosityToast, setCuriosityToast] = useState<Curiosity | null>(null);
  const curiosityOpenCount = useRef(0);
  const curiosityHoverCount = useRef(0);
  const lastCuriosityId = useRef<string | undefined>();
  const [catalogPorts, setCatalogPorts] = useState<CatalogPort[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogReleaseChecks, setCatalogReleaseChecks] = useState<Record<string, GitHubUpdateCheck>>({});
  const [catalogReleaseLoading, setCatalogReleaseLoading] = useState<string | null>(null);
  const [downloadingCatalogAsset, setDownloadingCatalogAsset] = useState<string | null>(null);
  const [catalogDownloadMessages, setCatalogDownloadMessages] = useState<Record<string, string>>({});
  const [catalogDownloaded, setCatalogDownloaded] = useState<Record<string, boolean>>({});
  const [catalogDownloadedPaths, setCatalogDownloadedPaths] = useState<Record<string, string>>({});
  const [catalogDownloadedVersions, setCatalogDownloadedVersions] = useState<Record<string, string>>({});
  const [extractingCatalogId, setExtractingCatalogId] = useState<string | null>(null);
  const [downloadScans, setDownloadScans] = useState<Record<string, DownloadScan>>({});
  const downloadScanRuns = useRef<Record<string, number>>({});
  const [coverErrors, setCoverErrors] = useState<Record<string, boolean>>({});
  const [favoriteGameIds, setFavoriteGameIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('portstation_favorites');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [recentPlayedMap, setRecentPlayedMap] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem('portstation_recent_played');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [libraryQuickFilter, setLibraryQuickFilter] = useState<LibraryQuickFilter>('all');
  const [librarySort, setLibrarySort] = useState<LibrarySortOption>(() => {
    try {
      const saved = localStorage.getItem('portstation_library_sort') as LibrarySortOption;
      if (['alpha-asc', 'alpha-desc', 'recent', 'year-desc', 'platform'].includes(saved)) return saved;
    } catch {}
    return 'alpha-asc';
  });
  const [gameLaunchOptions, setGameLaunchOptions] = useState<Record<string, GameLaunchOptions>>(() => {
    try {
      const saved = localStorage.getItem('portstation_launch_options');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [collections, setCollections] = useState<UserCollection[]>(() => {
    try {
      const saved = localStorage.getItem('portstation_collections');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [showExploreFilters, setShowExploreFilters] = useState(false);
  const [showInterfaceMenu, setShowInterfaceMenu] = useState<boolean>(false);
  const [showNewCollectionForm, setShowNewCollectionForm] = useState<boolean>(false);
  const [newCollectionName, setNewCollectionName] = useState<string>('');
  const [newCollectionEmoji, setNewCollectionEmoji] = useState<string>('🎮');
  const [openCollectionPickerFor, setOpenCollectionPickerFor] = useState<string | null>(null);
  const [manualLinkProjectId, setManualLinkProjectId] = useState<string>('');
  const [linkingManualProject, setLinkingManualProject] = useState<boolean>(false);
  const [hiddenExecutables, setHiddenExecutables] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('portstation_hidden_executables');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const interfaceMenuRef = useRef<HTMLDivElement>(null);
  const backupImportRef = useRef<HTMLInputElement>(null);
  const [catalogSort, setCatalogSort] = useState<CatalogSortOption>(() => {
    try {
      const saved = localStorage.getItem('portstation_catalog_sort') as CatalogSortOption;
      if (['default', 'alpha-asc', 'alpha-desc', 'year-desc', 'year-asc', 'platform', 'installed-first'].includes(saved)) {
        return saved;
      }
    } catch {}
    return 'alpha-asc';
  });
  const [catalogPlatformFilter, setCatalogPlatformFilter] = useState<string>('all');
  const [catalogTargetFilter, setCatalogTargetFilter] = useState<CatalogTargetFilter>('all');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<CatalogStatusFilter>('all');
  const [exploreCollectionFilter, setExploreCollectionFilter] = useState<string>('all');
  const [roots, setRoots] = useState<ScanRoot[]>(() => {
    try {
      const saved = localStorage.getItem('portstation_scan_roots');
      const parsed = saved ? JSON.parse(saved) as ScanRoot[] : null;
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch { /* use the legacy/default root */ }
    return [{ id: 'default-root', path: DEFAULT_ROOT_PATH, totalFound: 0 }];
  });
  const [scanning, setScanning] = useState<boolean>(false);
  const [launchMessage, setLaunchMessage] = useState<string | null>(null);

  // Gamepad Console Navigation State
  const [isGameRunning, setIsGameRunning] = useState<boolean>(false);

  const [gameToolsOpen, setGameToolsOpen] = useState<boolean>(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const openedByShortcut = useRef(false);

  // PortCave Filter & Search
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<{
    type: 'all' | 'brand' | 'console' | 'collection';
    id: string;
    name: string;
  }>({
    type: 'all',
    id: 'all',
    name: 'Todos los Juegos'
  });
  const [expandedBrands, setExpandedBrands] = useState<Record<string, boolean>>({
    sony: true,
    nintendo: true,
    xbox: true,
    sega: true,
    pc: true
  });

  // Settings & Legal Modal State
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showLegalModal, setShowLegalModal] = useState<boolean>(false);
  const [showNews, setShowNews] = useState<boolean>(hasUnseenNews);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [newFolderDraft, setNewFolderDraft] = useState<string>('');
  const [settings, setSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('portstation_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.appRepositoryUrl || parsed.appRepositoryUrl.includes('Aldo/PortStation')) {
          parsed.appRepositoryUrl = 'https://github.com/arsdaemonia-design/PortStation';
        }
        return {
          libraryPath: DEFAULT_ROOT_PATH,
          enable3dHover: true,
          autoArtwork: true,
          hideDividersOnHover: false,
          curiosityEnabled: true,
          curiosityDurationSeconds: 40,
          curiositySize: 'medium' as 'small' | 'medium' | 'large',
          curiosityAnimationMs: 400,
          wallpaperTheme: 'treasure' as 'treasure' | 'clean',
          uiSkin: 'portcave' as UiSkin,
          uiAccent: 'crimson' as UiAccent,
          cardDensity: 'comfortable' as CardDensity,
          cinemaRowsMode: true,
          bigPictureOnStart: false,
          bigPictureStyle: 'boxes' as BigPictureStyle,
          virusTotalApiKey: '',
          virusTotalAutoScan: true,
          githubToken: '',
          appRepositoryUrl: 'https://github.com/arsdaemonia-design/PortStation',
          ...parsed
        };
      }
    } catch {
      // ignore
    }
    return {
      libraryPath: DEFAULT_ROOT_PATH,
      enable3dHover: true,
      autoArtwork: true,
      hideDividersOnHover: false,
      curiosityEnabled: true,
          curiosityDurationSeconds: 40,
      curiositySize: 'medium' as 'small' | 'medium' | 'large',
      curiosityAnimationMs: 400,
      wallpaperTheme: 'treasure' as 'treasure' | 'clean',
      uiSkin: 'portcave' as UiSkin,
      uiAccent: 'crimson' as UiAccent,
      cardDensity: 'comfortable' as CardDensity,
      cinemaRowsMode: true,
      bigPictureOnStart: false,
      bigPictureStyle: 'boxes' as BigPictureStyle,
      virusTotalApiKey: '',
      virusTotalAutoScan: true,
      githubToken: '',
      appRepositoryUrl: 'https://github.com/arsdaemonia-design/PortStation'
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem('portstation_settings', JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem('portstation_scan_roots', JSON.stringify(roots));
    } catch { /* keep the in-memory roots for this session */ }
  }, [roots]);

  useEffect(() => {
    try {
      localStorage.setItem('portstation_favorites', JSON.stringify(favoriteGameIds));
    } catch {}
  }, [favoriteGameIds]);

  useEffect(() => {
    try {
      localStorage.setItem('portstation_recent_played', JSON.stringify(recentPlayedMap));
    } catch {}
  }, [recentPlayedMap]);

  useEffect(() => {
    try {
      localStorage.setItem('portstation_library_sort', librarySort);
    } catch {}
  }, [librarySort]);

  useEffect(() => {
    try {
      localStorage.setItem('portstation_launch_options', JSON.stringify(gameLaunchOptions));
    } catch {}
  }, [gameLaunchOptions]);

  useEffect(() => {
    try {
      localStorage.setItem('portstation_collections', JSON.stringify(collections));
    } catch {}
  }, [collections]);

  useEffect(() => {
    try {
      localStorage.setItem('portstation_hidden_executables', JSON.stringify(hiddenExecutables));
    } catch {}
  }, [hiddenExecutables]);

  // Close popovers on outside click / Escape
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (showInterfaceMenu && interfaceMenuRef.current && !interfaceMenuRef.current.contains(e.target as Node)) {
        setShowInterfaceMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowInterfaceMenu(false);
        setOpenCollectionPickerFor(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showInterfaceMenu]);

  const normalizeExeKey = (p: string) => p.replace(/\\/g, '/').toLowerCase().trim();

  const isGameHidden = useCallback(
    (game: GameItem) => {
      const exeKey = game.executablePath ? normalizeExeKey(game.executablePath) : '';
      return (exeKey && hiddenExecutables.includes(exeKey)) || hiddenExecutables.includes(game.id);
    },
    [hiddenExecutables]
  );

  const visibleGames = React.useMemo(
    () => games.filter((g) => !isGameHidden(g)),
    [games, isGameHidden]
  );

  const hiddenGamesCount = React.useMemo(
    () => games.filter((g) => isGameHidden(g)).length,
    [games, isGameHidden]
  );

  const toggleHideGame = (game: GameItem, closeModalOnHide = false) => {
    const key = game.executablePath ? normalizeExeKey(game.executablePath) : game.id;
    const currentlyHidden = isGameHidden(game);
    setHiddenExecutables((prev) => {
      if (currentlyHidden) {
        const next = prev.filter((item) => item !== key && item !== game.id);
        return next;
      }
      return prev.includes(key) ? prev : [...prev, key];
    });
    if (currentlyHidden) {
      setLaunchMessage(`"${game.title}" restaurado a la biblioteca.`);
    } else {
      if (closeModalOnHide) setSelectedGameForModal(null);
      setLaunchMessage(`"${game.title}" ocultado. Puedes restaurarlo en "Ocultos" o en Configuración.`);
    }
    setTimeout(() => setLaunchMessage(null), 4000);
  };

  useEffect(() => {
    if (libraryQuickFilter === 'hidden' && hiddenGamesCount === 0) {
      setLibraryQuickFilter('all');
    }
  }, [libraryQuickFilter, hiddenGamesCount]);

  const ensureCatalogLoadedSilently = async () => {
    if (catalogPorts.length > 0 || catalogLoading || !isTauri) return;
    try {
      const ports = await invoke<CatalogPort[]>('list_catalog_ports');
      setCatalogPorts(ports);
    } catch {}
  };

  const getCollectionKeysForGame = useCallback(
    (gameId: string): string[] => {
      const keys = new Set<string>([gameId]);
      for (const p of catalogPorts) {
        if (p.id === gameId || p.gameId === gameId || p.mergeGroupId === gameId) {
          keys.add(p.id);
          if (p.gameId) keys.add(p.gameId);
          if (p.mergeGroupId) keys.add(p.mergeGroupId);
        }
      }
      return Array.from(keys);
    },
    [catalogPorts]
  );

  const getSupportedPlatformsForGame = useCallback(
    (gameId: string): string[] | undefined => {
      const match = catalogPorts.find((p) => p.id === gameId || p.gameId === gameId || p.mergeGroupId === gameId);
      return match?.supportedPlatforms;
    },
    [catalogPorts]
  );

  const toggleFavoriteGame = (gameId: string) => {
    setFavoriteGameIds((prev) =>
      prev.includes(gameId) ? prev.filter((id) => id !== gameId) : [...prev, gameId]
    );
  };

  const handleCreateCollection = () => {
    const name = newCollectionName.trim();
    if (!name) return;
    const id = `col-${Date.now()}`;
    setCollections((prev) => [...prev, { id, name, emoji: newCollectionEmoji || '🎮', gameIds: [] }]);
    setNewCollectionName('');
    setNewCollectionEmoji('🎮');
    setShowNewCollectionForm(false);
  };

  const handleDeleteCollection = (colId: string) => {
    setCollections((prev) => prev.filter((c) => c.id !== colId));
    if (exploreCollectionFilter === colId) {
      setExploreCollectionFilter('all');
    }
  };

  const handleToggleGameInCollection = (colId: string, itemId: string) => {
    setCollections((prev) =>
      prev.map((c) => {
        if (c.id !== colId) return c;
        const exists = c.gameIds.includes(itemId);
        return {
          ...c,
          gameIds: exists ? c.gameIds.filter((id) => id !== itemId) : [...c.gameIds, itemId],
        };
      })
    );
  };

  const handleManualLinkToProject = async (game: GameItem, targetProjectId: string) => {
    if (!targetProjectId) return;
    let pool = catalogPorts;
    if (pool.length === 0) {
      try {
        pool = await invoke<CatalogPort[]>('list_catalog_ports');
        setCatalogPorts(pool);
      } catch {}
    }
    const target = pool.find((p) => p.id === targetProjectId);
    if (!target) {
      alert('No se encontró esa ficha en el catálogo.');
      return;
    }
    setLinkingManualProject(true);
    try {
      await invoke('link_installation_to_project', {
        executablePath: game.executablePath,
        projectId: target.id,
        gameId: target.gameId || target.id,
        version: game.version || null,
      });
      await handleScanReal();
      setManualLinkProjectId('');
      setSelectedGameForModal(null);
      setLaunchMessage(`Vinculado "${game.title}" a "${target.title}" (.portstation-links.json).`);
      setTimeout(() => setLaunchMessage(null), 4500);
    } catch (err) {
      alert(`No se pudo vincular manualmente: ${err}`);
    } finally {
      setLinkingManualProject(false);
    }
  };

  const updateLaunchOptionsForGame = (gameId: string, patch: Partial<GameLaunchOptions>) => {
    setGameLaunchOptions((prev) => {
      const current = prev[gameId] || { args: '', useWine: false, wineBinary: '' };
      return { ...prev, [gameId]: { ...current, ...patch } };
    });
  };

  // Modal Game Selection
  const [selectedGameForModal, setSelectedGameForModal] = useState<GameItem | null>(null);
  const [selectedCatalogPort, setSelectedCatalogPort] = useState<CatalogPort | null>(null);

  // Reset modal-scoped popovers & selection drafts when switching/closing modals
  useEffect(() => {
    setOpenCollectionPickerFor(null);
    setManualLinkProjectId('');
  }, [selectedGameForModal?.id, selectedCatalogPort?.id]);
  const [showIncompatibleReleases, setShowIncompatibleReleases] = useState(false);
  const [showOtherCatalogAssets, setShowOtherCatalogAssets] = useState<Record<string, boolean>>({});
  const [activeModalTab, setActiveModalTab] = useState<'original' | 'port'>('original');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [updateCheck, setUpdateCheck] = useState<{ projectId: string; checkedAt: number; result: GitHubUpdateCheck } | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [installedVersionDraft, setInstalledVersionDraft] = useState('');
  const [showReleaseHistory, setShowReleaseHistory] = useState(false);
  const [repoReleaseSummaries, setRepoReleaseSummaries] = useState<Record<string, CachedRepoReleaseSummary>>({});
  const autoVersionScanKey = useRef('');
  const autoVersionScanGeneration = useRef(0);

  // Multiplatform & Security State
  const [platformInfo, setPlatformInfo] = useState<PlatformInfo>({ os: 'windows', arch: 'x64' });
  const [exeHashes, setExeHashes] = useState<Record<string, string>>({});
  const [vtReports, setVtReports] = useState<Record<string, VirusTotalReport>>({});
  const [vtLoading, setVtLoading] = useState<boolean>(false);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [batchCheckingUpdates, setBatchCheckingUpdates] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; currentTitle?: string } | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('library');
  const [stationVersion, setStationVersion] = useState(0);
  const [padplusStatus, setPadplusStatus] = useState<{ supported: boolean; path: string | null; running: boolean; autoStart: boolean } | null>(null);
  const [padplusError, setPadplusError] = useState<string | null>(null);
  const [bigPicture, setBigPicture] = useState<boolean>(() => settings.bigPictureOnStart === true);
  // Big Picture covers the window, so the news wait until the user leaves it.
  const newsOpen = showNews && !bigPicture;
  const closeNews = () => {
    markNewsSeen();
    setShowNews(false);
  };
  const bigPictureRef = useRef<BigPictureHandle>(null);
  const wasBigPicture = useRef(false);
  useEffect(() => {
    document.documentElement.classList.toggle('big-picture-on', bigPicture);
    if (isTauri && bigPicture !== wasBigPicture.current) {
      invoke('set_window_fullscreen', { enabled: bigPicture }).catch(console.error);
    }
    if (bigPicture !== wasBigPicture.current) androidBridge()?.setImmersive?.(bigPicture);
    wasBigPicture.current = bigPicture;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F11') return;
      event.preventDefault();
      setBigPicture(!bigPicture);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bigPicture, isTauri]);
  // Settings apply as they change; closing only rescans when the folders did.
  const rootsOnOpen = useRef('');
  useEffect(() => {
    if (showSettingsModal) rootsOnOpen.current = roots.map((root) => root.path).join('|');
    if (isTauri && showSettingsModal) {
      invoke<{ supported: boolean; path: string | null; running: boolean; autoStart: boolean }>('get_padplus_status')
        .then(setPadplusStatus)
        .catch(() => {});
    }
  }, [showSettingsModal, isTauri]);

  useEffect(() => {
    if (!isTauri) return;
    invoke<{ supported: boolean; path: string | null; running: boolean; autoStart: boolean }>('get_padplus_status')
      .then(setPadplusStatus)
      .catch(() => {});
  }, [isTauri]);

  const handlePickPadPlusExe = async (andOpen = false) => {
    if (!isTauri) return;
    setPadplusError(null);
    try {
      const picked = await invoke<string | null>('pick_executable', {
        defaultPath: padplusStatus?.path || null,
      });
      if (!picked) return;
      const updated = await invoke<{ supported: boolean; path: string | null; running: boolean; autoStart: boolean }>(
        'set_padplus_path',
        { path: picked }
      );
      setPadplusStatus(updated);
      if (andOpen) {
        const opened = await invoke<{ supported: boolean; path: string | null; running: boolean; autoStart: boolean }>('open_padplus');
        setPadplusStatus(opened);
        setLaunchMessage('PAD+ iniciado.');
        setTimeout(() => setLaunchMessage(null), 3500);
      }
    } catch (err) {
      setPadplusError(String(err));
      setLaunchMessage(`PAD+: ${err}`);
      setTimeout(() => setLaunchMessage(null), 4500);
    }
  };

  const handleOpenOrPickPadPlus = async () => {
    if (!isTauri) return;
    setPadplusError(null);
    if (!padplusStatus?.path) {
      await handlePickPadPlusExe(true);
      return;
    }
    try {
      const opened = await invoke<{ supported: boolean; path: string | null; running: boolean; autoStart: boolean }>('open_padplus');
      setPadplusStatus(opened);
      setLaunchMessage(opened.running ? 'PAD+ ya está abierto.' : 'PAD+ iniciado.');
      setTimeout(() => setLaunchMessage(null), 3500);
    } catch (err) {
      setPadplusError(String(err));
      setLaunchMessage(`PAD+: ${err}`);
      setTimeout(() => setLaunchMessage(null), 4500);
    }
  };

  const handleTogglePadPlusAutoStart = async (enabled: boolean) => {
    if (!isTauri) return;
    setPadplusError(null);
    try {
      const updated = await invoke<{ supported: boolean; path: string | null; running: boolean; autoStart: boolean }>(
        'set_padplus_auto_start',
        { enabled }
      );
      setPadplusStatus(updated);
    } catch (err) {
      setPadplusError(String(err));
    }
  };
  const [batchHealthReport, setBatchHealthReport] = useState<BatchHealthReport | null>(null);
  const [showOtherPlatformAssets, setShowOtherPlatformAssets] = useState<boolean>(false);
  const [showAuxiliaryAssets, setShowAuxiliaryAssets] = useState<boolean>(false);

  // PortStation Launcher Updates State (Multiplatform Git Update Scan)
  const [appUpdateResult, setAppUpdateResult] = useState<AppUpdateCheckResult | null>(null);
  const [checkingAppUpdate, setCheckingAppUpdate] = useState<boolean>(false);
  const [installingAppUpdate, setInstallingAppUpdate] = useState<boolean>(false);
  const [appUpdateError, setAppUpdateError] = useState<string | null>(null);
  const [selectedPlatformTab, setSelectedPlatformTab] = useState<'windows' | 'linux' | 'android' | 'macos'>('windows');
  const [showAppChangelog, setShowAppChangelog] = useState<boolean>(false);

  // Remote Port Catalog Synchronization State
  const [catalogInfo, setCatalogInfo] = useState<CatalogInfo | null>(null);
  const [catalogSyncing, setCatalogSyncing] = useState<boolean>(false);
  const [catalogSyncResult, setCatalogSyncResult] = useState<CatalogSyncResult | null>(null);
  const [catalogSyncError, setCatalogSyncError] = useState<string | null>(null);

  useEffect(() => {
    const summaries: Record<string, CachedRepoReleaseSummary> = {};
    for (const game of games) {
      try {
        const cached = localStorage.getItem(`portstation_repo_release_summary_${game.id}`);
        if (cached) summaries[game.id] = JSON.parse(cached) as CachedRepoReleaseSummary;
      } catch {
        // Ignore invalid local cache entries.
      }
    }
    setRepoReleaseSummaries(summaries);
  }, [games]);

  useAutoCovers(games, setGames, isTauri && settings.autoArtwork !== false, settings.githubToken?.trim() || null);

  useEffect(() => {
    document.documentElement.classList.toggle('no-media-3d', settings.enable3dHover === false);
  }, [settings.enable3dHover]);

  // Artwork Manager Dedicated Modal
  const [artworkModalGame, setArtworkModalGame] = useState<GameItem | null>(null);
  // Edit Game Metadata Modal
  const [editingGame, setEditingGame] = useState<GameItem | null>(null);

  const toggleBrandExpand = (brandId: string) => {
    setExpandedBrands((prev) => ({
      ...prev,
      [brandId]: !prev[brandId]
    }));
  };

  const showRandomCuriosity = () => {
    const next = getRandomCuriosity(lastCuriosityId.current);
    lastCuriosityId.current = next.id;
    setActiveCuriosity(next);
    setCuriosityToast(null);
  };

  const showAnotherAutoCuriosity = () => {
    const next = getRandomCuriosity(lastCuriosityId.current);
    lastCuriosityId.current = next.id;
    setCuriosityToast(next);
  };

  const triggerAutoCuriosity = () => {
    if (settings.curiosityEnabled === false) return;
    const next = getRandomCuriosity(lastCuriosityId.current);
    lastCuriosityId.current = next.id;
    setCuriosityToast(next);
    playCuriosityChime();
  };

  const countCardHover = () => {
    if (activeCuriosity || curiosityToast) return;
    curiosityHoverCount.current += 1;
    if (curiosityHoverCount.current % 10 === 0) triggerAutoCuriosity();
  };

  const openGameDetails = (game: GameItem) => {
    setSelectedGameForModal(game);
    setActiveModalTab('original');
    curiosityOpenCount.current += 1;
    if (curiosityOpenCount.current % 6 === 0) {
      triggerAutoCuriosity();
    }
  };

  // Handle ESC key to close modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeCuriosity) {
          setActiveCuriosity(null);
        } else if (curiosityToast) {
          setCuriosityToast(null);
        } else if (newsOpen) {
          closeNews();
        } else if (editingGame) {
          setEditingGame(null);
        } else if (artworkModalGame) {
          setArtworkModalGame(null);
        } else if (showLegalModal) {
          setShowLegalModal(false);
        } else if (showSettingsModal) {
          setShowSettingsModal(false);
        } else if (selectedCatalogPort) {
          setSelectedCatalogPort(null);
        } else if (selectedGameForModal) {
          setSelectedGameForModal(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedGameForModal, selectedCatalogPort, showSettingsModal, showLegalModal, newsOpen, artworkModalGame, editingGame, activeCuriosity, curiosityToast]);

  // Automatically scan on load to guarantee freshest seed metadata
  useEffect(() => {
    handleScanReal();
  }, []);

  const getAndroidBridge = () => {
    if (typeof window === 'undefined') return undefined;
    return (
      window as unknown as {
        PortStationAndroid?: {
          downloadFile?: (url: string, fileName: string) => string;
          openExternalUrl?: (url: string) => boolean;
          openDownloads?: () => boolean;
          getInstalledPackages?: () => string;
          launchPackage?: (packageName: string) => boolean;
        };
      }
    ).PortStationAndroid;
  };

  // Whoever already uses Wine in some game keeps seeing the programs of Windows.
  const showsWindowsPrograms: boolean =
    settings.windowsPrograms ?? Object.values(gameLaunchOptions).some((options) => options.useWine);

  const handleScanReal = async (
    _targetPath?: string,
    rootsOverride?: ScanRoot[],
    windowsPrograms: boolean = showsWindowsPrograms,
  ) => {
    const rootsToScan = rootsOverride?.length ? rootsOverride : roots;
    setScanning(true);
    setLaunchMessage(null);

    try {
      let detectedGames: GameItem[];
      const foundByRoot = new Map<string, number>();
      const scanErrors: string[] = [];
      if (isTauri) {
        const uniqueGames = new Map<string, GameItem>();
        const androidBridge = getAndroidBridge();
        let androidPackages: string[] | null = null;
        if (androidBridge?.getInstalledPackages) {
          try {
            const rawPkgs = androidBridge.getInstalledPackages() || '';
            androidPackages = rawPkgs
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean);
          } catch {
            androidPackages = null;
          }
        }
        for (const root of rootsToScan) {
          try {
            const found = await invoke<GameItem[]>('scan_and_match', {
              rootPath: root.path,
              androidPackages,
              windowsPrograms,
            });
            foundByRoot.set(root.id, found.length);
            for (const game of found) {
              const previous = uniqueGames.get(game.id);
              if (!previous || (previous.status === 'UNKNOWN' && game.status !== 'UNKNOWN')) {
                uniqueGames.set(game.id, game);
              }
            }
          } catch (error) {
            console.warn(`No se pudo escanear ${root.path}:`, error);
            scanErrors.push(root.path);
          }
        }
        detectedGames = [...uniqueGames.values()];
        const onlyDefaultRoot = rootsToScan.every((root) => root.path === DEFAULT_ROOT_PATH);
        if (onlyDefaultRoot) scanErrors.length = 0;
        if (!detectedGames.length && scanErrors.length) {
          throw new Error(`No se pudieron escanear las carpetas: ${scanErrors.join(', ')}`);
        }
      } else {
        detectedGames = MOCK_GAMES;
        rootsToScan.forEach((root) => foundByRoot.set(root.id, MOCK_GAMES.length));
      }

      // Merge saved custom artwork overrides
      try {
        const customArtStr = localStorage.getItem('portstation_custom_artwork');
        if (customArtStr) {
          const customArt = JSON.parse(customArtStr);
          detectedGames = detectedGames.map((g) => {
            if (customArt[g.id]) {
              return {
                ...g,
                boxArtUrl: customArt[g.id].boxArtUrl ?? g.boxArtUrl,
                discArtUrl: customArt[g.id].discArtUrl ?? g.discArtUrl,
                cartridgeArtUrl: customArt[g.id].cartridgeArtUrl ?? g.cartridgeArtUrl,
                portArtUrl: customArt[g.id].portArtUrl ?? g.portArtUrl,
              };
            }
            return g;
          });
        }
      } catch (e) {
        console.warn('Error applying custom artwork:', e);
      }

      // Merge saved custom metadata overrides
      try {
        const customMetaStr = localStorage.getItem('portstation_custom_metadata');
        if (customMetaStr) {
          const customMeta = JSON.parse(customMetaStr);
          detectedGames = detectedGames.map((g) => {
            if (customMeta[g.id]) {
              return {
                ...g,
                ...pickEditableMetadata(customMeta[g.id]),
              };
            }
            return g;
          });
        }
      } catch (e) {
        console.warn('Error applying custom metadata:', e);
      }

      // Add only missing box art to the user's locally marked abandonware games.
      try {
        let customArt: Record<string, Record<string, string | undefined>> = {};
        try {
          customArt = JSON.parse(localStorage.getItem('portstation_custom_artwork') || '{}');
        } catch { /* malformed old artwork overrides are ignored */ }
        let addedCover = false;

        detectedGames = detectedGames.map((game) => {
          const cover = ABANDONWARE_COVERS[game.id];
          if (!cover || game.boxArtUrl || customArt[game.id]?.boxArtUrl) return game;
          customArt[game.id] = { ...(customArt[game.id] || {}), boxArtUrl: cover };
          addedCover = true;
          return { ...game, boxArtUrl: cover };
        });

        if (addedCover) {
          localStorage.setItem('portstation_custom_artwork', JSON.stringify(customArt));
        }
      } catch (e) {
        console.warn('Error applying abandonware cover art:', e);
      }

      setGames(detectedGames);
      setRoots((prev) =>
        prev.map((r) => foundByRoot.has(r.id)
          ? { ...r, lastScanned: new Date().toLocaleTimeString(), totalFound: foundByRoot.get(r.id) || 0 }
          : r)
      );
      if (scanErrors.length) {
        setLaunchMessage(`No se pudieron leer ${scanErrors.length} carpeta(s). Las demás sí se escanearon.`);
      }

      if (selectedGameForModal) {
        const updated = detectedGames.find((g) => g.id === selectedGameForModal.id);
        if (updated) setSelectedGameForModal(updated);
      }
    } catch (err) {
      console.warn('Scan notice:', err);
      if (!isTauri) setGames(MOCK_GAMES);
      setLaunchMessage('No se pudieron escanear las carpetas configuradas. Revisa las rutas en Configuración.');
    } finally {
      setScanning(false);
    }
  };

  const handleAddManualFolder = async (rawPath: string) => {
    const trimmed = rawPath.trim();
    if (!trimmed) return;
    const nextRoots = roots.some((r) => r.path.toLowerCase() === trimmed.toLowerCase())
      ? roots
      : [...roots, { id: `root-${Date.now()}`, path: trimmed, totalFound: 0 }];
    setRoots(nextRoots);
    setNewFolderDraft('');
    await handleScanReal(undefined, nextRoots);
  };

  const handleAddFolder = async () => {
    if (!isTauri) {
      alert('En modo web remoto, no hay carpetas locales. Para añadir carpetas en tu sistema de archivos de Windows se ejecuta la app de escritorio nativa.');
      return;
    }
    if (platformInfo.os === 'android') {
      setShowSettingsModal(true);
      setLaunchMessage('En Android puedes escribir o editar la ruta manualmente en Carpetas de la Biblioteca.');
      return;
    }
    try {
      const defaultDir = roots[0]?.path || DEFAULT_ROOT_PATH;
      const selected = await invoke<string | null>('pick_folder', {
        defaultPath: defaultDir,
      });

      if (selected) {
        const nextRoots = roots.some((r) => r.path.toLowerCase() === selected.toLowerCase())
          ? roots
          : [
              // The starting folder is only a suggestion: the first real choice replaces it.
              ...roots.filter((r) => r.path !== DEFAULT_ROOT_PATH || r.totalFound > 0),
              { id: `root-${Date.now()}`, path: selected, totalFound: 0 },
            ];
        setRoots(nextRoots);
        await handleScanReal(undefined, nextRoots);
      }
    } catch (err) {
      console.error('Error picking folder:', err);
      setShowSettingsModal(true);
      setLaunchMessage('Usa el campo de ruta manual en Configuración → Carpetas de la Biblioteca.');
    }
  };

  const handleLaunch = async (game: GameItem) => {
    try {
      setLaunchMessage(`Iniciando ${game.title}...`);
      setIsGameRunning(true);
      setRecentPlayedMap((prev) => ({ ...prev, [game.id]: Date.now() }));
      const androidBridge = getAndroidBridge();
      if (androidBridge?.launchPackage) {
        const launched = androidBridge.launchPackage(game.executablePath);
        if (launched) {
          setLaunchMessage(`¡${game.title} iniciado en Android!`);
          setTimeout(() => setIsGameRunning(false), 3000);
          setTimeout(() => setLaunchMessage(null), 4000);
          return;
        }
      }
      const opts = gameLaunchOptions[game.id];
      const parsedArgs = opts?.args ? splitCliArgs(opts.args) : [];
      if (isTauri) {
        const pid = await invoke<number>('launch_game', {
          executablePath: game.executablePath,
          workingDir: game.installPath,
          launchArgs: parsedArgs.length ? parsedArgs : null,
          useWine: opts?.useWine ?? false,
          wineBinary: opts?.wineBinary?.trim() || null,
        });
        setLaunchMessage(`¡${game.title} iniciado con éxito (PID ${pid})! El mando se ha transferido al juego.`);
      } else {
        setLaunchMessage(`[Vista Remota] Simulación de lanzamiento para "${game.title}". En tu PC local arranca el ejecutable directamente.`);
        setTimeout(() => setIsGameRunning(false), 5000);
      }
      setTimeout(() => setLaunchMessage(null), 4000);
    } catch (err) {
      // Not a system dialog: a controller could not close it.
      setLaunchMessage(`No se pudo abrir ${game.title}: ${err}`);
      setTimeout(() => setLaunchMessage(null), 9000);
      setIsGameRunning(false);
    }
  };

  const handleEmulatorStarted = (title: string) => {
    setIsGameRunning(true);
    setLaunchMessage(`${title} se está abriendo. El mando ahora lo controla ese programa.`);
    // Android does not say when the other app closes, and PortStation is paused meanwhile.
    if (platformInfo.os === 'android') setTimeout(() => setIsGameRunning(false), 3000);
    setTimeout(() => setLaunchMessage(null), 4000);
  };

  // Listen for game process termination from Tauri backend
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: (() => void) | undefined;
    let unlistenFailed: (() => void) | undefined;
    let startFailed = false;
    listen<number>('game-start-failed', () => {
      startFailed = true;
    }).then((fn) => {
      unlistenFailed = fn;
    });
    listen<{ pid: number }>('game-exited', (event) => {
      console.log('Proceso de juego finalizado:', event.payload);
      setIsGameRunning(false);
      setLaunchMessage(
        startFailed
          ? 'El programa se cerró con un error nada más abrirse. Revisa el juego, el emulador y la BIOS si la necesita.'
          : 'Juego cerrado. Control restaurado en PortStation.'
      );
      setTimeout(() => setLaunchMessage(null), startFailed ? 9000 : 3500);
      startFailed = false;
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
      if (unlistenFailed) unlistenFailed();
    };
  }, [isTauri]);

  const handleCheckGitHubUpdates = async (game: GameItem, forceRefresh = false) => {
    if (!game.repositoryUrl) return;
    if (!isTauri) {
      setLaunchMessage('La consulta de releases está disponible en la aplicación de escritorio.');
      return;
    }

    let savedVersion: string | null = null;
    try {
      savedVersion = localStorage.getItem(`portstation_installed_version_${game.id}`);
    } catch {
      // User may have disabled local storage; catalog version remains usable.
    }
    const currentVersion = savedVersion || game.version || null;
    const cacheKey = `portstation_release_check_${game.id}_${currentVersion || 'unknown'}`;
    if (!forceRefresh) {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as { checkedAt: number; result: GitHubUpdateCheck };
          if (Date.now() - parsed.checkedAt < 24 * 60 * 60 * 1000) {
            setUpdateCheck({ projectId: game.id, ...parsed });
            const summary: CachedRepoReleaseSummary = {
              latestVersion: parsed.result.latest_version || null,
              currentVersion: parsed.result.current_version || null,
              status: parsed.result.status,
              checkedAt: parsed.checkedAt,
            };
            setRepoReleaseSummaries((previous) => ({ ...previous, [game.id]: summary }));
            try {
              localStorage.setItem(`portstation_repo_release_summary_${game.id}`, JSON.stringify(summary));
            } catch {
              // Keep the summary in memory when storage is unavailable.
            }
            setInstalledVersionDraft(currentVersion || '');
            return;
          }
        }
      } catch {
        // Ignore invalid or stale cache and query GitHub.
      }
    }

    setCheckingUpdates(true);
    try {
      const result = await invoke<GitHubUpdateCheck>('check_github_updates', {
        repositoryUrl: game.repositoryUrl,
        currentVersion,
        authToken: settings.githubToken ? settings.githubToken.trim() : null,
      });
      const checkedAt = Date.now();
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ checkedAt, result }));
      } catch {
        // Keep the live result even when browser storage is unavailable.
      }
      setUpdateCheck({ projectId: game.id, checkedAt, result });
      const summary: CachedRepoReleaseSummary = {
        latestVersion: result.latest_version || null,
        currentVersion: result.current_version || null,
        status: result.status,
        checkedAt,
      };
      setRepoReleaseSummaries((previous) => ({ ...previous, [game.id]: summary }));
      try {
        localStorage.setItem(`portstation_repo_release_summary_${game.id}`, JSON.stringify(summary));
      } catch {
        // Keep the result in memory if local storage is unavailable.
      }
      setInstalledVersionDraft(currentVersion || '');
    } catch (err) {
      setLaunchMessage(`No se pudieron consultar las releases: ${err}`);
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleCheckAppUpdate = useCallback(async (manual = false) => {
    setCheckingAppUpdate(true);
    setAppUpdateError(null);
    try {
      const result = await invoke<AppUpdateCheckResult>('check_app_update', {
        repositoryUrl: settings.appRepositoryUrl || 'https://github.com/arsdaemonia-design/PortStation',
        authToken: settings.githubToken ? settings.githubToken.trim() : null,
      });
      setAppUpdateResult(result);
      if (result.platform?.os && ['windows', 'linux', 'android', 'macos'].includes(result.platform.os)) {
        setSelectedPlatformTab(result.platform.os as 'windows' | 'linux' | 'android' | 'macos');
      }
      if (manual) {
        if (result.status === 'up_to_date') {
          setLaunchMessage(`✓ PortStation está en su versión más reciente (${result.currentVersion}).`);
        } else if (result.status === 'update_available') {
          setLaunchMessage(`🚀 ¡Nueva versión ${result.latestVersion} disponible para ${result.platform.displayName}!`);
        } else if (result.status === 'no_releases') {
          setLaunchMessage('ℹ️ Aún no hay releases públicas en el repositorio configurado.');
        }
      }
    } catch (err) {
      console.error('Error al comprobar actualizaciones de PortStation:', err);
      setAppUpdateError(String(err));
    } finally {
      setCheckingAppUpdate(false);
    }
  }, [settings.appRepositoryUrl, settings.githubToken]);

  const canInstallAppUpdateInPlace = (asset: AppUpdateCheckResult['recommendedAsset']) =>
    Boolean(
      platformInfo?.os === 'windows' &&
      asset?.platform === 'windows' &&
      asset.name.toLowerCase().endsWith('.exe') &&
      asset.sha256
    );

  const handleInstallAppUpdate = async (asset: NonNullable<AppUpdateCheckResult['recommendedAsset']>) => {
    if (!asset.sha256 || installingAppUpdate) return;
    const confirmed = window.confirm(
      `PortStation descargará la actualización v${appUpdateResult?.latestVersion}, verificará su SHA-256, cerrará esta ventana, reemplazará el ejecutable y abrirá la versión nueva.\n\nLa carpeta donde está PortStation.exe debe permitir escritura. ¿Continuar?`
    );
    if (!confirmed) return;

    setInstallingAppUpdate(true);
    setAppUpdateError(null);
    try {
      await invoke('install_app_update', {
        repositoryUrl: settings.appRepositoryUrl || 'https://github.com/arsdaemonia-design/PortStation',
        downloadUrl: asset.downloadUrl,
        expectedSha256: asset.sha256,
      });
      setLaunchMessage('Actualización verificada. PortStation se cerrará, reemplazará el ejecutable y volverá a abrirse.');
    } catch (error) {
      setAppUpdateError(`No se pudo instalar automáticamente: ${error}. Puedes descargar el ZIP y actualizar manualmente.`);
      setInstallingAppUpdate(false);
    }
  };

  // Detect runtime platform and CPU architecture + a single silent update check at startup.
  // Deliberately NOT keyed on settings: typing in the repository/token fields must never
  // fire a network request per keystroke (unauthenticated GitHub quota is 60 requests/hour).
  // Later checks are explicit, via the "Escanear Actualización" button.
  const startupUpdateCheckDone = useRef(false);
  useEffect(() => {
    if (!isTauri) return;
    void handleLoadCatalogInfo();
    invoke<PlatformInfo>('get_platform_info')
      .then((info) => {
        setPlatformInfo(info);
        if (info.os && ['windows', 'linux', 'android', 'macos'].includes(info.os)) {
          setSelectedPlatformTab(info.os as 'windows' | 'linux' | 'android' | 'macos');
          setCatalogTargetFilter(info.os as CatalogTargetFilter);
        }
        if (info.os && info.os !== 'windows' && info.os !== 'android') {
          setRoots((prev) => {
            if (prev.length === 1 && prev[0].id === 'default-root' && prev[0].path === 'E:\\Games\\Ports') {
              return [{ ...prev[0], path: DEFAULT_ROOT_PATH }];
            }
            return prev;
          });
        }
        // Holding the icon of the app may have already chosen another section.
        if (info.os === 'android' && !openedByShortcut.current) {
          void handleLoadPortCatalog();
        }
      })
      .catch((err) => console.warn('No se pudo obtener información de la plataforma:', err));

    if (startupUpdateCheckDone.current) return;
    startupUpdateCheckDone.current = true;
    invoke<AppUpdateCheckResult>('check_app_update', {
      repositoryUrl: settings.appRepositoryUrl || 'https://github.com/arsdaemonia-design/PortStation',
      authToken: settings.githubToken ? settings.githubToken.trim() : null,
    })
      .then((res) => setAppUpdateResult(res))
      .catch(() => {
        // Silent: the manual button reports errors explicitly.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTauri]);

  // Compute executable SHA-256 for integrity auditing
  useEffect(() => {
    if (!selectedGameForModal || !isTauri) return;
    const gameId = selectedGameForModal.id;
    if (selectedGameForModal.executablePath && !exeHashes[gameId]) {
      invoke<string>('get_executable_sha256', { executablePath: selectedGameForModal.executablePath })
        .then((hash) => {
          setExeHashes((prev) => ({ ...prev, [gameId]: hash }));
        })
        .catch((err) => {
          console.warn(`No se pudo obtener SHA-256 para ${selectedGameForModal.title}:`, err);
          setExeHashes((prev) => ({ ...prev, [gameId]: 'ERROR' }));
        });
    }
  }, [selectedGameForModal, isTauri, exeHashes]);

  // VirusTotal scan check
  const handleCheckVirusTotal = async (sha: string, gameId: string) => {
    if (!isTauri) {
      window.open(`https://www.virustotal.com/gui/file/${sha}`, '_blank');
      return;
    }
    setVtLoading(true);
    try {
      const report = await invoke<VirusTotalReport>('check_virustotal_report', {
        sha256: sha,
        apiKey: settings.virusTotalApiKey ? settings.virusTotalApiKey.trim() : null,
      });
      setVtReports((prev) => ({ ...prev, [gameId]: report }));
    } catch (err) {
      console.error('Error al consultar VirusTotal:', err);
      setVtReports((prev) => ({
        ...prev,
        [gameId]: {
          sha256: sha,
          found: false,
          permalink: `https://www.virustotal.com/gui/file/${sha}`,
          message: String(err),
        },
      }));
    } finally {
      setVtLoading(false);
    }
  };

  const handleCopyHash = (hash: string) => {
    navigator.clipboard.writeText(hash).then(() => {
      setCopiedHash(hash);
      setTimeout(() => setCopiedHash(null), 2000);
    }).catch(() => {});
  };

  // Batch updates check for all library repositories
  const handleBatchCheckUpdates = async (scope: 'library' | 'catalog' = 'library') => {
    if (!isTauri) return;
    type RepoScanItem = {
      id: string;
      title: string;
      projectTitle: string;
      repositoryUrl: string;
      version: string | null;
      isLibrary: boolean;
    };

    let reposToScan: RepoScanItem[] = [];
    if (scope === 'catalog') {
      let pool = catalogPorts;
      if (pool.length === 0) {
        try {
          pool = await invoke<CatalogPort[]>('list_catalog_ports');
          setCatalogPorts(pool);
        } catch (err) {
          setLaunchMessage(`No se pudo cargar el catálogo para auditar: ${err}`);
          return;
        }
      }
      const seen = new Set<string>();
      const supportedHosts = [
        'https://github.com/',
        'https://gitlab.com/',
        'https://git.magicbean.dev/',
        'https://git.eden-emu.dev/',
      ];
      for (const p of pool) {
        if (!p.repositoryUrl) continue;
        const norm = p.repositoryUrl.trim().toLowerCase().replace(/\/+$/, '');
        if (!supportedHosts.some((prefix) => norm.startsWith(prefix))) continue;
        if (seen.has(norm)) continue;
        seen.add(norm);
        reposToScan.push({
          id: p.id,
          title: p.title,
          projectTitle: p.projectTitle || p.title,
          repositoryUrl: p.repositoryUrl,
          version: null,
          isLibrary: false,
        });
      }
    } else {
      reposToScan = visibleGames
        .filter((g) => Boolean(g.repositoryUrl))
        .map((g) => {
          let currentVersion: string | null = g.version || null;
          try {
            currentVersion = localStorage.getItem(`portstation_installed_version_${g.id}`) || currentVersion;
          } catch {}
          return {
            id: g.id,
            title: g.title,
            projectTitle: g.projectTitle || g.title,
            repositoryUrl: g.repositoryUrl!,
            version: currentVersion,
            isLibrary: true,
          };
        });
    }

    if (reposToScan.length === 0) {
      setLaunchMessage('No hay repositorios configurados para comprobar.');
      return;
    }

    const report: BatchHealthReport = {
      scope,
      checked: 0,
      active: 0,
      updates: 0,
      noReleases: 0,
      dead: [],
      rateLimited: false,
    };

    setBatchCheckingUpdates(true);
    setBatchHealthReport({ ...report });
    setBatchProgress({ current: 0, total: reposToScan.length });

    for (let i = 0; i < reposToScan.length; i++) {
      const item = reposToScan[i];
      setBatchProgress({
        current: i + 1,
        total: reposToScan.length,
        currentTitle: item.projectTitle,
      });

      try {
        const result = await invoke<GitHubUpdateCheck>('check_github_updates', {
          repositoryUrl: item.repositoryUrl,
          currentVersion: item.version,
          authToken: settings.githubToken ? settings.githubToken.trim() : null,
        });
        report.checked += 1;
        if (result.status === 'repo_not_found' || result.status === 'repo_unavailable_dmca') {
          report.dead.push({
            id: item.id,
            title: item.title,
            projectTitle: item.projectTitle,
            repositoryUrl: item.repositoryUrl,
            status: result.status,
          });
        } else if (result.status === 'update_available') {
          report.updates += 1;
        } else if (result.status === 'no_releases') {
          report.noReleases += 1;
        } else {
          report.active += 1;
        }

        if (item.isLibrary) {
          const checkedAt = Date.now();
          const summary: CachedRepoReleaseSummary = {
            latestVersion: result.latest_version || null,
            currentVersion: result.current_version || null,
            status: result.status,
            checkedAt,
          };
          setRepoReleaseSummaries((prev) => ({ ...prev, [item.id]: summary }));
          try {
            const cacheKey = `portstation_release_check_${item.id}_${item.version || 'unknown'}`;
            localStorage.setItem(cacheKey, JSON.stringify({ checkedAt, result }));
            localStorage.setItem(`portstation_repo_release_summary_${item.id}`, JSON.stringify(summary));
          } catch {}
        }
        setBatchHealthReport({ ...report, dead: [...report.dead] });
      } catch (err) {
        const msg = String(err || '');
        if (msg.includes('RATE_LIMITED:')) {
          report.rateLimited = true;
          setBatchHealthReport({ ...report, dead: [...report.dead] });
          break;
        }
        console.warn(`No se pudo comprobar ${item.title}:`, err);
      }

      // Small delay to respect GitHub rate limits
      await new Promise((resolve) => setTimeout(resolve, scope === 'catalog' ? 300 : 250));
    }

    setBatchCheckingUpdates(false);
    setBatchProgress(null);
  };

  useEffect(() => {
    if (!isTauri || games.length === 0) return;

    const scanKey = games
      .filter((game) => Boolean(game.repositoryUrl))
      .map((game) => `${game.id}:${game.repositoryUrl}`)
      .sort()
      .join('|');
    if (!scanKey || autoVersionScanKey.current === scanKey) return;
    autoVersionScanKey.current = scanKey;
    const generation = ++autoVersionScanGeneration.current;

    const checkInstalledPorts = async () => {
      for (const game of games) {
        if (generation !== autoVersionScanGeneration.current) return;
        if (!game.repositoryUrl) continue;

        let installedVersion: string | null = game.version || null;
        try {
          installedVersion = localStorage.getItem(`portstation_installed_version_${game.id}`) || installedVersion;
        } catch {
          // Continue with the catalog version, if one exists.
        }

        const cacheKey = `portstation_release_check_${game.id}_${installedVersion || 'unknown'}`;
        try {
          const cached = localStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached) as { checkedAt: number; result: GitHubUpdateCheck };
            if (Date.now() - parsed.checkedAt < 24 * 60 * 60 * 1000) {
              const summary: CachedRepoReleaseSummary = {
                latestVersion: parsed.result.latest_version || null,
                currentVersion: parsed.result.current_version || null,
                status: parsed.result.status,
                checkedAt: parsed.checkedAt,
              };
              setRepoReleaseSummaries((previous) => ({ ...previous, [game.id]: summary }));
              continue;
            }
          }
        } catch {
          // Invalid cache falls through to a fresh request.
        }

        try {
          const result = await invoke<GitHubUpdateCheck>('check_github_updates', {
            repositoryUrl: game.repositoryUrl,
            currentVersion: installedVersion,
            authToken: settings.githubToken ? settings.githubToken.trim() : null,
          });
          if (generation !== autoVersionScanGeneration.current) return;
          const checkedAt = Date.now();
          const summary: CachedRepoReleaseSummary = {
            latestVersion: result.latest_version || null,
            currentVersion: result.current_version || null,
            status: result.status,
            checkedAt,
          };
          setRepoReleaseSummaries((previous) => ({ ...previous, [game.id]: summary }));
          try {
            localStorage.setItem(cacheKey, JSON.stringify({ checkedAt, result }));
            localStorage.setItem(`portstation_repo_release_summary_${game.id}`, JSON.stringify(summary));
          } catch {
            // Keep the live summary in memory when storage is unavailable.
          }
        } catch (error) {
          console.warn(`No se pudo revisar la release de ${game.projectTitle}:`, error);
        }
      }
    };

    void checkInstalledPorts();
  }, [games, isTauri]);

  const handleChangeExe = async (game: GameItem) => {
    if (!isTauri) {
      alert(`[Vista Remota] Ejecutable asignado:\n${game.executablePath}\n\nEl explorador de archivos nativo de Windows se abre directamente en tu PC local.`);
      return;
    }
    try {
      const selected = await invoke<string | null>('pick_executable', {
        defaultPath: game.installPath,
      });

      if (selected) {
        const lastSep = Math.max(selected.lastIndexOf('\\'), selected.lastIndexOf('/'));
        const workingDir = lastSep >= 0 ? selected.substring(0, lastSep) : game.installPath;
        await invoke('update_game_executable', {
          id: game.id,
          executablePath: selected,
        });

        const updatedGame = { ...game, executablePath: selected, installPath: workingDir };

        setGames((prev) =>
          prev.map((g) => (g.id === game.id ? updatedGame : g))
        );

        if (selectedGameForModal?.id === game.id) {
          setSelectedGameForModal(updatedGame);
        }

        setLaunchMessage(`Ejecutable de ${game.title} actualizado`);
        setTimeout(() => setLaunchMessage(null), 3000);
      }
    } catch (err) {
      console.error('Error changing executable:', err);
      setLaunchMessage(`No se pudo guardar el ejecutable: ${err}`);
      setTimeout(() => setLaunchMessage(null), 5000);
    }
  };

  const handleOpenGameFolder = async (game: GameItem) => {
    if (!isTauri) {
      alert(`[Vista Remota] Carpeta del juego:\n${game.installPath || game.executablePath}`);
      return;
    }
    try {
      await invoke('open_game_folder', { executablePath: game.executablePath });
    } catch (err) {
      setLaunchMessage(`No se pudo abrir la carpeta: ${err}`);
      setTimeout(() => setLaunchMessage(null), 3500);
    }
  };

  const handleSaveArtwork = async (
    gameId: string,
    updated: {
      boxArtUrl?: string;
      discArtUrl?: string;
      cartridgeArtUrl?: string;
      portArtUrl?: string;
    }
  ) => {
    // 1. Update React state for games list (explicit empty strings mapped to undefined)
    setGames((prev) =>
      prev.map((g) => {
        if (g.id === gameId) {
          return {
            ...g,
            boxArtUrl: updated.boxArtUrl !== undefined ? (updated.boxArtUrl || undefined) : g.boxArtUrl,
            discArtUrl: updated.discArtUrl !== undefined ? (updated.discArtUrl || undefined) : g.discArtUrl,
            cartridgeArtUrl: updated.cartridgeArtUrl !== undefined ? (updated.cartridgeArtUrl || undefined) : g.cartridgeArtUrl,
            portArtUrl: updated.portArtUrl !== undefined ? (updated.portArtUrl || undefined) : g.portArtUrl,
          };
        }
        return g;
      })
    );

    // 2. Update selectedGameForModal if open
    if (selectedGameForModal?.id === gameId) {
      setSelectedGameForModal((prev) =>
        prev
          ? {
              ...prev,
              boxArtUrl: updated.boxArtUrl !== undefined ? (updated.boxArtUrl || undefined) : prev.boxArtUrl,
              discArtUrl: updated.discArtUrl !== undefined ? (updated.discArtUrl || undefined) : prev.discArtUrl,
              cartridgeArtUrl: updated.cartridgeArtUrl !== undefined ? (updated.cartridgeArtUrl || undefined) : prev.cartridgeArtUrl,
              portArtUrl: updated.portArtUrl !== undefined ? (updated.portArtUrl || undefined) : prev.portArtUrl,
            }
          : null
      );
    }

    // 3. Persist to localStorage (prune deleted fields to prevent resurrection on rescan)
    try {
      const customArtStr = localStorage.getItem('portstation_custom_artwork');
      const customArt = customArtStr ? JSON.parse(customArtStr) : {};
      const gameArt = { ...(customArt[gameId] || {}) };
      if (updated.boxArtUrl !== undefined) {
        if (updated.boxArtUrl) gameArt.boxArtUrl = updated.boxArtUrl;
        else delete gameArt.boxArtUrl;
      }
      if (updated.discArtUrl !== undefined) {
        if (updated.discArtUrl) gameArt.discArtUrl = updated.discArtUrl;
        else delete gameArt.discArtUrl;
      }
      if (updated.cartridgeArtUrl !== undefined) {
        if (updated.cartridgeArtUrl) gameArt.cartridgeArtUrl = updated.cartridgeArtUrl;
        else delete gameArt.cartridgeArtUrl;
      }
      if (updated.portArtUrl !== undefined) {
        if (updated.portArtUrl) gameArt.portArtUrl = updated.portArtUrl;
        else delete gameArt.portArtUrl;
      }
      customArt[gameId] = gameArt;
      localStorage.setItem('portstation_custom_artwork', JSON.stringify(customArt));
    } catch (err) {
      console.warn('Failed to save custom artwork to localStorage:', err);
    }

    // 4. Persist to ports_db.json via Tauri command (preserve empty string so Rust sets Value::Null)
    if (isTauri) {
      try {
        const discOrCart = updated.discArtUrl !== undefined ? updated.discArtUrl : updated.cartridgeArtUrl;
        await invoke('update_game_artwork', {
          gameId,
          boxArtUrl: updated.boxArtUrl,
          discArtUrl: discOrCart,
          portArtUrl: updated.portArtUrl,
        });
      } catch (err) {
        console.warn('Failed to persist artwork in ports_db.json via Tauri:', err);
      }
    }
  };

  const getVirusTotalUrlSearch = (targetUrl: string): string => {
    if (!targetUrl) return 'https://www.virustotal.com/gui/home/url';
    try {
      // VirusTotal URL format: https://www.virustotal.com/gui/url/[URL_ID]
      // where URL_ID is URL-safe Base64 without '=' padding (RFC 4648 §3.2)
      const base64 = btoa(unescape(encodeURIComponent(targetUrl)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      return `https://www.virustotal.com/gui/url/${base64}`;
    } catch {
      return 'https://www.virustotal.com/gui/home/url';
    }
  };

  const handleOpenBrowser = async (url?: string | null) => {
    if (!url) return;
    if (!isHttpsUrl(url)) {
      setLaunchMessage('Enlace bloqueado: solo se abren direcciones HTTPS.');
      setTimeout(() => setLaunchMessage(null), 4000);
      return;
    }
    const androidBridge = getAndroidBridge();
    if (androidBridge) {
      const cleanUrl = url.split('?')[0].toLowerCase();
      if (
        androidBridge.downloadFile &&
        isTrustedPackageUrl(url) &&
        (cleanUrl.endsWith('.apk') || cleanUrl.endsWith('.zip') || cleanUrl.endsWith('.7z') || cleanUrl.endsWith('.tar.gz'))
      ) {
        const fileName = url.split('/').pop()?.split('?')[0] || 'portstation-package.apk';
        const status = androidBridge.downloadFile(url, fileName);
        if (!status.startsWith('ERROR:')) {
          setLaunchMessage(`Descargando ${fileName} en la barra de notificaciones de Android...`);
          setTimeout(() => setLaunchMessage(null), 4500);
          return;
        }
      }
      if (androidBridge.openExternalUrl && androidBridge.openExternalUrl(url)) {
        return;
      }
    }
    try {
      if (isTauri) {
        await invoke('open_browser', { url });
      } else {
        window.open(url, '_blank');
      }
    } catch {
      window.open(url, '_blank');
    }
  };

  const handleOpenCatalogPortModal = (entry: CatalogPort) => {
    // Open the repository that has a build for this device, not just the newest one.
    const best = entry.projectOptions?.length ? sortOptionsForDevice(entry.projectOptions)[0] : null;
    const port = best ? { ...entry, ...best, projectOptions: entry.projectOptions, mergeGroupId: entry.mergeGroupId } : entry;
    setShowIncompatibleReleases(false);
    setSelectedCatalogPort(port);
    if (!catalogReleaseChecks[port.id] && port.repositoryUrl) {
      void handleLoadCatalogReleases(port);
    }
    // Also fetch release metadata for sibling variants silently so multi-repo lists auto-sort by freshness
    if (isTauri && port.projectOptions && port.projectOptions.length > 1) {
      port.projectOptions.forEach((opt) => {
        if (opt.id !== port.id && opt.repositoryUrl && !catalogReleaseChecks[opt.id]) {
          void invoke<GitHubUpdateCheck>('check_github_updates', {
            repositoryUrl: opt.repositoryUrl,
            currentVersion: null,
            authToken: settings.githubToken ? settings.githubToken.trim() : null,
          })
            .then((res) => {
              setCatalogReleaseChecks((prev) => (prev[opt.id] ? prev : { ...prev, [opt.id]: res }));
            })
            .catch(() => {});
        }
      });
    }
  };

  const handleSelectCatalogProject = (projectId: string) => {
    const current = selectedCatalogPort;
    if (!current?.projectOptions) return;
    const option = current.projectOptions.find((item) => item.id === projectId);
    if (!option) return;
    const selected = { ...current, ...option, projectOptions: current.projectOptions, mergeGroupId: current.mergeGroupId };
    setShowIncompatibleReleases(false);
    setSelectedCatalogPort(selected);
    if (!catalogReleaseChecks[option.id] && option.repositoryUrl) {
      void handleLoadCatalogReleases(selected);
    }
  };

  const handleLoadCatalogInfo = useCallback(async () => {
    if (!isTauri) return;
    try {
      const info = await invoke<CatalogInfo>('get_catalog_info');
      setCatalogInfo(info);
    } catch {
      // Ignore if unavailable
    }
  }, [isTauri]);

  const handleSyncCatalog = async () => {
    if (!isTauri || catalogSyncing) return;
    setCatalogSyncing(true);
    setCatalogSyncError(null);
    try {
      const result = await invoke<CatalogSyncResult>('sync_remote_catalog', {
        repositoryUrl: settings.appRepositoryUrl || null,
        branch: 'main',
        authToken: settings.githubToken ? settings.githubToken.trim() : null,
      });
      setCatalogSyncResult(result);
      void handleLoadCatalogInfo();
      const refreshedPorts = await invoke<CatalogPort[]>('list_catalog_ports');
      setCatalogPorts(refreshedPorts);
    } catch (err) {
      setCatalogSyncError(String(err));
    } finally {
      setCatalogSyncing(false);
    }
  };

  const handleLoadPortCatalog = async () => {
    setActiveView('explore');
    void handleLoadCatalogInfo();
    if (catalogPorts.length > 0 || catalogLoading) return;
    if (!isTauri) {
      setCatalogError('El catálogo de ports requiere la aplicación de escritorio.');
      return;
    }
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const ports = await invoke<CatalogPort[]>('list_catalog_ports');
      setCatalogPorts(ports);
    } catch (error) {
      setCatalogError(`No se pudo cargar el catálogo: ${error}`);
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleLoadCatalogReleases = async (port: CatalogPort) => {
    if (!port.repositoryUrl || catalogReleaseLoading) return;
    setCatalogReleaseLoading(port.id);
    setCatalogDownloadMessages((previous) => ({ ...previous, [port.id]: '' }));
    try {
      const result = await invoke<GitHubUpdateCheck>('check_github_updates', {
        repositoryUrl: port.repositoryUrl,
        currentVersion: null,
        authToken: settings.githubToken ? settings.githubToken.trim() : null,
      });
      setCatalogReleaseChecks((previous) => ({ ...previous, [port.id]: result }));
    } catch (error) {
      setCatalogDownloadMessages((previous) => ({ ...previous, [port.id]: `No se pudieron cargar las releases: ${error}` }));
    } finally {
      setCatalogReleaseLoading(null);
    }
  };

  /**
   * Checks a downloaded package in VirusTotal and uploads it when it is still unknown.
   * Runs in the background; the extraction step reads the result.
   */
  const scanDownloadedPackage = async (portId: string, filePath: string, sha256: string) => {
    const apiKey = settings.virusTotalApiKey?.trim();
    const run = (downloadScanRuns.current[portId] || 0) + 1;
    downloadScanRuns.current[portId] = run;
    const permalink = `https://www.virustotal.com/gui/file/${sha256}`;
    // A newer download of the same port makes this run obsolete.
    const update = (scan: Omit<DownloadScan, 'filePath' | 'permalink'>) => {
      if (downloadScanRuns.current[portId] !== run) return false;
      setDownloadScans((previous) => ({ ...previous, [portId]: { ...scan, filePath, permalink } }));
      return true;
    };
    const finish = (positives: number, total: number) =>
      update({ state: positives > 0 ? 'flagged' : 'clean', positives, total });
    const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

    if (!apiKey) {
      update({ state: 'unavailable', detail: 'añade tu clave gratuita en Configuración → Seguridad & API.' });
      return;
    }
    if (!settings.virusTotalAutoScan) {
      update({ state: 'unavailable', detail: 'el análisis automático está desactivado.' });
      return;
    }
    try {
      update({ state: 'checking' });
      const report = await invoke<VirusTotalReport>('check_virustotal_report', { sha256, apiKey });
      if (report.found) {
        finish(report.positives ?? 0, report.total ?? 0);
        return;
      }
      if (!update({ state: 'uploading' })) return;
      const analysisId = await invoke<string>('submit_download_to_virustotal', { filePath, apiKey });
      if (!update({ state: 'analyzing' })) return;
      // The free API allows 4 requests per minute.
      const deadline = Date.now() + 15 * 60 * 1000;
      while (Date.now() < deadline) {
        await wait(25);
        if (downloadScanRuns.current[portId] !== run) return;
        try {
          const analysis = await invoke<VirusTotalAnalysis>('check_virustotal_analysis', { analysisId, apiKey });
          if (analysis.status !== 'completed') continue;
          if (analysis.total > 0) finish(analysis.positives, analysis.total);
          else update({ state: 'unavailable', detail: 'el análisis terminó sin resultados de los motores.' });
          return;
        } catch (error) {
          if (!String(error).includes('VT_RATE_LIMITED')) throw error;
          await wait(35);
        }
      }
      update({ state: 'unavailable', detail: 'el análisis sigue en cola. Ábrelo en la web más tarde.' });
    } catch (error) {
      update({ state: 'unavailable', detail: String(error).replace(/^VT_[A-Z_]+:\s*/, '') });
    }
  };

  /** Android downloads happen outside the app, so only the published hash can be checked. */
  const confirmKnownHash = async (asset: GitHubReleaseAsset): Promise<boolean> => {
    const sha256 = asset.digest?.replace(/^sha256:/, '');
    const apiKey = settings.virusTotalApiKey?.trim();
    if (!sha256 || !apiKey || !settings.virusTotalAutoScan) return true;
    try {
      const report = await invoke<VirusTotalReport>('check_virustotal_report', { sha256, apiKey });
      if (!report.found || !report.positives) return true;
      return window.confirm(
        `${report.positives}/${report.total} motores de VirusTotal marcaron ${asset.name}.\n\n¿Descargarlo de todos modos?`
      );
    } catch {
      return true;
    }
  };

  const handleDownloadCatalogZip = async (port: CatalogPort, asset: GitHubReleaseAsset, releaseTag?: string) => {
    const downloadKey = `${port.id}:${asset.name}`;
    if (downloadingCatalogAsset) return;
    setDownloadingCatalogAsset(downloadKey);
    setCatalogDownloadMessages((previous) => ({ ...previous, [port.id]: '' }));
    try {
      const downloadUrl = asset.download_url || (asset as any).browser_download_url || '';
      if (platformInfo.os === 'android') {
        await invoke('validate_catalog_asset_download', {
          projectId: port.id,
          assetDownloadUrl: downloadUrl,
          assetName: asset.name,
        });
        if (!(await confirmKnownHash(asset))) return;
        const androidBridge = getAndroidBridge();
        if (androidBridge?.downloadFile) {
          const status = androidBridge.downloadFile(downloadUrl, asset.name);
          if (status.startsWith('ERROR:')) {
            throw new Error(status.replace(/^ERROR:/, ''));
          }
          setCatalogDownloadMessages((previous) => ({
            ...previous,
            [port.id]: `Descargando ${asset.name} en la barra de notificaciones de Android (carpeta Descargas). Al finalizar, tócalo en tus notificaciones o en «Abrir Descargas» para instalar el APK y pulsa «Escanear Ahora».`,
          }));
          setCatalogDownloaded((previous) => ({ ...previous, [port.id]: true }));
          if (releaseTag) {
            setCatalogDownloadedVersions((previous) => ({ ...previous, [port.id]: releaseTag }));
            try {
              localStorage.setItem(`portstation_installed_version_${port.gameId}`, releaseTag);
            } catch {}
          }
          return;
        }
        await handleOpenBrowser(downloadUrl);
        setCatalogDownloadMessages((previous) => ({
          ...previous,
          [port.id]: `Descarga enviada al navegador de Android (${asset.name}). Al finalizar, instala el APK y pulsa «Escanear Ahora».`,
        }));
        setCatalogDownloaded((previous) => ({ ...previous, [port.id]: true }));
        return;
      }
      const targetDir = roots[0]?.path || settings.libraryPath || null;
      const result = await invoke<DownloadedCatalogZip>('download_catalog_zip', {
        projectId: port.id,
        assetDownloadUrl: downloadUrl,
        assetName: asset.name,
        expectedSha256: asset.digest || null,
        targetDir,
      });
      const message = `${result.path}\nSHA-256: ${result.sha256}`;
      setCatalogDownloadMessages((previous) => ({ ...previous, [port.id]: message }));
      setCatalogDownloaded((previous) => ({ ...previous, [port.id]: true }));
      setCatalogDownloadedPaths((previous) => ({ ...previous, [port.id]: result.path }));
      void scanDownloadedPackage(port.id, result.path, result.sha256);
      if (releaseTag) {
        setCatalogDownloadedVersions((previous) => ({ ...previous, [port.id]: releaseTag }));
      }
    } catch (error) {
      setCatalogDownloadMessages((previous) => ({ ...previous, [port.id]: `Falló la descarga: ${error}` }));
      setCatalogDownloaded((previous) => ({ ...previous, [port.id]: false }));
    } finally {
      setDownloadingCatalogAsset(null);
    }
  };

  const isExtractablePackagePath = (filePath?: string): boolean => {
    if (!filePath) return false;
    return /\.(?:zip|tar\.gz|tgz|tar\.xz|tar\.bz2|tar\.zst|appimage)$/i.test(filePath.trim());
  };

  const handleExtractCatalogPackage = async (port: CatalogPort) => {
    const archivePath = catalogDownloadedPaths[port.id];
    if (!archivePath || extractingCatalogId) return;
    const scan = downloadScans[port.id];
    if (scan && (isScanRunning(scan) || scan.state === 'flagged')) {
      const question = scan.state === 'flagged'
        ? `${describeDownloadScan(scan)}\n\n¿Extraerlo de todos modos?`
        : 'El análisis de VirusTotal todavía no termina.\n\n¿Extraer sin esperar el resultado?';
      if (!window.confirm(question)) return;
    }
    setExtractingCatalogId(port.id);
    try {
      const targetDir = roots[0]?.path || settings.libraryPath || null;
      const versionTag = catalogDownloadedVersions[port.id] || null;
      const extracted = await invoke<ExtractedPackage>('extract_catalog_package', {
        archivePath,
        projectId: port.id,
        targetDir,
        gameId: port.gameId,
        version: versionTag,
      });
      if (versionTag) {
        try {
          localStorage.setItem(`portstation_installed_version_${port.gameId}`, versionTag);
        } catch {}
      }
      setCatalogDownloadMessages((previous) => ({
        ...previous,
        [port.id]:
          `Instalado y extraído en: ${extracted.path}\nVinculado automáticamente en Biblioteca${versionTag ? ` (${versionTag})` : ''}.` +
          (extracted.scripts.length
            ? `\nIncluye scripts (${extracted.scripts.join(', ')}). PortStation no los ejecuta; revísalos antes de abrirlos.`
            : ''),
      }));
      await handleScanReal();
      try {
        const refreshedPorts = await invoke<CatalogPort[]>('list_catalog_ports');
        setCatalogPorts(refreshedPorts);
      } catch {}
    } catch (error) {
      setCatalogDownloadMessages((previous) => ({
        ...previous,
        [port.id]: `No se pudo extraer automáticamente: ${error}`,
      }));
    } finally {
      setExtractingCatalogId(null);
    }
  };

  const handleExportBackup = () => {
    const { githubToken: _gt, virusTotalApiKey: _vt, ...safeSettings } = settings;
    let customArtwork = {};
    let customMetadata = {};
    try {
      customArtwork = JSON.parse(localStorage.getItem('portstation_custom_artwork') || '{}');
    } catch {}
    try {
      customMetadata = JSON.parse(localStorage.getItem('portstation_custom_metadata') || '{}');
    } catch {}
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      roots,
      settings: safeSettings,
      favorites: favoriteGameIds,
      collections,
      hiddenExecutables,
      recentPlayed: recentPlayedMap,
      launchOptions: gameLaunchOptions,
      customArtwork,
      customMetadata,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `portstation-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setLaunchMessage('Respaldo JSON exportado (sin claves secretas de API).');
    setTimeout(() => setLaunchMessage(null), 4000);
  };

  const handleImportBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Archivo JSON inválido');
      }
      const incomingRoots: ScanRoot[] = Array.isArray(parsed.roots)
        ? parsed.roots.filter((r: unknown): r is ScanRoot => isLocalPath((r as ScanRoot | null)?.path))
        : [];
      const skippedRoots = Array.isArray(parsed.roots) ? parsed.roots.length - incomingRoots.length : 0;
      if (incomingRoots.length > 0) {
        setRoots(incomingRoots);
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        const {
          githubToken: _gt,
          virusTotalApiKey: _vt,
          appRepositoryUrl: _repo,
          ...safeIncoming
        } = parsed.settings;
        if (!isLocalPath(safeIncoming.libraryPath)) delete safeIncoming.libraryPath;
        setSettings((prev: typeof settings) => ({ ...prev, ...safeIncoming }));
      }
      if (Array.isArray(parsed.favorites)) {
        setFavoriteGameIds(parsed.favorites.filter((x: unknown): x is string => typeof x === 'string'));
      }
      if (Array.isArray(parsed.collections)) {
        setCollections(
          parsed.collections.filter(
            (c: unknown): c is UserCollection =>
              Boolean(c && typeof c === 'object' && typeof (c as UserCollection).id === 'string' && typeof (c as UserCollection).name === 'string' && Array.isArray((c as UserCollection).gameIds))
          )
        );
      }
      if (Array.isArray(parsed.hiddenExecutables)) {
        setHiddenExecutables(parsed.hiddenExecutables.filter((x: unknown): x is string => typeof x === 'string'));
      }
      if (parsed.recentPlayed && typeof parsed.recentPlayed === 'object') {
        setRecentPlayedMap(parsed.recentPlayed);
      }
      if (parsed.launchOptions && typeof parsed.launchOptions === 'object') {
        setGameLaunchOptions(sanitizeLaunchOptions(parsed.launchOptions));
      }
      if (parsed.customArtwork && typeof parsed.customArtwork === 'object') {
        localStorage.setItem('portstation_custom_artwork', JSON.stringify(parsed.customArtwork));
      }
      if (parsed.customMetadata && typeof parsed.customMetadata === 'object') {
        localStorage.setItem('portstation_custom_metadata', JSON.stringify(sanitizeCustomMetadata(parsed.customMetadata)));
      }
      await handleScanReal(undefined, incomingRoots.length ? incomingRoots : undefined);
      setLaunchMessage(
        skippedRoots > 0
          ? `Respaldo importado. Se omitieron ${skippedRoots} carpeta(s) de red; añádelas a mano si son tuyas.`
          : 'Respaldo JSON importado y biblioteca actualizada.'
      );
      setTimeout(() => setLaunchMessage(null), 4000);
    } catch (err) {
      alert(`No se pudo importar el respaldo: ${err}`);
    }
  };

  const handleOpenCatalogDownloadFolder = async (port: CatalogPort) => {
    try {
      const androidBridge = getAndroidBridge();
      if (platformInfo.os === 'android' && androidBridge?.openDownloads) {
        if (androidBridge.openDownloads()) {
          return;
        }
      }
      const targetDir = roots[0]?.path || settings.libraryPath || null;
      await invoke('open_catalog_download_folder', {
        projectId: port.id,
        targetDir,
      });
    } catch (error) {
      setCatalogDownloadMessages((previous) => ({ ...previous, [port.id]: `No se pudo abrir la carpeta: ${error}` }));
    }
  };

  // Helper counts
  const checkConsoleMatch = (platform: string, consoleName: string): boolean => {
    const p = platform.toLowerCase();
    const c = consoleName.toLowerCase();
    if (c === 'playstation') {
      return (
        (p.includes('playstation') || /\bps1\b/.test(p) || /\bpsx\b/.test(p)) &&
        !p.includes('playstation 2') &&
        !p.includes('playstation 3') &&
        !p.includes('playstation 4') &&
        !p.includes('playstation 5') &&
        !p.includes('portable') &&
        !p.includes('vita') &&
        !/\bps[2345]\b/.test(p)
      );
    }
    if (c === 'playstation 2') {
      return p.includes('playstation 2') || /\bps2\b/.test(p);
    }
    if (c === 'playstation 3') {
      return p.includes('playstation 3') || /\bps3\b/.test(p);
    }
    if (c === 'playstation 4') {
      return p.includes('playstation 4') || /\bps4\b/.test(p);
    }
    if (c === 'psp') {
      return /\bpsp\b/.test(p) || p.includes('playstation portable');
    }
    if (c === 'ps vita') {
      return p.includes('ps vita') || /\bvita\b/.test(p);
    }
    if (c === 'xbox') {
      return (p.includes('xbox') || p.includes('original xbox')) && !p.includes('xbox 360') && !p.includes('360');
    }
    if (c === 'xbox 360') {
      return p.includes('xbox 360') || p.includes('360');
    }
    if (c === 'nes') {
      return /\bnes\b/.test(p) || p.includes('nintendo entertainment system') || p.includes('famicom');
    }
    if (c === 'snes') {
      return /\bsnes\b/.test(p) || p.includes('super nintendo');
    }
    if (c === 'wii') {
      return /\bwii\b/.test(p) && !p.includes('wii u');
    }
    if (c === 'wii u') {
      return p.includes('wii u');
    }
    if (c === 'nintendo switch') {
      return (p.includes('nintendo switch') || /\bswitch\b/.test(p)) && !p.includes('switch 2');
    }
    if (c === 'nintendo switch 2') {
      return p.includes('switch 2');
    }
    if (c === 'game boy') {
      return (p.includes('game boy') || /\bgb\b/.test(p)) && !p.includes('advance') && !p.includes('gba');
    }
    if (c === 'gba') {
      return p.includes('game boy advance') || /\bgba\b/.test(p);
    }
    if (c === 'nintendo ds') {
      return p.includes('nintendo ds') || (/\bds\b/.test(p) && !p.includes('3ds'));
    }
    if (c === 'nintendo 3ds') {
      return p.includes('3ds');
    }
    if (c === 'pc / windows' || c === 'pc') {
      return /\bpc\b/.test(p) || p.includes('windows');
    }
    if (c === 'dos') {
      return /\bdos\b/.test(p) || p.includes('ms-dos');
    }
    if (c === 'amiga') {
      return p.includes('amiga');
    }
    if (c === 'arcade') {
      return p.includes('arcade') || p.includes('mame') || p.includes('cps');
    }
    if (c === 'sega genesis') {
      return /\b(genesis|mega drive|megadrive)\b/.test(p) || /\bsega\s+(genesis|mega drive)\b/.test(p);
    }
    if (c === 'dreamcast') {
      return p.includes('dreamcast');
    }
    if (c === 'sega saturn') {
      return p.includes('saturn');
    }
    return p.includes(c);
  };

  // Recently played first. The order is set on opening: moving a card would drop its focus.
  const bigPicturePorts = React.useMemo(
    () => [...visibleGames].sort((a, b) => (recentPlayedMap[b.id] ?? 0) - (recentPlayedMap[a.id] ?? 0) || a.title.localeCompare(b.title)),
    [visibleGames, bigPicture]
  );
  // In Game Station the console filters act on the emulated games instead of the ports.
  const inStation = activeView === 'station';
  const hasStation = true;
  const exploreFilterCount = [catalogPlatformFilter, catalogTargetFilter, exploreCollectionFilter].filter(
    (value) => value !== 'all'
  ).length;
  const sidebarBrands = inStation
    ? BRANDS.filter((brand) => brand.consoles.some((c) => c.name in stationCounts))
    : BRANDS.filter((brand) => brand.consoles.some((c) => !c.stationOnly));
  const stationConsoles =
    activeFilter.type === 'console'
      ? [activeFilter.name]
      : activeFilter.type === 'brand'
        ? (BRANDS.find((b) => b.id === activeFilter.id)?.consoles.map((c) => c.name) ?? [])
        : null;
  const openStation = () => {
    setActiveView('station');
    // A pending search would show its results instead of the consoles.
    setSearchQuery('');
    window.scrollTo({ top: 0 });
    setActiveFilter({ type: 'all', id: 'all', name: 'Todos los Juegos' });
  };

  const getBrandGamesCount = (brand: BrandDefinition) => {
    if (inStation) return brand.consoles.reduce((sum, c) => sum + (stationCounts[c.name] ?? 0), 0);
    return visibleGames.filter((g) =>
      brand.consoles.some((c) => checkConsoleMatch(g.originalPlatform, c.name))
    ).length;
  };

  const getConsoleGamesCount = (consoleName: string) => {
    if (inStation) return stationCounts[consoleName] ?? 0;
    return visibleGames.filter((g) => checkConsoleMatch(g.originalPlatform, consoleName)).length;
  };

  // Filtered games list
  const filteredGames = React.useMemo(() => {
    const pool = libraryQuickFilter === 'hidden' ? games.filter((g) => isGameHidden(g)) : visibleGames;
    const base = pool.filter((game) => {
      if (libraryQuickFilter === 'favorites' && !favoriteGameIds.includes(game.id)) {
        return false;
      }
      if (libraryQuickFilter === 'recent' && !recentPlayedMap[game.id]) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          game.title.toLowerCase().includes(q) ||
          game.originalPlatform.toLowerCase().includes(q) ||
          (game.developer && game.developer.toLowerCase().includes(q)) ||
          game.projectTitle.toLowerCase().includes(q) ||
          (game.author && game.author.toLowerCase().includes(q));
        if (!match) return false;
      }

      if (activeFilter.type === 'all') return true;

      if (activeFilter.type === 'brand') {
        const brand = BRANDS.find((b) => b.id === activeFilter.id);
        if (!brand) return true;
        return brand.consoles.some((c) => checkConsoleMatch(game.originalPlatform, c.name));
      }

      if (activeFilter.type === 'console') {
        return checkConsoleMatch(game.originalPlatform, activeFilter.name);
      }

      return true;
    });

    const sorted = [...base];
    switch (librarySort) {
      case 'alpha-desc':
        sorted.sort((a, b) => b.title.localeCompare(a.title, 'es', { numeric: true, sensitivity: 'base' }));
        break;
      case 'recent':
        sorted.sort((a, b) => (recentPlayedMap[b.id] || 0) - (recentPlayedMap[a.id] || 0) || a.title.localeCompare(b.title, 'es'));
        break;
      case 'year-desc':
        sorted.sort((a, b) => (b.releaseYear ?? 0) - (a.releaseYear ?? 0) || a.title.localeCompare(b.title, 'es'));
        break;
      case 'platform':
        sorted.sort((a, b) => a.originalPlatform.localeCompare(b.originalPlatform, 'es') || a.title.localeCompare(b.title, 'es'));
        break;
      case 'alpha-asc':
      default:
        sorted.sort((a, b) => {
          const favDiff = Number(favoriteGameIds.includes(b.id)) - Number(favoriteGameIds.includes(a.id));
          if (favDiff !== 0) return favDiff;
          return a.title.localeCompare(b.title, 'es', { numeric: true, sensitivity: 'base' });
        });
        break;
    }
    return sorted;
  }, [games, visibleGames, isGameHidden, libraryQuickFilter, librarySort, favoriteGameIds, recentPlayedMap, searchQuery, activeFilter, collections, getCollectionKeysForGame, getSupportedPlatformsForGame]);

  const groupedCatalogPorts = React.useMemo(
    () => groupCatalogPortEntries(
      catalogPorts.filter((port) => port.installed || !isOptionPending(port, catalogReleaseChecks)),
      catalogReleaseChecks
    ),
    [catalogPorts, catalogReleaseChecks]
  );
  const pendingCatalogPorts = React.useMemo(
    () => groupCatalogPortEntries(
      catalogPorts.filter((port) => !port.installed && isOptionPending(port, catalogReleaseChecks)),
      catalogReleaseChecks
    ),
    [catalogPorts, catalogReleaseChecks]
  );

  const catalogSagas = React.useMemo(() => listSagas(groupedCatalogPorts), [groupedCatalogPorts]);

  const availableCatalogPlatforms = React.useMemo(() => {
    const map = new Map<string, number>();
    groupedCatalogPorts.forEach((p) => {
      p.originalPlatform.split('/').forEach((part) => {
        const plat = part.trim();
        if (plat) {
          map.set(plat, (map.get(plat) || 0) + 1);
        }
      });
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [groupedCatalogPorts]);

  const catalogTargetFilterCounts = React.useMemo(() => {
    const optionsFor = (port: CatalogPort) => port.projectOptions ?? [port];
    const supported = (os: string) => groupedCatalogPorts.filter((port) =>
      optionsFor(port).some((option) => option.supportedPlatforms?.includes(os))
    ).length;
    const only = (os: string) => groupedCatalogPorts.filter((port) =>
      optionsFor(port).some((option) =>
        option.supportedPlatformsComplete &&
        option.supportedPlatforms?.length === 1 &&
        option.supportedPlatforms[0] === os
      )
    ).length;
    return {
      multiplatform: groupedCatalogPorts.filter((port) => optionsFor(port).some((option) => (option.supportedPlatforms?.length ?? 0) > 1)).length,
      windows: supported('windows'),
      android: supported('android'),
      linux: supported('linux'),
      macos: supported('macos'),
      windowsOnly: only('windows'),
      androidOnly: only('android'),
      linuxOnly: only('linux'),
      macosOnly: only('macos'),
      unknown: groupedCatalogPorts.filter((port) => optionsFor(port).every((option) => !option.supportedPlatforms?.length)).length,
    };
  }, [groupedCatalogPorts]);

  const filteredCatalogPorts = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const showPending = catalogStatusFilter === 'pending';
    const result = (showPending ? pendingCatalogPorts : groupedCatalogPorts).filter((port) => {
      // 1. Search Query
      if (query) {
        const matchesQuery = [
          port.title,
          port.projectTitle,
          port.originalPlatform,
          port.author || '',
          port.developer || '',
          ...(port.projectOptions?.flatMap((option) => [option.projectTitle, option.author || '']) ?? []),
          ...(port.subGames?.map((game) => game.title) ?? []),
          ...(port.supportedGames?.map((game) => game.title) ?? [])
        ].some((value) => value.toLowerCase().includes(query));
        if (!matchesQuery) return false;
      }

      // 2. Platform filter
      if (catalogPlatformFilter !== 'all') {
        const matchesPlat = port.originalPlatform
          .split('/')
          .map((s) => s.trim().toLowerCase())
          .includes(catalogPlatformFilter.toLowerCase());
        if (!matchesPlat) return false;
      }

      // 2b. Target OS filter. "Only" categories require a complete platform list;
      // unknown or partial metadata must never be presented as Windows-only, etc.
      // Pending ports have nothing to download yet, so the system does not matter.
      const projectOptions = port.projectOptions ?? [port];
      if (showPending) return true;
      if (catalogTargetFilter === 'multiplatform' && !projectOptions.some((option) => (option.supportedPlatforms?.length ?? 0) > 1)) return false;
      if (catalogTargetFilter === 'unknown' && projectOptions.some((option) => (option.supportedPlatforms?.length ?? 0) > 0)) return false;
      if (['windows', 'android', 'linux', 'macos'].includes(catalogTargetFilter)
        && !projectOptions.some((option) => option.supportedPlatforms?.includes(catalogTargetFilter))) return false;
      if (catalogTargetFilter.endsWith('-only')) {
        const onlyOs = catalogTargetFilter.slice(0, -5);
        if (!projectOptions.some((option) => option.supportedPlatformsComplete && option.supportedPlatforms?.length === 1 && option.supportedPlatforms[0] === onlyOs)) return false;
      }

      // 3. Status filter
      if (catalogStatusFilter === 'installed' && !port.installed) return false;
      if (catalogStatusFilter === 'available' && port.installed) return false;

      // 3b. Active Collection filter (Explorar Ports only)
      if (exploreCollectionFilter !== 'all') {
        const optionPlatforms = Array.from(
          new Set(projectOptions.flatMap((o) => o.supportedPlatforms || []))
        );
        if (exploreCollectionFilter.startsWith('saga-')) {
          if (!matchesSaga(exploreCollectionFilter.slice(5), port)) return false;
        } else if (exploreCollectionFilter.startsWith('smart-')) {
          const matched = matchesSmartCollection(exploreCollectionFilter, {
            id: port.mergeGroupId || port.id,
            title: port.title,
            projectTitle: port.projectTitle,
            originalPlatform: port.originalPlatform,
            releaseYear: port.releaseYear,
            supportedPlatforms: optionPlatforms,
          });
          if (!matched) return false;
        } else {
          const col = collections.find((c) => c.id === exploreCollectionFilter);
          const keys = [port.id, port.gameId, port.mergeGroupId].filter(Boolean) as string[];
          if (!col || !keys.some((k) => col.gameIds.includes(k))) return false;
        }
      }

      return true;
    });

    // 4. Sorting
    switch (catalogSort) {
      case 'alpha-asc':
        result.sort((a, b) => a.title.localeCompare(b.title, 'es', { numeric: true, sensitivity: 'base' }));
        break;
      case 'alpha-desc':
        result.sort((a, b) => b.title.localeCompare(a.title, 'es', { numeric: true, sensitivity: 'base' }));
        break;
      case 'year-desc':
        result.sort((a, b) => {
          const ya = a.releaseYear ?? 0;
          const yb = b.releaseYear ?? 0;
          if (yb !== ya) return yb - ya;
          return a.title.localeCompare(b.title, 'es');
        });
        break;
      case 'year-asc':
        result.sort((a, b) => {
          const ya = a.releaseYear ?? 9999;
          const yb = b.releaseYear ?? 9999;
          if (ya !== yb) return ya - yb;
          return a.title.localeCompare(b.title, 'es');
        });
        break;
      case 'platform':
        result.sort((a, b) => {
          const platCmp = a.originalPlatform.localeCompare(b.originalPlatform, 'es');
          if (platCmp !== 0) return platCmp;
          return a.title.localeCompare(b.title, 'es');
        });
        break;
      case 'installed-first':
        result.sort((a, b) => {
          if (a.installed !== b.installed) return a.installed ? -1 : 1;
          return a.title.localeCompare(b.title, 'es');
        });
        break;
      case 'default':
      default:
        break;
    }

    return result;
  }, [groupedCatalogPorts, pendingCatalogPorts, searchQuery, catalogPlatformFilter, catalogTargetFilter, catalogStatusFilter, catalogSort, exploreCollectionFilter, collections]);

  // Find banner hero info for active filter (both corporate + console logos)
  const getActiveBannerInfo = () => {
    if (activeFilter.type === 'brand') {
      const brand = BRANDS.find((b) => b.id === activeFilter.id);
      if (!brand) return null;
      return {
        companyLogo: brand.companyLogo,
        consoleLogo: brand.brandLogo,
        showBoth: brand.companyLogo !== brand.brandLogo,
        accentColor: brand.accentColor,
        glowColor: brand.glowColor,
        title: brand.name,
        subtitle: `${filteredGames.length} ${filteredGames.length === 1 ? 'juego / port preservado' : 'juegos y ports preservados'}`
      };
    }
    if (activeFilter.type === 'console') {
      const brand = BRANDS.find((b) =>
        b.consoles.some((c) => c.name.toLowerCase() === activeFilter.name.toLowerCase())
      );
      const consoleItem = brand?.consoles.find(
        (c) => c.name.toLowerCase() === activeFilter.name.toLowerCase()
      );
      const companyLogo = brand?.companyLogo || null;
      const consoleLogo = consoleItem?.logo || brand?.brandLogo || null;
      return {
        companyLogo,
        consoleLogo,
        showBoth: Boolean(companyLogo && consoleLogo && companyLogo !== consoleLogo),
        accentColor: brand?.accentColor || '#38bdf8',
        glowColor: brand?.glowColor || 'rgba(56, 189, 248, 0.35)',
        title: activeFilter.name,
        subtitle: `${filteredGames.length} ${filteredGames.length === 1 ? 'port y recompilación preservada' : 'ports y recompilaciones preservadas'}`
      };
    }
    return null;
  };

  const bannerInfo = getActiveBannerInfo();

  /** Some projects publish one release per system: the ones with a file for this device go first. */
  const deviceOs: 'windows' | 'linux' | 'macos' | 'android' =
    platformInfo.os === 'linux' || platformInfo.os === 'macos' || platformInfo.os === 'android' ? platformInfo.os : 'windows';
  const deviceOsLabel = { windows: 'Windows', linux: 'Linux', macos: 'Mac', android: 'Android' }[deviceOs];
  const releaseFitsDevice = (release: { assets: Parameters<typeof groupReleaseAssets>[0] }) =>
    groupReleaseAssets(release.assets, deviceOs, platformInfo.arch).recommended.length > 0;

  /** Repositories with a build for this device first, then the most recent ones. */
  const sortOptionsForDevice = (options: CatalogProjectOption[]): CatalogProjectOption[] => {
    const rank = (option: CatalogProjectOption) =>
      option.installed ? 0 : isOptionDead(option, catalogReleaseChecks) ? 3 : option.supportedPlatforms?.includes(deviceOs) ? 1 : 2;
    return sortProjectOptionsByFreshness(options, catalogReleaseChecks).sort((a, b) => rank(a) - rank(b));
  };

  const deviceReleasesFirst = <T extends { published_at?: string | null; assets: Parameters<typeof groupReleaseAssets>[0] }>(releases: T[]): T[] => {
    const published = (release: T) => Date.parse(release.published_at ?? '') || 0;
    const newest = [...releases].sort((a, b) => published(b) - published(a));
    // The few newest with a build for this device, then the rest.
    return [
      ...newest.filter((release) => releaseFitsDevice(release)).slice(0, 5),
      ...newest.filter((release) => !releaseFitsDevice(release)),
    ];
  };

  const openLibrary = () => {
    setActiveView('library');
    setActiveFilter({ type: 'all', id: 'all', name: 'Todos los Juegos' });
  };
  const openShortcuts = () => {
    setSettingsTab('shortcuts');
    setShowSettingsModal(true);
  };
  const focusSearch = () => {
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };
  const isDialogOpen = !!(
    newsOpen || editingGame || artworkModalGame || showLegalModal || showSettingsModal || selectedCatalogPort || activeCuriosity || selectedGameForModal
  );

  /** What the shell asks for. Kept in a ref because it calls from outside React. */
  const shellRef = useRef({ goBack: () => false as boolean, openShortcut: () => {}, onKey: (_event: KeyboardEvent) => {} });
  shellRef.current = {
    // The back button of Android. False when there is nothing left to go back to.
    goBack: () => {
      if (mobileSidebarOpen) setMobileSidebarOpen(false);
      else if (isDialogOpen) handleGamepadAction('back');
      else if (bigPicture) bigPictureRef.current?.goBack();
      else if (showInterfaceMenu) setShowInterfaceMenu(false);
      else if (activeView === 'station' && (stationRef.current?.handleSheet('back') || stationRef.current?.goBack())) return true;
      else if (searchQuery) setSearchQuery('');
      else if (activeView !== 'library' || activeFilter.type !== 'all') openLibrary();
      else return false;
      return true;
    },
    openShortcut: () => {
      const target = androidBridge()?.takeShortcut?.();
      if (!target) return;
      openedByShortcut.current = target !== 'explore';
      setBigPicture(target === 'bigpicture');
      if (target === 'station') openStation();
      else if (target === 'explore') void handleLoadPortCatalog();
    },
    onKey: (event) => {
      if (isGameRunning || event.altKey) return;
      const key = event.key.toLowerCase();
      const withMod = event.ctrlKey || event.metaKey;
      const typing = event.target instanceof Element && !!event.target.closest('input, textarea, select, [contenteditable]');
      let action: (() => void) | undefined;
      if (withMod && key === 'b') action = () => setBigPicture(!bigPicture);
      else if (bigPicture || isDialogOpen) return;
      else if (key === 'f1' || (key === '?' && !typing)) action = openShortcuts;
      else if ((withMod && key === 'k') || (key === '/' && !withMod && !typing)) action = focusSearch;
      else if (withMod && key === '1') action = openLibrary;
      else if (withMod && key === '2') action = () => void handleLoadPortCatalog();
      else if (withMod && key === '3' && hasStation) action = openStation;
      else if (withMod && key === ',') action = () => setShowSettingsModal(true);
      if (!action) return;
      event.preventDefault();
      action();
    },
  };
  useEffect(() => {
    const shell = window as unknown as { portstationBack?: () => boolean };
    const openShortcut = () => shellRef.current.openShortcut();
    const onKeyDown = (event: KeyboardEvent) => shellRef.current.onKey(event);
    shell.portstationBack = () => shellRef.current.goBack();
    window.addEventListener('portstation-shortcut', openShortcut);
    window.addEventListener('keydown', onKeyDown);
    openShortcut();
    return () => {
      delete shell.portstationBack;
      window.removeEventListener('portstation-shortcut', openShortcut);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Dedicated helper to measure real visual grid columns from the DOM
  // Gamepad Action Dispatcher
  const handleGamepadAction = useCallback(
    (action: PadAction) => {
      if (handleSelectMenu(action)) return;
      if (bigPicture) {
        if (action === 'view') setBigPicture(false);
        else bigPictureRef.current?.handlePad(action);
        return;
      }
      // 1. Secondary Modals (highest priority)
      if (newsOpen) {
        if (action === 'back') closeNews();
        else handleModalPad(action);
        return;
      }
      if (editingGame) {
        if (action === 'back') setEditingGame(null);
        else handleModalPad(action);
        return;
      }
      if (artworkModalGame) {
        if (action === 'back') setArtworkModalGame(null);
        else handleModalPad(action);
        return;
      }
      if (showLegalModal) {
        if (action === 'back') setShowLegalModal(false);
        else handleModalPad(action);
        return;
      }
      if (showSettingsModal) {
        if (action === 'back') setShowSettingsModal(false);
        else handleModalPad(action);
        return;
      }
      if (selectedCatalogPort) {
        if (action === 'back') setSelectedCatalogPort(null);
        else handleModalPad(action);
        return;
      }
      if (activeCuriosity) {
        if (action === 'back') setActiveCuriosity(null);
        else if (action === 'confirm' || action === 'action_x') showRandomCuriosity();
        return;
      }
      // 2. Ficha Técnica Modal
      if (selectedGameForModal) {
        if (action === 'back') {
          if (gameToolsOpen) {
            document.querySelector<HTMLElement>('.game-tools-trigger')?.focus();
            setGameToolsOpen(false);
          } else setSelectedGameForModal(null);
          return;
        }
        if (action === 'lb' || action === 'rb') {
          setActiveModalTab((prev) => (prev === 'original' && hasCommunityPort(selectedGameForModal) ? 'port' : 'original'));
          return;
        }
        if (action === 'action_x' || action === 'menu') {
          handleLaunch(selectedGameForModal);
          return;
        }
        handleModalPad(action);
        return;
      }

      if (activeView === 'station' && stationRef.current?.handleSheet(action)) return;

      // 3. Global Trigger & Face Button Shortcuts
      if (action === 'view') {
        setBigPicture(true);
        return;
      }
      if (action === 'help') {
        openShortcuts();
        return;
      }
      if (action === 'action_y') {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (action === 'lt' || action === 'rt') {
        enterArea(action === 'lt' ? 'sidebar' : 'content');
        return;
      }
      if (action === 'lb') {
        if (activeView === 'station') handleLoadPortCatalog();
        else if (activeView === 'explore') setActiveView('library');
        return;
      }
      if (action === 'rb') {
        if (activeView === 'library') handleLoadPortCatalog();
        else if (activeView === 'explore' && hasStation) openStation();
        return;
      }
      if ((action === 'menu' || action === 'action_x') && playFocusedGame()) return;
      if (action === 'menu') {
        setShowSettingsModal(true);
        return;
      }

      if (action === 'back') {
        if (showInterfaceMenu) {
          interfaceMenuRef.current?.querySelector('button')?.focus();
          setShowInterfaceMenu(false);
        } else if (searchQuery && document.activeElement === searchInputRef.current) setSearchQuery('');
        else if (currentArea() !== 'content') enterArea('content');
        else if (activeView !== 'station' || !stationRef.current?.goBack()) enterArea('sidebar');
        return;
      }
      handleMainPad(action);
    },
    [
      bigPicture,
      activeFilter,
      editingGame,
      artworkModalGame,
      showLegalModal,
      newsOpen,
      showSettingsModal,
      activeCuriosity,
      selectedGameForModal,
      gameToolsOpen,
      activeView,
      filteredGames,
      searchQuery,
      showInterfaceMenu,
      selectedCatalogPort,
      handleLoadPortCatalog,
      handleLaunch,
    ]
  );

  const padState = useGamepadNavigation({
    enabled: true,
    isGameRunning,
    onAction: handleGamepadAction,
  });

  useEffect(() => {
    document.documentElement.classList.toggle('pad-active', padState.activated);
  }, [padState.activated]);

  useEffect(() => trackFocus(), []);
  // Opening or closing a dialog moves the focus with it.
  useEffect(() => {
    if (!padState.activated || bigPicture || activeCuriosity) return;
    const timer = setTimeout(syncFocusWithModal, 40);
    return () => clearTimeout(timer);
  }, [
    padState.activated, bigPicture, activeCuriosity, editingGame, artworkModalGame, showLegalModal, newsOpen, showSettingsModal,
    selectedCatalogPort, selectedGameForModal, gameToolsOpen, activeModalTab,
  ]);
  // A new screen starts on its first item.
  useEffect(() => {
    if (!padState.activated || bigPicture || (activeView === 'explore' && catalogLoading)) return;
    const timer = setTimeout(focusNewContent, 60);
    return () => clearTimeout(timer);
  }, [padState.activated, bigPicture, activeView, activeFilter.type, activeFilter.id, catalogLoading]);

  /** Sits above everything else in Explorar, whatever the style of the interface. */
  const exploreControls = activeView === 'explore' && !catalogLoading && !catalogError ? (
    <div className={`explore-controls-panel ${showExploreFilters ? 'is-open' : ''}`}>
      <div className="explore-filter-bar">
        <div className="explore-filter-row">
          {/* Status Pills */}
          <div className="explore-pills-group">
            <button
              type="button"
              className={`explore-pill-btn ${catalogStatusFilter === 'all' ? 'active' : ''}`}
              onClick={() => setCatalogStatusFilter('all')}
            >
              Todos
            </button>
            <button
              type="button"
              className={`explore-pill-btn ${catalogStatusFilter === 'installed' ? 'active' : ''}`}
              onClick={() => setCatalogStatusFilter('installed')}
            >
              Instalados ({groupedCatalogPorts.filter((p) => p.installed).length})
            </button>
            <button
              type="button"
              className={`explore-pill-btn ${catalogStatusFilter === 'available' ? 'active' : ''}`}
              onClick={() => setCatalogStatusFilter('available')}
            >
              Por Instalar ({groupedCatalogPorts.filter((p) => !p.installed).length})
            </button>
            <button
              type="button"
              className={`explore-pill-btn ${catalogStatusFilter === 'pending' ? 'active' : ''}`}
              onClick={() => setCatalogStatusFilter('pending')}
              title="Repositorios retirados o que todavía no publican descargas"
            >
              Caídos o pendientes ({pendingCatalogPorts.length})
            </button>
          </div>
          {/* Sort Selector */}
          <div className="explore-filter-item">
            <ArrowUpDown size={14} color="#58a6ff" />
            <label htmlFor="catalog-sort-select" style={{ fontWeight: 600, color: '#e2e8f0' }}>Ordenar:</label>
            <select
              id="catalog-sort-select"
              className="explore-select"
              value={catalogSort}
              onChange={(e) => {
                const val = e.target.value as CatalogSortOption;
                setCatalogSort(val);
                try {
                  localStorage.setItem('portstation_catalog_sort', val);
                } catch {}
              }}
            >
              <option value="alpha-asc">Alfabético (A → Z)</option>
              <option value="alpha-desc">Alfabético (Z → A)</option>
              <option value="year-desc">Año: Más Nuevos / Recientes</option>
              <option value="year-asc">Año: Más Clásicos / Retro</option>
              <option value="platform">Por Plataforma Original</option>
              <option value="installed-first">Instalados Primero</option>
              <option value="default">Orden por Defecto (Catálogo)</option>
            </select>
          </div>

          <button
            type="button"
            className={`btn btn-secondary btn-sm ${showExploreFilters ? 'is-open' : ''}`}
            aria-expanded={showExploreFilters}
            onClick={() => setShowExploreFilters((prev) => !prev)}
          >
            <Layers size={13} /> Filtros{exploreFilterCount > 0 ? ` (${exploreFilterCount})` : ''}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm explore-sync-btn"
            disabled={catalogSyncing}
            onClick={() => void handleSyncCatalog()}
            title="Buscar ports nuevos en GitHub"
          >
            <RefreshCw size={13} className={catalogSyncing ? 'spin' : ''} />
            {catalogSyncing ? 'Actualizando…' : `Catálogo v${catalogInfo?.catalogVersion ?? '…'}`}
          </button>
          {catalogSyncResult && <span className="explore-sync-note">{catalogSyncResult.message}</span>}
        </div>
        <div className="explore-results-badge">
          <span>Mostrando <strong style={{ color: '#f0f6fc' }}>{filteredCatalogPorts.length}</strong> de {(catalogStatusFilter === 'pending' ? pendingCatalogPorts : groupedCatalogPorts).length} juegos</span>
          {(catalogSort !== 'alpha-asc' || catalogPlatformFilter !== 'all' || catalogTargetFilter !== 'all' || exploreCollectionFilter !== 'all' || catalogStatusFilter !== 'all' || searchQuery.trim()) && (
            <button
              type="button"
              className="explore-reset-btn"
              onClick={() => {
                setCatalogSort('alpha-asc');
                setCatalogPlatformFilter('all');
                setCatalogTargetFilter('all');
                setCatalogStatusFilter('all');
                setExploreCollectionFilter('all');
                setSearchQuery('');
                try {
                  localStorage.setItem('portstation_catalog_sort', 'alpha-asc');
                } catch {}
              }}
              title="Restablecer filtros a la vista por defecto"
            >
              Quitar filtros
            </button>
          )}
        </div>
      </div>
      {showExploreFilters && (
        <div className="explore-more-filters">
          <div className="explore-filter-row">
          {/* Platform Filter */}
          <div className="explore-filter-item">
            <Layers size={14} color="#bc8cff" />
              <label htmlFor="catalog-platform-select" style={{ fontWeight: 600, color: '#e2e8f0' }}>Consola original:</label>
            <select
              id="catalog-platform-select"
              className="explore-select"
              value={catalogPlatformFilter}
              onChange={(e) => setCatalogPlatformFilter(e.target.value)}
            >
              <option value="all">Todas ({groupedCatalogPorts.length})</option>
              {availableCatalogPlatforms.map(([plat, count]) => (
                <option key={plat} value={plat}>
                  {plat} ({count})
                </option>
              ))}
            </select>
          </div>

          {/* Saga filter */}
          <div className="explore-filter-item">
            <Layers size={14} color="#d2a8ff" />
            <label htmlFor="catalog-saga-select" style={{ fontWeight: 600, color: '#e2e8f0' }}>Saga:</label>
            <select
              id="catalog-saga-select"
              className="explore-select"
              value={exploreCollectionFilter.startsWith('saga-') ? exploreCollectionFilter : 'all'}
              onChange={(e) => setExploreCollectionFilter(e.target.value)}
            >
              <option value="all">Todas las sagas</option>
              {catalogSagas.map((saga) => (
                <option key={saga.id} value={`saga-${saga.id}`}>{saga.name} ({saga.count})</option>
              ))}
            </select>
          </div>

          {/* Target OS filter */}
          <div className="explore-filter-item">
            <Monitor size={14} color="#7ee787" />
            <label htmlFor="catalog-target-select" style={{ fontWeight: 600, color: '#e2e8f0' }}>Corre en:</label>
            <select
              id="catalog-target-select"
              className="explore-select"
              value={catalogTargetFilter}
              onChange={(e) => setCatalogTargetFilter(e.target.value as CatalogTargetFilter)}
              title="Filtra por sistemas de destino declarados para el port"
            >
              <option value="all">Todos los sistemas</option>
              <option value="multiplatform">Multiplataforma ({catalogTargetFilterCounts.multiplatform})</option>
              <option value="windows">Compatible con Windows ({catalogTargetFilterCounts.windows})</option>
              <option value="windows-only">Solo Windows ({catalogTargetFilterCounts.windowsOnly})</option>
              <option value="android">Compatible con Android ({catalogTargetFilterCounts.android})</option>
              <option value="android-only">Solo Android ({catalogTargetFilterCounts.androidOnly})</option>
              <option value="linux">Compatible con Linux / SteamOS ({catalogTargetFilterCounts.linux})</option>
              <option value="linux-only">Solo Linux ({catalogTargetFilterCounts.linuxOnly})</option>
              <option value="macos">Compatible con macOS ({catalogTargetFilterCounts.macos})</option>
              <option value="macos-only">Solo macOS ({catalogTargetFilterCounts.macosOnly})</option>
              <option value="unknown">Sin datos de sistema ({catalogTargetFilterCounts.unknown})</option>
            </select>
          </div>

          </div>
    {/* Explorar Ports Collections Strip (Arrow Navigation, No Scrollbars, Touch-friendly) */}
    <div className="explore-collections-strip">
      <ArrowCarousel scrollStep={280}>
        <button
          type="button"
          className={`explore-collection-pill ${exploreCollectionFilter === 'all' ? 'active' : ''}`}
          onClick={() => setExploreCollectionFilter('all')}
        >
          <span>🌐 Todas</span>
          <span className="explore-collection-count">{groupedCatalogPorts.length}</span>
        </button>
        {SMART_COLLECTIONS.map((sc) => {
          const scCount = groupedCatalogPorts.filter((p) =>
            matchesSmartCollection(sc.id, {
              id: p.mergeGroupId || p.id,
              title: p.title,
              projectTitle: p.projectTitle,
              originalPlatform: p.originalPlatform,
              releaseYear: p.releaseYear,
              supportedPlatforms: Array.from(
                new Set((p.projectOptions ?? [p]).flatMap((o) => o.supportedPlatforms || []))
              ),
            })
          ).length;
          return (
            <button
              key={sc.id}
              type="button"
              className={`explore-collection-pill ${exploreCollectionFilter === sc.id ? 'active' : ''}`}
              onClick={() => setExploreCollectionFilter(sc.id)}
            >
              <span>{sc.emoji} {sc.name}</span>
              <span className="explore-collection-count">{scCount}</span>
            </button>
          );
        })}
        {collections.map((col) => (
          <div key={col.id} className="explore-collection-pill-wrap">
            <button
              type="button"
              className={`explore-collection-pill ${exploreCollectionFilter === col.id ? 'active' : ''}`}
              onClick={() => setExploreCollectionFilter(col.id)}
            >
              <span>{col.emoji} {col.name}</span>
              <span className="explore-collection-count">{col.gameIds.length}</span>
            </button>
            <button
              type="button"
              className="btn-collection-delete-mini"
              onClick={() => handleDeleteCollection(col.id)}
              title={`Eliminar colección ${col.name}`}
            >
              <Trash2 size={11} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="explore-collection-pill is-add"
          onClick={() => setShowNewCollectionForm((prev) => !prev)}
          title="Crear nueva colección personalizada"
        >
          <Plus size={13} /> <span>Nueva</span>
        </button>
      </ArrowCarousel>

      {showNewCollectionForm && (
        <div className="new-collection-form" style={{ marginBottom: 0 }}>
          <div className="new-collection-emoji-row">
            {COLLECTION_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                className={`emoji-pick-btn ${newCollectionEmoji === em ? 'active' : ''}`}
                onClick={() => setNewCollectionEmoji(em)}
              >
                {em}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <input
              type="text"
              className="settings-input"
              style={{ flex: '1 1 200px', fontSize: '0.78rem', padding: '0.38rem 0.6rem' }}
              placeholder="Nombre de nueva colección..."
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateCollection();
                }
              }}
            />
            <button type="button" className="btn btn-primary" style={{ padding: '0.38rem 0.85rem', fontSize: '0.76rem' }} onClick={handleCreateCollection}>
              Crear
            </button>
            <button type="button" className="btn btn-secondary" style={{ padding: '0.38rem 0.7rem', fontSize: '0.76rem' }} onClick={() => setShowNewCollectionForm(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
        </div>
      )}
    </div>
  ) : null;

  return (
    <div
      className="portcave-layout"
      data-skin={settings.uiSkin || 'portcave'}
      data-accent={settings.uiAccent || 'crimson'}
      data-density={settings.cardDensity || 'comfortable'}
    >
      {mobileSidebarOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      {/* ============================================================
          LEFT SIDEBAR (PortCave Navigation)
          ============================================================ */}
      <aside
        className={`portcave-sidebar ${settings.hideDividersOnHover ? 'hide-dividers-on-hover' : ''} ${
          mobileSidebarOpen ? 'mobile-open' : ''
        }`}
      >
        <div className="sidebar-top-pinned">
          {/* Top-left Profile & Quick Config Bar */}
          <div className="sidebar-profile-bar">
            <button
              type="button"
              className="sidebar-profile-btn"
              onClick={() => {
                setSettingsTab('library');
                setShowSettingsModal(true);
                setMobileSidebarOpen(false);
              }}
              title="Abrir perfil y configuración"
            >
              <span className="sidebar-profile-avatar">
                <User size={15} />
              </span>
              <span className="sidebar-profile-meta">
                <span className="sidebar-profile-name">Mi Bóveda</span>
                <span className="sidebar-profile-sub">{visibleGames.length} ports</span>
              </span>
            </button>
            <button
              type="button"
              className="sidebar-quick-gear-btn"
              onClick={() => {
                setSettingsTab(appUpdateResult?.status === 'update_available' ? 'updates' : 'library');
                setShowSettingsModal(true);
                setMobileSidebarOpen(false);
              }}
              title="Abrir Configuración"
            >
              <Settings size={15} />
              {appUpdateResult?.status === 'update_available' && <span className="sidebar-notif-dot" />}
            </button>
          </div>

          {/* Brand Header with Pixel Portal Mascot */}
          <div className="sidebar-brand">
            <button
              type="button"
              className="mobile-sidebar-close"
              onClick={() => setMobileSidebarOpen(false)}
              title="Cerrar menú"
            >
              <X size={18} />
            </button>
            <img
              src="/assets/branding/portal-controller.png"
              alt="PortStation"
              className="portal-brand-icon"
            />
            <div className="brand-text">
              <span className="brand-title">PortStation</span>
              <span className="brand-subtitle">PortCave Launcher</span>
            </div>
          </div>

          {/* Stone Divider Bar under Brand Mascot */}
          <div className="sidebar-stone-divider" title="Divisor de piedra tallada">
            <img src="/assets/branding/ui/stone-divider-bar.png" alt="" />
          </div>
        </div>

        <div className="sidebar-scroll-area">
          {/* Navigation Section */}
          <nav className="sidebar-nav">
            <div className="nav-section-title">Biblioteca</div>

            <button
              className={`nav-item ${activeView === 'library' && activeFilter.type === 'all' ? 'active' : ''}`}
              onClick={() => {
                setActiveView('library');
                setActiveFilter({ type: 'all', id: 'all', name: 'Todos los Juegos' });
                setMobileSidebarOpen(false);
              }}
            >
              <div className="nav-item-left">
                <Layers size={16} />
                <span>Todos los Juegos</span>
              </div>
              <span className="nav-item-count">{visibleGames.length}</span>
            </button>

            <button
              className={`nav-item ${activeView === 'explore' ? 'active' : ''}`}
              onClick={() => {
                void handleLoadPortCatalog();
                setMobileSidebarOpen(false);
              }}
              title="Explora proyectos registrados, incluso si aún no están instalados"
            >
              <div className="nav-item-left">
                <Compass size={16} />
                <span>Explorar Ports</span>
              </div>
              {catalogPorts.length > 0 && <span className="nav-item-count">{catalogPorts.length}</span>}
            </button>

            {hasStation && (
              <button
                className={`nav-item ${inStation && activeFilter.type === 'all' ? 'active' : ''}`}
                onClick={() => {
                  openStation();
                  setMobileSidebarOpen(false);
                }}
                title="Tus juegos de consola con emuladores"
              >
                <div className="nav-item-left"><Gamepad2 size={16} /><span>Game Station</span></div>
              </button>
            )}

            <button
              className={`nav-item`}
              onClick={() => {
                showRandomCuriosity();
                setMobileSidebarOpen(false);
              }}
              title="Abre una historia o curiosidad con fuente"
            >
              <div className="nav-item-left"><Sparkles size={16} /><span>Dato de la bóveda</span></div>
              <span className="nav-item-count">{CURIOSITIES.length}</span>
            </button>

            {/* Consoles & Systems Section */}
            <div className="nav-section-title" style={{ marginTop: '0.85rem' }}>
              Consolas & Sistemas
            </div>

            {sidebarBrands.map((brand) => {
              const brandTotal = getBrandGamesCount(brand);
              const isExpanded = expandedBrands[brand.id];
              const isBrandActive = activeFilter.type === 'brand' && activeFilter.id === brand.id;

              return (
                <div key={brand.id} className="nav-brand-group">
                  <div
                    className={`nav-brand-header ${isBrandActive ? 'active' : ''}`}
                    data-pad-stop
                    role="button"
                    tabIndex={0}
                    onKeyDown={clickWithKeyboard}
                    onClick={() => {
                      if (!inStation) setActiveView('library');
                      setActiveFilter({ type: 'brand', id: brand.id, name: brand.name });
                      setExpandedBrands((prev) => ({ ...prev, [brand.id]: true }));
                      setMobileSidebarOpen(false);
                    }}
                  >
                    <div className="nav-brand-left">
                      <img src={brand.brandLogo} alt="" className="nav-brand-logo" />
                      <span>{brand.name}</span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span className="nav-item-count">{brandTotal}</span>
                      <button
                        className="btn-link"
                        data-pad-skip
                        style={{ padding: 0, color: '#64748b' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleBrandExpand(brand.id);
                        }}
                        title={isExpanded ? 'Contraer' : 'Expandir'}
                      >
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="nav-sub-list">
                      {brand.consoles
                        .filter((consoleItem) =>
                          inStation
                            ? consoleItem.name in stationCounts
                            : !consoleItem.stationOnly &&
                              (brandTotal === 0 || getConsoleGamesCount(consoleItem.name) > 0)
                        )
                        .map((consoleItem) => {
                          const count = getConsoleGamesCount(consoleItem.name);
                          const isConsoleActive =
                            activeFilter.type === 'console' && activeFilter.name === consoleItem.name;

                          return (
                            <button
                              key={consoleItem.name}
                              className={`nav-sub-item ${isConsoleActive ? 'active' : ''}`}
                              onClick={() => {
                                if (!inStation) setActiveView('library');
                                setActiveFilter({
                                  type: 'console',
                                  id: consoleItem.name,
                                  name: consoleItem.name,
                                });
                                setMobileSidebarOpen(false);
                              }}
                            >
                              <div className="nav-sub-left">
                                {consoleIconByName(consoleItem.name) ? (
                                  <img src={consoleIconByName(consoleItem.name)} alt="" className="nav-sub-icon" />
                                ) : (
                                  <span className="nav-sub-dot" />
                                )}
                                <span className="nav-sub-name">{consoleItem.name}</span>
                              </div>
                              <span className="sub-count">{count}</span>
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Stone Divider Bar above Footer */}
        <div className="sidebar-stone-divider" style={{ padding: '0.4rem 0' }}>
          <img src="/assets/branding/ui/stone-divider-bar.png" alt="" />
        </div>

        {/* Sidebar Footer: Settings & Legal Buttons */}
        <div className="sidebar-footer">
          <button
            className={`btn-sidebar-settings`}
            onClick={() => {
              setShowSettingsModal(true);
              setMobileSidebarOpen(false);
            }}
            title="Abrir configuración de PortStation"
          >
            <Settings size={16} />
            <span>Configuración</span>
          </button>
          <button
            className={`btn-sidebar-legal`}
            onClick={() => {
              setShowLegalModal(true);
              setMobileSidebarOpen(false);
            }}
            title="Aviso Legal, Marcas Registradas y Preservación"
          >
            <ShieldCheck size={14} />
            <span>Aviso Legal & Marcas</span>
          </button>
        </div>
      </aside>

      {/* ============================================================
          VERTICAL STONE PILLAR DIVIDER (Green Line requested by user)
          ============================================================ */}
      <div className="portcave-vertical-stone-divider" title="Pilar de piedra divisor" />

      {/* ============================================================
          MAIN AREA (PortCave Content)
          ============================================================ */}
      <main
        className="portcave-main"
        style={
          settings.uiSkin === 'cinema'
            ? undefined
            : {
                backgroundImage: `linear-gradient(180deg, rgba(8, 13, 20, 0.4) 0%, rgba(6, 10, 16, 0.6) 45%, rgba(4, 7, 12, 0.82) 100%), url(${
                  settings.wallpaperTheme === 'clean'
                    ? '/assets/branding/portcave-clean-1080.jpg'
                    : '/assets/branding/portcave-treasure-2k.jpg'
                })`
              }
        }
      >
        {/* Top bar with Breadcrumb, Search, and Actions */}
        <header className="portcave-topbar">
          <div className="portcave-breadcrumb">
            <button
              type="button"
              className="mobile-menu-toggle"
              onClick={() => setMobileSidebarOpen((prev) => !prev)}
              title="Abrir menú lateral"
            >
              <Menu size={20} />
            </button>
            <img
              src="/assets/branding/portal-controller.png"
              alt=""
              style={{ height: '20px', width: 'auto', imageRendering: 'pixelated' }}
            />
            <span>PortCave</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">{inStation ? (activeFilter.type === 'all' ? 'Game Station' : `Game Station / ${activeFilter.name}`) : activeView === 'explore' ? 'Explorar Ports' : activeFilter.name}</span>
          </div>

          <div className="header-actions">
            {appUpdateResult?.status === 'update_available' && (
              <button
                className="btn-app-update-pill"
                onClick={() => {
                  setSettingsTab('updates');
                  setShowSettingsModal(true);
                }}
                title={`¡Nueva versión ${appUpdateResult.latestVersion} disponible! Clic para descargar.`}
              >
                <Sparkles size={14} className="sparkle-pulse" />
                <span>Actualización v{appUpdateResult.latestVersion}</span>
              </button>
            )}
            <div className={`portcave-search-wrap`}>
              <Search size={15} className="portcave-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="portcave-search-input"
                placeholder="Buscar juego, port, consola..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {isTauri && padplusStatus?.supported && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleOpenOrPickPadPlus()}
                title={
                  padplusStatus.running
                    ? 'PAD+ abierto'
                    : padplusStatus.path
                      ? `Abrir PAD+ (${padplusStatus.path})`
                      : 'Seleccionar PAD+.exe y abrir'
                }
              >
                <Gamepad2 size={15} style={padplusStatus.running ? { color: '#34d399' } : undefined} />
                <span>PAD+</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setBigPicture(true)}
              title="Pantalla completa para usar con mando en la tele (F11)"
            >
              <Tv size={15} />
              <span>Big Picture</span>
            </button>

            <div className="interface-menu-anchor" ref={interfaceMenuRef}>
              <button
                type="button"
                className={`btn btn-secondary interface-menu-btn ${showInterfaceMenu ? 'is-open' : ''}`}
                onClick={() => setShowInterfaceMenu((prev) => !prev)}
                title="Cambiar estilo visual, color y densidad de la interfaz"
              >
                <Palette size={15} />
                <span>Interfaz</span>
              </button>
              {showInterfaceMenu && (
                <div className="interface-popover" onClick={(e) => e.stopPropagation()}>
                  <AppearanceControls
                    value={settings}
                    onChange={(patch) => setSettings({ ...settings, ...patch })}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setShowInterfaceMenu(false);
                      setSettingsTab('appearance');
                      setShowSettingsModal(true);
                    }}
                  >
                    <Settings size={13} /> Más opciones
                  </button>
                </div>
              )}
            </div>

            {activeView !== 'station' && platformInfo.os !== 'android' && (
              <button
                className="btn-crystal-action btn-crystal-anadir"
                onClick={handleAddFolder}
                title="Añadir carpeta de ports a la biblioteca"
              >
                <img
                  src="/assets/branding/buttons/2k/btn_2k_anadir_normal.png"
                  alt="Añadir Carpeta"
                  className="crystal-btn-img normal"
                />
                <img
                  src="/assets/branding/buttons/2k/btn_2k_anadir_hover.png"
                  alt="Añadir Carpeta"
                  className="crystal-btn-img hover"
                />
                <span className="cinema-action-label"><FolderPlus size={15} /> Añadir</span>
              </button>
            )}
            {activeView !== 'station' && <button
              className={`btn-crystal-action btn-crystal-escanear ${scanning ? 'is-scanning' : ''}`}
              onClick={() => handleScanReal()}
              disabled={scanning}
              title={scanning ? 'Escaneando biblioteca...' : 'Escanear ahora y vincular ejecutables'}
            >
              <img
                src="/assets/branding/buttons/2k/btn_2k_escanear_normal.png"
                alt="Escanear Ahora"
                className="crystal-btn-img normal"
              />
              <img
                src="/assets/branding/buttons/2k/btn_2k_escanear_hover.png"
                alt="Escanear Ahora"
                className="crystal-btn-img hover"
              />
              <span className="cinema-action-label"><RefreshCw size={15} className={scanning ? 'spin' : ''} /> {scanning ? 'Escaneando…' : 'Escanear'}</span>
            </button>}
          </div>
        </header>

        {launchMessage && (
          <div
            className={`alert-banner${launchMessage.startsWith('No se pud') ? ' is-error' : ''}`}
            style={{ margin: '1rem 2rem 0' }}
          >
            {launchMessage}
          </div>
        )}

        {exploreControls}

        {/* Active Console/Brand Hero Banner with Dual Corporate & Console Logos */}
        {activeView === 'library' && activeFilter.type !== 'all' && bannerInfo && (
          <div
            className="active-console-banner"
            style={{
              ['--brand-accent' as any]: bannerInfo.accentColor,
              background: `radial-gradient(circle at 14% 50%, ${bannerInfo.glowColor} 0%, rgba(10, 16, 26, 0.98) 100%)`
            }}
          >
            <div className="active-banner-left">
              <div className="active-banner-logos-wrap">
                {bannerInfo.companyLogo && (
                  <img
                    src={bannerInfo.companyLogo}
                    alt=""
                    className="active-banner-logo-company"
                  />
                )}
                {bannerInfo.showBoth && bannerInfo.consoleLogo && (
                  <>
                    <div className="active-banner-logo-divider" />
                    <img
                      src={bannerInfo.consoleLogo}
                      alt=""
                      className="active-banner-logo-console"
                    />
                  </>
                )}
                {!bannerInfo.showBoth && !bannerInfo.companyLogo && bannerInfo.consoleLogo && (
                  <img
                    src={bannerInfo.consoleLogo}
                    alt=""
                    className="active-banner-logo-console"
                  />
                )}
              </div>

              <div className="active-banner-info">
                <h2>{bannerInfo.title}</h2>
                <p>{bannerInfo.subtitle}</p>
              </div>
            </div>

            <button
              className="btn-clear-filter"
              onClick={() => {
                setActiveView('library');
                setActiveFilter({ type: 'all', id: 'all', name: 'Todos los Juegos' });
              }}
            >
              ✕ Ver Todos los Juegos
            </button>
          </div>
        )}

        {/* Cinema Modern Hero Banner & Horizontal Rows */}
        {activeView !== 'station' && settings.uiSkin === 'cinema' && !searchQuery.trim() && (() => {
          const isExplore = activeView === 'explore';
          const recentSorted = [...visibleGames].filter((g) => recentPlayedMap[g.id]).sort((a, b) => (recentPlayedMap[b.id] || 0) - (recentPlayedMap[a.id] || 0));
          const heroItem = isExplore
            ? (filteredCatalogPorts.find((p) => p.boxArtUrl) || filteredCatalogPorts[0])
            : (recentSorted[0] || filteredGames.find((g) => favoriteGameIds.includes(g.id)) || filteredGames[0]);
          if (!heroItem) return null;
          const showRows = settings.cinemaRowsMode !== false && activeFilter.type === 'all';
          const favGames = visibleGames.filter((g) => favoriteGameIds.includes(g.id));
          const horrorExplore = groupedCatalogPorts.filter((p) => matchesSmartCollection('smart-horror', { id: p.id, title: p.title, projectTitle: p.projectTitle }));
          const eaExplore = groupedCatalogPorts.filter((p) => matchesSmartCollection('smart-ea', { id: p.id, title: p.title, projectTitle: p.projectTitle }));
          const heroBg = heroItem.boxArtUrl || '';
          return (
            <div className="cinema-showcase">
              <section className="cinema-hero">
                {heroBg && <div className="cinema-hero-bg" style={{ backgroundImage: `url(${heroBg})` }} />}
                <div className="cinema-hero-scrim" />
                <div className="cinema-hero-content">
                  <span className="cinema-hero-eyebrow">
                    {isExplore ? 'DESTACADO DEL CATÁLOGO' : (recentSorted[0]?.id === heroItem.id ? 'CONTINUAR JUGANDO' : 'EN TU BIBLIOTECA')}
                  </span>
                  <h1 className="cinema-hero-title">{heroItem.title}</h1>
                  <p className="cinema-hero-meta">
                    {heroItem.originalPlatform}{heroItem.releaseYear ? ` · ${heroItem.releaseYear}` : ''} · {formatMethodName(heroItem.method)}
                  </p>
                  {heroItem.synopsis && <p className="cinema-hero-synopsis">{heroItem.synopsis}</p>}
                  <div className="cinema-hero-actions">
                    {isExplore ? (
                      <button
                        type="button"
                        className="cinema-btn-primary"
                        onClick={() => handleOpenCatalogPortModal(heroItem as CatalogPort)}
                      >
                        <Download size={16} /> Ver Releases &amp; Descargas
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="cinema-btn-primary"
                          onClick={() => handleLaunch(heroItem as GameItem)}
                        >
                          <Play size={16} fill="currentColor" /> Jugar ahora
                        </button>
                        <button
                          type="button"
                          className="cinema-btn-secondary"
                          onClick={() => openGameDetails(heroItem as GameItem)}
                        >
                          Detalles
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </section>

              {showRows && !isExplore && recentSorted.length > 0 && (
                <section className="cinema-row">
                  <h3 className="cinema-row-title">Continuar jugando</h3>
                  <ArrowCarousel trackClassName="cinema-row-track" scrollStep={420}>
                    {recentSorted.slice(0, 12).map((g) => (
                      <button key={`cr-${g.id}`} type="button" className="cinema-row-card" onClick={() => openGameDetails(g)}>
                        {g.boxArtUrl && <img src={g.boxArtUrl} alt={g.title} loading="lazy" />}
                        <span className="cinema-row-card-title">{g.title}</span>
                      </button>
                    ))}
                  </ArrowCarousel>
                </section>
              )}

              {showRows && !isExplore && favGames.length > 0 && (
                <section className="cinema-row">
                  <h3 className="cinema-row-title">Favoritos</h3>
                  <ArrowCarousel trackClassName="cinema-row-track" scrollStep={420}>
                    {favGames.slice(0, 12).map((g) => (
                      <button key={`cf-${g.id}`} type="button" className="cinema-row-card" onClick={() => openGameDetails(g)}>
                        {g.boxArtUrl && <img src={g.boxArtUrl} alt={g.title} loading="lazy" />}
                        <span className="cinema-row-card-title">{g.title}</span>
                      </button>
                    ))}
                  </ArrowCarousel>
                </section>
              )}

              {showRows && isExplore && horrorExplore.length > 0 && (
                <section className="cinema-row">
                  <h3 className="cinema-row-title">👻 Especial Terror &amp; Culto</h3>
                  <ArrowCarousel trackClassName="cinema-row-track" scrollStep={420}>
                    {horrorExplore.slice(0, 14).map((p) => (
                      <button key={`ch-${p.mergeGroupId || p.id}`} type="button" className="cinema-row-card" onClick={() => handleOpenCatalogPortModal(p)}>
                        {p.boxArtUrl && <img src={p.boxArtUrl} alt={p.title} loading="lazy" />}
                        <span className="cinema-row-card-title">{p.title}</span>
                      </button>
                    ))}
                  </ArrowCarousel>
                </section>
              )}

              {showRows && isExplore && eaExplore.length > 0 && (
                <section className="cinema-row">
                  <h3 className="cinema-row-title">🏆 Era Dorada EA</h3>
                  <ArrowCarousel trackClassName="cinema-row-track" scrollStep={420}>
                    {eaExplore.slice(0, 14).map((p) => (
                      <button key={`ce-${p.mergeGroupId || p.id}`} type="button" className="cinema-row-card" onClick={() => handleOpenCatalogPortModal(p)}>
                        {p.boxArtUrl && <img src={p.boxArtUrl} alt={p.title} loading="lazy" />}
                        <span className="cinema-row-card-title">{p.title}</span>
                      </button>
                    ))}
                  </ArrowCarousel>
                </section>
              )}
            </div>
          );
        })()}

        {/* Games Library Grid */}
        <div style={{ padding: curiosityToast ? '1.5rem 2rem 6.5rem' : '1.5rem 2rem 2.5rem' }}>
          {activeView === 'station' ? (
            <GameStation
              ref={stationRef}
              isTauri={isTauri}
              searchQuery={searchQuery}
              isGameRunning={isGameRunning}
              githubToken={settings.githubToken?.trim() || null}
              consoles={stationConsoles}
              onSelectConsole={(name) =>
                setActiveFilter(
                  name ? { type: 'console', id: name, name } : { type: 'all', id: 'all', name: 'Todos los Juegos' }
                )
              }
              version={stationVersion}
              onChooseConsoles={() => {
                setSettingsTab('consoles');
                setShowSettingsModal(true);
              }}
              onCountsChange={setStationCounts}
              onGameStarted={handleEmulatorStarted}
              onOpenNativePort={(title) => {
                setSearchQuery(title);
                void handleLoadPortCatalog();
              }}
              onOpenUrl={(url) => void handleOpenBrowser(url)}
            />
          ) : activeView === 'explore' ? (
            catalogLoading ? (
              <div className="empty-state"><h2 className="empty-title">Cargando catálogo de ports…</h2></div>
            ) : catalogError ? (
              <div className="empty-state"><h2 className="empty-title">No se pudo abrir Explorar Ports</h2><p className="empty-desc">{catalogError}</p></div>
            ) : (
              <>
                {filteredCatalogPorts.length === 0 && (
                  <div className="empty-state">
                    <Compass className="empty-icon" />
                    <h2 className="empty-title">Ningún port coincide</h2>
                    <p className="empty-desc">Prueba con otra búsqueda o quita algún filtro.</p>
                  </div>
                )}
                <div className="games-grid catalog-ports-grid">
                {filteredCatalogPorts.map((port) => {
                  const key = port.mergeGroupId || port.id;
                  const variantsCount = port.projectOptions?.length ?? 0;
                  const allPlatforms = Array.from(
                    new Set((port.projectOptions ?? [port]).flatMap((o) => o.supportedPlatforms || []))
                  );
                  return (
                  <article
                    className={`catalog-port-card is-poster-only`}
                    key={key}
                    data-pad-stop
                    role="button"
                    tabIndex={0}
                    aria-label={`Ficha de ${port.title}`}
                    onKeyDown={clickWithKeyboard}
                    onMouseEnter={countCardHover}
                    onClick={() => {
                      handleOpenCatalogPortModal(port);
                    }}
                  >
                    <div className="catalog-poster-frame">
                      {port.boxArtUrl && !coverErrors[key] ? (
                        <img
                          src={port.boxArtUrl}
                          alt={`Carátula de ${port.title}`}
                          className="catalog-poster-img"
                          loading="lazy"
                          onError={() => setCoverErrors((prev) => ({ ...prev, [key]: true }))}
                        />
                      ) : (
                        <div className="catalog-port-cover-placeholder">
                          <Gamepad2 size={42} />
                          <span>{port.title}</span>
                        </div>
                      )}

                      <span className="catalog-console-badge" title={port.originalPlatform}>
                        {getShortConsoleBadge(port.originalPlatform)}
                      </span>

                      <div className="catalog-top-right-badges">
                        <span className={`catalog-install-badge ${port.installed ? 'is-installed' : ''}`}>
                          {port.installed ? 'INSTALADO' : catalogStatusFilter !== 'pending' ? 'DISPONIBLE' : (port.projectOptions ?? [port]).every((option) => isOptionDead(option, catalogReleaseChecks)) ? 'CAÍDO' : 'PENDIENTE'}
                        </span>
                        {variantsCount > 1 && (
                          <span className="catalog-repos-badge">{variantsCount} repos</span>
                        )}
                      </div>

                      <div className="catalog-poster-title-scrim">
                        <h3>{port.title}</h3>
                      </div>

                      {/* Desktop Hover Overlay (hidden on touch/Android where tap opens modal directly) */}
                      <div className="catalog-poster-hover-sheet">
                        <span className="hover-sheet-project">{port.projectTitle}</span>
                        <span className="hover-sheet-meta">
                          {formatMethodName(port.method)}
                          {port.releaseYear ? ` · ${port.releaseYear}` : ''}
                        </span>
                        {allPlatforms.length > 0 && (
                          <div className="hover-sheet-os-row">
                            {allPlatforms.map((os) => (
                              <span key={os} className="hover-sheet-os-pill">{formatShortOsLabel(os)}</span>
                            ))}
                          </div>
                        )}
                        {port.synopsis && <p className="hover-sheet-synopsis">{port.synopsis}</p>}
                        <span className="hover-sheet-cta">
                          <Download size={13} /> Ver releases &amp; repos ({variantsCount > 1 ? variantsCount : 1})
                        </span>
                      </div>
                    </div>
                  </article>
                  );
                })}
              </div>
              </>
            )
          ) : (
            <>
              {games.length > 0 && (
                <div className="library-toolbar">
                  <div className="library-filter-pills">
                    <button
                      type="button"
                      className={`library-pill ${libraryQuickFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setLibraryQuickFilter('all')}
                    >
                      <Layers size={13} />
                      <span>Todos</span>
                    </button>
                    <button
                      type="button"
                      className={`library-pill ${libraryQuickFilter === 'favorites' ? 'active' : ''}`}
                      onClick={() => setLibraryQuickFilter('favorites')}
                    >
                      <Star size={13} />
                      <span>Favoritos ({visibleGames.filter((g) => favoriteGameIds.includes(g.id)).length})</span>
                    </button>
                    <button
                      type="button"
                      className={`library-pill ${libraryQuickFilter === 'recent' ? 'active' : ''}`}
                      onClick={() => setLibraryQuickFilter('recent')}
                    >
                      <Clock size={13} />
                      <span>Recientes ({visibleGames.filter((g) => Boolean(recentPlayedMap[g.id])).length})</span>
                    </button>
                    {(hiddenGamesCount > 0 || libraryQuickFilter === 'hidden') && (
                      <button
                        type="button"
                        className={`library-pill ${libraryQuickFilter === 'hidden' ? 'active' : ''}`}
                        onClick={() => setLibraryQuickFilter('hidden')}
                        title="Ver ejecutables ocultos y restaurarlos"
                      >
                        <EyeOff size={13} />
                        <span>Ocultos ({hiddenGamesCount})</span>
                      </button>
                    )}
                  </div>
                  <div className="explore-filter-item">
                    <ArrowUpDown size={14} color="#58a6ff" />
                    <label htmlFor="library-sort-select" style={{ fontWeight: 600, color: '#e2e8f0' }}>Orden:</label>
                    <select
                      id="library-sort-select"
                      className="explore-select"
                      value={librarySort}
                      onChange={(e) => setLibrarySort(e.target.value as LibrarySortOption)}
                    >
                      <option value="alpha-asc">Favoritos y A → Z</option>
                      <option value="alpha-desc">Alfabético (Z → A)</option>
                      <option value="recent">Jugados Recientemente</option>
                      <option value="year-desc">Año (Más Recientes)</option>
                      <option value="platform">Consola Original</option>
                    </select>
                  </div>
                </div>
              )}

              {games.length === 0 && !scanning && platformInfo.os !== 'android' ? (
                <div className="empty-state">
                  <FolderPlus className="empty-icon" />
                  <h2 className="empty-title">¿Dónde guardas tus ports?</h2>
                  <p className="empty-desc">
                    Elige la carpeta y PortStation reconocerá los juegos y buscará sus carátulas. Si todavía no tienes ninguno, descárgalo desde Explorar.
                  </p>
                  <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary" onClick={() => void handleAddFolder()}>
                      <FolderPlus size={15} /> Elegir carpeta
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => void handleLoadPortCatalog()}>
                      <Compass size={15} /> Explorar ports
                    </button>
                  </div>
                </div>
              ) : filteredGames.length === 0 ? (
                <div className="empty-state">
                  <Gamepad2 className="empty-icon" />
                  <h2 className="empty-title">Sin Juegos en Esta Vista</h2>
                  <p className="empty-desc">
                    No hay ports que coincidan con el filtro &quot;{activeFilter.name}&quot;
                    {libraryQuickFilter === 'favorites' ? ' en Favoritos' : libraryQuickFilter === 'recent' ? ' en Recientes' : ''}
                    {searchQuery ? ` y la búsqueda "${searchQuery}"` : ''}.
                  </p>
                  <button
                    className="btn btn-secondary"
                    onClick={() => {
                      setActiveFilter({ type: 'all', id: 'all', name: 'Todos los Juegos' });
                      setLibraryQuickFilter('all');
                      setSearchQuery('');
                    }}
                  >
                    Restablecer Filtros
                  </button>
                </div>
              ) : (
                <div className="games-grid">
                  {filteredGames.map((game) => {
                    const isFavorite = favoriteGameIds.includes(game.id);
                    const repoStatus = repoReleaseSummaries[game.id]?.status;
                    const isRepoDead = repoStatus === 'repo_not_found' || repoStatus === 'repo_unavailable_dmca';
                    const repoDeadReason = repoStatus === 'repo_unavailable_dmca' ? 'dmca' : isRepoDead ? '404' : null;
                    return (
                    <div
                      key={game.id}
                      data-pad-stop
                      role="button"
                      tabIndex={0}
                      aria-label={`Ficha de ${game.title}`}
                      onKeyDown={clickWithKeyboard}
                      className={`game-card ${isRepoDead ? 'is-repo-dead' : ''}`}
                      onMouseEnter={countCardHover}
                      onClick={() => {
                        openGameDetails(game);
                      }}
                    >
                      {/* Card Cover 3D Physical Media (Opens on hover) */}
                      <PhysicalMediaCard
                        game={game}
                        repoVersion={repoReleaseSummaries[game.id]?.latestVersion}
                        hasRepoUpdate={repoReleaseSummaries[game.id]?.status === 'update_available'}
                        isRepoDead={isRepoDead}
                        repoDeadReason={repoDeadReason}
                      />

                      {/* Card Details (Compact PortCave Style) */}
                      <div className="card-body-compact">
                        <div className="card-title-row">
                          <h3 className="card-title-compact" title={game.title}>
                            {game.title}
                          </h3>
                          <button
                            type="button"
                            className={`btn-hide-exe ${isGameHidden(game) ? 'is-hidden-state' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleHideGame(game);
                            }}
                            title={isGameHidden(game) ? 'Restaurar a la biblioteca' : 'Ocultar ejecutable (no es un juego)'}
                            aria-label={isGameHidden(game) ? 'Restaurar a la biblioteca' : 'Ocultar ejecutable'}
                          >
                            {isGameHidden(game) ? <Eye size={13} /> : <EyeOff size={13} />}
                          </button>
                          <button
                            type="button"
                            className={`btn-fav-star ${isFavorite ? 'is-favorite' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavoriteGame(game.id);
                            }}
                            title={isFavorite ? 'Quitar de favoritos' : 'Marcar como favorito'}
                            aria-label={isFavorite ? 'Quitar de favoritos' : 'Marcar como favorito'}
                          >
                            <Star size={14} fill={isFavorite ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                        <div className="card-footer-actions" onClick={(e) => e.stopPropagation()}>
                          {isAbandonware(game) ? (
                            <span className="card-status-badge-text is-abandonware" title="Juego descatalogado; la comunidad lo considera abandonware">ABANDON</span>
                          ) : game.method !== 'UNKNOWN' && (
                            <img
                              src={game.method === 'DECOMP_NATIVE' ? '/assets/branding/buttons/2k/tag_2k_completo.png' : '/assets/branding/buttons/2k/tag_2k_recompilado.png'}
                              alt={game.method === 'DECOMP_NATIVE' ? 'COMPLETO' : 'RECOMPILADO'}
                              className="card-status-badge"
                              title={game.method === 'DECOMP_NATIVE' ? 'Port Nativo Completo' : 'Recompilación Binaria'}
                            />
                          )}

                          <button
                            className="btn-launch-stone"
                            data-play
                            onClick={() => handleLaunch(game)}
                            title={`Jugar ${game.title}`}
                          >
                            <img
                              src="/assets/branding/buttons/2k/btn_2k_jugar_normal.png"
                              alt="JUGAR"
                              className="btn-stone-img normal"
                            />
                            <img
                              src="/assets/branding/buttons/2k/btn_2k_jugar_hover.png"
                              alt="JUGAR"
                              className="btn-stone-img hover"
                            />
                            <span className="cinema-play-pill"><Play size={13} fill="currentColor" /> Jugar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* PortCave Footer with Legal & Preservation Disclaimer */}
        <footer className="portcave-footer">
          <div className="portcave-footer-inner">
            {curiosityToast ? (
              <CuriosityToast
                curiosity={curiosityToast}
                onAnother={showAnotherAutoCuriosity}
                onDismiss={() => setCuriosityToast(null)}
                durationMs={(settings.curiosityDurationSeconds ?? 40) * 1000}
                size={settings.curiositySize ?? 'medium'}
                transitionMs={settings.curiosityAnimationMs ?? 400}
              />
            ) : <p className="disclaimer-text">
              PortStation no incluye ni distribuye juegos, ROMs ni BIOS. Las marcas y carátulas pertenecen a sus titulares.
            </p>}
            <button className="btn-link-legal" onClick={() => setShowLegalModal(true)}>
              <ShieldAlert size={13} /> Aviso legal y marcas
            </button>
          </div>
        </footer>
      </main>

      {/* ============================================================
          FICHA TÉCNICA MODAL
          ============================================================ */}
      {selectedGameForModal && (
        <div className="modal-backdrop" onClick={() => setSelectedGameForModal(null)}>
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="modal-header">
              <div className="modal-title-group">
                <h2 className="modal-title">{selectedGameForModal.title}</h2>
                <div className="modal-subtitle">
                  <span>{hasCommunityPort(selectedGameForModal) ? selectedGameForModal.projectTitle : (isAbandonware(selectedGameForModal) ? 'Abandonware' : 'Obra original')}</span>
                  <span className="dot-divider">•</span>
                  <span>{selectedGameForModal.originalPlatform}</span>
                  {selectedGameForModal.releaseYear && (
                    <>
                      <span className="dot-divider">•</span>
                      <span>{selectedGameForModal.releaseYear}</span>
                    </>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', position: 'relative' }}>
                <button
                  type="button"
                  className={`btn-hide-exe ${isGameHidden(selectedGameForModal) ? 'is-hidden-state' : ''}`}
                  style={{ width: '32px', height: '32px', opacity: 1 }}
                  onClick={() => toggleHideGame(selectedGameForModal, true)}
                  title={isGameHidden(selectedGameForModal) ? 'Restaurar a la biblioteca' : 'Ocultar ejecutable (no es un juego)'}
                >
                  {isGameHidden(selectedGameForModal) ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
                <button
                  type="button"
                  className={`btn-fav-star ${favoriteGameIds.includes(selectedGameForModal.id) ? 'is-favorite' : ''}`}
                  style={{ width: '32px', height: '32px' }}
                  onClick={() => toggleFavoriteGame(selectedGameForModal.id)}
                  title={favoriteGameIds.includes(selectedGameForModal.id) ? 'Quitar de favoritos' : 'Marcar como favorito'}
                >
                  <Star size={16} fill={favoriteGameIds.includes(selectedGameForModal.id) ? 'currentColor' : 'none'} />
                </button>
                <button
                  className="btn-close"
                  onClick={() => setSelectedGameForModal(null)}
                  title="Cerrar (Esc)"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Body: 2 Columns */}
            <div className="modal-body">
              {(() => {
                const st = repoReleaseSummaries[selectedGameForModal.id]?.status;
                if (st !== 'repo_not_found' && st !== 'repo_unavailable_dmca') return null;
                const q = encodeURIComponent(`"${selectedGameForModal.title}" OR "${selectedGameForModal.projectTitle}" (site:gitlab.com OR site:codeberg.org OR site:github.com)`);
                return (
                  <div className="modal-dead-repo-banner" style={{ gridColumn: '1 / -1' }}>
                    <span>
                      <strong>{st === 'repo_unavailable_dmca' ? '⚠️ Repositorio retirado por DMCA (451)' : '⚠️ Repositorio caído o eliminado (404/410)'}</strong>
                      {' — '}Tu copia local sigue funcionando, pero el enlace anterior ya no responde.
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.32rem 0.65rem', fontSize: '0.72rem' }}
                      onClick={() => handleOpenBrowser(`https://www.google.com/search?q=${q}`)}
                    >
                      <Search size={12} /> Buscar en GitLab / Codeberg / GitHub
                    </button>
                  </div>
                );
              })()}
              {/* Left Column: Cover & Physical Vault Container */}
              <div className="modal-left-col">
                {(() => {
                  const isPortTab = activeModalTab === 'port';
                  const currentVisualUrl = isPortTab
                    ? (selectedGameForModal.portArtUrl || selectedGameForModal.boxArtUrl)
                    : (selectedGameForModal.boxArtUrl || selectedGameForModal.portArtUrl);
                  const currentVisualKey = isPortTab
                    ? `port-${selectedGameForModal.id}`
                    : `game-${selectedGameForModal.id}`;

                  return (
                    <div className={`boxart-vault-container ${isPortTab ? 'mode-port' : 'mode-original'}`}>
                      {currentVisualUrl && !brokenImages[currentVisualKey] ? (
                        <img
                          key={currentVisualUrl}
                          src={currentVisualUrl}
                          alt=""
                          className={`boxart-vault-img ${isPortTab ? 'is-port-art' : 'is-box-art'}`}
                          referrerPolicy="no-referrer"
                          onError={() => {
                            setBrokenImages((prev) => ({ ...prev, [currentVisualKey]: true }));
                          }}
                        />
                      ) : (
                        <div className="boxart-vault-placeholder">
                          <Gamepad2 size={64} opacity={0.3} />
                          <span className="cover-fallback-title">{selectedGameForModal.title}</span>
                        </div>
                      )}

                      <div className={`vault-media-tag ${isPortTab ? 'tag-port' : ''}`}>
                        {isPortTab ? (
                          <>
                            <Cpu size={14} />
                            <span>Arte del Port · {selectedGameForModal.projectTitle}</span>
                          </>
                        ) : (
                          <>
                            {getPhysicalMedia(selectedGameForModal.originalPlatform).type === 'cartridge' ? (
                              <Save size={14} />
                            ) : (
                              <Disc size={14} />
                            )}
                            <span>Caja Original · {getPhysicalMedia(selectedGameForModal.originalPlatform).label}</span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Less-frequent actions live under one compact tools menu. */}
                <div className="game-tools-menu-wrap">
                  <button
                    className={`btn btn-secondary game-tools-trigger`}
                    onClick={() => {
                      setGameToolsOpen((open) => !open);
                    }}
                    aria-expanded={gameToolsOpen}
                    aria-haspopup="menu"
                  >
                    <Settings size={16} />
                    <span>Opciones del juego</span>
                    <ChevronDown size={14} />
                  </button>
                  {gameToolsOpen && (
                    <div className="game-tools-menu" role="menu" aria-label="Opciones del juego">
                      <button role="menuitem" onClick={() => { setGameToolsOpen(false); setArtworkModalGame(selectedGameForModal); }}>
                        <Sparkles size={15} /> Personalizar carátula y medios
                      </button>
                      <button role="menuitem" onClick={() => { setGameToolsOpen(false); setEditingGame(selectedGameForModal); }}>
                        <FileEdit size={15} /> Editar ficha y metadatos
                      </button>
                      <button role="menuitem" onClick={() => { setGameToolsOpen(false); handleChangeExe(selectedGameForModal); }}>
                        <FileEdit size={15} /> Cambiar ejecutable{platformInfo.os === 'windows' ? ' (.exe)' : platformInfo.os === 'macos' ? ' (.app)' : ''}
                      </button>
                      <button role="menuitem" onClick={() => { setGameToolsOpen(false); handleOpenGameFolder(selectedGameForModal); }}>
                        <FolderOpen size={15} /> Abrir carpeta del juego
                      </button>
                    </div>
                  )}
                </div>

                {/* Primary Launch & Executable Manager */}
                <div className="modal-actions-box">
                  <button
                    className="btn-crystal-launch-hero"
                    data-pad-first
                    onClick={() => handleLaunch(selectedGameForModal)}
                    title="Ejecutar port nativo"
                  >
                    <img
                      src="/assets/branding/buttons/2k/btn_2k_jugar_active.png"
                      alt="JUGAR AHORA"
                      className="crystal-btn-img normal"
                    />
                    <img
                      src="/assets/branding/buttons/2k/btn_2k_jugar_hover.png"
                      alt="JUGAR AHORA"
                      className="crystal-btn-img hover"
                    />
                  </button>

                  <div className="exe-info-card">
                    <div className="exe-info-header">
                      <span className="exe-label">Ejecutable asignado</span>
                    </div>
                    <div className="exe-path" title={selectedGameForModal.executablePath}>
                      {selectedGameForModal.executablePath}
                    </div>
                  </div>

                  {/* Security & Integrity Card (Multiplatform + VirusTotal) */}
                  <div className="security-audit-card">
                    <div className="security-audit-header">
                      <span className="security-label">
                        <Shield size={13} /> Integridad & Seguridad
                      </span>
                      {platformInfo && (
                        <span style={{ fontSize: '0.68rem', color: '#8b949e', textTransform: 'uppercase', fontWeight: 600 }}>
                          {platformInfo.os} · {platformInfo.arch}
                        </span>
                      )}
                    </div>

                    <div className="security-hash-row" title={exeHashes[selectedGameForModal.id] || 'Calculando hash...'}>
                      <span className="security-hash-code">
                        {exeHashes[selectedGameForModal.id] === 'ERROR'
                          ? 'No disponible (ejecutable no encontrado)'
                          : exeHashes[selectedGameForModal.id]
                          ? `${exeHashes[selectedGameForModal.id].slice(0, 16)}...${exeHashes[selectedGameForModal.id].slice(-8)}`
                          : 'Calculando SHA-256...'}
                      </span>
                      {exeHashes[selectedGameForModal.id] && exeHashes[selectedGameForModal.id] !== 'ERROR' && (
                        <button
                          className="security-btn-copy"
                          onClick={() => handleCopyHash(exeHashes[selectedGameForModal.id])}
                          title={copiedHash === exeHashes[selectedGameForModal.id] ? 'Copiado al portapapeles' : 'Copiar SHA-256'}
                        >
                          {copiedHash === exeHashes[selectedGameForModal.id] ? (
                            <Check size={13} color="#3fb950" />
                          ) : (
                            <Copy size={13} />
                          )}
                        </button>
                      )}
                    </div>

                    {/* VirusTotal status or verify trigger */}
                    {(() => {
                      const hash = exeHashes[selectedGameForModal.id];
                      const report = vtReports[selectedGameForModal.id];

                      if (vtLoading) {
                        return (
                          <div className="btn-vt-verify" style={{ opacity: 0.7 }}>
                            <RefreshCw size={13} className="spin" />
                            <span>Auditando en VirusTotal...</span>
                          </div>
                        );
                      }

                      if (report) {
                        // If no API key was provided or VT report was not found in API:
                        if (!report.found) {
                          return (
                            <div className="security-vt-badge is-clean" style={{ background: 'rgba(56, 139, 253, 0.1)', borderColor: 'rgba(56, 139, 253, 0.35)', color: '#79c0ff' }}>
                              <div className="security-vt-badge-title">
                                <span>🛡️ Análisis VirusTotal (Web)</span>
                                {report.permalink && (
                                  <button
                                    className="btn-vt-link"
                                    onClick={() => handleOpenBrowser(report.permalink!)}
                                    title="Ver o solicitar análisis completo en VirusTotal"
                                  >
                                    Abrir en web ↗
                                  </button>
                                )}
                              </div>
                              <div className="security-vt-badge-sub" style={{ color: '#c9d1d9' }}>
                                Consulta directa del binario por SHA-256 en VirusTotal. Haz clic en &quot;Abrir en web&quot; para ver los 70+ motores o solicitar un re-escaneo.
                              </div>
                            </div>
                          );
                        }

                        const verdict = getVirusTotalVerdict(report);
                        return (
                          <div className={`security-vt-badge ${verdict.tone}`}>
                            <div className="security-vt-badge-title">
                              <span>{verdict.title}</span>
                              {report.permalink && (
                                <button
                                  className="btn-vt-link"
                                  onClick={() => handleOpenBrowser(report.permalink!)}
                                  title="Ver análisis completo en VirusTotal"
                                >
                                  Reporte ↗
                                </button>
                              )}
                            </div>
                            <div className="security-vt-badge-sub">{verdict.detail}</div>
                          </div>
                        );
                      }

                      if (hash === 'ERROR') {
                        return (
                          <div style={{ fontSize: '0.74rem', color: '#f85149', marginTop: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <AlertTriangle size={13} />
                            <span>No se encontró el ejecutable en disco para calcular su SHA-256.</span>
                          </div>
                        );
                      }

                      return (
                        <button
                          className="btn-vt-verify"
                          disabled={!hash}
                          onClick={() => hash && handleCheckVirusTotal(hash, selectedGameForModal.id)}
                          title="Compara el SHA-256 de este binario con 70+ motores antivirus en VirusTotal"
                        >
                          <ShieldCheck size={14} />
                          <span>Auditar con VirusTotal</span>
                        </button>
                      );
                    })()}
                  </div>

                  {/* Per-Game CLI Arguments & Wine/Proton Options (Desktop) */}
                  {platformInfo.os !== 'android' && (
                    <details className="launch-options-card">
                      <summary className="launch-options-summary">
                        <Terminal size={13} />
                        <span>Opciones de lanzamiento</span>
                        <ChevronDown size={13} style={{ marginLeft: 'auto' }} />
                      </summary>
                      <div className="launch-options-body">
                        <label className="launch-option-label">
                          <span>Argumentos CLI opcionales</span>
                          <input
                            type="text"
                            className="settings-input"
                            placeholder="Ej: -fullscreen --vulkan"
                            value={gameLaunchOptions[selectedGameForModal.id]?.args || ''}
                            onChange={(e) =>
                              updateLaunchOptionsForGame(selectedGameForModal.id, { args: e.target.value })
                            }
                          />
                        </label>
                        {(platformInfo.os === 'linux' || platformInfo.os === 'macos') &&
                          /\.(?:exe|bat|cmd)$/i.test(selectedGameForModal.executablePath || '') && (
                          <div className="launch-option-wine-group">
                            <label className="launch-option-checkbox">
                              <input
                                type="checkbox"
                                checked={Boolean(gameLaunchOptions[selectedGameForModal.id]?.useWine)}
                                onChange={(e) =>
                                  updateLaunchOptionsForGame(selectedGameForModal.id, {
                                    useWine: e.target.checked,
                                  })
                                }
                              />
                              <span>Ejecutar .exe con Wine / Proton</span>
                            </label>
                            {gameLaunchOptions[selectedGameForModal.id]?.useWine && (
                              <input
                                type="text"
                                className="settings-input"
                                placeholder="Binario (por defecto: wine o ruta a proton)"
                                value={gameLaunchOptions[selectedGameForModal.id]?.wineBinary || ''}
                                onChange={(e) =>
                                  updateLaunchOptionsForGame(selectedGameForModal.id, {
                                    wineBinary: e.target.value,
                                  })
                                }
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </details>
                  )}

                  {/* Manual Catalog Linking (creates .portstation-project.json) */}
                  {platformInfo.os !== 'android' && (
                    <details className="launch-options-card">
                      <summary className="launch-options-summary">
                        <Link2 size={13} />
                        <span>Vincular / Cambiar ficha del catálogo</span>
                        <ChevronDown size={13} style={{ marginLeft: 'auto' }} />
                      </summary>
                      <div className="launch-options-body">
                        <select
                          className="settings-select"
                          style={{ fontSize: '0.78rem' }}
                          value={manualLinkProjectId}
                          onChange={(e) => setManualLinkProjectId(e.target.value)}
                          onFocus={() => void ensureCatalogLoadedSilently()}
                        >
                          <option value="">Selecciona una ficha del catálogo…</option>
                          {[...catalogPorts]
                            .sort((a, b) => a.title.localeCompare(b.title, 'es'))
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.title} ({p.projectTitle})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ width: '100%', fontSize: '0.78rem', padding: '0.45rem' }}
                          disabled={!manualLinkProjectId || linkingManualProject}
                          onClick={() => void handleManualLinkToProject(selectedGameForModal, manualLinkProjectId)}
                        >
                          {linkingManualProject ? 'Vinculando…' : 'Guardar vínculo y re-escanear'}
                        </button>
                      </div>
                    </details>
                  )}
                </div>
              </div>

              {/* Right Column: Tabbed Technical Sheet */}
              <div className="modal-right-col">
                {/* Tabs Switcher */}
                <div className="tabs-header">
                  <button
                    className={`tab-btn ${activeModalTab === 'original' ? 'active' : ''}`}
                    onClick={() => setActiveModalTab('original')}
                  >
                    <Gamepad2 size={16} /> La Obra Original {padState.activated && <kbd className="pad-tab-hint">LB</kbd>}
                  </button>
                  {hasCommunityPort(selectedGameForModal) && <button
                    className={`tab-btn ${activeModalTab === 'port' ? 'active' : ''}`}
                    onClick={() => setActiveModalTab('port')}
                  >
                    <Cpu size={16} /> El Port (Recomp / Decomp) {padState.activated && <kbd className="pad-tab-hint">RB</kbd>}
                  </button>}
                </div>

                {/* Tab 1: Obra Original */}
                {activeModalTab === 'original' && (
                  <div className="tab-pane">
                    <div className="info-grid">
                      <div className="info-card">
                        <div className="info-card-label">
                          <Code2 size={14} /> Desarrollador Original
                        </div>
                        <div className="info-card-value">
                          {selectedGameForModal.developer || 'No especificado'}
                        </div>
                      </div>

                      <div className="info-card">
                        <div className="info-card-label">
                          <Calendar size={14} /> Año de Lanzamiento
                        </div>
                        <div className="info-card-value">
                          {selectedGameForModal.releaseYear || 'Desconocido'}
                        </div>
                      </div>

                      <div className="info-card">
                        <div className="info-card-label">
                          <Layers size={14} /> Plataformas Originales
                        </div>
                        <div className="info-card-value">
                          {selectedGameForModal.originalPlatform}
                        </div>
                      </div>
                    </div>

                    <div className="synopsis-card">
                      <h4 className="section-title">Sinopsis & Contexto Histórico</h4>
                      <p className="synopsis-text">
                        {selectedGameForModal.synopsis ||
                          'Sinopsis no disponible en el registro base de datos local.'}
                      </p>
                    </div>

                    {/* Preservation Dossier Table */}
                    {(() => {
                      const hltb = HLTB_DATA[selectedGameForModal.id];
                      const memorial = getDeveloperHistory(selectedGameForModal.developer) || selectedGameForModal.inMemoriam;
                      return (
                        <>
                          <div className="preservation-table-wrap">
                            <table className="preservation-table">
                              <tbody>
                                <tr>
                                  <th>Archivo / Ejecutable</th>
                                  <td>{selectedGameForModal.executablePath.split(/[\\/]/).pop()}</td>
                                </tr>
                                <tr>
                                  <th>Tamaño del Medio</th>
                                  <td>{hltb?.size ?? 'Sin dato'}</td>
                                </tr>
                                <tr>
                                  <th>Consola de Origen</th>
                                  <td>{selectedGameForModal.originalPlatform}</td>
                                </tr>
                                <tr>
                                  <th>Región</th>
                                  <td>{hltb?.region ?? 'Sin dato'}</td>
                                </tr>
                                <tr>
                                  <th>Género</th>
                                  <td>{hltb?.genre ?? 'Sin dato'}</td>
                                </tr>
                                <tr>
                                  <th>Publisher / Editorial</th>
                                  <td>{hltb?.publisher ?? 'Sin dato'}</td>
                                </tr>
                                <tr>
                                  <th>Desarrollador</th>
                                  <td>{selectedGameForModal.developer || 'No especificado'}</td>
                                </tr>
                                <tr>
                                  <th>Año de Lanzamiento</th>
                                  <td>{selectedGameForModal.releaseYear || 'Desconocido'}</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>

                          {/* In Memoriam Tribute (Defunct Studio) */}
                          {memorial && <StudioMemorial memorial={memorial} onOpenUrl={(url) => void handleOpenBrowser(url)} />}
                        </>
                      );
                    })()}

                    {/* SubGames Collection */}
                    {selectedGameForModal.subGames && selectedGameForModal.subGames.length > 0 && (
                      <div className="subgames-container">
                        <div className="subgames-header-bar">
                          <h4 className="section-title">
                            Colección Incluida ({selectedGameForModal.subGames.length} Títulos)
                          </h4>
                          <span className="subgames-hint">
                            Preservación histórica unificada en este port
                          </span>
                        </div>
                        <div className="subgames-list">
                          {selectedGameForModal.subGames.map((sub, idx) => {
                            const subMediaType =
                              sub.mediaType ||
                              getPhysicalMedia(selectedGameForModal.originalPlatform).type;
                            return (
                              <div key={idx} className="subgame-card">
                                <div className="subgame-card-main">
                                  <div className={`subgame-cover-wrapper media-${subMediaType}`}>
                                    {sub.boxArtUrl && !brokenImages[`sub-${selectedGameForModal.id}-${idx}`] ? (
                                      <img
                                        src={sub.boxArtUrl}
                                        alt=""
                                        className="subgame-cover-img"
                                        referrerPolicy="no-referrer"
                                        onError={() => {
                                          setBrokenImages((prev) => ({
                                            ...prev,
                                            [`sub-${selectedGameForModal.id}-${idx}`]: true,
                                          }));
                                        }}
                                      />
                                    ) : (
                                      <div className="subgame-cover-fallback">
                                        {subMediaType === 'cartridge' ? (
                                          <Save size={24} opacity={0.6} />
                                        ) : (
                                          <Disc size={24} opacity={0.6} />
                                        )}
                                      </div>
                                    )}
                                    <div
                                      className="subgame-media-pill"
                                      title={subMediaType === 'cartridge' ? 'Cartucho Original' : 'Disco Óptico'}
                                    >
                                      {subMediaType === 'cartridge' ? <Save size={10} /> : <Disc size={10} />}
                                      <span>{subMediaType === 'cartridge' ? 'Cartucho' : 'Disco'}</span>
                                    </div>
                                  </div>

                                  <div className="subgame-content">
                                    <div className="subgame-header">
                                      <span className="subgame-badge">Volumen {idx + 1}</span>
                                      <h5 className="subgame-title">{sub.title}</h5>
                                      {sub.releaseYear && (
                                        <span className="subgame-year">({sub.releaseYear})</span>
                                      )}
                                    </div>
                                    {sub.synopsis && (
                                      <p className="subgame-synopsis">{sub.synopsis}</p>
                                    )}
                                  </div>
                                </div>

                                {sub.screenshots && sub.screenshots.length > 0 && (
                                  <div className="subgame-screenshots-section">
                                    <div className="subgame-screenshots-header">
                                      <ImageIcon size={12} />
                                      <span>Vistas del Juego & Capturas</span>
                                    </div>
                                    <div className="subgame-screenshots-strip">
                                      {sub.screenshots.map((sUrl, sIdx) => (
                                        <div key={sIdx} className="subgame-screenshot-item">
                                          <img
                                            src={sUrl}
                                            alt={`${sub.title} screenshot ${sIdx + 1}`}
                                            className="subgame-screenshot-img"
                                            referrerPolicy="no-referrer"
                                            loading="lazy"
                                          />
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 2: El Port (Recomp) */}
                {activeModalTab === 'port' && hasCommunityPort(selectedGameForModal) && (
                  <div className="tab-pane">
                    {/* Creator & Open-Source Credit Box */}
                    <div className="creator-credit-card">
                      <div className="creator-credit-header">
                        <div className="creator-avatar-wrap">
                          {selectedGameForModal.authorAvatarUrl ? (
                            <img
                              src={selectedGameForModal.authorAvatarUrl}
                              alt={selectedGameForModal.author || 'Author'}
                              className="creator-avatar-img"
                            />
                          ) : (
                            <div className="creator-avatar-fallback">
                              <GithubIcon size={24} />
                            </div>
                          )}
                          <span className="creator-github-badge" title="Creador verificado en GitHub">
                            <GithubIcon size={12} />
                          </span>
                        </div>
                        <div className="creator-meta">
                          <span className="creator-role-tag">Creador & Comunidad Open Source</span>
                          <h4 className="creator-name">
                            {selectedGameForModal.author || 'Comunidad Open Source'}
                          </h4>
                          <span className="creator-project-tag">
                            Proyecto: {selectedGameForModal.projectTitle}
                          </span>
                        </div>
                      </div>
                      <p className="creator-manifesto">
                        Este port nativo es el resultado del trabajo de ingeniería inversa, decompilación y preservación liderado por sus autores. PortStation reconoce su esfuerzo y proporciona enlaces directos a sus repositorios oficiales.
                      </p>
                      {selectedGameForModal.repositoryUrl && (
                        <div className="creator-actions">
                          <button
                            className="btn btn-github"
                            onClick={() => handleOpenBrowser(selectedGameForModal.repositoryUrl)}
                          >
                            <GithubIcon size={16} /> {getRepoHostLabel(selectedGameForModal.repositoryUrl)} <ExternalLink size={14} />
                          </button>
                        </div>
                      )}
                      {selectedGameForModal.repositoryUrl && (
                        <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                          <button
                            className="btn btn-secondary"
                            disabled={checkingUpdates}
                            onClick={() => handleCheckGitHubUpdates(selectedGameForModal)}
                            title="Consulta las cinco releases recientes del repositorio; no descarga archivos"
                          >
                            <RefreshCw size={15} className={checkingUpdates ? 'spin' : ''} />
                            {checkingUpdates ? 'Consultando GitHub…' : 'Comprobar actualizaciones'}
                          </button>

                          {updateCheck?.projectId === selectedGameForModal.id && (
                            <div style={{ marginTop: '0.85rem', color: '#d8dee9', fontSize: '0.9rem' }}>
                              {updateCheck.result.status !== 'no_releases' && (
                                <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginBottom: '0.65rem' }}>
                                  <div style={{ flex: '1 1 180px', padding: '0.6rem 0.7rem', borderRadius: 6, background: 'rgba(34,197,94,0.10)', border: '1px solid rgba(34,197,94,0.35)' }}>
                                    <small style={{ display: 'block', color: '#86efac', marginBottom: '0.2rem' }}>VERSIÓN INSTALADA</small>
                                    <strong style={{ color: updateCheck.result.current_version ? '#86efac' : '#b6c0ce' }}>
                                      {updateCheck.result.current_version || 'No registrada'}
                                    </strong>
                                  </div>
                                  <div style={{ flex: '1 1 180px', padding: '0.6rem 0.7rem', borderRadius: 6, background: 'rgba(250,204,21,0.10)', border: '1px solid rgba(250,204,21,0.35)' }}>
                                    <small style={{ display: 'block', color: '#fde047', marginBottom: '0.2rem' }}>ÚLTIMA RELEASE</small>
                                    <strong style={{ color: '#fde047' }}>{updateCheck.result.latest_version || 'Sin releases'}</strong>
                                  </div>
                                </div>
                              )}
                              <p style={{ margin: '0 0 0.4rem', fontWeight: 700, color: updateCheck.result.status === 'up_to_date' ? '#86efac' : updateCheck.result.status === 'update_available' ? '#fde047' : '#d8dee9' }}>
                                {updateCheck.result.status === 'up_to_date' && 'Estás al día'}
                                {updateCheck.result.status === 'update_available' && 'Hay una versión más reciente'}
                                {updateCheck.result.status === 'comparison_unavailable' && 'No se pudo comparar con las releases recientes'}
                                {updateCheck.result.status === 'installed_version_unknown' && 'Registra la versión instalada para compararla'}
                                {updateCheck.result.status === 'no_releases' && 'El repositorio no tiene releases publicadas'}
                              </p>
                              {updateCheck.result.status === 'installed_version_unknown' && (
                                <p style={{ margin: '0 0 0.6rem', color: '#aab4c3' }}>
                                  No se conoce la versión instalada; puede haber una actualización, pero no se puede confirmar todavía.
                                </p>
                              )}
                              {updateCheck.result.status === 'comparison_unavailable' && (
                                <p style={{ margin: '0 0 0.6rem', color: '#aab4c3' }}>
                                  La versión instalada no aparece entre las cinco releases consultadas. Revisa el historial del proyecto.
                                </p>
                              )}
                              {(updateCheck.result.status === 'installed_version_unknown' || updateCheck.result.status === 'comparison_unavailable') && (
                                <div style={{ display: 'flex', gap: '0.5rem', margin: '0.6rem 0', flexWrap: 'wrap' }}>
                                  <input
                                    value={installedVersionDraft}
                                    onChange={(event) => setInstalledVersionDraft(event.target.value)}
                                    placeholder="Versión instalada (ej. v0.5.6)"
                                    aria-label="Versión instalada del port"
                                    style={{ flex: '1 1 220px', minWidth: 0, padding: '0.55rem', borderRadius: 5 }}
                                  />
                                  <button
                                    className="btn btn-secondary"
                                    disabled={!installedVersionDraft.trim() || checkingUpdates}
                                    onClick={() => {
                                      try {
                                        localStorage.setItem(`portstation_installed_version_${selectedGameForModal.id}`, installedVersionDraft.trim());
                                      } catch {
                                        // Continue with this comparison for the current session.
                                      }
                                      void handleCheckGitHubUpdates(selectedGameForModal, true);
                                    }}
                                  >
                                    Guardar y comparar
                                  </button>
                                </div>
                              )}
                              {updateCheck.result.releases.slice(0, showReleaseHistory ? 5 : 1).map((release) => (
                                <div key={release.tag_name} style={{ marginTop: '0.65rem', padding: '0.65rem', background: 'rgba(0,0,0,0.18)', borderRadius: 6 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center' }}>
                                    <span><strong>{release.name || release.tag_name}</strong>{release.prerelease ? ' · Pre-release' : ''}</span>
                                    <button className="btn-link" onClick={() => handleOpenBrowser(release.url)}>Ver release ↗</button>
                                  </div>
                                  {release.published_at && (
                                    <small style={{ color: '#9aa6b5' }}>{new Date(release.published_at).toLocaleDateString()}</small>
                                  )}
                                  {release.assets.length > 0 && (() => {
                                    const targetOs: 'windows' | 'linux' | 'macos' | 'android' =
                                      platformInfo.os === 'linux' || platformInfo.os === 'macos' || platformInfo.os === 'android'
                                        ? platformInfo.os
                                        : 'windows';
                                    const grouped = groupReleaseAssets(
                                      release.assets,
                                      targetOs,
                                      platformInfo.arch
                                    );
                                    return (
                                      <div className="release-assets-box">
                                        {/* Recommended assets for user's OS */}
                                        {grouped.recommended.length > 0 && (
                                          <div>
                                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#7ee787', marginBottom: '0.3rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                              <Sparkles size={12} /> RECOMENDADO PARA TU SISTEMA ({platformInfo.os.toUpperCase()} {platformInfo.arch})
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                              {grouped.recommended.map((asset) => (
                                                <div key={asset.name} className="release-asset-card is-recommended">
                                                  <div style={{ minWidth: 0, flex: 1 }}>
                                                    <div className="release-asset-name">{asset.name}</div>
                                                    <div className="release-asset-meta">{(asset.size / 1024 / 1024).toFixed(1)} MB</div>
                                                  </div>
                                                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                                    <button
                                                      className="btn-link"
                                                      style={{ fontSize: '0.72rem', color: '#58a6ff' }}
                                                      onClick={() => handleOpenBrowser(asset.download_url)}
                                                      title="Descargar este archivo"
                                                    >
                                                      <Download size={12} /> Descargar
                                                    </button>
                                                    <button
                                                      className="btn-vt-link"
                                                      onClick={() => handleOpenBrowser(getVirusTotalUrlSearch(asset.download_url || (asset as any).browser_download_url || ''))}
                                                      title="Analizar la URL de descarga de este archivo en VirusTotal"
                                                    >
                                                      <Shield size={12} /> Escanear URL
                                                    </button>
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}

                                        {/* Other platform assets (collapsible) */}
                                        {grouped.otherPlatforms.length > 0 && (
                                          <div>
                                            <button
                                              className="release-collapsible-trigger"
                                              onClick={() => setShowOtherPlatformAssets((prev) => !prev)}
                                            >
                                              <ChevronRight size={13} style={{ transform: showOtherPlatformAssets ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
                                              <span>{showOtherPlatformAssets ? 'Ocultar' : 'Ver'} otros sistemas ({grouped.otherPlatforms.length})</span>
                                            </button>
                                            {showOtherPlatformAssets && (
                                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.35rem' }}>
                                                {grouped.otherPlatforms.map((asset) => (
                                                  <div key={asset.name} className="release-asset-card">
                                                    <div style={{ minWidth: 0, flex: 1 }}>
                                                      <div className="release-asset-name" style={{ color: '#c9d1d9' }}>{asset.name}</div>
                                                      <div className="release-asset-meta">{(asset.size / 1024 / 1024).toFixed(1)} MB</div>
                                                    </div>
                                                    <button
                                                      className="btn-link"
                                                      style={{ fontSize: '0.72rem' }}
                                                      onClick={() => handleOpenBrowser(asset.download_url)}
                                                    >
                                                      <Download size={12} /> Descargar
                                                    </button>
                                                  </div>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        {/* Auxiliary / Checksum / Source assets (collapsible) */}
                                        {grouped.auxiliary.length > 0 && (
                                          <div>
                                            <button
                                              className="release-collapsible-trigger"
                                              onClick={() => setShowAuxiliaryAssets((prev) => !prev)}
                                            >
                                              <ChevronRight size={13} style={{ transform: showAuxiliaryAssets ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
                                              <span>{showAuxiliaryAssets ? 'Ocultar' : 'Ver'} archivos auxiliares / checksums ({grouped.auxiliary.length})</span>
                                            </button>
                                            {showAuxiliaryAssets && (
                                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.25rem', opacity: 0.75 }}>
                                                {grouped.auxiliary.map((asset) => (
                                                  <div key={asset.name} style={{ fontSize: '0.75rem', display: 'flex', justifyContent: 'space-between', color: '#8b949e' }}>
                                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{asset.name}</span>
                                                    <span>{(asset.size / 1024 / 1024).toFixed(1)} MB</span>
                                                  </div>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </div>
                              ))}
                              {updateCheck.result.releases.length > 1 && (
                                <button
                                  className="btn-link"
                                  style={{ marginTop: '0.5rem' }}
                                  onClick={() => setShowReleaseHistory((show) => !show)}
                                >
                                  {showReleaseHistory ? 'Ocultar releases anteriores' : `Ver ${Math.min(updateCheck.result.releases.length - 1, 4)} releases anteriores`}
                                </button>
                              )}
                              <small style={{ display: 'block', marginTop: '0.6rem', color: '#8d99a9' }}>
                                Consultado {new Date(updateCheck.checkedAt).toLocaleString()}. La respuesta se conserva localmente durante 24 horas.
                              </small>
                              <button
                                className="btn-link"
                                style={{ marginTop: '0.35rem' }}
                                disabled={checkingUpdates}
                                onClick={() => handleCheckGitHubUpdates(selectedGameForModal, true)}
                              >
                                Consultar ahora
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="info-grid">
                      <div className="info-card">
                        <div className="info-card-label">
                          <Cpu size={14} /> Método de Preservación
                        </div>
                        <div className="info-card-value">
                          <span className="badge-method">
                            {formatMethodName(selectedGameForModal.method)}
                          </span>
                        </div>
                      </div>

                      <div className="info-card">
                        <div className="info-card-label">
                          <Sparkles size={14} /> Equipo Responsable
                        </div>
                        <div className="info-card-value">
                          {selectedGameForModal.author || 'Comunidad Open Source'}
                        </div>
                      </div>
                    </div>

                    {selectedGameForModal.technicalNotes && (
                      <div className="notes-card">
                        <h4 className="section-title">Arquitectura y Notas Técnicas</h4>
                        <p className="notes-text">{selectedGameForModal.technicalNotes}</p>
                      </div>
                    )}

                    {selectedGameForModal.features && selectedGameForModal.features.length > 0 && (
                      <div className="features-card">
                        <h4 className="section-title">Mejoras y Características del Port</h4>
                        <ul className="features-list">
                          {selectedGameForModal.features.map((feat, idx) => (
                            <li key={idx} className="feature-item">
                              <span className="feature-bullet">✓</span>
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          CATALOG PORT DETAILS & RELEASES MODAL
          ============================================================ */}
      {selectedCatalogPort && (
        <div className="modal-backdrop" onClick={() => setSelectedCatalogPort(null)}>
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="modal-header">
              <div className="modal-title-group">
                <h2 className="modal-title">{selectedCatalogPort.title}</h2>
                <div className="modal-subtitle">
                  <span>{selectedCatalogPort.projectTitle}</span>
                  <span className="dot-divider">•</span>
                  <span>{selectedCatalogPort.originalPlatform}</span>
                  {selectedCatalogPort.releaseYear && (
                    <>
                      <span className="dot-divider">•</span>
                      <span>{selectedCatalogPort.releaseYear}</span>
                    </>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', position: 'relative' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-collection-picker-trigger"
                  onClick={() => {
                    const key = selectedCatalogPort.mergeGroupId || selectedCatalogPort.id;
                    setOpenCollectionPickerFor((prev) => (prev === key ? null : key));
                  }}
                  title="Añadir o quitar de tus colecciones"
                >
                  <FolderHeart size={14} /> <span>Colección</span>
                </button>
                {openCollectionPickerFor === (selectedCatalogPort.mergeGroupId || selectedCatalogPort.id) && (
                  <div className="collection-picker-popover" onClick={(e) => e.stopPropagation()}>
                    {collections.length === 0 ? (
                      <small style={{ color: '#94a3b8' }}>Crea una colección en Explorar Ports (+ Nueva).</small>
                    ) : (
                      collections.map((col) => {
                        const key = selectedCatalogPort.mergeGroupId || selectedCatalogPort.id;
                        const checked = col.gameIds.includes(key);
                        return (
                          <label key={col.id} className="collection-picker-row">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleGameInCollection(col.id, key)}
                            />
                            <span>{col.emoji} {col.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
                <button
                  className="btn-close"
                  onClick={() => setSelectedCatalogPort(null)}
                  title="Cerrar (Esc)"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Body: 2 Columns */}
            <div className="modal-body">
              {/* Left Column: Cover & Actions */}
              <div className="modal-left-col">
                <div className="boxart-vault-container mode-port">
                  {selectedCatalogPort.boxArtUrl && !brokenImages[`catalog-${selectedCatalogPort.id}`] ? (
                    <img
                      src={selectedCatalogPort.boxArtUrl}
                      alt={selectedCatalogPort.title}
                      className="boxart-vault-img is-box-art"
                      onError={() => setBrokenImages((prev) => ({ ...prev, [`catalog-${selectedCatalogPort.id}`]: true }))}
                    />
                  ) : (
                    <div className="boxart-vault-placeholder">
                      <Gamepad2 size={64} opacity={0.3} />
                      <span className="cover-fallback-title">{selectedCatalogPort.title}</span>
                    </div>
                  )}
                  <div className="vault-media-tag tag-port">
                    <Cpu size={14} />
                    <span>{formatMethodName(selectedCatalogPort.method)}</span>
                  </div>
                </div>

                {/* Status & Quick Action Box */}
                <div className="modal-actions-box">
                  {(() => {
                    const matchingGame = games.find((g) => g.id === selectedCatalogPort.gameId || g.id === selectedCatalogPort.id);
                    if (matchingGame) {
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%' }}>
                          <button
                            className="btn-crystal-launch-hero"
                            onClick={() => {
                              setSelectedCatalogPort(null);
                              handleLaunch(matchingGame);
                            }}
                            title="Ejecutar port nativo"
                          >
                            <img
                              src="/assets/branding/buttons/2k/btn_2k_jugar_active.png"
                              alt="JUGAR AHORA"
                              className="crystal-btn-img normal"
                            />
                            <img
                              src="/assets/branding/buttons/2k/btn_2k_jugar_hover.png"
                              alt="JUGAR AHORA"
                              className="crystal-btn-img hover"
                            />
                          </button>
                          <button
                            className="btn btn-secondary"
                            style={{ width: '100%', fontSize: '0.8rem', padding: '0.5rem' }}
                            onClick={() => {
                              setSelectedCatalogPort(null);
                              openGameDetails(matchingGame);
                            }}
                          >
                            <Gamepad2 size={14} /> Abrir en Biblioteca
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
                        <div className="settings-platform-badge" style={{ justifyContent: 'center', width: '100%' }}>
                          {isOptionPending(selectedCatalogPort, catalogReleaseChecks) ? <><AlertTriangle size={14} /> Sin descarga por ahora</> : <><Sparkles size={14} /> Port Disponible para Descarga</>}
                        </div>
                        {catalogDownloaded[selectedCatalogPort.id] && (
                          <>
                            {platformInfo.os !== 'android' && isExtractablePackagePath(catalogDownloadedPaths[selectedCatalogPort.id]) && (
                              <button
                                className="btn btn-primary"
                                style={{ width: '100%', fontSize: '0.8rem', padding: '0.5rem' }}
                                disabled={extractingCatalogId === selectedCatalogPort.id}
                                onClick={() => void handleExtractCatalogPackage(selectedCatalogPort)}
                              >
                                <Archive size={14} /> {extractingCatalogId === selectedCatalogPort.id ? 'Extrayendo…' : 'Extraer en Biblioteca'}
                              </button>
                            )}
                            <button
                              className="btn btn-secondary"
                              style={{ width: '100%', fontSize: '0.8rem', padding: '0.5rem' }}
                              onClick={() => handleOpenCatalogDownloadFolder(selectedCatalogPort)}
                            >
                              <FolderOpen size={14} /> {platformInfo.os === 'android' ? 'Abrir Descargas de Android' : 'Abrir carpeta de descargas'}
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {selectedCatalogPort.repositoryUrl && (
                  <button
                    className="btn btn-github"
                    style={{ width: '100%' }}
                    onClick={() => handleOpenBrowser(selectedCatalogPort.repositoryUrl)}
                  >
                    <GithubIcon size={16} /> {getRepoHostLabel(selectedCatalogPort.repositoryUrl)} <ExternalLink size={14} />
                  </button>
                )}
              </div>

              {/* Right Column: Details & Releases */}
              <div className="modal-right-col" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {/* Project Overview */}
                <div>
                  {(selectedCatalogPort.projectOptions?.length ?? 0) > 1 && (
                    <div className="catalog-repos-section">
                      <span className="catalog-repos-header">
                        Repositorios disponibles ({selectedCatalogPort.projectOptions!.length}) · primero los de {deviceOsLabel}
                      </span>
                      <div className="catalog-repos-list">
                        {sortOptionsForDevice(selectedCatalogPort.projectOptions!).map((option, optIdx) => {
                          const rc = catalogReleaseChecks[option.id];
                          const latestRel = rc?.releases?.[0];
                          const dead = isOptionDead(option, catalogReleaseChecks);
                          const isSelected = option.id === selectedCatalogPort.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              className={`catalog-repo-option-row ${isSelected ? 'is-selected' : ''} ${dead ? 'is-dead' : ''} ${option.supportedPlatforms?.length && !option.supportedPlatforms.includes(deviceOs) ? 'is-other-os' : ''}`}
                              onClick={() => handleSelectCatalogProject(option.id)}
                            >
                              <div className="catalog-repo-option-main">
                                <strong>{option.projectTitle}</strong>
                                <small>{option.author || 'Comunidad'}</small>
                              </div>
                              <div className="catalog-repo-option-badges">
                                {(option.supportedPlatforms ?? []).map((os) => (
                                  <span key={os} className={`hover-sheet-os-pill ${os === deviceOs ? 'is-device' : ''}`}>{formatShortOsLabel(os)}</span>
                                ))}
                                {option.installed && <span className="repo-opt-pill is-installed">Instalado</span>}
                                {dead ? (
                                  <span className="repo-opt-pill is-dead">Caído</span>
                                ) : latestRel ? (
                                  <span className="repo-opt-pill is-version">
                                    {latestRel.tag_name}
                                    {latestRel.published_at ? ` · ${new Date(latestRel.published_at).toLocaleDateString()}` : ''}
                                  </span>
                                ) : optIdx === 0 ? (
                                  <span className="repo-opt-pill is-top">Recomendado</span>
                                ) : null}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                    <span className="creator-role-tag">Proyecto Port</span>
                    <span style={{ fontSize: '0.82rem', color: '#8b949e' }}>por {selectedCatalogPort.author || 'Comunidad'}</span>
                  </div>
                  <h3 style={{ margin: '0 0 0.5rem 0', color: '#f0f6fc', fontSize: '1.15rem' }}>
                    {selectedCatalogPort.projectTitle}
                  </h3>
                  {selectedCatalogPort.synopsis && (
                    <p style={{ color: '#c9d1d9', fontSize: '0.85rem', lineHeight: 1.5, margin: 0 }}>
                      {selectedCatalogPort.synopsis}
                    </p>
                  )}
                  {selectedCatalogPort.technicalNotes && (
                    <div style={{ marginTop: '0.75rem', padding: '0.6rem 0.75rem', background: 'rgba(56, 139, 253, 0.08)', border: '1px solid rgba(56, 139, 253, 0.25)', borderRadius: 6, fontSize: '0.8rem', color: '#79c0ff' }}>
                      <strong style={{ display: 'block', marginBottom: '0.2rem' }}>Notas técnicas:</strong>
                      {selectedCatalogPort.technicalNotes}
                    </div>
                  )}
                </div>

                {selectedCatalogPort.subGames && selectedCatalogPort.subGames.length > 0 && (
                  <details className="catalog-supported-games" open>
                    <summary>
                      <span>Juegos incluidos ({selectedCatalogPort.subGames.length})</span>
                      <ChevronDown size={15} />
                    </summary>
                    <p>Cada título requiere su ROM set compatible. PortStation no distribuye archivos de juego.</p>
                    <ul>
                      {selectedCatalogPort.subGames.map((game) => (
                        <li key={game.id}>
                          <span>{game.title}</span>
                          <small>{game.originalPlatform}{game.releaseYear ? ` · ${game.releaseYear}` : ''}</small>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {selectedCatalogPort.supportedGames && selectedCatalogPort.supportedGames.length > 0 && (
                  <details className="catalog-supported-games" key={selectedCatalogPort.id} open={selectedCatalogPort.supportedGames.length <= 12}>
                    <summary>
                      <span>Juegos compatibles ({selectedCatalogPort.supportedGames.length})</span>
                      <ChevronDown size={15} />
                    </summary>
                    <p>Compatibilidad declarada por el proyecto. Revisa las notas para conocer las copias y actualizaciones necesarias; PortStation no distribuye archivos de juego.</p>
                    <ul>
                      {selectedCatalogPort.supportedGames.map((game) => (
                        <li key={game.id}>
                          <span>{game.title}</span>
                          <small>
                            {[game.originalPlatform, game.releaseYear, game.version, game.status].filter(Boolean).join(' · ')}
                            {game.notes ? ` · ${game.notes}` : ''}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {/* GitHub Releases & Downloads Section */}
                <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <h4 style={{ margin: 0, fontSize: '0.95rem', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <Download size={16} /> Releases Oficiales & Descargas
                    </h4>
                    <button
                      className="btn btn-secondary"
                      style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                      disabled={catalogReleaseLoading === selectedCatalogPort.id}
                      onClick={() => handleLoadCatalogReleases(selectedCatalogPort)}
                    >
                      <RefreshCw size={13} className={catalogReleaseLoading === selectedCatalogPort.id ? 'spin' : ''} />
                      <span>{catalogReleaseLoading === selectedCatalogPort.id ? 'Consultando…' : 'Refrescar'}</span>
                    </button>
                  </div>

                  {/* Feedback Message */}
                  {catalogDownloadMessages[selectedCatalogPort.id] && (
                    <div
                      style={{
                        padding: '0.65rem 0.85rem',
                        borderRadius: 6,
                        marginBottom: '0.75rem',
                        fontSize: '0.8rem',
                        background: catalogDownloaded[selectedCatalogPort.id] ? 'rgba(46, 160, 67, 0.15)' : 'rgba(248, 81, 73, 0.15)',
                        border: `1px solid ${catalogDownloaded[selectedCatalogPort.id] ? 'rgba(46, 160, 67, 0.35)' : 'rgba(248, 81, 73, 0.35)'}`,
                        color: catalogDownloaded[selectedCatalogPort.id] ? '#7ee787' : '#ff7b72',
                        wordBreak: 'break-word'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <span style={{ flex: '1 1 200px' }}>{catalogDownloadMessages[selectedCatalogPort.id]}</span>
                        {catalogDownloaded[selectedCatalogPort.id] && (
                          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', flexShrink: 0 }}>
                            {platformInfo.os !== 'android' && isExtractablePackagePath(catalogDownloadedPaths[selectedCatalogPort.id]) && (
                              <button
                                className="btn btn-primary"
                                style={{ fontSize: '0.72rem', padding: '0.25rem 0.55rem' }}
                                disabled={extractingCatalogId === selectedCatalogPort.id}
                                onClick={() => void handleExtractCatalogPackage(selectedCatalogPort)}
                              >
                                <Archive size={12} /> {extractingCatalogId === selectedCatalogPort.id ? 'Extrayendo…' : 'Extraer en Biblioteca'}
                              </button>
                            )}
                            <button
                              className="btn btn-secondary"
                              style={{ fontSize: '0.72rem', padding: '0.25rem 0.55rem' }}
                              onClick={() => handleOpenCatalogDownloadFolder(selectedCatalogPort)}
                            >
                              <FolderOpen size={12} /> {platformInfo.os === 'android' ? 'Abrir Descargas' : 'Abrir carpeta'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* VirusTotal result of the downloaded package */}
                  {downloadScans[selectedCatalogPort.id] && (() => {
                    const scan = downloadScans[selectedCatalogPort.id];
                    const tone = scan.state === 'clean' ? 'is-clean' : scan.state === 'flagged' ? 'is-warning' : 'is-neutral';
                    return (
                      <div className={`security-vt-badge ${tone}`} role="status" style={{ marginBottom: '0.75rem' }}>
                        <div className="security-vt-badge-title" style={{ gap: '0.5rem' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                            {isScanRunning(scan)
                              ? <RefreshCw size={13} className="spin" />
                              : scan.state === 'clean' ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                            {describeDownloadScan(scan)}
                          </span>
                          <button className="btn-vt-link" onClick={() => handleOpenBrowser(scan.permalink)}>
                            Reporte ↗
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Releases Content */}
                  {catalogReleaseLoading === selectedCatalogPort.id && !catalogReleaseChecks[selectedCatalogPort.id] ? (
                    <div style={{ textAlign: 'center', padding: '2rem 1rem', color: '#8b949e' }}>
                      <RefreshCw size={24} className="spin" style={{ margin: '0 auto 0.65rem auto', display: 'block', color: '#58a6ff' }} />
                      <p style={{ margin: 0, fontSize: '0.85rem' }}>Consultando las releases y binarios del repositorio…</p>
                    </div>
                  ) : catalogReleaseChecks[selectedCatalogPort.id] ? (
                    (catalogReleaseChecks[selectedCatalogPort.id].status === 'repo_not_found' ||
                      catalogReleaseChecks[selectedCatalogPort.id].status === 'repo_unavailable_dmca') ? (
                      <div className="modal-dead-repo-banner" style={{ marginBottom: 0 }}>
                        <span>
                          <strong>
                            {catalogReleaseChecks[selectedCatalogPort.id].status === 'repo_unavailable_dmca'
                              ? '⚠️ Repositorio retirado por DMCA (HTTP 451)'
                              : '⚠️ Repositorio caído o movido (HTTP 404/410)'}
                          </strong>
                          {' — '}Si usas una versión anterior de la app, sincroniza el catálogo desde <strong>Configuración → Actualizaciones</strong> para actualizar enlaces movidos (ej. GitLab).
                        </span>
                      </div>
                    ) : catalogReleaseChecks[selectedCatalogPort.id].releases.length === 0 ? (
                      <div style={{ padding: '1rem', background: 'rgba(255,255,255,0.03)', borderRadius: 6, textAlign: 'center', color: '#8b949e', fontSize: '0.85rem' }}>
                        Este repositorio no tiene releases binarias publicadas aún.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        {(() => {
                          const releases = catalogReleaseChecks[selectedCatalogPort.id].releases;
                          const incompatible = releases.filter((release) => !releaseFitsDevice(release)).length;
                          if (incompatible === 0) return null;
                          const none = incompatible === releases.length;
                          const alternative = none
                            ? sortOptionsForDevice(selectedCatalogPort.projectOptions ?? []).find(
                                (option) =>
                                  option.id !== selectedCatalogPort.id &&
                                  option.supportedPlatforms?.includes(deviceOs) &&
                                  !isOptionDead(option, catalogReleaseChecks)
                              )
                            : undefined;
                          return (
                            <div className={`release-device-note ${none ? 'is-warning' : ''}`}>
                              <span>
                                {none && <AlertTriangle size={14} />}
                                {none
                                  ? `Este proyecto no tiene descarga para ${deviceOsLabel} en sus últimas versiones.`
                                  : `Se muestran las versiones con descarga para ${deviceOsLabel}.`}
                              </span>
                              <div>
                                {alternative && (
                                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSelectCatalogProject(alternative.id)}>
                                    Usar {alternative.projectTitle}
                                  </button>
                                )}
                                <button type="button" className="btn-link" aria-expanded={showIncompatibleReleases} onClick={() => setShowIncompatibleReleases((prev) => !prev)}>
                                  {showIncompatibleReleases ? 'Ocultar' : 'Ver'} las de otros sistemas ({incompatible})
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                        {deviceReleasesFirst(catalogReleaseChecks[selectedCatalogPort.id].releases)
                          .filter((release) => showIncompatibleReleases || releaseFitsDevice(release))
                          .map((release) => {
                          const grouped = groupReleaseAssets(
                            release.assets,
                            deviceOs,
                            platformInfo.arch
                          );
                          const osLabel =
                            platformInfo.os === 'windows'
                              ? 'Windows'
                              : platformInfo.os === 'linux'
                              ? 'Linux / SteamOS'
                              : platformInfo.os === 'android'
                              ? 'Android'
                              : 'macOS';

                          return (
                            <div key={release.tag_name} style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, padding: '0.85rem' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', flexWrap: 'wrap', gap: '0.35rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                  <strong style={{ color: '#f0f6fc', fontSize: '0.88rem' }}>{release.name || release.tag_name}</strong>
                                  {release.prerelease && (
                                    <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.35rem', borderRadius: 4, background: 'rgba(210, 153, 34, 0.2)', color: '#d29922', border: '1px solid rgba(210, 153, 34, 0.4)' }}>
                                      Pre-release
                                    </span>
                                  )}
                                  {release.published_at && (
                                    <small style={{ color: '#8b949e', fontSize: '0.72rem' }}>
                                      {new Date(release.published_at).toLocaleDateString()}
                                    </small>
                                  )}
                                </div>
                                <button
                                  className="btn-link"
                                  style={{ fontSize: '0.75rem', color: '#58a6ff' }}
                                  onClick={() => handleOpenBrowser(release.url)}
                                >
                                  {getRepoHostLabel(release.url || selectedCatalogPort.repositoryUrl).replace('Repositorio en ', 'Ver en ')} <ExternalLink size={11} />
                                </button>
                              </div>

                              {/* Recommended Binaries for active OS */}
                              {grouped.recommended.length > 0 ? (
                                <div>
                                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#7ee787', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                    <Sparkles size={12} /> RECOMENDADO PARA {osLabel.toUpperCase()} ({platformInfo.arch})
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                                    {grouped.recommended.map((asset) => {
                                      const assetUrl = asset.download_url || (asset as any).browser_download_url || '';
                                      const isDownloading = downloadingCatalogAsset === `${selectedCatalogPort.id}:${asset.name}`;

                                      return (
                                        <div key={asset.name} className="release-asset-card is-recommended">
                                          <div style={{ minWidth: '170px', flex: '1 1 170px' }}>
                                            <div className="release-asset-name">{asset.name}</div>
                                            <div className="release-asset-meta">{(asset.size / 1024 / 1024).toFixed(1)} MB</div>
                                          </div>
                                          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexShrink: 0, flexWrap: 'wrap' }}>
                                            <button
                                              className="catalog-zip-download catalog-zip-windows"
                                              style={{ width: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.78rem', fontWeight: 600 }}
                                              disabled={downloadingCatalogAsset !== null}
                                              onClick={() => void handleDownloadCatalogZip(selectedCatalogPort, asset as GitHubReleaseAsset, release.tag_name)}
                                              title={`Descargar ${asset.name}`}
                                            >
                                              <Download size={13} />
                                              <span>{isDownloading ? 'Descargando…' : 'Descargar'}</span>
                                            </button>
                                            <button
                                              className="btn-vt-verify"
                                              style={{ width: 'auto', padding: '0.4rem 0.65rem', fontSize: '0.75rem' }}
                                              onClick={() => handleOpenBrowser(getVirusTotalUrlSearch(assetUrl))}
                                              title="Auditar o escanear la URL de descarga directa en VirusTotal"
                                            >
                                              <Shield size={13} />
                                              <span>Escanear URL</span>
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              ) : null}

                              {/* Other platform assets */}
                              {grouped.otherPlatforms.length > 0 && (
                                <div style={{ marginTop: '0.5rem' }}>
                                  <button
                                    className="release-collapsible-trigger"
                                    onClick={() => setShowOtherCatalogAssets((prev) => ({ ...prev, [release.tag_name]: !prev[release.tag_name] }))}
                                  >
                                    <ChevronDown size={13} style={{ transform: showOtherCatalogAssets[release.tag_name] ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
                                    <span>Otros sistemas operativos y plataformas ({grouped.otherPlatforms.length})</span>
                                  </button>

                                  {showOtherCatalogAssets[release.tag_name] && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.4rem' }}>
                                      {grouped.otherPlatforms.map((asset) => {
                                        const assetUrl = asset.download_url || (asset as any).browser_download_url || '';
                                        return (
                                          <div key={asset.name} className="release-asset-card" style={{ opacity: 0.85 }}>
                                            <div style={{ minWidth: '170px', flex: '1 1 170px' }}>
                                              <div className="release-asset-name" style={{ fontSize: '0.75rem' }}>{asset.name}</div>
                                              <div className="release-asset-meta">{(asset.size / 1024 / 1024).toFixed(1)} MB</div>
                                            </div>
                                            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexShrink: 0, flexWrap: 'wrap' }}>
                                              <button
                                                className="catalog-zip-download"
                                                style={{ width: 'auto', padding: '0.3rem 0.6rem', fontSize: '0.72rem' }}
                                                disabled={downloadingCatalogAsset !== null}
                                                onClick={() => void handleDownloadCatalogZip(selectedCatalogPort, asset as GitHubReleaseAsset, release.tag_name)}
                                              >
                                                <Download size={11} /> Descargar
                                              </button>
                                              <button
                                                className="btn-vt-verify"
                                                style={{ width: 'auto', padding: '0.3rem 0.5rem', fontSize: '0.7rem' }}
                                                onClick={() => handleOpenBrowser(getVirusTotalUrlSearch(assetUrl))}
                                                title="Escanear en VirusTotal"
                                              >
                                                <Shield size={11} />
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )
                  ) : (
                    <div style={{ textAlign: 'center', padding: '1.5rem', color: '#8b949e', fontSize: '0.85rem' }}>
                      <p>Haz clic en &quot;Refrescar&quot; para consultar las releases oficiales.</p>
                    </div>
                  )}
                </div>

                {(() => {
                  const saga = findSaga(selectedCatalogPort);
                  const openKey = selectedCatalogPort.mergeGroupId || selectedCatalogPort.id;
                  const related = saga
                    ? groupedCatalogPorts.filter((port) => (port.mergeGroupId || port.id) !== openKey && matchesSaga(saga.id, port))
                    : [];
                  if (!saga || related.length === 0) return null;
                  return (
                    <section className="catalog-saga">
                      <div className="catalog-saga-header">
                        <h4>Más de {saga.name}</h4>
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() => {
                            setSelectedCatalogPort(null);
                            setActiveView('explore');
                            setSearchQuery('');
                            setExploreCollectionFilter(`saga-${saga.id}`);
                            setCatalogTargetFilter('all');
                            setCatalogPlatformFilter('all');
                            setCatalogStatusFilter('all');
                          }}
                        >
                          Ver la saga ({related.length + 1})
                        </button>
                      </div>
                      <div className="catalog-saga-track">
                        {related.map((port) => (
                          <button key={port.mergeGroupId || port.id} type="button" className="catalog-saga-card" onClick={() => handleOpenCatalogPortModal(port)}>
                            {port.boxArtUrl ? <img src={port.boxArtUrl} alt="" loading="lazy" /> : <span className="catalog-saga-empty"><Gamepad2 size={22} /></span>}
                            <span>{port.title}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}
      {showSettingsModal && (
        <div className="modal-backdrop" onClick={() => setShowSettingsModal(false)}>
          <div className="settings-modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="settings-modal-header">
              <h3 className="settings-modal-title">
                <Settings size={18} /> Configuración de PortStation
              </h3>
              <button className="btn-close" onClick={() => setShowSettingsModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="settings-tabs-bar" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'library'}
                className={`settings-tab-btn ${settingsTab === 'library' ? 'active' : ''}`}
                onClick={() => setSettingsTab('library')}
              >
                <FolderOpen size={14} /> Biblioteca
              </button>
              {hasStation && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === 'consoles'}
                  className={`settings-tab-btn ${settingsTab === 'consoles' ? 'active' : ''}`}
                  onClick={() => setSettingsTab('consoles')}
                >
                  <Gamepad2 size={14} /> Consolas
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'covers'}
                className={`settings-tab-btn ${settingsTab === 'covers' ? 'active' : ''}`}
                onClick={() => setSettingsTab('covers')}
              >
                <Sparkles size={14} /> Carátulas
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'appearance'}
                className={`settings-tab-btn ${settingsTab === 'appearance' ? 'active' : ''}`}
                onClick={() => setSettingsTab('appearance')}
              >
                <Palette size={14} /> Apariencia
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'updates'}
                className={`settings-tab-btn ${settingsTab === 'updates' ? 'active' : ''}`}
                onClick={() => setSettingsTab('updates')}
              >
                <RefreshCw size={14} /> Actualizaciones
                {batchHealthReport && batchHealthReport.dead.length > 0 && (
                  <span style={{ color: '#f87171', fontWeight: 800 }}>({batchHealthReport.dead.length})</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'security'}
                className={`settings-tab-btn ${settingsTab === 'security' ? 'active' : ''}`}
                onClick={() => setSettingsTab('security')}
              >
                <ShieldCheck size={14} /> Seguridad y claves
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'shortcuts'}
                className={`settings-tab-btn ${settingsTab === 'shortcuts' ? 'active' : ''}`}
                onClick={() => setSettingsTab('shortcuts')}
              >
                <Keyboard size={14} /> Atajos
              </button>
            </div>

            <div className="settings-modal-body">
              {settingsTab === 'updates' && (<>
              {/* Multiplatform System Indicator */}
              <div className="settings-section" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div className="settings-label">Tu sistema</div>
                    
                  </div>
                  <div className="settings-platform-badge">
                    <Cpu size={14} />
                    <span>{platformInfo.displayName || `${platformInfo.os.toUpperCase()} (${platformInfo.arch})`}</span>
                  </div>
                </div>
              </div>

              {/* PortStation Launcher Update Section (Multiplatform Git Update Scan) */}
              <div className="settings-section" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <label className="settings-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      <Sparkles size={15} color="#38bdf8" /> Actualizar PortStation
                    </label>
                    <p className="settings-desc">
                      Busca en GitHub la versión para tu sistema.{' '}
                      <button type="button" className="news-link" onClick={() => setShowNews(true)}>Ver novedades</button>
                    </p>
                  </div>
                  <div className="app-update-version-chips">
                    <span className="chip-current">Instalado: v{appUpdateResult?.currentVersion ?? APP_VERSION}</span>
                    {appUpdateResult?.latestVersion && (
                      <span className="chip-latest">Último: {appUpdateResult.latestVersion}</span>
                    )}
                  </div>
                </div>

                <div style={{ marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', whiteSpace: 'nowrap' }}
                      disabled={checkingAppUpdate}
                      onClick={() => void handleCheckAppUpdate(true)}
                    >
                      <RefreshCw size={14} className={checkingAppUpdate ? 'spin' : ''} />
                      <span>{checkingAppUpdate ? 'Buscando…' : 'Buscar actualización'}</span>
                    </button>
                  </div>
                  <details className="settings-advanced">
                    <summary>Avanzado: repositorio de actualizaciones</summary>
                    <input
                      type="text"
                      className="settings-input"
                      style={{ flex: '1 1 280px' }}
                      value={settings.appRepositoryUrl || ''}
                      placeholder="https://github.com/arsdaemonia-design/PortStation"
                      onChange={(e) => setSettings({ ...settings, appRepositoryUrl: e.target.value })}
                    />
                  </details>

                  {appUpdateError && (
                    <div className="app-update-card" style={{ borderColor: 'rgba(239, 68, 68, 0.4)', background: 'rgba(30, 15, 15, 0.7)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171', fontSize: '0.8rem', fontWeight: 600 }}>
                        <AlertTriangle size={16} /> Error al escanear: {appUpdateError}
                      </div>
                    </div>
                  )}

                  {appUpdateResult && (
                    <div className={`app-update-card ${appUpdateResult.status === 'update_available' ? 'is-available' : appUpdateResult.status === 'up_to_date' ? 'is-clean' : ''}`}>
                      {appUpdateResult.status === 'update_available' ? (
                        <>
                          <div className="app-update-meta-row">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <Sparkles size={18} color="#38bdf8" />
                              <strong style={{ color: '#38bdf8', fontSize: '0.95rem' }}>
                                ¡Nueva versión {appUpdateResult.latestVersion} disponible!
                              </strong>
                            </div>
                            {appUpdateResult.publishedAt && (
                              <small style={{ color: '#94a3b8', fontSize: '0.72rem' }}>
                                Publicado: {new Date(appUpdateResult.publishedAt).toLocaleDateString()}
                              </small>
                            )}
                          </div>

                          {/* Recommended Asset for Active OS */}
                          {appUpdateResult.recommendedAsset ? (
                            <div className="app-update-recommended-card">
                              <div className="app-update-recommended-info">
                                <span className="app-update-recommended-badge">
                                  <Sparkles size={11} /> Recomendado para tu sistema ({appUpdateResult.platform.displayName})
                                </span>
                                <span className="app-update-recommended-filename">
                                  {appUpdateResult.recommendedAsset.name}
                                </span>
                                <span className="app-update-recommended-size">
                                  {(appUpdateResult.recommendedAsset.sizeBytes / (1024 * 1024)).toFixed(1)} MB · Binario nativo verificado
                                </span>
                              </div>
                              <button
                                className="app-update-download-btn"
                                disabled={installingAppUpdate}
                                onClick={() => {
                                  const asset = appUpdateResult.recommendedAsset!;
                                  if (canInstallAppUpdateInPlace(asset)) void handleInstallAppUpdate(asset);
                                  else void handleOpenBrowser(asset.downloadUrl);
                                }}
                                title={canInstallAppUpdateInPlace(appUpdateResult.recommendedAsset) ? 'Actualizar y reiniciar PortStation' : `Descargar ${appUpdateResult.recommendedAsset.name}`}
                              >
                                {canInstallAppUpdateInPlace(appUpdateResult.recommendedAsset) ? <RefreshCw size={15} /> : <Download size={15} />}
                                <span>
                                  {installingAppUpdate
                                    ? 'Preparando actualización…'
                                    : canInstallAppUpdateInPlace(appUpdateResult.recommendedAsset)
                                    ? 'Actualizar y reiniciar'
                                    : 'Descargar'}
                                </span>
                              </button>
                            </div>
                          ) : (
                            <p style={{ color: '#94a3b8', fontSize: '0.78rem', margin: 0 }}>
                              Revisa la lista inferior para descargar el binario para tu arquitectura.
                            </p>
                          )}

                          {/* Release Notes Collapsible */}
                          {appUpdateResult.releaseNotes && (
                            <div>
                              <button
                                type="button"
                                onClick={() => setShowAppChangelog(!showAppChangelog)}
                                style={{ background: 'none', border: 'none', color: '#58a6ff', fontSize: '0.75rem', cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                              >
                                {showAppChangelog ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                <span>{showAppChangelog ? 'Ocultar notas de la versión' : 'Ver notas de la versión (Changelog)'}</span>
                              </button>
                              {showAppChangelog && (
                                <div className="app-update-changelog-preview">
                                  {appUpdateResult.releaseNotes}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Multiplatform Tab Selector */}
                          <div style={{ marginTop: '0.4rem' }}>
                            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#cbd5e1', marginBottom: '0.35rem' }}>
                              Descargas para Otras Plataformas
                            </div>
                            <div className="app-update-tabs-header">
                              <button
                                className={`app-update-tab ${selectedPlatformTab === 'windows' ? 'is-active' : ''}`}
                                onClick={() => setSelectedPlatformTab('windows')}
                              >
                                <Monitor size={13} /> Windows <span className="app-update-tab-count">{appUpdateResult.windowsAssets.length}</span>
                              </button>
                              <button
                                className={`app-update-tab ${selectedPlatformTab === 'linux' ? 'is-active' : ''}`}
                                onClick={() => setSelectedPlatformTab('linux')}
                              >
                                <Cpu size={13} /> Linux / Steam Deck <span className="app-update-tab-count">{appUpdateResult.linuxAssets.length}</span>
                              </button>
                              <button
                                className={`app-update-tab ${selectedPlatformTab === 'android' ? 'is-active' : ''}`}
                                onClick={() => setSelectedPlatformTab('android')}
                              >
                                <Smartphone size={13} /> Android <span className="app-update-tab-count">{appUpdateResult.androidAssets.length}</span>
                              </button>
                              <button
                                className={`app-update-tab ${selectedPlatformTab === 'macos' ? 'is-active' : ''}`}
                                onClick={() => setSelectedPlatformTab('macos')}
                              >
                                <Sparkles size={13} /> macOS <span className="app-update-tab-count">{appUpdateResult.macosAssets.length}</span>
                              </button>
                            </div>

                            <p style={{ color: '#94a3b8', fontSize: '0.72rem', lineHeight: 1.45, margin: '0.45rem 0' }}>
                              Windows puede actualizarse y reiniciarse desde aquí cuando la release incluya el ejecutable verificado. En Linux/macOS descarga el paquete y reemplaza el ejecutable con la app cerrada; en Android instala el APK y confirma el aviso del sistema.
                            </p>

                            <div className="app-update-assets-list">
                              {(() => {
                                const currentTabAssets =
                                  selectedPlatformTab === 'windows'
                                    ? appUpdateResult.windowsAssets
                                    : selectedPlatformTab === 'linux'
                                    ? appUpdateResult.linuxAssets
                                    : selectedPlatformTab === 'android'
                                    ? appUpdateResult.androidAssets
                                    : appUpdateResult.macosAssets;

                                if (currentTabAssets.length === 0) {
                                  return (
                                    <div style={{ color: '#64748b', fontSize: '0.75rem', padding: '0.5rem 0' }}>
                                      No hay paquetes compilados para esta plataforma en la release {appUpdateResult.latestVersion}.
                                    </div>
                                  );
                                }

                                return currentTabAssets.map((asset) => (
                                  <div className="app-update-asset-item" key={asset.downloadUrl}>
                                    <div className="app-update-asset-details">
                                      <span className="app-update-asset-name">{asset.name}</span>
                                      <div className="app-update-asset-meta">
                                        <span>{(asset.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
                                        {asset.isRecommended && (
                                          <span style={{ color: '#38bdf8', fontWeight: 700 }}>· RECOMENDADO</span>
                                        )}
                                      </div>
                                    </div>
                                    <button
                                      className="app-update-asset-download"
                                      disabled={installingAppUpdate}
                                      onClick={() => {
                                        if (canInstallAppUpdateInPlace(asset)) void handleInstallAppUpdate(asset);
                                        else void handleOpenBrowser(asset.downloadUrl);
                                      }}
                                      title={canInstallAppUpdateInPlace(asset) ? 'Actualizar y reiniciar PortStation' : `Descargar ${asset.name}`}
                                    >
                                      {canInstallAppUpdateInPlace(asset) ? <RefreshCw size={13} /> : <Download size={13} />}
                                      {canInstallAppUpdateInPlace(asset) ? 'Actualizar' : 'Descargar'}
                                    </button>
                                  </div>
                                ));
                              })()}
                            </div>
                          </div>
                        </>
                      ) : appUpdateResult.status === 'up_to_date' ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                          <Check size={18} color="#34d399" />
                          <div style={{ fontSize: '0.82rem', color: '#e2e8f0' }}>
                            <strong>PortStation está actualizado</strong> a la última versión (<strong>v{appUpdateResult.currentVersion}</strong>) para {appUpdateResult.platform.displayName}.
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                          <Shield size={18} color="#38bdf8" style={{ flexShrink: 0, marginTop: '2px' }} />
                          <div style={{ fontSize: '0.78rem', color: '#94a3b8', lineHeight: 1.45 }}>
                            <strong style={{ color: '#e2e8f0', display: 'block', marginBottom: '0.2rem' }}>
                              Repositorio conectado: {settings.appRepositoryUrl || 'GitHub'}
                            </strong>
                            No se encontraron releases publicadas aún. Cuando compiles y publiques tu release en GitHub con etiquetas como <code>v0.2.0</code> y subas los archivos para Windows (<code>.exe</code>/<code>.msi</code>), Linux (<code>.AppImage</code>) o Android (<code>.apk</code>), PortStation los ofrecerá aquí en un clic.
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Remote Port Catalog Sync Section */}
              <div className="settings-section" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <label className="settings-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      <Database size={15} color="#34d399" /> Catálogo Remoto de Ports (ports_db.json)
                    </label>
                    <p className="settings-desc">
                      Sincroniza nuevos juegos y reglas de escaneo directamente desde GitHub sin requerir una nueva versión de la aplicación.
                    </p>
                  </div>
                  <div className="app-update-version-chips">
                    <span className="chip-current" style={{ borderColor: 'rgba(52, 211, 153, 0.4)', color: '#34d399' }}>
                      Catálogo: v{catalogInfo?.catalogVersion ?? '2.5.2'}
                    </span>
                    <span className="chip-latest" style={{ background: 'rgba(52, 211, 153, 0.1)', color: '#a7f3d0' }}>
                      {catalogInfo?.totalProjects ?? catalogPorts.length ?? 0} fichas de juego en el catálogo
                    </span>
                  </div>
                </div>

                <div style={{ marginTop: '0.65rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      className="btn btn-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', whiteSpace: 'nowrap' }}
                      disabled={catalogSyncing}
                      onClick={() => void handleSyncCatalog()}
                    >
                      <RefreshCw size={14} className={catalogSyncing ? 'spin' : ''} />
                      <span>{catalogSyncing ? 'Sincronizando catálogo...' : 'Sincronizar Catálogo desde GitHub'}</span>
                    </button>
                    <span style={{ fontSize: '0.75rem', color: '#8b949e' }}>
                      Rama: <code>main</code> · Repositorio: <code>{settings.appRepositoryUrl || 'arsdaemonia-design/PortStation'}</code>
                    </span>
                  </div>

                  {catalogSyncError && (
                    <div className="app-update-card" style={{ borderColor: 'rgba(239, 68, 68, 0.4)', background: 'rgba(30, 15, 15, 0.7)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171', fontSize: '0.8rem', fontWeight: 600 }}>
                        <AlertTriangle size={16} /> Error al sincronizar catálogo: {catalogSyncError}
                      </div>
                    </div>
                  )}

                  {catalogSyncResult && !catalogSyncError && (
                    <div className="app-update-card is-clean" style={{ padding: '0.65rem 0.85rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#34d399', fontSize: '0.82rem' }}>
                        <Check size={16} />
                        <span>{catalogSyncResult.message}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Batch Updates & Dead Repos Checker */}
              <div className="settings-section">
                <label className="settings-label">🔄 Salud &amp; Actualizaciones de Repositorios</label>
                <p className="settings-desc">
                  Comprueba actualizaciones disponibles y detecta repositorios caídos (404 / 410 / DMCA 451) en tu biblioteca o en todo el catálogo.
                </p>
                <div className="batch-update-panel">
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                      disabled={batchCheckingUpdates}
                      onClick={() => void handleBatchCheckUpdates('library')}
                    >
                      <RefreshCw size={14} className={batchCheckingUpdates ? 'spin' : ''} />
                      <span>{batchCheckingUpdates ? 'Comprobando…' : 'Comprobar Mi Biblioteca'}</span>
                    </button>
                    <button
                      className="btn btn-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                      disabled={batchCheckingUpdates}
                      onClick={() => void handleBatchCheckUpdates('catalog')}
                      title="Audita las URLs únicas del catálogo para encontrar repos caídos o movidos"
                    >
                      <Database size={14} />
                      <span>Auditar Todo el Catálogo</span>
                    </button>
                  </div>
                  {batchProgress && (
                    <div style={{ marginTop: '0.4rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#8b949e', marginBottom: '0.25rem' }}>
                        <span>{batchProgress.currentTitle ? `Consultando: ${batchProgress.currentTitle}` : 'Consultando...'}</span>
                        <span>{batchProgress.current} / {batchProgress.total}</span>
                      </div>
                      <div className="batch-progress-track">
                        <div className="batch-progress-fill" style={{ width: `${(batchProgress.current / batchProgress.total) * 100}%` }} />
                      </div>
                    </div>
                  )}
                  {batchHealthReport && (
                    <>
                      <div className="repo-health-summary">
                        <span className="repo-health-chip">Revisados: {batchHealthReport.checked}</span>
                        <span className="repo-health-chip is-ok">Activos: {batchHealthReport.active}</span>
                        <span className="repo-health-chip is-update">Con update: {batchHealthReport.updates}</span>
                        {batchHealthReport.noReleases > 0 && (
                          <span className="repo-health-chip">Sin releases: {batchHealthReport.noReleases}</span>
                        )}
                        <span className={`repo-health-chip ${batchHealthReport.dead.length > 0 ? 'is-dead' : 'is-ok'}`}>
                          Caídos / DMCA: {batchHealthReport.dead.length}
                        </span>
                      </div>
                      {batchHealthReport.rateLimited && (
                        <div style={{ marginTop: '0.45rem', fontSize: '0.75rem', color: '#fbbf24' }}>
                          Límite de API alcanzado (HTTP 403/429). Configura un Token PAT en la pestaña <strong>Seguridad y claves</strong> para auditar sin límite.
                        </div>
                      )}
                      {batchHealthReport.dead.length > 0 && (
                        <div className="dead-repos-list">
                          {batchHealthReport.dead.map((d) => {
                            const query = encodeURIComponent(`"${d.title}" OR "${d.projectTitle}" (site:gitlab.com OR site:codeberg.org OR site:github.com)`);
                            return (
                              <div key={d.id} className="dead-repo-row">
                                <div className="dead-repo-info">
                                  <strong>
                                    {d.status === 'repo_unavailable_dmca' ? 'DMCA (451)' : '404 / 410'} · {d.title}
                                  </strong>
                                  <small>{d.repositoryUrl}</small>
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem', whiteSpace: 'nowrap' }}
                                  onClick={() => handleOpenBrowser(`https://www.google.com/search?q=${query}`)}
                                >
                                  <Search size={12} /> Buscar en GitLab / Codeberg / GitHub
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
              </>)}

              {settingsTab === 'library' && (<>
              {platformInfo.os === 'android' ? (
                <div className="settings-section">
                  <label className="settings-label">📱 Modo Android (Detección y Lanzamiento de APKs)</label>
                  <p className="settings-desc">
                    En Android no necesitas registrar carpetas. Cuando descargas e instalas el <code>.apk</code> de un port en tu dispositivo y pulsas <strong>Escanear Ahora</strong>, PortStation consulta los paquetes instalados en tu sistema y te permite lanzarlos directamente con tu mando.
                  </p>
                </div>
              ) : (
                <div className="settings-section">
                  <label className="settings-label">Carpetas de la Biblioteca</label>
                  <p className="settings-desc">
                    PortStation las revisa juntas. Lo que descargues del catálogo se guarda en <code>Descargas</code>, dentro de la primera.
                  </p>
                  <div className="settings-roots-list">
                    {roots.map((root) => (
                      <div className="settings-input-group settings-root-row" key={root.id}>
                        <input
                          type="text"
                          className="settings-input"
                          value={root.path}
                          title={root.path}
                          onChange={(e) => {
                            const newVal = e.target.value;
                            setRoots((prev) =>
                              prev.map((item) => (item.id === root.id ? { ...item, path: newVal } : item))
                            );
                          }}
                        />
                        <span className="settings-root-count">{root.totalFound} juegos</span>
                        <button
                          className="btn btn-secondary settings-root-remove"
                          disabled={roots.length <= 1}
                          title={roots.length <= 1 ? 'Debe quedar al menos una carpeta' : 'Quitar carpeta de la biblioteca'}
                          onClick={() => {
                            if (roots.length <= 1) return;
                            const remainingRoots = roots.filter((item) => item.id !== root.id);
                            setRoots(remainingRoots);
                            void handleScanReal(undefined, remainingRoots);
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="settings-input-group" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                    <input
                      type="text"
                      className="settings-input"
                      style={{ flex: '1 1 200px' }}
                      placeholder={
                        platformInfo.os === 'windows'
                          ? 'Ej: D:\\Games\\Ports'
                          : 'Ej: ~/Games/Ports o /mnt/e/Games/Ports'
                      }
                      value={newFolderDraft}
                      onChange={(e) => setNewFolderDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newFolderDraft.trim()) {
                          e.preventDefault();
                          void handleAddManualFolder(newFolderDraft);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!newFolderDraft.trim()}
                      onClick={() => void handleAddManualFolder(newFolderDraft)}
                    >
                      <FolderPlus size={14} /> Añadir ruta
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={handleAddFolder}>
                      <FolderOpen size={14} /> Explorar carpeta...
                    </button>
                  </div>
                  {(platformInfo.os === 'macos' || platformInfo.os === 'linux') && (
                    <div className="settings-toggle-row" style={{ marginTop: '0.75rem' }}>
                      <div>
                        <div className="settings-label">Mostrar juegos de Windows (.exe)</div>
                        <p className="settings-desc">
                          Solo si usas Wine o Proton. Apagado, la biblioteca enseña únicamente lo que se abre en {platformInfo.os === 'macos' ? 'Mac' : 'Linux'}.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={showsWindowsPrograms}
                        onChange={(e) => {
                          setSettings({ ...settings, windowsPrograms: e.target.checked });
                          void handleScanReal(undefined, undefined, e.target.checked);
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {isTauri && padplusStatus?.supported && (
                <div className="settings-section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <label className="settings-label">🎮 PAD+ (Mandos Switch, Switch 2 y DirectInput)</label>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        padding: '0.15rem 0.5rem',
                        borderRadius: '999px',
                        background: padplusStatus.running
                          ? 'rgba(16, 185, 129, 0.18)'
                          : padplusStatus.path
                            ? 'rgba(56, 189, 248, 0.16)'
                            : 'rgba(148, 163, 184, 0.14)',
                        color: padplusStatus.running
                          ? '#34d399'
                          : padplusStatus.path
                            ? '#7dd3fc'
                            : '#94a3b8',
                      }}
                    >
                      {padplusStatus.running ? 'Abierto' : padplusStatus.path ? 'Vinculado' : 'Sin vincular'}
                    </span>
                  </div>
                  <p className="settings-desc">
                    Elige tu ejecutable de PAD+ para abrirlo desde PortStation o antes de iniciar cualquier juego.
                  </p>
                  <p className="settings-desc" style={{ wordBreak: 'break-all', marginTop: '0.2rem' }}>
                    {padplusStatus.path ? <code>{padplusStatus.path}</code> : 'Ningún ejecutable seleccionado.'}
                  </p>
                  {padplusError && (
                    <p style={{ fontSize: '0.76rem', color: '#f87171', margin: '0.35rem 0 0' }}>
                      {padplusError}
                    </p>
                  )}
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.55rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleOpenOrPickPadPlus()}
                    >
                      <Gamepad2 size={14} /> Abrir PAD+
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void handlePickPadPlusExe(false)}
                    >
                      <FolderOpen size={14} /> {padplusStatus.path ? 'Cambiar PAD+.exe' : 'Seleccionar PAD+.exe'}
                    </button>
                    {!padplusStatus.path && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => handleOpenBrowser('https://github.com/arsdaemonia-design/PADPlus/releases')}
                      >
                        <Download size={14} /> Descargar PAD+
                      </button>
                    )}
                  </div>
                  {padplusStatus.path && (
                    <label className="interface-popover-check" style={{ marginTop: '0.55rem' }}>
                      <input
                        type="checkbox"
                        checked={padplusStatus.autoStart}
                        onChange={(e) => void handleTogglePadPlusAutoStart(e.target.checked)}
                      />
                      <span>Abrir PAD+ automáticamente antes de iniciar cualquier juego (ports y emuladores)</span>
                    </label>
                  )}
                </div>
              )}

              {hiddenExecutables.length > 0 && (
                <div className="settings-section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <label className="settings-label">🙈 Ejecutables ocultos ({hiddenExecutables.length})</label>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.74rem' }}
                      onClick={() => setHiddenExecutables([])}
                    >
                      Restaurar todos
                    </button>
                  </div>
                  <p className="settings-desc">Haz clic en cualquier elemento para volver a mostrarlo en la biblioteca.</p>
                  <div className="hidden-exes-chips">
                    {hiddenExecutables.map((key) => {
                      const label = key.split('/').pop() || key;
                      return (
                        <button
                          key={key}
                          type="button"
                          className="hidden-exe-chip"
                          title={`Restaurar ${key}`}
                          onClick={() => setHiddenExecutables((prev) => prev.filter((item) => item !== key))}
                        >
                          <Eye size={12} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Library Backup Export / Import (JSON) */}
              <div className="settings-section">
                <label className="settings-label">Copia de seguridad</label>
                <p className="settings-desc">
                  Exporta o restaura tus carpetas, favoritos, colecciones, ejecutables ocultos, opciones de lanzamiento y metadatos personalizados (las claves secretas de API no se incluyen).
                </p>
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleExportBackup}
                  >
                    <Download size={14} /> Exportar respaldo (.json)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => backupImportRef.current?.click()}
                  >
                    <Upload size={14} /> Importar respaldo (.json)
                  </button>
                  <input
                    ref={backupImportRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleImportBackup(e)}
                  />
                </div>
              </div>
              </>)}

              {settingsTab === 'consoles' && isTauri && (
                <ConsoleSettings onChanged={() => setStationVersion((version) => version + 1)} />
              )}

              {settingsTab === 'covers' && (<>
              <div className="settings-toggle-row">
                <div>
                  <div className="settings-label">Buscar las carátulas que falten</div>
                  <p className="settings-desc">
                    Si un port no tiene carátula o su enlace falla, PortStation la busca en la colección pública de libretro. No necesita clave y respeta las que elijas tú.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoArtwork !== false}
                  onChange={(e) => setSettings({ ...settings, autoArtwork: e.target.checked })}
                />
              </div>

              {/* Artwork Manager in Settings */}
              <div className="settings-section">
                <label className="settings-label">Cambiar una carátula</label>
                <p className="settings-desc">
                  Elige un juego para poner otra carátula, disco o cartucho.
                </p>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                  gap: '0.5rem',
                  maxHeight: '46vh',
                  overflowY: 'auto',
                  background: 'rgba(0, 0, 0, 0.35)',
                  padding: '0.65rem',
                  borderRadius: '6px',
                  border: '1px solid rgba(255, 255, 255, 0.08)'
                }}>
                  {games.map((g) => (
                    <button
                      type="button"
                      key={g.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.45rem',
                        background: 'rgba(255, 255, 255, 0.03)',
                        borderRadius: '4px',
                        border: '1px solid rgba(255, 255, 255, 0.05)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.2s'
                      }}
                      onClick={() => {
                        setShowSettingsModal(false);
                        setArtworkModalGame(g);
                      }}
                      title={`Personalizar carátula y disco de ${g.title}`}
                    >
                      <img
                        src={g.boxArtUrl || `/games/${g.id}/cover.png`}
                        onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
                        alt=""
                        style={{ width: '28px', height: '36px', objectFit: 'cover', borderRadius: '3px' }}
                      />
                      <div style={{ flex: 1, overflow: 'hidden' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#f0f6fc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {g.title}
                        </div>
                        <div style={{ fontSize: '0.68rem', color: '#8b949e' }}>
                          {g.originalPlatform}
                        </div>
                      </div>
                      <Sparkles size={13} color="#58a6ff" />
                    </button>
                  ))}
                </div>
              </div>
              </>)}

              {settingsTab === 'shortcuts' && <ShortcutsHelp os={platformInfo.os} />}
              {settingsTab === 'appearance' && (<>
              <AppearanceControls value={settings} onChange={(patch) => setSettings({ ...settings, ...patch })} />
              {(settings.uiSkin || 'portcave') === 'portcave' && (<>
              <div className="settings-section">
                <label className="settings-label">Fondo de la caverna</label>
                <select
                  className="settings-select"
                  value={settings.wallpaperTheme}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      wallpaperTheme: e.target.value as 'treasure' | 'clean'
                    })
                  }
                >
                  <option value="treasure">Caverna del tesoro</option>
                  <option value="clean">Templo despejado</option>
                </select>
              </div>
              <div className="settings-toggle-row">
                <div>
                  <div className="settings-label">Ocultar los adornos de piedra al usar el menú</div>
                  <p className="settings-desc">
                    Deja más limpio el menú lateral mientras lo recorres.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.hideDividersOnHover}
                  onChange={(e) => setSettings({ ...settings, hideDividersOnHover: e.target.checked })}
                />
              </div>
              </>)}
              <div className="settings-toggle-row">
                <div>
                  <div className="settings-label">Empezar en Big Picture</div>
                  <p className="settings-desc">
                    Abre PortStation a pantalla completa, con cajas grandes para usarlo con mando en la tele.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.bigPictureOnStart === true}
                  onChange={(e) => setSettings({ ...settings, bigPictureOnStart: e.target.checked })}
                />
              </div>
              <div className="settings-toggle-row">
                <div>
                  <div className="settings-label">Abrir las cajas al pasar el cursor</div>
                  <p className="settings-desc">
                    Muestra el disco o el cartucho de cada juego.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.enable3dHover}
                  onChange={(e) => setSettings({ ...settings, enable3dHover: e.target.checked })}
                />
              </div>
              <div className="settings-toggle-row">
                <div>
                  <div className="settings-label">Datos curiosos</div>
                  <p className="settings-desc">Muestra un dato de vez en cuando. Siempre puedes verlos desde el menú lateral.</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.curiosityEnabled !== false}
                  onChange={(e) => setSettings({ ...settings, curiosityEnabled: e.target.checked })}
                />
              </div>
              {settings.curiosityEnabled !== false && (
              <div className="settings-section curiosity-settings">
                <label className="curiosity-setting-control">
                  <span>Tiempo visible <strong>{settings.curiosityDurationSeconds} s</strong></span>
                  <input type="range" min="20" max="90" step="5" value={settings.curiosityDurationSeconds}
                    onChange={(e) => setSettings({ ...settings, curiosityDurationSeconds: Number(e.target.value) })} />
                </label>
                <label className="curiosity-setting-control">
                  <span>Tamaño del aviso</span>
                  <select className="settings-select" value={settings.curiositySize}
                    onChange={(e) => setSettings({ ...settings, curiositySize: e.target.value as 'small' | 'medium' | 'large' })}>
                    <option value="small">Compacto</option>
                    <option value="medium">Mediano</option>
                    <option value="large">Grande</option>
                  </select>
                </label>
              </div>
              )}
              </>)}

              {settingsTab === 'security' && (<>
              {/* Security & API Keys Section */}
              <div className="settings-section">
                <label className="settings-label">Claves opcionales</label>
                <p className="settings-desc">
                  PortStation funciona sin ellas. Se guardan solo en tu equipo.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.65rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#c9d1d9', marginBottom: '0.25rem', fontWeight: 600 }}>
                      <Key size={12} style={{ display: 'inline', marginRight: '0.3rem' }} /> Clave API de VirusTotal (v3)
                    </label>
                    <input
                      type="password"
                      className="settings-input is-wide"
                      value={settings.virusTotalApiKey || ''}
                      placeholder="Pega tu clave gratuita de VirusTotal (4 peticiones/min)"
                      onChange={(e) => setSettings({ ...settings, virusTotalApiKey: e.target.value })}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem', flexWrap: 'wrap', gap: '0.25rem' }}>
                      <small style={{ color: '#8b949e', fontSize: '0.7rem' }}>
                        Permite consultar detecciones y motores antivirus directamente en la ficha del juego.
                      </small>
                      <button
                        type="button"
                        onClick={() => handleOpenBrowser('https://www.virustotal.com/gui/my-apikey')}
                        style={{ background: 'none', border: 'none', color: '#58a6ff', fontSize: '0.72rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: 0 }}
                      >
                        <span>Obtener clave en VirusTotal</span>
                        <ExternalLink size={10} />
                      </button>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem', marginTop: '0.5rem', fontSize: '0.76rem', color: '#c9d1d9', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={settings.virusTotalAutoScan !== false}
                        onChange={(e) => setSettings({ ...settings, virusTotalAutoScan: e.target.checked })}
                      />
                      <span>
                        Analizar cada descarga del catálogo. Si VirusTotal no la conoce, se le envía el paquete público
                        (hasta 650 MB) y sus socios podrán verlo. Nunca se envían ROMs ni otros archivos tuyos.
                      </span>
                    </label>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#c9d1d9', marginBottom: '0.25rem', fontWeight: 600 }}>
                      <GithubIcon size={12} className="inline mr-1" /> Token Personal de GitHub (PAT)
                    </label>
                    <input
                      type="password"
                      className="settings-input is-wide"
                      value={settings.githubToken || ''}
                      placeholder="ghp_... (Opcional, sin permisos especiales)"
                      onChange={(e) => setSettings({ ...settings, githubToken: e.target.value })}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem', flexWrap: 'wrap', gap: '0.25rem' }}>
                      <small style={{ color: '#8b949e', fontSize: '0.7rem' }}>
                        Aumenta el límite de comprobación de 60 a 5,000 peticiones por hora.
                      </small>
                      <button
                        type="button"
                        onClick={() => handleOpenBrowser('https://github.com/settings/tokens/new?description=PortStation+Releases&scopes=')}
                        style={{ background: 'none', border: 'none', color: '#58a6ff', fontSize: '0.72rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: 0 }}
                      >
                        <span>Generar token en GitHub</span>
                        <ExternalLink size={10} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              </>)}
            </div>

            <div className="settings-modal-footer">
              <button
                className="btn btn-secondary"
                style={{ marginRight: 'auto' }}
                onClick={() => {
                  setShowSettingsModal(false);
                  setShowLegalModal(true);
                }}
              >
                <ShieldCheck size={14} /> Aviso Legal & Marcas
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const trimmed = newFolderDraft.trim();
                  let nextRoots = roots.filter((r) => r.path.trim().length > 0);
                  if (trimmed && !nextRoots.some((r) => r.path.toLowerCase() === trimmed.toLowerCase())) {
                    nextRoots = [...nextRoots, { id: `root-${Date.now()}`, path: trimmed, totalFound: 0 }];
                  }
                  if (nextRoots.length === 0) {
                    const fallback = platformInfo.os === 'android' ? '/storage/emulated/0/Download' : DEFAULT_ROOT_PATH;
                    nextRoots = [{ id: 'default-root', path: fallback, totalFound: 0 }];
                  }
                  setRoots(nextRoots);
                  setNewFolderDraft('');
                  setShowSettingsModal(false);
                  const paths = (list: ScanRoot[]) => list.map((root) => root.path).join('|');
                  if (paths(nextRoots) !== rootsOnOpen.current) void handleScanReal(undefined, nextRoots);
                }}
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          LEGAL & TRADEMARK NOTICE MODAL (Aviso Legal & Marcas)
          ============================================================ */}
      {showLegalModal && (
        <div className="modal-backdrop" onClick={() => setShowLegalModal(false)}>
          <div className="legal-modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="settings-modal-header">
              <h3 className="settings-modal-title">
                <ShieldCheck size={20} color="#38bdf8" /> Aviso Legal y Uso de Marcas Registradas
              </h3>
              <button className="btn-close" onClick={() => setShowLegalModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="legal-modal-body">
              <div className="legal-section">
                <h4 className="legal-section-title">
                  <ShieldAlert size={15} color="#38bdf8" /> 1. Titularidad de Marcas Comerciales
                </h4>
                <p>
                  PortStation reconoce y respeta plenamente los derechos de propiedad industrial e intelectual de los titulares originales. Ninguna marca comercial, logotipo o imagotipo mostrado en esta aplicación pertenece a PortStation:
                </p>
                <div className="legal-brand-pill-grid">
                  <div className="legal-brand-pill">
                    <strong>Sony Interactive Entertainment Inc.</strong>
                    PlayStation, PS1, PS2, PS3, PSP, PS Vita y sus respectivos logotipos e imagotipos.
                  </div>
                  <div className="legal-brand-pill">
                    <strong>Nintendo Co., Ltd.</strong>
                    Nintendo, Game Boy, GameCube, Wii, Nintendo 64, SNES, NES y sus respectivos logotipos.
                  </div>
                  <div className="legal-brand-pill">
                    <strong>Microsoft Corporation</strong>
                    Xbox, Xbox 360, Xbox One, Xbox Series y sus respectivos logotipos.
                  </div>
                  <div className="legal-brand-pill">
                    <strong>Desarrolladores & Editores</strong>
                    Nombres de videojuegos, artes y carátulas pertenecen a sus creadores (Nintendo, Sony, EA, SEGA, Bandai Namco, Konami, Hudson Soft, Monolith, etc.).
                  </div>
                </div>
              </div>

              <div className="legal-section">
                <h4 className="legal-section-title">
                  ⚖️ 2. Doctrina de Uso Legítimo Nominativo (Nominative Fair Use)
                </h4>
                <p>
                  La inclusión y visualización de logotipos, nombres de plataformas y carátulas se realiza bajo la doctrina legal de <strong>Uso Legítimo Nominativo (Nominative Fair Use)</strong> reconocida a nivel internacional:
                </p>
                <ul style={{ margin: '0.45rem 0 0 1.25rem', padding: 0 }}>
                  <li>
                    Se utilizan <strong>exclusivamente para identificar y organizar</strong> el sistema o consola original para el cual fue concebida la obra técnica preservada.
                  </li>
                  <li>
                    No se sugiere ni se pretende dar a entender ningún tipo de patrocinio, respaldo, licencia oficial o afiliación comercial por parte de Sony, Nintendo, Microsoft u otras empresas.
                  </li>
                  <li>
                    PortStation es una herramienta sin fines comerciales destinada al archivo cultural y gestión personal en entornos de escritorio.
                  </li>
                </ul>
              </div>

              <div className="legal-section">
                <h4 className="legal-section-title">
                  🛡️ 3. Política Anti-Piratería y Preservación de Software
                </h4>
                <p>
                  PortStation es una interfaz gráfica (frontend) y lanzador local. <strong>No distribuye, no aloja, no suministra ni facilita enlaces de descarga</strong> de imágenes ROM, copias de disco ISO, BIOS ni material protegido por derechos de autor.
                </p>
                <p style={{ marginTop: '0.4rem' }}>
                  Los ports compatibles (de proyectos comunitarios como OpenGOAL, Dusklight, ReXGlue, Gen1Recomp, etc.) son motores y recompilaciones de código abierto que requieren que cada usuario posea su propia copia legítima del juego original para compilar o extraer los recursos de audio y texturas.
                </p>
              </div>
            </div>

            <div className="settings-modal-footer">
              <button className="btn btn-primary" onClick={() => setShowLegalModal(false)}>
                Entendido & Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {newsOpen && (
        <WhatsNew
          system={`${deviceOsLabel} (${platformInfo.arch})`}
          catalogVersion={catalogInfo?.catalogVersion}
          onOpenLink={handleOpenBrowser}
          onClose={closeNews}
        />
      )}

      {/* Artwork & Physical Media Customizer Modal */}
      {artworkModalGame && (
        <ArtworkManagerModal
          game={artworkModalGame}
          isOpen={!!artworkModalGame}
          onClose={() => setArtworkModalGame(null)}
          onSaveArtwork={(updated) => handleSaveArtwork(artworkModalGame.id, updated)}
          isTauri={isTauri}
        />
      )}

      {/* Edit Game Metadata Modal */}
      {editingGame && (
        <EditGameModal
          game={editingGame}
          isOpen={!!editingGame}
          onClose={() => setEditingGame(null)}
          onSave={(updatedGame) => {
            setGames((prev) => prev.map((g) => (g.id === updatedGame.id ? updatedGame : g)));
            if (selectedGameForModal && selectedGameForModal.id === updatedGame.id) {
              setSelectedGameForModal(updatedGame);
              if (!hasCommunityPort(updatedGame)) setActiveModalTab('original');
            }
          }}
          isTauri={isTauri}
        />
      )}

      {activeCuriosity && (
        <CuriosityCard
          curiosity={activeCuriosity}
          onClose={() => setActiveCuriosity(null)}
          onAnother={showRandomCuriosity}
        />
      )}

      {/* Gamepad Console HUD Pill */}
      {padState.connected && (
        <aside
          className={`gamepad-hud-pill ${padState.activated ? (isGameRunning ? 'is-running' : 'is-active') : 'is-standby'}`}
          aria-live="polite"
        >
          <span className="gamepad-hud-icon">🎮</span>
          <span className="gamepad-hud-text">
            {padState.activated
              ? isGameRunning
                ? 'Mando cedido al juego en ejecución'
                : `${padState.gamepadName?.slice(0, 24) || 'Mando Activo'}`
              : 'Mando detectado — Pulsa cualquier botón para activar'}
          </span>
          {padState.activated && !isGameRunning && (
            <div className="gamepad-shortcuts-legend">
              {activeCuriosity ? (
                <><span className="pad-badge"><kbd>A</kbd> Otro dato</span><span className="pad-badge"><kbd>B</kbd> Cerrar</span></>
              ) : selectedGameForModal ? (
                <>
                  <span className="pad-badge"><kbd>A</kbd> Elegir</span>
                  <span className="pad-badge"><kbd>Start</kbd> Jugar</span>
                  <span className="pad-badge"><kbd>B</kbd> Cerrar Ficha</span>
                  <span className="pad-badge"><kbd>LB/RB</kbd> Subfichas</span>
                </>
              ) : newsOpen || showSettingsModal || showLegalModal || editingGame || artworkModalGame || selectedCatalogPort ? (
                <>
                  <span className="pad-badge"><kbd>A</kbd> Elegir</span>
                  <span className="pad-badge"><kbd>B</kbd> Cerrar</span>
                </>
              ) : (
                <>
                  <span className="pad-badge"><kbd>A</kbd> Elegir</span>
                  {activeView !== 'explore' && <span className="pad-badge"><kbd>Start</kbd> Jugar</span>}
                  <span className="pad-badge"><kbd>B</kbd> Volver</span>
                  <span className="pad-badge"><kbd>Y</kbd> Buscar</span>
                  <span className="pad-badge"><kbd>LT</kbd> Menú lateral</span>
                  <span className="pad-badge"><kbd>LB/RB</kbd> Vistas</span>
                  <span className="pad-badge"><kbd>View</kbd> Big Picture</span>
                  {activeView === 'explore' && <span className="pad-badge"><kbd>Start</kbd> Ajustes</span>}
                </>
              )}
            </div>
          )}
        </aside>
      )}

      {bigPicture && (
        <BigPicture
          ref={bigPictureRef}
          style={settings.bigPictureStyle ?? 'boxes'}
          onStyleChange={(bigPictureStyle) => setSettings({ ...settings, bigPictureStyle })}
          ports={bigPicturePorts}
          hasStation={isTauri && hasStation}
          githubToken={settings.githubToken?.trim() || null}
          isGameRunning={isGameRunning}
          padConnected={padState.connected}
          message={launchMessage}
          onLaunchPort={(game) => void handleLaunch(game)}
          onOpenUrl={(url) => void handleOpenBrowser(url)}
          onGameStarted={handleEmulatorStarted}
          onExit={() => {
            setBigPicture(false);
            // Games launched there change the order and the last played.
            setStationVersion((version) => version + 1);
          }}
        />
      )}
    </div>
  );
};

export default App;
