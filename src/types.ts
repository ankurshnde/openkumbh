export type ScenarioId = 'existing' | 'planned_2027' | 'festival_simulation';

export interface Vec2 {
  x: number;
  z: number;
}

export interface HeightmapMeta {
  width: number;
  height: number;
  halfExtentM: number;
  originLon: number;
  originLat: number;
  baseElevationM: number;
  verticalScale: number;
  localMinY: number;
  localMaxY: number;
  sourceMinM: number;
  sourceMaxM: number;
  source: string;
  attribution: string;
  licence: string;
  notes: string;
}

export interface ChunkIndexEntry {
  id: string;
  cx: number;
  cz: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  file: string;
  counts: {
    roads: number;
    buildings: number;
    waterways: number;
    landcover: number;
    landmarks: number;
    facilityAreas: number;
  };
}

export interface DistrictManifest {
  districtId: string;
  label: string;
  crsSource: string;
  projection: string;
  originLon: number;
  originLat: number;
  halfExtentM: number;
  gridSize: number;
  chunkSizeM: number;
  counts: Record<string, number>;
  heightmap: {
    metaFile: string;
    binFile: string;
    baseElevationM: number;
    verticalScale: number;
  };
  chunks: ChunkIndexEntry[];
  assets: { models: string[]; sfx: string[] };
  attribution: Record<string, string>;
}

export interface RoadData {
  id: string | null;
  name: string | null;
  highway: string;
  bridge: boolean;
  points: [number, number][];
}

export interface BuildingData {
  id: string | null;
  type: string;
  height: number | null;
  ring: [number, number][];
}

export interface WaterwayData {
  id: string | null;
  name: string | null;
  waterway: string | null;
  points: [number, number][];
}

export interface LandcoverData {
  id: string | null;
  name: string | null;
  kind: string;
  ring: [number, number][];
}

export interface LandmarkData {
  id: string | null;
  name: string;
  category: string;
  x: number;
  z: number;
}

export interface FacilityAreaData {
  id: string | null;
  name: string | null;
  category: string;
  cx: number;
  cz: number;
  ring: [number, number][];
}

export interface ChunkData {
  id: string;
  cx: number;
  cz: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  roads: RoadData[];
  buildings: BuildingData[];
  waterways: WaterwayData[];
  landcover: LandcoverData[];
  landmarks: LandmarkData[];
  facilityAreas: FacilityAreaData[];
}

export interface StarterSample {
  zones: Array<{ id: string; label: string; synthetic: boolean; spatial_binding: null }>;
  pilgrims: Array<{
    id: string;
    zone_id: string;
    synthetic: boolean;
    label: string;
    origin_region: string;
    language: string;
    initial_budget_inr_virtual: number;
    group_size: number;
    destination_zone_id: string;
    needs: string[];
    initial_activity: string;
  }>;
  vendors: Array<{
    id: string;
    zone_id: string;
    synthetic: boolean;
    label: string;
    category: string;
    initial_status: 'open' | 'closed';
    listed_on_mock_bazaar: boolean;
    language: string;
    inventory_policy: string;
  }>;
  administration: Array<{
    id: string;
    zone_id: string;
    synthetic: boolean;
    label: string;
    role: string;
    facility_id: string;
    initial_status: string;
  }>;
  products_services: Array<{
    id: string;
    zone_id: string;
    synthetic: boolean;
    vendor_id: string;
    label: string;
    price_inr_virtual: number;
    initial_quantity: number;
    catalog_category: string;
  }>;
  facilities: Array<{
    id: string;
    zone_id: string;
    synthetic: boolean;
    label: string;
    facility_type: string;
    initial_status: 'open' | 'busy' | 'closed';
    capacity_units: number;
  }>;
  faq: Array<{
    id: string;
    zone_id: string;
    synthetic: boolean;
    facility_id: string;
    topic: string;
    question: string;
    answer_template: string;
    action: string;
    locale: string;
  }>;
  events: Array<{
    id: string;
    zone_id: string;
    synthetic: boolean;
    label: string;
    game_day: number;
    game_minute: number;
    duration_game_minutes: number;
    public_information_only: boolean;
  }>;
}

export interface ServiceLinksConfig {
  version: number;
  verified_on: string;
  mode: string;
  public_release: boolean;
  apps: Array<{
    id: string;
    label: string;
    mock_actions: string[];
    external_url: string;
    external_label: string;
    official_information_url: string;
    production_deep_link: string | null;
    production_api: string | null;
    status: string;
  }>;
  future: Array<{ id: string; reference: string; status: string }>;
}

export interface SimVendor {
  id: string;
  displayName: string;
  category: string;
  language: string;
  hours: string;
  open: boolean;
  x: number;
  z: number;
  rotY: number;
  awningColor: number;
  greeting: string;
}

export interface SimOffer {
  id: string;
  vendorId: string;
  label: string;
  category: string;
  price: number;
  quantity: number;
  initialQuantity: number;
}

export interface SimFacility {
  id: string;
  displayName: string;
  type: string;
  status: 'open' | 'busy' | 'closed';
  capacityUnits: number;
  x: number;
  z: number;
  note: string;
}

export interface SimHelper {
  id: string;
  displayName: string;
  role: string;
  facilityId: string;
  x: number;
  z: number;
  rotY: number;
  tip: string;
}

export interface SimPilgrim {
  id: string;
  displayName: string;
  originRegion: string;
  language: string;
  needs: string[];
  state: 'walking' | 'visiting' | 'resting' | 'browsing';
  homeX: number;
  homeZ: number;
  targetIndex: number;
  x: number;
  z: number;
  waitTimer: number;
  model: string;
}

export type OrderStatus = 'reserved' | 'collected' | 'cancelled';

export interface SimOrder {
  orderId: string;
  vendorId: string;
  offerId: string;
  itemLabel: string;
  vendorName: string;
  price: number;
  status: OrderStatus;
  createdAtSec: number;
  collectedAtSec?: number;
}

export interface InventoryItem {
  offerId: string;
  orderId: string;
  label: string;
  vendorName: string;
  collectedAtSec: number;
}

export interface WaypointTarget {
  id: string;
  label: string;
  subtitle: string;
  kind: 'vendor' | 'facility' | 'landmark' | 'helper' | 'planned';
  x: number;
  z: number;
}

export interface PlannedProjectMarker {
  id: string;
  title: string;
  agency: string;
  statusLabel: string;
  asOf: string;
  summary: string;
  limitation: string;
  x: number;
  z: number;
}

export interface SaveStateV1 {
  version: 1;
  wallet: number;
  scenario: ScenarioId;
  orderSeq: number;
  offersStock: Record<string, number>;
  orders: SimOrder[];
  inventory: InventoryItem[];
  waypoint: WaypointTarget | null;
  playerPos: { x: number; z: number; yaw: number };
  elapsedSec: number;
  visitedLandmarks: string[];
}

export interface InteractableInfo {
  id: string;
  kind: 'vendor' | 'helper' | 'facility' | 'landmark';
  label: string;
  prompt: string;
  subtext: string;
  x: number;
  z: number;
}
