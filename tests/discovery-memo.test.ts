import { describe, expect, it } from "vitest";
import { interactTarget, type InteractTarget } from "../src/core/actions";
import { restoreLatest, takeSnapshot } from "../src/core/checkpoints";
import { DISCOVERIES, discoveryHint, inspectDiscovery, type DiscoveryId } from "../src/core/discoveryMemo";
import { createInitialState, zoneOf } from "../src/core/initialState";
import { tick } from "../src/core/tick";
import { EMPTY_INPUT, type GameState, type Stage, type Vec2 } from "../src/core/types";
import { LEVEL, type Level } from "../src/level/layout";
import { box } from "../src/sim/geometry";
import { playerClear, Sim } from "./helpers/sim";

const W = LEVEL.waypoints;
const basinAisle = { x: 5.15, z: 0.85 };
const gardenStone = { x: 21.5, z: 7 };

function place(s: GameState, pos: Vec2): void {
  s.player.pos = { ...pos };
  s.player.zone = zoneOf(LEVEL, pos);
}

function playerAt(pos: Vec2, stage: Stage = "adult") {
  const s = createInitialState(LEVEL);
  place(s, pos);
  s.player.stage = stage;
  if (stage !== "duck") {
    s.player.towel = "head";
    s.player.wet = "dry";
    s.milk.milk1 = s.milk.milk2 = "collected";
  }
  if (stage === "adult") {
    s.player.clothing = "clothed";
    s.milk.milk3 = s.milk.milk4 = "collected";
  }
  return Object.assign(s, { discoveries: [] as DiscoveryId[] });
}

/** Put only the test stone at this point to force a conflict with real map geometry or actions. */
function stoneAt(p: Vec2): Level {
  const stone = LEVEL.decor.find(d => d.kind === "stone")!;
  return { ...LEVEL, decor: [{ ...stone, box: box(p.x - 0.05, p.z - 0.05, p.x + 0.05, p.z + 0.05) }] };
}

