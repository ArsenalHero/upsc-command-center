import { completeWelcome } from "./welcome-fixture.mjs";
import { build } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
import assert from "node:assert/strict";
const built = await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "es2022",
  loader: { ".css": "empty" },
  define: { "import.meta.env": JSON.stringify({ PROD: false }) },
  jsx: "automatic",
});
const consoleMessages = [];
const console = new VirtualConsole();
console.on("jsdomError", (e) => {
  if (!String(e).includes("navigation")) consoleMessages.push(String(e));
});
const dom = new JSDOM(
  '<!doctype html><html><body><div id="root"></div></body></html>',
  {
    url: "https://example.test/upsc/#/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole: console,
  },
);
const w = dom.window;
w.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});
w.scrollTo = () => {};
w.structuredClone = globalThis.structuredClone;
w.fetch = async () => ({ ok: true, json: async () => ({ url: "", publishableKey: "" }) });
w.ResizeObserver = class {
  constructor(fn) {
    this.fn = fn;
  }
  observe(el) {
    this.fn([{ target: el, contentRect: { width: 640, height: 260 } }]);
  }
  unobserve() {}
  disconnect() {}
};
w.HTMLElement.prototype.getBoundingClientRect = function () {
  return {
    x: 0,
    y: 0,
    width: 640,
    height: 260,
    top: 0,
    left: 0,
    right: 640,
    bottom: 260,
    toJSON() {
      return this;
    },
  };
};
w.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
w.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
w.eval(built.outputFiles[0].text);
const wait = () => new Promise((r) => setTimeout(r, 80));
const until = async (predicate, message) => {
  for (let n = 0; n < 100; n++) {
    if (predicate()) return;
    await wait();
  }
  assert.ok(predicate(), message);
};
const text = () => w.document.body.textContent;
const clickText = (value) => {
  const el = [...w.document.querySelectorAll("button")].find(
    (e) => e.textContent.trim() === value,
  );
  assert.ok(
    el,
    `Missing button: ${value}; current page: ${w.document.querySelector("h1")?.textContent}; text: ${text().slice(-1400)}`,
  );
  el.click();
};
await until(() => w.document.querySelector("h1")?.textContent === "Welcome back.", "Login page did not open");
assert.match(text(), /Accounts are being set up/);
assert.equal(w.document.querySelector('button[type="submit"]').closest("fieldset").disabled, true);
w.location.hash = "/signup";
await until(() => w.document.querySelector("h1")?.textContent === "Start your journey.", "Signup page did not open");
assert.ok(w.document.querySelector('input[autocomplete="new-password"]'));
w.location.hash = "/forgot-password";
await until(() => w.document.querySelector("h1")?.textContent === "Forgot your password?", "Password recovery page did not open");
clickText("Continue as guest");
await completeWelcome(w, "UI learner");
await wait();
assert.match(text(), /No study data yet/);
assert.equal(
  JSON.parse(w.localStorage.getItem("upsc-command-center:v1")).settings
    .setupCompleted,
  true,
);
clickText("Explore with demo data");
await wait();
assert.match(text(), /Demo mode/);
assert.equal(w.document.querySelector(".analytics-toggle").getAttribute("aria-expanded"), "false");
w.document.querySelector(".analytics-toggle").click();
await wait();
await until(() => /Your next focus/i.test(text()), "Deferred dashboard insights");
assert.match(text(), /Your next focus/i);
const saved = w.localStorage.getItem("upsc-command-center:v1");
assert.ok(JSON.parse(saved).sessions.length > 400);
const routes = [
  "daily-study",
  "lectures",
  "syllabus",
  "prelims",
  "mains",
  "optional",
  "csat",
  "current-affairs",
  "answer-writing",
  "essay",
  "mcq-analysis",
  "pyqs",
  "tests",
  "revision",
  "weak-areas",
  "goals",
  "reports",
  "resources",
  "settings",
];
const headings = [
  "Daily study",
  "Lectures",
  "Syllabus tracker",
  "Prelims preparation",
  "Mains preparation",
  "Sociology preparation",
  "CSAT preparation",
  "Current affairs",
  "Answer writing",
  "Essay practice",
  "MCQ analysis",
  "PYQ question bank",
  "Test series",
  "Revision planner",
  "Weak areas & knowledge health",
  "Goals & progress",
  "Preparation reports",
  "Resources & custom categories",
  "Preparation settings",
];
const navigate = async (route, title) => {
  w.location.hash = "/" + route;
  await until(
    () => w.document.querySelector("h1")?.textContent === title,
    `Route ${route} did not render; got ${w.document.querySelector("h1")?.textContent}`,
  );
};
for (let i = 0; i < routes.length; i++) {
  await navigate(routes[i], headings[i]);
  assert.doesNotMatch(text(), /We couldn't open this view/, routes[i]);
}
const changeField = async (el, value) => {
  assert.ok(el, "Missing control");
  const proto = el.tagName === "SELECT" ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new w.Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  await wait();
};
// Search offers working shortcuts, page aliases and keyboard navigation.
const openSearch = async () => {
  w.document.querySelector('[aria-label="Search your preparation"]').click();
  await wait();
  assert.ok(w.document.querySelector('[aria-label="Universal search"]'));
};
await openSearch();
const searchInput = w.document.querySelector('[aria-label="Universal search"]');
searchInput.focus();
searchInput.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
assert.match(w.document.activeElement.textContent, /Log study session/);
w.document.activeElement.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
assert.match(w.document.activeElement.textContent, /Full CSE papers/);
w.document.activeElement.click();
await until(() => w.document.querySelector('[aria-label="PYQ sections"] [aria-selected="true"]')?.textContent === "Full papers", "Search shortcut did not open full papers");
assert.match(w.location.hash, /section=papers/);
await openSearch();
await changeField(w.document.querySelector('[aria-label="Universal search"]'), "reports");
w.document.querySelector('[aria-label="Universal search"]').dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
await until(() => w.document.querySelector("h1")?.textContent === "Preparation reports", "Search Enter did not navigate");
await openSearch();
await changeField(w.document.querySelector('[aria-label="Universal search"]'), "log study");
w.document.querySelector('[aria-label="Universal search"]').dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
await wait();
assert.match(text(), /Add Study Session/);
clickText("Cancel");
await wait();
assert.equal(w.document.querySelectorAll("dialog").length, 0, "Unchanged forms should close immediately");
await openSearch();
await changeField(w.document.querySelector('[aria-label="Universal search"]'), "zzzz_no_result_123");
assert.match(text(), /No matches yet/);
clickText("Show shortcuts");
await wait();
assert.equal(w.document.querySelector('[aria-label="Universal search"]').value, "");
w.document.querySelector("dialog").dispatchEvent(new w.Event("cancel", { cancelable: true }));
await wait();
await navigate("", "Your preparation");
w.document.querySelector('[aria-label="Everyday study shortcuts"] a[href*="section=papers"]').click();
await until(() => w.document.querySelector('[aria-label="PYQ sections"] [aria-selected="true"]')?.textContent === "Full papers", "Dashboard shortcut did not open papers");
clickText("Browse");
await wait();
assert.doesNotMatch(w.location.hash, /section=papers/);
// Closing optional filters keeps their selections active and visible in the count.
await navigate("pyqs", "PYQ question bank");
await until(() => w.document.querySelector(".prelims-advanced-filters"), "Browse filters did not render after changing sections");
const advanced = w.document.querySelector(".prelims-advanced-filters");
assert.equal(advanced.open, false);
advanced.querySelector("summary").click();
assert.equal(advanced.open, true);
await changeField(w.document.querySelector('[aria-label="PYQ status"]'), "unattempted");
await changeField(w.document.querySelector('[aria-label="PYQ year"]'), "2020");
const filteredCount = w.document.querySelector(".section-heading h2").textContent;
assert.notEqual(filteredCount, "0 questions");
advanced.querySelector("summary").click();
assert.equal(advanced.open, false);
assert.equal(w.document.querySelector('[aria-label="PYQ status"]').value, "unattempted");
assert.equal(w.document.querySelector(".section-heading h2").textContent, filteredCount);
assert.match(advanced.querySelector("summary").textContent, /1 applied/);
w.document.querySelector('[aria-label="Remove year filter"]').click();
await wait();
assert.equal(w.document.querySelector('[aria-label="PYQ year"]').value, "");
assert.equal(w.document.querySelector('[aria-label="PYQ status"]').value, "unattempted");
clickText("Clear filters");
await wait();
assert.equal(w.document.querySelector('[aria-label="PYQ status"]').value, "");
assert.equal(w.document.querySelector('[aria-label="Applied question filters"]'), null);
await changeField(w.document.querySelector('[aria-label="Search PYQs"]'), "zzzz_no_question_123");
assert.match(text(), /No questions match these filters/);
clickText("Show all questions in this collection");
await wait();
assert.equal(w.document.querySelector('[aria-label="Search PYQs"]').value, "");
assert.notEqual(w.document.querySelector(".section-heading h2").textContent, "0 questions");
// Due and overdue reviews are actionable together; selecting a day switches views.
await navigate("revision", "Revision planner");
const now = new w.Date(), today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
const revisionBefore = JSON.parse(w.localStorage.getItem("upsc-command-center:v1")).revisions;
const ready = revisionBefore.filter(r => !r.completedDate && r.dueDate <= today);
assert.ok(ready.length > 0);
assert.equal(w.document.querySelectorAll(".rp-queue .rp-review").length, ready.length);
const firstRevision = ready.slice().sort((a,b) => a.dueDate.localeCompare(b.dueDate))[0];
w.document.querySelector(`[data-review-id="${firstRevision.id}"] .btn.primary`).click();
await wait();
w.document.querySelector('dialog.revision-editor input[value="recalled"]').click();
await wait();
w.document.querySelector('dialog.revision-editor button[type="submit"]').click();
await wait();
assert.equal(w.document.querySelectorAll(".rp-queue .rp-review").length, ready.length - 1);
assert.equal(JSON.parse(w.localStorage.getItem("upsc-command-center:v1")).revisions.find(r => r.id === firstRevision.id).completedDate, today);
[...w.document.querySelectorAll('.rp-tabs [role="tab"]')].find(b => b.textContent.startsWith("All scheduled")).click();
await wait();
w.document.querySelector(".rp-calendar-cell.rp-today").click();
await wait();
assert.equal(w.document.querySelector(".rp-calendar-cell.rp-today").getAttribute("aria-pressed"), "true");
const reminderSettings = w.document.querySelector(".rp-method");
assert.equal(reminderSettings.open, false);
reminderSettings.querySelector("summary").click();
assert.equal(reminderSettings.open, true);
// Syllabus status controls still save after the responsive row restructuring.
await navigate("syllabus", "Syllabus tracker");
const topicStatus = w.document.querySelector(".syllabus-row .status-select");
const topicName = topicStatus.getAttribute("aria-label").replace("Status of ", "");
const nextStatus = [...topicStatus.options].find(o => o.value !== topicStatus.value).value;
await changeField(topicStatus, nextStatus);
assert.equal(JSON.parse(w.localStorage.getItem("upsc-command-center:v1")).topics.find(t => t.name === topicName).status, nextStatus);
// Appearance saves immediately; preparation targets keep their explicit Save action.
await navigate("settings", "Preparation settings");
const dailyTarget = w.document.querySelector('[aria-label="Daily study hours"]');
assert.equal(w.document.getElementById(dailyTarget.getAttribute("aria-describedby")).textContent, "hours");
assert.equal(w.document.querySelector('.settings-header-actions button').disabled, true);
const oldDailyTarget = dailyTarget.value;
await changeField(dailyTarget, String(Number(oldDailyTarget) + 1));
assert.match(w.document.querySelector('.settings-change-status').textContent, /Unsaved changes/);
w.document.querySelector('.subject-settings button').click();
await wait();
const priority = w.document.querySelector('dialog [name="priority"]');
await changeField(priority, String(Number(priority.value) === 5 ? 4 : 5));
clickText("Save changes");
await wait();
assert.equal(w.document.querySelector('[aria-label="Daily study hours"]').value, String(Number(oldDailyTarget) + 1), "Subject edits must not erase unsaved targets");
clickText("Save settings");
await wait();
assert.equal(JSON.parse(w.localStorage.getItem("upsc-command-center:v1")).settings.dailyHours, Number(oldDailyTarget) + 1);
assert.equal(w.document.querySelector('.settings-header-actions button').disabled, true);
await changeField(w.document.querySelector('[aria-label="Daily study hours"]'), oldDailyTarget);
clickText("Save settings");
await wait();
w.document.querySelector('.theme-options input[value="dark"]').click();
await wait();
clickText("Save settings");
await wait();
assert.equal(w.document.documentElement.dataset.theme, "dark");
assert.equal(JSON.parse(w.localStorage.getItem("upsc-command-center:v1")).settings.theme, "dark");
w.document.querySelector('.theme-options input[value="light"]').click();
await wait();
clickText("Save settings");
await wait();
assert.equal(w.document.documentElement.dataset.theme, "light");
// Reports render each period, including rolling quarterly comparisons.
await navigate("reports", "Preparation reports");
for (const period of ["Daily", "Weekly", "Monthly", "Quarterly", "Yearly"]) {
  clickText(period);
  await wait();
  assert.doesNotMatch(text(), /We couldn't open this view/);
}
// Data entered in the actual UI persists through the same repository as imported/demo records.
await navigate("daily-study", "Daily study");
clickText("Add study session");
await wait();
assert.match(text(), /Add Study Session/);
clickText("60m");
await wait();
clickText("Save session");
await wait();
assert.equal(
  JSON.parse(w.localStorage.getItem("upsc-command-center:v1")).sessions.length,
  JSON.parse(saved).sessions.length + 1,
);
// Quick logging and optional details must persist through the real editor.
const latestData = () => JSON.parse(w.localStorage.getItem("upsc-command-center:v1"));
const input = name => w.document.querySelector(`dialog [name="${name}"]`);
const setInput = async (name, value) => {
  const el = input(name); assert.ok(el, `Missing field: ${name}`);
  const proto = el.tagName === "SELECT" ? w.HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, String(value));
  el.dispatchEvent(new w.Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); await wait();
};
const openSection = async id => { const b = w.document.querySelector(`[aria-controls="${id}"]`); if (b.getAttribute("aria-expanded") !== "true") { b.click(); await wait(); } };
let quick = latestData().sessions.at(-1);
assert.equal(quick.actualMinutes, 60); assert.equal(quick.plannedMinutes, 0);
assert.equal(quick.stage, latestData().subjects.find(s => s.id === quick.subjectId).stage);
assert.equal(quick.paper, latestData().subjects.find(s => s.id === quick.subjectId).paper);
clickText("Add study session"); await wait();
assert.equal(input("actualMinutes").value, "");
assert.equal(w.document.querySelectorAll(".study-extra-content:not([hidden])").length, 0);
assert.equal(input("subjectId").value, quick.subjectId);
clickText("Yesterday"); await wait(); const chosenDate = input("date").value;
w.document.querySelector(".study-recent-chip").click(); await wait();
assert.equal(input("date").value, chosenDate); assert.equal(input("actualMinutes").value, "");
clickText("PYQ practice"); await wait();
assert.equal(w.document.querySelector('[aria-controls="study-results"]').getAttribute("aria-expanded"), "true");
await setInput("questionsAttempted", 10); await setInput("correct", 7);
assert.match(w.document.querySelector(".study-result-summary").textContent, /3 incorrect.*70% accuracy/);
assert.equal(input("pyqs").value, "10");
await openSection("study-planning"); clickText("+3 days"); await wait();
assert.equal(w.document.querySelector('dialog button[type="submit"]').disabled, true);
await setInput("topicId", [...input("topicId").options].find(o => o.value).value);
assert.equal(w.document.querySelector('dialog button[type="submit"]').disabled, false);
const reminderDate = input("nextRevisionDate").value;
clickText("25m"); await wait(); clickText("Save session"); await wait();
const pyq = latestData().sessions.at(-1);
assert.equal(pyq.actualMinutes, 25); assert.equal(pyq.questionsAttempted, 10);
assert.equal(pyq.correct, 7); assert.equal(pyq.incorrect, 3); assert.equal(pyq.pyqs, 10);
assert.equal(latestData().mcqs.find(m => m.studySessionId === pyq.id).attempted, 10);
assert.ok(latestData().revisions.some(r => r.topicId === (pyq.subtopicId || pyq.topicId) && !r.completedDate && r.dueDate === reminderDate));
clickText("Add study session"); await wait(); w.document.querySelector(".study-recent-chip").click(); await wait();
assert.equal(input("actualMinutes").value, ""); assert.equal(input("questionsAttempted").value, "0"); assert.equal(input("correct").value, "0"); assert.equal(input("pyqs").value, "0");
const secondSubject = [...input("subjectId").options].find(o => o.value && o.value !== quick.subjectId);
await setInput("subjectId", secondSubject.value); assert.equal(input("topicId").value, ""); assert.equal(input("resourceId").value, "");
assert.equal(input("paper").value, latestData().subjects.find(s => s.id === secondSubject.value).paper);
w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
await wait();
assert.equal(w.document.querySelector('[aria-label="Universal search"]'), null, "Search must not replace an open entry");
clickText("Cancel"); await wait();
assert.match(text(), /Discard unsaved changes/);
clickText("Keep editing"); await wait();
assert.equal(input("subjectId").value, secondSubject.value);
w.document.querySelector("dialog").dispatchEvent(new w.Event("cancel", { cancelable: true }));
await wait();
assert.match(text(), /Discard unsaved changes/);
const recordsBeforeDiscard = latestData().sessions.length;
clickText("Discard changes"); await wait();
assert.equal(w.document.querySelectorAll("dialog").length, 0);
assert.equal(latestData().sessions.length, recordsBeforeDiscard);
w.document.querySelector(".timeline-row").click(); await wait(); await openSection("study-planning");
await setInput("startTime", "23:30"); await setInput("endTime", "00:15"); assert.equal(input("actualMinutes").value, "45");
clickText("90m"); await wait(); assert.equal(input("startTime").value, ""); assert.equal(input("endTime").value, "");
await openSection("study-reflection"); await setInput("focus", 8); await setInput("notes", "Revise this with a short recall test.");
const countBeforeEdit = latestData().sessions.length;
clickText("Save changes"); await wait(); assert.equal(latestData().sessions.length, countBeforeEdit);
w.document.querySelector(".timeline-row").click(); await wait(); assert.equal(input("focus").value, "8"); assert.equal(input("notes").value, "Revise this with a short recall test.");
clickText("Save changes"); await wait();

// A refresh-equivalent second DOM starts with saved data, not onboarding.
const restored = new JSDOM(
  '<!doctype html><html><body><div id="root"></div></body></html>',
  {
    url: "https://example.test/upsc/#/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole: console,
  },
);
const rw = restored.window;
rw.localStorage.setItem("upsc-guest-profile:v1", w.localStorage.getItem("upsc-guest-profile:v1"));
rw.localStorage.setItem(
  "upsc-command-center:v1",
  w.localStorage.getItem("upsc-command-center:v1"),
);
rw.matchMedia = w.matchMedia;
rw.scrollTo = () => {};
rw.structuredClone = globalThis.structuredClone;
rw.fetch = w.fetch;
rw.ResizeObserver = w.ResizeObserver;
rw.HTMLElement.prototype.getBoundingClientRect =
  w.HTMLElement.prototype.getBoundingClientRect;
rw.HTMLDialogElement.prototype.showModal =
  w.HTMLDialogElement.prototype.showModal;
rw.eval(built.outputFiles[0].text);
await until(
  () =>
    rw.document.querySelector("h1")?.textContent ===
    "Your preparation",
  "Restored dashboard did not finish rendering",
);
assert.doesNotMatch(
  rw.document.body.textContent,
  /Set up your preparation workspace/,
);
await completeWelcome(rw);
assert.match(rw.document.body.textContent, /Demo mode/);
assert.equal(consoleMessages.length, 0, consoleMessages.join("\n"));
globalThis.console.log(
  "Rendered UI checks passed: 20 routes, search shortcuts and keyboard navigation, direct paper links, visible/resettable filters, due review queue, saved settings and protected targets, unsaved-form protection, study logging, all report periods and refresh restoration. Responsive geometry and browser screenshots are not simulated by this test.",
);
dom.window.close();
restored.window.close();
