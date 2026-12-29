import { CITY_JUMP_TARGETS, DISTRICT_JUMP_TARGETS, OVERVIEW_JUMP_TARGETS, type ExplorerTelemetry, type JumpTarget } from '../game/mapExplorer';
import type { AlignmentReport, BuildingInspectionInfo, LayerVisibility, PilgrimageLocation, ViewMode, WorldDatasetId } from '../world/foundationTypes';
import type { BusCameraMode, BusVehicleState } from '../world/citilincBus';

export interface MapHudCallbacks {
  onDatasetChange: (id: WorldDatasetId, scale: number) => void;
  onScaleChange: (scale: number) => void;
  onViewModeChange: (mode: ViewMode) => void;
  onLayersChange: (layers: LayerVisibility) => void;
  onJump: (target: JumpTarget) => void;
  onResetCamera: () => void;
  onCorridorFly: () => boolean;
  onLocationPick: (loc: PilgrimageLocation) => void;
  onCategoryFilter: (cats: Set<string>) => void;
  onBusRoute: (routeId: string) => void;
  onBusSpeed: (mult: number) => void;
  onBusPause: () => boolean;
  onBusReverse: () => boolean;
  onBoardBus: (busId?: string) => void;
  onExitBus: () => void;
  onBusCameraMode: (mode: BusCameraMode) => void;
}

export class MapHud {
  readonly element: HTMLElement;
  private readonly jumpSelect: HTMLSelectElement;
  private readonly readoutEl: HTMLElement;
  private readonly perfEl: HTMLElement;
  private readonly busHintEl: HTMLElement;
  private readonly busPanelEl: HTMLElement;
  private readonly busProgressEl: HTMLElement;
  private readonly busMetaEl: HTMLElement;
  private readonly bldgPanelEl: HTMLElement;
  private readonly bldgBodyEl: HTMLElement;
  private readonly reportModal: HTMLElement;
  private readonly scaleBtns: NodeListOf<HTMLButtonElement>;
  private readonly dsBtns: NodeListOf<HTMLButtonElement>;
  private readonly modeBtns: NodeListOf<HTMLButtonElement>;
  private readonly cb: MapHudCallbacks;
  private layers: LayerVisibility;
  private allLocations: PilgrimageLocation[] = [];

