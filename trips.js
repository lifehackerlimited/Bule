// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// "You've saved £X this trip": the rules, with no page or storage code, so tools/test_trips.js can test them.
// app.js keeps everything on the phone, in localStorage next to the prices you add. For someone who's signed in,
// the "I paid" records and the trip are also saved to their own account (sync.js). Nothing else is sent anywhere.
//
// How a saving is counted:
//   A saving is only ever a real pair: a price you checked (the quote) and then a lower price you recorded with
//   "I paid". Saving = quote - paid. If you paid the quote or more, the saving is 0. A check on its own never
//   counts as a saving, however high the verdict says it is.
//   The quote is the most recent price you checked for the same item in the same city, in the last QUOTE_HOURS,
//   that is higher than what you paid. So "checked 600,000, haggled, typed 350,000, tapped I paid" counts
//   600,000 - 350,000, even though 350,000 was checked too. Once a payment uses up the checks for an item,
//   they're cleared, so one quote can't be counted twice.
//   A quote far above the usual range (app.js passes 10 times the item's high) is a typo, like an extra zero,
//   and is ignored: an earlier, believable check is used instead, or there's no saving.
//   The price you paid isn't a second "price checked", even if it sat on the keypad for a moment before
//   "I paid": one haggle (a quote, then the price paid) counts as one check on the trip card.
//
// What a trip is:
//   Every check and payment, in any city, until either
//   - 30 days pass with no checks or payments (the next one starts a new trip), or
//   - you tap "New trip".
//   Changing city doesn't end a trip: Bali, then Lombok, then the Gilis is one trip. The trip keeps the cities
//   you checked or paid in, in order, for the card ("My trip to Bali & Lombok").
const BuleTrips = (() => {
  const DAY = 24 * 60 * 60 * 1000;
  const TRIP_GAP_DAYS = 30;
  const QUOTE_HOURS = 12;
  const MAX_CHECKS = 30; // checks kept while waiting for an "I paid", newest last

  // A check that's still waiting for a payment: { city, item, price, at }.
  function addCheck(checks, check) {
    return [...(checks || []).filter(c => check.at - c.at <= QUOTE_HOURS * 3600e3), check].slice(-MAX_CHECKS);
  }

  // The quote a payment is compared with, or null when there isn't a real one.
  // `max`, when given, is the highest believable quote: anything above it is a typo and is skipped.
  function quoteFor(checks, city, item, paid, now, max) {
    const hits = (checks || []).filter(c => c.city === city && c.item === item && c.price > paid &&
      !(max > 0 && c.price > max) && c.at <= now && now - c.at <= QUOTE_HOURS * 3600e3);
    return hits.length ? hits[hits.length - 1].price : null;
  }

  // True when the price being paid was itself counted as a check, on top of another check for the same item
  // (the quote). Then the trip's count of prices checked is one too high. A price checked and then paid as it
  // was, with no other check, stays counted: that was a real check.
  function paidWasChecked(checks, city, item, paid) {
    const same = (checks || []).filter(c => c.city === city && c.item === item);
    return same.some(c => c.price === paid) && same.some(c => c.price !== paid);
  }

  // After a payment, that item's checks are used up.
  const useChecks = (checks, city, item) => (checks || []).filter(c => !(c.city === city && c.item === item));

  // Undo takes back one payment, made at `at`, and only that. A price checked in the seconds between the payment
  // and Undo stays: it can still be the quote for a later "I paid", and still counts in the trip.
  // `before`, `after` and `cur` are each { checks, trip, ended }: before the payment, just after it, and now.
  // `fresh` is true when a trip that ended to make room for this one stays ended.
  function undo(before, after, cur, at) {
    const later = (cur.checks || []).filter(c => c.at > at);
    const checks = [...(before.checks || []), ...later];
    if (!cur.trip) return { checks, trip: null, ended: cur.ended, fresh: true }; // "New trip" was tapped meanwhile
    const extra = cur.trip.checks - (after.trip ? after.trip.checks : 0);
    if (!(extra > 0)) return { checks, trip: before.trip, ended: before.ended, fresh: false };
    const went = later.map(c => c.city);
    if (before.trip && before.trip.start === cur.trip.start) {
      return { checks, trip: { ...cur.trip, cities: [...new Set([...cities(before.trip), ...went])], checks: before.trip.checks + extra },
               ended: before.ended, fresh: false };
    }
    // The payment had started this trip, so it starts from the first check after it instead.
    return { checks, trip: { ...cur.trip, cities: went.length ? [...new Set(went)] : cities(cur.trip), start: later.length ? later[0].at : cur.trip.start, checks: extra },
             ended: cur.ended, fresh: true };
  }

  const saving = (quote, paid) => (quote && paid < quote ? quote - paid : 0);

  const expired = (trip, now) => !!trip && now - trip.last > TRIP_GAP_DAYS * DAY;

  // The trip's cities. A trip saved before trips could cross cities has `city` instead of `cities`.
  const cities = (trip) => (!trip ? [] : trip.cities || (trip.city ? [trip.city] : []));

  // Something happened in `city` at `now` (a check or a payment). Returns the trip it belongs to, and the trip
  // that just ended (after 30 quiet days) to make room for it, if any.
  function touch(trip, city, now) {
    if (!trip || expired(trip, now)) {
      return { trip: { cities: [city], start: now, last: now, checks: 0 }, ended: trip || null };
    }
    const list = cities(trip);
    const { city: _old, ...rest } = trip;
    return { trip: { ...rest, cities: list.includes(city) ? list : [...list, city], last: Math.max(trip.last, now) }, ended: null };
  }

  // The "I paid" records ({ city, at, saved }) with a saving in this trip. An ended trip has `end`.
  const inTrip = (reports, trip) => !trip ? [] : (reports || [])
    .filter(r => r.at >= trip.start && (trip.end == null || r.at <= trip.end) && r.saved > 0);
  // Savings per city, each in that city's own money: the page converts them to your money and adds them up.
  const savedByCity = (reports, trip) => inTrip(reports, trip)
    .reduce((m, r) => ({ ...m, [r.city]: (m[r.city] || 0) + r.saved }), {});
  const savings = (reports, trip) => inTrip(reports, trip).length; // how many payments saved something

  // The card's title, from the cities' names.
  const title = (names) => names.length === 1 ? `My trip to ${names[0]}`
    : names.length === 2 ? `My trip to ${names[0]} & ${names[1]}` : `My trip: ${names.length} cities`;

  // The shared-price queue (app.js's outbox) can hold back an "I paid" while the "Paid less?" nudge is up,
  // so a quoted price that's then corrected never reaches the shared table. A held entry has `hold: true`.
  // sendable: what may go now. release: drop the hold on one entry, or on all of them (on the next open).
  const sendable = (queue) => (queue || []).filter(o => !o.hold);
  const release = (queue, one) => (queue || []).map(o => {
    if (!o.hold || (one && o !== one)) return o;
    const { hold, ...rest } = o; return rest;
  });

  // For Google Analytics: a rough band in US dollars, never the amount.
  function bucket(usd) {
    if (!(usd > 0)) return "none";
    if (usd < 1) return "under_1";
    if (usd < 5) return "1_to_5";
    if (usd < 20) return "5_to_20";
    if (usd < 50) return "20_to_50";
    return "50_plus";
  }

  return { TRIP_GAP_DAYS, QUOTE_HOURS, addCheck, quoteFor, paidWasChecked, useChecks, undo, saving, expired, cities, touch, savedByCity, savings, title, sendable, release, bucket };
})();
if (typeof module !== "undefined") module.exports = BuleTrips;
