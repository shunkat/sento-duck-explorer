// Exercise the actual entry-point listener: a session-only test cannot detect
// main forgetting to consume the Escape that opened a native dialog.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Pose } from "../src/view/camera";
import type { View } from "../src/view/deriveView";
import type { GameState } from "../src/core/types";
import { ElementStub, installEntryDom } from "./helpers/entryDom";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const duckInput = /<script id="loading-duck-input">([\s\S]*?)<\/script>/.exec(html)?.[1];
if (!duckInput) throw new Error("Loading duck input script missing from index.html");

const h = vi.hoisted(() => ({
  canvas: null as unknown as ElementStub,
  hud: null as unknown as { isSettingsOpen: boolean; closeSettings(): void; continuePlay(): void },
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
  contextLost: false,
  loadStatus: vi.fn(),
  updateHud: vi.fn(),
}));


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
  renderer = {
    domElement: h.canvas,
    getContext: () => ({ isContextLost: () => h.contextLost }),
    setAnimationLoop(f: (now: number) => void) { h.frame = f; },
  };
  hideFeedback = h.hideFeedback;
  floatingProps = { update() {}, reset() {}, dispose() {} };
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
  constructor(_root: unknown, private changed: () => void, _help: unknown, private options: { onContinue(): void }) { h.hud = this; }
  continuePlay() { this.options.onContinue(); }
  openSettings() { this.isSettingsOpen = true; this.changed(); }
  closeSettings() { this.isSettingsOpen = false; this.changed(); }
  setPrompt() {}
  onEvents() {}
  setDevWarnings() {}
  setLoadStatus = h.loadStatus;
  setBackgroundInert() {}
  setPause = h.pause;
  update = h.updateHud;
} }));

beforeEach(() => {
  vi.resetModules();
  h.hideFeedback.mockClear();
  h.render.mockClear();
  h.resize.mockClear();
  h.useModels.mockReset();
  h.loadModel.mockReset();
  h.pause.mockClear();
  h.updateHud.mockClear();
  h.modelEntries = {};
  h.loaderFails = false;
  h.sceneFails = false;
  h.contextLost = false;
  h.loadStatus.mockClear();
  h.coarse = false;
  h.now = performance.now();
  h.canvas = new ElementStub();
  Object.assign(h, installEntryDom());
  Object.assign(h.win, { matchMedia: () => ({ matches: false }) });
  // EventTarget lacks the browser's onclick property dispatch.
  const duck = document.getElementById("loading-duck")!;
  duck.addEventListener("click", (event) => duck.onclick?.call(duck, event));
  runInNewContext(duckInput, { document, window: h.win });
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

it("listens for sound activation during loading and releases it on a permanent page leave", async () => {
  const { successFeedback } = await import("../src/audio/feedback");
  const gesture = vi.spyOn(successFeedback, "onGesture");
  const dispose = vi.spyOn(successFeedback, "dispose");
  const listen = vi.spyOn(h.win, "addEventListener");
  await import("../src/bootstrap");
  for (const type of ["keydown", "pointerdown", "pointerup", "touchend"]) {
    expect(listen).toHaveBeenCalledWith(type, gesture, expect.objectContaining({ capture: true }));
    h.win.dispatchEvent(new Event(type));
  }
  expect(gesture).toHaveBeenCalledTimes(4);
  h.win.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  expect(dispose).not.toHaveBeenCalled();
  h.win.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: false }));
  expect(dispose).toHaveBeenCalledOnce();
  h.win.dispatchEvent(new Event("touchend"));
  expect(gesture).toHaveBeenCalledTimes(4);
});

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

function pendingModel() {
  let settle!: () => void;
  const request = new Promise<void>(resolve => { settle = resolve; });
  h.loadModel.mockReturnValue(request);
  return settle;
}

const element = (id: string) => h.elements.get(id)!;

