export type WorldDatasetId = 'district_panchavati' | 'nashik_trimbakeshwar_overview';
export type ViewMode = 'topdown' | 'walk' | 'bus';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FoundationRoad {
  id: string | null;
  name: string | null;
  highway: string;
  layer: number;
  bridge: boolean;
  tunnel: boolean;
  points: [number, number][];
}

export interface FoundationBuilding {
  id: string | null;
  type: string;
  height: number | null;
  ring: [number, number][];
}

export interface FoundationWaterway {
  id: string | null;
  name: string | null;
  waterway: string | null;
  points: [number, number][];
}

export interface FoundationLandcover {
  id: string | null;
  name: string | null;
  kind: string;
  ring: [number, number][];
}

export interface FoundationLandmark {
  id: string | null;
  name: string;
  category: string;
  x: number;
  z: number;
}

export interface FoundationRailway {
  id: string | null;
  name: string | null;
  points: [number, number][];
}

export interface FoundationChunkData {
  id: string;
  cx: number;
  cz: number;
  bounds: WorldBounds;
  roads: FoundationRoad[];
  buildings: FoundationBuilding[];
  buildingSamples?: [number, number, number, number, number][]; // [x, z, w, h, d] in overview
  waterways: FoundationWaterway[];
  landcover: FoundationLandcover[];
  landmarks: FoundationLandmark[];
  railways: FoundationRailway[];
}

export interface GradeSeparatedCrossing {
  x: number;
  z: number;
  upperRoad: string;
  upperLayer: number;
  lowerRoad: string;
  lowerLayer: number;
}

export interface FoundationManifest {
  id: WorldDatasetId;
  label: string;
  defaultWorldScale: number;
  bounds: WorldBounds;
  gridCols: number;
  gridRows: number;
  counts: Record<string, number>;
  gradeSeparatedCrossings?: GradeSeparatedCrossing[];
  heightmap: {
    width: number;
    height: number;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    baseElevationM: number;
    sourceMinM: number;
    sourceMaxM: number;
    verticalExaggeration: number;
    file: string;
  };
  chunks: Array<{
    id: string;
    cx: number;
    cz: number;
    bounds: WorldBounds;
    file: string;
    counts: Record<string, number>;
  }>;
}

export interface AlignmentReport {
  crsSource: string;
  crsProjected: string;
  originWgs84: { lon: number; lat: number };
  originUtm43n: { easting: number; northing: number };
  maxRoundTripErrorM: number;
  districtSummary: {
    boundsM: WorldBounds;
    counts: Record<string, number>;
    gradeSeparatedCrossingsSampled: number;
  };
  overviewSummary: {
    boundsM: WorldBounds;
    realSpanKm: [number, number];
    counts: Record<string, number>;
  };
  landmarkChecks: Array<{
    name: string;
    wgs84: [number, number];
    utm43n: [number, number];
    localM: [number, number];
    roundTripErrorM: number;
  }>;
  attribution: {
    osm: string;
    dem: string;
  };
}

export interface LayerVisibility {
  terrain: boolean;
  roads: boolean;
  bridgesTunnels: boolean;
  buildings: boolean;
  water: boolean;
  railways: boolean;
  landmarks: boolean;
  grid: boolean;
  proposed2027: boolean;
  citilinc: boolean;
}

export interface ProposedProjectOverlay {
  id: string;
  title: string;
  agency: string;
  status: string;
  note: string;
  localX: number;
  localZ: number;
  scope: 'district' | 'overview' | 'both';
}
