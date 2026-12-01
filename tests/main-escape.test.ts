// Exercise the actual entry-point listener: a session-only test cannot detect
// main forgetting to consume the Escape that opened a native dialog.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Pose } from "../src/view/camera";
import type { View } from "../src/view/deriveView";

const h = vi.hoisted(() => ({
  canvas: null as unknown as ElementStub,
  hud: null as unknown as { isSettingsOpen: boolean; closeSettings(): void },
  win: null as unknown as EventTarget,
  hideFeedback: vi.fn(),
  app: null as unknown as ElementStub,
  coarse: false,
  frame: null as unknown as (now: number) => void,
  render: vi.fn(),
  resize: vi.fn(),
  now: 0,
  elements: new Map<string, ElementStub>(),
  modelEntries: {} as Record<string, string>,
  loadModel: vi.fn<() => Promise<void>>(),
  useModels: vi.fn(),
  loaderFails: false,
  pause: vi.fn(),
  sceneFails: false,
}));

class ElementStub extends EventTarget {
  style = {};
  clientWidth = 844;
  clientHeight = 390;
  classList = { add() {}, toggle() {} };
  attributes = new Map<string, string>();
  hidden = false;
  textContent = "";
  value = 0;
  max = 1;
  appendChild(child: ElementStub) { return child; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  focus() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 112, height: 112 }; }
}

vi.mock("../src/view/modelEntry", () => ({
  get CHARACTER_MODEL_URLS() { return h.modelEntries; }, ITEM_MODEL_URLS: {}, ENVIRONMENT_MODEL_URLS: {},
}));
vi.mock("../src/view/models", () => ({ ModelLibrary: class {
  constructor() { if (h.loaderFails) throw new Error("loader unavailable"); }
  load = h.loadModel;
  get() { return {}; }
} }));
vi.mock("../src/view/scene", () => ({ GameScene: class {
  constructor() { if (h.sceneFails) throw new Error("WebGL unavailable"); }
  renderer = { domElement: h.canvas, setAnimationLoop(f: (now: number) => void) { h.frame = f; } };
  hideFeedback = h.hideFeedback;
  setPixelRatioCap() {}
  resetPresentation() {}
  resize = h.resize;
  positionCharacters(view: View) { return view.focus; }
  render = h.render;
  useModels = h.useModels;
} }));
vi.mock("../src/view/minimap", () => ({ MiniMap: class { expanded = false; update() {} } }));
vi.mock("../src/view/hud", () => ({ Hud: class {
  isSettingsOpen = false;
  constructor(_root: unknown, private changed: () => void) { h.hud = this; }
  openSettings() { this.isSettingsOpen = true; this.changed(); }
  closeSettings() { this.isSettingsOpen = false; this.changed(); }
  setPrompt() {}
  onEvents() {}
  setDevWarnings() {}
  setLoadStatus() {}
  setBackgroundInert() {}
  setPause = h.pause;
  update() {}
} }));

beforeEach(() => {
  vi.resetModules();
  h.hideFeedback.mockClear();
  h.render.mockClear();
  h.resize.mockClear();
  h.useModels.mockReset();
  h.loadModel.mockReset();
  h.pause.mockClear();
  h.modelEntries = {};
  h.loaderFails = false;
  h.sceneFails = false;
  h.coarse = false;
  h.now = performance.now();
  h.canvas = new ElementStub();
  h.app = new ElementStub();
  h.win = Object.assign(new EventTarget(), { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 });
  h.elements = new Map(["app", "hud", "map", "touch", "loading", "loading-message", "loading-detail", "loading-progress", "loading-continue", "loading-retry"].map(id => [id, id === "app" ? h.app : new ElementStub()]));
  for (const id of ["app", "hud", "map", "touch"]) h.elements.get(id)!.setAttribute("inert", "");
  h.elements.get("loading-continue")!.hidden = true;
  h.elements.get("loading-retry")!.hidden = true;
  vi.stubGlobal("window", h.win);
  vi.stubGlobal("document", Object.assign(new EventTarget(), {
    body: new ElementStub(), visibilityState: "visible", pointerLockElement: null,
    getElementById: (id: string) => h.elements.get(id), createElement: () => new ElementStub(),
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: h.coarse }));
});