it("keeps the last model pending past 20 seconds while the duck plays, then uncovers one successful draw", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.modelEntries = { child: "child.glb", duck: "duck.glb" };
  h.loadModel.mockRejectedValueOnce(new Error("child unavailable"));
  const settle = pendingModel();
  await import("../src/main");
  await vi.waitFor(() => expect(element("loading-progress").value).toBe(1));
  vi.advanceTimersByTime(21000);
  const duck = element("loading-duck");
  const caption = element("loading-play-caption");
  const status = element("loading-message").textContent;
  expect(status).toContain("お待ちください");
  expect(element("loading-retry").hidden).toBe(false);
  expect(h.loadStatus).toHaveBeenLastCalledWith(expect.stringContaining("1/2"));
  // EventTarget has no native activation. Check the production button and the
  // window listener, then deliver the click a browser generates for each key.
  expect(html).toMatch(/<button\b(?=[^>]*id="loading-duck")(?=[^>]*type="button")/);
  expect(html).not.toContain('id="loading-continue"');
  const keyTarget = { closest: (selector: string) => selector.split(", ").includes("button") };
  for (const code of ["Enter", "Space"]) {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { code, repeat: false });
    Object.defineProperty(event, "target", { value: keyTarget });
    h.win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    duck.dispatchEvent(new Event("click"));
  }
  for (let i = 0; i < 50; i++) duck.dispatchEvent(new Event("click"));
  expect(caption.textContent).toContain("52回");
  expect(duck.classList.contains("is-splashing")).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  h.win.dispatchEvent(Object.assign(new Event("keydown"), { code: "Escape" }));
  h.frame(h.now += 16);
  expect(h.hud.isSettingsOpen).toBe(false);
  expect(h.render).not.toHaveBeenCalled();
  expect(element("app").attributes.has("inert")).toBe(true);
  expect(element("loading-progress").value).toBe(1);
  expect(element("loading-message").textContent).toBe(status);

  settle();
  await vi.waitFor(() => expect(element("loading-progress").value).toBe(2));
  expect(h.loadStatus).toHaveBeenLastCalledWith(expect.stringContaining("1件の3Dモデル"));
  expect(element("loading").attributes.has("aria-hidden")).toBe(false);
  const uncover = vi.spyOn(h.app, "removeAttribute");
  h.render.mockImplementationOnce(() => expect(uncover).not.toHaveBeenCalled());
  frames(2);
  expect(uncover).toHaveBeenCalledExactlyOnceWith("inert");
  expect(element("loading-progress").value).toBe(3);
  expect(duck.classList.contains("is-splashing")).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  duck.dispatchEvent(new Event("click"));
  expect(caption.textContent).toContain("52回");
});

it("counts sauna residence during play and excludes settings and away time across resume", async () => {
  vi.spyOn(performance, "now").mockImplementation(() => h.now);
  const { LEVEL } = await import("../src/level/layout");
  const initial = await import("../src/core/initialState");
  const state = initial.createInitialState(LEVEL);
  Object.assign(state.player, { stage: "child", pos: LEVEL.waypoints.saunaIn, zone: "sauna_entry", wet: "dry", towel: "head" });
  state.milk.milk1 = state.milk.milk2 = "collected";
  state.guardian.escortRequested = true;
  vi.spyOn(initial, "createInitialState").mockReturnValue(state);
  await import("../src/main");
  const step = (ms: number) => h.frame(h.now += ms);
  const elapsed = () => h.updateHud.mock.lastCall![0].sauna.elapsed as number;
  step(16); // First draw finishes loading.
  step(1000);
  expect(elapsed()).toBeCloseTo(1);
  h.win.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code: "Escape", repeat: false, shiftKey: false }));
  expect(h.hud.isSettingsOpen).toBe(true);
  step(180000);
  h.hud.closeSettings();
  step(250);
  expect(elapsed()).toBeCloseTo(1.25);
  h.win.dispatchEvent(new Event("blur"));
  expect(h.pause).toHaveBeenCalledWith("away");
  step(300000);
  h.hud.continuePlay();
  step(500);
  expect(elapsed()).toBeCloseTo(1.75);
});

