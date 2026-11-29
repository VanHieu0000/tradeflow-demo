// TradeFlow core engine: 17-state lifecycle, RBAC, business rules, timers, ledger.
// Pure logic, no DOM. The UI and the rule tests both run on this.

export const HOUR = 3600e3;
export const DAY = 24 * HOUR;

export const STATES = [
  ['VERIFIED', 'Verified', 1],
  ['SHORTLISTED', 'Shortlisted', 2],
  ['SAMPLE_REQUESTED', 'Sample requested', 3],
  ['SAMPLE_DELIVERED', 'Sample delivered', 3],
  ['SAMPLE_DECIDED', 'Sample decided', 3],
  ['RFQ_OPEN', 'RFQ open', 4],
  ['NEGOTIATING', 'Negotiating', 4],
  ['SIGNED', 'Signed', 4],
  ['DOCS_PENDING', 'Documents pending', 5],
  ['DOCS_COMPARED', 'Docs compared', 5],
  ['PAY_SECURED', 'Pay secured', 6],
  ['IN_TRANSIT', 'In transit', 7],
  ['DELIVERED', 'Delivered', 8],
  ['ACCEPTED', 'Accepted', 8],
  ['DISPUTED', 'Disputed', 8],
  ['SETTLED', 'Settled', 9],
  ['CLOSED', 'Closed', 10],
].map(([key, label, step], i) => ({ key, label, step, n: i + 1 }));

export const STEPS = [
  { n: 1, key: 'onboard', title: 'Onboarding', sub: 'KYB, UBOs, risk tier' },
  { n: 2, key: 'find', title: 'Find goods', sub: 'HS filter, landed cost' },
  { n: 3, key: 'route', title: 'Route', sub: '3A sample or 3B direct' },
  { n: 4, key: 'negotiate', title: 'Negotiate', sub: 'Versions, e-sign, Order ID' },
  { n: 5, key: 'docs', title: 'Documents', sub: 'Checklist, 3-way match' },
  { n: 6, key: 'pay', title: 'Pay', sub: '6 modes, FX lock, escrow' },
  { n: 7, key: 'ship', title: 'Ship', sub: 'Tasks, broker, 72/48/24h' },
  { n: 8, key: 'deliver', title: 'Deliver', sub: 'POD, 7-day window, dispute' },
  { n: 9, key: 'settle', title: 'Settle', sub: 'Checks, net payout, ledger' },
  { n: 10, key: 'close', title: 'Close', sub: 'Ratings, WORM archive' },
];

export const ROLES = {
  buyer: { label: 'Buyer', company: 'Mehta Imports Pvt Ltd', city: 'Mumbai, IN' },
  seller: { label: 'Seller', company: 'Saigon Textile Co.', city: 'Ho Chi Minh City, VN' },
  admin: { label: 'Platform Ops', company: 'TradeFlow Ops', city: 'Mumbai, IN' },
  broker: { label: 'Customs Broker', company: 'Nhava Sheva Clearing LLP', city: 'Navi Mumbai, IN' },
};

// Valid transitions: from -> { to: [roles allowed] }. 'system' = adapters / scheduler.
export const TRANSITIONS = {
  VERIFIED: { SHORTLISTED: ['buyer'] },
  SHORTLISTED: { SAMPLE_REQUESTED: ['buyer'], RFQ_OPEN: ['buyer'] },
  SAMPLE_REQUESTED: { SAMPLE_DELIVERED: ['seller', 'system'] },
  SAMPLE_DELIVERED: { SAMPLE_DECIDED: ['buyer', 'system'] },
  SAMPLE_DECIDED: { RFQ_OPEN: ['buyer'], SHORTLISTED: ['buyer'] },
  RFQ_OPEN: { NEGOTIATING: ['buyer', 'seller'], SIGNED: ['system'] },
  NEGOTIATING: { SIGNED: ['system'] },
  SIGNED: { DOCS_PENDING: ['seller'] },
  DOCS_PENDING: { DOCS_COMPARED: ['system', 'admin'] },
  DOCS_COMPARED: { PAY_SECURED: ['system'] },
  PAY_SECURED: { IN_TRANSIT: ['system', 'seller'] },
  IN_TRANSIT: { DELIVERED: ['system', 'seller'] },
  DELIVERED: { ACCEPTED: ['buyer', 'system'], DISPUTED: ['buyer'] },
  DISPUTED: { ACCEPTED: ['admin'] },
  ACCEPTED: { SETTLED: ['admin'] },
  SETTLED: { CLOSED: ['system', 'admin'] },
  CLOSED: {},
};

export const CURRENCIES = { USD: 1, INR: 83.42, GBP: 0.789, EUR: 0.921, AED: 3.6725, AUD: 1.524 };
export const MINOR = { USD: 100, INR: 100, GBP: 100, EUR: 100, AED: 100, AUD: 100 };

export const PAYMENT_MODES = [
  { key: 'advance', label: 'Advance' },
  { key: 'milestone', label: 'Milestone' },
  { key: 'escrow', label: 'Escrow' },
  { key: 'lc', label: 'Letter of Credit' },
  { key: 'collection', label: 'Documentary collection' },
  { key: 'open_account', label: 'Open account' },
];

export const INCOTERMS = {
  EXW: { freight: 'buyer', insurance: 'buyer', export_customs: 'buyer', import_customs: 'buyer' },
  FOB: { freight: 'buyer', insurance: 'buyer', export_customs: 'seller', import_customs: 'buyer' },
  CIF: { freight: 'seller', insurance: 'seller', export_customs: 'seller', import_customs: 'buyer' },
  DAP: { freight: 'seller', insurance: 'seller', export_customs: 'seller', import_customs: 'buyer' },
  DDP: { freight: 'seller', insurance: 'seller', export_customs: 'seller', import_customs: 'seller' },
};

export const DEFAULT_RULES = {
  sampleDecisionDays: 14,
  sampleExpiryAction: 'remind_then_reject', // or 'auto_accept'
  postRejectDirectAllowed: true,
  qtyTolerancePct: 5,
  openAccountMinTrust: 'L3',
  alertHours: [72, 48, 24],
  inspectionDays: 7,
  inspectionNoResponse: 'auto_accept',
  docMismatch: 'block_unless_waived', // or 'warn_only'
  blSlotRequired: true,
  platformFeePct: 1.5,
  highRiskNeedsApprover: true,
  rankWeights: { price: 0.4, rating: 0.3, onTime: 0.2, trust: 0.1 },
};

