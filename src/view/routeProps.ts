// Small physical route props. The existing key asset keeps its original
// provenance; these runtime placements do not alter any authored model.
import * as THREE from "three";
import type { MilkId } from "../core/types";
import type { Level } from "../level/layout";
import type { View } from "./deriveView";
import type { ModelLibrary } from "./models";

/** A numbered paper tag, attached to the bottle instead of a floating label. */
export function bottleTag(id: MilkId): THREE.Group {
  const group = new THREE.Group();
  group.name = `bottle_tag_${id}`;
  const child = id === "milk3" || id === "milk4";
  const number = id === "milk1" || id === "milk3" ? "1" : "2";
  const canvas = document.createElement("canvas");
  canvas.width = 96; canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = child ? "#c36b2d" : "#286c9d";
  ctx.fillRect(0, 0, 96, 96);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 76px sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(number, 48, 51);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false });
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(.075, .075), material);
  tag.position.set(0, .12, .04);
  group.add(tag);
  // The color stays legible from other directions without camera-facing text.
  // The bottle itself closes the collar; no hidden top/bottom caps are needed.
  const band = new THREE.Mesh(new THREE.CylinderGeometry(.037, .037, .018, 8, 1, true),
    new THREE.MeshStandardMaterial({ color: child ? 0xc36b2d : 0x286c9d, roughness: .8 }));
  band.position.y = .165;
  group.add(band);
  return group;
}

export class ExitProps {
  readonly root = new THREE.Group();
  readonly key = new THREE.Group();
  private fallback = new THREE.Group();
  private model: THREE.Object3D | null = null;
  constructor(level: Level) {
    this.root.name = "garden_shoe_key_hook";
    this.key.name = "personal_shoe_locker_key";
    const p = level.exitItems.shoeKey;
    const timber = new THREE.MeshStandardMaterial({ color: 0x7b5a38, roughness: .9 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xc7a75b, metalness: .65, roughness: .35 });
    const post = new THREE.Mesh(new THREE.BoxGeometry(.06, 1.68, .06), timber);
    post.position.set(p.x + .16, .84, p.z);
    const hook = new THREE.Mesh(new THREE.BoxGeometry(.2, .025, .025), metal);
    hook.position.set(p.x + .08, 1.58, p.z);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.03, .007, 6, 12), metal);
    ring.rotation.y = Math.PI / 2;
    ring.position.y = .045;
    const stem = new THREE.Mesh(new THREE.BoxGeometry(.012, .10, .012), metal);
    stem.position.y = -.025;
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(.012, .025, .03), metal);
    tooth.position.set(0, -.065, .01);
    this.fallback.name = "shoe_key_fallback";
    this.fallback.add(ring, stem, tooth);
    this.key.add(this.fallback);
    this.key.position.set(p.x, 1.5, p.z);
    this.root.add(post, hook, this.key);
  }
  use(lib: ModelLibrary): void {
    const source = lib.get("shoe_key")?.root;
    if (!source || this.model?.userData.source === source) return;
    this.model?.removeFromParent();
    this.model = source.clone(true);
    this.model.userData.source = source;
    this.model.rotation.z = -Math.PI / 2;
    this.key.add(this.model);
    this.fallback.visible = false;
  }
  update(view: View): void {
    const item = view.exitItems.shoeKey;
    this.key.visible = item.visible;
    this.key.position.set(item.pos.x, item.pos.y, item.pos.z);
  }
}
