/* End-to-end test: real Chromium + real FastAPI + real PostgreSQL.
   Run:  node e2e/e2e.js      (backend on :8000, frontend served on :5500)  */
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "/opt/npm-tools/node_modules/playwright");
const fs = require("fs");

const FRONT = "http://127.0.0.1:5500";
const API = "http://127.0.0.1:8000";
const SHOTS = process.env.SHOTS || "/tmp/shots";
fs.mkdirSync(SHOTS, { recursive: true });

const stamp = Date.now().toString(36);
const USER = { email: `e2e_${stamp}@example.com`, username: `e2e_${stamp}`, password: "Swamp-Pass-123" };

const results = [];
const jsErrors = [];
async function step(name, fn) {
  try { await fn(); results.push([true, name]); console.log("PASS  " + name); }
  catch (e) { results.push([false, name + "  ->  " + String(e.message).split("\n")[0]]); console.log("FAIL  " + name + "\n      " + String(e.message).split("\n")[0]); }
}
function expect(cond, msg) { if (!cond) throw new Error(msg); }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await ctx.newPage();

  const requests = [];
  page.on("request", (r) => { if (r.url().startsWith(API)) requests.push({ method: r.method(), url: r.url(), headers: r.headers(), body: r.postData() }); });
  page.on("pageerror", (e) => jsErrors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) jsErrors.push("console.error: " + m.text()); });
  page.on("requestfailed", (r) => { if (r.url().startsWith(FRONT)) jsErrors.push("failed asset: " + r.url()); });
  page.on("response", (r) => { if (r.url().startsWith(FRONT) && r.status() >= 400) jsErrors.push("HTTP " + r.status() + " " + r.url()); });

  const sceneTitle = async () => (await page.locator("#scene-title").innerText()).trim();
  const waitScene = async (title) => page.waitForFunction((t) => { const e = document.getElementById("scene-title"); return e && e.textContent.trim() === t; }, title, { timeout: 8000 });
  const token = () => page.evaluate(() => sessionStorage.getItem("shrek.token") || localStorage.getItem("shrek.token"));

  /* ------------------------------------------------------------ public pages */
  await step("Home page loads for a guest (title, hero, CTA points to login)", async () => {
    await page.goto(FRONT + "/index.html");
    expect((await page.title()).includes("Shrek"), "title");
    const href = await page.locator("#start-btn").getAttribute("href");
    expect(href.startsWith("login.html?next=game.html"), "start-btn href = " + href);
    expect(await page.locator("#secondary-cta").isVisible(), "register CTA visible");
    expect(await page.locator(".site-nav__links a").count() === 1, "guest nav shows only Home");
    await page.screenshot({ path: SHOTS + "/home-desktop.png", fullPage: true });
  });

  await step("Protected pages redirect a guest to login (all four)", async () => {
    for (const p of ["game", "story", "investigation", "suspects"]) {
      await page.goto(`${FRONT}/${p}.html`);
      await page.waitForURL(/login\.html/, { timeout: 5000 });
      const u = new URL(page.url());
      expect(u.searchParams.get("next") === `${p}.html`, `${p}: next param = ${u.searchParams.get("next")}`);
    }
    expect((await page.locator("#form-alert").innerText()).includes("sign in"), "info message shown");
  });

  /* ------------------------------------------------------------ registration */
  await step("Register: client-side validation messages", async () => {
    await page.goto(FRONT + "/register.html");
    await page.click("#submit-btn");
    expect((await page.locator("#email-error").innerText()).length > 0, "email error");
    expect((await page.locator("#username-error").innerText()).length > 0, "username error");
    expect((await page.locator("#password-error").innerText()).length > 0, "password error");
    await page.fill("#email", "not-an-email");
    await page.fill("#username", "a b");
    await page.fill("#password", "short");
    await page.fill("#confirm", "different");
    await page.click("#submit-btn");
    expect((await page.locator("#email-error").innerText()).includes("email"), "bad email text");
    expect(/letters|3 to 30/.test(await page.locator("#username-error").innerText()), "bad username text");
    expect((await page.locator("#password-error").innerText()).includes("8"), "short password text");
    expect((await page.locator("#confirm-error").innerText()).includes("match"), "mismatch text");
    const sent = requests.filter((r) => r.url.endsWith("/auth/register"));
    expect(sent.length === 0, "no request must be sent while invalid");
    await page.screenshot({ path: SHOTS + "/register-errors.png" });
  });

  await step("Register: success -> redirected to login with success message and username prefilled", async () => {
    await page.fill("#email", USER.email);
    await page.fill("#username", USER.username);
    await page.fill("#password", USER.password);
    await page.fill("#confirm", USER.password);
    await page.click("#submit-btn");
    await page.waitForURL(/login\.html\?registered=1|login\.html/, { timeout: 8000 });
    await page.waitForSelector("#form-alert .alert--success");
    expect((await page.inputValue("#identifier")) === USER.username, "username prefilled");
    const req = requests.filter((r) => r.url.endsWith("/auth/register")).pop();
    const body = JSON.parse(req.body);
    expect(Object.keys(body).sort().join() === "email,password,username", "body fields = " + Object.keys(body));
    expect(!("confirm" in body), "confirm must not be sent");
  });

  await step("Register: duplicate email and duplicate username show backend 409 text on the right field", async () => {
    await page.goto(FRONT + "/register.html");
    await page.fill("#email", USER.email);
    await page.fill("#username", "someone_else_" + stamp);
    await page.fill("#password", USER.password);
    await page.fill("#confirm", USER.password);
    await page.click("#submit-btn");
    await page.waitForFunction(() => document.getElementById("email-error").textContent.length > 0);
    expect((await page.locator("#email-error").innerText()).includes("already"), "email dup text");
    await page.fill("#email", "other_" + USER.email);
    await page.fill("#username", USER.username.toUpperCase());      // case-insensitive duplicate
    await page.fill("#password", USER.password);
    await page.fill("#confirm", USER.password);
    await page.click("#submit-btn");
    await page.waitForFunction(() => document.getElementById("username-error").textContent.length > 0);
    expect((await page.locator("#username-error").innerText()).includes("taken"), "username dup text");
  });

  /* ------------------------------------------------------------ login */
  await step("Login: wrong password -> error, no token stored", async () => {
    await page.goto(FRONT + "/login.html");
    await page.fill("#identifier", USER.username);
    await page.fill("#password", "Wrong-Password-1");
    await page.click("#submit-btn");
    await page.waitForSelector("#form-alert .alert--error");
    expect((await page.locator("#form-alert").innerText()).includes("Incorrect"), "message");
    expect((await token()) === null, "no token");
    await page.screenshot({ path: SHOTS + "/login-error.png" });
  });

  await step("Login: unknown user -> same generic error", async () => {
    await page.fill("#identifier", "nobody_" + stamp);
    await page.fill("#password", "Whatever-123");
    await page.click("#submit-btn");
    await page.waitForSelector("#form-alert .alert--error");
    expect((await page.locator("#form-alert").innerText()).includes("Incorrect"), "message");
  });

  await step("Login: empty fields -> validation, no request", async () => {
    const before = requests.filter((r) => r.url.endsWith("/auth/login")).length;
    await page.goto(FRONT + "/login.html");
    await page.click("#submit-btn");
    expect((await page.locator("#identifier-error").innerText()).length > 0, "identifier error");
    expect((await page.locator("#password-error").innerText()).length > 0, "password error");
    expect(requests.filter((r) => r.url.endsWith("/auth/login")).length === before, "no request");
  });

  await step("Login: success by USERNAME -> game.html, JWT in sessionStorage, form-urlencoded + Bearer header", async () => {
    await page.goto(FRONT + "/login.html?next=game.html");
    await page.fill("#identifier", USER.username);
    await page.fill("#password", USER.password);
    await page.click("#submit-btn");
    await page.waitForURL(/game\.html/, { timeout: 10000 });
    await page.waitForSelector("#badge-username");
    expect((await page.locator("#badge-username").innerText()) === USER.username, "badge username");
    expect((await page.locator("#badge-email").innerText()) === USER.email, "badge email");
    const t = await token();
    expect(t && t.split(".").length === 3, "JWT shape");
    expect((await page.evaluate(() => localStorage.getItem("shrek.token"))) === null, "not in localStorage without 'keep me signed in'");
    const login = requests.filter((r) => r.url.endsWith("/auth/login")).pop();
    expect(login.headers["content-type"].includes("application/x-www-form-urlencoded"), "content-type " + login.headers["content-type"]);
    expect(login.body.includes("username=") && login.body.includes("password="), "form body");
    const me = requests.filter((r) => r.url.endsWith("/auth/me")).pop();
    expect(me.headers["authorization"] === "Bearer " + t, "Authorization header on /auth/me");
  });

  await step("Signed-in user is bounced away from login/register; nav shows game links + username", async () => {
    await page.goto(FRONT + "/login.html");
    await page.waitForURL(/game\.html/, { timeout: 5000 });
    await page.goto(FRONT + "/register.html");
    await page.waitForURL(/game\.html/, { timeout: 5000 });
    const links = await page.locator(".site-nav__links a").allInnerTexts();
    expect(["Home", "The Case", "Story", "Investigation", "Suspects"].every((l) => links.includes(l)), "nav links: " + links);
    expect((await page.locator(".user-chip").innerText()).includes(USER.username), "user chip");
  });

  /* ------------------------------------------------------------ game */
  await step("Dashboard: session created via POST /api/sessions with Bearer token; stats rendered", async () => {
    await page.goto(FRONT + "/game.html");
    await page.waitForSelector(".stats");
    const post = requests.filter((r) => r.method === "POST" && r.url.endsWith("/api/sessions")).pop();
    expect(post && post.headers["authorization"].startsWith("Bearer "), "POST /api/sessions with token");
    expect(JSON.parse(post.body).player_name === USER.username, "player_name");
    const txt = await page.locator(".stats").innerText();
    expect(/Clues found\s*0 of 6/.test(txt), "stats: " + txt.replace(/\n/g, " | "));
    await page.screenshot({ path: SHOTS + "/dashboard-desktop.png", fullPage: true });
  });

  await step("Dashboard: rename player (PATCH) and validation of empty name", async () => {
    await page.fill("#rename-input", "");
    await page.click(".inline-form button");
    expect((await page.locator("#rename-input-error").innerText()).length > 0, "empty-name error");
    await page.fill("#rename-input", "Shrek the Detective");
    await page.click(".inline-form button");
    await page.waitForFunction(() => (document.querySelector(".stats")||{textContent:""}).textContent.includes("Shrek the Detective"));
  });

  await step("Story: first scene, choices listed from the API", async () => {
    await page.goto(FRONT + "/story.html");
    await page.waitForSelector("#scene-title");
    expect((await sceneTitle()) === "An Unexpected Visitor", "scene title: " + (await sceneTitle()));
    expect((await page.locator(".choice-btn").count()) === 2, "2 choices");
    await page.screenshot({ path: SHOTS + "/story-desktop.png", fullPage: true });
  });

  await step("Story: choosing moves to the next scene (POST .../choices) and survives reload", async () => {
    await page.getByRole("button", { name: /Rush to the castle/ }).click();
    await waitScene("The Crime Scene");
    await page.reload();
    await page.waitForSelector("#scene-title");
    expect((await sceneTitle()) === "The Crime Scene", "progress persisted in the database");
    const post = requests.filter((r) => r.method === "POST" && /\/choices$/.test(r.url)).pop();
    expect(JSON.parse(post.body).choice_id === "choice_1", "choice_id sent: " + post.body);
  });

  await step("Investigation: accusation locked below 3 clues", async () => {
    await page.goto(FRONT + "/investigation.html");
    await page.waitForSelector("#accuse");
    expect(await page.locator('.accuse-form button[type="submit"]').isDisabled(), "Accuse button disabled");
    expect((await page.locator("#accuse").innerText()).includes("at least 3"), "explanation shown");
  });

  await step("Story: clues in the scene can be searched (POST .../discover) — 2 in scene_2", async () => {
    await page.goto(FRONT + "/story.html");
    await page.waitForSelector("button[data-clue-id]");
    expect((await page.locator("button[data-clue-id]").count()) === 2, "2 search buttons");
    await page.locator("button[data-clue-id]").first().click();
    await page.waitForFunction(() => document.querySelectorAll(".clue-card--found").length === 1);
    await page.locator("button[data-clue-id]").first().click();
    await page.waitForFunction(() => document.querySelectorAll(".clue-card--found").length === 2);
    const strip = await page.locator(".progress-strip").innerText();
    expect(strip.includes("2 / 6"), "progress strip: " + strip.replace(/\n/g, " "));
  });

  await step("Clue in another scene cannot be found (backend 409 message is shown)", async () => {
    // call the API from the page context with the real token: clue belongs to scene_7, player is in scene_2
    const r = await page.evaluate(async () => {
      const t = sessionStorage.getItem("shrek.token");
      const sid = localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("shrek.session.")));
      const res = await fetch("http://127.0.0.1:8000/api/investigations/" + sid + "/discover", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify({ clue_id: "missing_succession_document" }) });
      return { status: res.status, body: await res.json() };
    });
    expect(r.status === 409 && /scene_7/.test(r.body.detail), JSON.stringify(r));
  });

  await step("Story: continue to library and find the 3rd clue", async () => {
    await page.getByRole("button", { name: /Search the royal library/ }).click();
    await waitScene("The Royal Library");
    await page.locator("button[data-clue-id]").first().click();
    await page.waitForFunction(() => document.querySelectorAll(".clue-card--found").length === 1);
    expect((await page.locator(".alert--info").innerText()).includes("accuse"), "nudge to accuse is shown");
  });

  await step("Investigation: notebook shows found clues, filter by importance uses ?importance=", async () => {
    await page.goto(FRONT + "/investigation.html");
    await page.waitForSelector(".clue-card");
    expect((await page.locator(".clue-card--found").count()) === 3, "3 found");
    expect((await page.locator(".clue-card--locked").count()) === 3, "3 locked");
    await page.selectOption("#importance-filter", "high");
    await page.waitForFunction(() => document.querySelectorAll(".clue-card").length === 4);
    expect(requests.some((r) => /\/api\/clues\?importance=high/.test(r.url)), "filter request sent");
    await page.screenshot({ path: SHOTS + "/investigation-desktop.png", fullPage: true });
    await page.selectOption("#importance-filter", "");
  });

  await step("Suspects page lists 3 suspects, hides guilt, ?id= opens a file, unknown id shows an error", async () => {
    await page.goto(FRONT + "/suspects.html");
    await page.waitForSelector(".suspect-card");
    expect((await page.locator(".suspect-card").count()) === 3, "3 suspects");
    const text = (await page.locator("#suspects-root").innerText()).toLowerCase();
    expect(!text.includes("guilty"), "no guilt info on the page");
    await page.screenshot({ path: SHOTS + "/suspects-desktop.png", fullPage: true });
    await page.goto(FRONT + "/suspects.html?id=prince_charming");
    await page.waitForSelector(".suspect-card--detail");
    expect(requests.some((r) => r.url.endsWith("/api/suspects/prince_charming")), "detail endpoint used");
    await page.goto(FRONT + "/suspects.html?id=nobody");
    await page.waitForSelector(".alert--error");
  });

  await step("Accusation: confirm step, wrong/right result from backend, only once", async () => {
    await page.goto(FRONT + "/investigation.html");
    await page.waitForSelector(".accuse-form");
    await page.click('.accuse-form button[type="submit"]');
    expect((await page.locator(".accuse-form .field__error").innerText()).includes("Choose"), "must choose a suspect first");
    await page.check("#pick-prince_charming");
    await page.click('.accuse-form button[type="submit"]');
    await page.getByRole("button", { name: /Yes, accuse Prince Charming/ }).click();
    await page.waitForSelector("#accuse .alert--success");
    expect((await page.locator("#accuse").innerText()).includes("Correct"), "backend message");
    await page.reload();
    await page.waitForSelector("#accuse");
    expect((await page.locator("#accuse").innerText()).includes("only be made once"), "second accusation not offered");
    expect((await page.locator(".accuse-form").count()) === 0, "form gone");
  });

  await step("Story: play to the final scene and reveal the ending (true_detective)", async () => {
    await page.goto(FRONT + "/story.html");
    await waitScene("The Royal Library");
    for (const [btn, title] of [[/Open the hollow book/, "The Hidden Letter"], [/Piece the evidence together/, "The Final Clue"], [/Call everyone to the Great Hall/, "The Royal Confrontation"], [/Present the evidence/, "The Confession"], [/Hear the confession/, "The Ending"]]) {
      await page.getByRole("button", { name: btn }).click();
      await waitScene(title);
    }
    await page.getByRole("button", { name: /Reveal my ending/ }).click();
    await page.waitForSelector(".ending-card");
    const txt = await page.locator(".ending-card").innerText();
    expect(txt.includes("The True Detective") && txt.includes("Prince Charming"), "ending text: " + txt.replace(/\n/g, " | "));
    await page.screenshot({ path: SHOTS + "/ending-desktop.png", fullPage: true });
    await page.reload();
    await page.waitForSelector(".ending-card");        // completed session shows the saved ending
  });

  await step("Dashboard: closed case — rename is disabled; 'Start a new case' asks first and then resets", async () => {
    await page.goto(FRONT + "/game.html");
    await page.waitForSelector(".stats");
    expect(await page.locator("#rename-input").isDisabled(), "rename disabled");
    await page.getByRole("button", { name: "Start a new case" }).click();
    await page.getByRole("button", { name: /Yes, delete my progress/ }).click();
    await page.waitForFunction(() => /Decisions made\s*0/.test((document.querySelector(".stats")||{textContent:""}).textContent));
    expect(requests.some((r) => r.method === "DELETE" && /\/api\/sessions\/session_/.test(r.url)), "DELETE old session");
  });

  /* ------------------------------------------------------------ ownership */
  await step("Another user cannot read/modify my session (backend 403) and gets their own session in the UI", async () => {
    const mine = await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("shrek.session."))));
    const other = { email: `b_${stamp}@example.com`, username: `b_${stamp}`, password: "Other-Pass-123" };
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    await p2.goto(FRONT + "/register.html");
    await p2.fill("#email", other.email); await p2.fill("#username", other.username);
    await p2.fill("#password", other.password); await p2.fill("#confirm", other.password);
    await p2.click("#submit-btn");
    await p2.waitForURL(/login\.html/);
    await p2.fill("#identifier", other.email);                 // login by EMAIL this time
    await p2.fill("#password", other.password);
    await p2.check("#remember");
    await p2.click("#submit-btn");
    await p2.waitForURL(/game\.html/, { timeout: 10000 });
    await p2.waitForSelector(".stats");
    expect((await p2.evaluate(() => localStorage.getItem("shrek.token"))) !== null, "'keep me signed in' stores the token in localStorage");
    const res = await p2.evaluate(async (sid) => {
      const t = localStorage.getItem("shrek.token");
      const r = await fetch("http://127.0.0.1:8000/api/sessions/" + sid, { headers: { Authorization: "Bearer " + t } });
      return r.status;
    }, mine);
    expect(res === 403, "expected 403, got " + res);
    await ctx2.close();
  });

  /* ------------------------------------------------------------ token problems */
  await step("Expired token (past expiry time) -> redirected to login with 'session ended' message", async () => {
    await page.evaluate(() => sessionStorage.setItem("shrek.expiresAt", String(Date.now() - 1000)));
    await page.goto(FRONT + "/story.html");
    await page.waitForURL(/login\.html/, { timeout: 5000 });
    expect(page.url().includes("reason=expired") || (await page.locator("#form-alert").innerText()).includes("ended"), "expired message");
    expect((await token()) === null, "stale token removed");
  });

  await step("Garbage token with a future expiry -> backend 401 -> redirected to login, token removed", async () => {
    await page.goto(FRONT + "/login.html");
    await page.evaluate(() => { sessionStorage.setItem("shrek.token", "not.a.jwt"); sessionStorage.setItem("shrek.expiresAt", String(Date.now() + 600000)); });
    await page.goto(FRONT + "/game.html");
    await page.waitForURL(/login\.html/, { timeout: 8000 });
    expect((await token()) === null, "token removed");
  });

  await step("Token that expires while the game is open (401 on an API call) -> back to login", async () => {
    await page.goto(FRONT + "/login.html");
    await page.fill("#identifier", USER.username); await page.fill("#password", USER.password);
    await page.click("#submit-btn");
    await page.waitForURL(/game\.html/); await page.waitForSelector(".stats");
    await page.goto(FRONT + "/story.html");
    await page.waitForSelector(".choice-btn");
    await page.evaluate(() => { sessionStorage.setItem("shrek.token", "tampered.token.value"); });
    await page.locator(".choice-btn").first().click();
    await page.waitForURL(/login\.html/, { timeout: 8000 });
  });

  await step("Logout: token cleared, home shows signed-out message, protected page is closed again", async () => {
    await page.goto(FRONT + "/login.html");
    await page.fill("#identifier", USER.username); await page.fill("#password", USER.password);
    await page.click("#submit-btn");
    await page.waitForURL(/game\.html/); await page.waitForSelector(".stats");
    await page.getByRole("button", { name: "Sign out" }).first().click();
    await page.waitForURL(/index\.html/);
    await page.waitForSelector("#flash .alert--success");
    expect((await token()) === null, "token cleared");
    await page.goto(FRONT + "/game.html");
    await page.waitForURL(/login\.html/);
  });

  await step("Backend unreachable: login shows a friendly network error", async () => {
    await page.route(API + "/**", (route) => route.abort("connectionrefused"));
    await page.goto(FRONT + "/login.html");
    await page.fill("#identifier", USER.username); await page.fill("#password", USER.password);
    await page.click("#submit-btn");
    await page.waitForSelector("#form-alert .alert--error");
    expect((await page.locator("#form-alert").innerText()).includes("Can't reach the server"), "message: " + (await page.locator("#form-alert").innerText()));
    await page.unroute(API + "/**");
  });

  /* ------------------------------------------------------------ mobile */
  await step("Mobile (375px): no horizontal scroll on any page; menu toggle works", async () => {
    const mctx = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
    const m = await mctx.newPage();
    m.on("pageerror", (e) => jsErrors.push("mobile pageerror: " + e.message));
    const overflow = () => m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    for (const p of ["index", "login", "register"]) {
      await m.goto(`${FRONT}/${p}.html`);
      await m.waitForTimeout(300);
      const o = await overflow();
      expect(o <= 1, `${p}.html overflows by ${o}px`);
      await m.screenshot({ path: `${SHOTS}/${p}-mobile.png`, fullPage: true });
    }
    await m.goto(FRONT + "/login.html");
    await m.fill("#identifier", USER.username); await m.fill("#password", USER.password);
    await m.click("#submit-btn");
    await m.waitForURL(/game\.html/); await m.waitForSelector(".stats");
    for (const p of ["game", "story", "investigation", "suspects"]) {
      await m.goto(`${FRONT}/${p}.html`);
      await m.waitForSelector("#main .game-area .note, #main .game-grid .note, #main .progress-strip, #main .suspect-card, #main .notebook", { timeout: 8000 });
      await m.waitForTimeout(300);
      const o = await overflow();
      expect(o <= 1, `${p}.html overflows by ${o}px`);
      await m.screenshot({ path: `${SHOTS}/${p}-mobile.png`, fullPage: true });
    }
    expect(!(await m.locator("#site-menu").isVisible()), "menu collapsed on mobile");
    await m.click(".nav-toggle");
    expect(await m.locator("#site-menu").isVisible(), "menu opens");
    expect((await m.getAttribute(".nav-toggle", "aria-expanded")) === "true", "aria-expanded");
    await mctx.close();
  });

  await step("No JavaScript errors, no failed or 404 assets on any page that was opened", async () => {
    expect(jsErrors.length === 0, jsErrors.slice(0, 5).join(" || "));
  });

  await browser.close();
  const failed = results.filter((r) => !r[0]);
  console.log(`\n==== ${results.length - failed.length}/${results.length} passed ====`);
  failed.forEach((f) => console.log("FAILED: " + f[1]));
  process.exit(failed.length ? 1 : 0);
})();