  constructor(initialLayers: LayerVisibility, cb: MapHudCallbacks) {
    this.layers = { ...initialLayers };
    this.cb = cb;

    this.element = document.createElement('div');
    this.element.className = 'mf-hud';
    this.element.innerHTML = `
      <header class="mf-top">
        <div class="mf-card mf-brand">
          <div class="mf-row">
            <strong>Open Kumbh</strong>
            <span class="mf-pill">UTM 43N • EPSG:32643</span>
          </div>
          <div class="mf-sub">3D Digital Twin • Nashik Municipal Corporation (Overture + OSM + Copernicus DEM)</div>
          <div class="mf-seg" id="ds-group">
            <button data-ds="nashik_city" class="active" type="button">Nashik City 3D</button>
            <button data-ds="district_panchavati" type="button">Panchavati 1:1</button>
            <button data-ds="nashik_trimbakeshwar_overview" type="button">Trimbak Overview</button>
          </div>
          <div class="mf-row mf-mt">
            <span class="mf-lbl">View</span>
            <div class="mf-seg" id="mode-group">
              <button data-mode="topdown" class="active" type="button">Top-Down</button>
              <button data-mode="walk" type="button">Walk</button>
              <button data-mode="bus" type="button">Citilinc Bus</button>
            </div>
          </div>
          <div class="mf-row mf-mt">
            <span class="mf-lbl">WORLD_SCALE</span>
            <div class="mf-seg" id="scale-group">
              <button data-scale="0.1" type="button">1:10</button>
              <button data-scale="0.2" type="button">1:5</button>
              <button data-scale="0.5" type="button">1:2</button>
              <button data-scale="1" class="active" type="button">1:1</button>
            </div>
          </div>
          <div class="mf-bus-hint" id="mf-bus-hint"></div>
          <div class="mf-bus-panel" id="mf-bus-panel">
            <div class="mf-row mf-between">
              <strong>CityLink Bus <span class="mf-pill" id="bus-status-pill">SIMULATION</span></strong>
              <span class="mf-bus-speed" id="bus-meta">Next: —</span>
            </div>
            <div class="mf-seg mf-mt" id="bus-route-group">
              <button data-route="C1" class="active" type="button">C1 Nashik Rd</button>
              <button data-route="C2" type="button">C2 Trimbak</button>
              <button data-route="C3" type="button">C3 Tapovan</button>
            </div>
            <div class="mf-progress"><div id="bus-progress"></div></div>
            <div class="mf-row mf-between mf-mt">
              <div class="mf-seg" id="bus-speed-group">
                <button data-speed="1" class="active" type="button">1×</button>
                <button data-speed="3" type="button">3×</button>
                <button data-speed="6" type="button">6×</button>
              </div>
              <div class="mf-seg">
                <button id="bus-pause" type="button">Pause</button>
                <button id="bus-rev" type="button">Reverse</button>
                <button id="btn-board-bus" type="button" style="background:#0d9488;color:#fff">Board Bus</button>
              </div>
            </div>
            <div class="mf-seg mf-mt" id="bus-cam-group">
              <button data-buscam="seat" class="active" type="button">Seat</button>
              <button data-buscam="windshield" type="button">Front</button>
              <button data-buscam="side" type="button">Side</button>
              <button data-buscam="rear" type="button">Rear</button>
              <button data-buscam="follow" type="button">Follow</button>
              <button data-buscam="aerial" type="button">Aerial</button>
            </div>
          </div>
        </div>

        <aside class="mf-card mf-layers" id="mf-layers-panel">
          <div class="mf-row mf-between">
            <strong>Layers &amp; Alignment</strong>
            <div class="mf-row" style="gap:4px">
              <button class="mf-btn-sm" id="btn-fly-corridor" type="button" title="Fly Nashik Rd to Trimbakeshwar">Fly Corridor</button>
              <button class="mf-btn-sm" id="btn-reset-cam" type="button" title="Reset Camera">Reset</button>
              <button class="mf-btn-sm" id="btn-fullscreen" type="button" title="Toggle Fullscreen">Full</button>
              <button class="mf-btn-sm" id="btn-report" type="button">Verify</button>
              <button class="mf-btn-sm" id="btn-layers-toggle" type="button" aria-expanded="true" title="Collapse/expand layers">Hide</button>
            </div>
          </div>
          <div id="mf-layers-body">
          <div class="mf-search-wrap">
            <input id="mf-search" type="search" placeholder="Search temple, ghat, akhada, station…" autocomplete="off" />
            <div id="mf-search-results" class="mf-search-results hidden"></div>
          </div>
          <select id="mf-jump" aria-label="Jump to landmark"></select>
          <div class="mf-checks">
            <label><input type="checkbox" data-layer="pilgrimageCorridor" checked /> Pilgrimage Corridor (400m)</label>
            <label><input type="checkbox" data-layer="terrain" checked /> Terrain (DEM)</label>
            <label><input type="checkbox" data-layer="roads" checked /> Roads (OSM)</label>
            <label><input type="checkbox" data-layer="bridgesTunnels" checked /> Bridges &amp; Tunnels (layer ≠ 0)</label>
            <label><input type="checkbox" data-layer="buildings" checked /> Buildings</label>
            <label><input type="checkbox" data-layer="water" checked /> Rivers &amp; Water</label>
            <label><input type="checkbox" data-layer="greenSpaces" checked /> Parks &amp; Green Spaces</label>
            <label><input type="checkbox" data-layer="railways" checked /> Railways</label>
            <label><input type="checkbox" data-layer="landmarks" checked /> Landmarks</label>
            <label><input type="checkbox" data-layer="citilinc" checked /> Citilinc Routes</label>
            <label><input type="checkbox" data-layer="grid" checked /> UTM 43N Grid</label>
            <label><input type="checkbox" data-layer="coverage" /> City Coverage Grid</label>
            <label class="proposed"><input type="checkbox" data-layer="proposed2027" /> Proposed 2027 (Separate)</label>
          </div>
          <div class="mf-legend">
            <span><i class="sw road"></i>Surface</span>
            <span><i class="sw bridge"></i>Bridge (L1+)</span>
            <span><i class="sw tunnel"></i>Tunnel (L−1)</span>
            <span><i class="sw xing"></i>Non-jct Crossing</span>
            <span><i class="sw prop"></i>2027 Ref</span>
          </div>
          </div>
        </aside>
      </header>

      <footer class="mf-bottom">
        <div class="mf-card mf-coords" id="mf-readout">Move cursor over map for UTM 43N coordinates</div>
        <div class="mf-card mf-perf" id="mf-perf">-- FPS</div>
      </footer>

      <div class="mf-card mf-bldg-panel hidden" id="mf-bldg-panel">
        <div class="mf-row mf-between">
          <strong>Building Inspector</strong>
          <button class="mf-btn-sm" id="btn-bldg-close" type="button">×</button>
        </div>
        <div id="mf-bldg-body" class="mf-bldg-body"></div>
      </div>

      <div class="mf-modal hidden" id="mf-report-modal">
        <div class="mf-modal-card" role="dialog" aria-label="Alignment Verification Report">
          <div class="mf-row mf-between">
            <h3>UTM 43N Alignment Verification</h3>
            <button class="mf-btn-sm" id="btn-report-close" type="button">Close</button>
          </div>
          <div id="mf-report-body"></div>
        </div>
      </div>
    `;

    this.jumpSelect = this.element.querySelector('#mf-jump')!;
    this.readoutEl = this.element.querySelector('#mf-readout')!;
    this.perfEl = this.element.querySelector('#mf-perf')!;
    this.busHintEl = this.element.querySelector('#mf-bus-hint')!;
    this.busPanelEl = this.element.querySelector('#mf-bus-panel')!;
    this.busProgressEl = this.element.querySelector('#bus-progress')!;
    this.busMetaEl = this.element.querySelector('#bus-meta')!;
    this.bldgPanelEl = this.element.querySelector('#mf-bldg-panel')!;
    this.bldgBodyEl = this.element.querySelector('#mf-bldg-body')!;
    this.reportModal = this.element.querySelector('#mf-report-modal')!;
    this.element.querySelector('#btn-bldg-close')!.addEventListener('click', () => {
      this.bldgPanelEl.classList.add('hidden');
    });
    this.dsBtns = this.element.querySelectorAll('[data-ds]');
    this.modeBtns = this.element.querySelectorAll('[data-mode]');
    this.scaleBtns = this.element.querySelectorAll('[data-scale]');

    this.dsBtns.forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.ds as WorldDatasetId;
        const scale = id === 'nashik_trimbakeshwar_overview' ? 0.2 : 1.0;
        this.cb.onDatasetChange(id, scale);
      }),
    );

    this.modeBtns.forEach((btn) =>
      btn.addEventListener('click', () => {
        const m = btn.dataset.mode as ViewMode;
        this.modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
        this.cb.onViewModeChange(m);
      }),
    );

    this.scaleBtns.forEach((btn) =>
      btn.addEventListener('click', () => {
        const sc = Number(btn.dataset.scale);
        this.cb.onScaleChange(sc);
      }),
    );

    this.element.querySelectorAll('[data-layer]').forEach((inp) => {
      const box = inp as HTMLInputElement;
      const key = box.dataset.layer as keyof LayerVisibility;
      box.checked = this.layers[key];
      box.addEventListener('change', () => {
        this.layers[key] = box.checked;
        this.cb.onLayersChange(this.layers);
      });
    });

    const flyBtn = this.element.querySelector('#btn-fly-corridor') as HTMLButtonElement;
    flyBtn.addEventListener('click', () => {
      const active = this.cb.onCorridorFly();
      flyBtn.textContent = active ? 'Stop Fly' : 'Fly Corridor';
    });

    const searchInp = this.element.querySelector('#mf-search') as HTMLInputElement;
    const searchRes = this.element.querySelector('#mf-search-results')!;
    searchInp.addEventListener('input', () => {
      const q = searchInp.value.trim().toLowerCase();
      if (q.length < 2) {
        searchRes.classList.add('hidden');
        searchRes.innerHTML = '';
        return;
      }
      const hits = this.allLocations.filter((l) => l.name.toLowerCase().includes(q) || l.category.toLowerCase().includes(q)).slice(0, 8);
      if (hits.length === 0) {
        searchRes.classList.add('hidden');
        return;
      }
      searchRes.classList.remove('hidden');
      searchRes.innerHTML = '';
      for (const h of hits) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mf-search-item';
        b.innerHTML = `<span>${h.name}</span><small>${h.category} • Zone ${h.zone}</small>`;
        b.addEventListener('click', () => {
          searchRes.classList.add('hidden');
          searchInp.value = h.name;
          this.cb.onLocationPick(h);
        });
        searchRes.appendChild(b);
      }
    });

    this.element.querySelector('#btn-reset-cam')!.addEventListener('click', () => {
      this.cb.onResetCamera();
    });
    this.element.querySelector('#btn-fullscreen')!.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen();
      } else {
        void document.exitFullscreen();
      }
    });
    this.element.querySelector('#btn-report')!.addEventListener('click', () => {
      this.reportModal.classList.remove('hidden');
    });
    this.element.querySelector('#btn-report-close')!.addEventListener('click', () => {
      this.reportModal.classList.add('hidden');
    });
    this.reportModal.addEventListener('click', (e) => {
      if (e.target === this.reportModal) this.reportModal.classList.add('hidden');
    });

    const layersPanel = this.element.querySelector('#mf-layers-panel')!;
    const layersBody = this.element.querySelector('#mf-layers-body')!;
    const layersToggle = this.element.querySelector('#btn-layers-toggle') as HTMLButtonElement;
    layersToggle.addEventListener('click', () => {
      const collapsed = layersBody.classList.toggle('hidden');
      layersPanel.classList.toggle('collapsed', collapsed);
      layersToggle.textContent = collapsed ? 'Layers' : 'Hide';
      layersToggle.setAttribute('aria-expanded', String(!collapsed));
    });

    const busPauseBtn = this.element.querySelector('#bus-pause') as HTMLButtonElement;
    busPauseBtn.addEventListener('click', () => {
      const paused = this.cb.onBusPause();
      busPauseBtn.textContent = paused ? 'Resume' : 'Pause';
    });
    this.element.querySelector('#bus-rev')!.addEventListener('click', () => {
      this.cb.onBusReverse();
    });
    this.element.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rid = (btn as HTMLButtonElement).dataset.route!;
        this.element.querySelectorAll('[data-route]').forEach((b) => b.classList.toggle('active', b === btn));
        this.cb.onBusRoute(rid);
        busPauseBtn.textContent = 'Pause';
      });
    });
    const boardBtn = this.element.querySelector('#btn-board-bus') as HTMLButtonElement;
    boardBtn.addEventListener('click', () => {
      if (boardBtn.dataset.boarded === '1') {
        boardBtn.dataset.boarded = '0';
        boardBtn.textContent = 'Board Bus';
        this.cb.onExitBus();
      } else {
        boardBtn.dataset.boarded = '1';
        boardBtn.textContent = 'Exit Bus';
        this.cb.onBoardBus();
      }
    });
    this.element.querySelectorAll('[data-buscam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn as HTMLButtonElement).dataset.buscam as BusCameraMode;
        this.element.querySelectorAll('[data-buscam]').forEach((b) => b.classList.toggle('active', b === btn));
        boardBtn.dataset.boarded = '1';
        boardBtn.textContent = 'Exit Bus';
        this.cb.onBusCameraMode(mode);
      });
    });

    this.element.querySelectorAll('[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mult = Number((btn as HTMLButtonElement).dataset.speed);
        this.element.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('active', b === btn));
        this.cb.onBusSpeed(mult);
      });
    });

    this.populateJumpList('district_panchavati');
  }

  syncDataset(id: WorldDatasetId, scale: number): void {
    this.dsBtns.forEach((b) => b.classList.toggle('active', b.dataset.ds === id));
    this.scaleBtns.forEach((b) => b.classList.toggle('active', Math.abs(Number(b.dataset.scale) - scale) < 0.01));
    this.busPanelEl.classList.toggle('hidden', id === 'district_panchavati');
    this.populateJumpList(id);

    // Show compressed corridor travel distances for fast Citilinc bus planning!
    const nrToRamM = 8290 * scale;
    const ramToTriM = 28680 * scale;
    const busSpeedMps = 15; // 54 km/h Citilinc express
    this.busHintEl.textContent =
      id === 'nashik_trimbakeshwar_overview'
        ? `Scale 1:${Math.round(1 / scale)} • Real bearings & DEM preserved • Nashik Rd→Ramkund: ${(nrToRamM / 1000).toFixed(2)} km (~${Math.max(1, Math.round(nrToRamM / busSpeedMps / 60))}m bus) • Ramkund→Trimbak: ${(ramToTriM / 1000).toFixed(2)} km (~${Math.max(1, Math.round(ramToTriM / busSpeedMps / 60))}m bus)`
        : id === 'nashik_city'
          ? `Nashik City 3D (1:${Math.round(1 / scale)}) • 226,848 buildings • Streamed 1 km² tiles • Click any building to inspect`
          : `District 1:${Math.round(1 / scale)} • Usable road widths & building proportions preserved (19 bridges, 3 tunnels, 11 grade-sep crossings)`;
  }

  showBusInfo(bus: BusVehicleState): void {
    this.bldgPanelEl.classList.remove('hidden');
    this.bldgBodyEl.innerHTML = `
      <div class="mf-bldg-title">CityLink ${bus.fleetNo} (${bus.status})</div>
      <div class="mf-bldg-grid">
        <span>Route</span><strong>${bus.routeId} — ${bus.routeName}</strong>
        <span>Speed</span><strong>${bus.speedKmh.toFixed(0)} km/h</strong>
        <span>Next Stop</span><strong>${bus.nextStop} (~${bus.etaMin} min)</strong>
        <span>Progress</span><strong>${bus.progressPct.toFixed(1)}%</strong>
        <span>Feed Mode</span><strong>${bus.status} (Official GTFS-RT not public)</strong>
      </div>
      <button id="btn-panel-board" type="button" style="margin-top:8px;width:100%;padding:6px;border:0;border-radius:6px;background:#0d9488;color:#fff;font-weight:600;cursor:pointer">Board Bus (3D Interior)</button>
    `;
    this.bldgBodyEl.querySelector('#btn-panel-board')?.addEventListener('click', () => {
      const boardBtn = this.element.querySelector('#btn-board-bus') as HTMLButtonElement | null;
      if (boardBtn) {
        boardBtn.dataset.boarded = '1';
        boardBtn.textContent = 'Exit Bus';
      }
      this.cb.onBoardBus(bus.busId);
    });
  }

  setPilgrimageLocations(locs: PilgrimageLocation[]): void {
    this.allLocations = locs;
  }

  showLocationInfo(loc: PilgrimageLocation): void {
    this.bldgPanelEl.classList.remove('hidden');
    this.bldgBodyEl.innerHTML = `
      <div class="mf-bldg-title">${loc.name}</div>
      <div class="mf-bldg-grid">
        <span>Category</span><strong>${loc.category} (Zone ${loc.zone})</strong>
        <span>Status</span><strong>${loc.status === 'proposed' ? 'Proposed / Unverified' : 'Verified Existing'}</strong>
        <span>Coords</span><strong>${loc.lat.toFixed(5)}°N, ${loc.lon.toFixed(5)}°E</strong>
        <span>Details</span><strong>${loc.description}</strong>
        <span>Source</span><strong>${loc.source}</strong>
      </div>
    `;
  }

  showBuildingInfo(info: BuildingInspectionInfo | null): void {
    if (!info) {
      this.bldgPanelEl.classList.add('hidden');
      return;
    }
    this.bldgPanelEl.classList.remove('hidden');
    const verBadge =
      info.verificationStatus === 'source_provided'
        ? 'Verified (Source)'
        : info.verificationStatus === 'estimated_from_levels'
          ? 'Estimated (Floors × Floor Height)'
          : 'Estimated (Type/Area Heuristic)';
    this.bldgBodyEl.innerHTML = `
      <div class="mf-bldg-title">${info.name ?? 'Unnamed Building'}</div>
      <div class="mf-bldg-grid">
        <span>Type</span><strong>${info.buildingType} (${info.buildingSubtype})</strong>
        <span>Height</span><strong>${info.heightM.toFixed(1)} m</strong>
        <span>Floors</span><strong>${info.levels !== null ? info.levels : 'Unknown'}</strong>
        <span>Roof</span><strong>${info.roofType} (${info.roofMaterial})</strong>
        <span>Facade</span><strong>${info.facadeMaterial} (Procedural visual enhancement)</strong>
        <span>Source</span><strong>${info.sourceName}</strong>
        <span>Height Status</span><strong>${verBadge}</strong>
      </div>
    `;
  }

  private populateJumpList(id: WorldDatasetId): void {
    const list =
      id === 'nashik_trimbakeshwar_overview'
        ? OVERVIEW_JUMP_TARGETS
        : id === 'nashik_city'
          ? CITY_JUMP_TARGETS
          : DISTRICT_JUMP_TARGETS;
    this.jumpSelect.innerHTML = `<option value="">Jump to landmark…</option>`;
    for (const t of list) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.label;
      this.jumpSelect.appendChild(opt);
    }
    this.jumpSelect.onchange = () => {
      const found = list.find((x) => x.id === this.jumpSelect.value);
      if (found) this.cb.onJump(found);
    };
  }

  setAlignmentReport(report: AlignmentReport | null): void {
    const body = this.element.querySelector('#mf-report-body')!;
    if (!report) {
      body.innerHTML = `<p>Alignment report not available.</p>`;
      return;
    }
    const rows = report.landmarkChecks
      .map(
        (c) => `<tr>
          <td>${c.name}</td>
          <td>${c.utm43n[0].toFixed(1)}, ${c.utm43n[1].toFixed(1)}</td>
          <td>${c.localM[0].toFixed(0)}, ${c.localM[1].toFixed(0)} m</td>
          <td>${c.roundTripErrorM} m</td>
        </tr>`,
      )
      .join('');
    body.innerHTML = `
      <p><strong>Source CRS:</strong> ${report.crsSource} → <strong>${report.crsProjected}</strong></p>
      <p><strong>Origin (Ramkund/Panchavati):</strong> E ${report.originUtm43n.easting.toFixed(2)}, N ${report.originUtm43n.northing.toFixed(2)} • <strong>Max round-trip error:</strong> ${report.maxRoundTripErrorM} m</p>
      <p><strong>District (1:1):</strong> ${report.districtSummary.counts.roads} roads, ${report.districtSummary.counts.bridges} bridges, ${report.districtSummary.counts.tunnels} tunnels, ${report.districtSummary.counts.buildings} buildings, <strong>${report.districtSummary.gradeSeparatedCrossingsSampled} grade-separated crossings preserved</strong>.</p>
      <p><strong>Overview (${report.overviewSummary.realSpanKm[0]}×${report.overviewSummary.realSpanKm[1]} km):</strong> ${report.overviewSummary.counts.roads} arterial roads, ${report.overviewSummary.counts.bridges} bridges, ${report.overviewSummary.counts.railways} rail lines, ${report.overviewSummary.counts.waterways} waterways, ${report.overviewSummary.counts.buildingSamples} instanced urban blocks.</p>
      <div class="mf-table-wrap">
        <table>
          <thead><tr><th>Landmark</th><th>UTM 43N (E, N)</th><th>Local offset</th><th>Error</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="mf-note"><strong>Proposed 2027 separation:</strong> Reference markers sit on an independent toggleable layer. Dwarka Phase II U-turns are planned after Kumbh. Zero unverified geometry invented.</p>
      <p class="mf-note">${report.attribution.osm} • ${report.attribution.dem}</p>
    `;
  }

  updateTelemetry(t: ExplorerTelemetry): void {
    this.modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === t.viewMode));
    if (t.bus) {
      this.busProgressEl.style.width = `${Math.max(2, t.bus.progressPct).toFixed(1)}%`;
      this.busMetaEl.textContent = `Next: ${t.bus.nextStop} • ${t.bus.distanceRealKm.toFixed(1)}/${t.bus.totalRealKm.toFixed(1)} km • ${t.bus.aslM.toFixed(0)}m ASL`;
    }
    if (t.cursor) {
      this.readoutEl.textContent = `UTM 43N  E ${t.cursor.easting.toFixed(1)} m  N ${t.cursor.northing.toFixed(1)} m  |  ${t.cursor.lat.toFixed(5)}°N, ${t.cursor.lon.toFixed(5)}°E  |  DEM ${t.cursor.aslM.toFixed(1)} m ASL`;
    }
    this.perfEl.textContent = `${t.fps} FPS • ${t.activeChunks}/${t.totalChunks} chunks • ${t.drawCalls} dc • ${(t.triangles / 1000).toFixed(1)}k tris • scale ${t.worldScale}`;
  }
}