function frames(count = 30): Pose {
  h.now = Math.max(h.now, performance.now());
  for (let i = 0; i < count; i++) h.frame(h.now += 16);
  return h.render.mock.lastCall![1] as Pose;
}

it("connects initial coarse input and actual canvas dimensions to portrait camera framing", async () => {
  h.coarse = true;
  h.app.clientWidth = 390;
  h.app.clientHeight = 844;
  await import("../src/main");
  const portrait = frames();
  expect(h.resize).toHaveBeenLastCalledWith(390, 844);
  expect(portrait.fov).toBeGreaterThan(55);

  h.app.clientWidth = 844;
  h.app.clientHeight = 390;
  h.win.dispatchEvent(new Event("resize"));
  const landscape = frames();
  expect(h.resize).toHaveBeenLastCalledWith(844, 390);
  expect(landscape.fov).toBe(55);
  expect(landscape.activeBodyOpacity).toBeDefined();
});

it("switches the real camera on the first late touch, without requiring an orientation change", async () => {
  h.app.clientWidth = 390;
  h.app.clientHeight = 844;
  await import("../src/main");
  const desktop = frames();
  expect(desktop.fov ?? 55).toBe(55);
  h.win.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType: "touch" }));
  const touch = frames();
  expect(touch.fov).toBeGreaterThan(55);
  expect(touch.eye).not.toEqual(desktop.eye);
  expect(touch.activeBodyOpacity).toBeDefined();
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

it("consumes only the Escape that opens settings, leaving the next Escape to the native dialog", async () => {
  await import("../src/main");
  frames(1);
  const escape = () => Object.assign(new Event("keydown", { cancelable: true }), {
    code: "Escape", repeat: false, shiftKey: false,
  });
  const first = escape();
  h.win.dispatchEvent(first);
  expect(h.hud.isSettingsOpen).toBe(true);
  expect(first.defaultPrevented).toBe(true);
  expect(h.hideFeedback).toHaveBeenCalledOnce();

  const second = escape();
  h.win.dispatchEvent(second);
  expect(second.defaultPrevented).toBe(false);
  expect(h.hideFeedback).toHaveBeenCalledOnce();
  // Native cancel/close is covered by the designated browser check; emulate
  // its state transition here and ensure a later fresh Escape can open again.
  h.hud.closeSettings();
  const third = escape();
  h.win.dispatchEvent(third);
  expect(h.hud.isSettingsOpen).toBe(true);
  expect(third.defaultPrevented).toBe(true);
});

it("keeps the scene and input behind loading until models settle and the first frame is rendered", async () => {
  h.modelEntries = { duck: "models/duck.glb" };
  let resolve!: () => void;
  h.loadModel.mockReturnValue(new Promise<void>(r => { resolve = r; }));
  await import("../src/main");
  await vi.waitFor(() => expect(h.loadModel).toHaveBeenCalledOnce());
  const key = (code: string) => Object.assign(new Event("keydown", { cancelable: true }), { code, repeat: false, shiftKey: false });
  h.win.dispatchEvent(key("KeyW"));
  h.win.dispatchEvent(key("Escape"));
  for (let i = 0; i < 60; i++) h.frame(h.now += 16);
  expect(h.render).not.toHaveBeenCalled();
  expect(h.hud.isSettingsOpen).toBe(false);
  expect(h.app.attributes.has("inert")).toBe(true);
  resolve();
  await vi.waitFor(() => expect(h.useModels).toHaveBeenCalledOnce());
  h.render.mockImplementationOnce(() => {
    expect(h.app.attributes.has("inert")).toBe(true);
  });
  frames(1);
  const start = (h.render.mock.lastCall![0] as View).focus;
  expect(h.app.attributes.has("inert")).toBe(false);
  expect(h.elements.get("map")!.attributes.has("inert")).toBe(false);
  expect(h.elements.get("touch")!.attributes.has("inert")).toBe(false);
  expect(h.elements.get("loading")!.attributes.get("aria-hidden")).toBe("true");
  frames();
  expect((h.render.mock.lastCall![0] as View).focus).toEqual(start);
});

