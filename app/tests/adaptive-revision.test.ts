import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyData } from "../src/data/defaults";
import { revisionCompletionItems, type RecallRating } from "../src/types";
import { validateData } from "../src/services/validation";
import { buildRevisionSchedule, logRevisionPractice, plannedTopics } from "../src/utils/adaptiveRevision";
import { completeRevision, createRevisionPlan, nextScheduledRevision, pendingRevisions, prepareRevisionWorkspace } from "../src/utils/revision";
import { addDays } from "../src/utils/date";
import { questionBank } from "../src/data/questionBank";
import { emptyFilters, filterQuestions, revisionQuestionFilters } from "../src/utils/prelims";
import { addRevisionChapter, addRevisionSubject, addRevisionTopics, saveRevisionOutlineItem, revisionSubjectStatus } from "../src/utils/revisionOutline";

const start = "2026-10-01";
const allDone = { lectures: true, standardBooks: true, pyqs: true, sectionalTest: true, revision: true };
const noneDone = { lectures: false, standardBooks: false, pyqs: false, sectionalTest: false, revision: false };

function fixture() {
  const data = createEmptyData();
  data.settings.prelimsDate = "";
  data.settings.mainsDate = "";
  const history = data.subjects[0], geography = data.subjects.find(s => s.name === "Geography")!;
  const [early, later] = data.topics.filter(t => t.subjectId === history.id);
  const [maps, rivers] = data.topics.filter(t => t.subjectId === geography.id);
  const plan = data.revisionPlan = {
    ...createRevisionPlan(), startedOn: start,
    subjects: [{ subjectId: history.id, book: "History source", status: "completed" as const, completion: { ...allDone } },
      { subjectId: geography.id, book: "My geography notes", status: "running" as const, completion: { ...noneDone } }],
    topics: [{ topicId: early.id, addedOn: start, pages: "pp. 3–8" },
      { topicId: maps.id, addedOn: start, book: "My atlas" }],
  };
  const prepare = () => prepareRevisionWorkspace(data);
  const review = (topicId: string, date: string, rating: RecallRating = "recalled") => {
    const record = nextScheduledRevision(data, topicId)!;
    return completeRevision(data, record.id, { date, rating, minutes: 12, gap: "" }, date).next!;
  };
  return { data, plan, early, later, maps, rivers, prepare, review };
}

test("the daily forecast uses only the user's ready material and never creates a second queue", () => {
  const { data, plan, early, maps, prepare } = fixture();
  plan.startedOn = "";
  prepare();
  assert.ok(buildRevisionSchedule(data, start).every(d => !d.recalls.length && !d.practice));
  assert.equal(data.revisions.length, 0);
  plan.startedOn = start;
  prepare();
  const original = structuredClone(data);
  const day = buildRevisionSchedule(data, start, 1)[0];
  assert.deepEqual(new Set(day.recalls.map(t => t.record.topicId)), new Set([early.id, maps.id]));
  assert.equal(day.plannedMinutes, 24);
  assert.deepEqual(data, original);
  const topics = plannedTopics(data, start);
  assert.equal(topics.find(t => t.topic.id === early.id)?.book, "History source");
  assert.equal(topics.find(t => t.topic.id === early.id)?.status, "completed");
  assert.equal(topics.find(t => t.topic.id === maps.id)?.book, "My atlas");
  assert.equal(topics.find(t => t.topic.id === maps.id)?.status, "running");
  plan.subjects[0].paused = true;
  assert.deepEqual(buildRevisionSchedule(data, start, 1)[0].recalls.map(t => t.record.topicId), [maps.id]);
  assert.equal(pendingRevisions(data, true).length, 2);
});

test("a two-week forecast honours weekday budgets and rest days without hiding saved due dates", () => {
  const { data, plan, prepare } = fixture();
  plan.weekdayMinutes = [45, 45, 45, 0, 15, 0, 60];
  plan.practiceCadence = { pyq: 2, mock: 4 };
  prepare();
  const days = buildRevisionSchedule(data, start, 14);
  assert.equal(days.length, 14);
  assert.equal(days[13].date, addDays(start, 13));
  assert.equal(days[0].budget, 0);
  assert.equal(days[0].waiting, 2);
  assert.equal(days[0].plannedMinutes, 0);
  assert.equal(days[1].budget, 15);
  assert.equal(days[1].recalls.length, 1);
  assert.equal(days[1].recalls[0].record.dueDate, start);
  assert.ok(days.some(d => d.practice?.kind === "pyq"));
  assert.ok(days.some(d => d.practice?.kind === "mock"));
  assert.ok(days.every(d => d.plannedMinutes <= d.budget));
  assert.equal(new Set(days.flatMap(d => d.recalls.map(t => t.record.id))).size, 2);
  assert.equal(data.revisions.length, 2);
  validateData(data);
});