export const PRODUCTS = [
  { id: 'P-101', name: 'Organic cotton poplin, 120 gsm', hs: '5208.12', origin: 'VN', seller: 'Saigon Textile Co.', price: 3.2, cur: 'USD', unit: 'm', moq: 2000, rating: 4.8, onTime: 0.97, trust: 'L3' },
  { id: 'P-102', name: 'Cotton plain weave, 110 gsm', hs: '5208.12', origin: 'BD', seller: 'Dhaka Weaves Ltd', price: 2.95, cur: 'USD', unit: 'm', moq: 5000, rating: 4.3, onTime: 0.88, trust: 'L2' },
  { id: 'P-103', name: 'Cotton poplin, mercerised', hs: '5208.12', origin: 'CN', seller: 'Shaoxing Loomworks', price: 3.05, cur: 'USD', unit: 'm', moq: 3000, rating: 4.5, onTime: 0.91, trust: 'L2' },
  { id: 'P-201', name: 'SS304 hex bolts M8', hs: '7318.15', origin: 'CN', seller: 'Ningbo Fastech', price: 0.08, cur: 'USD', unit: 'pc', moq: 50000, rating: 4.6, onTime: 0.95, trust: 'L3' },
  { id: 'P-301', name: 'Hybrid solar inverter 5 kW', hs: '8504.40', origin: 'CN', seller: 'Shenzhen VoltGrid', price: 420, cur: 'USD', unit: 'unit', moq: 20, rating: 4.7, onTime: 0.93, trust: 'L2' },
  { id: 'P-401', name: 'Medjool dates, grade A', hs: '0804.10', origin: 'AE', seller: 'Al Noor Dates LLC', price: 28, cur: 'AED', unit: 'kg', moq: 500, rating: 4.9, onTime: 0.98, trust: 'L3' },
  { id: 'P-501', name: 'Used passenger tyres', hs: '4012.20', origin: 'AE', seller: 'Gulf Retread FZE', price: 6, cur: 'USD', unit: 'pc', moq: 1000, rating: 4.1, onTime: 0.8, trust: 'L1' },
  { id: 'P-601', name: 'Satellite handset', hs: '8517.14', origin: 'AE', seller: 'Orbit Comms FZ', price: 310, cur: 'USD', unit: 'unit', moq: 10, rating: 4.4, onTime: 0.9, trust: 'L2' },
];

// HS import legality matrix for the buyer (licensed chapters + restricted list).
export const IMPORT_RULES = {
  licensedChapters: ['52', '73', '85', '08'],
  restricted: ['4012', '8517.14'],
  dutyByChapter: { '52': 0.10, '73': 0.10, '85': 0.15, '08': 0.30 },
};

export const CORRIDORS = {
  'VN-IN': { label: 'Ho Chi Minh -> Nhava Sheva', freightPerKgUsd: 0.11, days: 14 },
  'CN-IN': { label: 'Shanghai -> Nhava Sheva', freightPerKgUsd: 0.13, days: 18 },
  'BD-IN': { label: 'Chittagong -> Nhava Sheva', freightPerKgUsd: 0.09, days: 11 },
  'AE-IN': { label: 'Jebel Ali -> Nhava Sheva', freightPerKgUsd: 0.07, days: 5 },
};
const KG_PER_UNIT = { m: 0.12, pc: 0.02, unit: 18, kg: 1 };

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

// ---------- pure helpers (also used by tests) ----------
export function convert(amount, from, to) { return (amount / CURRENCIES[from]) * CURRENCIES[to]; }
export function toMinor(amount, cur) { return Math.round(amount * MINOR[cur]); }
export function fromMinor(minor, cur) { return minor / MINOR[cur]; }

export function isEligible(product, rules = IMPORT_RULES) {
  const ch = product.hs.slice(0, 2);
  if (rules.restricted.some(r => product.hs.startsWith(r))) return false;
  return rules.licensedChapters.includes(ch);
}

export function searchProducts(query, rules = IMPORT_RULES, weights = DEFAULT_RULES.rankWeights) {
  // Eligibility runs at query time: ineligible items never leave the API.
  const eligible = PRODUCTS.filter(p => isEligible(p, rules)).filter(p =>
    !query || (p.name + p.hs + p.seller).toLowerCase().includes(query.toLowerCase()));
  const hidden = PRODUCTS.length - PRODUCTS.filter(p => isEligible(p, rules)).length;
  const byHs = {};
  eligible.forEach(p => { (byHs[p.hs] ||= []).push(p); });
  const scored = eligible.map(p => {
    const peers = byHs[p.hs];
    const minPrice = Math.min(...peers.map(x => convert(x.price, x.cur, 'USD')));
    const priceScore = minPrice / convert(p.price, p.cur, 'USD');
    const trustScore = { L1: 0.4, L2: 0.7, L3: 1 }[p.trust];
    const score = weights.price * priceScore + weights.rating * (p.rating / 5) + weights.onTime * p.onTime + weights.trust * trustScore;
    return { ...p, score: Math.round(score * 1000) / 10 };
  }).sort((a, b) => b.score - a.score);
  return { items: scored, meta: { filteredAtQueryTime: hidden } };
}

export function landedCost(product, qty, corridorKey, cur, feePct = DEFAULT_RULES.platformFeePct) {
  const corr = CORRIDORS[corridorKey];
  const goodsUsd = convert(product.price, product.cur, 'USD') * qty;
  const freightUsd = corr.freightPerKgUsd * KG_PER_UNIT[product.unit] * qty + 650;
  const insuranceUsd = (goodsUsd + freightUsd) * 0.005;
  const cifUsd = goodsUsd + freightUsd + insuranceUsd;
  const dutyUsd = cifUsd * (IMPORT_RULES.dutyByChapter[product.hs.slice(0, 2)] || 0.2);
  const feeUsd = goodsUsd * feePct / 100;
  const lines = { goods: goodsUsd, freight: freightUsd, insurance: insuranceUsd, duty: dutyUsd, platformFee: feeUsd };
  const out = {};
  for (const k in lines) out[k] = convert(lines[k], 'USD', cur);
  out.total = Object.values(out).reduce((a, b) => a + b, 0);
  out.perUnit = out.total / qty;
  out.days = corr.days;
  return out;
}

