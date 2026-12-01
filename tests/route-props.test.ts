import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createInitialState } from "../src/core/initialState";
import { LEVEL } from "../src/level/layout";
import { deriveView, statusLines } from "../src/view/deriveView";
import { ModelLibrary } from "../src/view/models";
import { ExitProps } from "../src/view/routeProps";

describe("personal shoe-locker key presentation", () => {
  it("uses the existing key once, follows pickup visibility and restores its garden placement", async () => {
    const props = new ExitProps(LEVEL);
    const state = createInitialState(LEVEL);
    const library = new ModelLibrary();
    const bytes = readFileSync(new URL("../public/models/sauna_key.glb", import.meta.url));
    await library.parse("shoe_key", bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(library.get("shoe_key")).not.toBeNull();
    props.use(library);
    props.use(library);
    expect(props.key.children.filter(child => child.userData.source === library.get("shoe_key")!.root)).toHaveLength(1);
    expect(props.key.getObjectByName("shoe_key_fallback")!.visible).toBe(false);
    props.update(deriveView(state, LEVEL));
    expect(props.key.visible).toBe(true);
    expect(props.key.position.toArray()).toEqual([LEVEL.exitItems.shoeKey.x, 1.5, LEVEL.exitItems.shoeKey.z]);
    state.belongings.shoeKey = "held";
    props.update(deriveView(state, LEVEL));
    expect(props.key.visible).toBe(false);
    expect(statusLines(state).join(" ")).toContain("下足箱の鍵あり");
    state.belongings = { shoeKey: "used", shoes: "worn" };
    expect(statusLines(state).join(" ")).toContain("靴を履いた");
    expect(statusLines(state).join(" ")).not.toContain("鍵あり");
    props.update(deriveView(createInitialState(LEVEL), LEVEL));
    expect(props.key.visible).toBe(true);
  });
});
