/* Browser E2E for AI PLAY MODE: real Chromium + real FastAPI + real PostgreSQL + fake Gemini.
   Run:  e2e/start_servers.sh && node e2e/ai-play-e2e.js                                   */
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "/opt/npm-tools/node_modules/playwright");
const fs = require("fs");
const FRONT = "http://127.0.0.1:5500", API = "http://127.0.0.1:8000";
const SHOTS = process.env.SHOTS || "/tmp/play-shots"; fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);
const A = { email: `pl_a_${stamp}@example.com`, username: `pl_a_${stamp}`, password: "Swamp-Pass-123" };
const B = { email: `pl_b_${stamp}@example.com`, username: `pl_b_${stamp}`, password: "Swamp-Pass-123" };
const results = [], jsErrors = [], playResponses = [];
async function step(name, fn) {
  try { await fn(); results.push([true, name]); console.log("PASS  " + name); }
  catch (e) { results.push([false, name + " -> " + String(e.message).split("\n")[0]]); console.log("FAIL  " + name + "\n      " + String(e.message).split("\n")[0]); }
}
const expect = (c, m) => { if (!c) throw new Error(m); };
async function register(u) { const r = await fetch(API + "/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(u) }); if (r.status !== 201) throw new Error("register " + r.status); }

(async () => {
  await register(A); await register(B);
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  page.on("pageerror", (e) => jsErrors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) jsErrors.push("console.error: " + m.text()); });
  page.on("response", async (r) => {
    if (r.url().startsWith(FRONT) && r.status() >= 400) jsErrors.push("HTTP " + r.status() + " " + r.url());
    if (/\/play(\/|$)/.test(r.url()) && r.request().method() === "POST" && r.status() === 200) { try { playResponses.push(await r.json()); } catch (e) {} }
  });
  const login = async (p, u) => { await p.fill("#identifier", u.username); await p.fill("#password", u.password); await p.click("#submit-btn"); };
  const stateText = () => page.locator("#play-root").innerText();
  const waitText = (re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("play-root").innerText), re.source, { timeout: 8000 });
  const search = async () => { await page.locator("#search-btn").click(); };
  const goTo = async (title) => { await page.locator(".choice-btn[data-scene]", { hasText: "Go to " + title }).click(); await page.waitForFunction((t) => document.getElementById("scene-title") && document.getElementById("scene-title").textContent === t, title); };
  let storyId;

  await step("Generate a story, open it: 'Play this case' button is shown and works", async () => {
    await page.goto(FRONT + "/login.html"); await login(page, A); await page.waitForURL(/game\.html/);
    await page.goto(FRONT + "/ai-generator.html");
    await page.fill("#prompt", "A poisoning at a mountain wedding near Almaty, everybody has a secret");
    await page.locator('input[name="difficulty"][value="easy"]').check();
    await page.selectOption("#suspect-count", "4");
    const resp = page.waitForResponse((r) => r.url().endsWith("/ai/generate-story"));
    await page.click("#generate-btn");
    const json = await (await resp).json(); storyId = json.id;
    expect(json.playable === true, "playable flag");
    await page.waitForSelector("#play-link");
    expect((await page.locator("#play-link").getAttribute("href")) === `ai-play.html?id=${storyId}`, "link href");
    await page.screenshot({ path: SHOTS + "/generator-with-play-button.png", fullPage: true });
    await page.click("#play-link");
    await page.waitForURL(/ai-play\.html\?id=/);
    await page.waitForSelector("#scene-title");
  });

  await step("History marks the story as playable", async () => {
    await page.goto(FRONT + "/ai-generator.html"); await page.waitForSelector(".story-item");
    expect((await page.locator(".story-item").first().innerText()).includes("playable"), "playable label");
  });

  await step("Start: first location, intro open, progress 0/6, nothing secret on the page", async () => {
    await page.goto(FRONT + `/ai-play.html?id=${storyId}`); await page.waitForSelector("#scene-title");
    expect((await page.locator("#scene-title").innerText()) === "The Hall", "start location");
    expect(await page.locator("details.ai-case").evaluate((d) => d.open), "intro open at the start");
    const t = await stateText();
    expect(/Clues: 0 \/ 6/.test(t) && /Moves: 0/.test(t), "progress: " + t.slice(0, 80).replace(/\n/g, " | "));
    expect((await page.locator(".suspect-card").count()) === 4, "4 suspects shown");
    expect(!t.includes("arrested at dawn") && !t.includes("left the glove") && !t.includes("Why it matters"), "secrets leaked");
    expect((await page.locator(".choice-btn[data-scene]").count()) === 3, "3 other locations");
    await page.screenshot({ path: SHOTS + "/play-start-desktop.png", fullPage: true });
  });

  await step("Accusation is locked (radios + button disabled) before 3 clues", async () => {
    expect(await page.locator('.accuse-form button[type="submit"]').isDisabled(), "button disabled");
    expect((await page.locator('input[name="suspect"]:disabled').count()) === 4, "radios disabled");
    expect((await page.locator("#accuse").innerText()).includes("at least 3"), "explanation");
  });

  await step("Search: finds the clues of THIS location one by one, then 'nothing more'", async () => {
    await search(); await waitText(/Clues: 1 \/ 6/);
    expect((await page.locator(".alert--success").innerText()).includes("You found a clue"), "message");
    await search(); await waitText(/Clues: 2 \/ 6/);
    await page.waitForFunction(() => document.getElementById("search-btn").disabled);
    expect((await page.locator("#search-btn").innerText()).includes("Nothing more"), "exhausted label");
    expect((await page.locator(".clue-card--found").count()) === 2, "2 clue cards");
  });

  await step("Move: scene changes, Moves counter + '(visited)' marker, search finds a DIFFERENT clue", async () => {
    await goTo("The Terrace");
    await waitText(/Moves: 1/);
    expect((await page.locator(".choice-btn[data-scene]", { hasText: "The Hall" }).innerText()).includes("(visited)"), "visited marker");
    await search(); await waitText(/Clues: 3 \/ 6/);
    expect(await page.locator('.accuse-form button[type="submit"]').isEnabled(), "accusation unlocked at 3 clues");
    expect((await page.locator('input[name="suspect"]:enabled').count()) === 4, "radios enabled");
  });

  await step("Progress is saved in the database: after reload the same place and clues", async () => {
    await page.reload(); await page.waitForSelector("#scene-title");
    expect((await page.locator("#scene-title").innerText()) === "The Terrace", "location kept");
    expect(/Clues: 3 \/ 6/.test(await stateText()), "clues kept");
    expect(!(await page.locator("details.ai-case").evaluate((d) => d.open)), "intro collapsed once the game started");
    await page.screenshot({ path: SHOTS + "/play-midgame-desktop.png", fullPage: true });
  });

  await step("Accuse: needs a choice, has a confirm step, 'Not yet' keeps the case open", async () => {
    await page.click('.accuse-form button[type="submit"]');
    expect((await page.locator(".accuse-form .field__error").innerText()).includes("Choose"), "choose first");
    await page.check("#pick-0");
    await page.click('.accuse-form button[type="submit"]');
    await page.getByRole("button", { name: /Yes, accuse Anna Voss/ }).waitFor();
    await page.getByRole("button", { name: "Not yet" }).click();
    expect((await page.locator("#accuse .alert").count()) === 0, "confirm closed");
    expect(/Case open/.test(await stateText()), "still open");
  });

  await step("WRONG accusation: case closed, killer + explanation + clue relevance revealed", async () => {
    await page.check("#pick-0");
    await page.click('.accuse-form button[type="submit"]');
    await page.getByRole("button", { name: /Yes, accuse Anna Voss/ }).click();
    await page.waitForSelector(".ending-card");
    const t = (await page.locator(".ending-card").innerText()).toLowerCase();
    expect(t.includes("case went cold") && t.includes("the killer: dmitri orlov") && t.includes("without justice"), "wrong ending: " + t.replace(/\n/g, " | ").slice(0, 160));
    expect((await page.locator("#play-root").innerText()).includes("Why it matters"), "relevance unlocked");
    expect((await page.locator("#search-btn").count()) === 0 && (await page.locator(".accuse-form").count()) === 0, "no more actions");
    await page.screenshot({ path: SHOTS + "/play-wrong-desktop.png", fullPage: true });
  });

  await step("The closed case stays closed after reload", async () => {
    await page.reload(); await page.waitForSelector(".ending-card");
    expect((await page.locator(".ending-card").innerText()).includes("Dmitri Orlov"), "result persisted");
  });

  await step("Play again: progress reset; solve it: CORRECT accusation shows the true ending", async () => {
    await page.getByRole("button", { name: "Play again" }).click();
    await page.waitForSelector("#scene-title");
    expect(/Clues: 0 \/ 6/.test(await stateText()) && /Moves: 0/.test(await stateText()), "fresh game");
    await search(); await waitText(/Clues: 1 \/ 6/); await search(); await waitText(/Clues: 2 \/ 6/);
    await goTo("The Terrace"); await search(); await waitText(/Clues: 3 \/ 6/);
    await page.check("#pick-3");                                           // Dmitri Orlov = the killer
    await page.click('.accuse-form button[type="submit"]');
    await page.getByRole("button", { name: /Yes, accuse Dmitri Orlov/ }).click();
    await page.waitForSelector(".ending-card");
    const t = (await page.locator(".ending-card").innerText()).toLowerCase();
    expect(t.includes("case closed") && t.includes("you solved it") && t.includes("arrested at dawn"), "true ending: " + t.replace(/\n/g, " | ").slice(0, 200));
    await page.screenshot({ path: SHOTS + "/play-solved-desktop.png", fullPage: true });
  });

  await step("Server never sent secrets while the case was open (checked on every play response)", async () => {
    const active = playResponses.filter((r) => r.status === "active");
    expect(active.length >= 8, "active responses seen: " + active.length);
    for (const r of active) {
      expect(r.result === null, "result sent while active");
      expect(r.clues.every((c) => c.relevance === null), "relevance sent while active");
      expect(!JSON.stringify(r).includes("arrested at dawn") && !JSON.stringify(r).includes("left the glove"), "ending/explanation sent while active");
    }
  });

  await step("Another user cannot play my story; bad / missing id give friendly errors", async () => {
    const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage();
    await p2.goto(FRONT + "/login.html"); await login(p2, B); await p2.waitForURL(/game\.html/);
    await p2.goto(FRONT + `/ai-play.html?id=${storyId}`);
    await p2.waitForSelector("#play-root .alert--error");
    expect((await p2.locator("#play-root").innerText()).includes("Story not found"), "404 message");
    await p2.goto(FRONT + "/ai-play.html?id=abc"); await p2.waitForSelector("#play-root .alert--error");
    await p2.goto(FRONT + "/ai-play.html"); await p2.waitForSelector("#play-root .alert--error");
    expect((await p2.locator("#play-root a.btn").innerText()).includes("Back to my stories"), "back link");
    await ctx2.close();
  });

  await step("Guest is redirected to login from the play page", async () => {
    const c3 = await browser.newContext(); const p3 = await c3.newPage();
    await p3.goto(FRONT + `/ai-play.html?id=${storyId}`);
    await p3.waitForURL(/login\.html/);
    expect(new URL(p3.url()).searchParams.get("next").startsWith("ai-play.html"), "next=" + new URL(p3.url()).searchParams.get("next"));
    await c3.close();
  });

  await step("Mobile 375px: play page has no horizontal scroll, buttons usable", async () => {
    const mctx = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
    const m = await mctx.newPage(); m.on("pageerror", (e) => jsErrors.push("mobile pageerror: " + e.message));
    await m.goto(FRONT + "/login.html"); await login(m, A); await m.waitForURL(/game\.html/);
    await m.goto(FRONT + `/ai-play.html?id=${storyId}`); await m.waitForSelector(".ending-card");
    const overflow = () => m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect((await overflow()) <= 1, "closed overflow " + (await overflow()));
    await m.getByRole("button", { name: "Play again" }).click(); await m.waitForSelector("#scene-title");
    expect((await overflow()) <= 1, "active overflow " + (await overflow()));
    await m.screenshot({ path: SHOTS + "/play-mobile.png", fullPage: true });
    await mctx.close();
  });

  await step("No JavaScript errors and no failed assets", async () => { expect(jsErrors.length === 0, jsErrors.slice(0, 5).join(" || ")); });

  await browser.close();
  const failed = results.filter((r) => !r[0]);
  console.log(`\n==== ${results.length - failed.length}/${results.length} passed ====`);
  failed.forEach((f) => console.log("FAILED: " + f[1]));
  process.exit(failed.length ? 1 : 0);
})();
