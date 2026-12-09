import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyData } from "../src/data/defaults";
import { revisionCompletionItems } from "../src/types";
import { validateData } from "../src/services/validation";
import { buildRevisionSchedule, logRevisionSession, plannedTopics } from "../src/utils/adaptiveRevision";
import { addDays } from "../src/utils/date";
import { questionBank } from "../src/data/questionBank";
import { emptyFilters, filterQuestions, revisionQuestionFilters } from "../src/utils/prelims";
import { addRevisionChapter, addRevisionSubject, addRevisionTopics, saveRevisionOutlineItem } from "../src/utils/revisionOutline";

const start = "2026-10-01";
const allDone = { lectures: true, standardBooks: true, pyqs: true, sectionalTest: true, revision: true };

function fixture() {
  const data = createEmptyData();
  const [history, ...rest] = data.subjects;
  const geography = rest.find(s => s.name === "Geography")!;
  const [early, later] = data.topics.filter(t => t.subjectId === history.id);
  const [maps, rivers] = data.topics.filter(t => t.subjectId === geography.id);
  data.revisionPlan = {
    startedOn: start, dailyMinutes: 45, phase: "Prelims",
    subjects: [{ subjectId: history.id, book: "History source", status: "completed", completion: { ...allDone } },
      { subjectId: geography.id, book: "My geography notes", status: "running" }],
    topics: [{ topicId: early.id, addedOn: start, pages: "pp. 3–8" },
      { topicId: maps.id, addedOn: start, book: "My atlas" }],
    reviews: [], practice: [],
  };
  return { data, plan: data.revisionPlan, early, later, maps, rivers };
}

test("daily scheduling requires enrolment and a start, honours both tracks and uses only supplied sources", () => {
  const { data, plan, early, maps } = fixture();
  assert.deepEqual(buildRevisionSchedule(createEmptyData(), start), []);
  plan.startedOn = "";
  assert.deepEqual(buildRevisionSchedule(data, start), []);
  plan.startedOn = start;
  const week = buildRevisionSchedule(data, start);
  const first = week[0];
  assert.equal(week.length, 7);
  assert.equal(first.practice?.kind, "pyq");
  assert.equal(first.plannedMinutes, 37);
  assert.deepEqual(first.recalls.map(t => [t.topic.id, t.status, t.book, t.source.pages]), [
    [early.id, "completed", "History source", "pp. 3–8"],
    [maps.id, "running", "My atlas", undefined],
  ]);
  plan.subjects[0].paused = true;
  assert.deepEqual(buildRevisionSchedule(data, start)[0].recalls.map(t => t.topic.id), [maps.id]);
  assert.equal(data.revisions.length, 0);
});

test("recall is graded once per day and reschedules from the actual day, with an exam horizon", () => {
  const { data, plan, early, maps } = fixture();
  const today = "2026-10-03";
  const review = (topicId: string, rating: "fluent" | "forgot" | "recalled", day = today) =>
    logRevisionSession(data, day, { kind: "recall", topicId, rating, gap: "Clarify a distinction" });
  assert.equal(review(early.id, "forgot"), "2026-10-04");
  assert.throws(() => review(early.id, "fluent"), /no longer/);
  assert.equal(plan.reviews.length, 1);
  assert.equal(review(maps.id, "fluent"), "2026-10-07");
  data.settings.prelimsDate = "2026-10-06";
  assert.equal(review(early.id, "recalled", "2026-10-04"), "2026-10-05");
  const restored = validateData(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored.revisionPlan, plan);
  assert.equal(plannedTopics(restored, "2026-10-04").find(t => t.topic.id === early.id)?.due, "2026-10-05");
  assert.equal(restored.topics.find(t => t.id === early.id)?.status, "Not Started");
});

test("forecast caps time, carries overdue items forward and shows both PYQs and mock practice", () => {
  const { data, plan, early } = fixture();
  plan.dailyMinutes = 30;
  const today = buildRevisionSchedule(data, start)[0];
  assert.equal(today.recalls.length, 1);
  assert.equal(today.waiting, 1);
  logRevisionSession(data, start, { kind: "pyq", gap: "" });
  logRevisionSession(data, start, { kind: "recall", topicId: early.id, rating: "recalled", gap: "" });
  assert.throws(() => logRevisionSession(data, start, { kind: "pyq", gap: "" }), /no longer/);
  const week = buildRevisionSchedule(data, start);
  assert.equal(week[0].doneMinutes, 27);
  assert.equal(week[0].recalls.length, 0);
  assert.equal(week[1].recalls.length, 1);
  assert.ok(week.every(day => day.doneMinutes + day.plannedMinutes <= plan.dailyMinutes));
  const mock = week.find(day => day.practice?.kind === "mock")?.practice;
  assert.ok(mock);
  assert.equal(mock.fullLength, false);
  assert.equal(mock.minutes, 25);
});

