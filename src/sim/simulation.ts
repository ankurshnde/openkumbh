import {
  DISTRICT_LANDMARKS,
  INITIAL_WALLET_INR,
  PLAYER_SPAWN,
  PLANNED_2027_MARKERS,
  THALI_OFFER_ID,
  THALI_VENDOR_ID,
  type DistrictSeedBundle,
} from './seedData';
import type {
  InventoryItem,
  SaveStateV1,
  ScenarioId,
  SimFacility,
  SimHelper,
  SimOffer,
  SimOrder,
  SimPilgrim,
  SimVendor,
  WaypointTarget,
} from '../types';

const SAVE_KEY = 'openkumbh.phase1.save.v1';

export interface SimResult {
  ok: boolean;
  message: string;
  order?: SimOrder;
}

type Listener = () => void;

/**
 * Deterministic shared-state simulation store.
 * Single source of truth for NPCs, KumbhDoot, Kumbh Bazaar, HUD, and world props.
 */
export class SimulationStore {
  readonly vendors: SimVendor[];
  readonly helpers: SimHelper[];
  readonly facilities: SimFacility[];
  readonly pilgrims: SimPilgrim[];
  readonly faqs: DistrictSeedBundle['faqs'];
  readonly events: DistrictSeedBundle['events'];
  readonly serviceLinks: DistrictSeedBundle['serviceLinks'];
  readonly landmarks = DISTRICT_LANDMARKS;
  readonly plannedMarkers = PLANNED_2027_MARKERS;
  readonly thaliOfferId = THALI_OFFER_ID;
  readonly thaliVendorId = THALI_VENDOR_ID;

  offers: SimOffer[];
  wallet: number = INITIAL_WALLET_INR;
  scenario: ScenarioId = 'festival_simulation';
  orders: SimOrder[] = [];
  inventory: InventoryItem[] = [];
  waypoint: WaypointTarget | null = null;
  visitedLandmarks: Set<string> = new Set();
  elapsedSec = 0;

  private orderSeq = 1;
  private listeners = new Set<Listener>();
  private readonly initialOfferStock: Record<string, number> = {};
  private onToast?: (msg: string, tone?: 'info' | 'success' | 'warn') => void;

  constructor(seed: DistrictSeedBundle) {
    this.vendors = seed.vendors.map((v) => ({ ...v }));
    this.offers = seed.offers.map((o) => ({ ...o }));
    this.facilities = seed.facilities.map((f) => ({ ...f }));
    this.helpers = seed.helpers.map((h) => ({ ...h }));
    this.pilgrims = seed.pilgrims.map((p) => ({ ...p }));
    this.faqs = seed.faqs;
    this.events = seed.events;
    this.serviceLinks = seed.serviceLinks;

    for (const o of this.offers) {
      this.initialOfferStock[o.id] = o.initialQuantity;
    }
  }

  setToastHandler(fn: (msg: string, tone?: 'info' | 'success' | 'warn') => void): void {
    this.onToast = fn;
  }

  notifyToast(msg: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    this.onToast?.(msg, tone);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    for (const fn of this.listeners) fn();
  }

  getVendor(id: string): SimVendor | undefined {
    return this.vendors.find((v) => v.id === id);
  }

  getOffer(id: string): SimOffer | undefined {
    return this.offers.find((o) => o.id === id);
  }

  getOffersForVendor(vendorId: string): SimOffer[] {
    return this.offers.filter((o) => o.vendorId === vendorId);
  }

  getPendingOrdersForVendor(vendorId: string): SimOrder[] {
    return this.orders.filter((o) => o.vendorId === vendorId && o.status === 'reserved');
  }

  getAllPendingOrders(): SimOrder[] {
    return this.orders.filter((o) => o.status === 'reserved');
  }

  setScenario(scenario: ScenarioId): void {
    this.scenario = scenario;
    this.emit();
    const label =
      scenario === 'existing'
        ? 'Existing City Snapshot'
        : scenario === 'planned_2027'
          ? '2027 Projected (Illustrative)'
          : 'Festival Simulation (Fictional)';
    this.notifyToast(`Scenario: ${label}`, 'info');
  }

