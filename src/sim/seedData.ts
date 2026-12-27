import type {
  PlannedProjectMarker,
  ServiceLinksConfig,
  SimFacility,
  SimHelper,
  SimOffer,
  SimPilgrim,
  SimVendor,
  StarterSample,
  WaypointTarget,
} from '../types';

export const PLAYER_SPAWN = { x: -18, z: 22, yaw: -Math.PI * 0.45 };

/**
 * District-level walkable landmarks & waypoints in Panchavati / Ramkund local metres.
 * Positions verified clear of OSM building footprints and water polygons.
 */
export const DISTRICT_LANDMARKS: WaypointTarget[] = [
  {
    id: 'lm_ramkund',
    label: 'Ramkund Ghat',
    subtitle: 'Sacred bathing ghat on the Godavari riverfront',
    kind: 'landmark',
    x: -78,
    z: 4,
  },
  {
    id: 'lm_panchavati_bazaar',
    label: 'Panchavati Bazaar',
    subtitle: 'Bustling market lane for prasad, food & puja items',
    kind: 'landmark',
    x: 32,
    z: 8,
  },
  {
    id: 'lm_kapaleshwar',
    label: 'Sri Kapaleshwar Temple Square',
    subtitle: 'Historic shrine hill north of Ramkund (stylized)',
    kind: 'landmark',
    x: -10,
    z: -56,
  },
  {
    id: 'lm_kalaram_approach',
    label: 'Kalaram Mandir Approach',
    subtitle: 'Eastern lane toward Kalaram Temple precinct',
    kind: 'landmark',
    x: 118,
    z: 24,
  },
];

/**
 * Planned 2027 illustrative markers referencing Drive Data/02 project register.
 * No official alignments or completion claims are invented.
 */
export const PLANNED_2027_MARKERS: PlannedProjectMarker[] = [
  {
    id: 'plan_old_ghats_repair',
    title: 'Old Ghats Repair (Illustrative Marker)',
    agency: 'NTKMA / NMC (reference register)',
    statusLabel: 'Administrative approval — geometry unverified',
    asOf: '2026-12-27',
    summary: 'Reference marker for publicly approved ghat restoration works along the Godavari bank.',
    limitation: 'Exact footprint and completion status not verified in open data. Illustrative marker only.',
    x: -66,
    z: -14,
  },
  {
    id: 'plan_sadhugram_connector',
    title: 'Sadhugram / Tapovan Direction (Future)',
    agency: 'NMC / NTKMA (reference register)',
    statusLabel: 'Revised administrative approval — not mapped',
    asOf: '2026-12-27',
    summary: 'Corridor reference east toward Tapovan & Sadhugram temporary festival zone.',
    limitation: 'Approved connector alignment not cleared for public distribution. No official layout drawn.',
    x: 92,
    z: -18,
  },
  {
    id: 'plan_dwarka_interchange',
    title: 'Dwarka Circle Interchange (South — Reference)',
    agency: 'MSIDCL (reference register)',
    statusLabel: '~80% reported Nov 26, 2026; targets unverified',
    asOf: '2026-11-26',
    summary: 'Directional note south toward Dwarka Circle (563 m corridor, 100 m underpass). Main targets Jan/Feb 2027 (not proof of opening).',
    limitation: 'Dwarka Phase II U-turns are planned after Kumbh. Dwarka district chunk is scheduled for a future phase.',
    x: 14,
    z: 108,
  },
];

export const PILGRIM_PATROL_POINTS: Array<{ x: number; z: number; name: string }> = [
  { x: -74, z: 6, name: 'Ramkund Ghat' },
  { x: -42, z: 18, name: 'Ghat Apron' },
  { x: -16, z: 20, name: 'Central Plaza' },
  { x: 6, z: 16, name: 'Chai Corner' },
  { x: 28, z: 10, name: 'Bazaar Entry' },
  { x: 34, z: 22, name: 'East Lane' },
  { x: -12, z: -20, name: 'Temple Path' },
  { x: -32, z: 42, name: 'Help Desk' },
];

export const INITIAL_WALLET_INR = 250;

export interface DistrictSeedBundle {
  vendors: SimVendor[];
  offers: SimOffer[];
  facilities: SimFacility[];
  helpers: SimHelper[];
  pilgrims: SimPilgrim[];
  faqs: StarterSample['faq'];
  events: StarterSample['events'];
  serviceLinks: ServiceLinksConfig;
  thaliOfferId: string;
  thaliVendorId: string;
}