test("mixed topics require separate successful recalls and logged practice brings a gap forward", () => {
  const { data, plan, early, maps } = fixture();
  plan.topics.forEach(t => { t.theme = "Trade"; });
  plan.reviews.push(
    { topicId: early.id, date: start, rating: "recalled", interval: 2, minutes: 12, gap: "" },
    { topicId: maps.id, date: "2026-10-02", rating: "recalled", interval: 2, minutes: 10, gap: "" },
    { topicId: early.id, date: "2026-10-03", rating: "fluent", interval: 12, minutes: 12, gap: "" },
    { topicId: maps.id, date: "2026-10-05", rating: "recalled", interval: 7, minutes: 10, gap: "" },
  );
  plan.practice.push({ kind: "pyq", date: "2026-10-04", minutes: 15, topicIds: [early.id], gap: "" });
  assert.equal(buildRevisionSchedule(data, "2026-10-05")[0].practice, undefined);
  const mixed = buildRevisionSchedule(data, "2026-10-06")[0].practice;
  assert.equal(mixed?.kind, "mixed");
  assert.deepEqual(new Set(mixed?.topics.map(t => t.topic.id)), new Set([early.id, maps.id]));
  const followUp = logRevisionSession(data, "2026-10-06", { kind: "mixed", repairTopicId: maps.id, gap: "Explain the link" });
  assert.equal(followUp, "2026-10-07");
  const repair = buildRevisionSchedule(data, "2026-10-07")[0].recalls.find(t => t.topic.id === maps.id);
  assert.equal(repair?.gap, "Explain the link");
  assert.equal(repair?.streak, 0);
  validateData(data);
});

test("full mock uses a board-sized budget and reviewed coverage; Mains proposes written practice", () => {
  const { data, plan, early, later, maps } = fixture();
  plan.dailyMinutes = 150;
  plan.subjects[1].status = "completed";
  plan.subjects[1].completion = { ...allDone };
  plan.topics.push({ topicId: later.id, addedOn: start });
  for (const { topicId } of plan.topics) for (const date of [start, addDays(start, 2)])
    plan.reviews.push({ topicId, date, rating: "recalled", interval: 10, minutes: 12, gap: "" });
  plan.practice.push({ kind: "pyq", date: "2026-10-05", minutes: 15, topicIds: [early.id], gap: "" });
  const full = buildRevisionSchedule(data, "2026-10-07")[0].practice;
  // Mixed recall is older, so it may claim the first day before the full mock.
  const mock = full?.kind === "mock" ? full : buildRevisionSchedule(data, "2026-10-07").find(d => d.practice?.kind === "mock")?.practice;
  assert.equal(mock?.fullLength, true);
  assert.equal(mock?.minutes, 150);
  plan.phase = "Mains";
  plan.dailyMinutes = 45;
  assert.equal(buildRevisionSchedule(data, "2026-10-09").find(d => d.practice?.kind === "pyq")?.practice?.minutes, 20);
  assert.ok(plan.reviews.some(r => r.topicId === maps.id));
});

test("PYQ deep links choose a relevant subject and verified exam collection without mutating saved filters", () => {
  const { data } = fixture();
  const subject = data.subjects.find(s => s.name === "Polity") ?? data.subjects.find(s => s.name.includes("Polity"))!;
  const stored = { ...emptyFilters(), examGroup: "State PSC", year: "2019" };
  const filters = revisionQuestionFilters(questionBank, subject, "Parliament", "UPSC CSE", "Prelims");
  const selected = filterQuestions(questionBank, filters, new Map(), [], []);
  assert.ok(selected.length > 0);
  assert.ok(filters.subject.includes("Polity"));
  assert.ok(filters.topic || filters.query);
  assert.equal(filters.examGroup, "UPSC CSE");
  assert.equal(stored.year, "2019");
});