it("finishes loading even when model presentation throws", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.modelEntries = { duck: "models/duck.glb" };
  h.loadModel.mockResolvedValue();
  h.useModels.mockImplementation(() => { throw new Error("display failed"); });
  await import("../src/main");
  const { loading } = await import("../src/view/loading");
  await vi.waitFor(() => expect(loading.ready).toBe(true));
  expect(h.useModels).toHaveBeenCalledOnce();
  frames(1);
  expect(loading.active).toBe(false);
});

it("falls back when the model loader cannot be initialized", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.modelEntries = { duck: "models/duck.glb" };
  h.loaderFails = true;
  await import("../src/main");
  const { loading } = await import("../src/view/loading");
  await vi.waitFor(() => expect(loading.ready).toBe(true));
  frames(1);
  expect(loading.active).toBe(false);
});

it("offers a way into the game when a model request never settles", async () => {
  vi.useFakeTimers();
  h.modelEntries = { duck: "models/duck.glb" };
  h.loadModel.mockReturnValue(new Promise(() => {}));
  await import("../src/main");
  const { loading } = await import("../src/view/loading");
  vi.advanceTimersByTime(15000);
  expect(h.elements.get("loading-continue")!.hidden).toBe(false);
  h.elements.get("loading-continue")!.dispatchEvent(new Event("click"));
  frames(1);
  expect(loading.active).toBe(false);
  expect(h.render).toHaveBeenCalledOnce();
});

it("reveals the pause screen after loading finishes in an unfocused tab", async () => {
  await import("../src/main");
  h.win.dispatchEvent(new Event("blur"));
  frames(1);
  expect(h.pause).toHaveBeenCalledWith("away");
  expect(h.elements.get("map")!.attributes.has("inert")).toBe(true);
  expect(h.elements.get("touch")!.attributes.has("inert")).toBe(true);
  expect(h.elements.get("hud")!.attributes.has("inert")).toBe(false);
  expect(h.elements.get("loading")!.attributes.get("aria-hidden")).toBe("true");
  const rendered = h.render.mock.calls.length;
  frames();
  expect(h.render).toHaveBeenCalledTimes(rendered);
});

it("does not cover context-loss recovery with the loading screen", async () => {
  await import("../src/main");
  const event = new Event("webglcontextlost", { cancelable: true });
  h.canvas.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(h.pause).toHaveBeenCalledWith("contextLost");
  expect(h.elements.get("map")!.attributes.has("inert")).toBe(true);
  expect(h.elements.get("touch")!.attributes.has("inert")).toBe(true);
  expect(h.elements.get("hud")!.attributes.has("inert")).toBe(false);
  expect(h.elements.get("loading")!.attributes.get("aria-hidden")).toBe("true");
  for (let i = 0; i < 10; i++) h.frame(h.now += 16);
  expect(h.render).not.toHaveBeenCalled();
});

it("replaces the loading status with retry when WebGL initialization fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.sceneFails = true;
  await import("../src/bootstrap");
  await vi.waitFor(() => expect(h.elements.get("loading-retry")!.hidden).toBe(false));
  expect(h.elements.get("loading-progress")!.hidden).toBe(true);
  expect(h.elements.get("loading-message")!.textContent).toBe("銭湯を開けませんでした");
  expect(h.render).not.toHaveBeenCalled();
});

it("keeps retry reachable when the first render fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.render.mockImplementationOnce(() => { throw new Error("GPU failure"); });
  await import("../src/main");
  h.frame(h.now += 16);
  expect(h.elements.get("loading-retry")!.hidden).toBe(false);
  expect(h.app.attributes.has("inert")).toBe(true);
  h.frame(h.now += 16);
  expect(h.render).toHaveBeenCalledOnce();
});