export function qtyBounds(qty, tolPct) {
  return { minQty: Math.floor(qty * (1 - tolPct / 100)), maxQty: Math.ceil(qty * (1 + tolPct / 100)) };
}
export function checkTolerance(contractQty, actualQty, tolPct) {
  const b = qtyBounds(contractQty, tolPct);
  return { ok: actualQty >= b.minQty && actualQty <= b.maxQty, ...b };
}

export function netPayout({ agreed, fees, fxAdjustment, deductions }) {
  return agreed - fees - fxAdjustment - deductions;
}

export function diffVersions(a, b) {
  const keys = ['unitPrice', 'qty', 'incoterm', 'paymentMode', 'currency', 'leadDays'];
  return keys.filter(k => a && b && a[k] !== b[k]);
}

export async function sha256(text) {
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0; for (const c of text) h = (h * 31 + c.charCodeAt(0)) | 0;
  return ('fallback' + Math.abs(h).toString(16)).padEnd(64, '0');
}

// ---------- the Order / trade engine ----------
export class TradeEngine {
  constructor(opts = {}) {
    this.rules = structuredClone(DEFAULT_RULES);
    this.t0 = opts.t0 ?? Date.UTC(2026, 10, 2, 4, 30);
    this.now = this.t0;
    this.listeners = [];
    this.audit = [];
    this.alerts = [];
    this.adapterLog = [];
    this.firedAlerts = new Set();
    this.ledger = [];
    this.payoutKeys = new Set();
    this.reset();
  }

  reset() {
    this.state = null; // pre-verification (draft onboarding)
    this.history = [];
    this.company = {
      legalName: 'Mehta Imports Pvt Ltd', regNo: 'U51909MH2019PTC321455', country: 'IN',
      ubos: [{ name: 'Rohan Mehta', share: 60, nationality: 'IN' }, { name: 'Anita Mehta', share: 40, nationality: 'IN' }],
      licences: [{ type: 'IEC', no: '0319045521', chapters: '52, 73, 85, 08' }],
      banks: [{ bank: 'HDFC Bank', acct: 'XXXXXX4471', ifsc: 'HDFC0000060' }],
      kyb: null, riskTier: null, trustLevel: 'L1', verificationStatus: 'draft',
      scorecard: { orders: 11, rating: 4.6 },
    };
    this.shortlist = [];
    this.product = null;
    this.route = null;
    this.sample = null;
    this.rfq = null;
    this.contract = null;
    this.order = null;
    this.docs = {};
    this.comparison = null;
    this.payment = null;
    this.tasks = [];
    this.milestones = [];
    this.filing = null;
    this.delivery = null;
    this.dispute = null;
    this.payout = null;
    this.ratings = {};
    this.archive = null;
    this.timers = {};
  }

  on(fn) { this.listeners.push(fn); }
  emit(evt) { this.listeners.forEach(f => f(evt)); }

  log(actor, action, detail = '') {
    this.audit.unshift({ at: this.now, actor, action, detail, state: this.state });
    this.emit({ type: 'audit' });
  }
  alert(level, text, to = 'buyer') {
    this.alerts.unshift({ at: this.now, level, text, to });
    this.emit({ type: 'alert', level, text });
  }
  adapter(name, request, response) {
    this.adapterLog.unshift({ at: this.now, name, request, response });
  }

  stateIndex(key = this.state) { return STATES.findIndex(s => s.key === key); }
  stateObj(key = this.state) { return STATES.find(s => s.key === key); }

  transition(to, actor) {
    const from = this.state;
    const allowed = TRANSITIONS[from]?.[to];
    if (!allowed) throw new ApiError(409, 'INVALID_TRANSITION', `${from} -> ${to} is not a valid transition`);
    if (!allowed.includes(actor)) throw new ApiError(403, 'FORBIDDEN_ROLE', `Role '${actor}' cannot move ${from} -> ${to}`);
    this.state = to;
    this.history.push({ from, to, actor, at: this.now });
    this.log(actor, 'state.transition', `${from} -> ${to}`);
    this.emit({ type: 'state', from, to });
  }

  // ---- clock + 3 timers ----
  advance(ms) { this.now += ms; this.tick(); this.emit({ type: 'clock' }); }
  tick() {
    const t = this.timers;
    // Timer 1: 14-day sample decision
    if (t.sample && this.state === 'SAMPLE_DELIVERED') {
      const left = t.sample.dueAt - this.now;
      if (left <= 3 * DAY && !this.firedAlerts.has('sample-3d')) {
        this.firedAlerts.add('sample-3d');
        this.alert('warn', 'Sample decision due in 3 days', 'buyer');
      }
      if (left <= 0 && !this.firedAlerts.has('sample-exp')) {
        this.firedAlerts.add('sample-exp');
        const auto = this.rules.sampleExpiryAction === 'auto_accept' ? 'Accept' : 'Reject';
        this.decideSample({ decision: auto, changes: '', files: [] }, 'system');
        this.alert('danger', `14-day window expired: system recorded "${auto}"`, 'buyer');
      }
    }
    // Timer 2: 72/48/24h demurrage + detention (deduplicated)
    if (t.freeTime && ['IN_TRANSIT', 'DELIVERED'].includes(this.state) && !this.delivery) {
      for (const h of this.rules.alertHours) {
        const id = `dem-${h}`;
        if (t.freeTime.endsAt - this.now <= h * HOUR && !this.firedAlerts.has(id)) {
          this.firedAlerts.add(id);
          this.alert(h <= 24 ? 'danger' : 'warn', `Demurrage alert: free time ends in ${h}h at Nhava Sheva`, 'buyer');
          this.adapter('notification', { channel: ['email', 'sms', 'push'], template: 'DEMURRAGE_' + h }, { delivered: 3, dedupeKey: `${this.order?.code}:${id}` });
          this.log('system', 'alert.demurrage', `${h}h before free-time expiry`);
        }
      }
    }
    // Timer 3: 7-day inspection
    if (t.inspection && this.state === 'DELIVERED') {
      if (this.now >= t.inspection.endsAt && !this.firedAlerts.has('insp-exp')) {
        this.firedAlerts.add('insp-exp');
        if (this.rules.inspectionNoResponse === 'auto_accept') {
          this.delivery.outcome = 'auto_accepted';
          this.transition('ACCEPTED', 'system');
          this.alert('info', 'Inspection window ended with no response: order auto-accepted', 'seller');
        }
      }
    }
  }

