/// <reference types="vite/client" />

interface RoadholdDebug {
  ready: boolean;
  start: (levelId?: string, difficulty?: string) => void;
  screen: () => string;
  snapshot: () => { gold: number; lives: number; wave: number; towers: number; creeps: number; over: string | false } | null;
}

declare global {
  interface Window {
    __roadhold?: RoadholdDebug;
  }
}

export {};
