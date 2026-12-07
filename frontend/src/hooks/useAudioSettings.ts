import { useCallback, useSyncExternalStore } from 'react';

export interface AudioSettingsState {
  volume: number;
  muted: boolean;
}

export const AUDIO_SETTINGS_STORAGE_KEY = 'guessu_audio_settings';
export const DEFAULT_AUDIO_VOLUME = 0.5;
export const DEFAULT_AUDIO_MUTED = false;

function clampVolume(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_AUDIO_VOLUME;
  return Math.round(Math.min(1, Math.max(0, raw)) * 100) / 100;
}

function readStoredAudioSettings(): AudioSettingsState {
  if (typeof window === 'undefined') {
    return { volume: DEFAULT_AUDIO_VOLUME, muted: DEFAULT_AUDIO_MUTED };
  }

  try {
    const raw = window.localStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioSettingsState>;
      const volume =
        typeof parsed.volume === 'number'
          ? clampVolume(parsed.volume)
          : DEFAULT_AUDIO_VOLUME;
      const muted =
        typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_AUDIO_MUTED;
      return { volume, muted };
    }
  } catch {
    // Ignore malformed localStorage payloads and fall back to defaults
  }

  return { volume: DEFAULT_AUDIO_VOLUME, muted: DEFAULT_AUDIO_MUTED };
}

function writeStoredAudioSettings(next: AudioSettingsState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AUDIO_SETTINGS_STORAGE_KEY,
      JSON.stringify(next),
    );
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function detectIosHardwareVolumeOnly(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (platform === 'MacIntel' && maxTouchPoints > 1)
  );
}

const IS_HARDWARE_VOLUME_ONLY = detectIosHardwareVolumeOnly();

let currentState: AudioSettingsState = readStoredAudioSettings();
const listeners = new Set<() => void>();
let storageListenerAttached = false;

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function updateAudioState(next: AudioSettingsState): void {
  const normalized: AudioSettingsState = {
    volume: clampVolume(next.volume),
    muted: Boolean(next.muted),
  };

  if (
    normalized.volume === currentState.volume &&
    normalized.muted === currentState.muted
  ) {
    return;
  }

  currentState = normalized;
  writeStoredAudioSettings(normalized);
  emitChange();
}

function ensureStorageListener(): void {
  if (storageListenerAttached || typeof window === 'undefined') return;
  storageListenerAttached = true;

  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key !== AUDIO_SETTINGS_STORAGE_KEY) return;
    const synced = readStoredAudioSettings();
    if (
      synced.volume !== currentState.volume ||
      synced.muted !== currentState.muted
    ) {
      currentState = synced;
      emitChange();
    }
  });
}

function subscribe(listener: () => void): () => void {
  ensureStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AudioSettingsState {
  return currentState;
}

const SERVER_SNAPSHOT: AudioSettingsState = {
  volume: DEFAULT_AUDIO_VOLUME,
  muted: DEFAULT_AUDIO_MUTED,
};

function getServerSnapshot(): AudioSettingsState {
  return SERVER_SNAPSHOT;
}

/**
 * Applies volume and mute preferences safely to an HTMLMediaElement.
 * On iOS Safari, `HTMLMediaElement.volume` is read-only (controlled via hardware buttons),
 * while `muted` remains writable — so dragging to 0% or toggling mute always silences playback.
 */
export function applyAudioSettingsToElement(
  el: HTMLMediaElement | null,
  settings: AudioSettingsState,
): void {
  if (!el) return;
  const clamped = clampVolume(settings.volume);
  el.muted = settings.muted || clamped <= 0;
  try {
    el.volume = clamped;
  } catch {
    // Graceful fallback on iOS Safari / restricted WebKit environments
  }
}

export function setGlobalAudioVolume(nextVolume: number): void {
  const clamped = clampVolume(nextVolume);
  const nextMuted = clamped > 0 && currentState.muted ? false : currentState.muted;
  updateAudioState({ volume: clamped, muted: nextMuted });
}

export function setGlobalAudioMuted(nextMuted: boolean): void {
  const muted = Boolean(nextMuted);
  const volume =
    !muted && currentState.volume <= 0
      ? DEFAULT_AUDIO_VOLUME
      : currentState.volume;
  updateAudioState({ volume, muted });
}

export function toggleGlobalAudioMuted(): void {
  setGlobalAudioMuted(!currentState.muted);
}

export interface UseAudioSettingsResult {
  volume: number;
  muted: boolean;
  volumePercent: number;
  effectiveVolume: number;
  effectiveVolumePercent: number;
  isHardwareVolumeOnly: boolean;
  setVolume: (nextVolume: number) => void;
  setVolumePercent: (percent: number) => void;
  setMuted: (nextMuted: boolean) => void;
  toggleMuted: () => void;
}

export function useAudioSettings(): UseAudioSettingsResult {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setVolume = useCallback((nextVolume: number) => {
    setGlobalAudioVolume(nextVolume);
  }, []);

  const setVolumePercent = useCallback((percent: number) => {
    setGlobalAudioVolume(percent / 100);
  }, []);

  const setMuted = useCallback((nextMuted: boolean) => {
    setGlobalAudioMuted(nextMuted);
  }, []);

  const toggleMuted = useCallback(() => {
    toggleGlobalAudioMuted();
  }, []);

  const volumePercent = Math.round(state.volume * 100);
  const effectiveVolume = state.muted ? 0 : state.volume;
  const effectiveVolumePercent = state.muted ? 0 : volumePercent;

  return {
    volume: state.volume,
    muted: state.muted,
    volumePercent,
    effectiveVolume,
    effectiveVolumePercent,
    isHardwareVolumeOnly: IS_HARDWARE_VOLUME_ONLY,
    setVolume,
    setVolumePercent,
    setMuted,
    toggleMuted,
  };
}
