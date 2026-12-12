import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyData } from "../src/data/defaults";
import type { AppData, RecallRating, Revision } from "../src/types";
import {
  completeRevision, createRevisionPlan, logCompletedRevision, prepareRevisionWorkspace,
  previewRevision, removeRevision, scheduleRevision, nextScheduledRevision, pendingRevisions,
} from "../src/utils/revision";
import { validateData } from "../src/services/validation";
import { buildCSV } from "../src/services/export";

const first = "2026-12-01";
const outcome = (date: string, rating: RecallRating = "recalled", extra = {}) => ({ date, rating, minutes: 12, gap: "", ...extra });
const fixture = () => {
  const data = createEmptyData(), topic = data.topics[0];
  data.settings.prelimsDate = "";
  data.settings.mainsDate = "";
  data.settings.spacedRepetition = { enabled: false, days: 7, mode: "preset" };
  const booking = { subjectId: topic.subjectId, topicId: topic.id, dueDate: first, notes: "Recall the main ideas" };
  return { data, topic, booking };
};
const restore = (data: AppData) => validateData(JSON.parse(JSON.stringify(data)));

test("the only scheduled entry is reused, and the full 1–3–7–21 cycle continues into maintenance", () => {
  const { data, booking } = fixture();
  let record = scheduleRevision(data, booking);
  prepareRevisionWorkspace(data);
  const dates = ["2026-12-01", "2026-12-03", "2026-12-07", "2026-12-21", "2027-01-20", "2027-02-19"];
  for (let i = 0; i < dates.length - 1; i++) {
    assert.equal(record.dueDate, dates[i]);
    assert.equal(record.cycleStep, Math.min(i, 4));
    const result = outcome(dates[i], "fluent");
    assert.equal(previewRevision(data, record, result).dueDate, dates[i + 1]);
    const saved = completeRevision(data, record.id, result, dates[i]);
    assert.equal(saved.completed, true);
    assert.equal(record.completedDate, dates[i]);
    assert.equal(record.review?.rating, "fluent");
    assert.equal(record.review?.nextDate, dates[i + 1]);
    assert.equal(record.review?.nextId, saved.next!.id);
    assert.equal(saved.next!.repeatOf, record.id);
    assert.equal(saved.next!.notes, booking.notes);
    assert.equal(data.revisions.filter(r => !r.completedDate).length, 1);
    const count = data.revisions.length;
    assert.equal(completeRevision(data, record.id, result, dates[i]).completed, false);
    assert.equal(data.revisions.length, count);
    record = saved.next!;
  }
  const restored = restore(data);
  prepareRevisionWorkspace(restored);
  assert.deepEqual(restored.revisions, data.revisions);
  assert.equal(restored.revisions.at(-1)?.dueDate, dates.at(-1));
  assert.match(buildCSV(restored, "revisions"), /fluent/);
});

test("missed and partial recalls repeat earlier checkpoints; actual early and late dates govern spacing", () => {
  const { data, booking } = fixture();
  const a = scheduleRevision(data, booking);
  const b = completeRevision(data, a.id, outcome("2026-12-02"), "2026-12-02").next!;
  assert.equal(b.dueDate, "2026-12-04"); // late Day 1
  assert.equal(a.dueDate, first);
  const partial = completeRevision(data, b.id, outcome("2026-12-03", "partial", { gap: "Missed the distinction" }), "2026-12-03").next!;
  assert.equal(partial.dueDate, "2026-12-05"); // early Day 3, still repeat Day 3
  assert.equal(partial.cycleStep, 1);
  assert.equal(partial.repair, "Missed the distinction");
  const forgot = completeRevision(data, partial.id, outcome("2026-12-05", "forgot"), "2026-12-05").next!;
  assert.equal(forgot.dueDate, "2026-12-06");
  assert.equal(forgot.cycleStep, 0);
  const reinforcement = completeRevision(data, forgot.id, outcome("2026-12-05", "fluent"), "2026-12-05").next!;
  assert.equal(reinforcement.cycleStep, 0); // success on the same day cannot skip Day 1
  assert.equal(reinforcement.dueDate, "2026-12-06");
  const recovered = completeRevision(data, reinforcement.id, outcome("2026-12-06"), "2026-12-06").next!;
  assert.equal(recovered.dueDate, "2026-12-08");
  assert.equal(recovered.cycleStep, 1);
  assert.equal(recovered.repair, undefined);
  validateData(data);
});