const VENDOR_PLACEMENTS = [
  {
    sourceId: 'vendor_nashik_road_0003',
    displayName: 'Annapurna Ghat Kitchen (Fictional)',
    hours: '06:00 – 21:30',
    x: 35,
    z: 10,
    rotY: -Math.PI * 0.55,
    awningColor: 0xd97706, // Saffron
    greeting: 'Namaskar! Check Kumbh Bazaar for today’s fresh fictional thali.',
  },
  {
    sourceId: 'vendor_nashik_road_0005',
    displayName: 'Godavari Puja Samagri (Fictional)',
    hours: '05:30 – 20:00',
    x: -24,
    z: 6,
    rotY: Math.PI * 0.25,
    awningColor: 0xb91c1c, // Kumkum red
    greeting: 'Flowers, diyas and incense — all simulated items for your virtual yatra.',
  },
  {
    sourceId: 'vendor_nashik_road_0010',
    displayName: 'Panchavati Chai Point (Fictional)',
    hours: '05:00 – 22:00',
    x: 5,
    z: 20,
    rotY: -Math.PI * 0.15,
    awningColor: 0x0f766e, // Teal
    greeting: 'Hot masala chai & buttermilk — virtual INR only!',
  },
  {
    sourceId: 'vendor_nashik_road_0008',
    displayName: 'Trimbak Craft Corner (Fictional)',
    hours: '09:00 – 20:00',
    x: 24,
    z: 22,
    rotY: -Math.PI * 0.78,
    awningColor: 0x7c3aed, // Festive purple
    greeting: 'Handmade simulated souvenirs and woven baskets.',
  },
];

const FACILITY_PLACEMENTS = [
  {
    sourceId: 'facility_nashik_road_0001',
    displayName: 'Drinking Water Kiosk (Fictional)',
    x: -62,
    z: 10,
    note: 'Simulated refill station near Ramkund steps. Not real-world availability.',
  },
  {
    sourceId: 'facility_nashik_road_0002',
    displayName: 'Shaded Rest Area (Fictional)',
    x: -40,
    z: 22,
    note: 'Simulated seating & shade apron on the Panchavati plaza.',
  },
  {
    sourceId: 'facility_nashik_road_0003',
    displayName: 'Public Sanitation Block (Fictional)',
    x: -48,
    z: 50,
    note: 'Simulated facility state only; never use for real emergency routing.',
  },
  {
    sourceId: 'facility_nashik_road_0004',
    displayName: 'Pilgrim Info Desk (Fictional)',
    x: -33,
    z: 45,
    note: 'Ask the volunteer NPC for directions to Ramkund, water, or Bazaar.',
  },
  {
    sourceId: 'facility_nashik_road_0005',
    displayName: 'Accessibility Assist Point (Fictional)',
    x: 12,
    z: 34,
    note: 'Simulated accessibility guidance point in Panchavati square.',
  },
];

const HELPER_PLACEMENTS = [
  {
    sourceId: 'helper_nashik_road_0001',
    displayName: 'Seva Volunteer — Ramkund Desk',
    x: -35,
    z: 44,
    rotY: Math.PI * 0.9,
    tip: 'Ramkund Ghat is west of here. Open KumbhDoot (P) for live waypoints or check Kumbh Bazaar for the last Vegetarian Thali!',
  },
  {
    sourceId: 'helper_nashik_road_0002',
    displayName: 'Accessibility Helper — Bazaar Entry',
    x: 12,
    z: 32,
    rotY: -Math.PI * 0.4,
    tip: 'Flat stone lanes run from the plaza to Panchavati Bazaar. All data here is a fictional simulation.',
  },
];

const PILGRIM_MODELS = [
  'male_casual.glb',
  'female_dress.glb',
  'male_long_sleeve.glb',
  'female_casual.glb',
  'male_shirt.glb',
  'female_alternative.glb',
];

export const THALI_VENDOR_ID = 'vendor_nashik_road_0003';
export const THALI_OFFER_ID = 'sku_nashik_road_0011';