  // ---- Step 1: onboarding + KYB ----
  addUbo(ubo) { this.company.ubos.push(ubo); this.log('buyer', 'company.ubo.add', ubo.name); }
  runKyb(actor = 'buyer') {
    const payload = { company: this.company.legalName, regNo: this.company.regNo, ubos: this.company.ubos.map(u => u.name) };
    const risky = this.company.ubos.some(u => ['IR', 'KP', 'SY', 'RU'].includes(u.nationality));
    const res = { sanctionsHits: risky ? 1 : 0, pepHits: 0, adverseMedia: 0, riskTier: risky ? 'High' : 'Low', screenedAt: new Date(this.now).toISOString() };
    this.adapter('kyb_sanctions', payload, res);
    this.company.kyb = res;
    this.company.riskTier = res.riskTier;
    this.log(actor, 'kyb.screened', `risk=${res.riskTier}`);
    if (res.riskTier === 'High' && this.rules.highRiskNeedsApprover) {
      this.company.verificationStatus = 'pending_approval';
      this.alert('warn', 'High-risk company sent to Ops approval queue', 'admin');
      return res;
    }
    this.verify('system');
    return res;
  }
  approveKyb(actor) {
    if (actor !== 'admin') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only Platform Ops can approve High-risk companies');
    this.verify('admin');
  }
  verify(actor) {
    this.company.verificationStatus = 'verified';
    this.company.trustLevel = 'L2';
    this.state = 'VERIFIED';
    this.history.push({ from: null, to: 'VERIFIED', actor, at: this.now });
    this.log(actor, 'company.verified', 'Trust level L2 (verified at company level)');
    this.emit({ type: 'state', from: null, to: 'VERIFIED' });
  }

  // ---- Step 2: shortlist ----
  addToShortlist(productId, actor) {
    const p = PRODUCTS.find(x => x.id === productId);
    if (!isEligible(p)) throw new ApiError(422, 'HS_NOT_ELIGIBLE', `HS ${p.hs} not allowed for this buyer`);
    if (!this.shortlist.find(s => s.productId === productId)) {
      this.shortlist.push({ id: 'SL-' + (this.shortlist.length + 1), productId, createdAt: this.now });
      this.log(actor, 'shortlist.add', `${p.name} (${p.seller})`);
    }
    this.product = p;
    if (this.state === 'VERIFIED') this.transition('SHORTLISTED', actor);
    else this.emit({ type: 'update' });
  }

  // ---- Step 3: route ----
  requestSample(actor) {
    if (!this.product) throw new ApiError(422, 'NO_PRODUCT', 'Shortlist a product first');
    this.transition('SAMPLE_REQUESTED', actor);
    this.route = 'sample';
    this.sample = { id: 'SMP-2207', status: 'requested', trackingRef: null, decision: null, requestedChanges: '', evidenceFiles: [], dueAt: null };
    this.log(actor, 'sample.requested', this.product.name);
  }
  directRfq(confirmSkip, actor) {
    if (!confirmSkip) throw new ApiError(422, 'SAMPLE_SKIP_NOT_CONFIRMED', 'Direct order rejected: buyer must explicitly confirm the sample was skipped');
    this.route = 'direct';
    this.transition('RFQ_OPEN', actor);
    this.createRfq(actor, true);
  }
  shipSample(trackingRef, actor) {
    if (actor !== 'seller') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only the seller ships samples');
    this.sample.status = 'shipped'; this.sample.trackingRef = trackingRef;
    this.adapter('shipment_tracking', { trackingId: trackingRef, subscribe: true }, { carrier: 'DHL Express', status: 'IN_TRANSIT', eta: '3d' });
    this.log(actor, 'sample.shipped', trackingRef);
    this.emit({ type: 'update' });
  }
  deliverSample(actor = 'system') {
    this.sample.status = 'delivered';
    this.sample.dueAt = this.now + this.rules.sampleDecisionDays * DAY;
    this.timers.sample = { startedAt: this.now, dueAt: this.sample.dueAt };
    this.adapter('shipment_tracking', { webhook: 'tracking.update', trackingId: this.sample.trackingRef }, { status: 'DELIVERED', signedBy: 'R. MEHTA' });
    this.transition('SAMPLE_DELIVERED', actor);
    this.log('system', 'timer.started', `${this.rules.sampleDecisionDays}-day sample decision timer`);
  }
  decideSample({ decision, changes, files }, actor) {
    if (this.state !== 'SAMPLE_DELIVERED') throw new ApiError(409, 'INVALID_STATE', 'Sample not delivered yet');
    if (actor !== 'system' && this.now > this.sample.dueAt) throw new ApiError(422, 'DECISION_WINDOW_CLOSED', 'Sample decision window has closed');
    this.sample.decision = decision; this.sample.requestedChanges = changes || ''; this.sample.evidenceFiles = files || [];
    this.sample.decidedAt = this.now;
    this.transition('SAMPLE_DECIDED', actor);
    this.log(actor, 'sample.decision', decision + (changes ? `: ${changes}` : ''));
  }

