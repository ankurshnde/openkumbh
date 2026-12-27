import type { HudFrameState } from '../game/engine';
import type { SimulationStore } from '../sim/simulation';
import type { ScenarioId } from '../types';

export interface HudCallbacks {
  onTogglePhone: () => void;
  onInteract: () => void;
  onScenarioChange: (scenario: ScenarioId) => void;
  onReset: () => void;
  onToggleMute: () => boolean;
  onOpenCredits: () => void;
}

export class HudOverlay {
  readonly element: HTMLElement;
  private readonly store: SimulationStore;
  private readonly walletEl: HTMLElement;
  private readonly thaliChipEl: HTMLElement;
  private readonly invCountEl: HTMLElement;
  private readonly waypointEl: HTMLElement;
  private readonly interactBox: HTMLElement;
  private readonly interactTitle: HTMLElement;
  private readonly interactSub: HTMLElement;
  private readonly perfEl: HTMLElement;
  private readonly miniCanvas: HTMLCanvasElement;
  private readonly toastStack: HTMLElement;
  private readonly scenarioButtons: NodeListOf<HTMLButtonElement>;
  private readonly muteBtn: HTMLButtonElement;

  constructor(store: SimulationStore, cb: HudCallbacks) {
    this.store = store;
    this.element = document.createElement('div');
    this.element.className = 'hud-layer';
    this.element.innerHTML = `
      <header class="hud-top">
        <div class="hud-brand-card">
          <div class="hud-title-row">
            <span class="hud-brand">Open Kumbh</span>
            <span class="sim-pill">SIMULATION • NOT OFFICIAL</span>
          </div>
          <div class="hud-sub">Panchavati &amp; Ramkund • Nashik (Phase 1)</div>
          <div class="scenario-tabs" role="group" aria-label="World scenario">
            <button data-scenario="existing" type="button">Existing</button>
            <button data-scenario="planned_2027" type="button">2027 Projected</button>
            <button data-scenario="festival_simulation" type="button">Festival Sim</button>
          </div>
        </div>

        <div class="hud-stats">
          <div class="stat-pill wallet" title="Virtual INR (no real funds)">
            <span class="label">Virtual ₹</span>
            <strong id="hud-wallet">250</strong>
          </div>
          <div class="stat-pill thali" id="hud-thali-chip">
            <span class="label">Thali</span>
            <strong id="hud-thali">1 left</strong>
          </div>
          <div class="stat-pill inv">
            <span class="label">Satchel</span>
            <strong id="hud-inv">0</strong>
          </div>
          <div class="hud-mini-actions">
            <button class="icon-btn primary" id="btn-phone" type="button" title="Open Phone (P)">📱 Phone <kbd>P</kbd></button>
            <button class="icon-btn" id="btn-mute" type="button" title="Toggle Audio">🔊</button>
            <button class="icon-btn" id="btn-credits" type="button" title="Credits & Sources">ⓘ</button>
            <button class="icon-btn danger" id="btn-reset" type="button" title="Reset Simulation">↺</button>
          </div>
        </div>
      </header>

      <div class="waypoint-banner hidden" id="hud-waypoint"></div>

      <aside class="hud-minimap-card">
        <canvas id="hud-minimap" width="144" height="144"></canvas>
        <div class="perf-line" id="hud-perf">-- FPS • -- chunks</div>
        <div class="controls-hint">WASD move • Drag look • E interact • P phone</div>
      </aside>

      <button class="interact-prompt hidden" id="hud-interact" type="button">
        <span class="key-badge">E</span>
        <div class="prompt-text">
          <strong id="interact-title">Interact</strong>
          <span id="interact-sub">Press E</span>
        </div>
      </button>

      <div class="toast-stack" id="hud-toasts" aria-live="polite"></div>
    `;

    this.walletEl = this.element.querySelector('#hud-wallet')!;
    this.thaliChipEl = this.element.querySelector('#hud-thali-chip')!;
    this.invCountEl = this.element.querySelector('#hud-inv')!;
    this.waypointEl = this.element.querySelector('#hud-waypoint')!;
    this.interactBox = this.element.querySelector('#hud-interact')!;
    this.interactTitle = this.element.querySelector('#interact-title')!;
    this.interactSub = this.element.querySelector('#interact-sub')!;
    this.perfEl = this.element.querySelector('#hud-perf')!;
    this.miniCanvas = this.element.querySelector('#hud-minimap')!;
    this.toastStack = this.element.querySelector('#hud-toasts')!;
    this.scenarioButtons = this.element.querySelectorAll('[data-scenario]');
    this.muteBtn = this.element.querySelector('#btn-mute')!;

    this.element.querySelector('#btn-phone')!.addEventListener('click', cb.onTogglePhone);
    this.element.querySelector('#btn-reset')!.addEventListener('click', cb.onReset);
    this.element.querySelector('#btn-credits')!.addEventListener('click', cb.onOpenCredits);
    this.interactBox.addEventListener('click', cb.onInteract);
    this.muteBtn.addEventListener('click', () => {
      const muted = cb.onToggleMute();
      this.muteBtn.textContent = muted ? '🔇' : '🔊';
    });

    this.scenarioButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const sc = btn.dataset.scenario as ScenarioId;
        cb.onScenarioChange(sc);
      });
    });

    this.store.subscribe(() => this.syncStore());
    this.syncStore();
  }

  syncStore(): void {
    this.walletEl.textContent = String(this.store.wallet);
    this.invCountEl.textContent = String(this.store.inventory.length);

    const thali = this.store.getOffer(this.store.thaliOfferId);
    const thaliStrong = this.thaliChipEl.querySelector('strong')!;
    if (thali && thali.quantity === 0) {
      thaliStrong.textContent = 'Sold Out';
      this.thaliChipEl.classList.add('sold-out');
    } else if (thali) {
      thaliStrong.textContent = `${thali.quantity} left`;
      this.thaliChipEl.classList.remove('sold-out');
    }

    this.scenarioButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.scenario === this.store.scenario);
    });

    const wp = this.store.waypoint;
    if (wp) {
      this.waypointEl.classList.remove('hidden');
      this.waypointEl.innerHTML = `<span>🧭 <strong>${wp.label}</strong> — ${wp.subtitle}</span>`;
    } else {
      this.waypointEl.classList.add('hidden');
    }
  }

  pushToast(message: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast toast-${tone}`;
    el.textContent = message;
    this.toastStack.appendChild(el);
    window.setTimeout(() => {
      el.classList.add('fade-out');
      window.setTimeout(() => el.remove(), 300);
    }, 3800);
  }

  updateFrame(state: HudFrameState): void {
    this.perfEl.textContent = `${state.fps} FPS • ${state.activeChunks}/${state.totalChunks} chunks • ${state.drawCalls} dc`;

    if (state.nearest) {
      this.interactBox.classList.remove('hidden');
      this.interactTitle.textContent = state.nearest.prompt;
      this.interactSub.textContent = state.nearest.subtext;
    } else {
      this.interactBox.classList.add('hidden');
    }

    this.drawMinimap(state.playerX, state.playerZ, state.playerYaw);
  }

  private drawMinimap(px: number, pz: number, pyaw: number): void {
    const ctx = this.miniCanvas.getContext('2d')!;
    const w = this.miniCanvas.width;
    const h = this.miniCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Warm sandstone background
    ctx.fillStyle = '#efe2c7';
    ctx.fillRect(0, 0, w, h);

    const scale = 0.68; // pixels per metre
    const toMX = (wx: number) => w * 0.5 + (wx - px) * scale;
    const toMY = (wz: number) => h * 0.5 + (wz - pz) * scale;

    // Godavari river west band (stylized orientation cue)
    ctx.fillStyle = '#2e90a1';
    ctx.beginPath();
    ctx.ellipse(toMX(-115), toMY(-15), 32, 85, 0.35, 0, Math.PI * 2);
    ctx.fill();

    // Plaza apron
    ctx.fillStyle = '#dcc299';
    ctx.fillRect(toMX(-72), toMY(-4), 114 * scale, 36 * scale);

    // Facilities (blue dots)
    ctx.fillStyle = '#0284c7';
    for (const f of this.store.facilities) {
      ctx.beginPath();
      ctx.arc(toMX(f.x), toMY(f.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Vendors (saffron/green/red depending on thali/pending state)
    for (const v of this.store.vendors) {
      const pending = this.store.getPendingOrdersForVendor(v.id).length > 0;
      const soldOut = v.id === this.store.thaliVendorId && (this.store.getOffer(this.store.thaliOfferId)?.quantity ?? 1) === 0;
      ctx.fillStyle = pending ? '#059669' : soldOut ? '#b91c1c' : '#d97706';
      ctx.beginPath();
      ctx.arc(toMX(v.x), toMY(v.z), 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Waypoint ring
    if (this.store.waypoint) {
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(toMX(this.store.waypoint.x), toMY(this.store.waypoint.z), 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Player chevron
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.rotate(pyaw);
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // North indicator
    ctx.fillStyle = '#57534e';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('N', w - 13, 13);
  }
}
