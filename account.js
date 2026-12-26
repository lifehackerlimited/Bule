// Copyright © 2026 Betttech Global Ventures (BGV) Limited. All rights reserved. See LICENSE.
(() => {
  // Optional accounts, and usage counts. SHARING comes from config.js.
  // Signed in, the traveller's own prices and trip are saved to their account (the rules are in sync.js).
  // Sign-in talks to Supabase Auth directly, so there's no extra library to download.
  // app.js records usage through window.BuleAccount.track().
  const $ = (id) => document.getElementById(id);
  const store = BuleSafe.store; // the phone's storage, but it never throws (safe.js)
  const AUTH = "bule.auth.v1", USAGE = "bule.usage.v1", USAGE_OFF = "bule.usage.off", DEVICE = "bule.device.v1";
  const ready = typeof SHARING !== "undefined" && SHARING.url && SHARING.anonKey;
  const base = ready ? SHARING.url.replace(/\/$/, "") : "";
  const here = () => location.origin + location.pathname; // where Google and email links come back to

  // The same random ID app.js uses for shared prices. tags.js made it in the page's <head>, before any
  // analytics started, and kept the tags a first visit arrived with (BuleSafe.startVisit in safe.js).
  const visit = BuleSafe.visit || BuleSafe.startVisit(store, location.search);
  const device = visit.device;

  // ---------- which post or advert brought a new phone here ----------
  // Links in our posts and adverts carry utm_source, utm_medium, utm_campaign (a post ID like P167, or an
  // advert's campaign) and utm_content (which advert). On a phone's first visit those tags are kept, and never
  // replaced later: the first one wins. safe.js cleans each to at most 40 letters, digits, dots, dashes or
  // underscores. They're only campaign tags, never anything about the person.
  const UTM = "bule.utm.v1", UTM_SENT = "bule.utm.sent";
  const params = new URLSearchParams(location.search);
  // Tidy the address, so the tags aren't shared on or bookmarked. Anything else in it stays.
  const utmParams = [...params.keys()].filter((k) => k.startsWith("utm_"));
  if (utmParams.length) {
    utmParams.forEach((k) => params.delete(k));
    const q = params.toString();
    history.replaceState(history.state, "", location.pathname + (q ? "?" + q : "") + location.hash);
  }

  // EVER: this phone has signed in at least once. SAVES: the account can really keep prices and a trip
  // (account-data.sql has been run). SYNCED: this phone's prices and trip have been saved to the account.
  // OWNER: the account this phone's prices and trip were last saved to. It outlives signing out, so a second
  // person signing in here is asked before the first person's prices go on their account (sync.js).
  // ASIDE: copies put aside when they said "keep them apart", each under its own account, for when that
  // person signs in here again.
  const EVER = "bule.signedin.v1", SAVES = "bule.saves.v1", SYNCED = "bule.synced.v1";
  const OWNER = "bule.owner.v1", ASIDE = "bule.aside.v1";
  const aside = () => { try { return JSON.parse(store.get(ASIDE)) || {}; } catch { return {}; } };
  let session = null; // { access_token, refresh_token, expires_at, user: { id, email, name, provider, news } }
  try { session = JSON.parse(store.get(AUTH)); } catch {}
  let queue = [];     // usage events waiting to be sent
  try { queue = JSON.parse(store.get(USAGE)) || []; } catch {}
  let usageOn = store.get(USAGE_OFF) !== "yes";

  // ---------- Supabase Auth ----------
  async function auth(path, { method = "POST", body, token } = {}) {
    const res = await fetch(`${base}/auth/v1/${path}`, {
      method,
      headers: { apikey: SHARING.anonKey, "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = {}; try { data = JSON.parse(text); } catch {}
    if (!res.ok) {
      const err = new Error(data.msg || data.error_description || data.message || data.error || res.statusText);
      err.status = res.status; err.code = data.error_code || data.error || "";
      throw err;
    }
    return data;
  }

  function keep(t) {
    const u = t.user || {}, meta = u.user_metadata || {};
    session = {
      access_token: t.access_token, refresh_token: t.refresh_token,
      expires_at: t.expires_at ? t.expires_at * 1000 : Date.now() + (Number(t.expires_in) || 3600) * 1000,
      user: { id: u.id, email: u.email || "", name: meta.full_name || meta.name || "", provider: (u.app_metadata && u.app_metadata.provider) || "email",
              news: meta.city_emails === true }, // ticked "Email me when Bule adds or checks my city"
    };
    store.set(AUTH, JSON.stringify(session));
    store.set(EVER, "yes");
    renderButton();
  }
  function forget() { session = null; store.remove(AUTH); store.remove(SYNCED); renderButton(); }

  // A token that's good for at least another minute. Null when signed out or the account has gone.
  // Throws when there's no connection, so callers can try again later.
  // Asking at the same moment shares one refresh, because each refresh token is only good once.
  let refreshing = null; // { was: the session being refreshed, run: its promise }
  async function token() {
    if (!session) return null;
    if (session.expires_at - Date.now() > 60000) return session.access_token;
    if (!refreshing || refreshing.was !== session) refreshing = { was: session, run: refresh(session) };
    return refreshing.run;
  }
  // The answer can arrive after the person has signed out, or someone else has signed in. Then the new token is
  // only handed to whoever was waiting for it (the last save, and the sign-out itself). It's never stored, or it
  // would sign the first person straight back in.
  async function refresh(was) {
    try {
      const t = await auth("token?grant_type=refresh_token", { body: { refresh_token: was.refresh_token } });
      if (session === was) keep(t);
      return t.access_token;
    } catch (err) {
      if (err.status >= 400 && err.status < 500) { if (session === was) forget(); return null; } // signed out elsewhere, or account deleted
      throw err;
    } finally { if (refreshing && refreshing.was === was) refreshing = null; }
  }

  // ---------- usage counts ----------
  // Only what people do, like opening the app or checking a price. Never the price itself or where they are.
  let flushing = false, flushTimer = null;
  function track(event, extra = {}) {
    if (!ready || !usageOn) return;
    queue.push({ device_id: device, event, city_id: extra.city_id || null, item_id: extra.item_id || null,
                 detail: extra.detail || null, occurred_at: new Date().toISOString() });
    // The same count goes to PostHog (set up in the page's <head>), against this phone's random ID.
    if (window.posthog && posthog.capture) posthog.capture(event, { city_id: extra.city_id || null,
      item_id: extra.item_id || null, detail: extra.detail || null });
    if (queue.length > 300) queue = queue.slice(-300);
    store.set(USAGE, JSON.stringify(queue));
    clearTimeout(flushTimer); flushTimer = setTimeout(flush, 3000);
  }

  // The tags go up once, alongside the phone's first usage counts, and never with the account.
  // A phone that arrived without tags sends nothing extra.
  async function sendTags() {
    if (store.get(UTM_SENT)) return;
    let tags = {};
    try { tags = JSON.parse(store.get(UTM)) || {}; } catch {}
    // Usually one row. With a utm_content there's a second without it, tried only when the first is refused
    // because the table has no utm_content column yet (utm-content-and-funnel.sql not run): see safe.js.
    let res = null;
    for (const body of BuleSafe.firstTouchBodies(device, tags)) {
      res = await fetch(`${base}/rest/v1/device_first_touch`, {
        method: "POST", body: JSON.stringify(body),
        headers: { apikey: SHARING.anonKey, Authorization: "Bearer " + SHARING.anonKey, "Content-Type": "application/json", Prefer: "return=minimal" },
      });
      if (res.status !== 400) break;
    }
    if (!res) return;
    // Same rule as the usage counts below: 404 means utm-first-visit.sql hasn't been run yet, so try again later.
    if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 404)) store.set(UTM_SENT, "yes");
  }

  async function flush() {
    if (!ready || flushing || !queue.length || !navigator.onLine) return;
    flushing = true;
    try {
      let t = null;
      try { t = await token(); } catch { return; } // offline: try again later
      await sendTags();
      const batch = queue.slice(0, 50);
      const send = (tok) => fetch(`${base}/rest/v1/usage_events`, {
        method: "POST", body: JSON.stringify(batch),
        headers: { apikey: SHARING.anonKey, Authorization: "Bearer " + (tok || SHARING.anonKey), "Content-Type": "application/json", Prefer: "return=minimal" },
      });
      let res = await send(t);
      if (res.status === 401 && t) res = await send(null); // the account's token was refused, so send them unlinked
      // 4xx means the server won't take them, so drop them rather than retry forever.
      // 404 means accounts-and-usage.sql hasn't been run yet, so keep them for later.
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 404)) {
        queue = queue.slice(batch.length);
        store.set(USAGE, JSON.stringify(queue));
        if (queue.length) setTimeout(flush, 0);
      }
    } catch {} // server down: try again later
    finally { flushing = false; }
  }

  // ---------- your prices and trip, saved to your account ----------
  // app.js owns the prices and the trip, and hands over four things with onData():
  //   get()   this phone's copy, set(doc) to take the merged copy, busy() while Undo is on offer (a merge
  //           then would be undone with it), and city() for the city on screen.
  // Each save fetches the account's copy, merges the two (sync.js) and sends the result back, so two phones
  // never overwrite each other. It waits a few seconds after a change, never holds up the page, and when
  // there's no signal, no account, or no table yet, it does nothing and tries again on the next change or open.
  let data = null, saves = store.get(SAVES) === "yes";
  let syncing = false, syncTimer = null, pending = false, announceLater = false;
  const soon = (ms, opts) => { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncData(opts), ms); };
  const rest = (path, t, opts = {}) => fetch(`${base}/rest/v1/${path}`, {
    ...opts, headers: { apikey: SHARING.anonKey, Authorization: "Bearer " + t, "Content-Type": "application/json", ...opts.headers },
  });

  // `announce`: just signed in, so say what came back.
  async function syncData({ announce } = {}) {
    if (announce && !data) announceLater = true; // signed in before app.js was ready: said on the first save
    if (!ready || !session || !data || !navigator.onLine) return;
    if (syncing) { pending = true; return; }
    if (data.busy()) { soon(3000, { announce }); return; }
    syncing = true; pending = false; clearTimeout(syncTimer);
    const who = session.user.id;
    let ok = false;
    try {
      const t = await token();
      if (!t) return;
      // The database only ever shows a person their own row, so there's nothing to ask for by name.
      const res = await rest("user_data?select=data", t);
      if (!res.ok) return; // 404: account-data.sql hasn't been run yet. Nothing is saved, and nothing says it is.
      const rows = await res.json();
      const theirs = rows && rows[0] ? rows[0].data : null;
      if (data.busy()) { pending = true; return; } // an "I paid" landed while we were fetching: after its Undo
      const stillIn = !!session && session.user.id === who; // not signed out, or in as someone else, meanwhile
      const now = Date.now(), had = data.get();
      let mine = had;
      // Two people, one phone: prices last saved to a different account are never merged without asking.
      if (BuleSync.handover({ last: store.get(OWNER), who, mine }) === "ask") {
        if (!stillIn || document.hidden) return; // nobody there to ask: the next change or open tries again
        if (!confirm("This phone has prices from a different account. OK adds them to your account. Cancel keeps them apart.")) {
          // Kept apart: theirs wait on this phone for them, and this account starts from its own copy.
          store.set(ASIDE, JSON.stringify(BuleSync.putAside(aside(), store.get(OWNER), mine, now)));
          mine = BuleSync.tidy(null);
        }
      }
      if (stillIn) {
        store.set(OWNER, who);
        // Their own copy, put aside when someone else used this phone, comes back.
        const own = BuleSync.takeBack(aside(), who, mine, now);
        if (own.changed) { mine = own.mine; store.set(ASIDE, JSON.stringify(own.aside)); }
      }
      const merged = BuleSync.merge(mine, theirs, now);
      const back = BuleSync.added(had, merged);
      if (stillIn && !BuleSync.same(merged, had)) data.set(merged);
      if (!theirs || !BuleSync.same(merged, theirs)) {
        const body = JSON.stringify({ user_id: who, data: merged });
        const put = await rest("user_data?on_conflict=user_id", t, { method: "POST", body, keepalive: body.length < 60000,
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
        if (!put.ok) return;
      }
      ok = true;
      saves = true; store.set(SAVES, "yes");
      if (stillIn) {
        store.set(SYNCED, "yes");
        if (announce && back > 0) toast(`Signed in. Your ${back} saved ${back === 1 ? "price is" : "prices are"} back on this phone.`);
      }
    } catch {} // no signal or the server is down: the next change or open tries again
    finally {
      syncing = false;
      if (ok && pending) soon(4000); // something changed while this was being sent
      else if (!ok) pending = true;
    }
  }
  // app.js calls this whenever the prices or the trip change.
  function changed() {
    if (!ready || !session || !data) return;
    pending = true; soon(4000);
  }
  function onData(hooks) {
    data = hooks;
    if (session) syncData({ announce: announceLater });
    announceLater = false;
  }
  // Whether an account can keep prices and a trip yet, so nothing promises it before it's true. Signed out,
  // the database answers "not allowed" when the table is there, and "not found" (404) when account-data.sql
  // hasn't been run. Asked at most until the answer is yes, then remembered on the phone.
  async function canSave() {
    if (saves || !ready || !navigator.onLine) return saves;
    try {
      const res = await rest("user_data?select=user_id&limit=1", SHARING.anonKey);
      if (res.ok || res.status === 401 || res.status === 403) { saves = true; store.set(SAVES, "yes"); }
    } catch {}
    return saves;
  }

  // ---------- the account button and sheet ----------
  const sheet = $("account"), form = $("acc-form"), msg = $("acc-msg");
  let mode = "signin"; // signin, signup, forgot or reset
  let googleOn = null; // whether Google sign-in is turned on in Supabase, checked when the sheet opens
  // Links tapped in Instagram, Facebook or TikTok open in that app's own browser (first.js spots it). Google
  // refuses to sign anyone in there, and an email link opens in the phone's main browser instead.
  const inApp = typeof BuleFirst !== "undefined" ? BuleFirst.inApp(navigator.userAgent) : "";
  const mainBrowser = /iphone|ipad|ipod/i.test(navigator.userAgent) ? "Safari" : "Chrome";

  function renderButton() {
    const b = $("acct");
    b.hidden = !ready;
    if (session) {
      const nm = session.user.name || session.user.email;
      b.textContent = (nm[0] || "?").toUpperCase();
      b.classList.add("in");
      b.setAttribute("aria-label", `Account: signed in as ${session.user.email}`);
    } else {
      b.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
      b.classList.remove("in");
      b.setAttribute("aria-label", "Sign in");
    }
    // The same door at the bottom of the page, in words.
    const link = $("acct-link");
    if (link) { link.hidden = !ready; link.textContent = session ? "Account" : "Sign in"; }
  }

  // Tells Google Analytics a new account was made. gtag is set up in the page's <head>,
  // and sends nothing when usage counts are turned off in Privacy.
  function gaSignUp(method) {
    if (typeof gtag === "function") gtag("event", "sign_up", { method });
  }
  // The steps on the way to an account, so we can see where people stop: account_open, signup_submit and
  // signup_confirm_sent. Only that they happened and how (email or Google), never the email address.
  const funnel = (name, extra) => { if (typeof gtag === "function") gtag("event", name, extra || {}); };

  const say = (text, good) => { msg.textContent = text; msg.classList.toggle("bad", !good); msg.classList.toggle("ok", !!good); };

  function setMode(m) {
    mode = m; say("");
    const titles = { signin: "Sign in", signup: "Create an account", forgot: "Reset your password", reset: "Choose a new password" };
    $("account-h").textContent = session && m !== "reset" ? "Your account" : titles[m];
    $("acc-out").hidden = !!session && m !== "reset";
    $("acc-in").hidden = !session || m === "reset";
    form.hidden = !!session && m !== "reset"; // signed in, there's nothing to type: only "Your account"
    $("acc-name-f").hidden = m !== "signup";
    $("acc-email-f").hidden = m === "reset";
    $("acc-pass-f").hidden = m === "forgot";
    $("acc-pass-l").textContent = m === "reset" ? "New password" : "Password";
    $("acc-pass").autocomplete = m === "signin" ? "current-password" : "new-password";
    $("acc-pass-hint").textContent = m === "signin" ? "" : "At least 8 characters.";
    $("acc-submit").textContent = { signin: "Sign in", signup: "Create account", forgot: "Send reset link", reset: "Save new password" }[m];
    $("acc-intro").hidden = m === "reset";
    renderIntro();
    $("acc-links").hidden = m === "reset";
    // The "email me" box is only offered when making an account, and it always starts unticked.
    $("acc-news-f").hidden = m !== "signup";
    if (m !== "signup") $("acc-news").checked = false;
    $("acc-legal").hidden = m === "reset";
    $("acc-mode").textContent = m === "signin" ? "New to Bule? Create an account" : "Already have an account? Sign in";
    $("acc-forgot").hidden = m !== "signin";
    const google = googleOn && m !== "forgot" && m !== "reset";
    $("acc-google").hidden = $("acc-or").hidden = !google || !!inApp;
    // Email works in any browser, so it's always offered. Only the Google button goes, with the reason.
    $("acc-inapp").hidden = !google || !inApp;
    $("acc-inapp").textContent = `Continue with Google doesn't work inside ${inApp}. Use your email here, or open Bule in ${mainBrowser} to sign in with Google.`;
    if (session) {
      const u = session.user;
      $("acc-who").textContent = `Signed in as ${u.name ? u.name + ", " : ""}${u.email}${u.provider === "google" ? ", with Google" : ""}.`;
      $("acc-in-msg").textContent = "";
      $("acc-saved").hidden = store.get(SYNCED) !== "yes";
      $("acc-news-in").checked = !!u.news;
    }
  }
  // The pitch. It only promises to keep prices and savings once that's true (see canSave).
  function renderIntro() {
    $("acc-intro").textContent =
      mode === "forgot" ? "Type your email and we'll send you a link to choose a new password."
      : !saves ? "You don't need an account to use Bule. It works the same with or without one."
      : mode === "signup" ? "Keep your prices and savings if you change phone or browser. An account is free, and Bule works without one."
      : "Sign in to get your prices and savings back on this phone.";
  }

  // With no mode given, the sheet opens on Create account until this phone has signed in once (sync.js).
  async function openAccount(m) {
    setMode(m || BuleSync.firstMode(store.get(EVER) === "yes"));
    sheet.showModal();
    funnel("account_open", { mode, signed_in: session ? "yes" : "no" });
    if (!session && !saves) canSave().then((yes) => { if (yes && sheet.open) renderIntro(); });
    if (googleOn === null && navigator.onLine) {
      try { googleOn = !!(await auth("settings", { method: "GET" })).external.google; setMode(mode); } catch {}
    }
    // Inside Instagram, Facebook or TikTok the Google button is swapped for a line saying to open Bule in the
    // main browser. `app` is which of those it is, never who.
    if (!session && inApp && googleOn && sheet.open) funnel("open_in_browser_hint", { placement: "account", app: inApp });
  }

  const friendly = (err) =>
    !err.status ? "Couldn't reach Bule just now. Try again in a minute."
    : /invalid_credentials|invalid_grant|Invalid login/i.test(err.code + err.message) ? "That email and password don't match."
    : /email_not_confirmed|not confirmed/i.test(err.code + err.message) ? "Confirm your email first, using the link we sent you."
    : /user_already_exists|already registered/i.test(err.code + err.message) ? "There's already an account with that email. Sign in instead."
    : /weak_password|password/i.test(err.code) ? "Choose a longer password, with at least 8 characters."
    : err.status === 429 ? "Too many tries. Wait a few minutes and try again."
    : /sending|smtp|email/i.test(err.message) && err.status >= 500 ? "We couldn't send the email just now. Try again later, or contact us."
    : err.message;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("acc-email").value.trim(), pass = $("acc-pass").value, name = $("acc-name").value.trim();
    if (mode !== "reset" && !$("acc-email").checkValidity()) { say("Type your email address."); $("acc-email").focus(); return; }
    if (mode !== "forgot" && (mode === "signin" ? !pass : pass.length < 8)) {
      say(mode === "signin" ? "Type your password." : "Choose a password with at least 8 characters."); $("acc-pass").focus(); return;
    }
    if (!navigator.onLine) { say("You need signal for this. Bule still works offline without an account."); return; }
    const btn = $("acc-submit"); btn.disabled = true; say("");
    try {
      if (mode === "signin") {
        keep(await auth("token?grant_type=password", { body: { email, password: pass } }));
        done("Signed in");
      } else if (mode === "signup") {
        // The city on screen goes with a ticked "email me" box, so we know which city "my city" is.
        const extra = BuleSync.signupData({ name, emailMe: $("acc-news").checked, city: data ? data.city() : null, now: Date.now() });
        funnel("signup_submit", { method: "email" });
        const r = await auth(`signup?redirect_to=${encodeURIComponent(here())}`, { body: { email, password: pass, data: extra } });
        if (r.access_token) { keep(r); gaSignUp("email"); done("Account created"); }
        else funnel("signup_confirm_sent", { in_app: inApp ? "yes" : "no" });
        if (!r.access_token) say(`Nearly done. We've sent a link to ${email}. Open it to confirm your account.` +
          (inApp ? ` The link opens in your main browser, like ${mainBrowser}, so that's where you'll be signed in.` : ""), true);
      } else if (mode === "forgot") {
        await auth(`recover?redirect_to=${encodeURIComponent(here())}`, { body: { email } });
        say(`If there's an account for ${email}, we've sent it a link to choose a new password.`, true);
      } else {
        const t = await token();
        if (!t) { say("That link has expired. Ask for a new one."); setTimeout(() => setMode("forgot"), 1500); return; }
        await auth("user", { method: "PUT", token: t, body: { password: pass } });
        $("acc-pass").value = "";
        sheet.close(); toast("New password saved");
      }
    } catch (err) { say(friendly(err)); }
    finally { btn.disabled = false; }
  });

  function done(text) {
    $("acc-pass").value = "";
    sheet.close(); toast(text);
    track("sign_in", { detail: session.user.provider });
    syncData({ announce: true });
  }

  // "Email me when Bule adds or checks my city", on an account that already exists. It's how someone who
  // signed up with Google says yes, and how anyone says no later.
  $("acc-news-in").addEventListener("change", async (e) => {
    const box = e.target, on = box.checked, out = $("acc-in-msg");
    out.textContent = "";
    try {
      if (!navigator.onLine) throw new Error();
      const t = await token();
      if (!t) throw new Error();
      const user = await auth("user", { method: "PUT", token: t, body: { data: BuleSync.cityEmails(on, data ? data.city() : null, Date.now()) } });
      keep({ access_token: session.access_token, refresh_token: session.refresh_token, expires_at: session.expires_at / 1000, user });
      toast(on ? "We'll email you about your city" : "No more city emails");
    } catch {
      box.checked = !on;
      out.textContent = navigator.onLine ? "Couldn't save that just now. Try again in a minute." : "You need signal to change this.";
    }
  });

  $("acc-google").addEventListener("click", () => {
    if (!navigator.onLine) { say("You need signal to sign in."); return; }
    if (mode === "signup") funnel("signup_submit", { method: "google" });
    location.href = `${base}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(here())}`;
  });
  $("acc-mode").addEventListener("click", () => setMode(mode === "signin" ? "signup" : "signin"));
  $("acc-forgot").addEventListener("click", () => setMode("forgot"));
  $("acc-signout").addEventListener("click", async () => {
    // The token to sign out with, asked for while still signed in. If it had run out, it's refreshed first.
    const online = navigator.onLine, leaving = online ? token().catch(() => null) : null;
    // Anything not yet saved to the account goes up first. The prices and trip stay on this phone either way.
    const last = pending ? syncData() : null;
    forget(); sheet.close(); toast("Signed out. Your prices stay on this phone.");
    if (!online) return;
    await last;
    const t = await leaving;
    if (t) auth("logout", { token: t }).catch(() => {});
  });
  $("acc-delete").addEventListener("click", async () => {
    if (!confirm("Delete your Bule account? This removes your email address, your sign-in and the prices and trip saved to your account. Bule keeps working on this phone, and the prices on this phone stay.")) return;
    const out = $("acc-in-msg");
    if (!navigator.onLine) { out.textContent = "You need signal to delete your account."; return; }
    try {
      const who = session && session.user.id;
      const t = await token();
      if (!t) { sheet.close(); return; } // already gone
      clearTimeout(syncTimer); pending = false; // nothing more is saved to an account that's going
      const res = await fetch(`${base}/rest/v1/rpc/delete_my_account`, {
        method: "POST", body: "{}", headers: { apikey: SHARING.anonKey, Authorization: "Bearer " + t, "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error();
      // Nobody can sign in to that account again, so nothing on this phone is left filed under it. The prices here
      // count as never saved to an account, and go on the next one like anyone's, instead of being put aside for good.
      if (store.get(OWNER) === who) store.remove(OWNER);
      const { [who]: gone, ...others } = aside();
      if (gone) store.set(ASIDE, JSON.stringify(others));
      forget(); sheet.close(); toast("Your account has been deleted");
    } catch { out.textContent = "Couldn't delete it just now. Try again, or email hello@bule.life and we'll do it for you."; }
  });

  $("acct").addEventListener("click", () => openAccount());
  // The footer's "Sign in" link, and app.js's "Keep your trip" line (which asks for Create account).
  document.addEventListener("click", (e) => { if (e.target.closest("[data-account]")) openAccount(); });
  $("account-x").addEventListener("click", () => sheet.close());
  sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });

  // ---------- privacy note and the usage switch ----------
  const privacy = $("privacy");
  document.addEventListener("click", (e) => { if (e.target.closest("[data-privacy]")) { if (sheet.open) sheet.close(); privacy.showModal(); } });
  $("privacy-x").addEventListener("click", () => privacy.close());
  privacy.addEventListener("click", (e) => { if (e.target === privacy) privacy.close(); });
  const usageBox = $("usage-on");
  usageBox.checked = usageOn;
  usageBox.closest("p").hidden = !ready;
  usageBox.addEventListener("change", () => {
    usageOn = usageBox.checked;
    window["ga-disable-G-DRYF42HMZE"] = !usageOn; // Google Analytics, set up in the page's <head>
    if (window.posthog && posthog.opt_in_capturing) usageOn ? posthog.opt_in_capturing() : posthog.opt_out_capturing();
    if (usageOn) store.remove(USAGE_OFF);
    else { store.set(USAGE_OFF, "yes"); queue = []; store.remove(USAGE); }
  });

  let toastTimer;
  function toast(m) {
    const t = $("toast"); t.textContent = m; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
  }

  // ---------- coming back from Google or an email link ----------
  // Supabase sends people back with the sign-in details, or an error, after the # in the address.
  async function fromLink() {
    const h = new URLSearchParams(location.hash.slice(1));
    const error = h.get("error_description") || new URLSearchParams(location.search).get("error_description");
    if (!h.get("access_token") && !error) return;
    history.replaceState(null, "", location.pathname);
    if (error) {
      await openAccount("signin");
      say(/expired|invalid/i.test(error) ? "That link has expired or was already used. Sign in, or ask for a new one." : error);
      return;
    }
    const t = { access_token: h.get("access_token"), refresh_token: h.get("refresh_token"),
                expires_in: h.get("expires_in"), expires_at: Number(h.get("expires_at")) || 0 };
    let user;
    try { user = await auth("user", { method: "GET", token: t.access_token }); keep({ ...t, user }); }
    catch { toast("Couldn't finish signing in. Try again."); return; }
    const type = h.get("type");
    if (type === "recovery") { openAccount("reset"); return; }
    // A new account: either the confirm link from an email sign-up, or a first sign-in with Google,
    // where the account was made moments ago.
    if (type === "signup") gaSignUp("email");
    else if (session.user.provider === "google" && Date.parse(user.last_sign_in_at) - Date.parse(user.created_at) < 60000) gaSignUp("google");
    toast(type === "signup" ? "Email confirmed. You're signed in." : "Signed in");
    track("sign_in", { detail: session.user.provider });
    syncData({ announce: true });
  }

  addEventListener("online", () => { flush(); syncData(); });
  // Leaving the page: usage counts go, and so does a change to the prices or trip that was still waiting.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { flush(); if (pending) syncData(); } });

  window.BuleAccount = {
    track, onData, changed, canSave,
    signedIn: () => !!session,
    open: (m) => openAccount(m),
  };
  renderButton();
  if (ready) { fromLink(); flush(); }
})();