test("actual first attempts determine mixed-topic eligibility, practice records and weak-topic follow-ups", () => {
  const { data, plan, maps, early, prepare, review } = fixture();
  prepare();
  assert.ok(!buildRevisionSchedule(data, start).some(d => d.practice?.kind === "mixed"));
  review(early.id, start); review(maps.id, start);
  assert.equal(plannedTopics(data, start).find(t => t.topic.id === maps.id)?.streak, 1);
  review(early.id, start); // early reinforcement on the same day
  assert.equal(plannedTopics(data, start).find(t => t.topic.id === early.id)?.streak, 1);
  assert.ok(!buildRevisionSchedule(data, start).some(d => d.practice?.kind === "mixed"));
  const second = "2026-10-03";
  review(early.id, second); review(maps.id, second);
  plan.practice.push({ kind: "pyq", date: "2026-10-04", minutes: 15, gap: "", topicIds: [early.id] });
  const date = "2026-10-05";
  const task = buildRevisionSchedule(data, date, 1)[0].practice!;
  assert.equal(task.kind, "mixed");
  assert.deepEqual(new Set(task.topics.map(t => t.topic.id)), new Set([early.id, maps.id]));
  const result = { date, minutes: 15, gap: "Confused the features", repairTopicIds: [early.id, maps.id] };
  logRevisionPractice(data, task, result, date);
  assert.equal(plan.practice.length, 2);
  for (const t of [early, maps]) {
    const pending = nextScheduledRevision(data, t.id)!;
    assert.equal(pending.dueDate, "2026-10-06");
    assert.equal(pending.repair, result.gap);
    assert.equal(plannedTopics(data, date).find(p => p.topic.id === t.id)?.streak, 0);
  }
  assert.throws(() => logRevisionPractice(data, task, result, date), /already logged/);
  assert.deepEqual(validateData(JSON.parse(JSON.stringify(data))).revisionPlan, plan);
});

test("full mock recommendations require reviewed coverage in multiple completed subjects and sufficient time", () => {
  const { data, plan, early, later, maps, prepare, review } = fixture();
  plan.subjects[1].completion = { ...allDone };
  plan.topics.push({ topicId: later.id, addedOn: start });
  plan.dailyMinutes = 240;
  prepare();
  for (const t of [early, later, maps]) {
    review(t.id, start);
    review(t.id, "2026-10-03");
  }
  plan.practice.push(
    { kind: "pyq", date: "2026-10-06", minutes: 15, topicIds: [early.id], gap: "" },
    { kind: "mixed", date: "2026-10-06", minutes: 15, topicIds: [early.id, maps.id], gap: "" },
  );
  const date = "2026-10-08";
  const mock = buildRevisionSchedule(data, date, 1)[0].practice!;
  assert.equal(mock.kind, "mock");
  assert.equal(mock.fullLength, true);
  assert.equal(mock.minutes, 150);
  assert.equal(new Set(mock.topics.map(t => t.subject.id)).size, 2);
  logRevisionPractice(data, mock, { date, minutes: 150, attempted: 65, correct: 46, repairTopicIds: [maps.id], gap: "Map question" }, date);
  assert.equal(plan.practice.at(-1)?.correct, 46);
  assert.equal(plan.practice.at(-1)?.attempted, 65);
  validateData(data);
});

test("short sessions prioritise due repair work and record time separately from the forecast", () => {
  const { data, plan, maps, early, prepare, review } = fixture();
  plan.weekdayMinutes = [45, 45, 45, 45, 45, 45, 15];
  prepare();
  review(maps.id, "2026-10-03", "forgot");
  const date = "2026-10-04";
  // The two-day priority boost places the repair ahead of a newly due topic.
  nextScheduledRevision(data, early.id)!.dueDate = date;
  const day = buildRevisionSchedule(data, date, 1)[0];
  assert.equal(day.recalls[0].record.topicId, maps.id);
  assert.equal(day.waiting, 1);
  assert.equal(day.practice, undefined);
  review(maps.id, date);
  assert.equal(buildRevisionSchedule(data, date, 1)[0].doneMinutes, 12);
  assert.equal(buildRevisionSchedule(data, date, 1)[0].recalls.length, 0);
});

