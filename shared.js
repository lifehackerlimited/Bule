// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// Shared prices: the rules that protect them, with no page or storage code, so tools/test_shared.js can test them.
// app.js does the saving and sending. The database has its own copy of the rules that matter most
// (supabase/protect-shared-prices.sql), because a script can skip anything in this file.
//
// What may be shared when someone taps "I paid":
//   - Never a price from an example tap. That was a demonstration, not a payment.
//   - Never a price more than 10 times outside the built-in range. That's a typo, like an extra zero.
//   - Never a price Bule just called "Way over". Sharing those would teach the app the tourist price.
//     It stays on the phone only.
//   - Everything else, after a short wait (HOLD_MS) while the thank-you message offers Undo.
//     A "bit high" price also waits while the "Paid less?" line is up (`hold`, see trips.js).
//   - A second "I paid" for the same item within REPEAT_MS replaces the first, so ten taps are one price.
//
// What replaces a built-in range:
//   Travellers' prices only replace an unchecked sample. A range checked by a scout, the owner or an official
//   price list is never overruled. A traveller range can't move further than half the built-in low or twice
//   the built-in high, and one that sits wholly outside that is left for a person to look at.
//
// Money never comes into it: nothing here reads partners, affiliates or featured listings.
const BuleShared = (() => {
  const HOLD_MS = 10 * 1000;       // how long Undo is offered before a new price can be sent
  const REPEAT_MS = 2 * 60 * 1000; // a second "I paid" for the same item this soon replaces the first
  const TYPO = 10;                 // more than this many times outside the range is a typo
  const FLOOR = 0.5, CEILING = 2;  // how far travellers' prices may move a range: half the low to twice the high
  const CHECKED = ["scout", "owner", "official"]; // sources a person has checked

  // True when a person has checked this item's range. cities.js gives `checked` (a date) today, and `source`
  // is honoured too, so a new kind of check only has to set one of them.
  const isChecked = (it) => !!it && (!!it.checked || CHECKED.includes(String(it.source || "").toLowerCase()));

  // `base` is the built-in item from cities.js, never the travellers' range, so the allowed band can't drift.
  const plausible = (base, price) => price >= base.low / TYPO && price <= base.high * TYPO;

  // Should this "I paid" go to the shared table? `why` says why not: "off", "example", "typo" or "over".
  function decide({ sharing, example, plausible: ok, verdict }) {
    if (!sharing) return { share: false, why: "off" };
    if (example) return { share: false, why: "example" };
    if (!ok) return { share: false, why: "typo" };
    if (verdict === "over") return { share: false, why: "over" };
    return { share: true, why: "" };
  }

  // The queue of prices waiting to be sent (app.js's outbox). An entry may carry `hold: true` (the "Paid less?"
  // line is up), `until` (Undo is still on offer) and `at` (which "I paid" it belongs to). None of those are sent.
  const sendable = (queue, now) => (queue || []).filter(o => !o.hold && !(o.until > now));
  // On the next open nothing is waiting on a message any more, so everything left may go.
  const settle = (queue) => (queue || []).map(({ hold, until, ...rest }) => rest);
  // Only the columns the database has.
  const wire = ({ city_id, item_id, price, currency, device_id }) => ({ city_id, item_id, price, currency, device_id });
  // Drop the unsent price that belongs to one "I paid", or every unsent price for a city.
  const drop = (queue, at) => (queue || []).filter(o => o.at !== at);
  const dropCity = (queue, city) => (queue || []).filter(o => o.city_id !== city);

  // The "I paid" this one replaces: the latest for the same item in the same city, if it was moments ago.
  function lastPaid(reports, city, item, now) {
    const same = (reports || []).filter(r => r.city === city && r.item === item && r.at <= now && now - r.at <= REPEAT_MS);
    return same.length ? same[same.length - 1] : null;
  }

  // The item as the app should show it: the built-in range, or travellers' middle half once enough have added one.
  // `st` is the item's row from the database summary: { n, p25, median, p75, last_at }.
  // `shared` is how many travellers' prices there are. `live` means their range is the one shown.
  // `disputed` means there are enough prices but they sit too far from the built-in range to trust unseen.
  function range(it, st, { min, decimals }) {
    const n = st ? +st.n || 0 : 0; // always a number: it's shown on the page
    if (!st || n < min || isChecked(it)) return { ...it, shared: n };
    if (!(st.p75 > 0) || !(st.p25 > 0)) return { ...it, shared: n, disputed: true };
    const floor = it.low * FLOOR, ceiling = it.high * CEILING;
    if (st.p25 > ceiling || st.p75 < floor) return { ...it, shared: n, disputed: true };
    let low = st.p25, high = st.p75;
    if (high - low < high * 0.1 && st.median > 0) { low = st.median * 0.9; high = st.median * 1.1; } // everyone paid the same: allow a little room
    low = Math.min(Math.max(low, floor), ceiling); high = Math.min(Math.max(high, floor), ceiling);
    const r = (v) => decimals ? Math.round(v * 100) / 100 : Math.round(v);
    return { ...it, low: r(low), high: Math.max(r(high), r(low) + (decimals ? 0.01 : 1)), shared: n, live: true, last: st.last_at };
  }

  // A second tap on "I paid" for the very payment the "Paid less after haggling?" line is up for. It's a double
  // tap, not a new payment. Treating it as one took the line away and sent the quoted price, so the lower price
  // typed next was a plain correction and the saving was lost. `amend` is app.js's note of that payment.
  const isRepeatOfNudged = (amend, city, item, price) =>
    !!amend && amend.city === city && amend.item === item && amend.quote === price;

  return { HOLD_MS, REPEAT_MS, isChecked, plausible, decide, sendable, settle, wire, drop, dropCity, lastPaid, isRepeatOfNudged, range };
})();
if (typeof module !== "undefined") module.exports = BuleShared;
