export interface StationCore {
  id: string;
  name: string;
  library: string;
  installed: boolean;
}

export interface EmulatorSuggestion {
  name: string;
  url: string;
  /** Android only: passed as it is to MainActivity.kt. */
  android: { activities: string[] } | null;
}

export interface StationSystem {
  id: string;
  maker: string;
  visible: boolean;
  console: string;
  name: string;
  shortName: string;
  accent: string;
  extensions: string[];
  portPlatforms: string[];
  biosNote: string | null;
  folder: string | null;
  folderAvailable: boolean;
  cores: StationCore[];
  activeCore: string | null;
  customEmulator: string | null;
  customEmulatorName: string | null;
  /** Known standalone emulators, installed or not. */
  emulators: EmulatorSuggestion[];
  ready: boolean;
}

export interface DetectedEmulator {
  name: string;
  path: string;
  systems: string[];
}

export interface EmulatedGame {
  id: string;
  systemId: string;
  title: string;
  region: string | null;
  path: string;
  lastPlayed: number | null;
}

export interface StationStatus {
  android: boolean;
  macos: boolean;
  retroarchPath: string | null;
  canInstallEngine: boolean;
  fullscreen: boolean;
  systems: StationSystem[];
  games: EmulatedGame[];
}

export interface PadPlusStatus {
  supported: boolean;
  path: string | null;
  running: boolean;
  autoStart: boolean;
}

export interface StationProgress {
  systemId: string;
  stage: 'engine' | 'extract' | 'support' | 'core';
  done: number;
  total: number;
}
