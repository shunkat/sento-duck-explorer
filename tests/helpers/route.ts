// Input-only route scripts. Every state change passes through tick.
import { expect } from "vitest";
import { LEVEL } from "../../src/level/layout";
import type { Sim } from "./sim";
const W = LEVEL.waypoints;

export function duckFindsFirstMilk(sim: Sim): void {
  sim.walk([W.tubWestDeep, W.troughGap, W.tubMilkSwim]);
  sim.press("interact");
  expect(sim.stage).toBe("duck");
  expect(sim.state.milk.milk1).toBe("collected");
}

/** Duck explores the hole first, then grows only at the shallow pool. */
export function duckDrinksMilk1(sim: Sim): void {
  expect(sim.stage).toBe("duck");
  duckFindsFirstMilk(sim);
  sim.walk([W.poolIn, W.milk1Swim]);
  sim.press("interact");
  expect(sim.stage).toBe("child");
  expect(sim.state.milk.milk2).toBe("collected");
  expect(sim.state.lastCheckpoint).toBe("childGrown");
}

export function childAsksGuardian(sim: Sim): void {
  sim.walk([W.passageSouth, W.passageNorth, W.gateIn]);
  sim.idle(180);
  sim.press("interact");
  expect(sim.state.guardian.escortRequested).toBe(true);
  expect(sim.state.doors.kidsGate).toBe("open");
  sim.walk([W.gateOut, { x: 3.1, z: 2.3 }, W.bathMid, W.saunaDoorDry]);
}

// Each alternating gap fits Child; the bottles never grow Adult behind these rows.
export const SAUNA_CROWD_ROUTE = [
  W.saunaIn, { x: 13.6, z: 1.9 }, { x: 15.13, z: 1.9 },
  { x: 15.13, z: 0.8 }, { x: 16.53, z: 0.8 }, { x: 16.53, z: 2.9 },
  { x: 17.9, z: 2.9 }, { x: 17.9, z: .64 }, W.saunaMilkStand,
];
export function childDrinksSaunaMilk(sim: Sim): void {
  sim.press("interact"); // dry before entering
  sim.idle(120);
  sim.walk(SAUNA_CROWD_ROUTE);
  sim.press("interact");
  expect(sim.state.milk.milk3).toBe("collected");
  expect(sim.stage).toBe("child");
}

export function saunaToOpenAir(sim: Sim): void {
  sim.walk([...SAUNA_CROWD_ROUTE].reverse());
  sim.walk([W.saunaDoorDry, W.bathMid, W.tubNorth, W.eastAisle, W.openAirDoorBath, W.openAirIn,
    { x: 18.8, z: 7.2 }, { x: 18.8, z: W.openAirMilkStand.z }, W.openAirMilkStand]);
}

export function openAirToBath(sim: Sim): void {
  sim.walk([{ x: 18.8, z: sim.pos().z }, { x: 18.8, z: 7.2 }, W.openAirIn, W.openAirDoorBath, W.eastAisle, W.tubNorth, W.bathMid, { x: 3.1, z: 2.3 }, W.gateOut]);
}

/** Child crosses the sauna crowd both ways, then grows at the open-air bath. */
export function childDrinksMilk2(sim: Sim): void {
  expect(sim.stage).toBe("child");
  childAsksGuardian(sim);
  childDrinksSaunaMilk(sim);
  saunaToOpenAir(sim);
  sim.press("interact");
  expect(sim.stage).toBe("adult");
  expect(sim.state.milk.milk4).toBe("collected");
  expect(sim.state.lastCheckpoint).toBe("adultGrown");
  openAirToBath(sim);
  sim.walk([W.gateIn]);
}

/** Adult explores the garden bank and reaches the high personal-key hook. */
export function adultCollectsShoeKey(sim: Sim): void {
  expect(sim.stage).toBe("adult");
  if (sim.state.player.zone !== "open_air" && sim.state.player.zone !== "pond_entrance") {
    sim.walk([W.gateOut, { x: 3.1, z: 2.3 }, W.bathMid, W.tubNorth, W.eastAisle, W.openAirDoorBath, W.openAirIn]);
  }
  if (sim.state.player.zone !== "pond_entrance") sim.walk([{ x: 18.8, z: 7.2 }, W.gardenGateOut, W.gardenIn]);
  sim.walk([LEVEL.exitItems.shoeKey]);
  sim.press("interact");
  expect(sim.state.belongings.shoeKey).toBe("held");
  expect(sim.state.lastCheckpoint).toBe("shoeKeyFound");
  sim.walk([W.gardenIn, W.gardenGateOut, { x: 18.8, z: 7.2 }]);
}

export function adultDriesAndDresses(sim: Sim): void {
  expect(sim.stage).toBe("adult");
  if (sim.state.belongings.shoeKey === "garden") adultCollectsShoeKey(sim);
  if (sim.state.player.zone === "pond_entrance") sim.walk([W.gardenIn, W.gardenGateOut]);
  if (sim.state.player.zone === "open_air") openAirToBath(sim);
  else sim.walk([W.gateOut]);
  sim.walk([W.bathDoorDry]);
  sim.press("interact");
  expect(sim.state.player.wet).toBe("dry");
  sim.walk([W.changingIn, { x: LEVEL.locker.x + 0.6, z: LEVEL.locker.z }]);
  sim.press("interact");
  expect(sim.state.player.clothing).toBe("clothed");
}

export function adultGetsShoes(sim: Sim): void {
  if (sim.state.player.zone === "changing") sim.walk([W.lockerAisle, W.screenPassage, W.receptionDoorIn, W.receptionIn, W.genkanIn]);
  sim.walk([{ x: LEVEL.exitItems.shoeLocker.x, z: -7.75 }]);
  sim.press("interact");
  expect(sim.state.belongings).toEqual({ shoeKey: "used", shoes: "worn" });
  expect(sim.state.lastCheckpoint).toBe("shoesWorn");
}

export function adultOpensFrontExit(sim: Sim): void {
  if (sim.state.belongings.shoes !== "worn") adultGetsShoes(sim);
  sim.walk([W.genkanIn, W.frontExitIn]);
  sim.press("interact");
  expect(sim.state.doors.frontExit).toBe("open");
}
export function adultLeaves(sim: Sim): void {
  sim.walk([W.streetIn], { allowEnd: true });
  expect(sim.state.outcome).toEqual({ kind: "cleared" });
}
export function fullRoute(sim: Sim): void {
  duckDrinksMilk1(sim);
  childDrinksMilk2(sim);
  adultCollectsShoeKey(sim);
  adultDriesAndDresses(sim);
  adultGetsShoes(sim);
  adultOpensFrontExit(sim);
  adultLeaves(sim);
}