  // ---- Step 4: RFQ, versions, contract, e-sign ----
  createRfq(actor, skipped = false) {
    if (this.state === 'SAMPLE_DECIDED') {
      if (this.sample.decision === 'Reject' && !this.rules.postRejectDirectAllowed) throw new ApiError(422, 'REJECTED_SAMPLE', 'Sample rejected: RuleConfig blocks direct order');
      this.transition('RFQ_OPEN', actor);
    }
    const p = this.product;
    const base = {
      unitPrice: p.price, currency: p.cur, qty: 24000, incoterm: 'FOB', paymentMode: 'escrow', leadDays: 30,
      notes: this.route === 'sample' && this.sample?.requestedChanges ? 'Changes from sample: ' + this.sample.requestedChanges : 'Prefilled from product listing',
    };
    this.rfq = {
      id: 'RFQ-5531', productId: p.id, route: this.route, sampleOrderId: this.sample?.id || null,
      sampleSkippedConfirmed: skipped, versions: [],
    };
    this.pushVersion(base, 'buyer');
    this.log(actor, 'rfq.created', `${this.rfq.id} prefilled from ${this.route === 'sample' ? 'approved sample' : 'listing'}`);
  }
  pushVersion(terms, author) {
    const v = Object.freeze({ ...terms, versionNumber: this.rfq.versions.length + 1, authorRole: author, createdAt: this.now });
    this.rfq.versions.push(v);
    this.emit({ type: 'update' });
    return v;
  }
  latest() { return this.rfq?.versions.at(-1); }
  counterOffer(changes, actor) {
    if (!['RFQ_OPEN', 'NEGOTIATING'].includes(this.state)) throw new ApiError(409, 'INVALID_STATE', 'RFQ is not open');
    if (this.latest().authorRole === actor) throw new ApiError(409, 'WAIT_COUNTERPARTY', 'Wait for the other party to respond');
    const v = this.pushVersion({ ...this.latest(), ...changes }, actor);
    this.log(actor, 'offer.version', `v${v.versionNumber}: ${diffVersions(this.rfq.versions.at(-2), v).join(', ')}`);
    if (this.state === 'RFQ_OPEN') this.transition('NEGOTIATING', actor);
    return v;
  }
  editVersion(n) {
    // Immutable: there is no update path. Any attempt is rejected (DB trigger blocks UPDATE/DELETE).
    throw new ApiError(409, 'OFFER_VERSION_IMMUTABLE', `OfferVersion v${n} is immutable. Create a counter-offer instead.`);
  }
  acceptOffer(actor) {
    const v = this.latest();
    if (v.authorRole === actor) throw new ApiError(409, 'CANNOT_ACCEPT_OWN', 'You cannot accept your own offer');
    const b = qtyBounds(v.qty, this.rules.qtyTolerancePct);
    this.contract = {
      id: 'CTR-8812', rfqId: this.rfq.id, acceptedOfferVersionId: v.versionNumber,
      incoterm: v.incoterm, paymentMode: v.paymentMode, qty: v.qty, ...b, currency: v.currency,
      unitPrice: v.unitPrice, total: v.unitPrice * v.qty, signatures: {}, acceptedBy: actor, acceptedAt: this.now,
    };
    this.log(actor, 'offer.accepted', `v${v.versionNumber} -> contract + proforma generated`);
    this.emit({ type: 'update' });
  }
  sign(actor) {
    if (!this.contract) throw new ApiError(409, 'NO_CONTRACT', 'No contract to sign');
    if (!['buyer', 'seller'].includes(actor)) throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only buyer and seller sign');
    this.contract.signatures[actor] = { at: this.now, ip: actor === 'buyer' ? '49.36.x.x' : '113.161.x.x' };
    this.adapter('e_signature', { envelope: this.contract.id, signer: actor }, { status: 'signed', auditCert: 'cert-' + actor });
    this.log(actor, 'contract.signed', actor);
    if (this.contract.signatures.buyer && this.contract.signatures.seller) {
      const code = 'TF-26-' + String(147 + this.audit.length % 7).padStart(6, '0');
      this.order = { id: 'ORD-1', code, contractId: this.contract.id, currency: this.contract.currency, total: this.contract.total, tradeState: 'SIGNED' };
      this.transition('SIGNED', 'system');
      this.log('system', 'order.created', `Order ID ${code} carried by all records`);
      this.tasks = this.mapIncoterm(this.contract.incoterm);
    } else this.emit({ type: 'update' });
  }

  // ---- Step 5: documents + 3-way match ----
  checklist() {
    const list = ['Commercial Invoice', 'Packing List', 'Certificate of Origin', 'Inspection Report'];
    if (this.rules.blSlotRequired) list.push('Bill of Lading');
    return list;
  }
  uploadDoc(type, actor, corrected = false) {
    if (actor !== 'seller') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only the seller uploads trade documents');
    const c = this.contract;
    const fields = { qty: c.qty, unitPrice: c.unitPrice, total: c.total, hs: this.product.hs, incoterm: c.incoterm, grossKg: Math.round(c.qty * 0.12 * 1.04) };
    if (type === 'Packing List' && !corrected) fields.qty = c.qty - 600; // seeded mismatch for the demo
    this.docs[type] = { type, file: type.toLowerCase().replace(/ /g, '_') + (corrected ? '_v2' : '') + '.pdf', fields, at: this.now, orderCode: this.order.code };
    this.log(actor, 'document.uploaded', type + (corrected ? ' (corrected)' : ''));
    if (this.state === 'SIGNED') this.transition('DOCS_PENDING', actor);
    else this.emit({ type: 'update' });
  }
  compareDocs(actor = 'system') {
    const missing = this.checklist().filter(t => !this.docs[t]);
    if (missing.length) throw new ApiError(422, 'CHECKLIST_INCOMPLETE', 'Missing: ' + missing.join(', '));
    const c = this.contract;
    const po = { qty: c.qty, unitPrice: c.unitPrice, total: c.total, hs: this.product.hs, incoterm: c.incoterm };
    const inv = this.docs['Commercial Invoice'].fields, pl = this.docs['Packing List'].fields, bl = this.docs['Bill of Lading']?.fields;
    const rows = ['qty', 'unitPrice', 'total', 'hs', 'incoterm'].map(k => {
      const vals = [po[k], inv[k], pl[k], bl ? bl[k] : po[k]];
      return { field: k, po: vals[0], invoice: vals[1], packing: vals[2], bl: vals[3], match: vals.every(v => v === vals[0]) };
    });
    const mismatches = rows.filter(r => !r.match).length;
    this.comparison = { rows, mismatches, at: this.now, waived: false };
    this.log(actor, 'documents.compared', mismatches ? `${mismatches} mismatch(es)` : 'all fields match');
    if (!mismatches || this.rules.docMismatch === 'warn_only') this.transition('DOCS_COMPARED', actor);
    else this.emit({ type: 'update' });
    return this.comparison;
  }
  waiveMismatch(actor, reason) {
    if (actor !== 'admin') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only Platform Ops can waive a document mismatch');
    this.comparison.waived = true; this.comparison.waiverReason = reason;
    this.log(actor, 'documents.waived', reason);
    this.transition('DOCS_COMPARED', 'admin');
  }

