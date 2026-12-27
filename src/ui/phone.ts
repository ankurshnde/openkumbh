import type { SimulationStore } from '../sim/simulation';
import type { WaypointTarget } from '../types';

export type PhoneApp = 'doot' | 'bazaar' | 'orders' | 'links';

export class InGamePhone {
  readonly element: HTMLElement;
  private readonly store: SimulationStore;
  private readonly bodyEl: HTMLElement;
  private readonly tabBtns: NodeListOf<HTMLButtonElement>;
  private readonly confirmModal: HTMLElement;
  private readonly onOpenChange: (open: boolean) => void;
  private readonly onBell: () => void;

  private isOpen = false;
  private activeApp: PhoneApp = 'doot';
  private selectedVendorId: string | null = null;
  private dootMessages: Array<{ from: 'user' | 'doot'; text: string; target?: WaypointTarget }> = [
    {
      from: 'doot',
      text: 'Namaskar! I am KumbhDoot (offline fictional assistant). Ask where to find the last Vegetarian Thali, Ramkund Ghat, water, or Dwarka 2027 status.',
    },
  ];
  private pendingExternalUrl: string | null = null;

  constructor(store: SimulationStore, onOpenChange: (open: boolean) => void, onBell: () => void) {
    this.store = store;
    this.onOpenChange = onOpenChange;
    this.onBell = onBell;

    this.element = document.createElement('div');
    this.element.className = 'phone-backdrop hidden';
    this.element.innerHTML = `
      <div class="phone-device" role="dialog" aria-label="In-game Smartphone">
        <div class="phone-notch"></div>
        <div class="phone-status-bar">
          <span>07:15 AM</span>
          <span class="phone-sim-tag">SIMULATION</span>
          <span id="phone-wallet">₹250</span>
        </div>

        <div class="phone-header">
          <div class="phone-app-tabs">
            <button data-app="doot" class="active" type="button">🧭 Doot</button>
            <button data-app="bazaar" type="button">🛍 Bazaar</button>
            <button data-app="orders" type="button">📦 Orders</button>
            <button data-app="links" type="button">↗ Real</button>
          </div>
          <button class="phone-close" id="phone-close" type="button" aria-label="Close phone">✕</button>
        </div>

        <div class="phone-body" id="phone-body"></div>

        <div class="phone-confirm hidden" id="phone-confirm">
          <div class="phone-confirm-card">
            <h4>Leave Simulation?</h4>
            <p id="phone-confirm-text"></p>
            <div class="phone-confirm-actions">
              <button id="phone-confirm-cancel" type="button">Cancel</button>
              <button id="phone-confirm-ok" class="primary" type="button">Open External Site</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.bodyEl = this.element.querySelector('#phone-body')!;
    this.tabBtns = this.element.querySelectorAll('[data-app]');
    this.confirmModal = this.element.querySelector('#phone-confirm')!;

    this.element.addEventListener('click', (e) => {
      if (e.target === this.element) this.close();
    });
    this.element.querySelector('#phone-close')!.addEventListener('click', () => this.close());
    this.element.querySelector('#phone-confirm-cancel')!.addEventListener('click', () => {
      this.pendingExternalUrl = null;
      this.confirmModal.classList.add('hidden');
    });
    this.element.querySelector('#phone-confirm-ok')!.addEventListener('click', () => {
      if (this.pendingExternalUrl) {
        window.open(this.pendingExternalUrl, '_blank', 'noopener,noreferrer');
      }
      this.pendingExternalUrl = null;
      this.confirmModal.classList.add('hidden');
    });

    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeApp = btn.dataset.app as PhoneApp;
        if (this.activeApp === 'bazaar') this.selectedVendorId = null;
        this.render();
      });
    });

    this.store.subscribe(() => {
      if (this.isOpen) this.render();
    });
  }

  get openState(): boolean {
    return this.isOpen;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open(this.activeApp);
  }

  open(app: PhoneApp = 'doot', vendorId?: string): void {
    this.isOpen = true;
    this.activeApp = app;
    this.selectedVendorId = vendorId ?? null;
    this.element.classList.remove('hidden');
    this.onOpenChange(true);
    this.render();
  }

  close(): void {
    this.isOpen = false;
    this.element.classList.add('hidden');
    this.confirmModal.classList.add('hidden');
    this.onOpenChange(false);
  }

  private render(): void {
    const walletSpan = this.element.querySelector('#phone-wallet')!;
    walletSpan.textContent = `₹${this.store.wallet} (v)`;

    const pendingCount = this.store.getAllPendingOrders().length;
    this.tabBtns.forEach((btn) => {
      const app = btn.dataset.app as PhoneApp;
      btn.classList.toggle('active', app === this.activeApp);
      if (app === 'orders') {
        btn.textContent = pendingCount > 0 ? `📦 (${pendingCount})` : '📦 Orders';
      }
    });

    if (this.activeApp === 'doot') this.renderDoot();
    else if (this.activeApp === 'bazaar') this.renderBazaar();
    else if (this.activeApp === 'orders') this.renderOrders();
    else this.renderLinks();
  }

  private renderDoot(): void {
    this.bodyEl.innerHTML = `
      <div class="doot-quick">
        <button data-q="Where can I get a thali?" type="button">🍛 Thali</button>
        <button data-q="Directions to Ramkund Ghat" type="button">🛕 Ramkund</button>
        <button data-q="Where is drinking water?" type="button">💧 Water</button>
        <button data-q="Dwarka 2027 status" type="button">🚧 2027 Note</button>
      </div>
      <div class="doot-chat" id="doot-chat"></div>
      <form class="doot-form" id="doot-form">
        <input id="doot-input" type="text" placeholder="Ask KumbhDoot (offline)..." autocomplete="off" />
        <button type="submit">Ask</button>
      </form>
      <div class="phone-section">
        <h5>Nearby Simulated Facilities</h5>
        <div class="mini-list" id="doot-facilities"></div>
      </div>
      <div class="phone-section">
        <h5>Simulated Schedule</h5>
        <div class="event-card">${this.store.events[0]?.label ?? 'No scheduled events'} • Fictional</div>
      </div>
    `;

    const chatEl = this.bodyEl.querySelector('#doot-chat')!;
    this.dootMessages.forEach((m) => {
      const bubble = document.createElement('div');
      bubble.className = `chat-bubble ${m.from}`;
      const p = document.createElement('p');
      p.textContent = m.text;
      bubble.appendChild(p);
      if (m.target) {
        const actions = document.createElement('div');
        actions.className = 'bubble-actions';
        const navBtn = document.createElement('button');
        navBtn.type = 'button';
        navBtn.textContent = `Set Waypoint: ${m.target.label}`;
        navBtn.addEventListener('click', () => {
          this.store.setWaypoint(m.target!);
          this.close();
        });
        actions.appendChild(navBtn);
        if (m.target.kind === 'vendor') {
          const shopBtn = document.createElement('button');
          shopBtn.type = 'button';
          shopBtn.className = 'secondary';
          shopBtn.textContent = 'Open in Bazaar';
          shopBtn.addEventListener('click', () => {
            this.activeApp = 'bazaar';
            this.selectedVendorId = m.target!.id;
            this.render();
          });
          actions.appendChild(shopBtn);
        }
        bubble.appendChild(actions);
      }
      chatEl.appendChild(bubble);
    });
    chatEl.scrollTop = chatEl.scrollHeight;

    const sendQuery = (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      this.dootMessages.push({ from: 'user', text: trimmed });
      const res = this.store.askDoot(trimmed);
      this.dootMessages.push({ from: 'doot', text: res.reply, target: res.suggestedTarget });
      this.renderDoot();
    };

    this.bodyEl.querySelectorAll('[data-q]').forEach((btn) => {
      btn.addEventListener('click', () => sendQuery((btn as HTMLButtonElement).dataset.q!));
    });

    const form = this.bodyEl.querySelector('#doot-form') as HTMLFormElement;
    const input = this.bodyEl.querySelector('#doot-input') as HTMLInputElement;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      sendQuery(input.value);
    });

    const facEl = this.bodyEl.querySelector('#doot-facilities')!;
    for (const f of this.store.facilities) {
      const row = document.createElement('div');
      row.className = 'mini-row';
      row.innerHTML = `
        <div>
          <strong>${f.displayName.replace(' (Fictional)', '')}</strong>
          <span>${f.status} • fictional</span>
        </div>
        <button type="button">Route</button>
      `;
      row.querySelector('button')!.addEventListener('click', () => {
        this.store.setWaypoint({
          id: f.id,
          label: f.displayName,
          subtitle: `Status: ${f.status}`,
          kind: 'facility',
          x: f.x,
          z: f.z,
        });
        this.close();
      });
      facEl.appendChild(row);
    }
  }

  private renderBazaar(): void {
    const notice = `<div class="bazaar-banner">Virtual INR only — stock syncs live with the 3D stalls.</div>`;
    if (this.selectedVendorId) {
      const vendor = this.store.getVendor(this.selectedVendorId);
      if (vendor) {
        const offers = this.store.getOffersForVendor(vendor.id);
        this.bodyEl.innerHTML = `
          ${notice}
          <button class="back-btn" id="bazaar-back" type="button">← All Vendors</button>
          <div class="vendor-head">
            <h4>${vendor.displayName}</h4>
            <p>${vendor.hours} • ${vendor.language} • ${vendor.open ? 'Open' : 'Closed'}</p>
            <button class="route-btn" id="vendor-route" type="button">🧭 Guide Me to Stall</button>
          </div>
          <div class="offer-list" id="offer-list"></div>
        `;
        this.bodyEl.querySelector('#bazaar-back')!.addEventListener('click', () => {
          this.selectedVendorId = null;
          this.render();
        });
        this.bodyEl.querySelector('#vendor-route')!.addEventListener('click', () => {
          this.store.setWaypoint({
            id: vendor.id,
            label: vendor.displayName,
            subtitle: vendor.hours,
            kind: 'vendor',
            x: vendor.x,
            z: vendor.z,
          });
          this.close();
        });

        const list = this.bodyEl.querySelector('#offer-list')!;
        for (const o of offers) {
          const soldOut = o.quantity <= 0;
          const card = document.createElement('div');
          card.className = `offer-card ${soldOut ? 'sold-out' : ''}`;
          card.innerHTML = `
            <div>
              <strong>${o.label}</strong>
              <span class="offer-meta">₹${o.price} virtual • ${soldOut ? 'SOLD OUT (0 left)' : `${o.quantity} in stock`}</span>
            </div>
            <button type="button" ${soldOut ? 'disabled' : ''}>${soldOut ? 'Sold Out' : 'Buy'}</button>
          `;
          if (!soldOut) {
            card.querySelector('button')!.addEventListener('click', () => {
              const res = this.store.placeOrder(o.id);
              if (res.ok) this.onBell();
              else this.store.notifyToast(res.message, 'warn');
              this.render();
            });
          }
          list.appendChild(card);
        }
        return;
      }
    }

    this.bodyEl.innerHTML = `${notice}<div class="vendor-list" id="vendor-list"></div>`;
    const list = this.bodyEl.querySelector('#vendor-list')!;
    for (const v of this.store.vendors) {
      const offers = this.store.getOffersForVendor(v.id);
      const thali = v.id === this.store.thaliVendorId ? this.store.getOffer(this.store.thaliOfferId) : null;
      const highlight = thali
        ? thali.quantity === 0
          ? 'Thali: SOLD OUT'
          : `Vegetarian Thali: ${thali.quantity} left (₹${thali.price})`
        : `${offers.length} simulated items`;
      const card = document.createElement('div');
      card.className = 'vendor-card';
      card.innerHTML = `
        <div>
          <strong>${v.displayName}</strong>
          <span>${highlight}</span>
          <small>${v.hours} • ${v.open ? 'Open' : 'Closed'}</small>
        </div>
        <button type="button">Browse</button>
      `;
      card.querySelector('button')!.addEventListener('click', () => {
        this.selectedVendorId = v.id;
        this.render();
      });
      list.appendChild(card);
    }
  }

  private renderOrders(): void {
    this.bodyEl.innerHTML = `
      <div class="phone-section">
        <h5>Orders (${this.store.orders.length})</h5>
        <div id="orders-list"></div>
      </div>
      <div class="phone-section">
        <h5>Collected Satchel (${this.store.inventory.length})</h5>
        <div id="satchel-list"></div>
      </div>
    `;

    const ordersEl = this.bodyEl.querySelector('#orders-list')!;
    if (this.store.orders.length === 0) {
      ordersEl.innerHTML = `<p class="muted">No orders yet. Buy an item in Kumbh Bazaar and walk to the stall to collect it!</p>`;
    } else {
      for (const ord of this.store.orders) {
        const card = document.createElement('div');
        card.className = `order-card status-${ord.status}`;
        card.innerHTML = `
          <div class="order-top">
            <strong>${ord.itemLabel}</strong>
            <span class="badge">${ord.status.toUpperCase()}</span>
          </div>
          <small>${ord.orderId} • ${ord.vendorName} • ₹${ord.price} virtual</small>
          <div class="order-actions"></div>
        `;
        const acts = card.querySelector('.order-actions')!;
        if (ord.status === 'reserved') {
          const goBtn = document.createElement('button');
          goBtn.type = 'button';
          goBtn.textContent = '🧭 Walk to Pickup';
          goBtn.addEventListener('click', () => {
            const v = this.store.getVendor(ord.vendorId);
            if (v) {
              this.store.setWaypoint({
                id: v.id,
                label: `Collect: ${ord.itemLabel}`,
                subtitle: `${v.displayName} • ${ord.orderId}`,
                kind: 'vendor',
                x: v.x,
                z: v.z,
              });
              this.close();
            }
          });
          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'secondary';
          cancelBtn.textContent = 'Cancel & Refund';
          cancelBtn.addEventListener('click', () => {
            this.store.cancelOrder(ord.orderId);
            this.render();
          });
          acts.append(goBtn, cancelBtn);
        } else if (ord.status === 'collected') {
          // Allow verifying duplicate collection rejection cleanly from UI
          const dupBtn = document.createElement('button');
          dupBtn.type = 'button';
          dupBtn.className = 'secondary';
          dupBtn.textContent = 'Re-check Receipt';
          dupBtn.addEventListener('click', () => {
            const res = this.store.collectOrder(ord.orderId);
            this.store.notifyToast(res.message, res.ok ? 'success' : 'warn');
          });
          acts.append(dupBtn);
        }
        ordersEl.appendChild(card);
      }
    }

    const satchelEl = this.bodyEl.querySelector('#satchel-list')!;
    if (this.store.inventory.length === 0) {
      satchelEl.innerHTML = `<p class="muted">Your satchel is empty.</p>`;
    } else {
      for (const item of this.store.inventory) {
        const row = document.createElement('div');
        row.className = 'mini-row';
        row.innerHTML = `<div><strong>${item.label}</strong><span>Collected from ${item.vendorName} (${item.orderId})</span></div>`;
        satchelEl.appendChild(row);
      }
    }
  }

  private renderLinks(): void {
    this.bodyEl.innerHTML = `
      <div class="bazaar-banner">Verified public reference websites only. No live APIs, accounts, or payments exist in this build.</div>
      <div class="vendor-list" id="links-list"></div>
    `;
    const list = this.bodyEl.querySelector('#links-list')!;
    for (const app of this.store.serviceLinks.apps) {
      const card = document.createElement('div');
      card.className = 'vendor-card';
      card.innerHTML = `
        <div>
          <strong>${app.label}</strong>
          <span>${app.status}</span>
          <small>${app.external_url}</small>
        </div>
        <button type="button">Open</button>
      `;
      card.querySelector('button')!.addEventListener('click', () => {
        this.promptExternal(app.external_url, `${app.label} — ${app.external_url}`);
      });
      list.appendChild(card);
    }

    const officialUrl = 'https://simhasthamahakumbh.maharashtra.gov.in/';
    const ntkma = document.createElement('div');
    ntkma.className = 'vendor-card';
    ntkma.innerHTML = `
      <div>
        <strong>Official NTKMA Kumbh Portal</strong>
        <span>Real-world public information reference (not affiliated)</span>
        <small>${officialUrl}</small>
      </div>
      <button type="button">Open</button>
    `;
    ntkma.querySelector('button')!.addEventListener('click', () => {
      this.promptExternal(officialUrl, officialUrl);
    });
    list.appendChild(ntkma);
  }

  private promptExternal(url: string, label: string): void {
    this.pendingExternalUrl = url;
    this.element.querySelector('#phone-confirm-text')!.textContent =
      `You are about to open an external website in a new tab: ${label}. Open Kumbh is an independent simulation.`;
    this.confirmModal.classList.remove('hidden');
  }
}