test("PYQ deep links select a relevant subject and verified exam collection", () => {
  const { data } = fixture();
  const subject = data.subjects.find(s => s.name.includes("Polity"))!;
  const stored = { ...emptyFilters(), examGroup: "State PSC", year: "2019" };
  const filters = revisionQuestionFilters(questionBank, subject, "Parliament", "UPSC CSE", "Prelims");
  const selected = filterQuestions(questionBank, filters, new Map(), [], []);
  assert.ok(selected.length > 0);
  assert.ok(filters.subject.includes("Polity"));
  assert.ok(filters.topic || filters.query);
  assert.equal(filters.examGroup, "UPSC CSE");
  assert.equal(stored.year, "2019");
});

test("user-defined chapters and topics inherit books and gain scheduled Day 1 reviews only when ready", () => {
  const { data, plan, prepare, review } = fixture();
  const subjectId = addRevisionSubject(plan, data, "My optional readings", "Mains", "My notes", { ...noneDone });
  const chapterId = addRevisionChapter(plan, data, subjectId, "Plans and reforms", start);
  const details = { name: "Plans and reforms", book: "Chapter reader", pages: "pp. 14–20", prompt: "What changed after the reform?", theme: "", chapterId: "", ready: false };
  saveRevisionOutlineItem(plan, data, chapterId, start, details);
  assert.throws(() => addRevisionTopics(plan, data, chapterId, "One topic\nOne topic", start, true), /already listed/);
  assert.equal(addRevisionTopics(plan, data, chapterId, "Implementation\n\nEnforcement", start, false), 2);
  prepare();
  assert.equal(data.revisions.filter(r => r.subjectId === subjectId).length, 0);
  const [implementation, enforcement] = data.topics.filter(t => t.parentId === chapterId);
  const next = addDays(start, 1);
  saveRevisionOutlineItem(plan, data, implementation.id, next, { ...details, name: implementation.name, book: "", pages: "", ready: true, chapterId });
  saveRevisionOutlineItem(plan, data, enforcement.id, next, { ...details, name: enforcement.name, book: "Separate notes", pages: "", ready: true, chapterId });
  prepare();
  const active = plannedTopics(data, next).filter(t => t.subject.id === subjectId);
  assert.deepEqual(active.map(t => [t.topic.name, t.chapter?.name, t.book, t.pages, t.record?.dueDate]), [
    ["Implementation", details.name, "Chapter reader", details.pages, next],
    ["Enforcement", details.name, "Separate notes", "", next],
  ]);
  review(implementation.id, next);
  assert.equal(plan.subjects.find(s => s.subjectId === subjectId)?.completion?.revision, false);
  assert.equal(plan.subjects.find(s => s.subjectId === subjectId)?.status, "running");
  saveRevisionOutlineItem(plan, data, chapterId, next, { ...details, ready: true });
  prepare();
  assert.ok(plannedTopics(data, next).some(t => t.source.isChapter && t.topic.id === chapterId && t.record?.dueDate === next));
  validateData(data);
});

test("all five milestones determine the completed track, and backup validation covers availability and practice", () => {
  const { data, plan, early, prepare, review } = fixture();
  const subject = plan.subjects[0];
  for (const [key] of revisionCompletionItems) {
    subject.completion = { ...allDone, [key]: false };
    assert.equal(revisionSubjectStatus(subject.completion), "running");
  }
  subject.completion = { ...allDone, revision: false };
  prepare();
  review(early.id, start);
  assert.equal(revisionSubjectStatus(subject.completion), "running");
  subject.completion.revision = true;
  subject.status = revisionSubjectStatus(subject.completion);
  assert.equal(revisionSubjectStatus(subject.completion), "completed");
  assert.equal(subject.status, "completed");
  plan.weekdayMinutes = [0, 0, 0, 0, 0, 0, 0];
  plan.practiceCadence = { pyq: 1, mock: 90 };
  validateData(data);
  plan.weekdayMinutes[3] = -1;
  assert.throws(() => validateData(data), /weekday budgets/);
  delete plan.weekdayMinutes;
  plan.practiceCadence.mock = 0;
  assert.throws(() => validateData(data), /between PYQ and mock/);
});