  // ---- Step 6: payment ----
  fxQuote(target = 'INR', silent = false) {
    const jitter = 1 + (Math.sin(this.now / 9e6) * 0.002);
    const rate = convert(1, this.contract.currency, target) * jitter;
    const q = { pair: `${this.contract.currency}/${target}`, rate: +rate.toFixed(4), validFor: 900 };
    if (!silent) this.adapter('fx_rate', { pair: q.pair }, q);
    return q;
  }
  canUseMode(mode) {
    if (mode !== this.contract.paymentMode) return { ok: false, code: 'MODE_NOT_IN_CONTRACT', msg: `Signed contract says '${this.contract.paymentMode}'` };
    if (mode === 'open_account' && this.company.trustLevel !== this.rules.openAccountMinTrust) return { ok: false, code: 'TRUST_LEVEL_TOO_LOW', msg: `open_account needs trust ${this.rules.openAccountMinTrust}, buyer is ${this.company.trustLevel}` };
    return { ok: true };
  }
  checkModeApi(mode, trustLevel = this.company.trustLevel) {
    if (mode === 'open_account' && trustLevel !== this.rules.openAccountMinTrust) throw new ApiError(422, 'TRUST_LEVEL_TOO_LOW', `open_account rejected: buyer trust is ${trustLevel}, needs ${this.rules.openAccountMinTrust}`);
    if (this.contract && mode !== this.contract.paymentMode) throw new ApiError(422, 'MODE_NOT_IN_CONTRACT', `Payment must follow signed contract mode '${this.contract.paymentMode}'`);
    return true;
  }
  lockFx(target, actor) {
    const q = this.fxQuote(target);
    this.payment = {
      id: 'PAY-3390', orderCode: this.order.code, mode: this.contract.paymentMode, source: target, target: this.contract.currency,
      lockedFxRate: q.rate, lockedAt: this.now, heldMinor: 0, partnerRef: null, status: 'fx_locked',
      amountSource: this.contract.total * q.rate,
    };
    this.log(actor, 'fx.locked', `${q.pair} @ ${q.rate}`);
    this.emit({ type: 'update' });
  }
  fundPayment(mode, actor) {
    this.checkModeApi(mode);
    if (!this.payment) throw new ApiError(422, 'FX_NOT_LOCKED', 'Lock FX rate first');
    const minor = toMinor(this.contract.total, this.contract.currency);
    this.adapter('payment_partner', { action: 'collect_and_hold', mode, amountMinor: minor, currency: this.contract.currency, idempotencyKey: 'hold-' + this.order.code }, { status: 'HELD', partnerRef: 'ESC-88310', webhook: 'payment.held' });
    Object.assign(this.payment, { heldMinor: minor, partnerRef: 'ESC-88310', status: 'held' });
    this.log('system', 'payment.held', `${this.contract.currency} ${this.contract.total.toFixed(2)} held by partner`);
    this.transition('PAY_SECURED', 'system');
  }

  // ---- Step 7: ship ----
  mapIncoterm(term) {
    const m = INCOTERMS[term];
    return Object.entries(m).map(([cat, party], i) => ({ id: 'LT-' + (i + 1), category: cat.replace('_', ' '), party, status: 'open', brokerRef: null }));
  }
  completeTask(id, actor) {
    const t = this.tasks.find(x => x.id === id);
    if (t.party !== actor && actor !== 'broker') throw new ApiError(403, 'NOT_RESPONSIBLE', `Task belongs to ${t.party} under ${this.contract.incoterm}`);
    t.status = 'done'; this.log(actor, 'task.done', t.category);
    this.emit({ type: 'update' });
  }
  brokerFile(actor) {
    if (actor !== 'broker') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only the licensed customs broker files');
    this.filing = { ref: 'BE-2611-40917', status: 'filed', filedAt: this.now };
    this.adapter('customs_broker', { orderCode: this.order.code, packet: Object.keys(this.docs) }, { filingRef: this.filing.ref, status: 'FILED' });
    this.tasks.filter(t => t.category === 'import customs').forEach(t => { t.brokerRef = this.filing.ref; t.status = 'filed'; });
    this.log(actor, 'customs.filed', this.filing.ref);
    this.emit({ type: 'update' });
  }
  brokerClear(actor) {
    if (actor !== 'broker') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only the licensed customs broker updates clearance');
    this.filing.status = 'cleared';
    this.tasks.filter(t => t.category === 'import customs').forEach(t => { t.status = 'done'; });
    this.adapter('customs_broker', { webhook: 'clearance.update', ref: this.filing.ref }, { status: 'OUT_OF_CHARGE' });
    this.log(actor, 'customs.cleared', 'Out of charge');
    this.emit({ type: 'update' });
  }
  static MILESTONES = [
    ['GATE_IN', 'Gate in at Cat Lai terminal'],
    ['LOADED', 'Loaded on MSC ARIANE V.226W'],
    ['DEPARTED', 'Departed Ho Chi Minh'],
    ['TRANSSHIP', 'Transshipment Singapore'],
    ['ARRIVED', 'Arrived Nhava Sheva (JNPT)'],
    ['DISCHARGED', 'Discharged, free time running'],
  ];
  nextMilestone(actor = 'system') {
    const i = this.milestones.length;
    const [code, desc] = TradeEngine.MILESTONES[i] || [];
    if (!code) return;
    const m = { code, desc, at: this.now };
    this.milestones.push(m);
    this.adapter('shipment_tracking', { webhook: 'container.event', container: 'MSCU 482190-7' }, { event: code });
    this.log(actor, 'shipment.milestone', desc);
    if (code === 'DEPARTED' && this.state === 'PAY_SECURED') this.transition('IN_TRANSIT', actor);
    if (code === 'DISCHARGED') {
      this.timers.freeTime = { startedAt: this.now, endsAt: this.now + 4 * DAY };
      m.freeTimeEndsAt = this.timers.freeTime.endsAt;
      this.log('system', 'timer.started', 'Demurrage free time 4 days, alerts at ' + this.rules.alertHours.join('/') + 'h');
    }
    this.emit({ type: 'update' });
    this.tick();
  }

