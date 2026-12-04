// Original, runtime-drawn notices for this fictional sento. The boards are
// fixed to world surfaces, depth-tested and independent of control-help settings.
import * as THREE from "three";
import type { Level } from "../level/layout";
import type { Vec3 } from "./deriveView";

type Pictogram = "towel" | "walk" | "quiet" | "clothes" | "route" | "milk" | "none";
export interface SentoSign {
  id: string;
  title: string;
  lines: readonly string[];
  icon: Pictogram;
  position: Vec3;
  /** Plane front points along +Z at zero, +X at PI/2. */
  yaw: number;
  width: number;
  height: number;
  color: string;
  /** A small freestanding board instead of an existing architectural wall. */
  mount?: "post";
}

/** Placements use the same openings and wall faces as the authored environment. */
export function sentoSigns(level: Level): SentoSign[] {
  const door = (id: string) => level.doors.find(d => d.id === id)!.box;
  const changing = door("bath_changing");
  const sauna = door("bath_sauna");
  const reception = door("changing_reception");
  const tub = level.zones.find(z => z.id === "bathwater")!.box;
  const screen = level.fixtures.find(f => f.kind === "screen")!.box;
  const women = level.womensEntrance.doorway;
  return [
    { id: "dry-before-changing", title: "脱衣所へ戻る前に", lines: ["からだを", "拭きましょう"], icon: "towel",
      position: { x: changing.maxX + .47, y: 1.55, z: changing.maxZ + .025 }, yaw: 0,
      width: .72, height: .92, color: "#236c78" },
    { id: "dry-before-sauna", title: "サウナに入る前に", lines: ["からだを拭きましょう", "この銭湯では", "子どもは大人と一緒に"], icon: "towel",
      position: { x: sauna.minX - .025, y: 1.55, z: sauna.maxZ + .52 }, yaw: -Math.PI / 2,
      width: .72, height: .92, color: "#236c78" },
    { id: "sauna-manners", title: "サウナのお約束", lines: ["静かに・押さずに", "具合が悪いときは", "周りに知らせてください"], icon: "quiet",
      position: { x: sauna.maxX + .045, y: 1.55, z: -.65 }, yaw: Math.PI / 2,
      width: .8, height: .92, color: "#815339" },
    { id: "walk-in-bath", title: "すべりやすい床", lines: ["走らず", "ゆっくり歩こう"], icon: "walk",
      position: { x: level.soaps[0]!.pos.x, y: 1.84, z: changing.maxZ + .055 }, yaw: 0,
      width: .72, height: .86, color: "#9a5a20" },
    { id: "towel-out-of-water", title: "みんなのお湯", lines: ["タオルは", "湯船の外へ"], icon: "towel",
      // East of the Fuji mural, which occupies x=5.275..9.925 on the rear wall.
      position: { x: tub.maxX - .1, y: 1.55, z: level.zones.find(z => z.id === "bath")!.box.maxZ - .125 }, yaw: Math.PI,
      width: .72, height: .92, color: "#236c78" },
    { id: "dress-before-reception", title: "脱衣所出口", lines: ["お着替えを済ませて", "お通りください"], icon: "clothes",
      position: { x: screen.maxX + .025, y: 1.55, z: -3.65 }, yaw: Math.PI / 2,
      width: .76, height: .92, color: "#815339" },
    // Small architectural plaques beside the noren: wayfinding, not floating labels.
    { id: "mens-bath", title: "男 湯", lines: [], icon: "none",
      position: { x: reception.minX - .5, y: 1.75, z: reception.minZ - .025 }, yaw: Math.PI,
      width: .7, height: .24, color: "#244a77" },
    { id: "womens-bath", title: "女 湯", lines: [], icon: "none",
      position: { x: women.maxX + .025, y: 1.75, z: women.minZ - .5 }, yaw: Math.PI / 2,
      width: .7, height: .24, color: "#9b3a4a" },
    { id: "milk-bath-ad", title: "湯あがり牛乳", lines: ["サウナのあとに水風呂を", "冴えた目には、湯けむりに", "次の一本がきらり。"], icon: "milk",
      position: { x: sauna.minX - .025, y: 1.45, z: sauna.minZ - .49 }, yaw: -Math.PI / 2,
      width: .78, height: .96, color: "#397561" },
    { id: "dairy-ad", title: "朝しぼり牛乳", lines: ["水音のむこうに", "ひんやり白いごほうび。"], icon: "milk",
      position: { x: 1.45, y: .65, z: 6.725 }, yaw: 0,
      width: .78, height: .8, color: "#397561" },
    { id: "garden-key-route", title: "庭の休憩処", lines: ["お帰りの際は", "下足札をお忘れなく"], icon: "route", mount: "post",
      position: { x: 19.65, y: 1.3, z: 9.2 }, yaw: -Math.PI / 2,
      width: .76, height: .92, color: "#815339" },
    { id: "personal-shoe-key", title: "下足札掛け", lines: ["ご自分の札を", "お持ちください"], icon: "route", mount: "post",
      position: { x: level.exitItems.shoeKey.x + .105, y: .95, z: level.exitItems.shoeKey.z }, yaw: -Math.PI / 2,
      width: .76, height: .82, color: "#815339" },
    { id: "shoe-locker", title: "下足箱", lines: ["お履き物の", "お取り違えにご注意を"], icon: "walk",
      position: { x: level.exitItems.shoeLocker.x, y: 1.6, z: -8.875 }, yaw: 0,
      width: .72, height: .92, color: "#815339" },
  ];
}