  setWaypoint(target: WaypointTarget | null): void {
    this.waypoint = target;
    this.emit();
    if (target) {
      this.notifyToast(`Directions set: ${target.label}`, 'info');
    }
  }

  markLandmarkVisited(id: string, label: string): void {
    if (this.visitedLandmarks.has(id)) return;
    this.visitedLandmarks.add(id);
    this.emit();
    this.notifyToast(`Discovered: ${label}`, 'success');
  }

  /**
   * Atomic simulated purchase:
   * checks vendor status, stock, and virtual wallet, then decrements both and creates
   * a 'reserved' order to collect at the physical stall.
   */
  placeOrder(offerId: string): SimResult {
    const offer = this.getOffer(offerId);
    if (!offer) return { ok: false, message: 'Offer not found.' };
    const vendor = this.getVendor(offer.vendorId);
    if (!vendor) return { ok: false, message: 'Vendor not found.' };
    if (!vendor.open) return { ok: false, message: `${vendor.displayName} is currently closed.` };
    if (offer.quantity <= 0) {
      return { ok: false, message: `${offer.label} is sold out!` };
    }
    if (this.wallet < offer.price) {
      return {
        ok: false,
        message: `Need ₹${offer.price} virtual INR (you have ₹${this.wallet}).`,
      };
    }

    // Atomic state update
    offer.quantity -= 1;
    this.wallet -= offer.price;
    const orderId = `OK-${String(this.orderSeq++).padStart(4, '0')}`;
    const order: SimOrder = {
      orderId,
      vendorId: vendor.id,
      offerId: offer.id,
      itemLabel: offer.label,
      vendorName: vendor.displayName,
      price: offer.price,
      status: 'reserved',
      createdAtSec: Math.round(this.elapsedSec),
    };
    this.orders.unshift(order);

    // Point the player straight to the pickup stall
    this.waypoint = {
      id: vendor.id,
      label: `Collect: ${offer.label}`,
      subtitle: `${vendor.displayName} • Order ${orderId}`,
      kind: 'vendor',
      x: vendor.x,
      z: vendor.z,
    };

    this.emit();
    this.notifyToast(`Ordered ${offer.label} (${orderId}). Walk to ${vendor.displayName} to collect!`, 'success');
    return {
      ok: true,
      message: `Reserved ${offer.label} for ₹${offer.price} virtual INR. Walk to the stall to collect.`,
      order,
    };
  }

  /**
   * Collect a reserved order at the physical stall.
   * Rejects duplicate or invalid collection attempts deterministically.
   */
  collectOrder(orderId: string): SimResult {
    const order = this.orders.find((o) => o.orderId === orderId);
    if (!order) return { ok: false, message: `Order ${orderId} not found.` };
    if (order.status === 'collected') {
      return { ok: false, message: `Order ${orderId} was already collected. Duplicate collection rejected.` };
    }
    if (order.status === 'cancelled') {
      return { ok: false, message: `Order ${orderId} was cancelled and cannot be collected.` };
    }

    order.status = 'collected';
    order.collectedAtSec = Math.round(this.elapsedSec);
    this.inventory.unshift({
      offerId: order.offerId,
      orderId: order.orderId,
      label: order.itemLabel,
      vendorName: order.vendorName,
      collectedAtSec: order.collectedAtSec,
    });

    if (this.waypoint?.id === order.vendorId && this.waypoint.label.startsWith('Collect:')) {
      this.waypoint = null;
    }

    this.emit();
    this.notifyToast(`Collected ${order.itemLabel}! Added to your satchel.`, 'success');
    return { ok: true, message: `Collected ${order.itemLabel} (${orderId}).`, order };
  }