for (const stage of ["child","adult"] as const) for (const device of ["keyboard","touch"] as const) {
  it.each([false,true])(`${stage} releases held ${device} controls on sauna rest (dry before re-entry: %s)`,async dry => {
    vi.spyOn(performance,"now").mockImplementation(()=>h.now);
    const { LEVEL }=await import("../src/level/layout");
    const { SAUNA_LIMIT, DT }=await import("../src/core/tuning");
    const initial=await import("../src/core/initialState");
    const ticks=vi.spyOn(await import("../src/core/tick"),"tick");
    const state=initial.createInitialState(LEVEL);
    const w=LEVEL.waypoints;
    Object.assign(state.player,{stage,pos:{...w.saunaIn},zone:"sauna_entry",wet:"dry",towel:"head"});
    state.milk.milk1=state.milk.milk2="collected";
    if(stage==="adult") state.milk.milk3=state.milk.milk4="collected";
    state.sauna.elapsed=SAUNA_LIMIT[stage]-.2;
    state.guardian={at:8,pos:{...LEVEL.guardianPath[8]!},escortRequested:true};
    vi.spyOn(initial,"createInitialState").mockReturnValue(state);
    h.coarse=device==="touch";
    await import("../src/main");
    const step=(ms=1000*DT)=>h.frame(h.now+=ms);
    const current=()=>h.updateHud.mock.lastCall![0] as GameState;
    const key=(type:string,code:string,repeat=false,shiftKey=false)=>
      h.win.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{code,repeat,shiftKey}));
    const control=(name:string)=>element("touch").find(name)!;
    const pad=control("touch-pad"),run=control("touch-run"),interact=control("touch-primary");
    const pointer=(target:ElementStub,type:string,id:number)=>target.dispatchEvent(Object.assign(
      new Event(type,{cancelable:true}),{pointerId:id,pointerType:"touch",clientX:56,clientY:108}));
    const click=(button:ElementStub)=>button.dispatchEvent(Object.assign(new Event("click"),{detail:1}));
    step(); // reveal the first frame with the actual entry-point handlers
    if(device==="keyboard") {
      key("keydown","ShiftLeft",false,true);key("keydown","KeyS",false,true);
    } else {
      click(run); pointer(pad,"pointerdown",7);
    }
    step();
    expect(ticks.mock.lastCall![1].run).toBe(true);
    expect(current().player.pos.x).toBeGreaterThan(w.saunaIn.x);
    // An action queued before the timeout, and a button pressed but not yet released.
    if(device==="keyboard") key("keydown","KeyE",false,true);
    else { click(interact); pointer(interact,"pointerdown",9); }
    step(1000);
    expect(current().player).toMatchObject({pos:w.saunaDoorDry,zone:"bath",wet:"wet"});
    if(device==="touch") {
      expect(run.attributes.get("aria-pressed")).toBe("false");
      pointer(interact,"pointerup",9);
      interact.dispatchEvent(Object.assign(new Event("click"),{detail:dry ? 0 : 1,pointerType:"touch",pointerId:9}));
    }
    for(let i=0;i<75;i++) {
      if(device==="keyboard") {
        key("keydown","KeyS",true,true); key("keydown","KeyE",true,true);
      } else pointer(pad,"pointermove",7);
      step();
      expect(ticks.mock.lastCall![1]).toMatchObject({move:{x:0,z:0},interact:false,run:false});
      expect(current().player).toMatchObject({pos:w.saunaDoorDry,zone:"bath",wet:"wet"});
      expect(current().outcome.kind).toBe("playing");
    }
    if(device==="keyboard") {key("keyup","KeyS",false,true);key("keyup","KeyE",false,true);}
    else pointer(pad,"pointerup",7);
    if(dry) {
      if(device==="keyboard") { key("keydown","KeyE",false,true); key("keyup","KeyE",false,true); }
      else { pointer(interact,"pointerdown",9);pointer(interact,"pointerup",9);click(interact); }
      step();expect(current().player.wet).toBe("dry");
    }
    const releasedAt = current().tickCount;
    if(device==="keyboard") key("keydown","KeyS",false,true); // Shift itself was never released.
    else pointer(pad,"pointerdown",7); // Same physical pointer id, now a new press.
    step();expect(ticks.mock.lastCall![1].run).toBe(false);
    for(let i=0;i<60 && current().player.zone==="bath" && current().outcome.kind==="playing";i++) step();
    expect(current().tickCount-releasedAt).toBeGreaterThan(1);
    if(dry) {
      expect(current().player.zone).toBe("sauna_entry");
      expect(current().sauna.elapsed).toBeCloseTo(DT,7);
      expect(current().outcome.kind).toBe("playing");
      if(device==="keyboard") {
        key("keyup","ShiftLeft"); key("keydown","ShiftLeft",false,true);
      } else {
        pointer(run,"pointerdown",9); pointer(run,"pointerup",9); click(run);
      }
      step(); expect(ticks.mock.lastCall![1].run).toBe(true);
    } else expect(current().outcome).toEqual({kind:"gameOver",reason:"F5"});
  });
}

it("keeps the first tap and its handler when the external bootstrap arrives", async () => {
  const duck = document.getElementById("loading-duck")!;
  const firstHandler = duck.onclick;
  duck.dispatchEvent(new Event("click"));
  expect(element("loading-play-caption").textContent).toBe("ちゃぷん！ 1回");
  await import("../src/view/loading");
  expect(duck.onclick).toBe(firstHandler);
  duck.dispatchEvent(new Event("click"));
  expect(element("loading-play-caption").textContent).toBe("ぷかぷか。 2回");
});