test("preview, manual override and rescheduling agree after a reload", () => {
  const { data, booking } = fixture();
  const a = scheduleRevision(data, booking);
  const same = scheduleRevision(data, { ...booking, dueDate: "2026-12-05", notes: "New focus" });
  assert.equal(same.id, a.id);
  assert.equal(data.revisions.length, 1);
  const result = outcome("2026-12-01", "recalled", { nextDate: "2026-12-09" });
  const preview = previewRevision(data, a, result);
  assert.equal(preview.estimated, "2026-12-03");
  assert.equal(preview.dueDate, "2026-12-09");
  const next = completeRevision(data, a.id, result, first).next!;
  assert.equal(next.dueDate, preview.dueDate);
  const restored = restore(data);
  scheduleRevision(restored, { id: next.id, subjectId: next.subjectId, topicId: next.topicId, dueDate: "2027-01-07" });
  assert.equal(nextScheduledRevision(restored, booking.topicId)?.dueDate, "2027-01-07");
  assert.equal(restored.revisions[0].review?.nextDate, "2026-12-09");
  assert.equal(pendingRevisions(restored).length, 1);
  assert.equal(completeRevision(restored, next.id, outcome("2026-12-06"), "2026-12-06").next!.dueDate, "2026-12-10");
});

test("an existing future booking survives migration and is reused; a weak result can bring it forward", () => {
  const { data, booking } = fixture();
  const a = scheduleRevision(data, booking);
  const legacy: Revision = { ...a, id: "older-booking", dueDate: "2026-12-20", notes: "Keep this plan", cycleStep: undefined };
  data.revisions.push(legacy);
  prepareRevisionWorkspace(data);
  const preview = previewRevision(data, a, outcome(first, "forgot"));
  assert.equal(preview.booked?.id, legacy.id);
  assert.equal(preview.dueDate, "2026-12-02");
  const result = completeRevision(data, a.id, outcome(first, "forgot"), first);
  assert.equal(result.next?.id, legacy.id);
  assert.equal(result.next?.notes, legacy.notes);
  assert.equal(data.revisions.length, 2);
  assert.equal(result.next?.dueDate, preview.dueDate);
  validateData(data);
});

test("the exam horizon shortens long intervals and date arithmetic crosses a leap day", () => {
  const { data, booking } = fixture();
  data.settings.prelimsDate = "2026-12-06";
  const a = scheduleRevision(data, booking);
  a.cycleStep = 3;
  assert.equal(completeRevision(data, a.id, outcome(first), first).next!.dueDate, "2026-12-03");
  data.settings.prelimsDate = "";
  const next = nextScheduledRevision(data, booking.topicId)!;
  assert.equal(completeRevision(data, next.id, outcome("2028-02-28", "forgot"), "2028-02-28").next!.dueDate, "2028-02-29");
});

test("legacy recall and manual calendar histories merge once without replacing booked dates or notes", () => {
  const { data, topic, booking } = fixture();
  const other = data.topics.find(t => t.subjectId === topic.subjectId && t.id !== topic.id)!;
  data.revisions = [
    { ...booking, id: "manual-first", completedDate: first, stage: "Revision 1", notes: "My original note" },
    { ...booking, id: "already-scheduled", dueDate: "2026-12-08", completedDate: "", stage: "Revision 1", repeatOf: "manual-first", repetitionStep: 0 },
    { ...booking, topicId: other.id, id: "orphan", dueDate: "2026-12-04", completedDate: "2026-12-04", stage: "Revision 1" },
  ];
  data.revisionPlan = {
    ...createRevisionPlan(), version: undefined, startedOn: first,
    subjects: [{ subjectId: topic.subjectId, status: "running", book: "My source" }],
    topics: [{ topicId: topic.id, addedOn: first }],
    reviews: [
      { topicId: topic.id, date: first, rating: "recalled", interval: 7, minutes: 13, gap: "Check an example" },
      { topicId: topic.id, date: "2026-12-03", rating: "partial", interval: 2, minutes: 15, gap: "Repair this" },
    ],
  };
  validateData(data);
  prepareRevisionWorkspace(data);
  assert.equal(data.revisionPlan.version, 2);
  assert.equal(data.revisionPlan.reviews.length, 0);
  assert.equal(data.revisions.filter(r => r.topicId === topic.id && r.completedDate === first).length, 1);
  const old = data.revisions.find(r => r.id === "manual-first")!;
  assert.equal(old.notes, "My original note");
  assert.equal(old.review?.rating, "recalled");
  assert.equal(old.review?.minutes, 13);
  assert.equal(old.review?.nextDate, "2026-12-08");
  assert.equal(nextScheduledRevision(data, topic.id)?.id, "already-scheduled");
  assert.equal(nextScheduledRevision(data, topic.id)?.dueDate, "2026-12-08");
  assert.equal(nextScheduledRevision(data, topic.id)?.repair, "Repair this");
  assert.equal(nextScheduledRevision(data, other.id)?.dueDate, "2026-12-05");
  const snapshot = structuredClone(data);
  prepareRevisionWorkspace(data);
  assert.deepEqual(data, snapshot);
  validateData(data);
});

