import { build } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
import assert from "node:assert/strict";
import { completeWelcome } from "./welcome-fixture.mjs";
import { createEmptyData } from "../src/data/defaults.ts";
import { addDays, dateKey, prettyDate } from "../src/utils/date.ts";
import { validateData } from "../src/services/validation.ts";

const built = await build({ entryPoints: ["src/main.tsx"], bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", loader: { ".css": "empty" }, define: { "import.meta.env": JSON.stringify({ PROD: false, BASE_URL: "./" }) }, jsx: "automatic" });
const errors = [], vc = new VirtualConsole();
vc.on("jsdomError", e => { if (!String(e).includes("navigation")) errors.push(String(e)); });
const key = "upsc-command-center:v1", today = dateKey(), seed = createEmptyData();
seed.settings.setupCompleted = true;
seed.settings.prelimsDate = "";
seed.settings.mainsDate = "";
seed.settings.spacedRepetition = { enabled: false, mode: "preset", days: 7 };
const first = seed.topics[0], second = seed.topics[1], third = seed.topics[2];
const item = (id, topic, dueDate, completedDate = "") => ({ id, subjectId: topic.subjectId, topicId: topic.id, dueDate, completedDate, stage: "Revision 1", notes: "Recall from memory" });
seed.revisions = [
  item("legacy-completed", first, addDays(today, -3), addDays(today, -2)),
  { ...item("legacy-followup", first, addDays(today, 1)), repeatOf: "legacy-completed", repetitionStep: 0 },
  item("due", second, today), item("overdue", third, addDays(today, -1)),
];
const doms = [];
function makeDOM(saved) {
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', { url: "https://example.test/upsc/#/revision", runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: vc });
  doms.push(dom);
  const w = dom.window;
  w.localStorage.setItem(key, typeof saved === "string" ? saved : JSON.stringify(saved));
  w.localStorage.setItem("upsc-guest-profile:v1", JSON.stringify({ name: "Revision learner" }));
  w.structuredClone = structuredClone;
  w.fetch = async () => ({ ok: true, json: async () => ({ url: "", publishableKey: "" }) });
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.scrollTo = () => {};
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.HTMLDialogElement.prototype.showModal = function() { this.setAttribute("open", ""); };
  w.HTMLDialogElement.prototype.close = function() { this.removeAttribute("open"); };
  w.eval(built.outputFiles[0].text);
  return { w, data: () => JSON.parse(w.localStorage.getItem(key)) };
}
let current = makeDOM(seed);
const wait = (ms=35) => new Promise(resolve => setTimeout(resolve,ms));
const $ = selector => current.w.document.querySelector(selector);
const text = () => current.w.document.body.textContent;
async function until(predicate, message) {
  for (let i=0;i<150;i++) { if (predicate()) return; await wait(); }
  assert.ok(predicate(), message);
}
async function ready() {
  await until(() => $("h1")?.textContent === "Revision planner", "Revision page did not render");
  await completeWelcome(current.w);
}
async function click(label, scope=current.w.document) {
  const el = [...scope.querySelectorAll("button")].find(el => el.textContent.trim() === label || el.getAttribute("aria-label") === label);
  assert.ok(el && !el.disabled, "Missing button: "+label); el.click(); await wait();
}
async function tab(label) {
  const el = [...current.w.document.querySelectorAll('[role="tab"]')].find(el => el.textContent.trim().startsWith(label));
  assert.ok(el, "Missing revision tab: "+label); el.click(); await wait();
}
async function setInput(el,value) {
  assert.ok(el && !el.disabled, "Missing or disabled field");
  const w=current.w;
  const proto = el.tagName === "SELECT" ? w.HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,"value").set.call(el,String(value));
  el.dispatchEvent(new w.Event(el.tagName === "SELECT" ? "change" : "input",{bubbles:true})); await wait();
}
const dateInput = () => $('dialog[open] [aria-label="Next review date"]');
const dialog = () => $("dialog.revision-editor[open]");
const row = id => $(`[data-review-id="${id}"]`);
const pending = topicId => current.data().revisions.filter(r => r.topicId === topicId && !r.completedDate);
const chooseRating = async rating => { const field = dialog().querySelector(`input[value="${rating}"]`); assert.ok(field); field.click(); await wait(); };
const chooseTopic = async topic => {
  await setInput(dialog().querySelector('[aria-label="Revision subject"]'),topic.subjectId);
  await setInput(dialog().querySelector('[aria-label="Revision topic"]'),topic.id);
};

try {
  await ready();
  // The user's reported regression: a booked future follow-up is actionable
  // immediately, including when the previous optional repeat switch was off.
  assert.ok($('[aria-label="Next scheduled reviews"] [data-review-id="legacy-followup"]'));
  await click("Complete",row("legacy-followup"));
  assert.match(dialog().textContent,/Complete revision/);
  await chooseRating("forgot");
  assert.equal(dateInput().value,addDays(today,1));
  assert.ok(dialog().querySelector(".rp-footer-date").textContent.includes(prettyDate(addDays(today,1),{day:"numeric",month:"short",year:"numeric"})));
  await setInput(dialog().querySelector('[aria-label="Gaps to repair"]'),"Missed the key rule");
  const before = current.w.localStorage.getItem(key);
  const originalSet = current.w.Storage.prototype.setItem;
  current.w.Storage.prototype.setItem = function(k,v) { if(k===key) throw Error("Storage quota full"); return originalSet.call(this,k,v); };
  await click("Complete & schedule next",dialog());
  assert.equal(current.w.localStorage.getItem(key),before);
  assert.ok(dialog(),"Keep the result form open when storage fails");
  assert.match(dialog().querySelector('[role="alert"]').textContent,/could not save/i);
  current.w.Storage.prototype.setItem = originalSet;
  await click("Complete & schedule next",dialog());
  assert.equal(dialog(),null);
  assert.equal(current.data().revisions.find(r=>r.id==="legacy-followup").completedDate,today);
  assert.equal(current.data().revisions.find(r=>r.id==="legacy-followup").review.rating,"forgot");
  let next = pending(first.id)[0];
  assert.equal(pending(first.id).length,1);
  assert.equal(next.dueDate,addDays(today,1));
  const receipt = $('[data-completed-id="legacy-followup"]');
  assert.match(receipt.textContent,/Next review scheduled/);
  assert.ok($(".rp-today-completed").compareDocumentPosition($(".rp-forecast")) & current.w.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok([...receipt.querySelectorAll("button")].some(b=>b.textContent.trim()==="Complete next"));
  assert.ok(row(next.id).querySelector(".btn.primary"));

  // A reload preserves the newly scheduled item, its date and its completion action.
  current = makeDOM(current.w.localStorage.getItem(key)); await ready();
  assert.ok(row(next.id));
  await tab("All scheduled");
  assert.ok(row(next.id).querySelector(".btn.primary"));
  await click("Reschedule",row(next.id));
  const override = addDays(today,35);
  await setInput(dialog().querySelector('[aria-label="Scheduled review date"]'),override);
  await click("Save schedule",dialog());
  assert.equal(pending(first.id)[0].dueDate,override);
  assert.ok(row(next.id).textContent.includes(prettyDate(override,{day:"numeric",month:"short",year:"numeric"})));
  await click("Complete",row(next.id));
  await chooseRating("recalled");
  assert.match(dialog().textContent,/Same-day reinforcement/);
  await setInput(dateInput(),addDays(today,6));
  await click("Complete & schedule next",dialog());
  next = pending(first.id)[0];
  assert.equal(next.dueDate,addDays(today,6));
  assert.equal(next.cycleStep,0);
  assert.equal(pending(first.id).length,1);
  assert.ok(row(next.id).querySelector(".btn.primary"));

  // Scheduling another date reuses a topic's existing pending booking.
  const fourth = seed.topics[3];
  await click("Schedule revision",$(".page-header"));
  assert.equal(dialog().querySelector('button[type="submit"]').disabled,true);
  await chooseTopic(fourth);
  await setInput(dialog().querySelector('[aria-label="Scheduled review date"]'),addDays(today,2));
  await click("Save schedule",dialog());
  const fourthId = pending(fourth.id)[0].id;
  await click("Schedule revision",$(".page-header"));
  await chooseTopic(fourth);
  assert.match(dialog().textContent,/already has a review/);
  await setInput(dialog().querySelector('[aria-label="Scheduled review date"]'),addDays(today,3));
  await click("Save schedule",dialog());
  assert.equal(pending(fourth.id).length,1);
  assert.equal(pending(fourth.id)[0].id,fourthId);

  const fifth = seed.topics[4];
  await click("Log completed revision",$(".page-header")); await chooseTopic(fifth); await chooseRating("fluent");
  assert.equal(dateInput().value,addDays(today,2));
  await click("Complete & schedule next",dialog());
  assert.equal(pending(fifth.id)[0].dueDate,addDays(today,2));
  await tab("History");
  assert.ok($('[aria-label="Completed today and next reviews"]')===null);
  assert.match($(".rp-history").textContent,/Next review scheduled/);
  assert.ok([...$(".rp-history").querySelectorAll("button")].some(b=>b.textContent.trim()==="Complete next"));

  // The existing personal hierarchy and five-part completion checklist feed
  // the same queue, instead of generating a disconnected daily schedule.
  await tab("Subjects & settings");
  await click("New subject");
  const form = $(".adaptive-new-subject");
  await setInput(form.querySelector("input"),"My revision subject");
  await setInput(form.querySelector('input[placeholder="Title of your revision source"]'),"My revision book");
  const checks = [...form.querySelectorAll(".adaptive-completion input")];
  for(const checkbox of checks.slice(0,4)) { checkbox.click(); await wait(); }
  assert.match(form.textContent,/Running4 of 5 done/);
  await click("Create subject",form);
  const subject = current.data().subjects.find(s=>s.name==="My revision subject");
  assert.ok(subject);
  await setInput($(".adaptive-add-chapter input"),"My chapter");
  await click("Add chapter");
  const chapter = $(".adaptive-chapter");
  await click("Add topics",chapter);
  await setInput(chapter.querySelector(".adaptive-add-topics textarea"),"First concept\nSecond concept");
  chapter.querySelector(".adaptive-add-topics input[type=checkbox]").click(); await wait();
  await click("Save new topics",chapter);
  const topics = current.data().topics.filter(t=>t.subjectId===subject.id && t.parentId);
  assert.equal(topics.length,2);
  assert.equal(current.data().revisions.filter(r=>r.subjectId===subject.id).length,0);
  await click("Start daily plan");
  const review = pending(topics[0].id)[0];
  assert.ok(review);
  assert.equal(review.dueDate,today);
  assert.match(row(review.id).textContent,/My revision book/);
  await click("Complete",row(review.id));
  assert.match(dialog().textContent,/Quick recall.*My revision book|My revision book.*Quick recall/);
  await chooseRating("recalled");
  assert.equal(dateInput().value,addDays(today,2));
  await click("Complete & schedule next",dialog());
  assert.equal(current.data().revisionPlan.subjects.find(s=>s.subjectId===subject.id).status,"running");
  await tab("Subjects & settings");
  const milestone = [...$(".adaptive-subject-form").querySelectorAll(".adaptive-completion input")][4];
  assert.equal(milestone.checked,false);
  milestone.click(); await wait();
  await click("Save subject",$(".adaptive-subject-form"));
  assert.equal(current.data().revisionPlan.subjects.find(s=>s.subjectId===subject.id).status,"completed");
  await tab("Progress");
  assert.match($(".rp-progress").textContent,/Completed subject/);
  validateData(current.data());

  // Import an old adaptive plan with two successful recall days, then log
  // mixed practice and repair all selected topics through the real UI.
  const practiceSeed = createEmptyData();
  practiceSeed.settings.setupCompleted=true;
  practiceSeed.settings.prelimsDate="";
  const a=practiceSeed.topics[0], b=practiceSeed.topics.find(t=>t.subjectId!==a.subjectId&&practiceSeed.subjects.find(s=>s.id===t.subjectId).stage==="Both");
  const started=addDays(today,-9);
  practiceSeed.revisionPlan = {
    startedOn:started,dailyMinutes:60,phase:"Prelims",
    subjects:[a,b].map(t=>({subjectId:t.subjectId,status:"running",book:"Practice book"})),
    topics:[a,b].map(t=>({topicId:t.id,addedOn:started})),
    reviews:[a,b].flatMap(t=>[addDays(today,-5),addDays(today,-3)].map(date=>({topicId:t.id,date,rating:"recalled",interval:10,minutes:12,gap:""}))),
    practice:[{kind:"pyq",date:addDays(today,-1),topicIds:[a.id],minutes:15,gap:""},{kind:"mock",date:addDays(today,-1),topicIds:[a.id],minutes:25,gap:""}],
  };
  current = makeDOM(practiceSeed); await ready();
  assert.match($(".rp-practice-card").textContent,/Mixed/);
  await click("Log practice",$(".rp-practice-card"));
  for(const box of dialog().querySelectorAll('.rp-practice-repairs input')) { box.click(); await wait(); }
  await setInput(dialog().querySelector("textarea"),"Distinguish the concepts");
  await click("Save practice",dialog());
  assert.equal(current.data().revisionPlan.practice.at(-1).kind,"mixed");
  assert.equal(current.data().revisionPlan.practice.at(-1).repairTopicIds.length,2);
  assert.equal(pending(a.id)[0].dueDate,addDays(today,1));
  assert.equal(pending(b.id)[0].dueDate,addDays(today,1));
  assert.equal(pending(a.id)[0].repair,"Distinguish the concepts");
  assert.equal(current.data().revisionPlan.reviews.length,0);
  validateData(current.data());
  assert.deepEqual(errors,[]);
  console.log("Revision UI passed: legacy follow-up completion, atomic failure/retry, reload, future and early completion, date overrides, deduplicated booking, personal hierarchy, subject milestones, mixed practice and repair schedule.");
} finally { for(const dom of doms) dom.window.close(); }
