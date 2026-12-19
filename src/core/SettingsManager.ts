import type { GraphicsQuality } from '../engine/RenderPipeline';

export interface GameSettings {
  mouseSensitivity: number; // 0.3 .. 3.0
  adsSensitivityMult: number; // 0.2 .. 1.2
  fov: number; // 60 .. 100
  graphicsQuality: GraphicsQuality;
  masterVolume: number; // 0 .. 1
  sfxVolume: number; // 0 .. 1
  invertY: boolean;
  showFps: boolean;
  tutorialSeen: boolean;
}

const SETTINGS_KEY = 'delta_zero_dam_settings_v3';

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 1.0,
  adsSensitivityMult: 0.55,
  fov: 74,
  graphicsQuality: 'high',
  masterVolume: 0.85,
  sfxVolume: 0.9,
  invertY: false,
  showFps: true,
  tutorialSeen: false,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function sanitizeSettings(raw: Partial<GameSettings> | null | undefined): GameSettings {
  const s = raw ?? {};
  const quality: GraphicsQuality =
    s.graphicsQuality === 'low' || s.graphicsQuality === 'medium' || s.graphicsQuality === 'high'
      ? s.graphicsQuality
      : DEFAULT_SETTINGS.graphicsQuality;

  return {
    mouseSensitivity: clamp(Number(s.mouseSensitivity ?? DEFAULT_SETTINGS.mouseSensitivity) || 1.0, 0.3, 3.0),
    adsSensitivityMult: clamp(Number(s.adsSensitivityMult ?? DEFAULT_SETTINGS.adsSensitivityMult) || 0.55, 0.2, 1.2),
    fov: Math.round(clamp(Number(s.fov ?? DEFAULT_SETTINGS.fov) || 74, 60, 100)),
    graphicsQuality: quality,
    masterVolume: clamp(Number(s.masterVolume ?? DEFAULT_SETTINGS.masterVolume), 0, 1),
    sfxVolume: clamp(Number(s.sfxVolume ?? DEFAULT_SETTINGS.sfxVolume), 0, 1),
    invertY: Boolean(s.invertY),
    showFps: s.showFps !== undefined ? Boolean(s.showFps) : DEFAULT_SETTINGS.showFps,
    tutorialSeen: Boolean(s.tutorialSeen),
  };
}

export class SettingsManager {
  public static load(): GameSettings {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS };
      const str = localStorage.getItem(SETTINGS_KEY);
      if (!str) return { ...DEFAULT_SETTINGS };
      return sanitizeSettings(JSON.parse(str));
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  public static save(settings: GameSettings): GameSettings {
    const clean = sanitizeSettings(settings);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
      }
    } catch {
      // ignore storage quota errors
    }
    return clean;
  }

  public static reset(): GameSettings {
    const fresh = { ...DEFAULT_SETTINGS, tutorialSeen: true };
    return SettingsManager.save(fresh);
  }
}