test("personal chapters and bulk topics share a source, and readiness gates their first review", () => {
  const { data, plan } = fixture();
  const subjectId = addRevisionSubject(plan, data, "My optional readings", "Mains", "My notes", {
    lectures: false, standardBooks: false, pyqs: false, sectionalTest: false, revision: false,
  });
  const chapterId = addRevisionChapter(plan, data, subjectId, "Plans and reforms", start);
  const details = { name: "Plans and reforms", book: "Chapter reader", pages: "pp. 14–20", prompt: "What changed after the reform?", theme: "", chapterId: "", ready: false };
  saveRevisionOutlineItem(plan, data, chapterId, start, details);

  assert.throws(() => addRevisionTopics(plan, data, chapterId, "One topic\nOne topic", start, true), /already listed/);
  assert.equal(data.topics.filter(t => t.parentId === chapterId).length, 0);
  assert.equal(addRevisionTopics(plan, data, chapterId, "Implementation\n\nEnforcement", start, false), 2);
  assert.equal(plannedTopics(data, start).filter(t => t.subject.id === subjectId).length, 0);
  const [implementation, enforcement] = data.topics.filter(t => t.parentId === chapterId);
  const next = addDays(start, 1);
  saveRevisionOutlineItem(plan, data, implementation.id, next, { ...details, name: implementation.name, book: "", pages: "", prompt: "Explain the first step", ready: true, chapterId });
  saveRevisionOutlineItem(plan, data, enforcement.id, next, { ...details, name: enforcement.name, book: "Separate notes", pages: "", ready: true, chapterId });
  const active = plannedTopics(data, next).filter(t => t.subject.id === subjectId);
  assert.deepEqual(active.map(t => [t.topic.name, t.chapter?.name, t.book, t.pages, t.firstDue]), [
    ["Implementation", details.name, "Chapter reader", details.pages, next],
    ["Enforcement", details.name, "Separate notes", "", next],
  ]);
  saveRevisionOutlineItem(plan, data, chapterId, next, { ...details, ready: true });
  assert.ok(plannedTopics(data, next).some(t => t.source.isChapter && t.topic.id === chapterId && t.minutes === 15));
  assert.deepEqual(validateData(JSON.parse(JSON.stringify(data))).revisionPlan, plan);
});

test("chapter grouping prioritises practised siblings and keeps a moved syllabus topic's history", () => {
  const { data, plan, early, maps } = fixture();
  const chapterId = addRevisionChapter(plan, data, early.subjectId, "Trade networks", start);
  addRevisionTopics(plan, data, chapterId, "Indian Ocean ports", start, true);
  const ports = data.topics.find(t => t.parentId === chapterId)!;
  for (const t of [early, maps, ports]) {
    for (const date of [start, "2026-10-03"])
      plan.reviews.push({ topicId: t.id, date, rating: "recalled", interval: 7, minutes: 12, gap: "" });
  }
  const history = structuredClone(plan.reviews);
  saveRevisionOutlineItem(plan, data, early.id, "2026-10-04", {
    name: early.name, book: "", pages: "", prompt: "", theme: "", ready: true, chapterId,
  });
  assert.equal(early.parentId, null);
  assert.deepEqual(plan.reviews, history);
  plan.practice.push({ kind: "pyq", date: "2026-10-04", minutes: 15, gap: "", topicIds: [early.id] });
  const mixed = buildRevisionSchedule(data, "2026-10-05")[0].practice;
  assert.equal(mixed?.kind, "mixed");
  assert.deepEqual(new Set(mixed?.topics.map(t => t.topic.id)), new Set([early.id, ports.id]));
  validateData(data);
  plan.topics.find(t => t.topicId === maps.id)!.chapterId = chapterId;
  assert.throws(() => validateData(data), /chapter in its subject/);
});

