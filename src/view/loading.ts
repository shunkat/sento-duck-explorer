// This module stays in the tiny bootstrap chunk: no Three.js or game imports.
const SPLASH_WORDS = ["ちゃぷん！", "ぷかぷか。", "ぱしゃっ！"];

export class LoadingScreen {
  private phase: "loading" | "failed" | "finished" = "loading";
  private contextLost = false;
  private total: number | undefined;
  private settled = 0;
  private slow = false;
  private slowTimer?: ReturnType<typeof setTimeout>;
  private splashTimer?: ReturnType<typeof setTimeout>;
  private splashes = 0;
  private root: HTMLElement;
  private message: HTMLElement;
  private detail: HTMLElement;
  private progress: HTMLProgressElement;
  private duck: HTMLButtonElement;
  private caption: HTMLElement;
  private retry: HTMLButtonElement;

  constructor(private doc: Document) {
    this.root = doc.getElementById("loading")!;
    this.message = doc.getElementById("loading-message")!;
    this.detail = doc.getElementById("loading-detail")!;
    this.progress = doc.getElementById("loading-progress") as HTMLProgressElement;
    this.duck = doc.getElementById("loading-duck") as HTMLButtonElement;
    this.caption = doc.getElementById("loading-play-caption")!;
    this.retry = doc.getElementById("loading-retry") as HTMLButtonElement;
    this.duck.addEventListener("click", this.splash);
    this.retry.addEventListener("click", () => location.reload());
  }

  get active(): boolean { return this.phase !== "finished"; }
  get ready(): boolean {
    return this.phase === "loading" && !this.contextLost && this.settled === this.total;
  }

  private splash = (): void => {
    const word = SPLASH_WORDS[this.splashes % SPLASH_WORDS.length];
    this.splashes++;
    this.caption.textContent = `${word} ${this.splashes}回`;
    clearTimeout(this.splashTimer);
    this.duck.classList.remove("is-splashing");
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // Replay one short animation on the same SVG nodes, even on a second tap.
    void this.duck.offsetWidth;
    this.duck.classList.add("is-splashing");
    this.splashTimer = setTimeout(() => this.duck.classList.remove("is-splashing"), 460);
  };

  prepare(total: number): void {
    if (this.phase !== "loading") return;
    this.total = total;
    this.update(0);
    if (!total) return;
    this.slowTimer = setTimeout(() => {
      this.slow = true;
      this.showStatus();
    }, 15000);
  }

  update(done: number): void {
    if (this.phase !== "loading" || this.total === undefined) return;
    this.settled = done;
    this.progress.max = this.total + 1; // Last step is the first successful scene draw.
    this.progress.value = done;
    this.detail.textContent = `読み込みが済んだモデル ${done} / ${this.total}`;
    if (done === this.total) clearTimeout(this.slowTimer);
    this.showStatus();
  }

  setContextLost(lost: boolean): void {
    if (this.phase !== "loading") return;
    this.contextLost = lost;
    this.showStatus();
  }

  private showStatus(): void {
    if (this.phase !== "loading") return;
    let text = "おふろを準備しています…";
    if (this.contextLost) text = "描画の復旧を待っています。再読み込みもできます。";
    else if (this.ready) text = "銭湯を描いています…";
    else if (this.slow) text = "モデルを読み込み中です。そのままお待ちください。";
    if (this.message.textContent !== text) this.message.textContent = text;
    this.retry.hidden = !(this.contextLost || this.slow);
  }

  private stopPlay(): void {
    clearTimeout(this.slowTimer);
    clearTimeout(this.splashTimer);
    this.duck.removeEventListener("click", this.splash);
    this.duck.classList.remove("is-splashing");
    this.duck.disabled = true;
    this.caption.hidden = true;
  }

  finish(): void {
    if (!this.ready) return;
    this.phase = "finished";
    this.stopPlay();
    this.progress.value = this.progress.max;
    this.root.classList.add("is-finished");
    this.root.setAttribute("aria-hidden", "true");
    this.root.setAttribute("inert", "");
    // main owns map/touch inertness; keep those blocked if startup ended paused.
    for (const id of ["app", "hud"]) this.doc.getElementById(id)!.removeAttribute("inert");
  }

  fail(): void {
    if (this.phase !== "loading") return;
    this.phase = "failed";
    this.stopPlay();
    this.root.classList.add("has-error");
    this.message.textContent = "銭湯を開けませんでした";
    this.detail.textContent = "通信環境やブラウザーを確認して、もう一度お試しください。";
    this.progress.hidden = true;
    this.retry.hidden = false;
  }
}

export const loading = new LoadingScreen(document);