export async function loadDistrictSeed(): Promise<DistrictSeedBundle> {
  const [sampleRes, linksRes] = await Promise.all([
    fetch('./assets/data/starter_sample.json'),
    fetch('./assets/data/service-links.json'),
  ]);
  if (!sampleRes.ok) throw new Error(`Failed to load starter_sample.json (${sampleRes.status})`);
  if (!linksRes.ok) throw new Error(`Failed to load service-links.json (${linksRes.status})`);

  const sample = (await sampleRes.json()) as StarterSample;
  const serviceLinks = (await linksRes.json()) as ServiceLinksConfig;

  const vendors: SimVendor[] = VENDOR_PLACEMENTS.map((p) => {
    const src = sample.vendors.find((v) => v.id === p.sourceId);
    if (!src) throw new Error(`Missing vendor ${p.sourceId} in starter_sample.json`);
    return {
      id: src.id,
      displayName: p.displayName,
      category: src.category,
      language: src.language,
      hours: p.hours,
      open: src.initial_status === 'open',
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      awningColor: p.awningColor,
      greeting: p.greeting,
    };
  });

  const activeVendorIds = new Set(vendors.map((v) => v.id));
  const offers: SimOffer[] = sample.products_services
    .filter((item) => activeVendorIds.has(item.vendor_id))
    .map((item) => {
      // Phase 1 requirement: Seed Annapurna Ghat Kitchen with EXACTLY ONE fictional thali
      const isSingleThali = item.id === THALI_OFFER_ID;
      const qty = isSingleThali ? 1 : Math.min(item.initial_quantity, 12);
      return {
        id: item.id,
        vendorId: item.vendor_id,
        label: item.label,
        category: item.catalog_category,
        price: item.price_inr_virtual,
        quantity: qty,
        initialQuantity: qty,
      };
    });

  const facilities: SimFacility[] = FACILITY_PLACEMENTS.map((p) => {
    const src = sample.facilities.find((f) => f.id === p.sourceId);
    if (!src) throw new Error(`Missing facility ${p.sourceId} in starter_sample.json`);
    return {
      id: src.id,
      displayName: p.displayName,
      type: src.facility_type,
      status: src.initial_status,
      capacityUnits: src.capacity_units,
      x: p.x,
      z: p.z,
      note: p.note,
    };
  });

  const helpers: SimHelper[] = HELPER_PLACEMENTS.map((p) => {
    const src = sample.administration.find((h) => h.id === p.sourceId);
    if (!src) throw new Error(`Missing helper ${p.sourceId} in starter_sample.json`);
    return {
      id: src.id,
      displayName: p.displayName,
      role: src.role,
      facilityId: src.facility_id,
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      tip: p.tip,
    };
  });

  // Activate 8 lightweight pilgrim NPCs (budget-friendly for mobile/Android)
  const pilgrims: SimPilgrim[] = sample.pilgrims.slice(0, 8).map((src, i) => {
    const pt = PILGRIM_PATROL_POINTS[i % PILGRIM_PATROL_POINTS.length];
    return {
      id: src.id,
      displayName: `Pilgrim from ${src.origin_region}`,
      originRegion: src.origin_region,
      language: src.language,
      needs: src.needs,
      state: 'walking',
      homeX: pt.x + ((i % 3) - 1) * 2.5,
      homeZ: pt.z + (i % 2 === 0 ? 2 : -2),
      targetIndex: (i + 2) % PILGRIM_PATROL_POINTS.length,
      x: pt.x + ((i % 3) - 1) * 2.5,
      z: pt.z + (i % 2 === 0 ? 2 : -2),
      waitTimer: 0,
      model: PILGRIM_MODELS[i % PILGRIM_MODELS.length],
    };
  });

  // Rewrite FAQ answer templates to clearly name Panchavati / Ramkund simulation
  const faqs = sample.faq
    .filter((f) => facilities.some((fac) => fac.id === f.facility_id))
    .slice(0, 20)
    .map((f) => {
      const fac = facilities.find((x) => x.id === f.facility_id)!;
      return {
        ...f,
        answer_template: `In this fictional Panchavati/Ramkund simulation, use KumbhDoot to set a waypoint to ${fac.displayName}. Status is simulated (${fac.status}), not real-world availability.`,
      };
    });

  const events = sample.events.map((e) => ({
    ...e,
    label: 'Simulated Evening Aarti Story Circle (Fictional)',
  }));

  return {
    vendors,
    offers,
    facilities,
    helpers,
    pilgrims,
    faqs,
    events,
    serviceLinks,
    thaliOfferId: THALI_OFFER_ID,
    thaliVendorId: THALI_VENDOR_ID,
  };
}