  /**
   * Cancel a reserved order and refund virtual INR + restore stock atomically.
   */
  cancelOrder(orderId: string): SimResult {
    const order = this.orders.find((o) => o.orderId === orderId);
    if (!order) return { ok: false, message: `Order ${orderId} not found.` };
    if (order.status !== 'reserved') {
      return { ok: false, message: `Cannot cancel ${orderId} (${order.status}).` };
    }
    const offer = this.getOffer(order.offerId);
    if (offer) offer.quantity += 1;
    this.wallet += order.price;
    order.status = 'cancelled';
    this.emit();
    this.notifyToast(`Cancelled ${order.itemLabel} — refunded ₹${order.price} virtual INR.`, 'warn');
    return { ok: true, message: `Refunded ₹${order.price} virtual INR.`, order };
  }

  /**
   * Deterministic KumbhDoot assistant (rule-based, zero LLM API calls).
   */
  askDoot(query: string): { reply: string; suggestedTarget?: WaypointTarget } {
    const q = query.trim().toLowerCase();
    if (!q) {
      return {
        reply: 'Ask for "thali", "food", "ramkund", "water", "toilet", "info", "bazaar", or "dwarka"!',
      };
    }

    if (q.includes('thali') || q.includes('food') || q.includes('eat') || q.includes('meal') || q.includes('lunch')) {
      const thali = this.getOffer(this.thaliOfferId);
      const vendor = this.getVendor(this.thaliVendorId);
      if (thali && vendor) {
        const stockText =
          thali.quantity > 0
            ? `IN STOCK (${thali.quantity} left at ₹${thali.price} virtual INR). Open Kumbh Bazaar to order before it sells out!`
            : `SOLD OUT (0 left). Stock updates live across the stall and Kumbh Bazaar.`;
        const target: WaypointTarget = {
          id: vendor.id,
          label: vendor.displayName,
          subtitle: thali.quantity > 0 ? `${thali.label} • ${thali.quantity} left` : `${thali.label} • SOLD OUT`,
          kind: 'vendor',
          x: vendor.x,
          z: vendor.z,
        };
        return {
          reply: `${vendor.displayName} is east of the plaza toward Panchavati Bazaar. ${thali.label}: ${stockText}`,
          suggestedTarget: target,
        };
      }
    }

    if (q.includes('ramkund') || q.includes('ghat') || q.includes('river') || q.includes('godavari') || q.includes('bath')) {
      const lm = this.landmarks.find((l) => l.id === 'lm_ramkund')!;
      return {
        reply: 'Ramkund Ghat lies just west of the starting plaza along the Godavari riverfront. Follow the golden beacon arrow on the ground!',
        suggestedTarget: lm,
      };
    }

    if (q.includes('bazaar') || q.includes('market') || q.includes('shop') || q.includes('puja') || q.includes('chai')) {
      const targetId = q.includes('puja')
        ? 'vendor_nashik_road_0005'
        : q.includes('chai')
          ? 'vendor_nashik_road_0010'
          : 'vendor_nashik_road_0003';
      const v = this.getVendor(targetId);
      if (v) {
        return {
          reply: `${v.displayName} is open (${v.hours}, fictional). Check live stock and place simulated orders inside Kumbh Bazaar.`,
          suggestedTarget: {
            id: v.id,
            label: v.displayName,
            subtitle: v.hours,
            kind: 'vendor',
            x: v.x,
            z: v.z,
          },
        };
      }
    }

    if (q.includes('water') || q.includes('drink')) {
      const fac = this.facilities.find((f) => f.type === 'water');
      if (fac) {
        return {
          reply: `${fac.displayName} is simulated as "${fac.status}" near Ramkund Ghat. (Fictional data — not real-world availability.)`,
          suggestedTarget: {
            id: fac.id,
            label: fac.displayName,
            subtitle: `Status: ${fac.status}`,
            kind: 'facility',
            x: fac.x,
            z: fac.z,
          },
        };
      }
    }

    if (q.includes('toilet') || q.includes('sanitation') || q.includes('washroom')) {
      const fac = this.facilities.find((f) => f.type === 'toilet');
      if (fac) {
        return {
          reply: `${fac.displayName} is south-west of the plaza (status: ${fac.status}, fictional simulation only).`,
          suggestedTarget: {
            id: fac.id,
            label: fac.displayName,
            subtitle: `Status: ${fac.status}`,
            kind: 'facility',
            x: fac.x,
            z: fac.z,
          },
        };
      }
    }

    if (q.includes('help') || q.includes('info') || q.includes('desk') || q.includes('lost') || q.includes('access')) {
      const fac = this.facilities.find((f) => f.type === (q.includes('access') ? 'accessibility' : 'information'));
      if (fac) {
        return {
          reply: `${fac.displayName} is manned by a simulated Seva volunteer NPC. Walk up and press E (or tap Interact).`,
          suggestedTarget: {
            id: fac.id,
            label: fac.displayName,
            subtitle: `Status: ${fac.status}`,
            kind: 'facility',
            x: fac.x,
            z: fac.z,
          },
        };
      }
    }

    if (q.includes('dwarka') || q.includes('u-turn') || q.includes('2027') || q.includes('plan')) {
      const m = this.plannedMarkers.find((p) => p.id === 'plan_dwarka_interchange')!;
      return {
        reply: 'Reference note: Dwarka Circle interchange (south of Panchavati) was reported ~80% complete as of 26 Nov 2026 (unverified targets Jan/Feb 2027). Phase II U-turns are planned after Kumbh. Switch to "2027 Projected" to inspect illustrative markers.',
        suggestedTarget: {
          id: m.id,
          label: m.title,
          subtitle: m.statusLabel,
          kind: 'planned',
          x: m.x,
          z: m.z,
        },
      };
    }

    return {
      reply: 'I am KumbhDoot (offline fictional assistant). Try asking for "thali", "ramkund", "water", "sanitation", "chai", "puja", "info desk", or "dwarka 2027".',
    };
  }

