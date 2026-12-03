// Touch controls: stick, contextual action, recenter, run toggle and the
// "その他" menu. Each control is a real button or pad with its own pointer
// ownership; nothing here shows keyboard keys.
import type { CharacterId } from "../core/types";
import { STICK_RADIUS, type TouchInput } from "../input/touch";
import type { PressAction } from "../input/keyboard";
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}
/** Menu entries: Japanese action names only. Humans only (the duck has none of them). */
export const MENU_ACTIONS: { label: string; action: PressAction }[] = [
  { label: "タオルを手と頭で持ち替える", action: "toggleTowel" },
  { label: "タオルを湯につける", action: "dipTowel" },
  { label: "声を出す", action: "shout" },
  { label: "押す", action: "push" },
];
export interface TouchUiDeps {
  touch: TouchInput;
  press: (action: PressAction) => void;
  /** Any modal (action menu) opened or closed: pause and clear every input. */
  onModalChange: (open: boolean) => void;
}
export class TouchUi {
  private pad: HTMLElement;
  private knob: HTMLElement;
  private primary: HTMLButtonElement;
  private runButton: HTMLButtonElement;
  private menuButton: HTMLButtonElement;
  private menu: HTMLDialogElement;
  private menuList: HTMLElement;
  private menuOpenFlag = false;
  private root: HTMLElement;
  private enabled = true;
  private runShown: boolean | null = null;
  private inputEpoch = 0;
  constructor(root: HTMLElement, private deps: TouchUiDeps) {
    this.root = root;
    root.innerHTML = "";
    this.pad = el("div", "touch-pad", root);
    this.pad.setAttribute("aria-label", "移動スティック");
    this.knob = el("div", "touch-knob", this.pad);
    const actions = el("div", "touch-actions", root);
    this.primary = el("button", "touch-btn touch-primary", actions);
    this.primary.type = "button";
    this.setLabel(null);
    const recenter = el("button", "touch-btn touch-recenter", actions);
    recenter.type = "button";
    recenter.textContent = "正面へ";
    this.runButton = el("button", "touch-btn touch-run", actions);
    this.runButton.type = "button";
    this.runButton.textContent = "走る";
    this.runButton.setAttribute("aria-pressed", "false");
    this.menuButton = el("button", "touch-btn touch-menu-button", actions);
    this.menuButton.type = "button";
    this.menuButton.textContent = "その他";
    this.menuButton.setAttribute("aria-haspopup", "dialog");
    this.menu = el("dialog", "touch-menu", root);
    this.menu.setAttribute("aria-label", "その他の操作");
    this.menuList = el("div", "touch-menu-list", this.menu);
    const close = el("button", "touch-btn touch-menu-close", this.menu);
    close.type = "button";
    close.textContent = "閉じる";
    this.bindPad();
    // Activation is a single click; the press is queued for the next fixed tick.
    this.onTap(this.primary, () => deps.press("interact"));
    this.onTap(recenter, () => deps.press("recenter"));
    this.onTap(this.runButton, () => this.setRunPressed(deps.touch.toggleRun()));
    this.onTap(this.menuButton, () => this.openMenu());
    close.addEventListener("click", () => this.closeMenu());
    this.menu.addEventListener("cancel", (e) => { e.preventDefault(); this.closeMenu(); });
    // The native close event arrives later; a menu opened again since then stays open.
    this.menu.addEventListener("close", () => { if (!this.menu.open) this.afterClose(); });
    this.setStage("duck");
  }
  get menuOpen(): boolean { return this.menuOpenFlag; }
  /** A click released after a relocation belongs to the earlier pointerdown.
   * Keyboard and assistive activation have no preceding pointer press. */
  private onTap(button: HTMLButtonElement, act: () => void): void {
    let down: number | undefined;
    button.addEventListener("pointerdown", () => { down = this.inputEpoch; });
    button.addEventListener("click", e => {
      const pointer = e.detail > 0 || ("pointerType" in e && !!e.pointerType);
      const stale = pointer && down !== undefined && down !== this.inputEpoch;
      down = undefined;
      if (this.enabled && !stale) act();
    });
  }
  private bindPad(): void {
    const { touch } = this.deps;
    const centre = () => {
      const r = this.pad.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const moveKnob = () => {
      const v = touch.stick;
      this.knob.style.transform = `translate(${v.x * STICK_RADIUS * 0.7}px, ${v.z * STICK_RADIUS * 0.7}px)`;
    };
    this.pad.addEventListener("pointerdown", (e) => {
      if (this.menuOpenFlag || !this.enabled) return;
      const c = centre();
      if (!touch.stickDown(e.pointerId, c.x, c.y, e.clientX, e.clientY)) return;
      try { this.pad.setPointerCapture(e.pointerId); } catch { /* A stale id: ownership is still tracked. */ }
      e.preventDefault();
      moveKnob();
    });
    this.pad.addEventListener("pointermove", (e) => {
      touch.stickMove(e.pointerId, e.clientX, e.clientY);
      moveKnob();
    });
    const end = (e: PointerEvent) => {
      // Only the pointer that owns the stick releases it; the look finger is untouched.
      if (touch.release(e.pointerId) === "stick") moveKnob();
    };
    this.pad.addEventListener("pointerup", end);
    this.pad.addEventListener("pointercancel", end);
    this.pad.addEventListener("lostpointercapture", end);
  }
  /** After any clear: the stick and run indicators match the input state. */
  syncFromInput(): void {
    this.inputEpoch++;
    this.knob.style.transform = "translate(0px, 0px)";
    this.syncRun();
  }
  /** The run button shows the real state (it turns itself off when the walk stops); the stick knob is untouched. */
  syncRun(): void {
    this.setRunPressed(this.deps.touch.run);
  }
  private setRunPressed(on: boolean): void {
    if (this.runShown === on) return;
    this.runShown = on;
    this.runButton.setAttribute("aria-pressed", String(on));
    this.runButton.textContent = on ? "走る（入）" : "走る";
  }
  /** False while paused, or after the game ended: the controls ignore taps and leave the tab order. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.menuOpenFlag) this.closeMenu();
    for (const b of [this.primary, this.runButton, this.menuButton]) b.disabled = !enabled;
    if (enabled) {
      this.root.removeAttribute?.("inert");
      this.root.removeAttribute?.("aria-hidden");
    } else {
      this.root.setAttribute("aria-hidden", "true");
      this.root.setAttribute("inert", "");
    }
  }
  /** Action name of the current E target (Japanese, no key); a neutral label when there is none. */
  setLabel(label: string | null, available = true): void {
    this.primary.textContent = label ?? "調べる";
    this.primary.setAttribute("data-has-target", String(label !== null && available));
  }
  /** Run and the human actions exist only for humans. */
  setStage(stage: CharacterId): void {
    const human = stage !== "duck";
    this.runButton.hidden = !human;
    this.menuButton.hidden = !human;
  }
  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }
  private openMenu(): void {
    if (this.menuOpenFlag || !this.enabled) return;
    this.menuList.innerHTML = "";
    for (const m of MENU_ACTIONS) {
      const b = el("button", "touch-btn touch-menu-item", this.menuList);
      b.type = "button";
      b.textContent = m.label;
      b.addEventListener("click", () => this.choose(m.action));
    }
    this.menuOpenFlag = true;
    this.deps.onModalChange(true);
    this.menu.showModal();
  }
  /** Close and reset first, then queue the chosen action once. */
  private choose(action: PressAction): void {
    this.closeMenu();
    this.deps.press(action);
  }
  private closeMenu(): void {
    if (this.menu.open) this.menu.close();
    this.afterClose();
  }
  private afterClose(): void {
    if (!this.menuOpenFlag) return;
    this.menuOpenFlag = false;
    this.deps.onModalChange(false);
  }
}
