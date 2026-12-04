import { afterEach, expect, it, vi } from "vitest";
import { DISCOVERIES, type DiscoveryId } from "../src/core/discoveryMemo";
import { toCore, zoneOf } from "../src/core/initialState";
import { MILK_IDS, type GameState, type Vec2 } from "../src/core/types";
import { FLOATING_PROP_SITES } from "../src/level/floatingProps";
import { LEVEL } from "../src/level/layout";
import { box } from "../src/sim/geometry";
import { startGameEntry } from "./helpers/rigEntry";

afterEach(() => {
  vi.doUnmock("../src/level/layout");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function place(state: GameState, pos: Vec2): void {
  state.player.pos = { ...pos };
  state.player.zone = zoneOf(LEVEL, pos);
}

function adult(state: GameState): void {
  Object.assign(state.player, { stage: "adult", clothing: "clothed", wet: "dry", towel: "head" });
  for (const milk of MILK_IDS) state.milk[milk] = "collected";
}

async function enter(prepare: (s: GameState) => void, touch = false) {
  const game = await startGameEntry(prepare, touch);
  const { Hud } = await import("../src/view/hud");
  const updates = vi.spyOn(Hud.prototype, "update");
  const events = vi.spyOn(Hud.prototype, "onEvents");
  const draws = vi.spyOn(game.scene, "render");
  const part = (root: string, cls: string) => game.elements.get(root)!.find(cls)!;
  const click = (root: string, cls: string) => part(root, cls).dispatchEvent(new Event("click"));
  const interact = () => {
    if (touch) click("touch", "touch-primary");
    else game.key("KeyE");
    game.frame();
  };
  game.frame(); // Uncover the initial scene; the next frame advances play.
  game.frame();
  return { ...game, part, click, interact, events, draws, state: () => updates.mock.lastCall![0] };
}
type Game = Awaited<ReturnType<typeof enter>>;

const pauses = ["settings", "map", "touch menu", "blur", "hidden", "pagehide", "context loss"] as const;
function pause(game: Game, reason: typeof pauses[number]): () => void {
  if (reason === "settings") {
    game.click("hud", "hud-settings-button");
    return () => game.click("hud", "hud-settings-close");
  }
  if (reason === "map") {
    game.click("map", "minimap-button");
    return () => game.click("map", "minimap-close");
  }
  if (reason === "touch menu") {
    game.click("touch", "touch-menu-button");
    return () => game.click("touch", "touch-menu-close");
  }
  if (reason === "context loss") game.scene.renderer.domElement.dispatchEvent(new Event("webglcontextlost"));
  else if (reason === "hidden") {
    Object.assign(document, { visibilityState: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  } else {
    game.win.dispatchEvent(Object.assign(new Event(reason), { persisted: true }));
  }
  return () => {
    if (reason === "context loss") game.scene.renderer.domElement.dispatchEvent(new Event("webglcontextrestored"));
    if (reason === "hidden") {
      Object.assign(document, { visibilityState: "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    // The DOM double does not parse innerHTML. Deliver the displayed button's delegated click.
    const overlay = game.part("hud", "hud-pause");
    expect((overlay as unknown as HTMLElement).innerHTML).toContain('data-action="continue"');
    Object.assign(overlay, { closest: () => ({ getAttribute: () => "continue" }) });
    overlay.dispatchEvent(new Event("click"));
  };
}

it.each(pauses)("delivers one growth sound and NPC cue, then silences %s and restore", async reason => {
  const start = vi.fn(), stop = vi.fn();
  vi.stubGlobal("AudioContext", class {
    state = "running";
    destination = {};
    createBuffer(_channels: number, length: number) { return { getChannelData: () => new Float32Array(length) }; }
    createBufferSource() { return { connect() {}, disconnect() {}, start, stop }; }
  });
  const touch = reason === "touch menu" || reason === "hidden";
  const game = await enter(s => {
    s.milk.milk1 = "collected";
    place(s, LEVEL.nodes.milk2);
  }, touch);
  const { successFeedback } = await import("../src/audio/feedback");
  const { BathVisitors } = await import("../src/view/bathVisitors");
  const surprised = vi.spyOn(BathVisitors.prototype, "onGrowth");
  // This audio double can start immediately after the browser activation callback.
  successFeedback.onGesture({ type: touch ? "touchend" : "keydown", isTrusted: true } as Event);
  game.interact();
  expect(start).toHaveBeenCalledOnce();
  expect(surprised).toHaveBeenCalledOnce();
  expect(game.part("hud", "hud-toast").textContent).toContain("子ども");
  expect(game.events.mock.lastCall![0].map(e => e.kind)).toEqual(["grew", "checkpointSaved"]);

  const resume = pause(game, reason);
  expect(stop).toHaveBeenCalledOnce();
  const tick = game.state().tickCount;
  game.interact();
  game.frame(2000);
  expect(game.state().tickCount).toBe(tick);
  resume();
  game.frame();
  game.interact();
  game.key("KeyR");
  game.frame();
  expect(game.events.mock.lastCall![0]).toEqual([{ kind: "restored", id: "childGrown" }]);
  expect(game.part("hud", "hud-toast").textContent).toContain("再開");
  expect(start).toHaveBeenCalledOnce();
  expect(surprised).toHaveBeenCalledOnce();
});

it.each([
  { touch: false, ready: false }, { touch: true, ready: false },
  { touch: false, ready: true }, { touch: true, ready: true },
])("prioritizes an overlapping bottle over a note (touch $touch, ready $ready)", async ({ touch, ready }) => {
  // Co-locate a landmark and the real bottle to exercise the shared hint and input priority.
  vi.doMock("../src/level/layout", async load => {
    const original = await load<typeof import("../src/level/layout")>();
    const level = original.LEVEL;
    const { x, z } = level.nodes.milk2;
    const stone = level.decor.find(d => d.kind === "stone")!;
    const decor = [...level.decor.filter(d => d.kind !== "stone"), { ...stone, box: box(x-.05, z-.05, x+.05, z+.05) }];
    return { ...original, LEVEL: { ...level, decor } };
  });
  const game = await enter(s => {
    if (ready) s.milk.milk1 = "collected";
    place(s, LEVEL.nodes.milk2);
  }, touch);
  const { discoveryHint } = await import("../src/core/discoveryMemo");
  const layout = await import("../src/level/layout");
  const withoutBottle = structuredClone(game.state());
  withoutBottle.milk.milk2 = "collected";
  expect(discoveryHint(withoutBottle, layout.LEVEL)).toBe(DISCOVERIES.stone.label);
  const target = game.draws.mock.lastCall![3]?.target;
  expect(target).toMatchObject({ kind: "milk", available: ready });
  expect(target!.label).toContain(ready ? "牛乳びんを飲む" : "先に");
  expect(game.part("touch", "touch-primary").textContent).toBe(target!.label.replace(/^Eキーで/, ""));
  game.interact();
  if (ready) expect(game.state().player.stage).toBe("child");
  else expect(game.part("hud", "hud-toast").textContent).toBe(target!.label);
  expect(game.state().discoveries).toEqual([]);
});

it.each([false, true])("records an inspection once and restores only saved notes (touch %s)", async touch => {
  const game = await enter(s => {
    adult(s);
    place(s, { x: 5.15, z: 0.85 });
    s.discoveries = ["stone"];
    s.lastCheckpoint = "adultGrown";
    s.checkpoints.adultGrown = toCore(s);
  }, touch);
  const prompt = game.part("hud", "hud-prompt");
  const primary = game.part("touch", "touch-primary");
  expect(touch ? primary.textContent : prompt.textContent).toContain(DISCOVERIES.bucket.label);
  expect(prompt.hidden).toBe(touch);
  game.click("hud", "hud-settings-button");
  const help = game.part("hud", "hud-help-toggle").children[0]!;
  const sound = game.part("hud", "hud-success-sound").children[0]!;
  for (const box of [help, sound]) {
    Object.assign(box, { checked: false });
    box.dispatchEvent(new Event("change"));
  }
  game.click("hud", "hud-settings-close");
  game.frame();
  expect(prompt.hidden).toBe(true);
  expect(primary.textContent).toBe("調べる");
  game.interact();
  expect(game.part("hud", "hud-toast").textContent).toContain(DISCOVERIES.bucket.text);
  expect(game.state().discoveries).toEqual(["stone", "bucket"]);
  game.interact();
  expect(game.events.mock.lastCall![0]).toEqual([]);
  game.key("KeyR");
  game.frame();
  expect(game.state().discoveries).toEqual(["stone"]);
  expect((await import("../src/audio/feedback")).successFeedback.enabled).toBe(false);
});

it.each([
  { notes: [] }, { notes: ["stone"] }, { notes: ["norenMen", "bucket", "stone"] },
] satisfies { notes: DiscoveryId[] }[])(
  "lists $notes on exit and clears the notes on replay", async ({ notes }) => {
    const game = await enter(s => {
      adult(s);
      s.discoveries = [...notes];
      s.belongings = { shoeKey: "used", shoes: "worn" };
      s.doors.frontExit = "open";
      const door = LEVEL.highDoors.frontExit.blocker;
      place(s, { x: (door.minX + door.maxX) / 2 - 0.01, z: (door.minZ + door.maxZ) / 2 });
    });
    game.input("KeyS", "keydown"); // Initial view faces west, so backing up crosses the east exit.
    game.frame();
    expect(game.state().outcome.kind).toBe("cleared");
    const html = (game.part("hud", "hud-overlay") as unknown as HTMLElement).innerHTML;
    expect(html.includes("銭湯みつけたメモ")).toBe(notes.length > 0);
    expect([...html.matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1])).toEqual(notes.map(id => DISCOVERIES[id].text));
    const { successFeedback } = await import("../src/audio/feedback");
    successFeedback.setEnabled(false);
    game.key("KeyR");
    game.frame();
    expect(game.state()).toMatchObject({ player: { stage: "duck" }, discoveries: [] });
    expect(successFeedback.enabled).toBe(false);
  });

it.each(FLOATING_PROP_SITES)("$kind freezes during a pause and needs a fresh swim to move again", async site => {
  const game = await enter(s => place(s, { x: site.x + 0.82, z: site.z }));
  const root = game.scene.floatingProps.root;
  expect(root.parent?.type).toBe("Scene");
  const pivot = root.getObjectByName(site.kind)!;
  const axis = site.kind === "woodenTop" ? "x" : "y";
  const swim = (key: string, frames: number) => {
    game.input(key, "keydown");
    for (let i = 0; i < frames; i++) game.frame();
    game.input(key, "keyup");
  };
  for (const reason of ["map", "settings", "blur"] as const) {
    swim("KeyW", 15);
    for (let i = 0; i < 4; i++) game.frame();
    const angle = pivot.rotation[axis];
    expect(Math.abs(angle)).toBeGreaterThan(0.05);
    const resume = pause(game, reason);
    game.frame(2000);
    expect(pivot.rotation[axis]).toBe(angle);
    resume();
    game.frame();
    game.frame();
    expect(pivot.rotation[axis]).toBe(0);
    swim("KeyS", 15);
    expect(game.state().player.pos.x - site.x).toBeGreaterThan(0.75);
  }
  swim("KeyW", 15);
  expect(Math.abs(pivot.rotation[axis])).toBeGreaterThan(0);
  game.key("KeyR");
  game.frame();
  expect(game.state().player.pos).toEqual(LEVEL.start);
  expect(pivot.rotation[axis]).toBe(0);
});

it.each(FLOATING_PROP_SITES)("$kind answers the first fresh stroke into it right after a pause", async site => {
  const axis = site.kind === "woodenTop" ? "x" : "y";
  for (const reason of ["map", "settings", "blur"] as const) {
    // Outside the approach circle at the pause. One slow 50 ms frame carries the first stroke inside.
    const game = await enter(s => place(s, { x: site.x + 0.6, z: site.z }));
    const pivot = game.scene.floatingProps.root.getObjectByName(site.kind)!;
    pause(game, reason)();
    game.elapse(12);
    game.input("KeyW", "keydown");
    game.frame(38);
    game.input("KeyW", "keyup");
    const { x, z } = game.state().player.pos;
    expect(Math.hypot(x - site.x, z - site.z)).toBeCloseTo(0.525, 4);
    let peak = Math.abs(pivot.rotation[axis]);
    for (let i = 0; i < 90; i++) {
      game.frame();
      peak = Math.max(peak, Math.abs(pivot.rotation[axis]));
    }
    expect(peak, reason).toBeGreaterThan(site.kind === "woodenTop" ? 0.5 : 1.1);
  }
});
