// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// The verdict, and the words that say where a price came from. No page or storage code, so
// tools/test_verdict.js can test it. app.js does the drawing.
//
// Most of Bule's prices are our own estimates that nobody has checked yet. The colours and the thresholds are
// the same for every price, but an estimate is never spoken about as a fact:
//   - the verdict says "Looks high." rather than "A bit high.", and never "Don't pay this";
//   - the three haggling numbers are marked "Rough guide";
//   - the line under the scale says "Our estimate, October 2026. Not checked yet."
// A price is only called checked when a person checked it, and each kind of check keeps its own wording, so an
// official price list is never shown as a scout's work:
//   official  "Official price, checked March 2027."
//   owner     "Checked in person by Bule, March 2027."
//   scout     "Checked by a local scout, March 2027."
//
// Money never comes into it: nothing here reads partners, affiliates or featured listings.
const BuleVerdict = (() => {
  const CHECKED = {
    official: (when) => `Official price, checked ${when}.`,
    owner: (when) => `Checked in person by Bule, ${when}.`,
    scout: (when) => `Checked by a local scout, ${when}.`,
  };

  // Who checked this item: "official", "owner", "scout", or "" for an estimate. cities.js gives `source` and
  // `checked` (the date) together. An older cities.js gave only `checked`, which always meant a scout.
  function checkedBy(it) {
    if (!it || !it.checked) return "";
    const s = String(it.source || "scout").toLowerCase();
    return CHECKED[s] ? s : "";
  }
  // True when the range on show is our own unchecked guess: not checked by a person, and not travellers' prices.
  const isEstimate = (it) => !!it && !it.live && !checkedBy(it);

  const monthYear = (d) => { const t = new Date(d); return !d || isNaN(t) ? "" : t.toLocaleDateString("en-GB", { month: "long", year: "numeric" }); };
  const prices = (n) => `${n} traveller ${n === 1 ? "price" : "prices"}`;

  // The line under the scale. `sharing` is whether shared prices are switched on, `min` how many are needed.
  function source(it, { sharing, min } = {}) {
    if (it.live) return `Based on ${prices(it.shared)}, latest ${monthYear(it.last)}.`;
    const who = checkedBy(it);
    if (who) return CHECKED[who](monthYear(it.checked) || it.checked) + (it.shared ? ` ${prices(it.shared)} added too.` : "");
    const when = monthYear(it.asof);
    const ours = `Our estimate${when ? ", " + when : ""}.`;
    if (it.disputed) return `${ours} ${prices(it.shared)} added, but they're far from it, so it hasn't been replaced.`;
    if (sharing && it.shared) return `${ours} ${it.shared} of ${min} traveller prices needed to replace it.`;
    return `${ours} Not checked yet.`;
  }

  // The range in a sentence: "Usually 100 to 200 baht" for a checked or traveller range, never for a guess.
  const usual = (it, range) => isEstimate(it) ? `Our estimate: ${range}` : `Usually ${range}`;

  // The small word after an item in the list. Estimates get none: the note under the list covers them.
  const tag = (it) => ({ official: "official price", owner: "checked", scout: "checked" })[checkedBy(it)] || "";

  // The note under a city's list of prices. `items` are the built-in items from cities.js.
  function coverage(items) {
    const n = items.length, done = items.filter(checkedBy).length;
    if (!done) return "These are our estimates. None has been checked on the ground yet.";
    if (done === n) return `All ${n} prices here have been checked.`;
    return `${done} of ${n} prices here have been checked. The rest are our estimates.`;
  }

  // The footer's line about exchange rates. `asOf` is RATES_AS_OF from cities.js, and may be missing.
  function ratesNote(asOf) {
    const when = monthYear(asOf);
    return `Exchange rates are approximate${when ? ", as of " + when + "," : ""} and fixed in the app.`;
  }

  // Thresholds: under 85% of low is suspiciously cheap, up to high is fair, up to 1.5x high is a bit high.
  // They are the same for every price. Only the words change when the range is an estimate.
  // `extra` is how far over the top of the range the quote is, already written as money ("£3.20").
  // `roundTo` rounds an offer to the city's usual step.
  function judge(it, q, { extra, roundTo }) {
    const est = isEstimate(it);
    const than = est ? "more than our estimate" : "more than usual";
    const within = est ? "Within our estimate." : "Within the usual range.";
    const bargain = [
      { label: "Offer", v: roundTo(it.low) },
      { label: "Settle at", v: roundTo((it.low + it.high) / 2) },
      { label: "Walk away above", v: it.high },
    ];
    const move = { move: bargain, rough: est };
    if (q < it.low * 0.85) return { state: "cheap", word: est ? "Looks cheap." : "Cheap.",
      advice: `${est ? "Below our estimate, which hasn't been checked yet." : "Below the usual range."} Check what's included, and agree the currency and the quantity before you pay.` };
    if (q <= it.high) return { state: "fair", word: est ? "Looks fair." : "Fair.",
      advice: it.haggle ? `${within} Pay it, or ask once for a little off.`
        : est ? `${within} That's about what we'd expect.` : `${within} Go ahead.` };
    if (q <= it.high * 1.5) return it.haggle
      ? { state: "high", word: est ? "Looks high." : "A bit high.", advice: `About ${extra} ${than}. ${est ? "Try to bargain it down." : "Bargain it down."}`, ...move }
      : { state: "high", word: est ? "Looks high." : "A bit high.", advice: `About ${extra} ${than}, and this is normally a fixed price. ${it.tip || "Ask to see a menu or price list."}` };
    if (it.haggle) return { state: "over", word: est ? "Looks very high." : "Way over.", ...move,
      advice: est ? `About ${extra} ${than}, which hasn't been checked yet. Bargain, or ask another seller before you decide.`
        : `About ${extra} ${than}. Bargain hard, or walk away. There's usually another seller nearby.` };
    return { state: "over", word: est ? "Looks very high." : "Way over.",
      advice: est ? `About ${extra} ${than}, and this is normally a fixed price. ${it.tip || "Ask to see a price list, or try somewhere else."}`
        : `About ${extra} ${than}, and this is normally a fixed price. Don't pay this. ${it.tip || "Try somewhere else."}` };
  }

  // ---------- after "I paid": what one price does, said truthfully ----------
  // One shared price changes nothing by itself: travellers' prices only replace our estimate once `min`
  // different phones have added one, and never replace a range a person has checked. So the thank-you says
  // that, and never that this price "helps every traveller". `it` is the item as shown (with travellers'
  // prices applied), `n` how many prices this phone has added, `shared` whether this one will be shared.
  function thanks(it, { n, min, shared }) {
    if (!shared) return n === 1 ? "Thanks! Your first price is saved on this phone." : `Thanks! That's ${n} prices saved on this phone.`;
    if (n > 1) return `Thanks! That's ${n} prices you've added.`;
    if (isEstimate(it)) return `Thanks! Your price is added. Once ${min} travellers have added one, their prices replace our estimate.`;
    return "Thanks! Your price is added.";
  }
  // After Undo. `back` is the earlier price that Undo put back, already written as money ("250 baht"), if there was one.
  const undone = ({ back, shared }) => back ? `Undone. Your earlier price of ${back} is back.`
    : shared ? "Removed. That price wasn't saved or shared." : "Removed. That price wasn't saved.";
  // Why a price stayed on the phone, under "Add what you paid". `why` is from BuleShared.decide.
  // An estimate is never called "the usual range".
  function keptBack(it, why) {
    const est = isEstimate(it);
    return {
      typo: `That's far from ${est ? "our estimate" : "the usual range"}, so it's saved on this phone but not shared. Check for a missing or extra zero.`,
      over: `That's well above ${est ? "our estimate" : "the usual price"}, so it's saved on this phone but not shared with other travellers.`,
      example: "That was an example price, so it isn't shared with other travellers.",
    }[why] || "";
  }

  // The welcome sheet's line about where prices come from, from the same count the note under each list uses,
  // so it stays true as prices get checked. `items` is every built-in item in every city.
  function welcomeNote(items) {
    const n = items.length, done = items.filter(checkedBy).length;
    const first = !done ? "Every price is our own estimate for now, and each one says so."
      : done < n ? `${done * 2 < n ? "Most prices are" : "Some prices are still"} our own estimates, and each one says so.`
      : "Every price has been checked, and each one says when.";
    return `${first} Paid something different? Add it.`;
  }

  // ---------- "Show my offer": the words under the number ----------
  // The card is held up to the driver or seller, so its words are for them to read. Nothing is translated
  // here: every phrase comes from the city's own row in data/cities.csv.
  //   - The phrase is the first in "What to say" whose meaning asks for a lower price or a discount.
  //   - Where the city's phrases are written in Latin letters for the traveller to say (lang ends in -Latn,
  //     like Thai or Hindi), the seller can't read them. If the city has the phrase in its own writing
  //     (offerNative), that is shown large, with the Latin letters small beneath for the traveller.
  //     If it hasn't, there are no words at all: the number and the currency do the work.
  //   - A city with no such phrase (only Nadi today) also shows the number and the currency alone.
  // The same word list is ASK_LOWER in tools/data.py.
  const ASK_LOWER = /\b(lower|go down|less|cheaper|discount)\b/i;
  const askLower = (c) => ((c && c.phrases) || []).find(p => ASK_LOWER.test(p.means)) || null;

  // What the card says: { big, bigLang, small, smallLang, means }, or null for the number alone.
  // `small` is "" when there is nothing to put beneath.
  function offerWords(c) {
    const p = askLower(c);
    if (!p) return null;
    const lang = (c.lang || "").trim(), romanised = /-Latn$/i.test(lang);
    if (c.offerNative) return { big: c.offerNative, bigLang: lang.replace(/-Latn$/i, ""), small: p.say, smallLang: lang, means: p.means };
    if (romanised) return null;
    return { big: p.say, bigLang: lang, small: "", smallLang: "", means: p.means };
  }

  return { checkedBy, isEstimate, monthYear, source, usual, tag, coverage, ratesNote, judge, thanks, undone, keptBack, welcomeNote, ASK_LOWER, askLower, offerWords };
})();
if (typeof module !== "undefined") module.exports = BuleVerdict;
