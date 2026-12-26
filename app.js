// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
(() => {
  // CITIES and REGIONS come from cities.js.
  const HOME = { GBP: 0.78233, USD: 1, EUR: 0.93427 }; // units per US dollar, approximate
  const MAX_DIGITS = 9;

  const $ = (id) => document.getElementById(id);
  const store = BuleSafe.store; // the phone's storage, but it never throws (safe.js)
  // Storage keys keep the original name so prices people have already saved aren't lost.
  const KEY = "fairprice.v1", REPORTS = "fairprice.reports.v1";

  // ---------- state ----------
  let state = { city: "bangkok", home: "GBP", item: {} };
  let savedCity = false; // false on a phone that has never picked a city, item or price
  let savedHome = false; // false until the phone has saved which money to show
  try { const was = JSON.parse(store.get(KEY)); savedCity = !!(was && was.city); savedHome = !!(was && was.home); state = { ...state, ...was }; } catch {}
  // The phone's clock setting and language: all the first visit goes on (first.js). No location prompt, nothing sent.
  let zone = "";
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
  // "About £3.20" starts in dollars or euros where that's the likelier money. Only the starting point: the footer changes it.
  if (!savedHome) state.home = BuleFirst.homeCurrency(langs, zone);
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
  // The zones, and which city each one guesses, are in first.js. A zone that covers several Bule cities
  // (Bangkok, Chiang Mai and Phuket) guesses one and offers the others in the hint.
  // "shown:lombok" while the hint is up, then "kept" or "changed". "none" when the time zone matched no city.
  const GUESS = "bule.guess.v1";
  const guessEvent = (result, extra) => { if (typeof gtag === "function") gtag("event", "city_guess", { result, ...extra }); };
  let guessed = null; // the guessed city, until the traveller keeps it or changes it
  let choices = [];   // every Bule city in the guessed time zone, the guess first
  if (!savedCity && !CITIES[linked]) {
    const was = store.get(GUESS);
    const g = BuleFirst.guess(zone, langs, CITIES);
    if (g) { state.city = guessed = g.city; choices = g.choices; }
    // Counted once per phone and guess, not on every open.
    const now = g ? "shown:" + g.city : "none";
    if (was !== now && was !== "kept" && was !== "changed") {
      guessEvent(g ? "guessed" : "none", g ? { city_id: g.city } : {});
      store.set(GUESS, now);
    }
  }
  // Most visitors open Bule at home, where the time zone matches nothing and Bangkok shows only because
  // something has to. Until they choose a city (or close the hint), the hint stays: "Showing Bangkok. Choose your city".
  let unpicked = !guessed && !CITIES[linked] && state.city === "bangkok" && store.get(GUESS) === "none";
  // The guess is settled the first time they use the app (kept) or pick another city (changed).
  function settleGuess(result, to) {
    if (!guessed) return;
    guessEvent(result, to ? { city_id: guessed, to } : { city_id: guessed });
    guessed = null;
    store.set(GUESS, result);
    save(); renderGuess();
  }
  // With no guess, only choosing a city (`to`) or closing the hint settles it. Typing a price doesn't.
  function settlePick(to) {
    if (!unpicked) return;
    unpicked = false;
    guessEvent(to ? "chosen" : "dismissed", to ? { to } : {});
    store.set(GUESS, to ? "changed" : "kept");
    save(); renderGuess();
  }
  function renderGuess() {
    $("guess").hidden = !guessed && !unpicked;
    if (!guessed && !unpicked) return;
    const others = guessed ? choices.filter(id => id !== state.city) : [];
    $("guess-text").textContent = unpicked ? `Showing ${city().name}.` : `We guessed ${city().name}.${others.length ? " Not there?" : ""}`;
    $("guess-alts").innerHTML = others.map(id => `<button class="link" type="button" data-city="${id}">${esc(CITIES[id].name)}</button>`).join("");
    $("guess-change").textContent = unpicked ? "Choose your city" : others.length ? "Other city" : "Change city";
    // With other cities to offer, the words take one row and the choices the next (app.css), so the line
    // is never three rows tall above the keypad.
    $("guess").classList.toggle("multi", others.length > 0);
  }

  if (!CITIES[state.city]) state.city = "bangkok";
  if (!HOME[state.home]) state.home = "GBP";
  let reports = [];
  try { reports = JSON.parse(store.get(REPORTS)) || []; } catch {}
  // ---------- what a signed-in account keeps (the rules are in sync.js) ----------
  // `kept` remembers which prices were taken off this phone and when, when "New trip" was last tapped, and when
  // anything last changed, so the copy on the account and the copy here can be merged without a removed price
  // coming back. It's noted on every phone, signed in or not, so signing in later still merges properly.
  // `savedReports` is the list as it was last saved, to see what went and what came back.
  const KEPT = "bule.kept.v1";
  let kept = { removed: {}, restored: {}, reset: 0, at: 0 };
  try { kept = { ...kept, ...JSON.parse(store.get(KEPT)) }; } catch {}
  let savedReports = reports;
  // Tells account.js the prices or the trip changed. It saves them a few seconds later, if someone is signed in.
  const accountChanged = () => { if (window.BuleAccount && BuleAccount.changed) BuleAccount.changed(); };
  const save = () => {
    const next = BuleSync.track(savedReports, reports, kept, Date.now());
    savedReports = reports;
    if (next !== kept) { kept = next; store.set(KEPT, JSON.stringify(kept)); accountChanged(); }
    store.set(KEY, JSON.stringify(state)); store.set(REPORTS, JSON.stringify(reports));
  };
  // A link that names a city (an ad, a shared verdict, a price page) is remembered straight away, so the next
  // open, from the home screen or by typing bule.life, is still that city and not the default.
  if (CITIES[linked]) save();

  // ---------- savings and trips (the rules are in trips.js) ----------
  // Kept on this phone, like the prices you add, and on the account too for someone who's signed in (sync.js).
  // A saving is stored on its "I paid" record in `reports`
  // (in the city's own money), so "Remove my prices for this city" removes those savings too.
  // `checks` are recent checked prices waiting for an "I paid", `trip` is the trip now, and `ended` the last one.
  const TRIP = "bule.trip.v1";
  let trip = null, ended = null, checks = [];
  try { ({ trip = null, ended = null, checks = [] } = JSON.parse(store.get(TRIP)) || {}); } catch {}
  let suggest = null; // a trip that just ended (30 days with no activity), offered as a card once
  const saveTrip = () => {
    try { store.set(TRIP, JSON.stringify({ trip, ended, checks })); } catch {}
    kept = { ...kept, at: Date.now() }; store.set(KEPT, JSON.stringify(kept)); accountChanged();
  };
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
  try { stats = JSON.parse(store.get(STATS)) || {}; } catch {}
  // A price that was waiting on Undo or the "Paid less?" nudge when the app was closed goes as it is now.
  try { outbox = BuleShared.settle(JSON.parse(store.get(OUTBOX)) || []); } catch {}
  let device = store.get(DEVICE);
  if (!device) {
    device = crypto.randomUUID ? crypto.randomUUID()
      : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
    store.set(DEVICE, device);
  }

  // Once enough travellers have added prices, their middle half replaces an unchecked sample range.
  // A range a person has checked is never overruled, and travellers can only move a range so far (shared.js).
  const withStats = (it) => BuleShared.range(it, stats[state.city + "/" + it.id], { min: MIN_PRICES, decimals: !!city().decimals });

  let digits = ""; // what's been punched into the keypad
  // An example tap ("Try an example: 900 baht") puts a price on the keypad to show how Bule works. It isn't a
  // quote or a payment, so while `fromExample` is true it's marked "Example price", it isn't counted as a check,
  // and "I paid" and Share aren't offered. Typing any key clears it and starts the traveller's own price.
  // Example taps must go through showExample(), never set `digits` themselves.
  let fromExample = false;
  // Through steady(), like a typed key: the card grows, and the keypad must not be pushed off the screen
  // just as the card says "Type your own price".
  function showExample(price) { digits = String(price); fromExample = true; steady(renderCheck); }
  // The example for the item on screen, built from its own range (first.js).
  const examplePrice = () => BuleFirst.examplePrice(item(), city().step);
  let lastVerdict = "empty";
  let intro = false; // a first visit from a city link: the empty card says what to do (set just before the first draw)

  // Usage counts, through account.js. Only what happened, never the price typed.
  const track = (event, extra) => window.BuleAccount && BuleAccount.track(event, extra);
  // The steps between arriving and signing up, so we can see where people stop: welcome_shown, welcome_start,
  // example_tap, first_check, install_prompt_shown, install_click and open_in_browser_hint from here, and
  // account_open, signup_submit and signup_confirm_sent from account.js. They go to Google Analytics and
  // PostHog through gtag (tags.js), never with a price, and not at all when usage counts are off.
  const funnel = (name, extra) => { if (typeof gtag === "function") gtag("event", name, extra || {}); };
  const FIRST_CHECK = "bule.firstcheck.v1";
  // Counts a price check once the keypad has been left alone for a moment, so each digit isn't a check.
  // The same settled check is kept on the phone as a possible quote for "I paid", and counted in the trip.
  let checkTimer = null, lastChecked = "", justPaid = "";
  function trackCheck(it, verdict) {
    clearTimeout(checkTimer);
    if (!verdict) return;
    const key = `${state.city}/${it.id}/${digits}`, cityId = state.city, price = Number(digits);
    const example = fromExample;
    if (key !== justPaid) justPaid = "";
    checkTimer = setTimeout(() => {
      offerInstall(); // Bule has just been useful: the moment to say it works with no signal. Once per phone.
      // An example tap isn't a price check: it's not counted, not kept as a quote for "I paid", and not part of a trip.
      if (example) return;
      if (key === lastChecked) return;
      lastChecked = key;
      track("check", { city_id: cityId, item_id: it.id, detail: verdict });
      // The first real check this phone has ever made: the step an advert is paying for. Sent once.
      // A phone that was already checking prices before this was added is marked without sending anything.
      const earlier = checks.length + (trip ? trip.checks : 0) + reports.length + (ended ? 1 : 0);
      if (BuleFirst.firstCheck({ flagged: !!store.get(FIRST_CHECK), earlier })) funnel("first_check", { city_id: cityId, item_id: it.id, verdict });
      store.set(FIRST_CHECK, "yes");
      // The price just recorded with "I paid" is still on the keypad: that's not a new quote.
      if (key === justPaid) return;
      const now = Date.now();
      checks = BuleTrips.addCheck(checks, { city: cityId, item: it.id, price, at: now });
      tripActivity(cityId, now); trip.checks++;
      saveTrip(); renderTrip();
      offerKeep(0);
    }, 2500);
  }

  // The one-column layout, where the keypad, the number and the verdict share one small screen (app.css).
  const phone = matchMedia("(max-width: 899px)");
  phone.addEventListener("change", () => renderCheck());

  const city = () => CITIES[state.city];
  // The item as cities.js has it, and the same item with travellers' prices applied.
  const baseItem = () => city().items.find(i => i.id === state.item[state.city]) || city().items[0];
  const item = () => withStats(baseItem());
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
  // The thresholds and every word of the verdict are in verdict.js, where they can be tested. An estimate
  // nobody has checked gets softer words ("Looks high.") and haggling numbers marked "Rough guide".
  const judge = (it, q) => BuleVerdict.judge(it, q, { extra: sameMoney() ? local(q - it.high) : home(q - it.high), roundTo });

  // ---------- render ----------
  function renderCity() {
    const c = city();
    $("city-nm").textContent = c.name;
    renderGuess();
    $("home").value = state.home;
    $("list-h").textContent = `Price guide for ${c.name}`;
    $("rates-note").textContent = BuleVerdict.ratesNote(typeof RATES_AS_OF === "undefined" ? "" : RATES_AS_OF);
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
      `<li class="phrase"><span class="say" lang="${esc(c.lang)}">${esc(p.say)}</span><span class="means">${esc(p.means)}</span></li>`).join("");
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
    entry.style.setProperty("--chars", $("entry").textContent.length); // a long price gets smaller, never a second line (app.css)
    entry.style.setProperty("--unit", city().unit.length);
    // Nothing typed yet: one tap shows an example, for someone who hasn't been quoted a price.
    $("try").hidden = !!digits;
    if (!digits) $("try").textContent = `Try an example: ${local(examplePrice())}`;

    // Scale. Zones match the verdict thresholds.
    const max = Math.max(it.high * 2.2, q * 1.08);
    const pos = (v) => Math.min(100, (v / max) * 100);
    const edges = [0, it.low * 0.85, it.high, it.high * 1.5, max];
    $("zones").innerHTML = ["cheap", "fair", "high", "over"]
      .map((z, i) => `<i class="z-${z}" style="width:${pos(edges[i + 1]) - pos(edges[i])}%"></i>`).join("");
    const my = mine(it.id);
    $("mine-dots").innerHTML = my.map(p => `<span style="left:${pos(p)}%"></span>`).join("");
    $("scale-key").textContent = BuleVerdict.usual(it, range(it)) + (sameMoney() ? "." : `, about ${home(it.low)} to ${home(it.high)}.`) +
      (my.length ? ` You've paid ${my.map(num).join(", ")}.` : "");
    $("source").textContent = source(it);
    $("source").dataset.live = it.live ? "yes" : BuleVerdict.checkedBy(it) ? "checked" : "no";

    // Verdict
    const verdict = $("verdict"), needle = $("needle"), move = $("move");
    const v = q ? judge(it, q) : null;
    const next = v ? v.state : "empty";
    verdict.dataset.state = next;
    $("word").textContent = v ? v.word : "How much?";
    $("advice").textContent = v ? v.advice
      : intro ? `Type the price you were quoted in ${city().name} to see if it's fair.` : "Punch in the price they asked for.";
    $("eg").hidden = !(v && fromExample); // "Example price", so nobody takes it for a real quote
    move.hidden = !(v && v.move);
    move.innerHTML = v && v.move ? (v.rough ? `<em class="rough">Rough guide, from our estimate</em>` : "") +
      v.move.map(m => `<span><small>${m.label}</small><b>${num(m.v)}</b></span>`).join("") : "";
    $("offer-btn").hidden = !(v && v.move); // only when there's something to bargain: never for fixed prices
    needle.hidden = !q;
    if (q) needle.style.left = pos(q) + "%";
    if (next !== lastVerdict && next !== "empty") {
      verdict.classList.remove("pop"); void verdict.offsetWidth; verdict.classList.add("pop");
    }
    lastVerdict = next;
    trackCheck(it, v && v.state);
    // On a phone, a card with haggling numbers has no room for the advice and the buttons as well, so they go
    // in a second card under the keypad (the rule is in first.js). Otherwise they're in the one card, as ever.
    const below = BuleFirst.adviceBelow({ phone: phone.matches, moves: !!(v && v.move) });
    const more = $("verdict-more"), advice = $("advice"), after = $("after");
    if (below && advice.parentNode !== more) more.append(advice, after);
    else if (!below && advice.parentNode !== verdict) { verdict.insertBefore(advice, move); verdict.append(after); }
    more.hidden = !below; more.dataset.state = next;

    // After a verdict: add it as what you paid, or share it. An example was never quoted or paid,
    // so it's never offered to "I paid" or Share. "Show my offer" stays, to show what it does.
    $("after").hidden = !v || (fromExample && !v.move);
    $("bought").hidden = $("share").hidden = fromExample;
    $("bought").textContent = q ? `I paid ${local(q)}` : "";

    // The scale and "Add what you paid" wait until there's a price, so the keypad sits higher on a phone.
    $("scale").hidden = !q;
    $("add-panel").hidden = !q || fromExample;
    const paid = $("paid-btn");
    paid.disabled = !q || fromExample;
    paid.textContent = q ? `Add ${local(q)} as what I paid` : "Type a price first";

    announce(v ? `${fromExample ? "Example. " : ""}${local(q)}. ${v.word} ${v.advice}` : "");
  }

  // Screen readers hear one line, a moment after typing stops: the price, the verdict and the advice.
  // Not the whole card again on every digit.
  let sayTimer = null;
  function announce(text) {
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => { if ($("sr").textContent !== text) $("sr").textContent = text; }, 600);
  }

  // Where the range came from, in words (verdict.js): our estimate and its month, who checked it, or travellers.
  const source = (it) => BuleVerdict.source(it, { sharing, min: MIN_PRICES });

  // The list shows the first TOP items in items.csv until someone asks for the rest.
  const TOP = 5;
  let showAll = false;
  function renderList() {
    const cur = item().id, all = city().items;
    $("prices").innerHTML = (showAll ? all : all.slice(0, TOP)).map(withStats).map(it => `
      <li><button class="row" type="button" data-id="${it.id}" aria-current="${it.id === cur}">
        <span class="nm">${esc(it.name)}</span>
        <span class="rng">${num(it.low)} to ${num(it.high)}</span>
        <span class="how ${it.haggle ? "haggle" : ""}">${it.haggle ? "Haggle" : "Usually fixed"}${it.live ? `, ${it.shared} prices` : ""}${BuleVerdict.tag(it) ? `, <span class="ok">${BuleVerdict.tag(it)}</span>` : ""}</span>
        <span class="hm">${sameMoney() ? "" : `${home(it.low)} to ${home(it.high)}`}</span>
      </button></li>`).join("");
    const more = $("more-prices");
    more.hidden = all.length <= TOP;
    more.setAttribute("aria-expanded", showAll);
    more.textContent = showAll ? `Show the top ${TOP} only` : `Show all ${all.length} prices`;
    $("clear").hidden = !reports.some(r => r.city === state.city);
    // Always shown: the list has no room to mark each estimate, so this line says how many are checked.
    $("coverage").hidden = false;
    $("coverage").textContent = BuleVerdict.coverage(all);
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
    // The first key after an example starts a fresh price: the example's digits were never theirs.
    if (fromExample) { digits = ""; if (k === "del") k = "clear"; }
    fromExample = false; // typed by hand from here on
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
    steady(renderCheck);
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
    `<li><button type="button" ${attr}="${id}" aria-current="${id === cur}"><span class="nm">${esc(nm)}</span><span class="sub">${esc(sub)}</span></button></li>`;

  function renderPicker() {
    const term = pq.value.trim().toLowerCase();
    const has = (text) => !term || text.toLowerCase().includes(term);
    let html = "";
    if (pickerMode === "city") {
      for (const region of REGIONS) {
        const hits = Object.entries(CITIES).filter(([, c]) => c.region === region && has(c.name + " " + c.country))
          .sort(([, a], [, b]) => a.name.localeCompare(b.name));
        if (hits.length) html += `<li class="grp" role="presentation">${esc(region)}</li>` +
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
    $("picker-h").textContent = mode === "city" ? "Choose a city" : "What are you buying?"; // "Where are you?" read wrong at home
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
    if (b.dataset.city) chooseCity(b.dataset.city); else selectItem(b.dataset.id);
    picker.close();
    // A city picked from the welcome sheet is the answer it was waiting for: no need to tap Start as well.
    if (b.dataset.city && welcome.open) { funnel("welcome_start", { city_id: state.city, how: "city" }); closeWelcome(); }
  });
  picker.addEventListener("close", () => { if (pickerOpener) pickerOpener.focus(); });
  $("picker-x").addEventListener("click", () => picker.close());
  picker.addEventListener("click", (e) => { if (e.target === picker) picker.close(); });

  // ---------- other events ----------
  function setCity(id) {
    if (id === state.city) return;
    settleGuess("changed", id); settlePick(id);
    state.city = id; digits = ""; lastVerdict = "empty"; showAll = false; allPhrases = false;
    releaseHeld();
    $("add-msg").textContent = "";
    save(); renderCity();
    track("city", { city_id: id });
  }
  // A city chosen on purpose, from the list or the hint. Choosing the one already showing settles the hint too.
  function chooseCity(id) {
    if (id === state.city) { settleGuess("kept"); settlePick(id); } else setCity(id);
  }
  $("guess-change").addEventListener("click", (e) => openPicker("city", e.currentTarget));
  $("guess-alts").addEventListener("click", (e) => { const b = e.target.closest("[data-city]"); if (b) chooseCity(b.dataset.city); });
  $("guess-x").addEventListener("click", () => { settleGuess("kept"); settlePick(); });
  // The example goes through showExample(), so it's marked and never counted or shared.
  $("try").addEventListener("click", () => {
    const it = item();
    showExample(examplePrice());
    funnel("example_tap", { city_id: state.city, item_id: it.id });
  });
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
  // another item or city, or on the next open if the app is closed first.
  //
  // Every new shared price also waits about 10 seconds (`until`) while the thank-you message offers Undo, and a
  // second "I paid" for the same item within two minutes replaces the first instead of adding to it. A price
  // Bule called "Way over", or one from an example tap, is kept on this phone and never shared (shared.js).
  let undoUntil = 0;           // until when the last "I paid" can still be undone
  let amend = null;            // { city, item, quote, at, held }: the "I paid" the nudge was shown for
  const nudged = new Set();    // "city/item/price" already nudged
  function releaseHeld() {
    if (amend && amend.held) {
      outbox = BuleTrips.release(outbox, amend.held);
      store.set(OUTBOX, JSON.stringify(outbox));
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
    if (!digits || fromExample) return; // an example was never paid: the buttons are hidden, and this is the backstop
    const p = Number(digits), it = item(), now = Date.now(), payKey = `${state.city}/${it.id}/${digits}`;
    // A second tap for the very payment the "Paid less?" line is up for is a double tap, not a new payment.
    // Nothing changes: the line stays, and the quoted price stays held back, so a lower price typed next still
    // counts as a saving (shared.js).
    if (BuleShared.isRepeatOfNudged(amend, state.city, it.id, p)) {
      if (now >= undoUntil) toast("That price is already saved."); // while Undo is on screen, leave it there
      return;
    }
    // What Undo puts back. The outbox isn't copied whole: something else in it may be sent in the meantime.
    // `amend` is only put back when this payment replaced the one the "Paid less?" line was up for.
    const before = { reports, checks, trip: trip && { ...trip }, ended, suggest, amend: null, nudged: nudged.has(payKey), dropped: [] };
    undoUntil = now + BuleShared.HOLD_MS; // the account's copy isn't merged in while Undo could put `before` back
    // After the "Paid less?" nudge: the earlier "I paid" was the quoted price, so this lower one replaces it,
    // and the quoted price is the quote. Otherwise this is a payment of its own.
    let fixQuote = null, replaced = false, back = ""; // `back`: the earlier price this one replaces, in words
    const prev = BuleShared.lastPaid(reports, state.city, it.id, now);
    if (amend && amend.city === state.city && amend.item === it.id && p < amend.quote) {
      fixQuote = amend.quote; replaced = true; before.amend = amend; back = local(amend.quote);
      reports = reports.filter(r => r.at !== amend.at);
      // The quoted price was held back, so it's dropped and only the corrected price is shared.
      before.dropped = outbox.filter(o => o === amend.held);
      outbox = outbox.filter(o => o !== amend.held);
      amend = null; $("nudge").hidden = true;
    } else {
      if (prev) {
        // The same item again moments later is a correction or a repeat tap, so it replaces the earlier one:
        // ten taps are one price. If the earlier one hasn't been sent yet, it never is.
        replaced = true; back = local(prev.price);
        if (prev.quote) fixQuote = prev.quote; // the quote it was haggled down from still stands
        reports = reports.filter(r => r !== prev);
        before.dropped = outbox.filter(o => o.at === prev.at);
        outbox = BuleShared.drop(outbox, prev.at);
        if (amend && amend.at === prev.at) { before.amend = amend; amend = null; $("nudge").hidden = true; }
      }
      releaseHeld(); // a payment for anything else stands, and is sent as it is
    }
    // A saving only from a real pair: a price checked earlier for this item, and this lower one paid (trips.js).
    // A quote more than 10 times the top of the usual range is a typo (an extra zero), so it never counts
    // as a saving. It's the same rule that keeps typos out of the shared prices.
    const maxQuote = it.high * 10;
    const quote = (fixQuote && fixQuote <= maxQuote && fixQuote > p ? fixQuote : null) || BuleTrips.quoteFor(checks, state.city, it.id, p, now, maxQuote);
    const saved = BuleTrips.saving(quote, p);
    // The price paid may have sat on the keypad long enough to count as a check of its own. That's one haggle,
    // not two prices checked, so it comes back off the trip's count.
    const paidWasCounted = BuleTrips.paidWasChecked(checks, state.city, it.id, p);
    checks = BuleTrips.useChecks(checks, state.city, it.id);
    justPaid = `${state.city}/${it.id}/${digits}`;
    tripActivity(state.city, now);
    if (paidWasCounted && trip.checks > 0) trip.checks--;
    reports = [...reports, saved > 0 ? { city: state.city, item: it.id, price: p, at: now, quote, saved } : { city: state.city, item: it.id, price: p, at: now }];
    saveTrip();
    // "Paid less?" when the price paid was a bit high or way over and saved nothing, once per checked price.
    const v = judge(it, p);
    const nudge = !(saved > 0) && (v.state === "high" || v.state === "over") && !nudged.has(payKey);
    let heldEntry = null;
    // Typos, example prices and prices Bule called "Way over" are kept on this phone but not shared (shared.js).
    const plan = BuleShared.decide({ sharing: !!sharing, example: fromExample, plausible: BuleShared.plausible(baseItem(), p), verdict: v.state });
    if (plan.share) {
      // `until`: not sent while Undo is on offer. `at`: which "I paid" it belongs to. Neither is sent.
      const entry = { city_id: state.city, item_id: it.id, price: p, currency: city().cur, device_id: device, at: now, until: now + BuleShared.HOLD_MS };
      // A "bit high" price also waits until the "Paid less?" line is answered or dismissed.
      if (nudge) { entry.hold = true; heldEntry = entry; }
      outbox = [...outbox, entry];
      setTimeout(flush, BuleShared.HOLD_MS + 500);
    }
    store.set(OUTBOX, JSON.stringify(outbox));
    save(); renderList(); renderCheck();
    $("add-msg").textContent = BuleVerdict.keptBack(it, plan.why); // why it stayed on this phone, if it did
    // Undo takes this "I paid" back: off the phone, and out of the queue before it's sent. A price checked since
    // then is kept (undo in trips.js).
    const after = { checks, trip: { ...trip }, ended };
    const undo = { label: "Undo", run: () => {
      outbox = [...BuleShared.drop(outbox, now), ...before.dropped];
      store.set(OUTBOX, JSON.stringify(outbox));
      const was = BuleTrips.undo(before, after, { checks, trip, ended }, now);
      ({ checks, trip, ended } = was); ({ reports, amend } = before);
      if (!was.fresh) suggest = before.suggest;
      undoUntil = 0;
      if (!before.nudged) nudged.delete(payKey);
      $("nudge").hidden = !amend;
      // They've moved to something else since: the earlier price stands, and is sent as it is.
      if (amend && (amend.city !== state.city || amend.item !== item().id)) releaseHeld();
      justPaid = ""; $("add-msg").textContent = "";
      save(); saveTrip(); renderList(); renderCheck(); renderTrip();
      toast(BuleVerdict.undone({ back, shared: plan.share }));
    } };
    const n = reports.length, ms = BuleShared.HOLD_MS;
    if (saved > 0) {
      toast(`Thanks! You saved ${homeIn(saved, state.city)} on that. ${homeFmt(tripAmount(trip))} this trip.`, ms, undo);
      // Google Analytics gets a rough band in dollars only, never the amount, the item or the prices.
      if (typeof gtag === "function") gtag("event", "trip_saving", { bucket: BuleTrips.bucket(saved * city().toUSD) });
    } else if (replaced) {
      toast(`Updated. Your price for this is now ${local(p)}.`, ms, undo);
    } else {
      // Only what's true: one price changes nothing until enough travellers have added one (verdict.js).
      toast(BuleVerdict.thanks(it, { n, min: MIN_PRICES, shared: plan.share }), ms, undo);
    }
    if (nudge) {
      nudged.add(payKey);
      amend = { city: state.city, item: it.id, quote: p, at: now, held: heldEntry };
      $("nudge").hidden = false;
    }
    renderTrip(); // on a phone the line is under the keypad (app.css), so the keys don't move when it appears
    track("price_added", { city_id: state.city, item_id: it.id });
    offerKeep(saved);
    flush();
  });
  $("clear").addEventListener("click", () => {
    const where = window.BuleAccount && BuleAccount.signedIn() ? "this phone and your account" : "this phone";
    if (reports.some(r => r.city === state.city && r.saved > 0) &&
      !confirm(`Remove your prices for ${city().name} from ${where}? The savings you recorded in ${city().name} are removed too, and come off your trip total.`)) return;
    reports = reports.filter(r => r.city !== state.city);
    // Prices for this city that haven't been sent yet are dropped too, so they never reach the shared table.
    outbox = BuleShared.dropCity(outbox, state.city);
    store.set(OUTBOX, JSON.stringify(outbox));
    if (amend && amend.city === state.city) { amend = null; $("nudge").hidden = true; }
    save(); renderList(); renderCheck(); renderTrip();
    toast(`Removed your prices for ${city().name}`); // also takes any Undo off the screen
  });

  const api = (path, opts = {}) => fetch(SHARING.url.replace(/\/$/, "") + "/rest/v1/" + path, {
    ...opts,
    headers: { apikey: SHARING.anonKey, Authorization: "Bearer " + SHARING.anonKey, "Content-Type": "application/json", ...opts.headers },
  });

  let flushing = false;
  async function flush() {
    if (!sharing || flushing || !navigator.onLine) return;
    flushing = true;
    let sent = false;
    try {
      // Held prices (Undo still on offer, or the "Paid less?" line up) stay in the outbox and wait.
      // One price per request, so one the server turns down doesn't take the others with it.
      for (let next; navigator.onLine && (next = BuleShared.sendable(outbox, Date.now())[0]);) {
        const res = await api("price_reports", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(BuleShared.wire(next)) });
        // 4xx means the server rejected it (bad data or the daily limit), so drop it rather than retry forever.
        if (!res.ok && !(res.status >= 400 && res.status < 500)) break;
        outbox = outbox.filter(o => o !== next);
        store.set(OUTBOX, JSON.stringify(outbox));
        sent = sent || res.ok;
      }
    } catch {} // offline or server down: try again later
    finally { flushing = false; }
    if (sent) loadStats();
  }

  async function loadStats() {
    if (!sharing || !navigator.onLine) return;
    try {
      const res = await api("price_stats?select=city_id,item_id,n,p25,median,p75,last_at");
      if (!res.ok) return;
      const next = {};
      for (const r of await res.json()) {
        next[r.city_id + "/" + r.item_id] = { n: +r.n, p25: +r.p25, median: +r.median, p75: +r.p75, last_at: r.last_at };
      }
      stats = next;
      store.set(STATS, JSON.stringify(stats));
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
  // The words under it are the city's own phrase for asking for less, in writing the seller can read: see
  // offerWords in verdict.js. Nothing is translated here, and some cities show the number and the currency only.
  const offerCard = $("offer-card");
  $("offer-btn").addEventListener("click", () => {
    const it = item(), q = Number(digits), v = q && judge(it, q);
    if (!v || !v.move) return;
    const offer = num(v.move[0].v), w = BuleVerdict.offerWords(city());
    $("offer-num").textContent = offer;
    // Sized so the whole number fits across the screen, however many digits it has.
    $("offer-num").style.fontSize = `min(${Math.floor(150 / Math.max(offer.length, 3))}vw, 30vh)`;
    $("offer-cur").textContent = city().unit;
    const say = $("offer-say"), roman = $("offer-roman"), means = $("offer-means");
    say.hidden = means.hidden = !w; roman.hidden = !w || !w.small;
    say.textContent = w ? w.big : ""; say.lang = w ? w.bigLang : "";
    roman.textContent = w ? w.small : ""; roman.lang = w ? w.smallLang : "";
    means.textContent = w ? w.means : "";
    offerCard.showModal();
    const phrase = !w ? "no" : w.small ? "native" : "yes";
    if (typeof gtag === "function") gtag("event", "show_offer", { city_id: state.city, item_id: it.id, verdict: v.state, phrase });
  });
  offerCard.addEventListener("click", () => offerCard.close());

  // ---------- share a verdict ----------
  // Tagged, so friends who arrive from a shared verdict or trip card can be counted (the tags name the
  // card and the city, nothing about either person). account.js tidies them out of the address on arrival.
  const shareTags = (kind, cityId) => `utm_source=share&utm_medium=${kind}&utm_campaign=${cityId}`;
  const shareUrl = (it) => `https://bule.life/?city=${state.city}&item=${it.id}&${shareTags("verdict", state.city)}`;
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
      // The softer words for an estimate ("Looks very high.") are longer, so shrink the type until they fit.
      let px = 150; g.fillStyle = ink; g.font = font(1000, px);
      while (px > 80 && g.measureText(v.word).width > W - 240) g.font = font(1000, px -= 6);
      g.fillText(v.word, 120, 680);
      g.font = font(600, 46);
      const words = `${BuleVerdict.usual(it, range(it))}.`.split(" "); let line = "", y = 800;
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
    const text = `Quoted ${local(q)} for ${it.name.charAt(0).toLowerCase() + it.name.slice(1)} in ${city().name}. Bule says: ${v.word} (${BuleVerdict.usual(it, range(it)).replace(/^./, ch => ch.toLowerCase())})`;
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
    sendShare(text, `https://bule.life/?city=${ids[ids.length - 1]}&${shareTags("trip", ids[ids.length - 1])}`, () => tripCard(t));
  });
  $("trip-x").addEventListener("click", () => { suggest = null; renderTrip(); });
  $("trip-new").addEventListener("click", () => {
    if (!confirm("Start a new trip? The savings total starts again from zero. Your prices stay on this phone.")) return;
    // `reset` is so the old trip doesn't come back from the account, or from another phone (sync.js).
    trip = null; suggest = null; kept = { ...kept, reset: Date.now() }; saveTrip(); renderTrip();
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
  // With no guess and no city chosen, choosing where they're going is the main button and Start comes second.
  // Once there's a city (guessed, or just picked from the list), Start is the main button again.
  const welcomeCity = () => {
    const c = $("welcome-city"), go = $("welcome-go");
    c.className = unpicked ? "paid-btn" : "chip";
    c.textContent = unpicked ? "Choose where you're going" : `Where are you going? ${city().name}`;
    go.className = unpicked ? "link start-with" : "paid-btn";
    go.textContent = unpicked ? `Or start with ${city().name}` : "Start";
  };
  function openWelcome() {
    welcomeCity(); welcome.showModal();
    funnel("welcome_shown", { first_visit: store.get(WELCOMED) ? "no" : "yes" });
    // Focus the close button at the top, not Start: phones scroll to whatever has focus, which pushed the title off the top.
    $("welcome-x").focus({ preventScroll: true });
    const top = () => { welcome.querySelector(".sheet-in").scrollTop = 0; welcome.scrollTop = 0; };
    top(); requestAnimationFrame(top);
  }
  $("welcome-city").addEventListener("click", (e) => openPicker("city", e.currentTarget));
  picker.addEventListener("close", welcomeCity);
  const closeWelcome = () => { store.set(WELCOMED, "yes"); welcome.close(); };
  // "Every price is our own estimate for now", from the same count as the note under each list (verdict.js).
  $("welcome-note").textContent = BuleVerdict.welcomeNote(Object.values(CITIES).flatMap(c => c.items));
  $("welcome-go").addEventListener("click", () => { funnel("welcome_start", { city_id: state.city }); closeWelcome(); });
  $("welcome-x").addEventListener("click", () => { funnel("welcome_close"); closeWelcome(); });
  welcome.addEventListener("cancel", () => { funnel("welcome_close"); store.set(WELCOMED, "yes"); });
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
  // `action` adds one button to the message, like Undo: { label, run }. It goes when the message does.
  function toast(msg, ms = 2400, action) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    if (action) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = action.label;
      b.addEventListener("click", () => { clearTimeout(toastTimer); t.classList.remove("show"); t.textContent = ""; action.run(); });
      t.append(" ", b);
    }
    // The text is put back on its own so a button that has slid off the screen can't still be reached.
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.classList.remove("show"); if (action) t.textContent = msg; }, ms);
  }

  // ---------- offline and install ----------
  const status = $("status");
  let offlineReady = false;
  function updateStatus() {
    if (!navigator.onLine) { status.hidden = false; status.className = "status off"; status.textContent = "Offline"; }
    else if (offlineReady) { status.hidden = false; status.className = "status"; status.textContent = "Works offline"; }
    else status.hidden = true;
  }
  // On a phone the header only has room for a dot, so the words are said as a message: once per phone when
  // Bule has been saved, and once per visit when the signal goes.
  const SAVED_SAID = "bule.offline.v1";
  let saidNoSignal = false;
  // A message would sit behind an open sheet, so it waits until the sheet is closed.
  function whenClear(fn) {
    const d = document.querySelector("dialog[open]");
    if (d) d.addEventListener("close", () => whenClear(fn), { once: true }); else fn();
  }
  // A message that can wait, so it isn't over the keys while someone is using them (the rule is in first.js).
  let lastTouch = Date.now(); // opening the page counts: the first price is often typed straight away
  for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => { lastTouch = Date.now(); }, { capture: true, passive: true });
  function whenQuiet(fn) {
    whenClear(() => {
      const wait = BuleFirst.quietWait({ now: Date.now(), lastTouch, undoUntil });
      if (wait) setTimeout(() => whenQuiet(fn), wait); else fn();
    });
  }
  addEventListener("online", () => { updateStatus(); flush(); loadStats(); });
  addEventListener("offline", () => {
    updateStatus();
    if (saidNoSignal) return;
    saidNoSignal = true;
    whenClear(() => { if (!navigator.onLine) toast("No signal. Prices still work.", 4000); });
  });

  // Service workers need https or localhost, so this does nothing when the file is opened directly.
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    // Newer prices, or a newer app, have been saved on the phone (see sw.js). update.js holds the rule: reload
    // when nothing is typed, otherwise offer it, and never on a first visit, when Bule is only being saved.
    const hadWorker = !!navigator.serviceWorker.controller;
    let updated = false;
    // A reload for an update is noted for this tab, so a second signal for the same release, a moment later,
    // can't make the page jump twice. Session storage can be blocked, so it's never relied on.
    const RELOADED = "bule.reloaded";
    const lastReload = () => { try { return Number(sessionStorage.getItem(RELOADED)) || 0; } catch { return 0; } };
    const reload = () => { try { sessionStorage.setItem(RELOADED, String(Date.now())); } catch {} location.reload(); };
    const newCopy = () => {
      const what = BuleUpdate.next({ hadWorker, typed: !!digits, sheetOpen: !!document.querySelector("dialog[open]"),
        done: updated, lastReload: lastReload(), now: Date.now() });
      if (what === "nothing") return;
      updated = true;
      if (what === "reload") reload();
      else whenClear(() => toast("New prices ready.", 30000, { label: "Tap to refresh", run: reload }));
    };
    navigator.serviceWorker.addEventListener("controllerchange", newCopy);
    navigator.serviceWorker.addEventListener("message", (e) => { if (BuleUpdate.isNews(e.data)) newCopy(); });
    navigator.serviceWorker.register("sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        offlineReady = true; updateStatus();
        if (store.get(SAVED_SAID)) return;
        whenQuiet(() => { store.set(SAVED_SAID, "yes"); toast("Saved. Bule now works with no signal.", 4000); });
      })
      .catch(() => {});
  }
  updateStatus();

  // Chrome and Edge offer their own install prompt, and hand it over in `beforeinstallprompt`. It's kept so the
  // Install button and the line after a verdict can show it at a useful moment, and it can be used once.
  // Safari and Firefox have no prompt, so they get the steps instead.
  let installPrompt = null;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /android/i.test(ua);
  // Inside Instagram, Facebook or TikTok's own browser nothing can be added to the home screen, so Install
  // gives the steps to open Bule in Safari or Chrome first (first.js spots those browsers).
  const inApp = BuleFirst.inApp(ua), browser = ios ? "Safari" : "Chrome";
  const installBtn = $("install"), installHelp = $("install-help"), invite = $("invite");
  installBtn.hidden = !!standalone;
  // Analytics hears when the install line was shown (install_prompt_shown), when Install was tapped
  // (install_click), and how the browser's own prompt or the line ended (install_prompt, with a result).
  // Each says where it was, the kind of phone, and whether it was inside Instagram, Facebook or TikTok.
  // iPhones never report an install, so install_click is the nearest count there is for them.
  const platform = ios ? "ios" : android ? "android" : "desktop";
  const installSeen = (name, placement, extra) => funnel(name, { placement, platform, in_app: inApp ? "yes" : "no", ...extra });
  const installEvent = (result, placement) => installSeen("install_prompt", placement, { result });
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; installBtn.hidden = false; });
  async function install(placement) {
    installSeen("install_click", placement, { prompt: installPrompt ? "browser" : "steps" });
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = null; // the browser lets a prompt be shown once
      try { prompt.prompt(); installEvent((await prompt.userChoice).outcome, placement); } catch {}
      return;
    }
    const steps = inApp ? ["Tap the menu, the three dots. It's usually at the top right.",
                           `Tap <b>Open in ${browser}</b>. It may say <b>Open in browser</b> or <b>Open in external browser</b>.`,
                           `In ${browser}, tap <b>Install</b> at the top of Bule.`]
      : ios ? ["Tap the Share button, the square with an arrow. In Safari it's at the bottom of the screen. In Chrome it's at the top.",
               "Scroll down and tap <b>Add to Home Screen</b>.", "Tap <b>Add</b>."]
      : android ? ["Open your browser's menu, the three dots.", "Tap <b>Install app</b> or <b>Add to Home screen</b>.",
                   "If you don't see either, open this page in Chrome and try again."]
      : /safari/i.test(ua) && !/chrome|chromium|edg/i.test(ua) ? ["In the menu bar, choose <b>File</b>, then <b>Add to Dock</b>."]
      : ["Look for the install icon at the right of the address bar, or open the browser menu and choose <b>Install Bule</b>.",
         "If there isn't one, open Bule on your phone instead, where it's most useful."];
    $("install-h").textContent = inApp ? `Open Bule in ${browser} first` : "Add Bule to your home screen";
    $("install-steps").innerHTML = steps.map(t => `<li>${t}</li>`).join("");
    const where = inApp === "this app" ? "This app's built-in browser" : `${inApp}'s built-in browser`;
    $("install-note").textContent = inApp
      ? `${where} can't add Bule to your home screen, and it won't keep your prices for next time. No menu? Copy the link and paste it into ${browser}.`
      : "After that, open Bule from your home screen. It works with no signal.";
    $("install-copy").hidden = !inApp;
    $("install-copy").textContent = "Copy the link";
    installHelp.showModal();
    // The steps to leave Instagram, Facebook or TikTok's browser were shown. `app` is which one, never who.
    if (inApp) funnel("open_in_browser_hint", { placement: "install", platform, app: inApp });
  }
  installBtn.addEventListener("click", () => install("header"));
  // The link opens the same city in the other browser. It carries nothing about the person.
  $("install-copy").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(`${location.origin}${location.pathname}?city=${state.city}`); e.currentTarget.textContent = "Copied"; }
    catch { e.currentTarget.textContent = "Couldn't copy. Type bule.life instead."; }
  });
  $("install-x").addEventListener("click", () => installHelp.close());
  installHelp.addEventListener("click", (e) => { if (e.target === installHelp) installHelp.close(); });
  addEventListener("appinstalled", () => { installBtn.hidden = true; invite.hidden = true; toast("Bule installed"); track("install"); });

  // ---------- "Add Bule to your home screen", once, after the first verdict ----------
  // Offline use is the reason to keep Bule, and it works best from the home screen. So the first time a verdict
  // has settled, one line under the keypad says so, wired to the same Install steps. Once per phone, and never
  // when Bule is already on the home screen. On a computer it only shows if the browser has offered a prompt.
  const INVITED = "bule.invite.v1";
  // Anything that changes height above the keypad moves it. Scroll by the same amount, so the keys stay under the thumb.
  // But never so far that the number being typed leaves the top of the screen: first.js caps it, with a little room.
  function steady(change) {
    const before = $("pad").getBoundingClientRect().top;
    change();
    const moved = $("pad").getBoundingClientRect().top - before;
    const by = BuleFirst.steadyScroll(moved, $("entry-wrap").getBoundingClientRect().top - 8);
    if (by) window.scrollBy({ top: by, behavior: "instant" });
  }
  function offerInstall() {
    if (standalone || store.get(INVITED) || !(installPrompt || ios || android)) return;
    if (!$("nudge").hidden || document.querySelector("dialog[open]")) return; // busy: the next verdict will do
    store.set(INVITED, "yes");
    $("invite-before").textContent = "Going soon? ";
    $("invite-go").textContent = inApp ? `Open Bule in ${browser}` : "Add Bule to your home screen";
    $("invite-after").textContent = inApp ? " to keep it on your phone. There it works with no signal." : " and it works with no signal.";
    invite.hidden = false;
    installSeen("install_prompt_shown", "verdict");
  }
  $("invite-go").addEventListener("click", () => { invite.hidden = true; install("verdict"); });
  $("invite-x").addEventListener("click", () => { invite.hidden = true; installEvent("closed", "verdict"); });

  // ---------- "Keep your trip: save it to a free account", once ----------
  // The one moment Bule asks for an account: after a first saving or a second real check, when there's a trip
  // worth keeping. Once per phone, never to someone signed in, and only once accounts really do save a trip
  // (account.js asks the database, so nothing is promised before account-data.sql has been run). The rule is
  // in sync.js. It never changes a price or a verdict.
  const KEEP = "bule.keep.v1", keepLine = $("keep");
  const keepEvent = (action) => { if (typeof gtag === "function") gtag("event", "account_prompt", { action }); };
  function offerKeep(saved) {
    const A = window.BuleAccount;
    const ask = () => ({ signedIn: A.signedIn(), seen: !!store.get(KEEP), checks: trip ? trip.checks : 0, saved,
      busy: !$("nudge").hidden || !invite.hidden || !!document.querySelector("dialog[open]") });
    // Decided before asking the database anything, and again when it answers, in case something changed.
    if (!A || !A.canSave || !BuleSync.offerKeep({ ...ask(), saves: true })) return;
    A.canSave().then((saves) => {
      if (!BuleSync.offerKeep({ ...ask(), saves })) return;
      store.set(KEEP, "yes");
      keepLine.hidden = false;
      keepEvent("shown");
    });
  }
  $("keep-go").addEventListener("click", () => { keepLine.hidden = true; keepEvent("tapped"); BuleAccount.open("signup"); });
  $("keep-x").addEventListener("click", () => { keepLine.hidden = true; keepEvent("closed"); });

  // ---------- the account's copy of the prices and trip ----------
  // account.js fetches and sends; sync.js merges. This hands over this phone's copy, and takes the merged one.
  if (window.BuleAccount && BuleAccount.onData) BuleAccount.onData({
    get: () => ({ v: 1, at: kept.at, reports, removed: kept.removed, restored: kept.restored, reset: kept.reset, trip, ended }),
    set(doc) {
      reports = savedReports = doc.reports; trip = doc.trip; ended = doc.ended;
      kept = { removed: doc.removed, restored: doc.restored, reset: doc.reset, at: doc.at };
      store.set(KEPT, JSON.stringify(kept)); store.set(REPORTS, JSON.stringify(reports));
      try { store.set(TRIP, JSON.stringify({ trip, ended, checks })); } catch {}
      if (amend && !reports.some(r => r.at === amend.at)) { amend = null; $("nudge").hidden = true; } // removed on another phone
      keepLine.hidden = true;
      renderList(); renderCheck(); renderTrip();
    },
    busy: () => Date.now() < undoUntil,
    city: () => state.city,
  });

  $("add-note").textContent = sharing
    ? "Your prices show as marks on the scale, and are shared with other travellers without your name. If you're offline, they're sent when you're back online."
    : "Your prices show as marks on the scale. They stay on this phone.";

  // A first visit from a link that names a city (an ad, a shared verdict, a price page) skips the welcome sheet:
  // they came for that city. One line in the empty card says what to do instead, and the sheet counts as seen,
  // so it doesn't turn up on their second visit.
  const seen = store.get(WELCOMED);
  if (!seen && CITIES[linked]) { intro = true; store.set(WELCOMED, "yes"); }
  renderCity();
  if (!seen && !CITIES[linked] && !standalone) openWelcome();
  // "home" tells you whether it was opened from the home screen or in the browser.
  track("open", { city_id: state.city, detail: standalone ? "home" : "browser" });
  flush();
  loadStats();
})();
