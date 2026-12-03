import { vi } from "vitest";
import type { Vector2 } from "three";
import type { GameState, HumanId } from "../../src/core/types";
import { installEntryDom } from "./entryDom";
import { attachCotton, loadRigAsset } from "./rigAssets";

const clock = vi.hoisted(() => ({ frame: (_ms: number) => {} }));
vi.mock("three", async () => ({
  ...await vi.importActual<typeof import("three")>("three"),
  WebGLRenderer: class {
    domElement = document.createElement("canvas");
    private width = 0;
    private height = 0;
    setPixelRatio() {}
    setSize(width: number, height: number) { this.width=width; this.height=height; }
    getSize(target: Vector2) { return target.set(this.width,this.height); }
    render() {}
    getContext() { return { isContextLost: () => false }; }
    setAnimationLoop(frame: (ms: number) => void) { clock.frame = frame; }
  },
}));
// Load the shipped GLBs directly; the scene, clock and input handlers are real.
vi.mock("../../src/view/modelEntry", async () => ({
  ...await vi.importActual<typeof import("../../src/view/modelEntry")>("../../src/view/modelEntry"),
  CHARACTER_MODEL_URLS: {}, ITEM_MODEL_URLS: {}, ENVIRONMENT_MODEL_URLS: {},
}));

export async function startRigEntry(id: HumanId, prepare: (state: GameState) => void) {
  vi.resetModules();
  const {elements,win} = installEntryDom();
  let ms = 0;
  vi.spyOn(performance,"now").mockImplementation(() => ms);
  const {LEVEL} = await import("../../src/level/layout");
  const initial = await import("../../src/core/initialState");
  const state = initial.createInitialState(LEVEL);
  state.player.stage = id;
  state.milk.milk1 = state.milk.milk2 = "collected";
  if (id === "adult") state.milk.milk3 = state.milk.milk4 = "collected";
  prepare(state);
  vi.spyOn(initial,"createInitialState").mockReturnValue(state);
  const {GameScene} = await import("../../src/view/scene");
  const resize = vi.spyOn(GameScene.prototype,"resize");
  await import("../../src/main");
  const scene = resize.mock.contexts[0]!;
  if (!(scene instanceof GameScene)) throw new Error("The entry point did not resize its scene");
  const root = await loadRigAsset(id);
  scene.setCharacterModel(id,root);
  const towel = await attachCotton(scene,id);
  const draws = vi.spyOn(scene,"positionCharacters");
  const input = (code: string, type: "keydown" | "keyup") =>
    win.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{code,repeat:false,shiftKey:false}));
  const key = (code: string) => { input(code,"keydown"); input(code,"keyup"); };
  const elapse = (elapsed: number) => { ms += elapsed; };
  const frame = (elapsed = 1000/60) => {
    elapse(elapsed);
    clock.frame(ms);
    return draws.mock.lastCall![0];
  };
  return {root,towel,scene,draws,key,input,frame,elapse,elements};
}
