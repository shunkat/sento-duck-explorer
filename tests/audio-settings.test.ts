import { afterEach, describe, expect, it, vi } from "vitest";
import { SOUND_STORAGE_KEY, SoundSettings } from "../src/audio/settings";

afterEach(() => vi.unstubAllGlobals());

describe("sound preference", () => {
  it("defaults on and restores the saved choice independently of other settings", () => {
    const data = new Map([["sento-duck-explorer.operation-help", "off"]]);
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); },
    };
    const settings = new SoundSettings(storage);
    expect(settings.enabled).toBe(true);
    settings.setEnabled(false);
    expect(data.get(SOUND_STORAGE_KEY)).toBe("off");
    const reloaded = new SoundSettings(storage);
    expect(reloaded.enabled).toBe(false);
    reloaded.setEnabled(true);
    expect(new SoundSettings(storage).enabled).toBe(true);
    expect(data.get("sento-duck-explorer.operation-help")).toBe("off");
    data.set(SOUND_STORAGE_KEY, "invalid");
    expect(new SoundSettings(storage).enabled).toBe(true);
  });

  it("keeps the session choice when storage access, reading or writing fails", () => {
    const denied = () => { throw new Error("Storage unavailable"); };
    vi.stubGlobal("window", { get localStorage() { return denied(); } });
    for (const settings of [new SoundSettings(), new SoundSettings({ getItem: denied, setItem: denied })]) {
      expect(settings.enabled).toBe(true);
      settings.setEnabled(false);
      expect(settings.enabled).toBe(false);
    }
  });
});
