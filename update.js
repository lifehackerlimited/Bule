// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
// What the page does when newer prices or a newer app have been saved on the phone. The rule only, with no
// page code, so tools/test_update.js can test it. sw.js does the saving, and app.js does what this says.
//
// The page hears about a new copy in two ways (see the top of sw.js): the browser's `controllerchange`, when
// a new release takes over, and the message { type: "bule-updated" }, when changed prices have been fetched.
//
//   - The very first visit also fires `controllerchange`, when Bule is saved for the first time. That is not
//     an update, and reloading then would make every new visitor's page jump seconds after it opened.
//   - Nothing typed and no sheet open: reload, so the next verdict uses the new prices. Nobody loses anything.
//   - Otherwise say "New prices ready." with a "Tap to refresh" button, and leave the choice to the traveller.
//   - Only once per open page, so a page can never reload in a loop.
//   - One release must not reload the page twice. sw.js lets only one of the two signals act, and as a
//     backstop a second signal within a minute of a reload is ignored (the reload is noted for the tab).
const BuleUpdate = (() => {
  const MESSAGE = "bule-updated";

  // `hadWorker`: a saved copy of Bule was already running this page when it opened.
  // `typed`: there is a price on the keypad. `sheetOpen`: a sheet or the offer card is open.
  // `done`: this page has already reloaded or offered once.
  // `lastReload` and `now`: when this tab last reloaded for an update, and the time now. Both optional.
  const QUIET_MS = 60 * 1000;
  function next({ hadWorker, typed, sheetOpen, done, lastReload, now }) {
    if (!hadWorker || done) return "nothing";
    if (lastReload > 0 && now >= lastReload && now - lastReload < QUIET_MS) return "nothing";
    return typed || sheetOpen ? "offer" : "reload";
  }

  // True for the worker's "changed prices are saved" message, and nothing else.
  function isNews(data) { return !!data && data.type === MESSAGE; }

  return { MESSAGE, QUIET_MS, next, isNews };
})();
if (typeof module !== "undefined") module.exports = BuleUpdate;
