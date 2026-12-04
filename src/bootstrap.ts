import { successFeedback } from "./audio/feedback";
import { loading } from "./view/loading";

const gestures = new AbortController();
for (const type of ["keydown", "pointerdown", "pointerup", "touchend"] as const) {
  window.addEventListener(type, successFeedback.onGesture, { capture: true, passive: true, signal: gestures.signal });
}
function disposeSound(): void {
  gestures.abort();
  successFeedback.dispose();
}
window.addEventListener("pagehide", event => {
  if (event.persisted === false) disposeSound();
}, { signal: gestures.signal });

// HTML/CSS already shows the duck while the larger game chunk is fetched.
void import("./main").catch((error) => {
  console.error("Game startup failed.", error);
  loading.fail();
});
