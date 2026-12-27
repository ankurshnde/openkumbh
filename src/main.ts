import './ui/style.css';
import { GameEngine } from './game/engine';
import { loadDistrictSeed } from './sim/seedData';
import { SimulationStore } from './sim/simulation';
import type { DistrictManifest, ScenarioId } from './types';
import { TouchControls } from './ui/controls';
import { HudOverlay } from './ui/hud';
import { InGamePhone } from './ui/phone';

const SCENARIO_ORDER: ScenarioId[] = ['existing', 'planned_2027', 'festival_simulation'];

function createCreditsModal(manifest: DistrictManifest): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop hidden';
  backdrop.innerHTML = `
    <div class="modal-card" role="dialog" aria-label="Credits and Attribution">
      <h3>Open Kumbh — Sources &amp; Limitations</h3>
      <p>Independent open-source low-poly 3D simulation. Not affiliated with or endorsed by any government body. All commerce uses <strong>virtual INR only</strong>.</p>
      <ul>
        <li><strong>Map data (ODbL 1.0):</strong> ${manifest.attribution.osm}</li>
        <li><strong>Terrain DEM:</strong> ${manifest.attribution.dem}</li>
        <li><strong>3D Assets:</strong> ${manifest.attribution.models}</li>
        <li><strong>Simulation Data:</strong> ${manifest.attribution.simulation}</li>
      </ul>
      <p><strong>2027 Reference Limitation:</strong> Dwarka Circle interchange was reported ~80% complete as of Nov 26, 2026 (targets unverified). <strong>Dwarka Phase II U-turns are planned after Kumbh.</strong> No official project alignments are invented in this build.</p>
      <p><strong>Single-thali seed:</strong> For Phase 1 testing, <em>Annapurna Ghat Kitchen</em> starts with exactly <strong>1</strong> Vegetarian Thali (overriding <code>starter_sample.json</code>'s 72).</p>
      <button type="button" id="credits-close">Close</button>
    </div>
  `;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });
  backdrop.querySelector('#credits-close')!.addEventListener('click', () => {
    backdrop.classList.add('hidden');
  });
  return backdrop;
}

async function bootstrap(): Promise<void> {
  const uiRoot = document.getElementById('ui-root')!;
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

  const loading = document.createElement('div');
  loading.className = 'loading-overlay';
  loading.innerHTML = `
    <div class="spinner"></div>
    <h1>Open Kumbh</h1>
    <p>Loading Panchavati &amp; Ramkund district…</p>
  `;
  uiRoot.appendChild(loading);

  try {
    const [manifestRes, seed] = await Promise.all([
      fetch('./assets/data/district_manifest.json'),
      loadDistrictSeed(),
    ]);
    if (!manifestRes.ok) throw new Error(`Manifest load failed (${manifestRes.status})`);
    const manifest = (await manifestRes.json()) as DistrictManifest;

    const store = new SimulationStore(seed);
    const savedPos = store.loadSave();

    const engine = new GameEngine(canvas, store);
    const creditsModal = createCreditsModal(manifest);

    const phone = new InGamePhone(
      store,
      (open) => engine.input.setPausedForUI(open),
      () => engine.audio.playBell(),
    );

    const hud = new HudOverlay(store, {
      onTogglePhone: () => phone.toggle(),
      onInteract: () => engine.triggerInteract(),
      onScenarioChange: (sc) => store.setScenario(sc),
      onReset: () => {
        const spawn = store.reset();
        engine.resetPlayer(spawn);
      },
      onToggleMute: () => engine.audio.toggleMute(),
      onOpenCredits: () => creditsModal.classList.remove('hidden'),
    });

    const touch = new TouchControls(
      engine.input,
      () => phone.toggle(),
      () => engine.triggerInteract(),
    );

    store.setToastHandler((msg, tone) => hud.pushToast(msg, tone));

    engine.input.onTogglePhone = () => phone.toggle();
    engine.input.onCycleScenario = () => {
      const idx = SCENARIO_ORDER.indexOf(store.scenario);
      store.setScenario(SCENARIO_ORDER[(idx + 1) % SCENARIO_ORDER.length]);
    };
    engine.onInteractVendor = (vendorId) => phone.open('bazaar', vendorId);
    engine.onHudUpdate = (state) => hud.updateFrame(state);

    uiRoot.append(hud.element, touch.element, phone.element, creditsModal);

    await engine.init(manifest, savedPos);
    engine.start();

    loading.classList.add('fade');
    window.setTimeout(() => loading.remove(), 400);

    hud.pushToast('Welcome to Panchavati! Press P to ask KumbhDoot for the last Vegetarian Thali.', 'info');
  } catch (err) {
    console.error('Open Kumbh failed to start:', err);
    loading.innerHTML = `
      <h1>Startup Error</h1>
      <p>${err instanceof Error ? err.message : String(err)}</p>
    `;
  }
}

void bootstrap();
