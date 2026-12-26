// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// What a Bule account keeps: the rules, with no page, storage or network code, so tools/test_sync.js can test them.
//
// Signed in, the prices you recorded with "I paid" and your trip are saved to your account as one small record
// (a "doc"), so they're still there on a new phone or in another browser. account.js fetches and sends it,
// app.js owns the prices and the trip, and this file decides how two copies become one.
//
// A doc: { v, at, reports, removed, restored, trip, ended, reset }
//   reports   the "I paid" records, exactly as app.js keeps them. One is never edited: a correction removes
//             the old record and adds a new one.
//   removed   records taken off (Undo, a correction, "Remove my prices for this city"): { key: when }. Without
//             this, a price removed on one phone would come straight back from the other.
//   restored  records put back after being removed (an Undo of a correction): { key: when }. The later of the
//             two wins, so the same answer comes out on every phone.
//   trip      the trip now, and `ended` the last one that ended. `reset` is when "New trip" was last tapped.
//   at        when this copy last changed on its phone.
//
// How two copies merge, "by timestamp":
//   - A record is kept if either copy has it, unless it was removed later than it was (re)added.
//   - Trips up to 30 quiet days apart are one trip (the same rule as trips.js): earliest start, latest activity,
//     both lists of cities. The count of prices checked is the larger of the two, never the sum, so merging the
//     same phones twice can't inflate it.
//   - A trip from before the last "New trip" doesn't come back. A trip with 30 quiet days has ended.
// The checks waiting for an "I paid" stay on the phone: they only matter for a few hours.
//
// One account's copy is never merged into another's without asking: see "two people, one phone" below.
const BuleSync = (() => {
  const DAY = 24 * 60 * 60 * 1000;
  const GAP_DAYS = 30;   // the same 30 quiet days that end a trip in trips.js (the test checks they match)
  const MAX_GONE = 1000; // removals remembered, newest first. Past that, the oldest are forgotten.

  const num = (n) => typeof n === "number" && isFinite(n);
  const str = (s) => typeof s === "string" && s.length > 0 && s.length <= 60;
  const key = (r) => `${r.at}/${r.city}/${r.item}`;

  // ---------- tidying a copy, so two phones always write the same thing the same way ----------
  // Anything that isn't a record app.js could have written is dropped. The account's copy comes from the
  // network, so it's never trusted to be the right shape.
  function report(r) {
    if (!r || !str(r.city) || !str(r.item) || !num(r.price) || !(r.price >= 0) || !num(r.at)) return null;
    const out = { city: r.city, item: r.item, price: r.price, at: r.at };
    if (num(r.quote) && num(r.saved) && r.saved > 0) { out.quote = r.quote; out.saved = r.saved; }
    return out;
  }
  function tidyTrip(t) {
    if (!t || !num(t.start) || !num(t.last)) return null;
    // A trip saved before trips could cross cities has `city` instead of `cities`.
    const list = Array.isArray(t.cities) ? t.cities : t.city ? [t.city] : [];
    const out = { cities: [...new Set(list.filter(str))], start: t.start, last: Math.max(t.start, t.last),
                  checks: num(t.checks) && t.checks > 0 ? Math.floor(t.checks) : 0 };
    if (num(t.end)) out.end = t.end;
    return out;
  }
  // { key: when }, newest MAX_GONE only, keys in order.
  function times(m) {
    const all = Object.entries(m && typeof m === "object" ? m : {}).filter(([k, t]) => k.length <= 140 && num(t));
    all.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    return Object.fromEntries(all.slice(0, MAX_GONE).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
  }
  const order = (a, b) => a.at - b.at || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
  function tidy(doc) {
    const d = doc && typeof doc === "object" ? doc : {};
    const seen = new Set();
    const reports = (Array.isArray(d.reports) ? d.reports : []).map(report)
      .filter((r) => r && !seen.has(key(r)) && seen.add(key(r))).sort(order);
    return { v: 1, at: num(d.at) ? d.at : 0, reports, removed: times(d.removed), restored: times(d.restored),
             trip: tidyTrip(d.trip), ended: tidyTrip(d.ended), reset: num(d.reset) ? d.reset : 0 };
  }

  // ---------- what changed on this phone ----------
  // app.js calls this each time it saves, with the records before and after. Whatever went is remembered as
  // removed, and whatever came back as restored, so every place that removes a price (Undo, a correction,
  // "Remove my prices for this city") is covered without knowing about accounts.
  // Returns the same `meta` when nothing changed, so the caller can tell.
  function track(before, after, meta, now) {
    const had = new Set((before || []).map(key)), has = new Set((after || []).map(key));
    const removed = { ...(meta && meta.removed) }, restored = { ...(meta && meta.restored) };
    let changed = false;
    for (const k of had) if (!has.has(k)) { removed[k] = Math.max(now, (restored[k] || 0) + 1); changed = true; }
    for (const k of has) if (!had.has(k)) {
      changed = true;
      if (removed[k] != null) restored[k] = Math.max(now, removed[k]);
    }
    return changed ? { ...meta, removed: times(removed), restored: times(restored), at: now } : meta;
  }

  // ---------- merging two copies ----------
  const later = (a, b) => { // { key: when } from both, the later time for each
    const out = { ...a };
    for (const [k, t] of Object.entries(b)) if (!(out[k] >= t)) out[k] = t;
    return out;
  };
  const union = (a, b) => [...new Set([...a, ...b])];

  // A trip from before the last "New trip" is gone. One still going when it was tapped starts from there.
  const afterReset = (t, reset) => (!t || t.last <= reset ? null : t.start < reset ? { ...t, start: reset } : t);

  // Two trips into one, or the later one with the earlier one set aside as ended.
  // `first` is the trip from the copy that changed most recently.
  function joinTrips(first, second) {
    if (!first || !second) return { trip: first || second, aside: null };
    if (first.start === second.start) { // the same trip on two phones: the newer copy, with both lists of cities
      return { trip: { ...first, cities: union(first.cities, second.cities), last: Math.max(first.last, second.last) }, aside: null };
    }
    const [early, late] = first.start < second.start ? [first, second] : [second, first];
    if (late.start - early.last > GAP_DAYS * DAY) return { trip: late, aside: early }; // two trips, 30 quiet days apart
    return { trip: { cities: union(early.cities, late.cities), start: early.start, last: Math.max(early.last, late.last),
                     checks: Math.max(early.checks, late.checks) }, aside: null };
  }

  const asEnded = (t) => (t ? { ...t, end: num(t.end) ? t.end : t.last } : null);
  const latestEnded = (list) => list.filter(Boolean).reduce((best, t) => (!best || t.end > best.end ? t : best), null);

  function merge(mine, theirs, now) {
    const a = tidy(mine), b = tidy(theirs);
    const [newer, older] = b.at > a.at ? [b, a] : [a, b];
    const removed = times(later(a.removed, b.removed)), restored = times(later(a.restored, b.restored));
    const gone = (r) => removed[key(r)] != null && removed[key(r)] > (restored[key(r)] || 0);
    const seen = new Set();
    const reports = [...newer.reports, ...older.reports]
      .filter((r) => !gone(r) && !seen.has(key(r)) && seen.add(key(r))).sort(order);

    const reset = Math.max(a.reset, b.reset);
    let { trip, aside } = joinTrips(afterReset(newer.trip, reset), afterReset(older.trip, reset));
    // 30 quiet days: the trip has ended, here as on the phone.
    if (trip && now - trip.last > GAP_DAYS * DAY) { aside = latestEnded([asEnded(aside), asEnded(trip)]); trip = null; }
    const ended = latestEnded([asEnded(newer.ended), asEnded(older.ended), asEnded(aside)]);
    return { v: 1, at: Math.max(a.at, b.at), reports, removed, restored, trip, ended, reset };
  }

  // True when two copies hold the same thing, however they were written down.
  const same = (a, b) => JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));

  // How many records `after` has that `before` didn't: "3 saved prices are back on this phone".
  function added(before, after) {
    const had = new Set(tidy(before).reports.map(key));
    return tidy(after).reports.filter((r) => !had.has(key(r))).length;
  }

  // ---------- two people, one phone ----------
  // Signing out leaves the prices and trip on the phone. If someone else then signs in on it, merging would
  // put the first person's prices and trip on the second person's account, and hand the second person's back
  // to the first. So the phone remembers which account its copy was last saved to (`last`), and when a
  // different one (`who`) signs in while there is something on the phone, the traveller is asked first.
  //   "merge"  the same account, a phone never saved to any account, or nothing on the phone
  //   "ask"    the phone holds prices or a trip last saved to a different account
  const holds = (doc) => { const d = tidy(doc); return d.reports.length > 0 || !!d.trip || !!d.ended; };
  function handover({ last, who, mine }) {
    return !!last && !!who && last !== who && holds(mine) ? "ask" : "merge";
  }
  // "Keep them apart": the first person's copy is put aside on the phone, under their own account, and the
  // phone starts again from the second person's account. `aside` is { accountId: doc }.
  function putAside(aside, id, doc, now) {
    const out = { ...(aside && typeof aside === "object" ? aside : {}) };
    out[id] = out[id] ? merge(out[id], doc, now) : tidy(doc);
    return out;
  }
  // When that first person signs in here again, their copy comes back, merged with whatever is on the phone.
  // Gives { mine, aside, changed }.
  function takeBack(aside, id, mine, now) {
    const all = aside && typeof aside === "object" ? aside : {};
    if (!id || !all[id]) return { mine, aside: all, changed: false };
    const { [id]: theirs, ...rest } = all;
    return { mine: merge(mine, theirs, now), aside: rest, changed: true };
  }

  // ---------- "Keep your trip: save it to a free account" ----------
  // One line, once per phone, and only when it's true and useful: accounts really do save a trip (`saves`),
  // nobody is signed in, and the traveller has got something out of Bule: a first saving, or a second real
  // check. An example price is never a check. `busy` is another message or sheet already on screen.
  function offerKeep({ saves, signedIn, seen, busy, checks, saved }) {
    return !!saves && !signedIn && !seen && !busy && (saved > 0 || checks >= 2);
  }

  // ---------- the sign-up form ----------
  // What goes on a new account. The "email me" box is only ever recorded when it was ticked, with the city
  // it was ticked for and when, so there's a record of the yes.
  function signupData({ name, emailMe, city, now }) {
    const data = {};
    if (name) data.full_name = name;
    if (emailMe === true) Object.assign(data, cityEmails(true, city, now));
    return data;
  }
  // Ticking or unticking "Email me when Bule adds or checks my city" on an account that already exists.
  function cityEmails(on, city, now) {
    return on === true
      ? { city_emails: true, city_emails_city: str(city) ? city : null, city_emails_at: new Date(now).toISOString() }
      : { city_emails: false, city_emails_city: null, city_emails_at: new Date(now).toISOString() };
  }

  // Which way the account sheet opens. Someone who has never signed in on this phone is far more likely to be
  // making an account than coming back to one.
  const firstMode = (everSignedIn) => (everSignedIn ? "signin" : "signup");

  return { GAP_DAYS, MAX_GONE, key, tidy, track, merge, same, added, handover, putAside, takeBack, offerKeep, signupData, cityEmails, firstMode };
})();
if (typeof module !== "undefined") module.exports = BuleSync;