test("logged completions reuse a pending record, reject duplicate entries, and keep newer bookings for backdated history", () => {
  const { data, booking } = fixture();
  const a = scheduleRevision(data, booking);
  const firstLog = logCompletedRevision(data, { ...booking, id: "draft-a" }, outcome(first), first);
  assert.equal(firstLog.record.id, a.id);
  assert.throws(() => logCompletedRevision(data, { ...booking, id: "draft-b" }, outcome(first), first), /already has/);
  const later = completeRevision(data, firstLog.next!.id, outcome("2026-12-04"), "2026-12-04");
  const nextDate = later.next!.dueDate, nextId = later.next!.id;
  logCompletedRevision(data, { ...booking, id: "backdated" }, outcome("2026-12-02", "forgot"), "2026-12-04");
  assert.equal(pendingRevisions(data).length, 1);
  assert.equal(nextScheduledRevision(data, booking.topicId)?.id, nextId);
  assert.equal(nextScheduledRevision(data, booking.topicId)?.dueDate, nextDate);
  const { data: fresh } = fixture();
  const logged = logCompletedRevision(fresh, { ...booking, id: "draft" }, outcome(first), first);
  const repeated = logCompletedRevision(fresh, { ...booking, id: "draft" }, outcome(first), first);
  assert.equal(repeated.completed, false);
  assert.equal(repeated.next?.id, logged.next?.id);
  assert.equal(fresh.revisions.length, 2);
  validateData(data);
});

test("starting, pausing, removing and resuming enrolled topics creates exactly one actionable review", () => {
  const { data, topic } = fixture();
  const plan = data.revisionPlan = createRevisionPlan();
  plan.subjects.push({ subjectId: topic.subjectId, status: "running", book: "My book" });
  plan.topics.push({ topicId: topic.id, addedOn: first });
  prepareRevisionWorkspace(data);
  assert.equal(data.revisions.length, 0);
  plan.startedOn = "2026-12-02";
  prepareRevisionWorkspace(data);
  const firstReview = data.revisions[0];
  assert.equal(firstReview.dueDate, "2026-12-02");
  plan.subjects[0].paused = true;
  assert.equal(pendingRevisions(data).length, 0);
  assert.equal(pendingRevisions(data, true).length, 1);
  plan.subjects[0].paused = false;
  removeRevision(data, firstReview.id);
  assert.equal(plan.topics[0].paused, true);
  prepareRevisionWorkspace(data);
  assert.equal(data.revisions.length, 0);
  plan.topics[0].paused = false;
  prepareRevisionWorkspace(data);
  assert.equal(data.revisions.length, 1);
  assert.equal(data.revisions[0].dueDate, "2026-12-02");
  validateData(data);
});

test("invalid results and dates are rejected before changing history", () => {
  const { data, booking } = fixture();
  const a = scheduleRevision(data, booking);
  const initial = structuredClone(data.revisions);
  assert.throws(() => completeRevision(data, a.id, outcome("2026-12-03"), first), /actual revision date/);
  assert.throws(() => completeRevision(data, a.id, outcome(first, "recalled", { nextDate: first }), first), /after this completion/);
  assert.throws(() => completeRevision(data, a.id, outcome(first, "recalled", { minutes: 0 }), first), /1–240/);
  assert.deepEqual(data.revisions, initial);
  a.cycleStep = 5;
  assert.throws(() => validateData(data), /checkpoint/);
});
