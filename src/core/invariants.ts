import { MILK_IDS, type CoreState, type GameState, type Stage } from "./types";

import { SAUNA_LIMIT } from "./tuning";
import { isSauna } from "../sim/zones";

const ORDER: readonly Stage[] = ["duck", "child", "adult"];

/** Returns the list of violated invariants (empty when consistent). */
export function checkInvariants(s: GameState | CoreState): string[] {
  const out: string[] = [];
  const p = s.player;
  const collected = MILK_IDS.filter((m) => s.milk[m] === "collected").length;
  if (ORDER.indexOf(p.stage) !== Math.floor(collected / 2)) out.push(`stage ${p.stage} with ${collected} bottle(s)`);
  if ((s.milk.milk3 === "collected" || s.milk.milk4 === "collected")
    && (s.milk.milk1 !== "collected" || s.milk.milk2 !== "collected")) out.push("child milk before both duck bottles");
  MILK_IDS.forEach((id, i) => {
    if (s.milk[id] === "collected" && MILK_IDS.slice(0, i).some((prior) => s.milk[prior] !== "collected")) out.push(`${id} out of order`);
  });
  if (s.sauna.beacon && MILK_IDS.find(id => s.milk[id] === "available") !== s.sauna.beacon)
    out.push("sauna light points to the wrong bottle");
  if (!Number.isFinite(s.sauna.elapsed) || s.sauna.elapsed < 0
    || (p.stage !== "duck" && s.sauna.elapsed >= SAUNA_LIMIT[p.stage])
    || (!isSauna(p.zone) && s.sauna.elapsed !== 0)) out.push("invalid sauna residence");
  if (p.stage === "duck") {
    if (p.towel !== "none") out.push("duck: has a towel");
    if (p.clothing !== "unclothed") out.push("duck: clothed");
    if (p.wet !== "wet") out.push("duck: dry");
  } else if (p.towel === "none") out.push(`${p.stage}: no towel`);
  if (s.doors.frontExit === "open" && p.stage !== "adult") out.push("frontExit open before Adult");
  if (s.belongings.shoeKey !== "garden" && p.stage !== "adult") out.push("shoe key before Adult");
  if ((s.belongings.shoeKey === "used") !== (s.belongings.shoes === "worn")) out.push("shoe key and shoes disagree");
  if (s.doors.frontExit === "open" && s.belongings.shoes !== "worn") out.push("frontExit open without shoes");
  if (s.doors.kidsGate === "open" && p.stage !== "adult" && !s.guardian.escortRequested) out.push("kidsGate open without adult assistance");
  if (s.guardian.escortRequested && p.stage === "duck") out.push("Duck requested an escort");
  if (s.outcome.kind === "cleared" && (p.stage !== "adult" || p.zone !== "street")) out.push("cleared outside the street or not Adult");
  if (s.outcome.kind === "cleared" && s.belongings.shoes !== "worn") out.push("cleared without shoes");
  return out;
}