  save(playerPos: { x: number; z: number; yaw: number }): void {
    try {
      const stock: Record<string, number> = {};
      for (const o of this.offers) stock[o.id] = o.quantity;
      const data: SaveStateV1 = {
        version: 1,
        wallet: this.wallet,
        scenario: this.scenario,
        orderSeq: this.orderSeq,
        offersStock: stock,
        orders: this.orders,
        inventory: this.inventory,
        waypoint: this.waypoint,
        playerPos,
        elapsedSec: Math.round(this.elapsedSec),
        visitedLandmarks: Array.from(this.visitedLandmarks),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }

  loadSave(): { x: number; z: number; yaw: number } | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as Partial<SaveStateV1>;
      if (data.version !== 1) return null;

      if (typeof data.wallet === 'number') this.wallet = data.wallet;
      if (data.scenario === 'existing' || data.scenario === 'planned_2027' || data.scenario === 'festival_simulation') {
        this.scenario = data.scenario;
      }
      if (typeof data.orderSeq === 'number') this.orderSeq = Math.max(1, data.orderSeq);
      if (data.offersStock && typeof data.offersStock === 'object') {
        for (const o of this.offers) {
          const savedQty = data.offersStock[o.id];
          if (typeof savedQty === 'number' && savedQty >= 0) {
            o.quantity = Math.min(savedQty, this.initialOfferStock[o.id]);
          }
        }
      }
      if (Array.isArray(data.orders)) this.orders = data.orders;
      if (Array.isArray(data.inventory)) this.inventory = data.inventory;
      if (data.waypoint !== undefined) this.waypoint = data.waypoint ?? null;
      if (typeof data.elapsedSec === 'number') this.elapsedSec = data.elapsedSec;
      if (Array.isArray(data.visitedLandmarks)) {
        this.visitedLandmarks = new Set(data.visitedLandmarks);
      }
      this.emit();
      return data.playerPos ?? null;
    } catch {
      return null;
    }
  }

  reset(): { x: number; z: number; yaw: number } {
    this.wallet = INITIAL_WALLET_INR;
    this.scenario = 'festival_simulation';
    this.orderSeq = 1;
    this.orders = [];
    this.inventory = [];
    this.waypoint = null;
    this.visitedLandmarks.clear();
    this.elapsedSec = 0;
    for (const o of this.offers) {
      o.quantity = this.initialOfferStock[o.id];
    }
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // Ignore
    }
    this.emit();
    this.notifyToast('Simulation reset to initial deterministic state (1 thali in stock).', 'info');
    return { ...PLAYER_SPAWN };
  }
}