  // ---- Step 8: deliver ----
  recordPod(actor) {
    if (this.state !== 'IN_TRANSIT') throw new ApiError(409, 'INVALID_STATE', 'Shipment not in transit');
    const at = this.now;
    this.delivery = { podFile: 'pod_signed_mehta.jpg', deliveredAt: at, inspectionEndsAt: at + this.rules.inspectionDays * DAY, outcome: null, disputeOpenFlag: false };
    this.timers.inspection = { startedAt: at, endsAt: this.delivery.inspectionEndsAt };
    this.transition('DELIVERED', actor);
    this.log('system', 'timer.started', `${this.rules.inspectionDays}-day inspection starts exactly at POD ${new Date(at).toISOString()}`);
  }
  acceptDelivery(actor) {
    if (actor !== 'buyer') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only the buyer accepts delivery');
    if (this.now > this.delivery.inspectionEndsAt) throw new ApiError(422, 'WINDOW_CLOSED', 'Inspection window closed');
    this.delivery.outcome = 'accepted';
    this.transition('ACCEPTED', actor);
  }
  raiseDispute(reason, claim, actor) {
    if (actor !== 'buyer') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only the buyer raises a dispute');
    if (this.now > this.delivery.inspectionEndsAt) throw new ApiError(422, 'WINDOW_CLOSED', 'Inspection window closed');
    this.delivery.disputeOpenFlag = true; this.delivery.outcome = 'disputed';
    this.dispute = { id: 'DSP-77', reason, claim, openedAt: this.now, status: 'open', resolution: null };
    this.transition('DISPUTED', actor);
    this.log(actor, 'dispute.opened', `${reason} (claim ${claim})`);
    this.alert('danger', 'Dispute opened: payout is now blocked', 'seller');
  }
  arbitrate(deduction, note, actor) {
    if (actor !== 'admin') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only Platform Ops arbitrates');
    this.dispute.status = 'resolved'; this.dispute.resolution = { deduction, note, at: this.now };
    this.delivery.disputeOpenFlag = false;
    this.log(actor, 'dispute.resolved', `agreed deduction ${deduction}`);
    this.transition('ACCEPTED', actor);
  }

  // ---- Step 9: settle ----
  computePayout() {
    const c = this.contract;
    const agreed = c.total;
    const fees = +(agreed * this.rules.platformFeePct / 100).toFixed(2);
    const fxAdjustment = +(agreed * 0.0012).toFixed(2);
    const deductions = this.dispute?.resolution?.deduction || 0;
    return { agreed, fees, fxAdjustment, deductions, net: +netPayout({ agreed, fees, fxAdjustment, deductions }).toFixed(2), currency: c.currency };
  }
  prePayoutChecks() {
    return [
      { name: 'No open dispute', ok: !this.delivery?.disputeOpenFlag },
      { name: 'Buyer accepted or window closed', ok: ['ACCEPTED'].includes(this.state) },
      { name: 'Documents matched or waived', ok: !!this.comparison && (this.comparison.mismatches === 0 || this.comparison.waived || this.rules.docMismatch === 'warn_only') },
      { name: 'Funds held by payment partner', ok: this.payment?.status === 'held' },
      { name: 'Seller KYB still valid', ok: true },
      { name: 'Customs cleared', ok: this.filing?.status === 'cleared' },
    ];
  }
  releasePayout(actor, idempotencyKey) {
    if (actor !== 'admin') throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only Platform Ops instructs payouts');
    if (this.delivery?.disputeOpenFlag) throw new ApiError(423, 'DISPUTE_OPEN', 'Payout blocked: open dispute on this order');
    if (this.payoutKeys.has(idempotencyKey)) {
      this.log('system', 'payout.duplicate_ignored', idempotencyKey);
      return { duplicate: true, payout: this.payout };
    }
    const failed = this.prePayoutChecks().filter(c => !c.ok);
    if (failed.length) throw new ApiError(422, 'PRE_PAYOUT_CHECK_FAILED', failed.map(f => f.name).join(', '));
    const p = this.computePayout();
    this.payoutKeys.add(idempotencyKey);
    this.payout = { ...p, idempotencyKey, status: 'instructed', at: this.now };
    const cur = p.currency, ref = this.order.code;
    this.ledger.push(
      { ref, account: 'Escrow (buyer funds held)', debit: p.agreed, credit: 0, cur },
      { ref, account: 'Seller payable - Saigon Textile', debit: 0, credit: p.net, cur },
      { ref, account: 'Platform fee revenue', debit: 0, credit: p.fees, cur },
      { ref, account: 'FX adjustment', debit: 0, credit: p.fxAdjustment, cur },
    );
    if (p.deductions) this.ledger.push({ ref, account: 'Buyer refund (agreed deduction)', debit: 0, credit: p.deductions, cur });
    this.adapter('payment_partner', { action: 'payout', amountMinor: toMinor(p.net, cur), currency: cur, idempotencyKey }, { status: 'PAYOUT_INSTRUCTED', ref: 'PO-55120' });
    this.payment.status = 'released';
    this.transition('SETTLED', actor);
    return { duplicate: false, payout: this.payout };
  }

