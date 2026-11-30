/*
  Smoke test for /jobs/ : run before shipping any change to jobs/index.html.

    node tests/jobs-smoke.js

  It serves the repo itself, opens /jobs/?demo (example data, no database) in headless
  Chromium at laptop and phone sizes, and walks every tab and the main actions.
  Exit code 0 means everything passed. Needs the `playwright` package.

  Changelog
  v1.0 (20/11/2026): First version. Tabs, Notebook formatting, job read/edit, add job,
          Examples read/edit, reading panel, delete confirmation, stickers by mouse and touch.
  v1.1 (20/11/2026): Checks that pasted formatting is kept and unsafe content is stripped.
  v1.2 (20/11/2026): Saved note, back closes a panel, delete lands on the list, list keeps its place.
  v1.3 (20/11/2026): Suggestions (filter, take) and the admin account (suggesting, activity log).
  v1.4 (30/11/2026): Examples as one answer box with optional STAR headings, and categories.
  v1.5 (30/11/2026): Example editing as its own page; question protected behind Rename.
*/
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium, devices } = require("playwright");
const ROOT = path.join(__dirname, "..");
const TYPES = { ".html":"text/html", ".js":"text/javascript", ".json":"application/json", ".png":"image/png", ".webmanifest":"application/manifest+json" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if(p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if(!f.startsWith(ROOT) || !fs.existsSync(f)){ res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type":TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});

const fails = [];
const check = (name, ok, extra) => { if(!ok) fails.push(name + (extra ? " (" + extra + ")" : "")); };
const LONG = Array.from({ length:40 }, (_, i) => "Paragraph " + (i + 1) + ". You will lead the front of house team and manage rotas and budgets.").join("\n\n");

async function common(p, tag){
  const URL = p.__base + "/jobs/?demo";
  await p.goto(URL); await p.waitForTimeout(600);
  // every tab opens
  const marks = { week:"h2:has-text('This week')", jobs:"table.jobs", evidence:"h2:has-text('Examples')", notebook:"h2:has-text('Notebook')", settings:"h2:has-text('Settings')" };
  for(const v of Object.keys(marks)){ await p.click("#nav-" + v); await p.waitForTimeout(350); check(tag + " tab " + v, await p.locator(marks[v] + ":visible").count() > 0); }
  // every page-building function exists
  const missing = await p.evaluate(() => ["homeHtml","weekHtml","jobsHtml","roleHtml","evidenceHtml","evHtml","notebookHtml","settingsHtml","stickersHtml","stickerDlg","cleanHtml","htmlText","mdLite","saveRich","parseReply","buildPrompt","advertSheet","researchSheet","starDlg","helpDlg"].filter(f => typeof window[f] !== "function"));
  check(tag + " functions", missing.length === 0, missing.join(","));
  // pasted formatting: bold, links and lists survive; styles, scripts and bad links do not
  const cleaned = await p.evaluate(() => cleanHtml('<p style="x"><span style="font-weight:700">Bold</span> <a href="https://example.org/a">link</a></p><ul><li>One</li></ul><a href="javascript:alert(1)">bad</a><img src=x onerror=alert(1)><script>alert(1)</script>'));
  check(tag + " paste keeps formatting", /<b>Bold<\/b>/.test(cleaned) && /href="https:\/\/example\.org\/a"/.test(cleaned) && /<li>One<\/li>/.test(cleaned), cleaned);
  check(tag + " paste strips unsafe", !/script|onerror|javascript:|style=|<img/i.test(cleaned), cleaned);
  // notebook formatting saves
  await p.click("#nav-notebook"); await p.waitForTimeout(300);
  await p.locator(".rich").first().click(); await p.keyboard.type("Hello"); await p.keyboard.press("Control+A"); await p.click("[data-fmt='bold'] >> nth=0"); await p.waitForTimeout(600);
  check(tag + " note saved bold", /<b>Hello<\/b>/.test(await p.evaluate(() => Object.values(D.notebook).map(n => n.body).join("|"))));
  // deleting asks first
  const notes = await p.locator(".page").count();
  await p.click("[data-act='del-page'] >> nth=0"); await p.waitForTimeout(200);
  check(tag + " delete asks", await p.locator("#dlg[open] [data-act='confirm-yes']").count() === 1);
  await p.click("#dlg [data-act='dlg-close']"); check(tag + " cancel keeps note", await p.locator(".page").count() === notes);
  // a job opens to read; dates carry weekday, month and year
  await p.click("#nav-jobs"); await p.waitForTimeout(300); await p.click("table.jobs tbody tr >> text=Holburne"); await p.waitForTimeout(500);
  check(tag + " job reads", await p.locator(".jobhead h2").count() === 1 && await p.locator("#f-company").count() === 0);
  check(tag + " date style", /\b[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2} \d{4}\b/.test(await p.locator("#pane").innerText()));
  // edit, change, done
  await p.click("[data-act='job-edit']"); await p.waitForTimeout(200); await p.fill("#f-salary", "£31,000 a year"); await p.fill("#t-advert", LONG); await p.click("[data-act='job-done']"); await p.waitForTimeout(400);
  check(tag + " edit saved", (await p.locator(".facts").innerText()).includes("31,000"));
  // reading panel
  await p.click("[data-act='read-advert']"); await p.waitForTimeout(400);
  const sh = await p.evaluate(() => { const d = document.getElementById("dlg"), b = document.getElementById("sheetbody"); return { open:d.open, pct:Math.round(d.getBoundingClientRect().height / innerHeight * 100), scrolls:b && b.scrollHeight > b.clientHeight }; });
  check(tag + " reading panel", sh.open && sh.scrolls && sh.pct >= 80, JSON.stringify(sh));
  await p.click("#dlg [data-act='dlg-close']"); await p.waitForTimeout(200);
  // pasted research is kept and can be read
  await p.click("[data-act='prepare']"); await p.fill("#reply-text", "Intro line.\n**Key Facts**\n- **Closing date:** 2026-12-04\n**Advert Summary**\n- Runs front of house\n**Company**\n- A museum"); await p.click("form[data-form='file-reply'] button.add"); await p.waitForTimeout(300);
  if(await p.locator("form[data-form='apply-facts']").count()) await p.click("#dlg [data-act='dlg-close']"); await p.waitForTimeout(300);
  const res = await p.evaluate(() => D.roles.r1.research || {});
  check(tag + " research kept", !!res.summary && !!res.company && !!res.raw && /4 Dec 2026/.test(res.facts || ""), JSON.stringify(Object.keys(res)));
  // examples: read first; one answer box; STAR headings on request; categories filter
  await p.click("#nav-evidence"); await p.waitForTimeout(400);
  check(tag + " old four-box answer shows as one", (await p.evaluate(() => evHtml(D.evidence.e1))).includes("<h3>Situation</h3>"));
  await p.click(".acchead >> nth=1"); await p.waitForTimeout(200);
  check(tag + " example reads", await p.locator(".accbody .rich").count() === 0 && (await p.locator(".accbody").innerText()).includes("Not written yet"));
  await p.click("[data-act='ev-edit']"); await p.waitForTimeout(200);
  check(tag + " one answer box", await p.locator("#pane .rich").count() === 1 && await p.locator("#pane textarea").count() === 0);
  check(tag + " editing is its own page", await p.locator("#pane .acc").count() === 0 && await p.locator("#pane .jobtop.stick [data-act='ev-done']").count() === 2);
  check(tag + " question is text until Rename", await p.locator("#pane input[data-f='q']").count() === 0);
  await p.click("[data-act='ev-rename']"); await p.waitForTimeout(200);
  check(tag + " rename opens the question", await p.locator("#pane input[data-f='q']").count() === 1);
  await p.locator("#pane .rich").click(); await p.keyboard.type("A plain answer with no headings."); await p.waitForTimeout(100);
  await p.click("[data-act='ev-star']"); await p.waitForTimeout(300); await p.keyboard.type("Under situation");
  await p.click("#pane .tog >> text=Leadership"); await p.waitForTimeout(300);
  await p.fill("#evcat-new", "Customer care"); await p.keyboard.press("Enter"); await p.waitForTimeout(300);
  await p.click("[data-act='ev-done'] >> nth=0"); await p.waitForTimeout(300);
  const ex = await p.evaluate(() => { const e = D.evidence.seed1; return { body:e.body || "", cats:Object.keys(e.cats || {}).map(k => (D.evcats[k] || {}).name).sort().join(",") }; });
  check(tag + " example saved", ex.body.includes("A plain answer with no headings.") && (ex.body.match(/<h3>/g) || []).length === 4 && ex.body.includes("Under situation"), ex.body.slice(0, 200));
  check(tag + " example categories", ex.cats === "Customer care,Leadership", ex.cats);
  await p.click("#pane [data-act='ev-filter'] >> text=Leadership"); await p.waitForTimeout(300);
  check(tag + " category filter", await p.locator(".acc").count() === 1);
  await p.click("#pane [data-act='ev-filter'] >> text=All"); await p.waitForTimeout(200);
  await p.click("#nav-settings"); await p.waitForTimeout(300);
  check(tag + " categories managed in settings", await p.locator("[data-act='cat-del']").count() === 9);
  // saving is announced
  await p.click("#nav-jobs"); await p.waitForTimeout(300); await p.click("table.jobs tbody tr >> text=Holburne"); await p.waitForTimeout(500);
  await p.click("[data-act='job-edit']"); await p.waitForTimeout(200); await p.fill("#f-location", "Bath, BA2"); await p.waitForTimeout(650);
  check(tag + " says saved", (await p.locator("#savechip").innerText()).includes("Saved"));
  check(tag + " done at foot", await p.locator("[data-act='job-done']").count() === 2);
  await p.click("[data-act='job-done'] >> nth=0"); await p.waitForTimeout(300);
  // back closes a panel and stays on the job
  await p.click("[data-act='read-advert']"); await p.waitForTimeout(400); await p.goBack(); await p.waitForTimeout(500);
  check(tag + " back closes panel", !(await p.evaluate(() => document.getElementById("dlg").open)) && (await p.evaluate(() => location.hash)).startsWith("#role-"));
  // closing a dialog and changing page at the same moment ends on the right page
  await p.click("[data-act='delete-role']"); await p.waitForTimeout(300); await p.click("#dlg [data-act='remove']"); await p.waitForTimeout(800);
  check(tag + " delete lands on list", (await p.evaluate(() => location.hash)) === "#jobs" && await p.locator("table.jobs:visible").count() === 1, await p.evaluate(() => location.hash));
  await p.click("[data-act='undo']").catch(() => {}); await p.waitForTimeout(300);
  // returning to the list keeps its place
  const full = p.viewportSize();
  await p.setViewportSize({ width:full.width, height:420 }); await p.waitForTimeout(200);
  await p.evaluate(() => window.scrollTo(0, 260)); await p.waitForTimeout(150); const y0 = await p.evaluate(() => scrollY);
  await p.click("table.jobs tbody tr >> text=Julian"); await p.waitForTimeout(500); await p.goBack(); await p.waitForTimeout(600);
  check(tag + " list keeps its place", y0 > 50 && Math.abs((await p.evaluate(() => scrollY)) - y0) < 12, y0 + " then " + await p.evaluate(() => scrollY));
  await p.setViewportSize(full); await p.waitForTimeout(200);
  check(tag + " no sideways scroll", !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = "http://localhost:" + server.address().port, browser = await chromium.launch(), errors = [];
  const watch = (p, tag) => { p.__base = base; p.on("pageerror", e => errors.push(tag + ": " + e.message)); p.on("console", m => { if(m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text())) errors.push(tag + " console: " + m.text()); }); };

  // laptop, mouse
  { const p = await browser.newPage({ viewport:{ width:1280, height:900 } }); watch(p, "laptop"); await common(p, "laptop");
    await p.click("#nav-jobs"); await p.waitForTimeout(300); await p.click("table.jobs tbody tr >> text=Holburne"); await p.waitForTimeout(500);
    const a = await p.locator(".stk").first().boundingBox();
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(a.x - 60, a.y + 180, { steps:8 }); await p.mouse.up(); await p.waitForTimeout(400);
    const b = await p.locator(".stk").first().boundingBox();
    check("laptop sticker drags", Math.abs(b.y - a.y) > 60, JSON.stringify([b.x - a.x, b.y - a.y]));
    check("laptop sticker controls after drag", await p.locator(".stkbar").count() === 1);
    await p.click("[data-act='add-role']").catch(() => {}); await p.close(); }

  // suggestions, as she sees them: a Suggested filter, tick to take
  { const p = await browser.newPage({ viewport:{ width:1280, height:900 } }); watch(p, "suggest");
    await p.goto(base + "/jobs/?demo#jobs"); await p.waitForTimeout(700);
    check("suggested filter shows", (await p.locator(".filt[data-k='suggested']").innerText()).replace(/\s/g, "") === "Suggested1");
    check("jobs tab is flagged", await p.locator("#nav-jobs.dot").count() === 1);
    const before = await p.locator("table.jobs tbody tr").count();
    await p.click(".filt[data-k='suggested']"); await p.waitForTimeout(200);
    check("suggestion not in her list yet", before === 5, String(before));
    await p.click("[data-act='sug-take']"); await p.waitForTimeout(300); await p.click(".filt[data-k='all']"); await p.waitForTimeout(200);
    check("taken suggestion joins her jobs", await p.locator("table.jobs tbody tr").count() === 6 && await p.locator(".filt[data-k='suggested']").count() === 0);
    await p.click("#nav-settings"); await p.waitForTimeout(300);
    check("no activity log for her", !(await p.locator("#pane").innerText()).includes("Activity"));
    await p.close(); }

  // the admin account: adding suggests, and Settings shows the activity log
  { const p = await browser.newPage({ viewport:{ width:1280, height:900 } }); watch(p, "admin");
    await p.goto(base + "/jobs/?demo&admin#jobs"); await p.waitForTimeout(700);
    check("admin button suggests", (await p.locator("#add-role").innerText()).trim() === "Suggest job");
    await p.click("#add-role"); await p.fill("#new-company", "Acme"); await p.fill("#dlg input[name=title]", "Tester"); await p.fill("#dlg input[name=note]", "Good fit"); await p.click("#dlg button.add"); await p.waitForTimeout(800);
    await p.click("[data-act='job-done'] >> nth=0"); await p.waitForTimeout(300); await p.click("#nav-jobs"); await p.waitForTimeout(400);
    check("admin job is a suggestion", await p.evaluate(() => Object.values(D.roles).filter(r => r.company === "Acme" && r.suggested && r.suggested.note === "Good fit" && !r.status).length === 1));
    await p.click(".filt[data-k='all']"); await p.waitForTimeout(200);
    check("suggestion stays out of All", !(await p.locator("table.jobs").innerText()).includes("Acme"));
    await p.click("#nav-settings"); await p.waitForTimeout(300);
    const act = await p.locator(".aud").innerText().catch(() => "");
    check("activity log shows actions", /Admin\s+Suggested job/.test(act) && act.includes("Acme, Tester") && /\d{4} \d\d:\d\d/.test(act), act.slice(0, 200));
    await p.close(); }

  // phone, touch
  { const ctx = await browser.newContext({ ...devices["iPhone 13"] }), p = await ctx.newPage(); watch(p, "phone"); await common(p, "phone");
    await p.click("#nav-jobs"); await p.waitForTimeout(300); await p.tap("table.jobs tbody tr >> text=Holburne"); await p.waitForTimeout(500);
    const cdp = await ctx.newCDPSession(p), touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints:pts.map((q, i) => ({ x:q[0], y:q[1], id:i + 1 })) });
    const a = await p.locator(".stk").first().boundingBox(), cx = a.x + a.width / 2, cy = a.y + a.height / 2;
    // drag straight away
    await touch("touchStart", [[cx, cy]]); for(let i = 1; i <= 6; i++){ await touch("touchMove", [[cx - 6 * i, cy + 22 * i]]); await p.waitForTimeout(30); } await touch("touchEnd", []); await p.waitForTimeout(500);
    const b = await p.locator(".stk").first().boundingBox();
    check("phone sticker drags at once", Math.abs(b.y - a.y) > 60, JSON.stringify([b.x - a.x, b.y - a.y]));
    // pinch with a second finger makes it bigger
    const x2 = b.x + b.width / 2, y2 = b.y + b.height / 2;
    await touch("touchStart", [[x2, y2]]); await p.waitForTimeout(40); await touch("touchStart", [[x2, y2], [x2 + 60, y2 + 60]]); await p.waitForTimeout(40);
    for(let i = 1; i <= 6; i++){ await touch("touchMove", [[x2, y2], [x2 + 60 + 15 * i, y2 + 60 + 15 * i]]); await p.waitForTimeout(30); }
    await touch("touchEnd", []); await p.waitForTimeout(500);
    const c = await p.locator(".stk").first().boundingBox();
    check("phone pinch resizes", c.width > b.width * 1.3, b.width + " to " + c.width);
    const saved = await p.evaluate(() => Object.values(D.roles.r1.stickers)[0].w);
    check("phone pinch saved", saved > 80, String(saved));
    await ctx.close(); }

  await browser.close(); server.close();
  errors.forEach(e => fails.push("page error: " + e));
  if(fails.length){ console.log("FAILED\n - " + fails.join("\n - ")); process.exit(1); }
  console.log("jobs smoke test: all passed");
})().catch(e => { console.error(e); process.exit(1); });
