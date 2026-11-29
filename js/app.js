import {
  TradeEngine, ApiError, STATES, STEPS, ROLES, PRODUCTS, CORRIDORS, CURRENCIES, PAYMENT_MODES, INCOTERMS,
  IMPORT_RULES, searchProducts, landedCost, qtyBounds, checkTolerance, diffVersions, runRuleTests, HOUR, DAY,
} from './engine.js';
import { createGlobe } from './globe.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let E = new TradeEngine();
let role = 'buyer';
let tab = 'workspace';
let viewStep = null;
let globe = null;
let autoplay = null;
let lastAuditLen = 0;
const UI = { search: '', qty: 24000, corridor: 'VN-IN', cur: 'INR', selected: 'P-101', decision: 'Accept with changes', changes: 'Softer hand feel, 125 gsm', files: [], fxCur: 'INR', dataSel: 'Order', tolQty: 24600, disputeReason: 'Shade variation on 2 rolls', claim: 500, deduction: 500, uboName: '', uboNat: 'IN', uboShare: 10 };

// ---------- formatting ----------
const NF = {};
function money(v, cur) {
  const loc = cur === 'INR' ? 'en-IN' : 'en-US';
  NF[loc] ||= new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${cur} ${NF[loc].format(v)}`;
}
const num = v => new Intl.NumberFormat('en-US').format(v);
function when(ms) {
  const d = new Date(ms + 5.5 * HOUR);
  const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return `${String(d.getUTCDate()).padStart(2, '0')} ${mo} ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} IST`;
}
function dur(ms) {
  if (ms <= 0) return 'expired';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / 60e3);
  return d ? `${d}d ${String(h).padStart(2, '0')}h` : `${h}h ${String(m).padStart(2, '0')}m`;
}
const roleName = r => r === 'system' ? 'System' : ROLES[r].label;

// ---------- toasts ----------
function toast(kind, code, msg) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = `<code>${esc(code)}</code>${esc(msg)}`;
  $('#toasts').append(el);
  setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = 0; setTimeout(() => el.remove(), 400); }, kind === 'err' ? 5200 : 3200);
  while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
}
function showErr(e) {
  if (e instanceof ApiError) {
    E.log(role, 'api.rejected', `${e.status} ${e.code}`);
    toast('err', `HTTP ${e.status}  ${e.code}`, e.message);
  } else { console.error(e); toast('err', 'Error', e.message); }
  render();
}

// ---------- actions (every UI action goes through RBAC guard) ----------
const ANY = null;
const val = id => $('#' + id)?.value;
const ACTIONS = {
  addUbo: { roles: ['buyer'], run: () => {
    if (E.state) throw new ApiError(409, 'COMPANY_LOCKED', 'Company is verified. UBO changes need re-screening via Ops.');
    const name = (val('uboName') || '').trim(); if (!name) throw new ApiError(422, 'VALIDATION', 'UBO name is required');
    E.addUbo({ name, nationality: val('uboNat'), share: +val('uboShare') || 0 }); UI.uboName = '';
  } },
  kyb: { roles: ['buyer'], run: () => {
    if (E.state || E.company.verificationStatus === 'pending_approval') throw new ApiError(409, 'ALREADY_SCREENED', 'Company already screened');
    const r = E.runKyb('buyer');
    toast(r.riskTier === 'High' ? 'warn' : 'ok', `KYB adapter  risk=${r.riskTier}`, r.riskTier === 'High' ? 'Sanctions hit on a UBO. Sent to Ops approval queue.' : 'Clear. Company verified, trust level L2.');
  } },
  approveKyb: { roles: ['admin'], run: () => { E.approveKyb('admin'); toast('ok', 'Approved', 'High-risk company approved by Ops with risk caps.'); } },
  select: { roles: ANY, run: id => { UI.selected = id; } },
  shortlist: { roles: ['buyer'], run: () => {
    if (!['VERIFIED', 'SHORTLISTED'].includes(E.state)) throw new ApiError(409, 'INVALID_STATE', 'Shortlist is open after verification and before routing');
    E.addToShortlist(UI.selected, 'buyer');
  } },
  sample: { roles: ['buyer'], run: () => E.requestSample('buyer') },
  directOpen: { roles: ['buyer'], run: () => { if (E.state !== 'SHORTLISTED') throw new ApiError(409, 'INVALID_STATE', 'Shortlist a product first'); $('#skipConfirm').checked = false; $('#modal').hidden = false; } },
  directConfirm: { roles: ['buyer'], run: arg => {
    const ok = arg === true || $('#skipConfirm').checked;
    $('#modal').hidden = true;
    E.directRfq(ok, 'buyer');
  } },
  directNoConfirm: { roles: ['buyer'], run: () => E.directRfq(false, 'buyer') },
  shipSample: { roles: ['seller'], run: () => E.shipSample('DHL 4821 7730 21', 'seller') },
  deliverSample: { roles: ANY, run: () => { if (E.sample?.status !== 'shipped') throw new ApiError(409, 'NOT_SHIPPED', 'Sample has not been shipped'); E.advance(2 * DAY); E.deliverSample('system'); } },
  decide: { roles: ['buyer'], run: arg => {
    const d = arg || { decision: UI.decision, changes: UI.decision === 'Accept with changes' ? UI.changes : '', files: UI.files.length ? UI.files : ['sample_photo_01.jpg', 'gsm_test_report.pdf'] };
    if (d.decision === 'Accept with changes' && !d.changes.trim()) throw new ApiError(422, 'VALIDATION', 'Describe the requested changes');
    E.decideSample(d, 'buyer');
  } },
  createRfq: { roles: ['buyer'], run: () => { if (E.rfq) throw new ApiError(409, 'RFQ_EXISTS', 'RFQ already created'); E.createRfq('buyer'); } },
  counter: { roles: ['buyer', 'seller'], run: arg => {
    if (!E.rfq) throw new ApiError(409, 'NO_RFQ', 'No RFQ yet');
    if (E.contract) throw new ApiError(409, 'OFFER_ACCEPTED', 'Offer already accepted, contract generated');
    const l = E.latest();
    const raw = arg || { unitPrice: +val('oPrice'), qty: +val('oQty'), incoterm: val('oInco'), paymentMode: val('oMode'), leadDays: +val('oLead') };
    const ch = { unitPrice: l.unitPrice, qty: l.qty, incoterm: l.incoterm, paymentMode: l.paymentMode, leadDays: l.leadDays, ...raw };
    if (!(ch.unitPrice > 0) || !(ch.qty > 0)) throw new ApiError(422, 'VALIDATION', 'Price and quantity must be positive');
    if (!diffVersions(l, ch).length) throw new ApiError(422, 'NO_CHANGE', 'Counter-offer must change at least one term');
    const v = E.counterOffer(ch, role);
    toast('ok', `OfferVersion v${v.versionNumber} saved`, 'Immutable. Previous versions are never changed.');
  } },
  editOld: { roles: ANY, run: n => E.editVersion(n) },
  accept: { roles: ['buyer', 'seller'], run: () => { if (E.contract) throw new ApiError(409, 'OFFER_ACCEPTED', 'Already accepted'); E.acceptOffer(role); } },
  sign: { roles: ['buyer', 'seller'], run: () => {
    if (E.contract?.signatures[role]) throw new ApiError(409, 'ALREADY_SIGNED', 'You already signed');
    E.sign(role);
    if (E.order) toast('ok', `Order ID ${E.order.code}`, 'Both signatures captured. Every downstream record now carries this ID.');
  } },
  upload: { roles: ['seller'], run: t => E.uploadDoc(t, 'seller') },
  uploadAll: { roles: ['seller'], run: () => E.checklist().filter(t => !E.docs[t]).forEach(t => E.uploadDoc(t, 'seller')) },
  compare: { roles: ANY, run: () => {
    if (E.state !== 'DOCS_PENDING') throw new ApiError(409, 'INVALID_STATE', 'Upload documents first');
    const c = E.compareDocs('system');
    toast(c.mismatches ? 'warn' : 'ok', c.mismatches ? `${c.mismatches} mismatch found` : 'All documents match', c.mismatches ? 'Step blocked by RuleConfig until corrected or waived by Ops.' : 'Order moves to Docs compared.');
  } },
  reupload: { roles: ['seller'], run: () => { E.uploadDoc('Packing List', 'seller', true); E.compareDocs('system'); toast('ok', 'Re-compared', 'Corrected Packing List matches. Documents cleared.'); } },
  waive: { roles: ['admin'], run: () => E.waiveMismatch('admin', 'Qty variance within contract tolerance, approved by Ops') },
  fxLock: { roles: ['buyer'], run: c => {
    if (E.state !== 'DOCS_COMPARED') throw new ApiError(409, 'INVALID_STATE', 'Payment opens after documents are compared');
    E.lockFx(c || UI.fxCur, 'buyer');
  } },
  fund: { roles: ['buyer'], run: m => {
    if (E.state !== 'DOCS_COMPARED') throw new ApiError(409, 'INVALID_STATE', 'Payment opens after documents are compared');
    E.fundPayment(m, 'buyer');
    toast('ok', 'payment.held webhook', `${money(E.contract.total, E.contract.currency)} held by RBI-licensed partner (ref ${E.payment.partnerRef}).`);
  } },
  task: { roles: ['buyer', 'seller', 'broker'], run: id => E.completeTask(id, role) },
  brokerFile: { roles: ['broker'], run: () => { if (!['PAY_SECURED', 'IN_TRANSIT'].includes(E.state)) throw new ApiError(409, 'INVALID_STATE', 'Filing opens once payment is secured'); if (E.filing) throw new ApiError(409, 'ALREADY_FILED', 'Bill of Entry already filed'); E.brokerFile('broker'); } },
  brokerClear: { roles: ['broker'], run: () => {
    if (!E.filing) throw new ApiError(409, 'NOT_FILED', 'File the Bill of Entry first');
    if (!E.milestones.find(m => m.code === 'ARRIVED')) throw new ApiError(409, 'NOT_ARRIVED', 'Goods must arrive at port before clearance');
    E.brokerClear('broker');
  } },
  milestone: { roles: ANY, run: () => {
    if (!['PAY_SECURED', 'IN_TRANSIT'].includes(E.state)) throw new ApiError(409, 'INVALID_STATE', 'Shipment starts after payment is secured');
    const gaps = [6 * HOUR, 18 * HOUR, DAY, 5 * DAY, 4 * DAY, 8 * HOUR];
    if (E.milestones.length >= 6) throw new ApiError(409, 'NO_MORE_EVENTS', 'Container discharged. Record POD next.');
    E.advance(gaps[E.milestones.length]); E.nextMilestone('system');
  } },
  pod: { roles: ['seller'], run: () => {
    if (!E.milestones.find(m => m.code === 'DISCHARGED')) throw new ApiError(409, 'NOT_DISCHARGED', 'Container not discharged yet');
    if (E.filing?.status !== 'cleared') throw new ApiError(422, 'CUSTOMS_NOT_CLEARED', 'Customs broker has not cleared the goods');
    E.advance(10 * HOUR); E.recordPod('seller');
    toast('ok', 'POD recorded', `7-day inspection window started at ${when(E.delivery.deliveredAt)}`);
  } },
  acceptDelivery: { roles: ['buyer'], run: () => { if (E.state !== 'DELIVERED') throw new ApiError(409, 'INVALID_STATE', 'No delivery to accept'); E.acceptDelivery('buyer'); } },
  dispute: { roles: ['buyer'], run: () => { if (E.state !== 'DELIVERED') throw new ApiError(409, 'INVALID_STATE', 'Disputes open within the inspection window'); E.raiseDispute(UI.disputeReason, +UI.claim || 0, 'buyer'); } },
  payoutTry: { roles: ['admin'], run: () => E.releasePayout('admin', 'payout-' + E.order.code) },
  arbitrate: { roles: ['admin'], run: d => { const x = d ?? (+UI.deduction || 0); if (x < 0 || x > E.contract.total) throw new ApiError(422, 'VALIDATION', 'Deduction out of range'); E.arbitrate(x, 'Partial deduction agreed by both parties', 'admin'); } },
  payout: { roles: ['admin'], run: () => {
    if (!['ACCEPTED', 'SETTLED', 'CLOSED', 'DISPUTED'].includes(E.state)) throw new ApiError(409, 'INVALID_STATE', 'Delivery not accepted yet');
    const r = E.releasePayout('admin', 'payout-' + E.order.code);
    if (r.duplicate) toast('warn', 'HTTP 200  IDEMPOTENT_REPLAY', `Same key payout-${E.order.code}: original result returned, nothing paid twice.`);
    else toast('ok', 'Payout instructed', `${money(r.payout.net, r.payout.currency)} to seller. Ledger posted.`);
  } },
  rate: { roles: ['buyer', 'seller'], run: s => { if (E.state !== 'SETTLED') throw new ApiError(409, 'INVALID_STATE', 'Ratings open after settlement'); E.rate(role, +s, ''); } },
  archive: { roles: ['admin'], run: async () => {
    if (E.state !== 'SETTLED') throw new ApiError(409, 'INVALID_STATE', 'Archive runs after settlement');
    const vb = $('#vaultBox'); vb.classList.add('open');
    const a = await E.archiveOrder('admin');
    setTimeout(() => { vb.classList.remove('open'); vb.classList.add('sealed'); }, 900);
    toast('ok', 'WORM archive written', `sha256 ${a.sha256.slice(0, 24)}...`);
  } },
  deleteArchive: { roles: ANY, run: () => E.deleteArchive() },
  download: { roles: ANY, run: () => {
    const blob = new Blob([E.archive.json], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = E.order.code + '-bundle.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } },
};

async function dispatch(name, arg) {
  const a = ACTIONS[name];
  if (!a) return;
  try {
    if (a.roles && !a.roles.includes(role)) {
      throw new ApiError(403, 'FORBIDDEN_ROLE', `${roleName(role)} cannot call '${name}'. Allowed: ${a.roles.map(roleName).join(', ')}.`);
    }
    const r = a.run(arg);
    if (r instanceof Promise) await r;
    render();
  } catch (e) { showErr(e); }
}

function btn(label, act, roles, { arg, cls = '' } = {}) {
  const a = arg !== undefined ? ` data-arg="${esc(arg)}"` : '';
  if (!roles || roles.includes(role)) return `<button class="act ${cls}" data-act="${act}"${a}>${label}</button>`;
  return `<button class="act locked" data-act="${act}"${a} title="Click to see the API refuse it">${label} <span class="r">${roles.map(roleName).join('/')} only</span></button>`;
}

// ---------- who acts next ----------
function nextHint() {
  const s = E.state, c = E.company;
  if (!s) return c.verificationStatus === 'pending_approval'
    ? { r: 'admin', t: 'High-risk company waits in the Ops approval queue' }
    : { r: 'buyer', t: 'Complete company profile, then run KYB and sanctions screening' };
  switch (s) {
    case 'VERIFIED': return { r: 'buyer', t: 'Search HS-eligible goods, compare landed cost, shortlist a seller' };
    case 'SHORTLISTED': return { r: 'buyer', t: 'Choose the route: request a sample (3A) or go direct to bulk RFQ (3B)' };
    case 'SAMPLE_REQUESTED': return E.sample.status === 'requested' ? { r: 'seller', t: 'Ship the sample with a tracking number' } : { r: 'system', t: 'Tracking webhook will confirm delivery and start the 14-day timer' };
    case 'SAMPLE_DELIVERED': return { r: 'buyer', t: `Decide on the sample within ${E.rules.sampleDecisionDays} days: accept, accept with changes or reject` };
    case 'SAMPLE_DECIDED': return { r: 'buyer', t: 'Create the bulk RFQ, prefilled from the approved sample and requested changes' };
    case 'RFQ_OPEN': case 'NEGOTIATING': {
      if (E.contract) { const miss = ['buyer', 'seller'].find(x => !E.contract.signatures[x]); return { r: miss, t: `E-sign the contract and proforma (${roleName(miss)} signature pending)` }; }
      const other = E.latest().authorRole === 'buyer' ? 'seller' : 'buyer';
      return { r: other, t: `Counter-offer or accept v${E.latest().versionNumber}` };
    }
    case 'SIGNED': return { r: 'seller', t: 'Upload trade documents against the Order ID' };
    case 'DOCS_PENDING': {
      if (E.checklist().some(t => !E.docs[t])) return { r: 'seller', t: 'Upload every document on the corridor checklist' };
      if (!E.comparison) return { r: 'system', t: 'Run the 3-way comparison (contract vs invoice vs packing list vs B/L)' };
      return { r: 'seller', t: 'Mismatch found: seller uploads a corrected document, or Ops waives it', warn: true };
    }
    case 'DOCS_COMPARED': return { r: 'buyer', t: E.payment ? 'Fund the payment using the mode written in the contract' : 'Lock the FX rate, then fund the payment' };
    case 'PAY_SECURED': return { r: 'system', t: 'Funds held. Container gate-in and departure come from the tracking adapter' };
    case 'IN_TRANSIT': {
      if (!E.filing) return { r: 'broker', t: 'Customs broker files the Bill of Entry from the verified packet' };
      if (E.milestones.length < 6) return { r: 'system', t: 'Next tracking event from the shipment adapter' };
      if (E.filing.status !== 'cleared') return { r: 'broker', t: 'Customs broker marks the goods cleared (out of charge)' };
      return { r: 'seller', t: 'Record proof of delivery. Watch the 72/48/24h demurrage alerts with +6h / +1 day' };
    }
    case 'DELIVERED': return { r: 'buyer', t: `Inspect within ${E.rules.inspectionDays} days: accept or raise a dispute` };
    case 'DISPUTED': return { r: 'admin', t: 'Payout is locked. Ops arbitrates the dispute and agreed deduction', warn: true };
    case 'ACCEPTED': return { r: 'admin', t: 'Run pre-payout checks and instruct the net payout' };
    case 'SETTLED': return { r: !E.ratings.buyer ? 'buyer' : !E.ratings.seller ? 'seller' : 'admin', t: !E.ratings.buyer || !E.ratings.seller ? 'Rate each other. Scorecards and trust levels update' : 'Seal the order bundle into write-once storage' };
    case 'CLOSED': return { r: null, t: 'Order closed and sealed. Download the bundle or try to delete it.' };
  }
}

function curStep() {
  if (!E.state) return 1;
  return E.stateObj().step;
}

// ---------- step panels ----------
const head = (n, title, ids, desc, img) =>
  (img ? `<div class="banner-img" style="background-image:url(assets/img/${img})"><span>STEP ${n}</span></div>` : '') +
  `<h3>${title} <span class="ids">${ids}</span></h3><p class="desc">${desc}</p>`;

const P = {};
P[1] = () => {
  const c = E.company;
  const st = c.verificationStatus;
  const tag = st === 'verified' ? '<span class="tag ok">VERIFIED</span>' : st === 'pending_approval' ? '<span class="tag warn">PENDING OPS</span>' : '<span class="tag">DRAFT</span>';
  return head(1, 'Company onboarding &amp; KYB', 'BR-01..03 / TR-01..03', 'Multi-step registration: company, UBOs (1:N), licences (1:N), bank accounts (1:N). Screening adapter sends company + UBOs to KYB &amp; sanctions, stores the response, assigns risk tier and trust level.', 'paperwork.jpg') + `
  <div class="grid2">
    <div class="box"><h4>Company ${tag}</h4><dl class="kv">
      <dt>Legal name</dt><dd>${esc(c.legalName)}</dd><dt>CIN</dt><dd>${c.regNo}</dd><dt>Country</dt><dd>${c.country}</dd>
      <dt>Risk tier</dt><dd>${c.riskTier ? `<span class="tag ${c.riskTier === 'High' ? 'bad' : 'ok'}">${c.riskTier}</span>` : '-'}</dd>
      <dt>Trust level</dt><dd><span class="tag teal">${c.trustLevel}</span></dd>
      <dt>Licence</dt><dd>${c.licences[0].type} ${c.licences[0].no}</dd><dt>Licensed HS ch.</dt><dd>${c.licences[0].chapters}</dd>
      <dt>Bank</dt><dd>${c.banks[0].bank} ${c.banks[0].acct}</dd></dl></div>
    <div class="box"><h4>Ultimate beneficial owners <span class="muted">${c.ubos.length}</span></h4>
      <table class="t"><tr><th>Name</th><th>Nat.</th><th class="num">Share</th></tr>
      ${c.ubos.map(u => `<tr class="${['IR', 'KP', 'SY', 'RU'].includes(u.nationality) ? 'bad' : ''}"><td>${esc(u.name)}</td><td>${u.nationality}</td><td class="num">${u.share}%</td></tr>`).join('')}</table>
      ${!E.state && st === 'draft' ? `<div class="row" style="margin-top:10px">
        <label class="f">UBO name<input id="uboName" value="${esc(UI.uboName)}" placeholder="e.g. Karan Shah"></label>
        <label class="f" style="max-width:90px">Nat.<select id="uboNat">${['IN', 'AE', 'SG', 'GB', 'IR'].map(x => `<option ${x === UI.uboNat ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="f" style="max-width:80px">Share %<input id="uboShare" type="number" value="${UI.uboShare}"></label></div>
        <div class="actions">${btn('Add UBO', 'addUbo', ['buyer'], { cls: 'sec' })}<small class="muted">Tip: add an IR national to see the High-risk path</small></div>` : ''}
    </div>
  </div>
  <div class="actions">
    ${!E.state && st === 'draft' ? btn('Run KYB &amp; sanctions screening', 'kyb', ['buyer']) : ''}
    ${st === 'pending_approval' ? btn('Approve High-risk company', 'approveKyb', ['admin']) : ''}
  </div>
  ${c.kyb ? `<div class="box" style="margin-top:14px"><h4>KYB adapter response</h4><pre class="json">${esc(JSON.stringify(c.kyb, null, 2))}</pre></div>` : ''}
  ${st === 'verified' ? '<p class="done-note">Verified at company level, so the buyer can run many orders at once without re-KYB.</p>' : ''}`;
};

P[2] = () => {
  const res = searchProducts(UI.search, IMPORT_RULES, E.rules.rankWeights);
  const sel = PRODUCTS.find(p => p.id === UI.selected) || res.items[0];
  const lc = sel ? landedCost(sel, UI.qty, UI.corridor, UI.cur, E.rules.platformFeePct) : null;
  const open = ['VERIFIED', 'SHORTLISTED'].includes(E.state);
  return head(2, 'Find goods: HS filter &amp; landed cost', 'BR-04..07 / TR-04..07', 'Eligibility runs at query time against the buyer\'s import licence and the HS legality matrix. Ineligible listings never leave the API. Sellers are ranked by RuleConfig weights.', 'warehouse-yellow.jpg') + `
  <div class="row">
    <label class="f">Search<input id="search" value="${esc(UI.search)}" placeholder="cotton, 8504, VoltGrid..."></label>
    <label class="f" style="max-width:120px">Quantity<input id="qty" type="number" value="${UI.qty}"></label>
    <label class="f">Corridor<select id="corridor">${Object.entries(CORRIDORS).map(([k, v]) => `<option value="${k}" ${k === UI.corridor ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <label class="f" style="max-width:100px">Currency<select id="cur">${Object.keys(CURRENCIES).map(k => `<option ${k === UI.cur ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
  </div>
  <div class="grid2" style="margin-top:14px">
    <div><div class="list">${res.items.map(p => `
      <div class="prod ${p.id === sel?.id ? 'sel' : ''}" data-act="select" data-arg="${p.id}" role="button" tabindex="0">
        <div><b>${esc(p.name)}</b><div class="meta">${esc(p.seller)} &middot; ${p.origin} &middot; HS ${p.hs} &middot; MOQ ${num(p.moq)} ${p.unit}</div>
        <div class="meta"><span class="mono">${money(p.price, p.cur)}/${p.unit}</span> &middot; rating ${p.rating} &middot; on-time ${Math.round(p.onTime * 100)}% &middot; <span class="tag teal">${p.trust}</span></div></div>
        <div class="score">${p.score}<small>rank score</small></div></div>`).join('') || '<div class="empty">No eligible products match</div>'}</div>
      <p class="hidden-note">${res.meta.filteredAtQueryTime} listings filtered out at query time (HS 4012 used tyres, HS 8517.14 satellite handsets: restricted for this buyer)</p>
    </div>
    <div class="box"><h4>Landed cost estimator <span class="tag">${UI.cur}</span></h4>
      ${lc ? `<dl class="kv"><dt>Goods</dt><dd>${money(lc.goods, UI.cur)}</dd><dt>Ocean freight</dt><dd>${money(lc.freight, UI.cur)}</dd>
      <dt>Insurance 0.5%</dt><dd>${money(lc.insurance, UI.cur)}</dd><dt>Import duty (ch. ${sel.hs.slice(0, 2)})</dt><dd>${money(lc.duty, UI.cur)}</dd>
      <dt>Platform fee ${E.rules.platformFeePct}%</dt><dd>${money(lc.platformFee, UI.cur)}</dd>
      <dt><b>Landed total</b></dt><dd><b>${money(lc.total, UI.cur)}</b></dd><dt>Per ${sel.unit}</dt><dd>${money(lc.perUnit, UI.cur)}</dd><dt>Transit</dt><dd>${lc.days} days</dd></dl>
      ${UI.qty < sel.moq ? `<p class="hidden-note">Below MOQ ${num(sel.moq)} ${sel.unit}</p>` : ''}` : ''}
      <div class="actions">${open ? btn('Add to shortlist', 'shortlist', ['buyer']) : '<span class="tag ok">Shortlist locked: route chosen</span>'}</div>
      ${E.shortlist.length ? `<h4 style="margin-top:14px">Shortlist</h4><ul class="checklist">${E.shortlist.map(s => { const p = PRODUCTS.find(x => x.id === s.productId); return `<li><span class="ck on"></span>${esc(p.name)}<span class="tag">${s.id}</span></li>`; }).join('')}</ul>` : ''}
    </div>
  </div>`;
};

P[3] = () => {
  const s = E.sample;
  let body = '';
  if (E.state === 'SHORTLISTED') {
    body = `<div class="choice">
      <div class="box"><span class="tag warn">3A</span><b>Request a sample</b><small class="muted">Seller ships a tracked sample. A ${E.rules.sampleDecisionDays}-day decision timer starts at delivery. RFQ is prefilled from the approved sample.</small>
        <div class="actions">${btn('Request sample', 'sample', ['buyer'])}</div></div>
      <div class="box"><span class="tag teal">3B</span><b>Go direct to bulk RFQ</b><small class="muted">Skip the sample. Rule 2: the API rejects this unless the buyer explicitly confirms the skip.</small>
        <div class="actions">${btn('Direct RFQ', 'directOpen', ['buyer'], { cls: 'sec' })}<button class="link" data-act="directNoConfirm">Call API without confirmation</button></div></div></div>`;
  } else if (E.route === 'direct') {
    body = `<div class="box"><h4>Route 3B: direct</h4><dl class="kv"><dt>sample_skipped</dt><dd>true</dd><dt>Confirmed by</dt><dd>Buyer, explicit dialog</dd><dt>RFQ</dt><dd>${E.rfq?.id}</dd></dl></div><p class="done-note">Direct route confirmed. Moved to negotiation.</p>`;
  } else if (s) {
    const steps = ['requested', 'shipped', 'delivered'];
    const t = E.timers.sample;
    body = `<div class="grid2"><div class="box"><h4>SampleOrder ${s.id} <span class="tag">${s.status}</span></h4>
      <ul class="ms">${steps.map((x, i) => `<li class="${steps.indexOf(s.status) >= i ? 'done' : ''}"><span>${x[0].toUpperCase() + x.slice(1)}</span><small>${i === 1 && s.trackingRef ? s.trackingRef : ''}</small></li>`).join('')}</ul>
      <div class="actions">
        ${s.status === 'requested' ? btn('Ship sample (DHL tracked)', 'shipSample', ['seller']) : ''}
        ${s.status === 'shipped' ? btn('Simulate tracking webhook: delivered', 'deliverSample', ANY, { cls: 'sec' }) : ''}
      </div></div>
      <div class="box"><h4>Timer 1: sample decision</h4>
      ${t ? `<div class="countdown">${s.decision ? 'decided' : dur(t.dueAt - E.now)}</div><div class="bar"><i style="width:${Math.min(100, (E.now - t.startedAt) / (t.dueAt - t.startedAt) * 100)}%"></i></div>
      <small class="muted">Started ${when(t.startedAt)}<br>Due ${when(t.dueAt)}. On expiry: ${E.rules.sampleExpiryAction.replace(/_/g, ' ')}</small>` : '<small class="muted">Starts when tracking confirms delivery.</small>'}
      </div></div>`;
    if (E.state === 'SAMPLE_DELIVERED') {
      body += `<div class="box" style="margin-top:14px"><h4>Buyer decision + evidence</h4>
        <div class="row">${['Accept', 'Accept with changes', 'Reject'].map(d => `<label class="check" style="margin:0"><input type="radio" name="dec" value="${d}" ${UI.decision === d ? 'checked' : ''}> ${d}</label>`).join('')}</div>
        ${UI.decision === 'Accept with changes' ? `<label class="f" style="margin-top:10px">Requested changes<textarea id="changes" rows="2">${esc(UI.changes)}</textarea></label>` : ''}
        <label class="f" style="margin-top:10px">Photos / test reports<input type="file" id="files" multiple accept="image/*,.pdf"></label>
        <small class="muted">${UI.files.length ? UI.files.map(esc).join(', ') : 'No files picked: demo will attach sample_photo_01.jpg + gsm_test_report.pdf'}</small>
        <div class="actions">${btn('Submit decision', 'decide', ['buyer'])}</div></div>`;
    }
    if (s.decision) body += `<div class="box" style="margin-top:14px"><h4>Decision</h4><dl class="kv"><dt>Decision</dt><dd>${s.decision}</dd><dt>Changes</dt><dd>${esc(s.requestedChanges || '-')}</dd><dt>Evidence</dt><dd>${s.evidenceFiles.map(esc).join(', ') || '-'}</dd><dt>At</dt><dd>${when(s.decidedAt)}</dd></dl></div>`;
  } else body = '<div class="empty">Shortlist a product first.</div>';
  return head(3, 'Route: sample (3A) or direct (3B)', 'BR-08..13 / TR-08..11', 'Shortlist action creates either a SampleOrder or a direct bulk RFQ. Both branches meet again at negotiation.', 'handover.jpg') + body;
};

P[4] = () => {
  let body = '';
  if (E.state === 'SAMPLE_DECIDED' && !E.rfq) {
    body = `<div class="box"><h4>Ready to create RFQ</h4><p class="muted" style="margin:0">Prefill source: approved sample ${E.sample.id} + requested changes "${esc(E.sample.requestedChanges || 'none')}".</p>
      <div class="actions">${btn('Create bulk RFQ', 'createRfq', ['buyer'])}</div></div>`;
  } else if (E.rfq) {
    const vs = E.rfq.versions;
    body = `<div class="box"><h4>OfferVersions <span class="tag teal">immutable</span></h4><div class="versions">${vs.map((v, i) => {
      const ch = i ? diffVersions(vs[i - 1], v) : [];
      const f = (k, txt) => ch.includes(k) ? `<span class="chg">${txt}</span>` : txt;
      return `<div class="ver ${i === vs.length - 1 ? 'last' : ''}"><span class="vn">v${v.versionNumber}</span>
        <div>${f('unitPrice', money(v.unitPrice, v.currency) + '/m')} &middot; ${f('qty', num(v.qty) + ' m')} &middot; ${f('incoterm', v.incoterm)} &middot; ${f('paymentMode', v.paymentMode)} &middot; ${f('leadDays', v.leadDays + 'd')}
        <br><small class="muted">by ${roleName(v.authorRole)} &middot; ${when(v.createdAt)}${i === 0 ? ' &middot; ' + esc(v.notes) : ''}</small></div>
        <div>${i < vs.length - 1 ? `<button class="link" data-act="editOld" data-arg="${v.versionNumber}">Edit</button>` : ''}</div></div>`;
    }).join('')}</div></div>`;
    if (!E.contract) {
      const l = E.latest(); const b = qtyBounds(l.qty, E.rules.qtyTolerancePct);
      body += `<div class="box" style="margin-top:14px"><h4>Counter-offer as ${roleName(role)}</h4>
        <div class="row"><label class="f">Unit price (${l.currency})<input id="oPrice" type="number" step="0.01" value="${l.unitPrice}"></label>
        <label class="f">Qty (m)<input id="oQty" type="number" value="${l.qty}"></label>
        <label class="f">Incoterm<select id="oInco">${Object.keys(INCOTERMS).map(k => `<option ${k === l.incoterm ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label class="f">Payment mode<select id="oMode">${PAYMENT_MODES.map(m => `<option value="${m.key}" ${m.key === l.paymentMode ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
        <label class="f">Lead days<input id="oLead" type="number" value="${l.leadDays}"></label></div>
        <small class="muted">+-${E.rules.qtyTolerancePct}% tolerance on ${num(l.qty)} m: minQty ${num(b.minQty)} / maxQty ${num(b.maxQty)}</small>
        <div class="actions">${btn('Send counter-offer', 'counter', ['buyer', 'seller'], { cls: 'sec' })}${btn(`Accept v${l.versionNumber}`, 'accept', ['buyer', 'seller'])}</div></div>`;
    } else {
      const c = E.contract;
      const tol = checkTolerance(c.qty, UI.tolQty, E.rules.qtyTolerancePct);
      body += `<div class="grid2" style="margin-top:14px"><div class="doc-paper">
        ${E.order ? `<div class="stamp">${E.order.code}</div>` : ''}
        <h5>Proforma Invoice &amp; Sales Contract</h5><div class="dp-meta">${c.id} &middot; from ${E.rfq.id} v${c.acceptedOfferVersionId}</div>
        <table><tr><td>Seller</td><td>Saigon Textile Co.</td></tr><tr><td>Buyer</td><td>Mehta Imports Pvt Ltd</td></tr>
        <tr><td>Goods</td><td>${esc(E.product.name)} (HS ${E.product.hs})</td></tr><tr><td>Quantity</td><td>${num(c.qty)} m</td></tr>
        <tr><td>Tolerance +-${E.rules.qtyTolerancePct}%</td><td>${num(c.minQty)} - ${num(c.maxQty)} m</td></tr>
        <tr><td>Unit price</td><td>${money(c.unitPrice, c.currency)}</td></tr><tr><td>Total</td><td><b>${money(c.total, c.currency)}</b></td></tr>
        <tr><td>Incoterm</td><td>${c.incoterm} Ho Chi Minh</td></tr><tr><td>Payment mode</td><td>${c.paymentMode}</td></tr></table>
        <div class="sigs">${['buyer', 'seller'].map(r => `<div class="sig">${c.signatures[r] ? `<div class="ink">${r === 'buyer' ? 'R. Mehta' : 'T. Nguyen'}</div>${when(c.signatures[r].at)}` : ''}<br>${ROLES[r].label} signature</div>`).join('')}</div>
      </div>
      <div class="box"><h4>Dual e-signature</h4>
        <ul class="checklist">${['buyer', 'seller'].map(r => `<li><span class="ck ${c.signatures[r] ? 'on' : ''}"></span>${ROLES[r].company}<span class="tag ${c.signatures[r] ? 'ok' : ''}">${c.signatures[r] ? 'signed' : 'pending'}</span></li>`).join('')}</ul>
        <div class="actions">${!E.order ? btn(`Sign as ${roleName(['buyer', 'seller'].includes(role) ? role : 'buyer')}`, 'sign', ['buyer', 'seller']) : ''}</div>
        ${E.order ? `<p class="done-note">Order ID <span class="mono">${E.order.code}</span> created and carried by every record.</p>` : ''}
        <h4 style="margin-top:16px">Rule 3: tolerance check</h4>
        <div class="row"><label class="f">Shipped qty<input id="tolQty" type="number" value="${UI.tolQty}"></label>
        <div><span class="tag ${tol.ok ? 'ok' : 'bad'}" id="tolRes">${tol.ok ? 'WITHIN +-' + E.rules.qtyTolerancePct + '%' : 'REJECTED: outside bounds'}</span></div></div>
      </div></div>`;
    }
  } else body = '<div class="empty">Negotiation opens after the route step.</div>';
  return head(4, 'Negotiate, contract, e-sign', 'BR-14..18 / TR-12..17', 'Every counter-offer is a new immutable OfferVersion (v1 is the RFQ itself, so direct acceptance works). Accepted terms generate the proforma + contract; two e-signatures create the master Order ID.', 'signing.jpg') + body;
};

P[5] = () => {
  if (!E.order) return head(5, 'Documents &amp; 3-way match', 'BR-19..21 / TR-18..20', 'Corridor checklist, uploads linked to Order ID, field extraction and comparison.') + '<div class="empty">Opens after the contract is signed.</div>';
  const list = E.checklist(), cmp = E.comparison;
  return head(5, 'Documents &amp; 3-way match', 'BR-19..21 / TR-18..20', `Checklist generated for corridor VN -> IN. Seller uploads against ${E.order.code}. The comparison service extracts key fields and compares contract, invoice, packing list and B/L.`, 'port-cranes.jpg') + `
  <div class="grid2"><div class="box"><h4>Checklist VN -> IN <span class="muted">${list.filter(t => E.docs[t]).length}/${list.length}</span></h4>
    <ul class="checklist">${list.map(t => `<li><span class="ck ${E.docs[t] ? 'on' : ''}"></span>${t}${E.docs[t] ? `<span class="tag ok mono">${E.docs[t].file}</span>` : (E.state === 'SIGNED' || E.state === 'DOCS_PENDING') ? btn('Upload', 'upload', ['seller'], { arg: t, cls: 'sec' }) : ''}</li>`).join('')}</ul>
    <div class="actions">${list.some(t => !E.docs[t]) ? btn('Upload all', 'uploadAll', ['seller']) : ''}${E.state === 'DOCS_PENDING' && list.every(t => E.docs[t]) && !cmp ? btn('Run 3-way comparison', 'compare', ANY) : ''}</div></div>
  <div class="box"><h4>Comparison ${cmp ? (cmp.mismatches && !cmp.waived ? `<span class="tag bad">${cmp.mismatches} MISMATCH</span>` : cmp.waived ? '<span class="tag warn">WAIVED BY OPS</span>' : '<span class="tag ok">MATCHED</span>') : ''}</h4>
    ${cmp ? `<div class="scroll-x"><table class="t"><tr><th>Field</th><th>Contract</th><th>Invoice</th><th>Packing</th><th>B/L</th></tr>
    ${cmp.rows.map(r => `<tr class="${r.match ? '' : 'bad'}"><td>${r.field}</td>${['po', 'invoice', 'packing', 'bl'].map(k => `<td class="num ${r[k] !== r.po ? 'cell-bad' : ''}">${typeof r[k] === 'number' ? num(r[k]) : r[k]}</td>`).join('')}</tr>`).join('')}</table></div>
    ${cmp.mismatches && !cmp.waived && E.state === 'DOCS_PENDING' ? `<p class="hidden-note">RuleConfig: ${E.rules.docMismatch.replace(/_/g, ' ')}</p><div class="actions">${btn('Upload corrected Packing List', 'reupload', ['seller'])}${btn('Waive mismatch', 'waive', ['admin'], { cls: 'sec' })}</div>` : ''}` : '<div class="empty">Run after all documents are uploaded.</div>'}
  </div></div>
  ${E.stateIndex() >= E.stateIndex('DOCS_COMPARED') ? '<p class="done-note">Documents cleared. Payment step unlocked.</p>' : ''}`;
};

P[6] = () => {
  if (!E.contract || E.stateIndex() < E.stateIndex('DOCS_COMPARED')) return head(6, 'Pay: mode, FX lock, escrow', 'BR-22..25 / TR-21..24', '') + '<div class="empty">Opens after documents are compared.</div>';
  const c = E.contract, pay = E.payment;
  const q = E.fxQuote(UI.fxCur, true);
  return head(6, 'Pay: mode, FX lock, escrow', 'BR-22..25 / TR-21..24', `All 6 payment modes supported. Rule 4: payment must follow the mode on the signed contract (<b>${c.paymentMode}</b>). Rule 5: open_account is refused unless buyer trust is ${E.rules.openAccountMinTrust} (buyer is ${E.company.trustLevel}).`, 'ship-berth.jpg') + `
  <div class="box"><h4>Payment modes <small class="muted">click any mode to call the API</small></h4><div class="modes">${PAYMENT_MODES.map(m => {
    const ok = E.canUseMode(m.key);
    return `<button class="mode ${ok.ok ? 'ok' : 'no'}" data-act="fund" data-arg="${m.key}"><b>${m.label}</b><small>${ok.ok ? 'contract mode' : esc(ok.code)}</small></button>`;
  }).join('')}</div></div>
  <div class="grid2" style="margin-top:14px">
    <div class="box"><h4>FX rate lock</h4>
      <div class="row"><label class="f">Buyer pays in<select id="fxCur" ${pay ? 'disabled' : ''}>${Object.keys(CURRENCIES).filter(k => k !== c.currency).map(k => `<option ${k === (pay?.source || UI.fxCur) ? 'selected' : ''}>${k}</option>`).join('')}</select></label></div>
      <dl class="kv" style="margin-top:10px"><dt>${pay ? 'Locked rate' : 'Live quote'}</dt><dd>${pay ? `${c.currency}/${pay.source} ${pay.lockedFxRate}` : `${q.pair} ${q.rate}`}</dd>
      <dt>Contract total</dt><dd>${money(c.total, c.currency)}</dd><dt>Buyer amount</dt><dd>${money(pay ? pay.amountSource : c.total * q.rate, pay?.source || UI.fxCur)}</dd>
      ${pay ? `<dt>Locked at</dt><dd>${when(pay.lockedAt)}</dd>` : ''}</dl>
      <div class="actions">${!pay ? btn('Lock FX rate', 'fxLock', ['buyer']) : '<span class="tag ok">FX LOCKED, saved on Payment</span>'}</div></div>
    <div class="box"><h4>Payment partner (escrow)</h4>
      ${pay?.status === 'held' || pay?.status === 'released' ? `<dl class="kv"><dt>Status</dt><dd><span class="tag ok">${pay.status.toUpperCase()}</span></dd><dt>Partner ref</dt><dd>${pay.partnerRef}</dd><dt>Held (minor units)</dt><dd>${num(pay.heldMinor)} ${c.currency} cents</dd><dt>Mode</dt><dd>${pay.mode}</dd></dl>`
        : `<p class="muted" style="margin:0 0 10px;font-size:13px">RBI-licensed partner collects and holds funds. The platform never holds buyer money.</p>${btn(`Fund ${c.paymentMode} via partner`, 'fund', ['buyer'], { arg: c.paymentMode })}`}
    </div></div>`;
};

P[7] = () => {
  if (!E.payment || E.stateIndex() < E.stateIndex('PAY_SECURED')) return head(7, 'Ship: tasks, customs, tracking, alerts', 'BR-26..29 / TR-25..28', '') + '<div class="empty">Opens after payment is secured.</div>';
  const ft = E.timers.freeTime;
  return head(7, 'Ship: tasks, customs, tracking, alerts', 'BR-26..29 / TR-25..28', `Incoterm ${E.contract.incoterm} auto-assigns freight, insurance and customs tasks. Broker adapter files and returns clearance. Tracking adapter fills the milestone timeline. Scheduler fires demurrage alerts at ${E.rules.alertHours.join(' / ')}h.`, 'truck.jpg') + `
  <div class="grid2">
    <div class="box"><h4>Incoterm task map: ${E.contract.incoterm}</h4><table class="t"><tr><th>Task</th><th>Owner</th><th>Status</th><th></th></tr>
      ${E.tasks.map(t => `<tr><td>${t.category}</td><td>${roleName(t.party)}</td><td><span class="tag ${t.status === 'done' ? 'ok' : t.status === 'filed' ? 'warn' : ''}">${t.status}</span>${t.brokerRef ? `<br><small class="mono muted">${t.brokerRef}</small>` : ''}</td>
      <td>${t.status === 'open' && t.category !== 'import customs' ? btn('Done', 'task', [t.party], { arg: t.id, cls: 'sec' }) : ''}</td></tr>`).join('')}</table></div>
    <div class="box"><h4>Customs broker <span class="tag">${E.filing ? E.filing.status : 'not filed'}</span></h4>
      <dl class="kv"><dt>Broker</dt><dd>Nhava Sheva Clearing LLP</dd><dt>Packet</dt><dd>${Object.keys(E.docs).length} verified docs</dd><dt>Bill of Entry</dt><dd>${E.filing?.ref || '-'}</dd></dl>
      <div class="actions">${!E.filing ? btn('Submit filing', 'brokerFile', ['broker']) : E.filing.status !== 'cleared' ? btn('Mark cleared (out of charge)', 'brokerClear', ['broker']) : '<span class="tag ok">CLEARED</span>'}</div></div>
  </div>
  <div class="grid2" style="margin-top:14px">
    <div class="box"><h4>Shipment milestones <span class="mono muted">MSCU 482190-7</span></h4>
      <ul class="ms">${TradeEngine.MILESTONES.map(([code, desc], i) => { const m = E.milestones[i]; return `<li class="${m ? 'done' : ''}"><span>${desc}</span><small>${m ? when(m.at) : ''}</small></li>`; }).join('')}</ul>
      <div class="actions">${E.milestones.length < 6 && E.stateIndex() <= E.stateIndex('IN_TRANSIT') ? btn('Next tracking event (webhook)', 'milestone', ANY, { cls: 'sec' }) : ''}
      ${E.state === 'IN_TRANSIT' ? btn('Record proof of delivery', 'pod', ['seller']) : ''}</div></div>
    <div class="box"><h4>Timer 2: demurrage &amp; detention</h4>
      ${ft ? `<div class="countdown">${E.delivery ? 'stopped at POD' : dur(ft.endsAt - E.now)}</div><small class="muted">Free time ends ${when(ft.endsAt)}</small>
      <div class="row" style="margin-top:10px">${E.rules.alertHours.map(h => `<span class="tag ${E.firedAlerts.has('dem-' + h) ? (h <= 24 ? 'bad' : 'warn') : ''}">${h}h ${E.firedAlerts.has('dem-' + h) ? 'SENT' : 'pending'}</span>`).join('')}</div>
      <small class="muted">Use +6h / +1 day in the top bar to fire alerts. Each fires once (dedupe key per order + threshold).</small>`
        : '<small class="muted">Starts when the container is discharged at Nhava Sheva.</small>'}
    </div></div>`;
};

P[8] = () => {
  const d = E.delivery;
  if (!d) return head(8, 'Deliver: POD, 7-day inspection, dispute', 'BR-30..32 / TR-29..31', '') + '<div class="empty">Opens after proof of delivery.</div>';
  const t = E.timers.inspection, total = t.endsAt - t.startedAt;
  return head(8, 'Deliver: POD, 7-day inspection, dispute', 'BR-30..32 / TR-29..31', 'Rule 7: the inspection window starts exactly at the POD timestamp. Buyer accepts or raises a dispute (dispute_open = true). Rule 8: an open dispute locks the payout.', 'warehouse.jpg') + `
  <div class="grid2"><div class="box"><h4>Proof of delivery</h4><dl class="kv"><dt>POD file</dt><dd>${d.podFile}</dd><dt>deliveredAt</dt><dd>${when(d.deliveredAt)}</dd><dt>inspectionEndsAt</dt><dd>${when(d.inspectionEndsAt)}</dd><dt>dispute_open</dt><dd><span class="tag ${d.disputeOpenFlag ? 'bad' : 'ok'}">${d.disputeOpenFlag}</span></dd><dt>Outcome</dt><dd>${d.outcome || 'awaiting buyer'}</dd></dl></div>
  <div class="box"><h4>Timer 3: inspection window</h4><div class="countdown">${E.state === 'DELIVERED' ? dur(t.endsAt - E.now) : d.outcome}</div>
    <div class="bar ${d.disputeOpenFlag ? 'red' : ''}"><i style="width:${Math.min(100, (Math.min(E.now, t.endsAt) - t.startedAt) / total * 100)}%"></i></div>
    <small class="muted">No response by end: ${E.rules.inspectionNoResponse.replace(/_/g, ' ')}</small></div></div>
  ${E.state === 'DELIVERED' ? `<div class="box" style="margin-top:14px"><h4>Buyer inspection</h4>
    <div class="row"><label class="f">Dispute reason<select id="disputeReason">${['Shade variation on 2 rolls', 'Short shipment', 'GSM below contract', 'Damaged in transit'].map(r => `<option ${r === UI.disputeReason ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
    <label class="f" style="max-width:160px">Claim (${E.contract.currency})<input id="claim" type="number" value="${UI.claim}"></label></div>
    <div class="actions">${btn('Accept delivery', 'acceptDelivery', ['buyer'])}${btn('Raise dispute', 'dispute', ['buyer'], { cls: 'danger' })}</div></div>` : ''}
  ${E.dispute ? `<div class="box" style="margin-top:14px;border-color:${E.dispute.status === 'open' ? 'var(--red)' : 'var(--line)'}"><h4>Dispute ${E.dispute.id} <span class="tag ${E.dispute.status === 'open' ? 'bad' : 'ok'}">${E.dispute.status}</span></h4>
    <dl class="kv"><dt>Reason</dt><dd>${esc(E.dispute.reason)}</dd><dt>Claim</dt><dd>${money(E.dispute.claim, E.contract.currency)}</dd>${E.dispute.resolution ? `<dt>Agreed deduction</dt><dd>${money(E.dispute.resolution.deduction, E.contract.currency)}</dd>` : ''}</dl>
    ${E.dispute.status === 'open' ? `<div class="row" style="margin-top:10px"><label class="f" style="max-width:200px">Agreed deduction<input id="deduction" type="number" value="${UI.deduction}"></label></div>
    <div class="actions">${btn('Resolve with deduction', 'arbitrate', ['admin'])}${btn('Try payout now', 'payoutTry', ['admin'], { cls: 'danger' })}</div>` : ''}</div>` : ''}`;
};

P[9] = () => {
  if (!['ACCEPTED', 'SETTLED', 'CLOSED'].includes(E.state)) return head(9, 'Settle: checks, net payout, ledger', 'BR-33..35 / TR-32..34', '') + `<div class="empty">${E.state === 'DISPUTED' ? 'Blocked: dispute_open = true' : 'Opens after delivery is accepted.'}</div>`;
  const p = E.computePayout(), chk = E.prePayoutChecks();
  return head(9, 'Settle: checks, net payout, ledger', 'BR-33..35 / TR-32..34', 'Mandatory pre-payout checks, then net payout = agreed - fees - FX adjustment - agreed deductions. Instruction is idempotent: same key, same result, never paid twice.', 'ship-sea.jpg') + `
  <div class="grid2"><div class="box"><h4>Pre-payout checks <span class="muted">${chk.filter(c => c.ok).length}/${chk.length}</span></h4>
    <ul class="checklist">${chk.map(c => `<li><span class="ck ${c.ok ? 'on' : 'bad'}"></span>${c.name}</li>`).join('')}</ul></div>
  <div class="box"><h4>Net payout</h4><dl class="kv"><dt>Agreed</dt><dd>${money(p.agreed, p.currency)}</dd><dt>- Platform fee ${E.rules.platformFeePct}%</dt><dd>${money(p.fees, p.currency)}</dd><dt>- FX adjustment</dt><dd>${money(p.fxAdjustment, p.currency)}</dd><dt>- Agreed deductions</dt><dd>${money(p.deductions, p.currency)}</dd><dt><b>= Net to seller</b></dt><dd><b>${money(p.net, p.currency)}</b></dd><dt>Idempotency key</dt><dd>payout-${E.order.code}</dd></dl>
    <div class="actions">${btn(E.payout ? 'Instruct payout again' : 'Instruct payout', 'payout', ['admin'], { cls: E.payout ? 'sec' : '' })}${E.payout ? '<small class="muted">Click again: the API replays, nothing is paid twice.</small>' : ''}</div></div></div>
  ${E.ledger.length ? `<div class="box" style="margin-top:14px"><h4>Double-entry ledger</h4><div class="scroll-x">${ledgerTable()}</div></div>` : ''}`;
};

P[10] = () => {
  if (!['SETTLED', 'CLOSED'].includes(E.state)) return head(10, 'Close: ratings &amp; WORM archive', 'BR-36..38 / TR-35..37', '') + '<div class="empty">Opens after settlement.</div>';
  const sc = E.company.scorecard;
  const stars = (r) => `<div class="stars">${[1, 2, 3, 4, 5].map(n => `<button class="star ${E.ratings[r]?.score >= n ? 'on' : ''}" ${E.ratings[r] || E.state === 'CLOSED' ? 'disabled' : ''} data-act="rate" data-arg="${n}" aria-label="${n} stars">&#9733;</button>`).join('')}</div>`;
  const a = E.archive;
  return head(10, 'Close: ratings &amp; WORM archive', 'BR-36..38 / TR-35..37', 'Mutual ratings update scorecards and recalculate trust levels. The full order bundle is hashed and written once to Object-Lock storage.', 'port-aerial.jpg') + `
  <div class="grid2"><div class="box"><h4>Mutual ratings</h4>
    <dl class="kv"><dt>Buyer rates seller</dt><dd>${stars('buyer')}</dd><dt>Seller rates buyer</dt><dd>${stars('seller')}</dd></dl>
    <small class="muted">Switch role to rate as ${role === 'buyer' ? 'Seller' : 'Buyer'}. Stars only work for the active role.</small>
    <h4 style="margin-top:14px">Buyer scorecard</h4><dl class="kv"><dt>Completed orders</dt><dd>${sc.orders}</dd><dt>Avg rating</dt><dd>${sc.rating}</dd><dt>Trust level</dt><dd><span class="tag teal">${E.company.trustLevel}</span></dd></dl></div>
  <div class="box"><h4>Write-once archive ${a ? '<span class="tag warn">SEALED</span>' : ''}</h4>
    ${a ? `<dl class="kv"><dt>URI</dt><dd>${a.uri}</dd><dt>SHA-256</dt><dd>${a.sha256}</dd><dt>Object Lock</dt><dd>${a.objectLock}</dd><dt>Retain until</dt><dd>${a.retainUntil}</dd><dt>archivedAt</dt><dd>${when(a.archivedAt)}</dd></dl>
      <div class="actions">${btn('Download bundle (.json)', 'download', ANY, { cls: 'sec' })}${btn('Try to delete archive', 'deleteArchive', ANY, { cls: 'danger' })}</div>
      <p class="done-note">Order closed. 17 of 17 states complete.</p>`
      : `<p class="muted" style="font-size:13px;margin:0 0 10px">Bundle: contract, ${E.rfq.versions.length} offer versions, ${Object.keys(E.docs).length} documents, comparison, payment, ${E.milestones.length} milestones, delivery, ${E.dispute ? 'dispute, ' : ''}payout, ${E.ledger.length} ledger lines, ratings, ${E.history.length} state changes.</p>${btn('Seal &amp; archive to WORM', 'archive', ['admin'])}`}
  </div></div>`;
};

function ledgerTable() {
  const tot = E.ledger.reduce((a, l) => ({ d: a.d + l.debit, c: a.c + l.credit }), { d: 0, c: 0 });
  return `<table class="t"><tr><th>Order</th><th>Account</th><th class="num">Debit</th><th class="num">Credit</th></tr>
  ${E.ledger.map(l => `<tr><td class="mono">${l.ref}</td><td>${l.account}</td><td class="num">${l.debit ? money(l.debit, l.cur) : ''}</td><td class="num">${l.credit ? money(l.credit, l.cur) : ''}</td></tr>`).join('')}
  <tr class="hi"><td></td><td><b>Balanced</b></td><td class="num"><b>${money(tot.d, E.ledger[0].cur)}</b></td><td class="num"><b>${money(tot.c, E.ledger[0].cur)}</b></td></tr></table>`;
}

// ---------- other tabs ----------
function tabRules() {
  const R = E.rules, dis = role === 'admin' ? '' : 'disabled';
  const num = (k, l, step = 1) => `<label class="f">${l}<input type="number" step="${step}" data-rule="${k}" value="${R[k]}" ${dis}></label>`;
  const sel = (k, l, opts) => `<label class="f">${l}<select data-rule="${k}" ${dis}>${opts.map(o => `<option ${o === R[k] ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
  const chk = (k, l) => `<label class="check" style="margin:0"><input type="checkbox" data-rule="${k}" ${R[k] ? 'checked' : ''} ${dis}> ${l}</label>`;
  return `<h3>RuleConfig <span class="ids">Section 10: 13 pending client rules</span></h3>
  <p class="desc">Rules still waiting for sign-off are parameters, not hard code. Ops edits them here, every change is audited, and the engine uses the new value at once.</p>
  ${role !== 'admin' ? '<div class="hint warn"><b>403</b> Read-only: only Platform Ops can edit RuleConfig. <button class="link who" data-role="admin">Switch to Platform Ops</button></div>' : ''}
  <div class="grid3">
    <div class="box"><h4>Sample (3A)</h4>${num('sampleDecisionDays', 'Decision window (days)')}${sel('sampleExpiryAction', 'On expiry', ['remind_then_reject', 'auto_accept'])}<div style="margin-top:8px">${chk('postRejectDirectAllowed', 'Direct order allowed after reject')}</div></div>
    <div class="box"><h4>Contract &amp; pay</h4>${num('qtyTolerancePct', 'Qty tolerance (+-%)')}${sel('openAccountMinTrust', 'open_account needs trust', ['L1', 'L2', 'L3'])}${num('platformFeePct', 'Platform fee %', 0.1)}</div>
    <div class="box"><h4>Risk &amp; docs</h4>${chk('highRiskNeedsApprover', 'High-risk needs Ops approver')}<div style="margin-top:8px">${sel('docMismatch', 'Doc mismatch', ['block_unless_waived', 'warn_only'])}</div><div style="margin-top:8px">${chk('blSlotRequired', 'Bill of Lading slot required')}</div></div>
    <div class="box"><h4>Timers</h4><label class="f">Demurrage alert hours<input data-rule="alertHours" value="${R.alertHours.join(',')}" ${dis}></label>${num('inspectionDays', 'Inspection window (days)')}${sel('inspectionNoResponse', 'No response', ['auto_accept', 'escalate_to_ops'])}</div>
    <div class="box" style="grid-column:span 2"><h4>Seller ranking weights</h4><div class="row">${Object.entries(R.rankWeights).map(([k, v]) => `<label class="f">${k}<input type="number" step="0.05" data-weight="${k}" value="${v}" ${dis}></label>`).join('')}</div><small class="muted">Change a weight, then open step 2 to see the ranking re-order.</small></div>
  </div>`;
}

function tables() {
  const one = x => (x ? 1 : 0);
  return [
    ['Company', 1, E.company, '1, 10'], ['Product', PRODUCTS.length, PRODUCTS, '2'], ['ShortlistItem', E.shortlist.length, E.shortlist, '3'],
    ['SampleOrder', one(E.sample), E.sample, '3A'], ['RFQ', one(E.rfq), E.rfq && { ...E.rfq, versions: undefined }, '3B, 4'], ['OfferVersion', E.rfq?.versions.length || 0, E.rfq?.versions, '4'],
    ['ContractAndProforma', one(E.contract), E.contract, '4'], ['Order', one(E.order), E.order && { ...E.order, tradeState: E.state }, '4+'], ['TradeDocument', Object.keys(E.docs).length, E.docs, '5'],
    ['Payment', one(E.payment), E.payment, '6'], ['LogisticsTask', E.tasks.length, E.tasks, '7'], ['ShipmentMilestone', E.milestones.length, E.milestones, '7'],
    ['Delivery', one(E.delivery), E.delivery, '8'], ['PayoutAndLedgerEntry', E.ledger.length, { payout: E.payout, entries: E.ledger }, '9'], ['RatingAndScorecard', Object.keys(E.ratings).length, { ratings: E.ratings, scorecard: E.company.scorecard }, '10'],
    ['ArchiveRecord', one(E.archive), E.archive && { ...E.archive, json: `(${E.archive.json.length} bytes)` }, '10'], ['AuditLog', E.audit.length, E.audit.slice(0, 15), 'All'], ['RuleConfig', Object.keys(E.rules).length, E.rules, 'All'],
  ];
}
function tabData() {
  const T = tables(), s = T.find(t => t[0] === UI.dataSel) || T[7];
  return `<h3>Data model <span class="ids">16 core tables + AuditLog + RuleConfig</span></h3><p class="desc">Live rows created by this order. Click a table to inspect the record exactly as the API would return it.</p>
  <div class="grid2"><div class="box"><table class="t"><tr><th>#</th><th>Table</th><th>Step</th><th class="num">Rows</th></tr>
  ${T.map((t, i) => `<tr class="${t[0] === s[0] ? 'hi' : ''}" data-table="${t[0]}" style="cursor:pointer"><td class="mono muted">${i < 16 ? i + 1 : '+'}</td><td>${t[0]}</td><td class="muted">${t[3]}</td><td class="num">${t[1]}</td></tr>`).join('')}</table></div>
  <div class="box"><h4>${s[0]}</h4><pre class="json" style="max-height:560px">${esc(JSON.stringify(s[2] ?? null, null, 2))}</pre></div></div>`;
}
function tabLedger() {
  const p = E.contract ? E.computePayout() : null;
  return `<h3>Ledger &amp; payments <span class="ids">PayoutAndLedgerEntry</span></h3><p class="desc">Every money movement is a balanced double-entry line linked to the Order ID. Amounts are stored in minor units per currency.</p>
  ${p ? `<div class="box"><h4>Payout formula</h4><p class="mono" style="margin:0">${money(p.agreed, p.currency)} - ${money(p.fees, p.currency)} - ${money(p.fxAdjustment, p.currency)} - ${money(p.deductions, p.currency)} = <b style="color:var(--teal)">${money(p.net, p.currency)}</b></p></div>` : ''}
  <div class="box" style="margin-top:14px"><h4>Entries</h4>${E.ledger.length ? `<div class="scroll-x">${ledgerTable()}</div>` : '<div class="empty">No ledger lines yet. They post at settlement (step 9).</div>'}</div>
  ${E.payment ? `<div class="box" style="margin-top:14px"><h4>Payment record</h4><pre class="json">${esc(JSON.stringify(E.payment, null, 2))}</pre></div>` : ''}`;
}
function tabAdapters() {
  const names = [['kyb_sanctions', 'KYB &amp; sanctions'], ['shipment_tracking', 'Shipment tracking'], ['e_signature', 'E-signature'], ['fx_rate', 'FX rate source'], ['payment_partner', 'Payment partner'], ['customs_broker', 'Customs broker'], ['notification', 'Notifications'], ['worm_storage', 'WORM storage']];
  return `<h3>8 external adapters <span class="ids">sandbox now, live later</span></h3><p class="desc">Each vendor sits behind one interface. Today they run in sandbox mode. When your vendor keys and docs arrive, only the adapter changes, not the core.</p>
  <div class="grid2"><div class="box"><table class="t"><tr><th>#</th><th>Adapter</th><th>Mode</th><th class="num">Calls</th></tr>
  ${names.map(([k, l], i) => `<tr><td class="mono muted">${i + 1}</td><td>${l}</td><td><span class="tag teal">SANDBOX</span></td><td class="num">${E.adapterLog.filter(a => a.name === k).length}</td></tr>`).join('')}</table></div>
  <div class="box"><h4>Latest calls</h4>${E.adapterLog.length ? `<pre class="json" style="max-height:520px">${esc(E.adapterLog.slice(0, 10).map(a => `// ${a.name}  ${when(a.at)}\n> ${JSON.stringify(a.request)}\n< ${JSON.stringify(a.response)}`).join('\n\n'))}</pre>` : '<div class="empty">No calls yet.</div>'}</div></div>`;
}

// ---------- render ----------
function render() {
  const act = document.activeElement, aid = act?.id, sel = act && 'selectionStart' in act ? act.selectionStart : null;
  const cs = curStep();
  const vs = viewStep && viewStep <= cs ? viewStep : cs;

  // roles
  const h = nextHint();
  $('#roles').innerHTML = Object.entries(ROLES).map(([k, r]) => `<button class="role ${k === role ? 'on' : ''} ${h?.r === k && k !== role ? 'needed' : ''}" data-role="${k}"><i></i>${r.label}</button>`).join('');
  $('#clock').textContent = when(E.now);

  // hint
  const hint = $('#hint');
  hint.className = 'hint' + (h?.warn ? ' warn' : '');
  hint.innerHTML = `<b>Next</b><span>${h.t}</span>${h.r && h.r !== 'system' && h.r !== role ? `<button class="act sec who" data-role="${h.r}">Switch to ${roleName(h.r)}</button>` : h.r === 'system' ? '<span class="tag who">system / adapter</span>' : h.r ? `<span class="tag teal who">you are ${roleName(role)}</span>` : ''}`;
  hint.style.display = tab === 'workspace' ? '' : 'none';

  // steps bar
  $('#stepsBar').style.display = tab === 'workspace' ? '' : 'none';
  $('#stepsBar').innerHTML = STEPS.map(s => `<button class="sb ${s.n < cs || E.state === 'CLOSED' ? 'done' : ''} ${s.n === cs && E.state !== 'CLOSED' ? 'cur' : ''} ${s.n === vs ? 'view' : ''}" data-step="${s.n}" ${s.n > cs ? 'disabled' : ''}><b>${s.n}</b>${s.title}</button>`).join('');

  // tabs
  $$('#tabs .tab').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
  $('#panel').innerHTML = tab === 'workspace' ? P[vs]() : tab === 'rules' ? tabRules() : tab === 'data' ? tabData() : tab === 'ledger' ? tabLedger() : tabAdapters();

  // timeline
  const si = E.stateIndex();
  const disputedSeen = E.history.some(x => x.to === 'DISPUTED');
  $('#states').innerHTML = STATES.map((s, i) => {
    let cls = '';
    if (s.key === 'DISPUTED') cls = 'branch ' + (E.state === 'DISPUTED' ? 'cur' : disputedSeen ? 'done' : '');
    else if (E.state === s.key) cls = 'cur';
    else if (si > i || (E.state === 'DISPUTED' && i <= E.stateIndex('DELIVERED')) || E.history.some(x => x.to === s.key)) cls = 'done';
    if (E.route === 'direct' && ['SAMPLE_REQUESTED', 'SAMPLE_DELIVERED', 'SAMPLE_DECIDED'].includes(s.key)) cls = 'skip';
    if (E.state === 'CLOSED') cls = s.key === 'DISPUTED' && !disputedSeen ? 'branch skip' : cls.includes('skip') ? cls : (s.key === 'DISPUTED' ? 'branch done' : 'done');
    return `<li class="${cls}"><span class="b">${s.n}</span>${s.label}<span class="g">${s.step}</span></li>`;
  }).join('');
  $('#orderCode').textContent = E.order ? 'Order ' + E.order.code : 'Order ID after e-sign';
  const pill = $('#statePill');
  pill.textContent = E.state ? E.stateObj().label : (E.company.verificationStatus === 'pending_approval' ? 'KYB pending Ops' : 'Onboarding');
  pill.className = 'pill' + (E.state === 'DISPUTED' ? ' red' : '');

  renderSide();
  renderOutside();

  if (aid) { const el = document.getElementById(aid); if (el) { el.focus(); if (sel !== null && 'setSelectionRange' in el) try { el.setSelectionRange(sel, sel); } catch { } } }
}

function renderSide() {
  const T = [];
  const t = E.timers;
  if (t.sample) T.push(['14-day sample decision', E.sample.decision ? 0 : t.sample.dueAt - E.now, t.sample, E.sample.decision ? 'done' : '']);
  if (t.freeTime) T.push(['Demurrage free time', E.delivery ? 0 : t.freeTime.endsAt - E.now, t.freeTime, E.delivery ? 'stopped' : '']);
  if (t.inspection) T.push(['7-day inspection', E.state === 'DELIVERED' ? t.inspection.endsAt - E.now : 0, t.inspection, E.state === 'DELIVERED' ? '' : 'closed']);
  $('#timers').innerHTML = T.length ? T.map(([l, left, tm, st]) => {
    const tot = (tm.dueAt || tm.endsAt) - tm.startedAt, pct = st ? 100 : Math.min(100, (1 - left / tot) * 100);
    return `<div class="timer"><b>${l}<span>${st || dur(left)}</span></b><div class="bar ${st ? 'teal' : left < DAY ? 'red' : ''}"><i style="width:${pct}%"></i></div></div>`;
  }).join('') : '<small class="muted">No timer running. Timers start at sample delivery, port discharge and POD.</small>';
  $('#alerts').innerHTML = E.alerts.slice(0, 12).map(a => `<li class="${a.level}">${esc(a.text)}<small>to ${roleName(a.to)} &middot; ${when(a.at)}</small></li>`).join('') || '<li style="border:0;background:none;color:var(--dim)">No alerts</li>';
  $('#alertCount').textContent = E.alerts.length;
  const fresh = E.audit.length - lastAuditLen; lastAuditLen = E.audit.length;
  $('#audit').innerHTML = E.audit.slice(0, 40).map((a, i) => `<li class="${i < fresh ? 'new' : ''}"><span class="who">${a.actor}</span> <span class="a">${a.action}</span> ${esc(a.detail)}<small>${when(a.at)}</small></li>`).join('') || '<li>No events yet</li>';

  // mini map
  const p = progress();
  const path = $('#mmPath'), lit = $('#mmLit'), len = path.getTotalLength();
  lit.style.strokeDasharray = len; lit.style.strokeDashoffset = len * (1 - p);
  lit.setAttribute('stroke', E.state === 'DISPUTED' ? '#EF4444' : '#14B8A6');
  const pt = path.getPointAtLength(len * p);
  $('#mmBox').setAttribute('x', pt.x - 7); $('#mmBox').setAttribute('y', pt.y - 4);
  $('#mmBox').setAttribute('fill', E.state === 'DISPUTED' ? '#EF4444' : '#F59E0B');
}

function progress() {
  if (!E.state) return 0;
  const i = E.state === 'DISPUTED' ? E.stateIndex('DELIVERED') : E.stateIndex();
  const adj = i > E.stateIndex('DISPUTED') ? i - 1 : i;
  return adj / 15;
}

function renderOutside() {
  const p = progress();
  globe?.setProgress(p); globe?.setDisputed(E.state === 'DISPUTED');
  $('#globeOrder').textContent = E.order?.code || 'Order ID after e-sign';
  $('#globeState').textContent = E.state ? `${E.stateObj().n}. ${E.stateObj().label}` : 'Onboarding';
  $('#globeTag').classList.toggle('disputed', E.state === 'DISPUTED');

  globe?.setIdle(!E.state);
  const cs = curStep();
  const routeP = E.state === 'CLOSED' ? 1 : (cs - 0.5) / 10;
  const rl = $('#routeLit'); rl.style.strokeDasharray = 1000; rl.style.strokeDashoffset = 1000 * (1 - routeP);
  $$('.stop').forEach((el, i) => { el.classList.toggle('lit', i + 1 < cs || E.state === 'CLOSED'); el.classList.toggle('now', i + 1 === cs && E.state !== 'CLOSED'); });

  if (E.contract) {
    const pay = E.computePayout();
    $$('#formula [data-k]').forEach(el => { el.textContent = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(pay[el.dataset.k]); });
    $('#mfHeld').textContent = money(pay.agreed, pay.currency);
    $('#mfNet').textContent = money(pay.net, pay.currency);
    if (E.payment) { $('#mfBuyer').textContent = money(E.payment.amountSource, E.payment.source); $('#mfFx').textContent = `${pay.currency}/${E.payment.source} ${E.payment.lockedFxRate}`; }
  }
  $('#money').classList.toggle('blocked', E.state === 'DISPUTED');
  if (E.archive) { $('#sealHash').textContent = 'sha256: ' + E.archive.sha256; $('#vaultBox').classList.add('sealed'); }
  else { $('#vaultBox').classList.remove('sealed'); $('#sealHash').textContent = 'sha256: complete an order in the console to seal it'; }
}

// ---------- auto-play ----------
const SCRIPT = [
  ['buyer', 'kyb'], ['buyer', 'shortlist'], ['buyer', 'sample'], ['seller', 'shipSample'], ['seller', 'deliverSample'],
  ['buyer', 'decide', { decision: 'Accept with changes', changes: 'Softer hand feel, 125 gsm', files: ['sample_photo_01.jpg', 'gsm_test_report.pdf'] }],
  ['buyer', 'createRfq'], ['seller', 'counter', { unitPrice: 3.45, leadDays: 35 }], ['buyer', 'counter', { unitPrice: 3.3, qty: 25000, leadDays: 30 }],
  ['seller', 'accept'], ['buyer', 'sign'], ['seller', 'sign'], ['seller', 'uploadAll'], ['seller', 'compare'], ['seller', 'reupload'],
  ['buyer', 'fund', 'advance'], ['buyer', 'fxLock', 'INR'], ['buyer', 'fund', 'escrow'],
  ['seller', 'task', 'LT-3'], ['buyer', 'task', 'LT-1'], ['buyer', 'task', 'LT-2'],
  ['buyer', 'milestone'], ['buyer', 'milestone'], ['buyer', 'milestone'], ['broker', 'brokerFile'], ['broker', 'milestone'], ['broker', 'milestone'], ['broker', 'brokerClear'], ['broker', 'milestone'],
  ['buyer', 'ff', DAY + HOUR], ['buyer', 'ff', DAY], ['buyer', 'ff', DAY],
  ['seller', 'pod'], ['buyer', 'ff', 2 * DAY], ['buyer', 'dispute'], ['admin', 'payoutTry'], ['admin', 'arbitrate', 500],
  ['admin', 'payout'], ['admin', 'payout'], ['buyer', 'rate', 5], ['seller', 'rate', 5], ['admin', 'archive'],
];
async function runAutoplay() {
  if (autoplay) { autoplay.stop = true; return; }
  autoplay = { stop: false };
  $$('[data-autoplay]').forEach(b => b.classList.add('on'));
  $('#autoplayBtn').textContent = 'Stop';
  E = new TradeEngine(); lastAuditLen = 0; tab = 'workspace'; viewStep = null; render();
  document.getElementById('console').scrollIntoView({ behavior: 'smooth' });
  await wait(900);
  for (const [r, a, arg] of SCRIPT) {
    if (autoplay.stop) break;
    if (role !== r) { role = r; render(); await wait(450); }
    if (a === 'ff') { E.advance(arg); render(); } else await dispatch(a, arg);
    await wait(a === 'ff' ? 650 : 1050);
  }
  autoplay = null;
  $$('[data-autoplay]').forEach(b => b.classList.remove('on'));
  $('#autoplayBtn').textContent = 'Auto-play';
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- events ----------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act],[data-role],[data-tab],[data-step],[data-ff],[data-autoplay],[data-close],[data-table],#resetBtn,#runTests,.stop');
  if (!t) return;
  if (t.matches('[data-autoplay]')) { e.preventDefault(); runAutoplay(); return; }
  if (t.dataset.act) { e.preventDefault(); let arg = t.dataset.arg; if (arg !== undefined && /^\d+$/.test(arg) && t.dataset.act !== 'select') arg = +arg; dispatch(t.dataset.act, arg); return; }
  if (t.dataset.role) { role = t.dataset.role; render(); return; }
  if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
  if (t.dataset.step) { viewStep = +t.dataset.step; render(); return; }
  if (t.dataset.table) { UI.dataSel = t.dataset.table; render(); return; }
  if (t.dataset.ff) { E.advance(+t.dataset.ff); render(); return; }
  if (t.dataset.close !== undefined) { $('#modal').hidden = true; return; }
  if (t.id === 'resetBtn') { if (autoplay) autoplay.stop = true; E = new TradeEngine(); lastAuditLen = 0; role = 'buyer'; viewStep = null; render(); toast('ok', 'Reset', 'Fresh order. Start with KYB.'); return; }
  if (t.id === 'runTests') { runTests(); return; }
  if (t.classList.contains('stop')) { viewStep = +t.dataset.n; tab = 'workspace'; render(); document.getElementById('console').scrollIntoView({ behavior: 'smooth' }); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.prod')) e.target.click(); if (e.key === 'Escape') $('#modal').hidden = true; });

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'search') { UI.search = t.value; render(); }
  if (t.id === 'qty') { UI.qty = Math.max(1, +t.value || 1); render(); }
  if (t.id === 'uboName') UI.uboName = t.value;
  if (t.id === 'uboShare') UI.uboShare = t.value;
  if (t.id === 'changes') UI.changes = t.value;
  if (t.id === 'claim') UI.claim = t.value;
  if (t.id === 'deduction') UI.deduction = t.value;
  if (t.id === 'tolQty') {
    UI.tolQty = +t.value;
    const r = checkTolerance(E.contract.qty, UI.tolQty, E.rules.qtyTolerancePct);
    const el = $('#tolRes'); el.className = 'tag ' + (r.ok ? 'ok' : 'bad'); el.textContent = r.ok ? 'WITHIN +-' + E.rules.qtyTolerancePct + '%' : 'REJECTED: outside bounds';
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'corridor') { UI.corridor = t.value; render(); }
  if (t.id === 'cur') { UI.cur = t.value; render(); }
  if (t.id === 'uboNat') UI.uboNat = t.value;
  if (t.id === 'fxCur') { UI.fxCur = t.value; render(); }
  if (t.id === 'disputeReason') UI.disputeReason = t.value;
  if (t.name === 'dec') { UI.decision = t.value; render(); }
  if (t.id === 'files') { UI.files = [...t.files].map(f => f.name); render(); }
  if (t.dataset.rule) {
    const k = t.dataset.rule, old = E.rules[k];
    let v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? +t.value : t.value;
    if (k === 'alertHours') v = t.value.split(',').map(x => +x.trim()).filter(x => x > 0).sort((a, b) => b - a);
    E.rules[k] = v; E.log('admin', 'ruleconfig.update', `${k}: ${JSON.stringify(old)} -> ${JSON.stringify(v)}`);
    toast('ok', 'RuleConfig saved', `${k} = ${JSON.stringify(v)} (audited)`); render();
  }
  if (t.dataset.weight) { E.rules.rankWeights[t.dataset.weight] = +t.value; E.log('admin', 'ruleconfig.update', `rankWeights.${t.dataset.weight} = ${t.value}`); render(); }
});

// ---------- rule tests section ----------
const RULE_META = [
  ['Sample decision due within 14 days', '3A'], ['Direct order needs explicit sample-skip confirmation', '3B'], ['Contract quantity within +-5%', '4'],
  ['Payment follows the signed contract mode', '6'], ['open_account rejected unless trust L3', '6'], ['Demurrage alerts at 72, 48, 24 hours', '7'],
  ['7-day inspection starts exactly at POD', '8'], ['Payout blocked while a dispute is open', '9'], ['Net = agreed - fees - FX adj - deductions', '9'], ['Completed order stored write-once (WORM)', '10'],
];
function buildRules() {
  $('#ruleGrid').innerHTML = RULE_META.map(([n, s], i) => `<div class="rule" id="rule${i + 1}"><span class="n">${String(i + 1).padStart(2, '0')}</span><b>${n}</b><span class="step">Step ${s}</span><span class="res">not run yet</span></div>`).join('');
}
async function runTests() {
  $$('.rule').forEach(r => { r.classList.remove('pass', 'fail'); r.querySelector('.res').textContent = 'running...'; });
  $('#testSum').textContent = '';
  const res = runRuleTests();
  let pass = 0;
  for (const r of res) {
    await wait(260);
    const el = $('#rule' + r.n);
    el.classList.add(r.ok ? 'pass' : 'fail');
    el.querySelector('.res').textContent = r.detail;
    if (r.ok) pass++;
    $('#testSum').textContent = `${pass}/${res.length} passed`;
  }
}

// ---------- route stops ----------
function buildStops() {
  const imgs = ['paperwork.jpg', 'warehouse-yellow.jpg', 'handover.jpg', 'signing.jpg', 'port-cranes.jpg', 'ship-berth.jpg', 'truck.jpg', 'warehouse.jpg', 'ship-sea.jpg', 'port-aerial.jpg'];
  const ids = ['BR-01..03', 'BR-04..07', 'BR-08..13', 'BR-14..18', 'BR-19..21', 'BR-22..25', 'BR-26..29', 'BR-30..32', 'BR-33..35', 'BR-36..38'];
  $('#stops').innerHTML = STEPS.map((s, i) => `<li class="stop rv" data-n="${s.n}"><span class="num">${s.n}</span>
    ${imgs[i] ? `<span class="thumb" style="background-image:url(assets/img/${imgs[i]})"></span>` : `<span class="thumb" style="background:linear-gradient(135deg,#163149,#0B1B2B)"></span>`}
    <b>${s.title}</b><small>${s.sub}</small>${s.n === 3 ? '<span class="branch">3A SAMPLE / 3B DIRECT</span>' : `<span class="branch" style="color:var(--dim)">${ids[i]}</span>`}</li>`).join('');
}

// ---------- motion (every move = cargo docking or a ship sailing) ----------
function motion() {
  const nav = $('#nav');
  addEventListener('scroll', () => nav.classList.toggle('solid', scrollY > 40), { passive: true });
  if (!window.gsap) { $$('.rv').forEach(e => e.classList.remove('rv')); return; }
  gsap.registerPlugin(ScrollTrigger);
  gsap.from('.hero-copy > *', { y: 30, opacity: 0, duration: 1.1, stagger: .12, ease: 'power3.out' });
  gsap.from('.hero-globe', { opacity: 0, scale: .9, duration: 1.6, ease: 'power2.out', delay: .2 });
  gsap.to('.hero-bg', { yPercent: 12, scale: 1.08, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
  // route line sails left to right while stops dock in
  gsap.fromTo('.rl-base', { strokeDasharray: 1000, strokeDashoffset: 1000 }, { strokeDashoffset: 0, ease: 'none', scrollTrigger: { trigger: '#routeTrack', start: 'top 85%', end: 'top 35%', scrub: 1 } });
  gsap.to('.stop.rv', { opacity: 1, x: 0, duration: .9, stagger: .09, ease: 'power3.out', scrollTrigger: { trigger: '#routeTrack', start: 'top 80%' } });
  $$('section h2, section .sub, .eyebrow').forEach(el => { if (el.closest('.hero')) return; gsap.from(el, { opacity: 0, x: -24, duration: .9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 88%' } }); });
  gsap.from('.app', { y: 50, opacity: 0, duration: 1.1, ease: 'power3.out', scrollTrigger: { trigger: '.app', start: 'top 85%' } });
  gsap.from('.flow-node', { opacity: 0, x: -30, duration: .8, stagger: .15, ease: 'power3.out', scrollTrigger: { trigger: '.flow', start: 'top 80%' } });
  gsap.from('.formula > *', { opacity: 0, y: 14, duration: .6, stagger: .08, ease: 'power2.out', scrollTrigger: { trigger: '.formula', start: 'top 85%' } });
  gsap.from('.arch-card', { opacity: 0, x: -24, duration: .8, stagger: .08, ease: 'power3.out', scrollTrigger: { trigger: '.arch', start: 'top 80%' } });
  gsap.from('.vault-box', { opacity: 0, scale: .85, duration: 1.2, ease: 'power2.out', scrollTrigger: { trigger: '.seal', start: 'top 70%', onEnter: () => { if (!E.archive) { $('#vaultBox').classList.add('open'); setTimeout(() => $('#vaultBox').classList.remove('open'), 1600); } } } });
  ScrollTrigger.create({ trigger: '#rules', start: 'top 55%', once: true, onEnter: () => runTests() });
}

// ---------- boot ----------
buildStops();
buildRules();
render();
motion();
createGlobe($('#globe'), { light: matchMedia('(max-width: 700px)').matches }).then(g => { globe = g; renderOutside(); }).catch(err => console.warn('globe', err));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
