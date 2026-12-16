// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// "You've saved £X this trip": the rules, with no page or storage code, so tools/test_trips.js can test them.
// app.js keeps everything on the phone, in localStorage next to the prices you add. Nothing here is sent anywhere.
//
// How a saving is counted:
//   A saving is only ever a real pair: a price you checked (the quote) and then a lower price you recorded with
//   "I paid". Saving = quote - paid. If you paid the quote or more, the saving is 0. A check on its own never
//   counts as a saving, however high the verdict says it is.
//   The quote is the most recent price you checked for the same item in the same city, in the last QUOTE_HOURS,
//   that is higher than what you paid. So "checked 600,000, haggled, typed 350,000, tapped I paid" counts
//   600,000 - 350,000, even though 350,000 was checked too. Once a payment uses up the checks for an item,
//   they're cleared, so one quote can't be counted twice.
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
  function quoteFor(checks, city, item, paid, now) {
    const hits = (checks || []).filter(c => c.city === city && c.item === item && c.price > paid &&
      c.at <= now && now - c.at <= QUOTE_HOURS * 3600e3);
    return hits.length ? hits[hits.length - 1].price : null;
  }

  // After a payment, that item's checks are used up.
  const useChecks = (checks, city, item) => (checks || []).filter(c => !(c.city === city && c.item === item));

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

  return { TRIP_GAP_DAYS, QUOTE_HOURS, addCheck, quoteFor, useChecks, saving, expired, cities, touch, savedByCity, savings, title, sendable, release, bucket };
})();
if (typeof module !== "undefined") module.exports = BuleTrips;