describe("optional discoveries", () => {
  it.each([
    { id: "bucket", from: W.bathAisle, path: [{ x: 5.15, z: 1.8 }, basinAisle] },
    { id: "norenMen", from: { x: 6.8, z: -7 }, path: [W.receptionIn] },
    { id: "stone", from: W.gardenIn, path: [gardenStone] },
  ] as const)("can walk up to $id; looking is free and repeat presses are quiet", ({ id, from, path }) => {
    const sim = new Sim();
    sim.state = playerAt(from);
    expect(discoveryHint(sim.state, LEVEL)).toBeNull();
    sim.walk([...path], { maxTicks: 180 });
    const before = structuredClone(sim.state);
    expect(discoveryHint(sim.state, LEVEL)).toBe(DISCOVERIES[id].label);
    expect(sim.state).toEqual(before);
    expect(inspectDiscovery(sim.state, LEVEL)).toEqual({ id, added: true });
    expect(discoveryHint(sim.state, LEVEL)).toBeNull();
    expect(inspectDiscovery(sim.state, LEVEL)).toEqual({ id, added: false });
    expect(sim.state).toEqual({ ...before, discoveries: [id] });
  });

  it("selects only the featured basin and stone, independent of decor ordering", () => {
    const level = { ...LEVEL, decor: [...LEVEL.decor].reverse() };
    expect(discoveryHint(playerAt(basinAisle), level)).toBe(DISCOVERIES.bucket.label);
    expect(discoveryHint(playerAt(gardenStone), level)).toBe(DISCOVERIES.stone.label);
    for (const pos of [{ x: 9.94, z: 0.85 }, { x: 21.5, z: 11.6 }]) {
      const s = playerAt(pos);
      s.belongings.shoeKey = "held";
      expect(interactTarget(s, level)).toBeNull();
      expect(inspectDiscovery(s, level)).toBeNull();
    }
  });

  it.each([
    { obstacle: "changing-room wall", pos: { x: 4.82, z: -0.5 } },
    { obstacle: "washing stool", pos: { x: 4.71, z: 1.17 } },
  ])("cannot inspect a nearby basin through the $obstacle", ({ pos }) => {
    const s = playerAt(pos, "child");
    expect(playerClear(s)).toEqual([]);
    expect(Math.hypot(pos.x - 4.82, pos.z - 0.21)).toBeLessThan(1);
    expect(interactTarget(s, LEVEL)).toBeNull();
    expect(discoveryHint(s, LEVEL)).toBeNull();
    expect(inspectDiscovery(s, LEVEL)).toBeNull();
    expect(s.discoveries).toEqual([]);
  });

  it("uses the current door panel even when the handle is out of reach", () => {
    const level = stoneAt({ x: 11.14, z: -6.6 });
    const s = playerAt({ x: 10.4, z: -6.1 });
    s.belongings = { shoeKey: "used", shoes: "worn" };
    expect(interactTarget(s, level)).toBeNull();
    expect(inspectDiscovery(s, level)).toBeNull();
    s.doors.frontExit = "open";
    expect(inspectDiscovery(s, level)).toEqual({ id: "stone", added: true });
  });

  it("has a one-metre reach and stops offering notes after play ends", () => {
    const s = playerAt({ x: 21.5, z: 7.41 });
    expect(inspectDiscovery(s, LEVEL)).toBeNull();
    place(s, { x: 21.5, z: 7.39 });
    expect(discoveryHint(s, LEVEL)).toBe(DISCOVERIES.stone.label);
    for (const outcome of [{ kind: "gameOver", reason: "F2" }, { kind: "cleared" }] as const) {
      s.outcome = outcome;
      expect(discoveryHint(s, LEVEL)).toBeNull();
      expect(inspectDiscovery(s, LEVEL)).toBeNull();
    }
    expect(s.discoveries).toEqual([]);
  });

  it("yields to each existing E action, including a blocked action with a hint", () => {
    const escort = playerAt(W.gateIn, "child");
    escort.guardian.pos = { ...LEVEL.guardianPath[3]! };
    escort.guardian.at = 3;
    const drying = playerAt(W.saunaDoorDry);
    drying.player.wet = "wet";
    const shoes = playerAt({ x: LEVEL.exitItems.shoeLocker.x, z: -7.7 });
    shoes.belongings.shoeKey = "held";
    const door = playerAt(W.frontExitIn);
    door.belongings = { shoeKey: "used", shoes: "worn" };
    const cases: [InteractTarget["kind"], GameState][] = [
      ["milk", playerAt(LEVEL.nodes.milk1, "duck")],
      ["milk", playerAt(LEVEL.nodes.milk2, "duck")],
      ["guardian", escort], ["dry", drying], ["clothing", playerAt(LEVEL.locker)],
      ["shoeKey", playerAt(LEVEL.exitItems.shoeKey)], ["shoes", shoes], ["highDoor", door],
    ];
    for (const [kind, s] of cases) {
      const level = stoneAt(s.player.pos);
      const primary = interactTarget(s, level);
      expect(primary?.kind).toBe(kind);
      if (primary?.id === "milk2") expect(primary.available).toBe(false);
      const before = structuredClone(s);
      expect(discoveryHint(s, level)).toBeNull();
      expect(inspectDiscovery(s, level)).toBeNull();
      expect(s).toEqual(before);
      Object.assign(s, { discoveries: ["stone"] });
      expect(inspectDiscovery(s, level)).toBeNull();
    }
  });

  it("restores the notes saved at the key checkpoint and drops later notes", () => {
    const s = playerAt(gardenStone);
    s.checkpoints.adultGrown = takeSnapshot(s, "adultGrown", LEVEL);
    s.lastCheckpoint = "adultGrown";
    expect(inspectDiscovery(s, LEVEL)).toEqual({ id: "stone", added: true });
    expect(restoreLatest(s)).toMatchObject({ discoveries: [] });

    place(s, LEVEL.exitItems.shoeKey);
    const saved = tick(s, { ...EMPTY_INPUT, interact: true }, LEVEL);
    expect(saved.events).toContainEqual({ kind: "checkpointSaved", id: "shoeKeyFound" });
    place(saved.state, basinAisle);
    expect(inspectDiscovery(saved.state, LEVEL)).toEqual({ id: "bucket", added: true });
    expect(saved.state.checkpoints.shoeKeyFound).toMatchObject({ discoveries: ["stone"] });

    const replay = tick(saved.state, { ...EMPTY_INPUT, restart: true, interact: true }, LEVEL);
    expect(replay.events).toEqual([{ kind: "restored", id: "shoeKeyFound" }]);
    expect(replay.state).toMatchObject({ discoveries: ["stone"] });
    place(replay.state, gardenStone);
    expect(inspectDiscovery(replay.state, LEVEL)).toEqual({ id: "stone", added: false });
    place(replay.state, basinAisle);
    expect(inspectDiscovery(replay.state, LEVEL)).toEqual({ id: "bucket", added: true });
    expect(replay.state.checkpoints.shoeKeyFound).toMatchObject({ discoveries: ["stone"] });
  });

  it("starts each game with an empty memo, including a snapshot without the field", () => {
    const previous = playerAt(basinAisle);
    inspectDiscovery(previous, LEVEL);
    const fresh: GameState & { discoveries?: DiscoveryId[] } = createInitialState(LEVEL);
    expect(fresh.discoveries ?? []).toEqual([]);
    Reflect.deleteProperty(fresh.checkpoints.start!, "discoveries");
    const restored = restoreLatest(fresh);
    const level = stoneAt(restored.player.pos);
    expect(inspectDiscovery(restored, level)).toEqual({ id: "stone", added: true });
    expect(previous.discoveries).toEqual(["bucket"]);
  });
});