/** Rectangular pictograms keep the notice readable without relying on emoji fonts. */
function drawPictogram(ctx: CanvasRenderingContext2D, icon: Pictogram, color: string): void {
  ctx.fillStyle = color;
  if (icon === "towel") {
    ctx.fillRect(168, 144, 176, 124);
    ctx.fillStyle = "#fff9e9";
    ctx.fillRect(180, 157, 152, 8);
    ctx.fillRect(180, 242, 152, 8);
    ctx.fillStyle = color;
    for (let x = 174; x < 344; x += 22) ctx.fillRect(x, 267, 10, 16);
  } else if (icon === "walk") {
    // Two soles pointing in the walking direction.
    ctx.fillRect(174, 151, 58, 84);
    ctx.fillRect(181, 248, 44, 28);
    ctx.fillRect(278, 186, 58, 84);
    ctx.fillRect(285, 283, 44, 28);
  } else if (icon === "quiet") {
    // Quiet-face symbol: head, eyes and finger held at the mouth.
    ctx.fillRect(188, 144, 136, 126);
    ctx.fillStyle = "#fff9e9";
    ctx.fillRect(213, 179, 14, 14);
    ctx.fillRect(285, 179, 14, 14);
    ctx.fillRect(246, 209, 20, 78);
  } else if (icon === "clothes") {
    // Shirt silhouette, with sleeves and collar.
    ctx.fillRect(192, 157, 128, 136);
    ctx.fillRect(145, 157, 48, 57);
    ctx.fillRect(319, 157, 48, 57);
    ctx.fillStyle = "#fff9e9";
    ctx.fillRect(235, 157, 42, 24);
  } else if (icon === "milk") {
    ctx.fillRect(235, 139, 42, 46);
    ctx.fillRect(212, 182, 88, 104);
    ctx.fillStyle = "#fff9e9";
    ctx.fillRect(217, 217, 78, 35);
  } else if (icon === "route") {
    ctx.fillRect(164, 207, 154, 28);
    ctx.fillRect(288, 177, 30, 88);
    ctx.fillRect(318, 193, 24, 56);
    ctx.fillRect(342, 207, 20, 28);
  }
}

function signTexture(sign: SentoSign): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = sign.icon === "none" ? 176 : 640;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff9e9";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = sign.color;
  ctx.fillRect(16, 16, 480, sign.icon === "none" ? 144 : 88);
  ctx.fillStyle = "#fff9e9";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${sign.icon === "none" ? 76 : 40}px system-ui, "Hiragino Sans", sans-serif`;
  ctx.fillText(sign.title, 256, sign.icon === "none" ? 88 : 60, 448);
  if (sign.icon !== "none") {
    drawPictogram(ctx, sign.icon, sign.color);
    ctx.fillStyle = "#253c3d";
    sign.lines.forEach((line, i) => {
      ctx.font = `bold ${i < 2 && line.length <= 8 ? 54 : 34}px system-ui, "Hiragino Sans", sans-serif`;
      ctx.fillText(line, 256, sign.lines.length > 3 ? 340 + i * 61 : 363 + i * 72, 454);
    });
    ctx.fillStyle = sign.color;
    ctx.font = '26px system-ui, "Hiragino Sans", sans-serif';
    ctx.fillText(sign.icon === "milk" ? "富士の湯 乳業部" : "当浴場", 256, 602, 448);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** No billboard rotation, screen-size scaling or depth override is applied. */
export function createSentoSigns(level: Level): THREE.Group {
  const group = new THREE.Group();
  group.name = "sento_wall_notices";
  for (const spec of sentoSigns(level)) {
    const board = new THREE.Group();
    board.name = `sign_${spec.id}`;
    board.position.set(spec.position.x, spec.position.y, spec.position.z);
    board.rotation.y = spec.yaw;
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + .035, spec.height + .035, .025),
      new THREE.MeshStandardMaterial({ color: 0x795638, roughness: .9 }),
    );
    const face = new THREE.Mesh(new THREE.PlaneGeometry(spec.width, spec.height),
      new THREE.MeshBasicMaterial({ map: signTexture(spec), toneMapped: false, depthTest: true, depthWrite: true }));
    face.name = "printed_notice";
    face.position.z = .013;
    board.add(frame, face);
    if (spec.mount === "post") {
      const post = new THREE.Mesh(new THREE.BoxGeometry(.045, spec.position.y, .045),
        new THREE.MeshStandardMaterial({ color: 0x795638, roughness: .9 }));
      post.name = "notice_post";
      post.position.set(0, -spec.position.y / 2, -.04);
      board.add(post);
    }
    group.add(board);
  }
  return group;
}
