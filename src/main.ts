import './ui/mapStyle.css';
import { MapExplorer } from './game/mapExplorer';
import { MapHud } from './ui/mapHud';

async function bootstrap(): Promise<void> {
  const app = document.getElementById('app')!;
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root')!;

  const labelLayer = document.createElement('div');
  labelLayer.id = 'label-layer';
  app.insertBefore(labelLayer, uiRoot);

  const loading = document.createElement('div');
  loading.className = 'mf-loading';
  loading.innerHTML = `<h2>Open Kumbh — 3D World Foundation</h2><p>Loading UTM 43N OpenStreetMap &amp; Copernicus DEM data…</p>`;
  uiRoot.appendChild(loading);

  try {
    const explorer = new MapExplorer(canvas, labelLayer);
    const hud = new MapHud(explorer.layers, {
      onDatasetChange: (id, scale) => {
        void explorer.loadDataset(id, scale);
      },
      onScaleChange: (scale) => {
        void explorer.loadDataset(explorer.datasetId, scale);
      },
      onViewModeChange: (mode) => explorer.setViewMode(mode),
      onLayersChange: (layers) => explorer.setLayers(layers),
      onJump: (target) => explorer.jumpTo(target),
      onResetCamera: () => explorer.resetCamera(),
      onCorridorFly: () => explorer.toggleCorridorFly(),
      onLocationPick: (loc) => explorer.flyToLocation(loc),
      onCategoryFilter: (cats) => explorer.setLabelCategories(cats),
      onBusRoute: (routeId) => {
        explorer.bus.selectRoute(routeId);
        if (explorer.datasetId !== 'nashik_trimbakeshwar_overview') {
          explorer.setViewMode('bus');
        }
      },
      onBusSpeed: (mult) => explorer.bus.setSpeedMultiplier(mult),
      onBusPause: () => explorer.bus.togglePause(),
      onBusReverse: () => explorer.bus.toggleReverse(),
      onBoardBus: (busId) => explorer.boardBus(busId),
      onExitBus: () => explorer.exitBus(),
      onBusCameraMode: (mode) => explorer.setBusCameraMode(mode),
    });

    explorer.onWorldLoaded = (id, scale, world) => {
      hud.syncDataset(id, scale);
      hud.setPilgrimageLocations(world.pilgrimageLocations);
    };
    explorer.onTelemetry = (tel) => hud.updateTelemetry(tel);
    explorer.onBuildingSelected = (info) => hud.showBuildingInfo(info);
    explorer.onLocationSelected = (loc) => hud.showLocationInfo(loc);
    explorer.onBusSelected = (bus) => hud.showBusInfo(bus);

    uiRoot.appendChild(hud.element);
    await explorer.init();
    hud.setAlignmentReport(explorer.alignmentReport);
    hud.syncDataset(explorer.datasetId, explorer.worldScale);

    explorer.start();
    loading.remove();
  } catch (err) {
    console.error('Map foundation failed to start:', err);
    loading.innerHTML = `<h2>Startup Error</h2><p>${err instanceof Error ? err.message : String(err)}</p>`;
  }
}

void bootstrap();
