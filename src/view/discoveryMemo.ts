import { DISCOVERIES, type DiscoveryId } from "../core/discoveryMemo";
import type { Outcome } from "../core/types";
import "./discoveryMemo.css";

/** Clear-screen fragment. Only fixed game text enters the overlay's HTML. */
export function discoveryMemoHtml(state: { outcome: Outcome; discoveries?: readonly DiscoveryId[] }): string {
  if (state.outcome.kind !== "cleared") return "";
  const found = [...new Set(state.discoveries)].filter(id => Object.hasOwn(DISCOVERIES, id));
  if (!found.length) return "";
  const items = found.map(id => `<li>${DISCOVERIES[id].text}</li>`).join("");
  return '<section class="discovery-memo" aria-labelledby="discovery-memo-title">' +
    '<h3 id="discovery-memo-title">銭湯みつけたメモ</h3>' +
    `<ul>${items}</ul></section>`;
}
