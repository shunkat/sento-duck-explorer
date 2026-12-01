// This module stays in the tiny bootstrap chunk: no Three.js or game imports.
export class LoadingScreen {
  active = true;
  ready = false;
  private slowTimer?: ReturnType<typeof setTimeout>;
  private total = 0;
  private root: HTMLElement;
  private message: HTMLElement;
  private detail: HTMLElement;
  private progress: HTMLProgressElement;
  private continueButton: HTMLButtonElement;

  constructor(private doc: Document) {
    this.root = doc.getElementById("loading")!;
    this.message = doc.getElementById("loading-message")!;
    this.detail = doc.getElementById("loading-detail")!;
    this.progress = doc.getElementById("loading-progress") as HTMLProgressElement;
    this.continueButton = doc.getElementById("loading-continue") as HTMLButtonElement;
    this.continueButton.addEventListener("click", () => {
      this.ready = true;
      this.continueButton.hidden = true;
      this.message.textContent = "銭湯に入ります…";
    });
    doc.getElementById("loading-retry")!.addEventListener("click", () => location.reload());
  }

  prepare(total: number): void {
    this.total = total;
    this.update(0);
    if (!this.active) return;
    this.slowTimer = setTimeout(() => {
      if (!this.active || this.ready) return;
      this.message.textContent = "もう少しで、おふろの時間。";
      this.detail.textContent = "読み込みを待つか、簡易表示で先に遊べます。";
      this.continueButton.hidden = false;
    }, 15000);
  }

  update(done: number): void {
    if (!this.active) return;
    // The final step is the first rendered scene, not a made-up percentage.
    this.progress.max = this.total + 1;
    this.progress.value = done;
    this.detail.textContent = `準備したモデル ${done} / ${this.total}`;
    if (done === this.total) {
      this.ready = true;
      clearTimeout(this.slowTimer);
      this.continueButton.hidden = true;
      this.message.textContent = "銭湯に入ります…";
    }
  }

  finish(): void {
    if (!this.active) return;
    this.active = false;
    clearTimeout(this.slowTimer);
    this.progress.value = this.progress.max;
    this.root.classList.add("is-finished");
    this.root.setAttribute("aria-hidden", "true");
    this.root.setAttribute("inert", "");
    // main owns map/touch inertness; keep those blocked if startup ended paused.
    for (const id of ["app", "hud"]) this.doc.getElementById(id)!.removeAttribute("inert");
  }

  fail(): void {
    clearTimeout(this.slowTimer);
    this.root.classList.add("has-error");
    this.message.textContent = "銭湯を開けませんでした";
    this.detail.textContent = "通信環境やブラウザーを確認して、もう一度お試しください。";
    this.progress.hidden = true;
    this.continueButton.hidden = true;
    this.doc.getElementById("loading-retry")!.hidden = false;
  }
}

export const loading = new LoadingScreen(document);