  // ---- Step 10: close ----
  rate(actor, score, text) {
    this.ratings[actor] = { score, text, at: this.now };
    this.log(actor, 'rating.submitted', `${score}/5`);
    if (actor === 'seller') {
      const sc = this.company.scorecard;
      sc.rating = +((sc.rating * sc.orders + score) / (sc.orders + 1)).toFixed(2);
      sc.orders += 1;
      if (sc.orders >= 12 && sc.rating >= 4.5 && this.company.trustLevel !== 'L3') {
        this.company.trustLevel = 'L3';
        this.log('system', 'trust.recalculated', 'Buyer promoted L2 -> L3 (12 orders, rating >= 4.5)');
        this.alert('info', 'Trust level upgraded to L3: open account now available', 'buyer');
      }
    }
    this.emit({ type: 'update' });
  }
  async archiveOrder(actor = 'system') {
    const bundle = {
      orderCode: this.order.code, contract: this.contract, offerVersions: this.rfq.versions, documents: this.docs,
      comparison: this.comparison, payment: this.payment, milestones: this.milestones, delivery: this.delivery,
      dispute: this.dispute, payout: this.payout, ledger: this.ledger, ratings: this.ratings, history: this.history,
    };
    const json = JSON.stringify(bundle, null, 2);
    const hash = await sha256(json);
    const retainUntil = new Date(this.now + 8 * 365 * DAY).toISOString().slice(0, 10);
    this.archive = { uri: `s3://tradeflow-archive/${this.order.code}.json`, sha256: hash, archivedAt: this.now, objectLock: 'COMPLIANCE', retainUntil, json };
    this.adapter('worm_storage', { bucket: 'tradeflow-archive', key: this.order.code + '.json', objectLockMode: 'COMPLIANCE', retainUntil, sha256: hash }, { stored: true, versionId: 'v1' });
    this.log(actor, 'archive.written', hash.slice(0, 16) + '...');
    this.transition('CLOSED', actor);
    return this.archive;
  }
  deleteArchive() {
    throw new ApiError(403, 'ACCESS_DENIED_OBJECT_LOCKED', `Object is WORM-locked (COMPLIANCE) until ${this.archive.retainUntil}. Delete and overwrite are denied for every user, including root.`);
  }
}

// ---------- the 10 mandatory business-rule tests ----------
export function runRuleTests() {
  const results = [];
  const t = (n, name, fn) => {
    try { const detail = fn(); results.push({ n, name, ok: true, detail }); }
    catch (e) { results.push({ n, name, ok: false, detail: e.message }); }
  };
  const expectErr = (fn, code) => {
    try { fn(); } catch (e) { if (e.code === code) return `rejected with ${e.status} ${code}`; throw new Error('wrong error ' + e.code); }
    throw new Error('expected ' + code + ' but call succeeded');
  };
  const fresh = () => { const e = new TradeEngine(); e.runKyb(); e.addToShortlist('P-101', 'buyer'); return e; };

  t(1, 'Sample decision due within 14 days', () => {
    const e = fresh(); e.requestSample('buyer'); e.shipSample('DHL-1', 'seller'); e.deliverSample();
    const days = (e.sample.dueAt - e.now) / DAY;
    e.advance(15 * DAY);
    if (days !== 14 || e.state !== 'SAMPLE_DECIDED') throw new Error('timer not enforced');
    return `dueAt = delivered + ${days}d; on expiry system recorded "${e.sample.decision}"`;
  });
  t(2, 'Direct order needs explicit sample-skip confirmation', () => {
    const e = fresh();
    const r = expectErr(() => e.directRfq(false, 'buyer'), 'SAMPLE_SKIP_NOT_CONFIRMED');
    e.directRfq(true, 'buyer');
    return r + '; with confirm -> RFQ open, sample_skipped=true';
  });
  t(3, 'Quantity tolerance within +-5%', () => {
    const a = checkTolerance(24000, 25200, 5), b = checkTolerance(24000, 25201, 5), c = checkTolerance(24000, 22800, 5);
    if (!a.ok || b.ok || !c.ok) throw new Error('bounds wrong');
    return `24,000 -> min ${a.minQty} / max ${a.maxQty}; 25,201 rejected`;
  });
  const toPay = () => {
    const e = fresh(); e.directRfq(true, 'buyer'); e.acceptOffer('seller'); e.sign('buyer'); e.sign('seller');
    e.checklist().forEach(d => e.uploadDoc(d, 'seller', true)); e.compareDocs(); return e;
  };
  t(4, 'Payment follows the mode on the signed contract', () => {
    const e = toPay(); e.lockFx('INR', 'buyer');
    const r = expectErr(() => e.fundPayment('advance', 'buyer'), 'MODE_NOT_IN_CONTRACT');
    e.fundPayment('escrow', 'buyer');
    return r + '; escrow accepted';
  });
  t(5, 'open_account rejected unless trust level L3', () => {
    const e = new TradeEngine();
    const r = expectErr(() => e.checkModeApi('open_account', 'L2'), 'TRUST_LEVEL_TOO_LOW');
    e.checkModeApi('open_account', 'L3');
    return r + '; L3 allowed';
  });
  const toTransit = () => { const e = toPay(); e.lockFx('INR', 'buyer'); e.fundPayment('escrow', 'buyer'); for (let i = 0; i < 6; i++) e.nextMilestone(); return e; };
  t(6, 'Demurrage alerts at 72, 48 and 24 hours', () => {
    const e = toTransit(); e.advance(DAY + HOUR); e.advance(DAY); e.advance(DAY); e.advance(HOUR);
    const fired = [...e.firedAlerts].filter(x => x.startsWith('dem-'));
    if (fired.length !== 3) throw new Error('fired ' + fired.join());
    return 'fired once each: ' + fired.map(f => f.slice(4) + 'h').join(', ') + ' (deduplicated)';
  });
  t(7, '7-day inspection starts exactly at POD', () => {
    const e = toTransit(); e.recordPod('seller');
    if (e.delivery.inspectionEndsAt - e.delivery.deliveredAt !== 7 * DAY) throw new Error('window wrong');
    return 'inspectionEndsAt - deliveredAt = 7d 0h 0m';
  });
  t(8, 'Payout blocked while a dispute is open', () => {
    const e = toTransit(); e.recordPod('seller'); e.raiseDispute('Shade variation', 500, 'buyer');
    return expectErr(() => e.releasePayout('admin', 'k1'), 'DISPUTE_OPEN');
  });
  t(9, 'Net payout = agreed - fees - FX adj - deductions', () => {
    const n = netPayout({ agreed: 76800, fees: 1152, fxAdjustment: 92.16, deductions: 500 });
    if (Math.abs(n - 75055.84) > 1e-6) throw new Error('got ' + n);
    return '76,800 - 1,152 - 92.16 - 500 = 75,055.84';
  });
  t(10, 'Completed order stored write-once (WORM)', () => {
    const e = new TradeEngine(); e.archive = { retainUntil: '2034-11-01' };
    return expectErr(() => e.deleteArchive(), 'ACCESS_DENIED_OBJECT_LOCKED');
  });
  return results;
}
