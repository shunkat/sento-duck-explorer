import { describe, expect, it } from "vitest";
import { LEVEL } from "../src/level/layout";
import { SAUNA_CEILING_Y, SAUNA_CROWD_GAPS, SAUNA_GALLERY, SAUNA_MILK, SAUNA_ROUTE, SAUNA_TIERS } from "../src/level/sauna";
import type { HumanId } from "../src/core/types";
import { bathFooting } from "../src/sim/bathing";
import { deriveView } from "../src/view/deriveView";
import { FollowCamera } from "../src/view/camera";
import { CEILING_Y, obstaclesFor } from "../src/view/shoulder";
import { Sim } from "./helpers/sim";

function inSauna(stage: HumanId) {
  const sim = new Sim();
  Object.assign(sim.state.player, { stage, pos: { ...LEVEL.waypoints.saunaIn }, zone: "sauna_entry", wet: "dry", towel: "head" });
  sim.state.milk.milk1 = sim.state.milk.milk2 = "collected";
  if (stage === "adult") sim.state.milk.milk3 = sim.state.milk.milk4 = "collected";
  sim.state.guardian.escortRequested = true;
  return sim;
}

describe("six sauna levels and a separate crowd passage", () => {
  it.each(["child", "adult"] as const)("%s walks up every level and back down using ordinary movement", stage => {
    const sim = inSauna(stage);
    const heights: number[] = [];
    const step = sim.step.bind(sim);
    sim.step = input => {
      const result = step(input);
      const view = deriveView(sim.state, LEVEL);
      const floor = bathFooting(LEVEL, sim.pos()).ground;
      expect(view.focus.y - view.characters[stage].height / 2).toBeCloseTo(floor, 8);
      heights.push(floor);
      return result;
    };
    const stair = SAUNA_ROUTE.slice(0, 4);
    sim.walk(stair);
    expect(heights.at(-1)).toBeCloseTo(1.75);
    for (const tier of SAUNA_TIERS) expect(heights.some(y => Math.abs(y - tier.floorY) < 1e-8)).toBe(true);
    sim.walk([...stair].reverse());
    sim.walk([LEVEL.waypoints.saunaIn]);
    expect(heights.at(-1)).toBe(0);
    for (let i = 1; i < heights.length; i++) expect(Math.abs(heights[i]! - heights[i - 1]!)).toBeLessThanOrEqual(.175 + 1e-8);
    expect(sim.log.some(e => e.kind === "saunaRest")).toBe(false);
  });

  it("Child reaches milk through the side gallery, remains Child, restores there and walks out", () => {
    const sim = inSauna("child");
    sim.walk(SAUNA_ROUTE);
    sim.press("interact");
    expect(sim.state.milk.milk3).toBe("collected");
    expect(sim.stage).toBe("child");
    expect(sim.state.milk.milk4).toBe("available");
    expect(deriveView(sim.state, LEVEL).milk.milk3.pos.y).toBe(SAUNA_GALLERY.floorY);
    sim.press("restart");
    expect(sim.pos()).toEqual(SAUNA_MILK);
    sim.walk([...SAUNA_ROUTE].reverse());
    sim.walk([LEVEL.waypoints.saunaIn, LEVEL.waypoints.saunaDoorDry]);
    expect(sim.state.player.zone).toBe("bath");
    expect(sim.state.player.wet).toBe("wet");
    expect(sim.log.some(e => e.kind === "saunaRest")).toBe(false);
  });

  it("Adult reaches the top landing but cannot squeeze through the first gallery crowd", () => {
    const sim = inSauna("adult");
    sim.walk(SAUNA_ROUTE.slice(0, -1));
    sim.hold({ x: -1, z: 0 }, 240);
    expect(sim.pos().x).toBeGreaterThan(SAUNA_CROWD_GAPS[2]!.box.maxX);
    expect(bathFooting(LEVEL, sim.pos()).ground).toBe(SAUNA_GALLERY.floorY);
    sim.walk([...SAUNA_ROUTE.slice(0, -1)].reverse());
    sim.walk([LEVEL.waypoints.saunaIn]);
    expect(sim.state.outcome.kind).toBe("playing");
  });

  it.each([false, true])("keeps the raised room camera above its floor and below its local roof (touch=%s)", touch => {
    const sim = inSauna("adult");
    sim.walk(SAUNA_ROUTE.slice(0, 4));
    const view = deriveView(sim.state, LEVEL);
    const camera = new FollowCamera();
    camera.setViewport(touch ? 390 : 1200, touch ? 844 : 800, touch);
    const obs = obstaclesFor(LEVEL, sim.state.doors);
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      camera.lookAlong(yaw);
      const pose = camera.update("adult", view.focus, 1, obs);
      expect(pose.eye.y).toBeGreaterThan(CEILING_Y);
      expect(pose.eye.y).toBeLessThanOrEqual(SAUNA_CEILING_Y - .15);
      expect(pose.eye.y).toBeGreaterThan(bathFooting(LEVEL, sim.pos()).ground + 1.5);
    }
    const bath = camera.update("adult", { x: 9, y: .85, z: 2.4 }, 1, obs);
    expect(bath.eye.y).toBeLessThanOrEqual(CEILING_Y - .15);
  });
});