it("responds with text only when reduced motion is requested", async () => {
  vi.useFakeTimers();
  Object.assign(h.win, { matchMedia: () => ({ matches: true }) });
  await import("../src/view/loading");
  element("loading-duck").dispatchEvent(new Event("click"));
  expect(element("loading-play-caption").textContent).toBe("ちゃぷん！ 1回");
  expect(element("loading-duck").classList.contains("is-splashing")).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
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

it.each(["settle first", "restore first"])("keeps startup gated across context loss (%s)", async order => {
  h.modelEntries = { duck: "duck.glb" };
  const settle = pendingModel();
  await import("../src/main");
  const { loading } = await import("../src/view/loading");
  const lost = new Event("webglcontextlost", { cancelable: true });
  h.canvas.dispatchEvent(lost);
  expect(lost.defaultPrevented).toBe(true);
  expect(element("loading-retry").hidden).toBe(false);
  const restore = () => h.canvas.dispatchEvent(new Event("webglcontextrestored"));
  async function settleAndWait() {
    settle();
    await vi.waitFor(() => expect(element("loading-progress").value).toBe(1));
  }
  if (order === "settle first") {
    await settleAndWait();
    expect(element("loading-message").textContent).toContain("復旧");
  } else {
    restore();
  }
  h.frame(h.now += 16);
  expect(loading.active).toBe(true);
  expect(loading.ready).toBe(false);
  expect(h.render).not.toHaveBeenCalled();
  expect(element("hud").attributes.has("inert")).toBe(true);
  if (order === "settle first") restore();
  else await settleAndWait();
  frames(2);
  expect(loading.active).toBe(false);
  expect(h.render).toHaveBeenCalledOnce();
  expect(h.pause).toHaveBeenLastCalledWith("contextRestored");
  expect(element("map").attributes.has("inert")).toBe(true);
});

it("blocks handoff when the initial draw loses WebGL before the loss event arrives", async () => {
  await import("../src/main");
  h.contextLost = true;
  h.frame(h.now += 16);
  expect(element("loading-message").textContent).toContain("復旧");
  expect(element("app").attributes.has("inert")).toBe(true);
  h.canvas.dispatchEvent(new Event("webglcontextlost"));
  h.contextLost = false;
  h.canvas.dispatchEvent(new Event("webglcontextrestored"));
  frames(1);
  expect(element("app").attributes.has("inert")).toBe(false);
});

it("keeps the existing recovery overlay after entry", async () => {
  await import("../src/main");
  frames(1);
  h.canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(h.pause).toHaveBeenLastCalledWith("contextLost");
  h.canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(h.pause).toHaveBeenLastCalledWith("contextRestored");
  frames(2);
  expect(h.render).toHaveBeenCalledOnce();
  expect(element("hud").attributes.has("inert")).toBe(false);
  expect(element("loading").attributes.get("aria-hidden")).toBe("true");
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
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  element("loading-retry").dispatchEvent(new Event("click"));
  expect(reload).toHaveBeenCalledOnce();
});

it("keeps retry and cleans up play when startup fails with a request outstanding", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.modelEntries = { duck: "duck.glb" };
  const settle = pendingModel();
  const { loading } = await import("../src/view/loading");
  element("loading-duck").dispatchEvent(new Event("click"));
  h.resize.mockImplementationOnce(() => { throw new Error("initialization failed"); });
  await import("../src/bootstrap");
  await vi.waitFor(() => expect(element("loading-progress").hidden).toBe(true));
  expect(vi.getTimerCount()).toBe(0);
  settle();
  await vi.waitFor(() => expect(h.useModels).toHaveBeenCalledOnce());
  h.canvas.dispatchEvent(new Event("webglcontextlost"));
  h.canvas.dispatchEvent(new Event("webglcontextrestored"));
  vi.advanceTimersByTime(21000);
  expect(loading.ready).toBe(false);
  expect(loading.active).toBe(true);
  expect(element("loading-message").textContent).toBe("銭湯を開けませんでした");
  expect(element("loading-progress").value).toBe(0);
  expect(element("loading-retry").hidden).toBe(false);
  expect(element("loading-duck").classList.contains("is-splashing")).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  element("loading-duck").dispatchEvent(new Event("click"));
  expect(element("loading-play-caption").textContent).toContain("1回");
});
