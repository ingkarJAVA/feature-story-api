/* Browser E2E: friends + privacy. Real Chromium + FastAPI + PostgreSQL + fake Gemini.
   Run:  e2e/start_servers.sh && node e2e/friends-e2e.js                              */
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "/opt/npm-tools/node_modules/playwright");
const fs = require("fs");
const FRONT = "http://127.0.0.1:5500", API = "http://127.0.0.1:8000";
const SHOTS = process.env.SHOTS || "/tmp/friends-shots"; fs.mkdirSync(SHOTS, { recursive: true });
const st = Date.now().toString(36).slice(-5);
const mk = (n) => ({ email: `${n}_${st}@example.com`, username: `${n}_${st}`, password: "Swamp-Pass-123" });
const A = mk("anna"), B = mk("boris"), C = mk("clara");
const results = [], jsErrors = [];
async function step(name, fn) {
  try { await fn(); results.push([true, name]); console.log("PASS  " + name); }
  catch (e) { results.push([false, name + " -> " + String(e.message).split("\n")[0]]); console.log("FAIL  " + name + "\n      " + String(e.message).split("\n")[0]); }
}
const expect = (c, m) => { if (!c) throw new Error(m); };
async function api(method, path, token, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, json: j };
}
async function setup(u) {
  const reg = await api("POST", "/auth/register", null, u); if (reg.status !== 201) throw new Error("register " + reg.status);
  const r = await fetch(API + "/auth/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ username: u.username, password: u.password }) });
  const token = (await r.json()).access_token;
  const me = await api("GET", "/auth/me", token);
  return { ...u, token, id: me.json.id };
}

(async () => {
  const a = await setup(A), b = await setup(B), c = await setup(C);
  const gen = async (u, prompt) => (await api("POST", "/ai/generate-story", u.token, { prompt, difficulty: "easy", suspect_count: 4 })).json.id;
  const openStory = await gen(a, "Anna's open story: a theft at the town museum at night");
  const secretStory = await gen(a, "Anna's secret story: a duel at a masked ball in Vienna");

  const browser = await chromium.launch();
  const newPage = async (u, vp) => {
    const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 900 }, ...(vp && vp.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => jsErrors.push("pageerror: " + e.message));
    p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) jsErrors.push("console.error: " + m.text()); });
    p.on("response", (r) => { if (r.url().startsWith(FRONT) && r.status() >= 400) jsErrors.push("HTTP " + r.status() + " " + r.url()); });
    await p.goto(FRONT + "/login.html");
    await p.fill("#identifier", u.username); await p.fill("#password", u.password); await p.click("#submit-btn");
    await p.waitForURL(/game\.html/);
    return p;
  };
  const pa = await newPage(a), pb = await newPage(b), pc = await newPage(c);

  await step("Guest is redirected to login from both new pages", async () => {
    const ctx = await browser.newContext(); const g = await ctx.newPage();
    for (const p of ["friends.html", "friend-stories.html?id=1"]) { await g.goto(`${FRONT}/${p}`); await g.waitForURL(/login\.html/); }
    await ctx.close();
  });

  await step("Nav has 'Friends' on one line (also at 1280px)", async () => {
    await pa.goto(FRONT + "/friends.html"); await pa.waitForSelector("#search-q");
    expect((await pa.locator(".site-nav__links a").allInnerTexts()).includes("Friends"), "nav link");
    expect((await pa.locator('.site-nav__links a[aria-current="page"]').innerText()) === "Friends", "active");
    expect((await pa.locator(".site-nav").evaluate((n) => n.getBoundingClientRect().height)) < 90, "header wrapped");
    await pa.waitForFunction(() => /no friends yet/.test(document.getElementById("friends-box").textContent));
    await pa.waitForFunction(() => /No pending requests/.test(document.getElementById("requests-box").textContent));
    await pa.screenshot({ path: SHOTS + "/friends-empty.png", fullPage: true });
  });

  await step("Search: too short is refused; partial name finds Boris, never shows e-mail", async () => {
    await pa.fill("#search-q", "b"); await pa.click("#search-btn");
    expect((await pa.locator("#search-error").innerText()).includes("2"), "short error");
    await pa.fill("#search-q", `BORIS_${st}`.slice(0, 7)); await pa.click("#search-btn");   // "BORIS_x" : case-insensitive part
    await pa.waitForSelector(".person");
    const t = await pa.locator("#search-results").innerText();
    expect(t.includes(B.username) && !t.includes("@") && !t.includes(A.username), "results: " + t);
    await pa.fill("#search-q", "zzzzzz_nobody"); await pa.click("#search-btn");
    await pa.waitForFunction(() => /Nobody found/.test(document.getElementById("search-results").textContent));
  });

  await step("Send a request, see it as 'Request sent' and under 'Requests you sent', then cancel and resend", async () => {
    await pa.fill("#search-q", B.username); await pa.click("#search-btn"); await pa.waitForSelector(".person");
    await pa.getByRole("button", { name: "Add friend" }).click();
    await pa.waitForFunction(() => /Request sent/.test(document.getElementById("search-results").textContent));
    expect((await pa.locator("#requests-box").innerText()).includes(B.username), "outgoing list");
    await pa.locator("#requests-box").getByRole("button", { name: "Cancel" }).click();
    await pa.waitForFunction(() => /No pending requests/.test(document.getElementById("requests-box").textContent));
    await pa.fill("#search-q", B.username); await pa.click("#search-btn");
    await pa.getByRole("button", { name: "Add friend" }).click();
    await pa.waitForFunction(() => /Request sent/.test(document.getElementById("search-results").textContent));
  });

  await step("Boris sees the incoming request and accepts: both are friends", async () => {
    await pb.goto(FRONT + "/friends.html");
    await pb.waitForFunction((n) => document.getElementById("requests-box").textContent.includes(n), A.username);
    await pb.screenshot({ path: SHOTS + "/friends-incoming.png", fullPage: true });
    await pb.getByRole("button", { name: "Accept" }).click();
    await pb.waitForFunction((n) => document.getElementById("friends-box").textContent.includes(n), A.username);
    expect((await pb.locator("#requests-box").innerText()).includes("No pending"), "request gone");
    await pa.reload();
    await pa.waitForFunction((n) => document.getElementById("friends-box").textContent.includes(n), B.username);
    await pa.fill("#search-q", B.username); await pa.click("#search-btn");
    await pa.waitForFunction(() => /Friends/.test(document.getElementById("search-results").textContent));
  });

  await step("Friend reads Anna's stories: read-only view, no play bar, no privacy switch, reveal works", async () => {
    const href = await pb.locator("#friends-box a.btn").getAttribute("href");
    expect(href === `friend-stories.html?id=${a.id}`, "href " + href);
    await pb.click("#friends-box a.btn"); await pb.waitForSelector(".story-item");
    expect((await pb.locator(".story-item").count()) === 2, "2 stories visible");
    expect((await pb.locator("#fs-heading").innerText()).includes(A.username), "heading");
    await pb.locator(".story-item", { hasText: "open story" }).click();
    await pb.waitForSelector("#fs-story .ai-story__title");
    const t = await pb.locator("#fs-story").innerText();
    expect(t.includes("read-only") && t.includes("Suspects") && t.includes("Clues"), "story + read-only note");
    expect((await pb.locator("#play-link").count()) === 0 && (await pb.locator("#story-private").count()) === 0, "no play/privacy controls for a friend");
    expect(!t.includes("arrested at dawn"), "solution leaked before reveal");
    await pb.getByRole("button", { name: "Reveal the solution" }).click();
    await pb.waitForSelector(".ai-solution");
    await pb.screenshot({ path: SHOTS + "/friend-reading.png", fullPage: true });
  });

  await step("Anna marks one story PRIVATE: switch, label in her list, hidden from Boris", async () => {
    await pa.goto(FRONT + "/ai-generator.html"); await pa.waitForSelector(".story-item");
    await pa.locator(".story-item", { hasText: "secret story" }).click();
    await pa.waitForSelector("#story-private");
    expect((await pa.locator(".ai-privacy").innerText()).includes("Your friends can read"), "default hint");
    await pa.locator("#story-private").check();
    await pa.waitForFunction(() => /cannot read this story/.test(document.querySelector(".ai-privacy").textContent));
    await pa.waitForFunction(() => { const l = document.querySelector(".story-list"); return l && /private/.test(l.textContent); });
    expect((await pa.locator(".story-list").innerText()).includes("private"), "label in the list");
    await pa.screenshot({ path: SHOTS + "/owner-private-switch.png", fullPage: true });
    await pb.reload(); await pb.waitForSelector(".story-item");
    expect((await pb.locator(".story-item").count()) === 1, "only the open story is listed");
    const direct = await api("GET", `/friends/${a.id}/stories/${secretStory}`, b.token);
    expect(direct.status === 404, "direct access " + direct.status);
    expect((await api("GET", `/friends/${a.id}/stories/${secretStory}?reveal=true`, b.token)).status === 404, "reveal bypass");
  });

  await step("Anna can switch it back; it is visible again", async () => {
    await pa.locator("#story-private").uncheck();
    await pa.waitForFunction(() => /Your friends can read/.test(document.querySelector(".ai-privacy").textContent));
    await pb.reload(); await pb.waitForSelector(".story-item");
    expect((await pb.locator(".story-item").count()) === 2, "visible again");
    await pa.locator("#story-private").check();                 // leave it private for the next step
    await pa.waitForFunction(() => /cannot read/.test(document.querySelector(".ai-privacy").textContent));
  });

  await step("'Hide all my stories' switch hides everything; turning it off restores", async () => {
    await pa.goto(FRONT + "/friends.html"); await pa.waitForFunction(() => !document.getElementById("hide-all").disabled);
    await pa.check("#hide-all");
    await pa.waitForSelector("#privacy-alert .alert--success");
    await pb.reload();
    await pb.waitForFunction(() => /keeps all their stories private/.test(document.getElementById("fs-list").textContent));
    expect((await pb.locator(".story-item").count()) === 0, "no list");
    expect((await api("GET", `/friends/${a.id}/stories/${openStory}`, b.token)).status === 404, "detail blocked");
    await pa.reload(); await pa.waitForFunction(() => !document.getElementById("hide-all").disabled);
    expect(await pa.locator("#hide-all").isChecked(), "switch remembered after reload");
    await pa.uncheck("#hide-all"); await pa.waitForSelector("#privacy-alert .alert--success");
    await pb.reload(); await pb.waitForSelector(".story-item");
    expect((await pb.locator(".story-item").count()) === 1, "open story back, private one still hidden");
  });

  await step("A stranger (not a friend) cannot read: API 403, page shows the message", async () => {
    expect((await api("GET", `/friends/${a.id}/stories`, c.token)).status === 403, "list 403");
    expect((await api("GET", `/friends/${a.id}/stories/${openStory}`, c.token)).status === 403, "detail 403");
    await pc.goto(FRONT + `/friend-stories.html?id=${a.id}`);
    await pc.waitForSelector("#fs-alert .alert--error");
    expect((await pc.locator("#fs-alert").innerText()).includes("only read the stories of your friends"), "message");
    expect((await pc.locator("#fs-list a.btn").innerText()).includes("Back to friends"), "back link");
  });

  await step("A pending (unanswered) request gives no access", async () => {
    await pc.goto(FRONT + "/friends.html");
    await pc.fill("#search-q", A.username); await pc.click("#search-btn"); await pc.waitForSelector(".person");
    await pc.getByRole("button", { name: "Add friend" }).click();
    await pc.waitForFunction(() => /Request sent/.test(document.getElementById("search-results").textContent));
    expect((await api("GET", `/friends/${a.id}/stories`, c.token)).status === 403, "still 403");
    // Anna sees it as 'wants to be your friend' in search too, and can decline
    await pa.goto(FRONT + "/friends.html"); await pa.waitForFunction((n) => document.getElementById("requests-box").textContent.includes(n), C.username);
    await pa.getByRole("button", { name: "Decline" }).click();
    await pa.waitForFunction(() => /No pending requests/.test(document.getElementById("requests-box").textContent));
  });

  await step("Remove friend asks first; afterwards Boris loses access", async () => {
    await pb.goto(FRONT + "/friends.html"); await pb.waitForSelector("#friends-box .person");
    await pb.getByRole("button", { name: "Remove" }).click();
    await pb.getByRole("button", { name: "Keep" }).click();
    expect((await pb.locator("#friends-box .person").count()) === 1, "kept");
    await pb.getByRole("button", { name: "Remove" }).click();
    await pb.getByRole("button", { name: /Yes, remove/ }).click();
    await pb.waitForFunction(() => /no friends yet/.test(document.getElementById("friends-box").textContent));
    expect((await api("GET", `/friends/${a.id}/stories`, b.token)).status === 403, "access revoked");
    await pb.goto(FRONT + `/friend-stories.html?id=${a.id}`); await pb.waitForSelector("#fs-alert .alert--error");
  });

  await step("Bad / missing friend id show friendly errors", async () => {
    await pb.goto(FRONT + "/friend-stories.html?id=abc"); await pb.waitForSelector("#fs-alert .alert--error");
    await pb.goto(FRONT + "/friend-stories.html"); await pb.waitForSelector("#fs-alert .alert--error");
  });

  await step("Anna's own pages are unaffected by all this (own stories, private flag, play link)", async () => {
    await pa.goto(FRONT + "/ai-generator.html"); await pa.waitForSelector(".story-item");
    expect((await pa.locator(".story-item").count()) === 2, "both stories still hers");
    await pa.locator(".story-item", { hasText: "open story" }).click(); await pa.waitForSelector("#play-link");
    expect((await pa.locator("#story-private").count()) === 1, "privacy switch present for the owner");
  });

  await step("Mobile 375px: friends + friend-stories pages have no horizontal scroll", async () => {
    const m = await newPage(a, { width: 375, height: 800 });
    const overflow = () => m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await m.goto(FRONT + "/friends.html"); await m.waitForSelector("#search-q");
    await m.fill("#search-q", B.username); await m.click("#search-btn"); await m.waitForSelector(".person");
    expect((await overflow()) <= 1, "friends overflow " + (await overflow()));
    await m.screenshot({ path: SHOTS + "/friends-mobile.png", fullPage: true });
    await m.goto(FRONT + `/friend-stories.html?id=${b.id}`); await m.waitForSelector("#fs-alert .alert--error");
    expect((await overflow()) <= 1, "friend-stories overflow");
  });

  await step("No JavaScript errors and no failed assets", async () => { expect(jsErrors.length === 0, jsErrors.slice(0, 5).join(" || ")); });

  await browser.close();
  const failed = results.filter((r) => !r[0]);
  console.log(`\n==== ${results.length - failed.length}/${results.length} passed ====`);
  failed.forEach((f) => console.log("FAILED: " + f[1]));
  process.exit(failed.length ? 1 : 0);
})();
