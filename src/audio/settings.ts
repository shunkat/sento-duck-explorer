// The sound preference belongs to this browser, independent of game progress.
export const SOUND_STORAGE_KEY = "sento-duck-explorer.success-sound";
type SoundStorage = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): SoundStorage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}

export class SoundSettings {
  private on = true;
  get enabled(): boolean { return this.on; }

  constructor(private readonly storage: SoundStorage | undefined = browserStorage()) {
    try { this.on = storage?.getItem(SOUND_STORAGE_KEY) !== "off"; } catch { /* Keep the default. */ }
  }

  setEnabled(enabled: boolean): void {
    this.on = enabled;
    try { this.storage?.setItem(SOUND_STORAGE_KEY, enabled ? "on" : "off"); } catch { /* Keep the session setting. */ }
  }
}