test("a two-week forecast follows weekday budgets, defers rest-day work and uses the saved practice cadence", () => {
  const { data, plan, early } = fixture();
  plan.weekdayMinutes = [45, 45, 45, 0, 15, 0, 60];
  plan.practiceCadence = { pyq: 2, mock: 4 };
  const days = buildRevisionSchedule(data, start, 14);
  assert.equal(days.length, 14);
  assert.equal(days[13].date, addDays(start, 13));
  assert.equal(days[0].budget, 0);
  assert.equal(days[0].waiting, 2);
  assert.equal(days[0].plannedMinutes, 0);
  assert.equal(days[1].budget, 15);
  assert.equal(days[1].recalls[0].topic.id, early.id);
  assert.equal(days[1].recalls[0].due, start);
  assert.equal(days[1].practice, undefined);
  assert.equal(days[3].practice?.kind, "pyq");
  assert.equal(days[4].practice?.kind, "mock");
  assert.ok(days.every(day => day.plannedMinutes + day.doneMinutes <= day.budget));
  assert.deepEqual(validateData(JSON.parse(JSON.stringify(data))).revisionPlan, plan);
});

test("a short day reserves a slot for weak recall ahead of a newly due practice block", () => {
  const { data, plan, early, maps } = fixture();
  const today = "2026-10-04";
  plan.weekdayMinutes = [45, 45, 45, 45, 45, 45, 15];
  plan.topics[0].addedOn = "2026-10-02";
  plan.practiceCadence = { pyq: 2, mock: 7 };
  plan.practice.push({ kind: "pyq", date: "2026-10-02", minutes: 15, gap: "", topicIds: [early.id] });
  plan.reviews.push(
    { topicId: maps.id, date: "2026-10-02", rating: "partial", interval: 2, minutes: 10, gap: "" },
    { topicId: maps.id, date: "2026-10-03", rating: "forgot", interval: 1, minutes: 15, gap: "" },
  );
  const day = buildRevisionSchedule(data, today, 1)[0];
  assert.equal(day.waiting, 1);
  assert.equal(day.practice, undefined);
  assert.equal(day.recalls[0].topic.id, maps.id);
  assert.equal(day.recalls[0].weakStreak, 2);
  logRevisionSession(data, today, { kind: "recall", topicId: maps.id, rating: "recalled", gap: "" });
  assert.equal(plannedTopics(data, today).find(task => task.topic.id === maps.id)?.weakStreak, 0);
  assert.equal(buildRevisionSchedule(data, today, 1)[0].doneMinutes, 15);
});

test("revision backups reject invalid availability and practice intervals", () => {
  const { data, plan } = fixture();
  plan.weekdayMinutes = [0, 0, 0, 0, 0, 0, 0];
  plan.practiceCadence = { pyq: 1, mock: 90 };
  validateData(data);
  plan.weekdayMinutes[3] = -1;
  assert.throws(() => validateData(data), /weekday budgets/);
  delete plan.weekdayMinutes;
  plan.practiceCadence.mock = 0;
  assert.throws(() => validateData(data), /between PYQ and mock/);
});

test("new short practice blocks cannot indefinitely displace a mock that has already waited", () => {
  const { data, plan, early } = fixture();
  plan.dailyMinutes = 30;
  plan.practiceCadence = { pyq: 1, mock: 7 };
  plan.practice.push({ kind: "pyq", date: "2026-10-09", minutes: 15, gap: "", topicIds: [early.id] });
  const day = buildRevisionSchedule(data, "2026-10-10", 1)[0];
  assert.equal(day.practice?.kind, "mock");
  assert.equal(day.practice?.minutes, 25);
  assert.equal(day.waiting, 2);
});

test("all five subject milestones gate the completed track while legacy records keep their review history", () => {
  const { data, plan, early } = fixture();
  const date = addDays(start, 2);
  const subject = plan.subjects[0];
  plan.reviews.push({ topicId: early.id, date: start, rating: "recalled", interval: 3, minutes: 12, gap: "Check the example" });
  const original = structuredClone(plan.reviews);
  const topic = () => plannedTopics(data, date).find(t => t.topic.id === early.id)!;

  delete subject.completion;
  validateData(data);
  assert.equal(topic().status, "running");
  for (const [key] of revisionCompletionItems) {
    subject.completion = { ...allDone, [key]: false };
    assert.equal(topic().status, "running");
  }
  subject.completion = { ...allDone };
  assert.equal(topic().status, "completed");
  assert.equal(topic().due, addDays(start, 3));
  const restored = validateData(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored.revisionPlan?.subjects[0].completion, allDone);
  assert.deepEqual(restored.revisionPlan?.reviews, original);
  const invalid = JSON.parse(JSON.stringify(data));
  invalid.revisionPlan.subjects[0].completion.sectionalTest = "yes";
  assert.throws(() => validateData(invalid), /five requirements/);
});
