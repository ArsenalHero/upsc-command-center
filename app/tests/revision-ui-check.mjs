import { build } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
import assert from "node:assert/strict";
import { createEmptyData } from "../src/data/defaults.ts";
import { addDays, dateKey, prettyDate } from "../src/utils/date.ts";
import { validateData } from "../src/services/validation.ts";

const built = await build({ entryPoints: ["src/main.tsx"], bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", loader: { ".css": "empty" }, define: { "import.meta.env": JSON.stringify({ PROD: false, BASE_URL: "./" }) }, jsx: "automatic" });
const messages = [], vc = new VirtualConsole();
vc.on("jsdomError", e => { if (!String(e).includes("navigation")) messages.push(String(e)); });
const key = "upsc-command-center:v1", today = dateKey(), seed = createEmptyData();
seed.settings.setupCompleted = true;
delete seed.settings.spacedRepetition;
seed.revisions = seed.topics.slice(0,3).map((t,i) => ({ id: `review-${i+1}`, topicId: t.id, subjectId: t.subjectId, dueDate: today, completedDate: "", stage: "Revision 1", notes: "Recall from memory" }));
function makeDOM(saved) {
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', { url: "https://example.test/upsc/#/revision", runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.localStorage.setItem(key, saved || JSON.stringify(seed));
  w.structuredClone = structuredClone;
  w.fetch = async () => ({ ok: true, json: async () => ({ url: "", publishableKey: "" }) });
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.scrollTo = () => {};
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.HTMLDialogElement.prototype.showModal = function() { this.setAttribute("open", ""); };
  w.HTMLDialogElement.prototype.close = function() { this.removeAttribute("open"); };
  w.eval(built.outputFiles[0].text);
  return { dom, w, data: () => JSON.parse(w.localStorage.getItem(key)) };
}
let current = makeDOM(); const doms = [current.dom];
const wait = (ms=30) => new Promise(resolve => setTimeout(resolve,ms));
const text = () => current.w.document.body.textContent;
async function ready() {
  for(let i=0;i<150;i++) { if(current.w.document.querySelector("h1")?.textContent === "Revision planner") return; await wait(); }
  assert.fail("Revision page failed to load: "+text().slice(-1000));
}
async function click(label, scope=current.w.document) {
  const el = [...scope.querySelectorAll("button")].find(el => el.textContent.trim() === label || el.getAttribute("aria-label") === label);
  assert.ok(el && !el.disabled,"Missing button: "+label); el.click(); await wait();
}
async function radio(enabled) {
  const el = current.w.document.querySelector(`[aria-label="Spaced repetition ${enabled ? "on" : "off"}"]`);
  assert.ok(el); el.click(); await wait();
}
async function custom() {
  current.w.document.querySelector('[aria-label="Custom repetition interval"]').click(); await wait();
}
async function setInput(el,value) {
  assert.ok(el && !el.disabled); const w=current.w;
  const prototype = el.tagName === "SELECT" ? w.HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype,"value").set.call(el,value);
  el.dispatchEvent(new w.Event(el.tagName === "SELECT" ? "change" : "input",{bubbles:true})); await wait();
}
const interval = () => current.w.document.querySelector('[aria-label="Repetition interval in days"]');
const agenda = () => current.w.document.querySelector(".revision-agenda");
try {
  await ready();
  assert.equal(current.w.document.querySelector('[aria-label="Spaced repetition off"]').checked,true);
  assert.equal(interval().disabled,true);
  await radio(true); assert.equal(interval().disabled,true);
  await custom(); await setInput(interval(),"0");
  assert.equal(current.w.document.querySelector('.spaced-repetition button[type="submit"]').disabled,true);
  assert.equal(current.data().settings.spacedRepetition,undefined);
  await setInput(interval(),"7"); await click("Save settings");
  assert.deepEqual(current.data().settings.spacedRepetition,{enabled:true,mode:"custom",days:7});
  assert.match(text(),/Saved interval: 7 days/);

  const originalSet = current.w.Storage.prototype.setItem;
  current.w.Storage.prototype.setItem = function(k,v) { if(k===key) throw Error("Storage quota full"); return originalSet.call(this,k,v); };
  await click("Complete",agenda());
  assert.equal(current.data().revisions[0].completedDate,""); assert.equal(current.data().revisions.length,3);
  current.w.Storage.prototype.setItem = originalSet;
  await click("Complete",agenda());
  let repeated = current.data().revisions.find(r => r.repeatOf === "review-1");
  assert.ok(repeated); assert.equal(repeated.dueDate,addDays(today,7));
  assert.equal(current.data().revisions[0].completedDate,today); assert.equal(current.data().revisions.length,4);
  assert.match(text(),/Next revision:/);

  current = makeDOM(current.w.localStorage.getItem(key)); doms.push(current.dom); await ready();
  assert.equal(current.w.document.querySelector('[aria-label="Custom repetition interval"]').checked,true);
  assert.equal(interval().value,"7"); assert.equal(current.data().revisions.length,4);
  const calendarDay = [...current.w.document.querySelectorAll(".calendar-day")].find(el => el.getAttribute("aria-label").startsWith(prettyDate(addDays(today,7),{day:"numeric",month:"long"})+","));
  assert.ok(calendarDay); calendarDay.click(); await wait();
  assert.match(agenda().textContent,/Spaced repetition/);
  assert.match(agenda().textContent,new RegExp(seed.topics[0].name));
  await radio(false); await click("Save settings");
  assert.equal(current.data().revisions.length,4);
  await click("Complete",agenda());
  assert.equal(current.data().revisions.length,4);
  assert.equal(current.data().revisions.find(r=>r.id===repeated.id).completedDate,today);

  await custom(); await setInput(interval(),"3"); await click("Save settings"); await click("Today");
  await click("Complete",agenda());
  repeated = current.data().revisions.find(r => r.repeatOf === "review-2");
  assert.equal(repeated.dueDate,addDays(today,3)); assert.equal(current.data().revisions.length,5);
  await click("Reschedule",agenda());
  const dateLabel = [...current.w.document.querySelectorAll("dialog[open] label")].find(el=>el.querySelector("span")?.textContent==="Completed date (leave empty if pending)");
  await setInput(dateLabel.querySelector("input"),today); await click("Save changes");
  assert.equal(current.data().revisions.find(r => r.repeatOf === "review-3").dueDate,addDays(today,3));
  assert.equal(current.data().revisions.length,6);
  const completedRow = [...current.w.document.querySelectorAll(".record-table tbody tr")].find(el=>el.textContent.includes(seed.topics[0].name));
  assert.ok(completedRow); await click("Edit Revision",completedRow); await click("Save changes");
  assert.equal(current.data().revisions.length,6);
  await radio(true); await click("Save settings");
  assert.equal(current.data().settings.spacedRepetition.mode,"preset"); assert.equal(interval().disabled,true);
  await click("Schedule revision");
  let dialog = current.w.document.querySelector('dialog[open]');
  const subject = [...dialog.querySelectorAll('label')].find(el=>el.querySelector('span')?.textContent.startsWith('Subject') && el.querySelector('select'));
  await setInput(subject.querySelector('select'),seed.topics[3].subjectId);
  const topic = [...dialog.querySelectorAll('label')].find(el=>el.querySelector('span')?.textContent.startsWith('Topic') && el.querySelector('select'));
  await setInput(topic.querySelector('select'),seed.topics[3].id); await click("Save record");
  const created = current.data().revisions.find(r=>r.topicId===seed.topics[3].id);
  await click("Today"); await click("Complete",agenda());
  assert.equal(current.data().revisions.find(r=>r.repeatOf===created.id).dueDate,addDays(today,1));
  current = makeDOM(current.w.localStorage.getItem(key)); doms.push(current.dom); await ready();
  assert.equal(current.w.document.querySelector('[aria-label="Spaced repetition on"]').checked,true);
  assert.match(text(),/Saved preset: days 1, 7, 14, 30 and 90/);
  const planner = () => current.w.document.querySelector(".adaptive-revision");
  const inPlanner = selector => planner().querySelector(selector);
  const bookInput = () => inPlanner(".adaptive-subject-form input:not([type=checkbox])");
  const chooseTopic = async name => {
    const label = [...planner().querySelectorAll(".adaptive-topic-checklist label")].find(el => el.textContent.trim().startsWith(name));
    assert.ok(label, "Missing topic: "+name);
    label.querySelector("input").click(); await wait();
  };
  assert.ok(!inPlanner(".adaptive-week"));
  await click("Set up daily plan", planner());
  assert.equal(inPlanner(".adaptive-preferences button").disabled, true);
  const running = seed.topics[0];
  const completed = seed.topics.find(t => t.subjectId !== running.subjectId && seed.subjects.find(s => s.id === t.subjectId)?.stage === "Both");
  assert.ok(completed);
  await setInput(inPlanner(".adaptive-subject-select select"), running.subjectId);
  await setInput(bookInput(), "My running subject book");
  await click("Add subject to plan", planner()); await chooseTopic(running.name);
  await click("Save topics", planner());
  await setInput(inPlanner(".adaptive-subject-select select"), completed.subjectId);
  assert.equal(bookInput().value, "");
  await setInput(inPlanner(".adaptive-subject-form select"), "completed");
  await setInput(bookInput(), "My completed subject notes");
  assert.equal(inPlanner(".adaptive-subject-form button").textContent, "Add subject to plan");
  assert.equal(inPlanner(".adaptive-subject-form button").disabled, false);
  await click("Add subject to plan", planner()); await chooseTopic(completed.name);
  await click("Save topics", planner());
  assert.equal(current.data().revisionPlan.startedOn, "");
  await click("Start daily plan", planner());
  assert.equal(current.data().revisionPlan.startedOn, today);
  assert.match(planner().textContent, /Running subject.*My running subject book/);
  assert.match(planner().textContent, /Completed subject.*My completed subject notes/);
  assert.match(planner().textContent, /PYQ practice/);
  assert.match(inPlanner('a[href*="revision="]').getAttribute("href"), /\/pyqs\?revision=/);
  assert.equal(planner().querySelectorAll(".adaptive-week button").length, 7);
  await click("Start recall for "+running.name, planner());
  inPlanner('input[value="forgot"]').click(); await wait();
  await setInput(inPlanner(".adaptive-session-form input:not([type=radio])"), "Review the definition");
  current.w.Storage.prototype.setItem = function(k,v) { if(k===key) throw Error("Storage quota full"); return originalSet.call(this,k,v); };
  await click("Save recall", planner());
  assert.equal(current.data().revisionPlan.reviews.length, 0);
  current.w.Storage.prototype.setItem = originalSet;
  await click("Save recall", planner());
  assert.equal(current.data().revisionPlan.reviews[0].interval, 1);
  await click("Log practice", planner());
  await setInput(inPlanner(".adaptive-session-form select"), running.id);
  await setInput(inPlanner(".adaptive-session-form input"), "Retest a guessed question");
  await click("Save practice", planner());
  assert.equal(current.data().revisionPlan.practice[0].repairTopicId, running.id);
  current = makeDOM(current.w.localStorage.getItem(key)); doms.push(current.dom); await ready();
  const nextDay = inPlanner(".adaptive-week button:nth-child(2)");
  assert.ok(nextDay); nextDay.click(); await wait();
  assert.match(planner().textContent, /Practice follow-up/);
  assert.match(planner().textContent, /Retest a guessed question/);
  await click("Activity", planner());
  assert.match(planner().textContent, /Forgot.*next recall set/);
  assert.match(planner().textContent, /Retest a guessed question/);
  current = makeDOM(); doms.push(current.dom); await ready();
  await click("Set up daily plan", planner());
  await click("New subject", planner());
  const field = (title, selector = "input") => [...planner().querySelectorAll("label")]
    .find(label => label.textContent.trim().startsWith(title))?.querySelector(selector);
  await setInput(field("Subject name"), "My polity revision");
  await setInput(field("Book or notes"), "Personal reference");
  await click("Create subject", planner());
  await setInput(field("Chapter name"), "Parliamentary procedure");
  await click("Add chapter", planner());
  const chapter = inPlanner(".adaptive-chapter");
  assert.equal(chapter.open, true);
  await click("Add topics", chapter);
  await setInput(field("Topic names", "textarea"), "Motions\nQuestions");
  await click("Save new topics", chapter);
  assert.match(chapter.textContent, /0 of 2 topics ready/);
  assert.equal(inPlanner(".adaptive-preferences button").disabled, true);
  const [chapterSettings, motionsSettings] = chapter.querySelectorAll(".adaptive-topic-source");
  chapterSettings.querySelector("summary").click(); await wait();
  await setInput(field("Chapter book"), "Procedure handbook");
  await setInput(field("Pages or section"), "pp. 15–20");
  await click("Save chapter details", chapterSettings);
  motionsSettings.querySelector("summary").click(); await wait();
  await setInput(motionsSettings.querySelector("textarea"), "Which motion needs notice?");
  motionsSettings.querySelector('input[type="checkbox"]').click(); await wait();
  await click("Save topic details", motionsSettings);
  assert.match(chapter.textContent, /1 of 2 topics ready/);
  await click("Start daily plan", planner());
  const recall = planner().querySelector(".adaptive-session:not(.adaptive-practice)");
  assert.match(recall.textContent, /Motions.*My polity revision · Parliamentary procedure.*Procedure handbook · pp. 15–20/);
  await click("Start recall for Motions", planner());
  assert.match(recall.textContent, /Which motion needs notice/);
  validateData(current.data()); assert.deepEqual(messages,[]);
  console.log("Revision UI passed: manual and adaptive scheduling, recall and practice saves, reload, personal subjects, chapters, batch topic entry, inherited references, readiness and recall questions.");
} finally { for(const dom of doms) dom.window.close(); }
