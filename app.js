// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
(() => {
  // CITIES and REGIONS come from cities.js.
  const HOME = { GBP: 0.75, USD: 1, EUR: 0.86 }; // units per US dollar, approximate
  const MAX_DIGITS = 9;

  const $ = (id) => document.getElementById(id);
  // Storage keys keep the original name so prices people have already saved aren't lost.
  const KEY = "fairprice.v1", REPORTS = "fairprice.reports.v1";

  // ---------- state ----------
  let state = { city: "bangkok", home: "GBP", item: {} };
  let savedCity = false; // false on a phone that has never picked a city, item or price
  try { const was = JSON.parse(localStorage.getItem(KEY)); savedCity = !!(was && was.city); state = { ...state, ...was }; } catch {}
  // A shared link like bule.life/?city=lombok&item=scooter opens that city and item.
  const params = new URLSearchParams(location.search);
  const linked = params.get("city");
  if (CITIES[linked]) {
    state.city = linked;
    const it = params.get("item");
    if (it && CITIES[linked].items.some(i => i.id === it)) state.item[linked] = it;
  }

  // ---------- guess the city, on a phone that hasn't picked one ----------
  // The phone's clock setting says roughly where it is, with no location prompt and nothing sent anywhere.
  // Each time zone maps to one city. A new city needs its zone added here, or it's never guessed.
  // Browsers still report some zones by an older name (Calcutta, Saigon, Katmandu), so both are listed.
  const ZONES = {
    "Africa/Cairo": "cairo", "Africa/Casablanca": "marrakech", "Africa/Nairobi": "nairobi",
    "Africa/Dar_es_Salaam": "zanzibar", "Africa/Johannesburg": "capetown",
    "America/Lima": "cusco", "America/Mexico_City": "mexicocity", "America/Sao_Paulo": "rio", "America/Bogota": "cartagena",
    "Asia/Makassar": "lombok", "Asia/Ujung_Pandang": "lombok", // Bali too: Lombok is where most Bule travellers are
    "Asia/Bangkok": "bangkok", // Hanoi and Siem Reap too on some phones: see ZONE_LANGS
    "Asia/Ho_Chi_Minh": "hanoi", "Asia/Saigon": "hanoi", "Asia/Phnom_Penh": "siemreap",
    "Asia/Kolkata": "delhi", "Asia/Calcutta": "delhi", "Asia/Kathmandu": "kathmandu", "Asia/Katmandu": "kathmandu",
    "Asia/Colombo": "colombo", "Asia/Kuala_Lumpur": "kualalumpur", "Asia/Manila": "manila", "Asia/Dubai": "dubai",
    "Asia/Shanghai": "beijing", "Europe/Istanbul": "istanbul", "Asia/Istanbul": "istanbul",
    "Europe/Rome": "rome", "Europe/Athens": "athens", "Europe/Lisbon": "lisbon", "Pacific/Fiji": "nadi",
  };
  // Where one zone covers several cities, the phone's language can settle it.
  const ZONE_LANGS = { "Asia/Bangkok": { vi: "hanoi", km: "siemreap" } };
  function guessCity(zone, langs) {
    const byLang = ZONE_LANGS[zone] || {};
    const lang = (langs || []).map(l => String(l).toLowerCase().split("-")[0]).find(l => byLang[l]);
    const id = (lang && byLang[lang]) || ZONES[zone];
    return CITIES[id] ? id : null;
  }
  // "shown:lombok" while the hint is up, then "kept" or "changed". "none" when the time zone matched no city.
  const GUESS = "bule.guess.v1";
  const guessEvent = (result, extra) => { if (typeof gtag === "function") gtag("event", "city_guess", { result, ...extra }); };
  let guessed = null; // the guessed city, until the traveller keeps it or changes it
  if (!savedCity && !CITIES[linked]) {
    let was = null, zone = "";
    try { was = localStorage.getItem(GUESS); zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
    const id = guessCity(zone, navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]);
    if (id) { state.city = guessed = id; }
    // Counted once per phone and guess, not on every open.
    const now = id ? "shown:" + id : "none";
    if (was !== now && was !== "kept" && was !== "changed") {
      guessEvent(id ? "guessed" : "none", id ? { city_id: id } : {});
      try { localStorage.setItem(GUESS, now); } catch {}
    }
  }
  // The guess is settled the first time they use the app (kept) or pick another city (changed).
  function settleGuess(result, to) {
    if (!guessed) return;
    guessEvent(result, to ? { city_id: guessed, to } : { city_id: guessed });
    guessed = null;
    try { localStorage.setItem(GUESS, result); } catch {}
    save(); renderGuess();
  }
  function renderGuess() {
    $("guess").hidden = !guessed;
    if (guessed) $("guess-text").textContent = `We guessed ${city().name}.`;
  }

  if (!CITIES[state.city]) state.city = "bangkok";
  if (!HOME[state.home]) state.home = "GBP";
  let reports = [];
  try { reports = JSON.parse(localStorage.getItem(REPORTS)) || []; } catch {}
  const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); localStorage.setItem(REPORTS, JSON.stringify(reports)); };

  // ---------- savings and trips (the rules are in trips.js) ----------
  // Kept on this phone only, like the prices you add. A saving is stored on its "I paid" record in `reports`
  // (in the city's own money), so "Remove my prices for this city" removes those savings too.
  // `checks` are recent checked prices waiting for an "I paid", `trip` is the trip now, and `ended` the last one.
  const TRIP = "bule.trip.v1";
  let trip = null, ended = null, checks = [];
  try { ({ trip = null, ended = null, checks = [] } = JSON.parse(localStorage.getItem(TRIP)) || {}); } catch {}
  let suggest = null; // a trip that just ended (30 days with no activity), offered as a card once
  const saveTrip = () => { try { localStorage.setItem(TRIP, JSON.stringify({ trip, ended, checks })); } catch {} };
  function endTrip(old) {
    if (!old) return;
    const done = { ...old, end: old.last };
    // Only a trip that saved something gets a card. It's offered once: on screen now, never on a later open.
    if (BuleTrips.savings(reports, done) > 0) ended = suggest = done;
  }
  // A check or a payment in `id`: it joins the trip (adding the city if it's new), or after 30 quiet days starts a new one.
  function tripActivity(id, now) {
    const r = BuleTrips.touch(trip, id, now);
    endTrip(r.ended); trip = r.trip;
  }
  if (BuleTrips.expired(trip, Date.now())) { endTrip(trip); trip = null; saveTrip(); }

  // ---------- shared prices (see config.js) ----------
  const STATS = "bule.stats.v1", OUTBOX = "bule.outbox.v1", DEVICE = "bule.device.v1";
  const sharing = typeof SHARING !== "undefined" && SHARING.url && SHARING.anonKey;
  const MIN_PRICES = (sharing && SHARING.minPrices) || 10;
  let stats = {};   // "city/item" -> { n, p25, median, p75, last_at }
  let outbox = [];  // prices waiting to be sent, kept until we're online
  try { stats = JSON.parse(localStorage.getItem(STATS)) || {}; } catch {}
  // A price held back by the "Paid less?" nudge when the app was closed goes as it is now (see releaseHeld).
  try { outbox = BuleTrips.release(JSON.parse(localStorage.getItem(OUTBOX)) || []); } catch {}
  let device = localStorage.getItem(DEVICE);
  if (!device) {
    device = crypto.randomUUID ? crypto.randomUUID()
      : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
    localStorage.setItem(DEVICE, device);
  }

  // Once enough travellers have added prices, their middle half replaces the sample range.
  function withStats(it) {
    const st = stats[state.city + "/" + it.id];
    if (!st || st.n < MIN_PRICES || !(st.p75 > 0)) return { ...it, shared: st ? st.n : 0 };
    let low = st.p25, high = st.p75;
    if (high - low < high * 0.1) { low = st.median * 0.9; high = st.median * 1.1; } // everyone paid the same: allow a little room
    const r = (v) => city().decimals ? Math.round(v * 100) / 100 : Math.round(v);
    return { ...it, low: r(low), high: Math.max(r(high), r(low) + (city().decimals ? 0.01 : 1)), shared: st.n, live: true, last: st.last_at };
  }

  let digits = ""; // what's been punched into the keypad
  let lastVerdict = "empty";

  // Usage counts, through account.js. Only what happened, never the price typed.
  const track = (event, extra) => window.BuleAccount && BuleAccount.track(event, extra);
  // Counts a price check once the keypad has been left alone for a moment, so each digit isn't a check.
  // The same settled check is kept on the phone as a possible quote for "I paid", and counted in the trip.
  let checkTimer = null, lastChecked = "", justPaid = "";
  function trackCheck(it, verdict) {
    clearTimeout(checkTimer);
    if (!verdict) return;
    const key = `${state.city}/${it.id}/${digits}`, cityId = state.city, price = Number(digits);
    if (key !== justPaid) justPaid = "";
    checkTimer = setTimeout(() => {
      if (key === lastChecked) return;
      lastChecked = key;
      track("check", { city_id: cityId, item_id: it.id, detail: verdict });
      // The price just recorded with "I paid" is still on the keypad: that's not a new quote.
      if (key === justPaid) return;
      const now = Date.now();
      checks = BuleTrips.addCheck(checks, { city: cityId, item: it.id, price, at: now });
      tripActivity(cityId, now); trip.checks++;
      saveTrip(); renderTrip();
    }, 2500);
  }

  const city = () => CITIES[state.city];
  const item = () => withStats(city().items.find(i => i.id === state.item[state.city]) || city().items[0]);
  const mine = (itemId) => reports.filter(r => r.city === state.city && r.item === itemId).map(r => r.price);

  // ---------- formatting ----------
  const num = (v) => {
    const cents = city().decimals && Math.round(v * 100) % 100 !== 0;
    return new Intl.NumberFormat("en-GB", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }).format(v);
  };
  // No conversion needed when the city already uses your money, like euros in Rome.
  const sameMoney = () => city().cur === state.home;
  const local = (v) => `${num(v)} ${city().unit}`;
  const range = (it) => `${num(it.low)} to ${num(it.high)} ${city().unit}`;
  const homeFmt = (amt) => {
    const d = amt < 20 ? 2 : 0;
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: state.home, minimumFractionDigits: d, maximumFractionDigits: d }).format(amt);
  };
  const home = (v) => homeFmt(v * city().toUSD * HOME[state.home]);
  // An amount from any city (like a trip's savings) in your own money, the same way as "About £3.20".
  const homeAmt = (v, id) => { const c = CITIES[id] || city(); return c.cur === state.home ? v : v * c.toUSD * HOME[state.home]; };
  const homeIn = (v, id) => homeFmt(homeAmt(v, id));
  // A trip's savings in your money: each city's savings converted, then added up.
  const tripAmount = (t) => Object.entries(BuleTrips.savedByCity(reports, t)).reduce((s, [id, v]) => s + homeAmt(v, id), 0);
  const roundTo = (v) => { const s = city().step; return Math.max(s, Math.round(Math.round(v / s) * s * 100) / 100); };

  // ---------- the verdict ----------
  // Thresholds: under 85% of low is suspiciously cheap, up to high is fair, up to 1.5x high is a bit high.
  function judge(it, q) {
    const extra = sameMoney() ? local(q - it.high) : home(q - it.high);
    const bargain = [
      { label: "Offer", v: roundTo(it.low) },
      { label: "Settle at", v: roundTo((it.low + it.high) / 2) },
      { label: "Walk away above", v: it.high },
    ];
    if (q < it.low * 0.85) return { state: "cheap", word: "Cheap.",
      advice: "Below the usual range. Check what's included, and agree the currency and the quantity before you pay." };
    if (q <= it.high) return { state: "fair", word: "Fair.",
      advice: it.haggle ? "Within the usual range. Pay it, or ask once for a little off." : "Within the usual range. Go ahead." };
    if (q <= it.high * 1.5) return it.haggle
      ? { state: "high", word: "A bit high.", advice: `About ${extra} more than usual. Bargain it down.`, move: bargain }
      : { state: "high", word: "A bit high.", advice: `About ${extra} more than usual, and this is normally a fixed price. ${it.tip || "Ask to see a menu or price list."}` };
    return it.haggle
      ? { state: "over", word: "Way over.", advice: `About ${extra} more than usual. Bargain hard, or walk away. There's usually another seller nearby.`, move: bargain }
      : { state: "over", word: "Way over.", advice: `About ${extra} more than usual, and this is normally a fixed price. Don't pay this. ${it.tip || "Try somewhere else."}` };
  }

  // ---------- render ----------
  function renderCity() {
    const c = city();
    $("city-nm").textContent = c.name;
    renderGuess();
    $("home").value = state.home;
    $("list-h").textContent = `Usual prices in ${c.name}`;
    renderPhrases();
    $("city-tip").textContent = c.tip;
    $("alerts-panel").hidden = !(c.alerts && c.alerts.length);
    $("alerts").innerHTML = (c.alerts || []).map(a => `<li>${esc(a)}</li>`).join("");
    renderPartners();
    renderUseful();
    renderPad();
    renderList();
    renderCheck();
    renderTrip();
  }

  // "What to say" shows the first TOP_PHRASES, and the rest under "Show all".
  const TOP_PHRASES = 5;
  let allPhrases = false;
  function renderPhrases() {
    const c = city(), all = c.phrases;
    $("phrases").innerHTML = (allPhrases ? all : all.slice(0, TOP_PHRASES)).map(p =>
      `<li class="phrase"><span class="say" lang="${c.lang}">${p.say}</span><span class="means">${p.means}</span></li>`).join("");
    const more = $("more-phrases");
    more.hidden = all.length <= TOP_PHRASES;
    more.setAttribute("aria-expanded", allPhrases);
    more.textContent = allPhrases ? `Show the top ${TOP_PHRASES} only` : `Show all ${all.length} phrases`;
  }

  // Businesses that recommend Bule, from data/partners.csv. Shuffled, so no partner is always at the top.
  // Paid featured listings (FEATURED_PARTNERS in config.js) come first, with a photo, and say that they're paid.
  // With that switched off, a featured row shows as a free listing. Partners only ever appear in this list:
  // nothing here is read by judge(), so paying can't change a price or a verdict.
  const esc = (s) => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
  const featuredOn = typeof FEATURED_PARTNERS !== "undefined" && FEATURED_PARTNERS === true;
  function renderPartners() {
    const list = ((typeof PARTNERS !== "undefined" && PARTNERS[state.city]) || []).slice();
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    const paid = (p) => featuredOn && p.featured === true;
    list.sort((a, b) => paid(b) - paid(a)); // featured first; the shuffle still decides the order within each group
    $("partners-link").hidden = !list.length;
    $("partners-note").textContent = `Local businesses in ${city().name} that recommend Bule. They never change our prices.` +
      (list.some(paid) ? " Featured listings are marked." : "");
    $("partners").innerHTML = list.map(p => paid(p) ? `
      <li><a class="partner featured" href="${esc(p.link)}" target="_blank" rel="sponsored noopener" data-name="${esc(p.name)}" data-tier="featured">
        ${p.photo ? `<img class="photo" src="${esc(p.photo)}" alt="" loading="lazy">` : ""}
        <span class="tag">Featured</span>
        <span class="nm">${esc(p.name)}</span>
        <span class="what">${esc(p.what)}</span>
        <span class="line">${esc(p.about || p.line)}</span>
        ${p.code ? `<span class="deal">Deal code <b>${esc(p.code)}</b></span>` : ""}
      </a></li>` : `
      <li><a class="partner" href="${esc(p.link)}" target="_blank" rel="sponsored noopener" data-name="${esc(p.name)}">
        <span class="nm">${esc(p.name)}</span>
        <span class="what">${esc(p.what)}</span>
        <span class="line">${esc(p.line)}</span>
      </a></li>`).join("");
  }

  function renderCheck() {
    const it = item();
    const q = digits ? Number(digits) : 0;
    const [whole, frac] = digits.split(".");

    $("item-nm").textContent = it.name;
    $("item-sub").textContent = it.unit;

    // Entry readout
    const entry = $("entry-wrap");
    $("entry").textContent = !digits ? "0"
      : new Intl.NumberFormat("en-GB").format(Number(whole || 0)) + (frac !== undefined ? "." + frac : "");
    $("entry-cur").textContent = city().unit;
    $("entry-home").textContent = q && !sameMoney() ? `About ${home(q)}` : "";
    entry.toggleAttribute("data-empty", !q && !digits);

    // Scale. Zones match the verdict thresholds.
    const max = Math.max(it.high * 2.2, q * 1.08);
    const pos = (v) => Math.min(100, (v / max) * 100);
    const edges = [0, it.low * 0.85, it.high, it.high * 1.5, max];
    $("zones").innerHTML = ["cheap", "fair", "high", "over"]
      .map((z, i) => `<i class="z-${z}" style="width:${pos(edges[i + 1]) - pos(edges[i])}%"></i>`).join("");
    const my = mine(it.id);
    $("mine-dots").innerHTML = my.map(p => `<span style="left:${pos(p)}%"></span>`).join("");
    $("scale-key").textContent = `Usually ${range(it)}` + (sameMoney() ? "." : `, about ${home(it.low)} to ${home(it.high)}.`) +
      (my.length ? ` You've paid ${my.map(num).join(", ")}.` : "");
    $("source").textContent = source(it);
    $("source").dataset.live = it.live ? "yes" : it.checked ? "checked" : "no";

    // Verdict
    const verdict = $("verdict"), needle = $("needle"), move = $("move");
    const v = q ? judge(it, q) : null;
    const next = v ? v.state : "empty";
    verdict.dataset.state = next;
    $("word").textContent = v ? v.word : "How much?";
    $("advice").textContent = v ? v.advice : "Punch in the price they asked for.";
    move.hidden = !(v && v.move);
    move.innerHTML = v && v.move ? v.move.map(m => `<span><small>${m.label}</small><b>${num(m.v)}</b></span>`).join("") : "";
    $("offer-btn").hidden = !(v && v.move); // only when there's something to bargain: never for fixed prices
    needle.hidden = !q;
    if (q) needle.style.left = pos(q) + "%";
    if (next !== lastVerdict && next !== "empty") {
      verdict.classList.remove("pop"); void verdict.offsetWidth; verdict.classList.add("pop");
    }
    lastVerdict = next;
    trackCheck(it, v && v.state);

    // After a verdict: add it as what you paid, or share it
    $("after").hidden = !v;
    $("bought").textContent = q ? `I paid ${local(q)}` : "";

    // Add-what-you-paid button follows the keypad
    const paid = $("paid-btn");
    paid.disabled = !q;
    paid.textContent = q ? `Add ${local(q)} as what I paid` : "Type a price first";
  }

  const monthYear = (d) => { const t = new Date(d); return isNaN(t) ? d : t.toLocaleDateString("en-GB", { month: "long", year: "numeric" }); };
  function source(it) {
    if (it.live) {
      const when = new Date(it.last).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      return `Based on ${it.shared} traveller prices, latest ${when}.`;
    }
    if (it.checked) return `Checked by a local scout, ${monthYear(it.checked)}.` + (it.shared ? ` ${it.shared} traveller ${it.shared === 1 ? "price" : "prices"} added too.` : "");
    if (sharing && it.shared) return `Sample price. ${it.shared} of ${MIN_PRICES} traveller prices needed to replace it.`;
    return "Sample price, not yet checked.";
  }

  // The list shows the first TOP items in items.csv until someone asks for the rest.
  const TOP = 5;
  let showAll = false;
  function renderList() {
    const cur = item().id, all = city().items;
    $("prices").innerHTML = (showAll ? all : all.slice(0, TOP)).map(withStats).map(it => `
      <li><button class="row" type="button" data-id="${it.id}" aria-current="${it.id === cur}">
        <span class="nm">${it.name}</span>
        <span class="rng">${num(it.low)} to ${num(it.high)}</span>
        <span class="how ${it.haggle ? "haggle" : ""}">${it.haggle ? "Haggle" : "Usually fixed"}${it.live ? `, ${it.shared} prices` : ""}${it.checked ? `, <span class="ok">checked</span>` : ""}</span>
        <span class="hm">${sameMoney() ? "" : `${home(it.low)} to ${home(it.high)}`}</span>
      </button></li>`).join("");
    const more = $("more-prices");
    more.hidden = all.length <= TOP;
    more.setAttribute("aria-expanded", showAll);
    more.textContent = showAll ? `Show the top ${TOP} only` : `Show all ${all.length} prices`;
    $("clear").hidden = !reports.some(r => r.city === state.city);
    // Only shown once a scout has checked something here, so it reads as progress rather than a gap.
    const checkedN = all.filter(i => i.checked).length;
    $("coverage").hidden = !checkedN;
    $("coverage").textContent = `${checkedN} of ${all.length} prices checked by local scouts.`;
  }

  function selectItem(id) {
    settleGuess("kept");
    state.item[state.city] = id;
    releaseHeld();
    if (city().items.findIndex(i => i.id === id) >= TOP) showAll = true; // so the chosen item is in the list
    save(); renderList(); renderCheck();
  }

  // ---------- keypad ----------
  function renderPad() {
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", city().decimals ? "." : "000", "0", "del"];
    $("pad").innerHTML = keys.map(k => k === "del"
      ? `<button class="key fn" type="button" data-k="del" aria-label="Delete. Hold to clear.">⌫</button>`
      : `<button class="key" type="button" data-k="${k}"${k === "." ? ' aria-label="Decimal point"' : ""}>${k}</button>`).join("");
  }

  function press(k) {
    settleGuess("kept");
    if (k === "del") digits = digits.slice(0, -1);
    else if (k === "clear") digits = "";
    else if (k === ".") {
      if (!city().decimals || digits.includes(".")) return;
      digits = (digits || "0") + ".";
    } else {
      if (digits.includes(".") && digits.split(".")[1].length + k.length > 2) return; // cents only
      const nextDigits = (digits + k).replace(/^0+(?=\d)/, "");
      if (nextDigits.replace(".", "").length > MAX_DIGITS) return;
      digits = nextDigits;
    }
    // The verdict card above the keypad changes height as you type. Scroll by the same amount,
    // so the keypad stays still under your finger and the next tap hits the right key.
    const before = $("pad").getBoundingClientRect().top;
    renderCheck();
    const moved = $("pad").getBoundingClientRect().top - before;
    if (moved) window.scrollBy({ top: moved, behavior: "instant" });
  }
  let holdTimer = null, held = false;
  $("pad").addEventListener("pointerdown", (e) => {
    const b = e.target.closest('[data-k="del"]'); if (!b) return;
    held = false;
    holdTimer = setTimeout(() => { held = true; press("clear"); if (navigator.vibrate) navigator.vibrate(15); }, 550);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach(t => $("pad").addEventListener(t, () => clearTimeout(holdTimer)));
  $("pad").addEventListener("click", (e) => {
    const b = e.target.closest(".key"); if (!b) return;
    if (b.dataset.k === "del" && held) { held = false; return; }
    press(b.dataset.k);
  });
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector("dialog[open]") || e.target.closest("input, select, textarea")) return;
    if (/^\d$/.test(e.key) || e.key === ".") { press(e.key); e.preventDefault(); }
    else if (e.key === "Backspace") { press("del"); e.preventDefault(); }
    else if (e.key === "Escape" && digits) { press("clear"); }
  });

  // ---------- picker sheet, for cities and items ----------
  const picker = $("picker"), pq = $("picker-q"), plist = $("picker-list");
  let pickerMode = "item", pickerOpener = null;
  const opt = (attr, id, cur, nm, sub) =>
    `<li><button type="button" ${attr}="${id}" aria-current="${id === cur}"><span class="nm">${nm}</span><span class="sub">${sub}</span></button></li>`;

  function renderPicker() {
    const term = pq.value.trim().toLowerCase();
    const has = (text) => !term || text.toLowerCase().includes(term);
    let html = "";
    if (pickerMode === "city") {
      for (const region of REGIONS) {
        const hits = Object.entries(CITIES).filter(([, c]) => c.region === region && has(c.name + " " + c.country))
          .sort(([, a], [, b]) => a.name.localeCompare(b.name));
        if (hits.length) html += `<li class="grp" role="presentation">${region}</li>` +
          hits.map(([id, c]) => opt("data-city", id, state.city, c.name, c.country)).join("");
      }
      if (!html) html = `<li class="empty">We don't have "${pq.value.replace(/[<>&"]/g, "")}" yet.</li>`;
      html += `<li class="req"><button type="button" data-request="country"><span class="nm">Request a country</span>` +
        `<span class="sub">Not on the list? Tell us where you're going.</span></button></li>`;
    } else {
      html = city().items.filter(i => has(i.name + " " + i.unit)).map(i => opt("data-id", i.id, item().id, i.name, i.unit)).join("");
      if (!html) html = `<li class="empty">Nothing matches "${pq.value.replace(/[<>&"]/g, "")}". Try a shorter word.</li>`;
      html += `<li class="req"><button type="button" data-request="price"><span class="nm">Request a price</span>` +
        `<span class="sub">Not on the list? Tell us what you're buying.</span></button></li>`;
    }
    plist.innerHTML = html;
  }
  function openPicker(mode, opener) {
    pickerMode = mode; pickerOpener = opener;
    $("picker-h").textContent = mode === "city" ? "Where are you?" : "What are you buying?";
    pq.setAttribute("aria-label", mode === "city" ? "Search cities and countries" : "Search items");
    pq.value = ""; renderPicker();
    picker.showModal();
    (plist.querySelector('[aria-current="true"]') || pq).focus();
  }
  $("item-btn").addEventListener("click", (e) => openPicker("item", e.currentTarget));
  $("city-btn").addEventListener("click", (e) => openPicker("city", e.currentTarget));
  pq.addEventListener("input", renderPicker);
  plist.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.request) {
      const term = pq.value.trim(); picker.close();
      if (b.dataset.request === "price") openPriceRequest(term); else openRequest(term);
      return;
    }
    if (b.dataset.city) setCity(b.dataset.city); else selectItem(b.dataset.id);
    picker.close();
  });
  picker.addEventListener("close", () => { if (pickerOpener) pickerOpener.focus(); });
  $("picker-x").addEventListener("click", () => picker.close());
  picker.addEventListener("click", (e) => { if (e.target === picker) picker.close(); });

  // ---------- other events ----------
  function setCity(id) {
    if (id === state.city) return;
    settleGuess("changed", id);
    state.city = id; digits = ""; lastVerdict = "empty"; showAll = false; allPhrases = false;
    releaseHeld();
    $("add-msg").textContent = "";
    save(); renderCity();
    track("city", { city_id: id });
  }
  $("guess-change").addEventListener("click", (e) => openPicker("city", e.currentTarget));
  $("guess-x").addEventListener("click", () => settleGuess("kept"));
  $("home").addEventListener("change", (e) => { state.home = e.target.value; save(); renderList(); renderCheck(); renderTrip(); });
  $("prices").addEventListener("click", (e) => {
    const row = e.target.closest(".row"); if (!row) return;
    selectItem(row.dataset.id);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (innerWidth < 900) window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  });
  $("more-prices").addEventListener("click", () => { showAll = !showAll; renderList(); });
  $("more-phrases").addEventListener("click", () => { allPhrases = !allPhrases; renderPhrases(); });
  $("partners").addEventListener("click", (e) => {
    const a = e.target.closest(".partner");
    if (a && typeof gtag === "function") gtag("event", "partner_click", { city_id: state.city, partner: a.dataset.name, tier: a.dataset.tier || "free" });
  });
  // A photo that can't load, like with no signal, is dropped, and the listing shows without it.
  $("partners").addEventListener("error", (e) => { if (e.target.matches("img.photo")) e.target.remove(); }, true);
  // ---------- "Paid less after haggling?" ----------
  // Tapping "I paid" on a price Bule called a bit high or way over usually means the quote was paid as asked,
  // or the lower price wasn't typed. One gentle line, at most once per checked price, offers to type the real one.
  // It never blocks: the payment is saved as usual, and a lower price typed next replaces it (see `amend`).
  // While the line is up, that payment's shared price waits in the outbox marked `hold`, so a quoted price that's
  // then corrected never reaches the shared table. It's sent as it is when the line is dismissed, they move to
  // another item or city, or pay again without correcting it, or on the next open if the app is closed first.
  let amend = null;            // { city, item, quote, at, held }: the "I paid" the nudge was shown for
  const nudged = new Set();    // "city/item/price" already nudged
  function releaseHeld() {
    if (amend && amend.held) {
      outbox = BuleTrips.release(outbox, amend.held);
      localStorage.setItem(OUTBOX, JSON.stringify(outbox));
      flush();
    }
    amend = null; $("nudge").hidden = true;
  }
  $("nudge-x").addEventListener("click", releaseHeld);
  $("nudge-edit").addEventListener("click", () => {
    digits = ""; lastVerdict = "empty"; renderCheck();
    $("entry-wrap").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    const k = $("pad").querySelector(".key"); if (k) k.focus({ preventScroll: true });
  });
  $("add").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!digits) return;
    const p = Number(digits), it = item(), now = Date.now(), payKey = `${state.city}/${it.id}/${digits}`;
    // After the "Paid less?" nudge: the earlier "I paid" was the quoted price, so this lower one replaces it,
    // and the quoted price is the quote. Otherwise this is a payment of its own.
    let fixQuote = null;
    if (amend && amend.city === state.city && amend.item === it.id && p < amend.quote) {
      fixQuote = amend.quote;
      reports = reports.filter(r => r.at !== amend.at);
      // The quoted price was held back, so it's dropped and only the corrected price is shared.
      outbox = outbox.filter(o => o !== amend.held);
      localStorage.setItem(OUTBOX, JSON.stringify(outbox));
      amend = null; $("nudge").hidden = true;
    } else releaseHeld(); // anything else: the earlier payment stands, and is sent as it is
    // A saving only from a real pair: a price checked earlier for this item, and this lower one paid (trips.js).
    const quote = fixQuote || BuleTrips.quoteFor(checks, state.city, it.id, p, now), saved = BuleTrips.saving(quote, p);
    checks = BuleTrips.useChecks(checks, state.city, it.id);
    justPaid = `${state.city}/${it.id}/${digits}`;
    tripActivity(state.city, now);
    reports.push(saved > 0 ? { city: state.city, item: it.id, price: p, at: now, quote, saved } : { city: state.city, item: it.id, price: p, at: now });
    saveTrip();
    // "Paid less?" when the price paid was a bit high or way over and saved nothing, once per checked price.
    const v = judge(it, p);
    const nudge = !(saved > 0) && (v.state === "high" || v.state === "over") && !nudged.has(payKey);
    let heldEntry = null;
    // Prices far outside the range are probably typos, so they're kept on this phone but not shared.
    const plausible = p >= it.low / 10 && p <= it.high * 10;
    if (sharing && plausible) {
      const entry = { city_id: state.city, item_id: it.id, price: p, currency: city().cur, device_id: device };
      if (nudge) { entry.hold = true; heldEntry = entry; }
      outbox.push(entry);
      localStorage.setItem(OUTBOX, JSON.stringify(outbox));
    }
    save(); renderList(); renderCheck();
    $("add-msg").textContent = sharing && !plausible
      ? "That's far from the usual range, so it's saved on this phone but not shared. Check for a missing or extra zero." : "";
    const n = reports.length;
    if (saved > 0) {
      toast(`Thanks! You saved ${homeIn(saved, state.city)} on that. ${homeFmt(tripAmount(trip))} this trip.`, 5000);
      // Google Analytics gets a rough band in dollars only, never the amount, the item or the prices.
      if (typeof gtag === "function") gtag("event", "trip_saving", { bucket: BuleTrips.bucket(saved * city().toUSD) });
    } else {
      toast(n === 1 ? `Thanks! Your first price is in. It helps every traveller who checks this price in ${city().name}.`
        : `Thanks! That's ${n} prices you've added. Each one makes Bule more accurate for the next traveller.`, 4000);
    }
    if (nudge) {
      nudged.add(payKey);
      amend = { city: state.city, item: it.id, quote: p, at: now, held: heldEntry };
      $("nudge").hidden = false;
    }
    renderTrip();
    track("price_added", { city_id: state.city, item_id: it.id });
    flush();
  });
  $("clear").addEventListener("click", () => {
    if (reports.some(r => r.city === state.city && r.saved > 0) &&
      !confirm(`Remove your prices for ${city().name} from this phone? The savings you recorded in ${city().name} are removed too, and come off your trip total.`)) return;
    reports = reports.filter(r => r.city !== state.city);
    save(); renderList(); renderCheck(); renderTrip();
    toast(`Removed your prices for ${city().name}`);
  });

  const api = (path, opts = {}) => fetch(SHARING.url.replace(/\/$/, "") + "/rest/v1/" + path, {
    ...opts,
    headers: { apikey: SHARING.anonKey, Authorization: "Bearer " + SHARING.anonKey, "Content-Type": "application/json", ...opts.headers },
  });

  let flushing = false;
  async function flush() {
    // Held prices (see releaseHeld) stay in the outbox and wait.
    if (!sharing || flushing || !BuleTrips.sendable(outbox).length || !navigator.onLine) return;
    flushing = true;
    try {
      const batch = BuleTrips.sendable(outbox).slice(0, 20);
      const res = await api("price_reports", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(batch) });
      // 4xx means the server rejected them (bad data or the daily limit), so drop them rather than retry forever.
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        outbox = outbox.filter(o => !batch.includes(o));
        localStorage.setItem(OUTBOX, JSON.stringify(outbox));
        if (res.ok) loadStats();
        if (BuleTrips.sendable(outbox).length) setTimeout(() => { flushing = false; flush(); }, 0);
      }
    } catch {} // offline or server down: try again later
    finally { flushing = false; }
  }

  async function loadStats() {
    if (!sharing || !navigator.onLine) return;
    try {
      const res = await api("price_stats?select=city_id,item_id,n,p25,median,p75,last_at");
      if (!res.ok) return;
      const next = {};
      for (const r of await res.json()) {
        next[r.city_id + "/" + r.item_id] = { n: r.n, p25: +r.p25, median: +r.median, p75: +r.p75, last_at: r.last_at };
      }
      stats = next;
      localStorage.setItem(STATS, JSON.stringify(stats));
      renderList(); renderCheck();
    } catch {}
  }

  // ---------- request a country ----------
  const request = $("request"), reqMsg = $("req-msg");
  function openRequest(term) {
    $("req-country").value = term || ""; $("req-city").value = ""; reqMsg.textContent = "";
    request.showModal();
    $("req-country").focus();
  }
  $("request-x").addEventListener("click", () => request.close());
  request.addEventListener("click", (e) => { if (e.target === request) request.close(); });
  $("request-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const country = $("req-country").value.trim(), cityName = $("req-city").value.trim(), email = $("req-email").value.trim();
    if (!country) { reqMsg.textContent = "Type a country first."; $("req-country").focus(); return; }
    if (email && !$("req-email").checkValidity()) { reqMsg.textContent = "That email address doesn't look right."; $("req-email").focus(); return; }
    const byEmail = () => {
      const body = `Please add ${cityName ? cityName + ", " : ""}${country} to Bule.`;
      location.href = `mailto:hello@bule.life?subject=${encodeURIComponent("Bule: request a country")}&body=${encodeURIComponent(body)}`;
      request.close();
    };
    if (!sharing) return byEmail();
    if (!navigator.onLine) { reqMsg.textContent = "You're offline. Try again when you have signal."; return; }
    const btn = e.submitter; if (btn) btn.disabled = true;
    try {
      const res = await api("city_requests", { method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ country, city: cityName || null, email: email || null, device_id: device }) });
      if (res.ok) { request.close(); toast(`Thanks. We've noted ${cityName || country}.`); track("request_country"); }
      else if (res.status === 400 && (await res.text()).includes("Too many")) reqMsg.textContent = "You've sent a lot of requests today. Thanks! Try again tomorrow.";
      else byEmail();
    } catch { reqMsg.textContent = "Couldn't send that. Check your connection and try again."; }
    finally { if (btn) btn.disabled = false; }
  });

  // ---------- request a price ----------
  const preq = $("price-request"), preqMsg = $("preq-msg");
  function openPriceRequest(term) {
    $("preq-h").textContent = `Request a price in ${city().name}`;
    $("preq-item").value = term || ""; $("preq-details").value = ""; preqMsg.textContent = "";
    preq.showModal();
    $("preq-item").focus();
  }
  $("price-request-x").addEventListener("click", () => preq.close());
  preq.addEventListener("click", (e) => { if (e.target === preq) preq.close(); });
  $("price-request-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("preq-item").value.trim(), details = $("preq-details").value.trim(), email = $("preq-email").value.trim();
    if (!name) { preqMsg.textContent = "Type what you're buying first."; $("preq-item").focus(); return; }
    if (email && !$("preq-email").checkValidity()) { preqMsg.textContent = "That email address doesn't look right."; $("preq-email").focus(); return; }
    const done = () => { if (typeof gtag === "function") gtag("event", "request_price", { city_id: state.city }); };
    const byEmail = () => {
      const body = `Please add a price for ${name}${details ? " (" + details + ")" : ""} in ${city().name}, ${city().country}.`;
      location.href = `mailto:hello@bule.life?subject=${encodeURIComponent("Bule: request a price")}&body=${encodeURIComponent(body)}`;
      preq.close(); done();
    };
    if (!sharing) return byEmail();
    if (!navigator.onLine) { preqMsg.textContent = "You're offline. Try again when you have signal."; return; }
    const btn = e.submitter; if (btn) btn.disabled = true;
    try {
      const res = await api("item_requests", { method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ city_id: state.city, item: name, details: details || null, email: email || null, device_id: device }) });
      if (res.ok) { preq.close(); toast(`Thanks. We've noted ${name.toLowerCase()}.`); done(); }
      else if (res.status === 400 && (await res.text()).includes("Too many")) preqMsg.textContent = "You've sent a lot of requests today. Thanks! Try again tomorrow.";
      else byEmail();
    } catch { preqMsg.textContent = "Couldn't send that. Check your connection and try again."; }
    finally { if (btn) btn.disabled = false; }
  });

  // ---------- "I paid this" ----------
  $("bought").addEventListener("click", () => $("add").requestSubmit());

  // ---------- show my offer: a card to hold up to the driver or seller ----------
  // The "Offer" number from the verdict, as big as the screen allows, in black on white so it reads in sunlight.
  // The line under it is the city's own phrase for asking for less, from "What to say". Nothing is translated here:
  // a city with no such phrase shows the number and the currency only.
  const offerCard = $("offer-card");
  const askLower = () => city().phrases.find(p => /\b(lower|go down|less|cheaper|discount)\b/i.test(p.means));
  $("offer-btn").addEventListener("click", () => {
    const it = item(), q = Number(digits), v = q && judge(it, q);
    if (!v || !v.move) return;
    const offer = num(v.move[0].v), say = askLower();
    $("offer-num").textContent = offer;
    // Sized so the whole number fits across the screen, however many digits it has.
    $("offer-num").style.fontSize = `min(${Math.floor(150 / Math.max(offer.length, 3))}vw, 30vh)`;
    $("offer-cur").textContent = city().unit;
    $("offer-say").hidden = $("offer-means").hidden = !say;
    $("offer-say").textContent = say ? say.say : ""; $("offer-say").lang = city().lang;
    $("offer-means").textContent = say ? say.means : "";
    offerCard.showModal();
    if (typeof gtag === "function") gtag("event", "show_offer", { city_id: state.city, item_id: it.id, verdict: v.state, phrase: say ? "yes" : "no" });
  });
  offerCard.addEventListener("click", () => offerCard.close());

  // ---------- share a verdict ----------
  const shareUrl = (it) => `https://bule.life/?city=${state.city}&item=${it.id}`;
  // A picture of the verdict for stories and chats: the colours match the verdict on screen.
  // The picture cards (a verdict, or a trip) share the size, the colours and the "Bule" at the top. `paint` draws the rest.
  function card(paint) {
    const W = 1080, H = 1350, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d"), css = getComputedStyle(document.documentElement);
    const col = (n) => css.getPropertyValue(n).trim();
    const font = (w, px) => `${w} ${px}px Recursive, "Avenir Next", system-ui, sans-serif`;
    g.fillStyle = col("--night"); g.fillRect(0, 0, W, H);
    g.fillStyle = col("--paper"); g.font = font(900, 64); g.fillText("Bule", 80, 140);
    paint(g, { W, H, col, font });
    return new Promise(r => cv.toBlob(r, "image/png"));
  }
  function verdictCard(it, q, v) {
    return card((g, { W, col, font }) => {
      const bg = { fair: col("--fair"), high: col("--high"), over: col("--over"), cheap: col("--cheap") }[v.state] || col("--deep");
      const ink = { fair: "#062114", high: "#2A1A00", over: "#250500", cheap: "#071631" }[v.state] || col("--paper");
      g.fillStyle = col("--muted"); g.font = font(500, 40); g.fillText(`${it.name} in ${city().name}`, 80, 260);
      g.fillStyle = col("--paper"); g.font = font(800, 120); g.fillText(`${num(q)} ${city().unit}`, 80, 400);
      g.fillStyle = bg; g.beginPath(); g.roundRect(60, 470, W - 120, 520, 48); g.fill();
      g.fillStyle = ink; g.font = font(1000, 150); g.fillText(v.word, 120, 680);
      g.font = font(600, 46);
      const words = `Usually ${range(it)}.`.split(" "); let line = "", y = 800;
      for (const w of words) { if (g.measureText(line + w).width > W - 240) { g.fillText(line, 120, y); line = ""; y += 62; } line += w + " "; }
      g.fillText(line, 120, y);
      g.fillStyle = col("--paper"); g.font = font(700, 52); g.fillText("Check your price before you pay", 80, 1150);
      g.fillStyle = col("--fair"); g.font = font(800, 52); g.fillText("bule.life", 80, 1230);
    });
  }
  // Shares a picture card where the phone can, with the text and link. Otherwise copies the text.
  async function sendShare(text, url, makeCard) {
    try {
      if (navigator.share) {
        let files = [];
        try { const blob = await makeCard(); if (blob) files = [new File([blob], "bule.png", { type: "image/png" })]; } catch {}
        const data = files.length && navigator.canShare && navigator.canShare({ files }) ? { text: `${text} ${url}`, files } : { text, url };
        await navigator.share(data);
      } else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        toast("Copied. Paste it into a chat or a post.");
      }
    } catch (e) { if (e && e.name !== "AbortError") toast("Couldn't share that. Try again."); }
  }
  $("share").addEventListener("click", () => {
    const it = item(), q = Number(digits), v = q && judge(it, q);
    if (!v) return;
    const text = `Quoted ${local(q)} for ${it.name.charAt(0).toLowerCase() + it.name.slice(1)} in ${city().name}. Bule says: ${v.word} (usually ${range(it)})`;
    if (typeof gtag === "function") gtag("event", "share", { method: "verdict", city_id: state.city, item_id: it.id, verdict: v.state });
    sendShare(text, shareUrl(it), () => verdictCard(it, q, v));
  });

  // ---------- "This trip: £18.40 saved", and the trip card ----------
  // The line shows once the trip has any saving. A trip that just ended (30 days with no activity) is offered
  // instead, once, with an × to dismiss it. The rules for savings and trips are in trips.js.
  const tripSaved = (t) => (t ? tripAmount(t) : 0);
  // Each saving came from a check, so the count is never below the number of savings.
  const tripChecks = (t) => Math.max(t.checks || 0, BuleTrips.savings(reports, t));
  const tripNames = (t) => BuleTrips.cities(t).map(id => (CITIES[id] || {}).name || id);
  const tripShown = () => (suggest && tripSaved(suggest) > 0 ? suggest : trip && tripSaved(trip) > 0 ? trip : null);
  function renderTrip() {
    if (suggest && !(tripSaved(suggest) > 0)) suggest = null;
    const t = tripShown();
    $("trip").hidden = !t;
    if (!t) return;
    const saved = homeFmt(tripSaved(t));
    $("trip-text").textContent = t === trip ? `This trip: ${saved} saved` : `Your last trip: ${saved} saved`;
    $("trip-new").hidden = t !== trip;
    $("trip-x").hidden = t !== suggest;
  }
  function tripCard(t) {
    const head = BuleTrips.title(tripNames(t)), n = tripChecks(t);
    return card((g, { W, col, font }) => {
      // Shrinks a line until it fits across the card.
      const fit = (text, w, px, max) => { do g.font = font(w, px); while (g.measureText(text).width > max && (px -= 4) > 24); };
      g.fillStyle = col("--muted"); fit(head, 500, 48, W - 160); g.fillText(head, 80, 260);
      g.fillStyle = col("--paper"); fit(`${n} ${n === 1 ? "price" : "prices"} checked`, 800, 96, W - 160);
      g.fillText(`${n} ${n === 1 ? "price" : "prices"} checked`, 80, 390);
      g.fillStyle = col("--fair"); g.beginPath(); g.roundRect(60, 470, W - 120, 520, 48); g.fill();
      const amount = homeFmt(tripSaved(t));
      g.fillStyle = "#062114"; fit(amount, 1000, 200, W - 240); g.fillText(amount, 120, 720);
      g.font = font(700, 64); g.fillText("saved this trip", 120, 850);
      // "Paid fair prices with Bule · bule.life", with bule.life in green like the verdict card.
      const a = "Paid fair prices with Bule · ", b = "bule.life";
      fit(a + b, 700, 56, W - 160);
      g.fillStyle = col("--paper"); g.fillText(a, 80, 1200);
      g.fillStyle = col("--fair"); g.fillText(b, 80 + g.measureText(a).width, 1200);
    });
  }
  $("trip-share").addEventListener("click", () => {
    const t = tripShown(); if (!t) return;
    const names = tripNames(t), n = tripChecks(t), ids = BuleTrips.cities(t);
    const where = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} & ${names[1]}` : `${names.length} cities`;
    if (typeof gtag === "function") gtag("event", "share_trip", { placement: t === suggest ? "trip_end" : "home" });
    const text = `I saved ${homeFmt(tripSaved(t))} in ${where}, with ${n} ${n === 1 ? "price" : "prices"} checked. Paid fair prices with Bule ·`;
    sendShare(text, `https://bule.life/?city=${ids[ids.length - 1]}`, () => tripCard(t));
  });
  $("trip-x").addEventListener("click", () => { suggest = null; renderTrip(); });
  $("trip-new").addEventListener("click", () => {
    if (!confirm("Start a new trip? The savings total starts again from zero. Your prices stay on this phone.")) return;
    trip = null; suggest = null; saveTrip(); renderTrip();
  });

  // ---------- booking links (see AFFILIATES in config.js) ----------
  const AFF = typeof AFFILIATES === "object" ? AFFILIATES : {};
  const fill = (s) => String(s || "").replace(/\{city\}/g, city().name).replace(/\{country\}/g, city().country);
  // {country_slug} is the country as a web address part, like "sri-lanka", for pages such as airalo.com/sri-lanka-esim.
  const slug = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  // An affiliate's own name for a country can differ ("uae"), and "" means it has no page there, so its fallback is used.
  function affUrl(k) {
    const a = AFF[k], own = a.slugs && slug(city().country) in a.slugs ? a.slugs[slug(city().country)] : slug(city().country);
    // {place} is the affiliate's own page for the city, from its "places" list. A city that isn't listed uses the fallback.
    if (/\{place\}/.test(a.url)) { const pl = a.places && a.places[state.city]; return pl ? fillUrl(a.url.replace(/\{place\}/g, pl), own) : (a.fallback || ""); }
    return own === "" && a.fallback ? a.fallback : fillUrl(a.url, own);
  }
  const fillUrl = (s, cs) => String(s || "").replace(/\{country_slug\}/g, cs || slug(city().country))
    .replace(/\{city\}/g, encodeURIComponent(city().name)).replace(/\{country\}/g, encodeURIComponent(city().country));
  const affOk = (k) => AFF[k] && /^https:\/\//.test(AFF[k].url || "");
  const affLink = (k, label) => `<a class="link" href="${esc(affUrl(k))}" target="_blank" rel="sponsored noopener" data-aff="${k}">${esc(label)}</a>`;
  function renderUseful() {
    const keys = ["esim", "transfer", "tours"].filter(affOk);
    $("useful-link").hidden = !keys.length && !mtpUrl;
    $("useful-note").textContent = `For your trip to ${city().name}.`;
    $("useful").innerHTML = keys.map(k => `
      <li><a class="partner" href="${esc(affUrl(k))}" target="_blank" rel="sponsored noopener" data-aff="${k}">
        <span class="nm">${esc(fill(AFF[k].title))}</span>
        <span class="line">${esc(fill(AFF[k].line))}</span>
      </a></li>`).join("") +
      (mtpUrl ? `
      <li><a class="partner" href="${esc(mtpUrl)}" target="_blank" rel="noopener" data-mtp>
        <span class="nm">Plan the trip with MrTravelPants</span>
        <span class="line">Our trip planner, for everything before you go.</span>
      </a></li>` : "");
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-aff]");
    if (a && typeof gtag === "function") gtag("event", "affiliate_click", { link: a.dataset.aff, city_id: state.city });
  });

  // ---------- simple sheets: a footer link with data-sheet="id" opens it, data-close closes it ----------
  document.addEventListener("click", (e) => {
    const open = e.target.closest("[data-sheet]");
    if (open) { $(open.dataset.sheet).showModal(); return; }
    const x = e.target.closest("[data-close]");
    if (x) x.closest("dialog").close();
  });
  $("scouts").addEventListener("click", (e) => { if (e.target === $("scouts")) $("scouts").close(); });

  // ---------- MrTravelPants, the sister app ----------
  const mtpUrl = typeof MTP_URL === "string" && /^https:\/\//.test(MTP_URL) ? MTP_URL : "";
  // Partners and Travel open from the footer.
  for (const [btn, sheet, x] of [["partners-link", "partners-sheet", "partners-x"], ["useful-link", "useful-sheet", "useful-x"]]) {
    const d = $(sheet);
    $(btn).addEventListener("click", () => d.showModal());
    $(x).addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  }

  // ---------- welcome, on the first visit ----------
  const welcome = $("welcome"), WELCOMED = "bule.welcomed.v1";
  const welcomeCity = () => { $("welcome-city").textContent = `Where are you going? ${city().name}`; };
  function openWelcome() {
    welcomeCity(); welcome.showModal();
    // Focus the close button at the top, not Start: phones scroll to whatever has focus, which pushed the title off the top.
    $("welcome-x").focus({ preventScroll: true });
    const top = () => { welcome.querySelector(".sheet-in").scrollTop = 0; welcome.scrollTop = 0; };
    top(); requestAnimationFrame(top);
  }
  $("welcome-city").addEventListener("click", (e) => openPicker("city", e.currentTarget));
  picker.addEventListener("close", welcomeCity);
  const closeWelcome = () => { try { localStorage.setItem(WELCOMED, "yes"); } catch {} welcome.close(); };
  $("welcome-go").addEventListener("click", closeWelcome);
  $("welcome-x").addEventListener("click", closeWelcome);
  welcome.addEventListener("cancel", () => { try { localStorage.setItem(WELCOMED, "yes"); } catch {} });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-welcome]")) openWelcome(); });

  // ---------- about, and the tip links (see TIP_URL in config.js) ----------
  const tipUrl = typeof TIP_URL === "string" && /^https:\/\//.test(TIP_URL) ? TIP_URL : "";
  document.querySelectorAll("[data-tip]").forEach(el => { el.hidden = !tipUrl; });
  document.querySelectorAll("[data-tip-link]").forEach(a => {
    if (tipUrl) a.href = tipUrl;
    a.addEventListener("click", () => { if (typeof gtag === "function") gtag("event", "tip_click"); });
  });
  const about = $("about");
  document.addEventListener("click", (e) => { if (e.target.closest("[data-about]")) about.showModal(); });
  $("about-x").addEventListener("click", () => about.close());
  about.addEventListener("click", (e) => { if (e.target === about) about.close(); });

  let toastTimer;
  function toast(msg, ms = 2400) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), ms);
  }

  // ---------- offline and install ----------
  const status = $("status");
  let offlineReady = false;
  function updateStatus() {
    if (!navigator.onLine) { status.hidden = false; status.className = "status off"; status.textContent = "Offline"; }
    else if (offlineReady) { status.hidden = false; status.className = "status"; status.textContent = "Works offline"; }
    else status.hidden = true;
  }
  addEventListener("online", () => { updateStatus(); flush(); loadStats(); });
  addEventListener("offline", updateStatus);

  // Service workers need https or localhost, so this does nothing when the file is opened directly.
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then(() => { offlineReady = true; updateStatus(); })
      .catch(() => {});
  }
  updateStatus();

  // Chrome and Edge offer their own install prompt. Safari and Firefox don't, so we show the steps instead.
  let installPrompt = null;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installBtn = $("install"), installHelp = $("install-help");
  installBtn.hidden = !!standalone;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });
  installBtn.addEventListener("click", async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      return;
    }
    const steps = ios ? ["Tap the Share button, the square with an arrow. In Safari it's at the bottom of the screen. In Chrome it's at the top.",
                         "Scroll down and tap <b>Add to Home Screen</b>.", "Tap <b>Add</b>."]
      : /android/i.test(ua) ? ["Open your browser's menu, the three dots.", "Tap <b>Install app</b> or <b>Add to Home screen</b>.",
                               "If you don't see either, open this page in Chrome and try again."]
      : /safari/i.test(ua) && !/chrome|chromium|edg/i.test(ua) ? ["In the menu bar, choose <b>File</b>, then <b>Add to Dock</b>."]
      : ["Look for the install icon at the right of the address bar, or open the browser menu and choose <b>Install Bule</b>.",
         "If there isn't one, open Bule on your phone instead, where it's most useful."];
    $("install-steps").innerHTML = steps.map(t => `<li>${t}</li>`).join("");
    installHelp.showModal();
  });
  $("install-x").addEventListener("click", () => installHelp.close());
  installHelp.addEventListener("click", (e) => { if (e.target === installHelp) installHelp.close(); });
  addEventListener("appinstalled", () => { installBtn.hidden = true; toast("Bule installed"); track("install"); });

  $("add-note").textContent = sharing
    ? "Your prices show as marks on the scale, and are shared with other travellers without your name. If you're offline, they're sent when you're back online."
    : "Your prices show as marks on the scale. They stay on this phone.";

  renderCity();
  let seen = "yes"; try { seen = localStorage.getItem(WELCOMED); } catch {}
  if (!seen && !linked && !standalone) openWelcome();
  // "home" tells you whether it was opened from the home screen or in the browser.
  track("open", { city_id: state.city, detail: standalone ? "home" : "browser" });
  flush();
  loadStats();
})();
