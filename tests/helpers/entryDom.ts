import { vi } from "vitest";

export class ElementStub extends EventTarget {
  style = { setProperty(_name: string, _value: string) {} };
  get ownerDocument() { return document; }
  open = false;
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent(new Event("close")); }
  getContext() {
    return { fillRect() {}, fillText() {}, strokeText() {}, measureText: (s: string) => ({ width: s.length*20 }) };
  }
  append(...nodes: ElementStub[]) { this.children.push(...nodes); }
  className = "";
  children: ElementStub[] = [];
  clientWidth = 844;
  clientHeight = 390;
  private classes = new Set<string>();
  classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
    contains: (name: string) => this.classes.has(name),
    toggle() {},
  };
  disabled = false;
  attributes = new Map<string, string>();
  hidden = false;
  textContent = "";
  value = 0;
  max = 1;
  appendChild(child: ElementStub) { this.children.push(child); return child; }
  find(name: string): ElementStub | undefined {
    if(this.className.split(" ").includes(name)) return this;
    for (const child of this.children) { const found=child.find(name); if(found) return found; }
    return undefined;
  }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  focus() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 112, height: 112 }; }
}

/** Enough DOM for the entry point, native dialog events and SVG map; no browser. */
export function installEntryDom() {
  const win = Object.assign(new EventTarget(), { innerWidth: 844, innerHeight: 390, devicePixelRatio: 1 });
  const elements = new Map(["app", "hud", "map", "touch", "loading", "loading-message", "loading-detail", "loading-progress", "loading-duck", "loading-play-caption", "loading-retry"].map(id => [id, new ElementStub()]));
  for (const id of ["app", "hud", "map", "touch"]) elements.get(id)!.setAttribute("inert", "");
  elements.get("loading-retry")!.hidden = true;
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", Object.assign(new EventTarget(), {
    body: new ElementStub(), visibilityState: "visible", pointerLockElement: null,
    getElementById: (id: string) => elements.get(id), createElement: () => new ElementStub(),
    createElementNS: () => new ElementStub(),
  }));
  return { win, elements, app: elements.get("app")! };
}
