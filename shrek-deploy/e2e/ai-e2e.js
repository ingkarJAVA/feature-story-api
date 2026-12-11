/* Browser E2E for the AI generator: real Chromium + real FastAPI + real PostgreSQL.
   Gemini is replaced by e2e/fake_gemini.py (same JSON shapes as the real API).
   Run:  e2e/start_servers.sh && node e2e/ai-e2e.js                                 */
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "/opt/npm-tools/node_modules/playwright");
const fs = require("fs");
const path = require("path");
const FRONT = "http://127.0.0.1:5500", API = "http://127.0.0.1:8000";
const SHOTS = process.env.SHOTS || "/tmp/ai-shots"; fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);
const A = { email: `ai_a_${stamp}@example.com`, username: `ai_a_${stamp}`, password: "Swamp-Pass-123" };
const B = { email: `ai_b_${stamp}@example.com`, username: `ai_b_${stamp}`, password: "Swamp-Pass-123" };

const results = [], jsErrors = [], externalRequests = [];
async function step(name, fn) {
  try { await fn(); results.push([true, name]); console.log("PASS  " + name); }
  catch (e) { results.push([false, name + " -> " + String(e.message).split("\n")[0]]); console.log("FAIL  " + name + "\n      " + String(e.message).split("\n")[0]); }
}
const expect = (c, m) => { if (!c) throw new Error(m); };
async function register(u) {
  const r = await fetch(API + "/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(u) });
  if (r.status !== 201) throw new Error("register " + r.status);
}

(async () => {
  fs.rmSync("/tmp/fake_gemini_requests.jsonl", { force: true });   // count only THIS run's Gemini calls
  await register(A); await register(B);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await ctx.newPage();
  const apiCalls = [];
  page.on("pageerror", (e) => jsErrors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) jsErrors.push("console.error: " + m.text()); });
  page.on("response", (r) => { if (r.url().startsWith(FRONT) && r.status() >= 400) jsErrors.push("HTTP " + r.status() + " " + r.url()); });
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith(FRONT) && !u.startsWith(API) && !u.startsWith("data:")) externalRequests.push(u);
    if (u.startsWith(API)) apiCalls.push({ method: r.method(), url: u, headers: r.headers(), body: r.postData() });
  });

  const login = async (p, u) => {
    await p.fill("#identifier", u.username); await p.fill("#password", u.password); await p.click("#submit-btn");
  };

  await step("Guest is sent to login, and after login comes back to the AI page (next=)", async () => {
    await page.goto(FRONT + "/ai-generator.html");
    await page.waitForURL(/login\.html/);
    expect(new URL(page.url()).searchParams.get("next") === "ai-generator.html", "next param");
    await login(page, A);
    await page.waitForURL(/ai-generator\.html/, { timeout: 10000 });
    await page.waitForSelector("#stories-list");
  });

  await step("Navigation has the new link; empty states are shown", async () => {
    const links = await page.locator(".site-nav__links a").allInnerTexts();
    expect(links.includes("AI Stories"), "nav: " + links);
    expect((await page.locator('.site-nav__links a[aria-current="page"]').innerText()) === "AI Stories", "active link");
    await page.waitForFunction(() => /not generated any stories/.test(document.getElementById("stories-list").textContent));
    expect(await page.locator("#story-empty").isVisible(), "empty placeholder");
    await page.screenshot({ path: SHOTS + "/ai-empty-desktop.png", fullPage: true });
  });

  await step("Client validation: short idea is refused without any request", async () => {
    const before = apiCalls.filter((c) => c.url.endsWith("/ai/generate-story")).length;
    await page.fill("#prompt", "short");
    await page.click("#generate-btn");
    expect((await page.locator("#prompt-error").innerText()).includes("10"), "error text");
    expect(apiCalls.filter((c) => c.url.endsWith("/ai/generate-story")).length === before, "no request");
    expect(await page.locator("#prompt").getAttribute("aria-invalid") === "true", "aria-invalid");
  });

  await step("Character counter updates", async () => {
    await page.fill("#prompt", "x".repeat(37));
    expect((await page.locator("#prompt-count").innerText()) === "37", "counter");
  });

  let storyId;
  await step("Generate: loading state, then the story (5 suspects, hard) is rendered", async () => {
    await page.fill("#prompt", "SLOW A wedding in the mountains near Almaty where the groom's uncle is poisoned");
    await page.locator('input[name="difficulty"][value="hard"]').check();
    await page.selectOption("#suspect-count", "5");
    const responsePromise = page.waitForResponse((r) => r.url().endsWith("/ai/generate-story"));
    await page.click("#generate-btn");
    await page.waitForSelector("#ai-loading:not([hidden])", { timeout: 3000 });
    expect(await page.locator("#generate-btn").isDisabled(), "button disabled while loading");
    expect(await page.locator("#prompt").isDisabled(), "inputs disabled while loading");
    await page.screenshot({ path: SHOTS + "/ai-loading.png" });
    const resp = await responsePromise;
    expect(resp.status() === 201, "status " + resp.status());
    const json = await resp.json();
    storyId = json.id;
    expect(json.solution === null && json.ending === null && json.solution_revealed === false, "server hid the solution");
    expect(json.clues.every((c) => c.relevance === null), "server hid clue relevance");
    await page.waitForSelector("#story-view .ai-story__title");
    expect((await page.locator("#story-view .suspect-card").count()) === 5, "5 suspects");
    expect((await page.locator("#story-view .clue-card").count()) === 7, "7 clues");
    expect(await page.locator("#generate-btn").isEnabled(), "button enabled again");
    const call = apiCalls.filter((c) => c.url.endsWith("/ai/generate-story")).pop();
    expect(/^Bearer /.test(call.headers["authorization"]), "JWT sent");
    const body = JSON.parse(call.body);
    expect(body.difficulty === "hard" && body.suspect_count === 5 && body.prompt.includes("Almaty"), "request body " + call.body);
    await page.screenshot({ path: SHOTS + "/ai-story-desktop.png", fullPage: true });
  });

  await step("AI text is rendered as plain text (no HTML/JS injection)", async () => {
    const title = await page.locator(".ai-story__title").innerText();
    expect(title === "The Silent Wedding &amp; Co", "title shown literally: " + title);
    expect((await page.locator("#story-view script").count()) === 0, "no <script> in story");
    expect((await page.locator("#story-view b").count()) === 0, "no <b> in story");
    expect((await page.evaluate(() => window.__xss)) === undefined, "script did not run");
    expect((await page.locator(".ai-story__intro").innerText()).includes("Nobody left the hall"), "intro text");
  });

  await step("Solution, ending and clue relevance are NOT on the page before reveal", async () => {
    const text = await page.locator("#story-view").innerText();
    expect(!text.includes("arrested at dawn"), "ending leaked");
    expect(!text.includes("had the key"), "explanation leaked");
    expect(!/Why it matters/.test(text), "relevance leaked");
    expect(await page.getByRole("button", { name: "Reveal the solution" }).isVisible(), "reveal button");
  });

  await step("Reveal: solution + ending + relevance appear (GET ...?reveal=true)", async () => {
    await page.getByRole("button", { name: "Reveal the solution" }).click();
    await page.waitForSelector(".ai-solution");
    expect((await page.locator(".ai-solution h3").innerText()) === "The killer: Elena Frost", "killer");
    const text = await page.locator("#story-view").innerText();
    expect(text.includes("arrested at dawn") && text.includes("Why it matters"), "ending + relevance");
    expect(apiCalls.some((c) => c.url.includes(`/ai/my-stories/${storyId}?reveal=true`)), "reveal request");
    await page.screenshot({ path: SHOTS + "/ai-revealed-desktop.png", fullPage: true });
  });

  await step("History: story listed; after reload it is still there and opens HIDDEN again", async () => {
    await page.reload();
    await page.waitForSelector(".story-item");
    expect((await page.locator(".story-item").count()) === 1, "1 item");
    const item = (await page.locator(".story-item").innerText());
    expect(item.includes("Hard") && item.includes("5 suspects") && item.includes("Almaty"), "item text: " + item.replace(/\n/g, " | "));
    await page.locator(".story-item").click();
    await page.waitForSelector(".ai-story__title");
    expect((await page.locator(".ai-solution").count()) === 0, "solution hidden again");
    expect(apiCalls.some((c) => c.url.endsWith(`/ai/my-stories/${storyId}`)), "detail request");
  });

  await step("Error: free quota exhausted -> clear message, form stays usable", async () => {
    await page.fill("#prompt", "QUOTA a mystery on a train");
    await page.click("#generate-btn");
    await page.waitForSelector("#form-alert .alert--error");
    expect((await page.locator("#form-alert").innerText()).toLowerCase().includes("quota"), "quota text");
    expect(await page.locator("#generate-btn").isEnabled() && await page.locator("#prompt").isEnabled(), "form usable");
    await page.screenshot({ path: SHOTS + "/ai-quota-error.png" });
  });

  await step("Error: AI returns garbage twice -> 'invalid story' message, nothing saved", async () => {
    const before = await page.locator(".story-item").count();
    await page.fill("#prompt", "BADJSON a mystery in a library");
    await page.click("#generate-btn");
    await page.waitForSelector("#form-alert .alert--error");
    expect((await page.locator("#form-alert").innerText()).toLowerCase().includes("invalid story"), "text");
    await page.reload(); await page.waitForSelector(".story-item");
    expect((await page.locator(".story-item").count()) === before, "no extra story saved");
  });

  await step("Error: backend unreachable -> friendly network message", async () => {
    await page.route(API + "/ai/generate-story", (r) => r.abort("connectionrefused"));
    await page.fill("#prompt", "A mystery in a lighthouse at night");
    await page.click("#generate-btn");
    await page.waitForSelector("#form-alert .alert--error");
    expect((await page.locator("#form-alert").innerText()).includes("Can't reach the server"), "text");
    await page.unroute(API + "/ai/generate-story");
  });

  await step("Ownership: another user sees an empty list and cannot open my story (404)", async () => {
    const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage();
    await p2.goto(FRONT + "/login.html"); await login(p2, B);
    await p2.waitForURL(/game\.html/); await p2.goto(FRONT + "/ai-generator.html");
    await p2.waitForFunction(() => /not generated any stories/.test(document.getElementById("stories-list").textContent));
    const status = await p2.evaluate(async (id) => {
      const t = sessionStorage.getItem("shrek.token");
      const r = await fetch("http://127.0.0.1:8000/ai/my-stories/" + id + "?reveal=true", { headers: { Authorization: "Bearer " + t } });
      return r.status;
    }, storyId);
    expect(status === 404, "got " + status);
    await ctx2.close();
  });

  await step("Bad/expired token on the AI page -> redirected to login", async () => {
    await page.evaluate(() => { sessionStorage.setItem("shrek.token", "bad.token.value"); sessionStorage.setItem("shrek.expiresAt", String(Date.now() + 600000)); });
    await page.goto(FRONT + "/ai-generator.html");
    await page.waitForURL(/login\.html/, { timeout: 8000 });
  });

  await step("Secrets: no Gemini key / API host in any frontend file; browser only talked to our own servers", async () => {
    const files = [];
    (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = d + "/" + f.name; if (f.isDirectory()) walk(p); else if (/\.(js|html|css)$/.test(f.name)) files.push(p); } })(path.join(__dirname, "..", "frontend"));
    const bad = files.filter((f) => /FAKE-E2E-KEY|GEMINI_API_KEY|AIza|generativelanguage\.googleapis/i.test(fs.readFileSync(f, "utf8")));
    expect(bad.length === 0, "found in " + bad.join(", "));
    expect(externalRequests.length === 0, "external requests: " + externalRequests.join(", "));
    expect(!apiCalls.some((c) => /9099|googleapis/.test(c.url)), "browser talked to Gemini");
  });

  await step("Fake Gemini saw: our key in the header only, no private user data", async () => {
    const lines = fs.readFileSync("/tmp/fake_gemini_requests.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.body && l.body.generationConfig);
    expect(lines.length >= 3, "requests seen: " + lines.length);
    for (const l of lines) {
      expect(l.key === "FAKE-E2E-KEY", "key header");
      const raw = JSON.stringify(l.body);
      expect(!raw.includes("FAKE-E2E-KEY") && !raw.includes("@example.com") && !raw.includes(A.username) && !raw.includes(A.password), "private data in body");
      expect(l.body.generationConfig.maxOutputTokens <= 4096 && l.body.generationConfig.responseMimeType === "application/json", "limits");
      expect(/gemini-3\.1-flash-lite:generateContent$/.test(l.path), "free model path: " + l.path);
    }
    const bad = lines.filter((l) => l.body.contents[0].parts[0].text.includes("BADJSON"));
    expect(bad.length === 2, "invalid output retried exactly once (2 calls), got " + bad.length);
    const quota = lines.filter((l) => l.body.contents[0].parts[0].text.includes("QUOTA"));
    expect(quota.length === 1, "quota error never retried, got " + quota.length);
  });

  await step("Mobile 375px: no horizontal scroll, form + story + history usable", async () => {
    const mctx = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
    const m = await mctx.newPage(); m.on("pageerror", (e) => jsErrors.push("mobile pageerror: " + e.message));
    await m.goto(FRONT + "/login.html"); await login(m, A); await m.waitForURL(/game\.html/);
    await m.goto(FRONT + "/ai-generator.html"); await m.waitForSelector(".story-item");
    const overflow = () => m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect((await overflow()) <= 1, "empty overflow " + (await overflow()));
    await m.locator(".story-item").first().click(); await m.waitForSelector(".ai-story__title");
    await m.getByRole("button", { name: "Reveal the solution" }).click(); await m.waitForSelector(".ai-solution");
    expect((await overflow()) <= 1, "story overflow " + (await overflow()));
    await m.screenshot({ path: SHOTS + "/ai-story-mobile.png", fullPage: true });
    await mctx.close();
  });

  await step("Navigation fits on one line at 1150px with the new link", async () => {
    await page.setViewportSize({ width: 1150, height: 800 });
    await page.goto(FRONT + "/login.html"); await login(page, A); await page.waitForURL(/game\.html/);
    const h = await page.locator(".site-nav").evaluate((n) => n.getBoundingClientRect().height);
    expect(h < 90, "header height " + h);
  });

  await step("No JavaScript errors and no failed assets", async () => { expect(jsErrors.length === 0, jsErrors.slice(0, 5).join(" || ")); });

  await browser.close();
  const failed = results.filter((r) => !r[0]);
  console.log(`\n==== ${results.length - failed.length}/${results.length} passed ====`);
  failed.forEach((f) => console.log("FAILED: " + f[1]));
  process.exit(failed.length ? 1 : 0);
})();
