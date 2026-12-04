import { describe, expect, it } from "vitest";
import { DISCOVERIES, inspectDiscovery, type DiscoveryId } from "../src/core/discoveryMemo";
import { createInitialState } from "../src/core/initialState";
import { tick } from "../src/core/tick";
import { EMPTY_INPUT, MILK_IDS, type Outcome } from "../src/core/types";
import { LEVEL } from "../src/level/layout";
import { discoveryMemoHtml } from "../src/view/discoveryMemo";

const cleared: Outcome = { kind: "cleared" };

describe("clear-screen discovery memo", () => {
  it.each([false, true])("clears on the existing exit step (inspected the garden stone: %s)", inspected => {
    const s = Object.assign(createInitialState(LEVEL), { discoveries: [] as DiscoveryId[] });
    Object.assign(s.player, { pos: { x: 21.5, z: 7 }, stage: "adult", wet: "dry", clothing: "clothed", towel: "head", zone: "pond_entrance" });
    for (const id of MILK_IDS) s.milk[id] = "collected";
    if (inspected) expect(inspectDiscovery(s, LEVEL)).toEqual({ id: "stone", added: true });
    const door = LEVEL.highDoors.frontExit.blocker;
    s.player.pos = { x: (door.minX + door.maxX) / 2 - 0.01, z: (door.minZ + door.maxZ) / 2 };
    s.player.zone = "genkan";
    s.belongings = { shoeKey: "used", shoes: "worn" };
    s.doors.frontExit = "open";
    const result = tick(s, { ...EMPTY_INPUT, move: { x: 1, z: 0 } }, LEVEL);
    expect(result.events).toContainEqual({ kind: "cleared" });
    expect(result.state.outcome).toEqual(cleared);
    const memo = discoveryMemoHtml(result.state);
    if (inspected) expect(memo).toContain(`<ul><li>${DISCOVERIES.stone.text}</li></ul>`);
    else expect(memo).toBe("");
  });

  it("does not add an overlay during play or on game over", () => {
    for (const outcome of [{ kind: "playing" }, { kind: "gameOver", reason: "F1" }] as const) {
      expect(discoveryMemoHtml({ outcome, discoveries: ["stone"] })).toBe("");
    }
    expect(discoveryMemoHtml({ outcome: cleared })).toBe("");
  });

  it("lists only found notes, once, in discovery order", () => {
    const html = discoveryMemoHtml({ outcome: cleared, discoveries: ["norenMen", "bucket", "norenMen"] });
    expect(html).toContain("銭湯みつけたメモ</h3>");
    expect(html).toContain(`<ul><li>${DISCOVERIES.norenMen.text}</li><li>${DISCOVERIES.bucket.text}</li></ul>`);
    expect(html).not.toContain(DISCOVERIES.stone.text);
    expect(html).not.toMatch(/未発見|達成率|[0-9]\/3|<button/);
  });

  it("does not display unknown IDs as notes", () => {
    const unknown = "unlisted" as DiscoveryId;
    expect(discoveryMemoHtml({ outcome: cleared, discoveries: [unknown] })).toBe("");
    const html = discoveryMemoHtml({ outcome: cleared, discoveries: [unknown, "stone"] });
    expect(html).toContain(`<ul><li>${DISCOVERIES.stone.text}</li></ul>`);
    expect(html).not.toContain(unknown);
  });
});
