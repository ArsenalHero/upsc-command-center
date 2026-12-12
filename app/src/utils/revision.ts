import type {
  AppData, RecallRating, Revision, RevisionPlan, RevisionStage,
} from "../types";
import { defaultRevisionPlanMinutes, recallRatings } from "../types";
import { addDays, dateKey, daysBetween, parseDate, uid } from "./date";
import { revisionSubjectStatus } from "./revisionOutline";

// These validators also accept the old settings and preset metadata in saved backups.
export const validRepetitionDays = (days: number) => Number.isInteger(days) && days >= 1 && days <= 365;
export const validPresetStep = (step: number) => Number.isInteger(step) && step >= 0 && step < 5;
export const validCycleStep = validPresetStep;

export const revisionCheckpoints = [
  { label: "Day 1", name: "Quick recall", minutes: 12, method: "At the end of your study day, close the book. Write or explain key ideas from memory, then check and correct your gaps." },
  { label: "Day 3", name: "Recall + PYQs", minutes: 20, method: "Retrieve the ideas first. Answer a few relevant past questions and check why each answer is right." },
  { label: "Day 7", name: "Weak-area repair", minutes: 12, method: "Target the gaps you previously recorded. Re-answer the difficult questions without your notes." },
  { label: "Day 21", name: "Consolidation", minutes: 20, method: "Recall the structure, connect related concepts and solve mixed or timed questions." },
  { label: "Maintenance", name: "Monthly review", minutes: 15, method: "Test yourself with a condensed summary, a mixed set or a timed mock. Repair only the gaps you discover." },
] as const;

const stages: RevisionStage[] = ["Revision 1", "Revision 2", "Revision 3", "Revision 3", "Revision 3"];
const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && dateKey(parseDate(day)) === day;

export function createRevisionPlan(): RevisionPlan {
  return {
    version: 2, startedOn: "", dailyMinutes: defaultRevisionPlanMinutes, phase: "Prelims",
    subjects: [], topics: [], reviews: [], practice: [],
  };
}

export function revisionGroups(data: Readonly<AppData>) {
  const groups = new Map<string, Revision[]>();
  for (const record of data.revisions) {
    if (!groups.has(record.topicId)) groups.set(record.topicId, []);
    groups.get(record.topicId)!.push(record);
  }
  return groups;
}

export const byDue = (a: Revision, b: Revision) =>
  a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id);

export function latestRevision(records: readonly Revision[]) {
  // Keep the last saved entry when multiple completions share a date.
  return records.reduce<Revision | undefined>((latest, record) =>
    record.completedDate && !record.demo && (!latest || record.completedDate >= latest.completedDate)
      ? record : latest, undefined);
}

export const successfulRecall = (rating?: RecallRating) => rating === "recalled" || rating === "fluent";

export function checkpointAfter(step: number, rating?: RecallRating): { step: number; days: number } {
  if (rating === "forgot") return { step: 0, days: 1 };
  if (rating === "partial" || !rating) return { step, days: rating === "partial" && step > 0 ? 2 : 1 };
  return {
    step: Math.min(step + 1, revisionCheckpoints.length - 1),
    days: [2, 4, 14, 30, rating === "fluent" ? 30 : 21][step],
  };
}

function nextStep(records: readonly Revision[]) {
  const last = latestRevision(records);
  return last ? last.review?.nextStep ?? checkpointAfter(last.cycleStep ?? 0, last.review?.rating).step : 0;
}

export function revisionMinutes(record: Revision) {
  return revisionCheckpoints[record.cycleStep ?? 0].minutes;
}

export function isRevisionPaused(data: Readonly<AppData>, record: Pick<Revision, "topicId" | "subjectId">) {
  return !!(data.revisionPlan?.subjects.find(s => s.subjectId === record.subjectId)?.paused ||
    data.revisionPlan?.topics.find(t => t.topicId === record.topicId)?.paused);
}

export function pendingRevisions(data: Readonly<AppData>, includePaused = false) {
  const pausedSubjects = new Set(data.revisionPlan?.subjects.filter(s => s.paused).map(s => s.subjectId));
  const pausedTopics = new Set(data.revisionPlan?.topics.filter(t => t.paused).map(t => t.topicId));
  return data.revisions.filter(r => !r.completedDate &&
    (includePaused || (!pausedSubjects.has(r.subjectId) && !pausedTopics.has(r.topicId)))).sort(byDue);
}

export function nextScheduledRevision(data: Readonly<AppData>, topicId: string) {
  return data.revisions.filter(r => r.topicId === topicId && !r.completedDate).sort(byDue)[0];
}

export function revisionSource(data: Readonly<AppData>, topicId: string) {
  const topic = data.topics.find(t => t.id === topicId);
  const subject = data.subjects.find(s => s.id === topic?.subjectId);
  const plan = data.revisionPlan;
  const source = plan?.topics.find(t => t.topicId === topicId);
  const chapter = data.topics.find(t => t.id === (source?.chapterId ?? topic?.parentId));
  const chapterSource = plan?.topics.find(t => t.topicId === chapter?.id);
  const choice = plan?.subjects.find(s => s.subjectId === subject?.id);
  const savedBooks = data.books?.plans.filter(b => b.subjectId === subject?.id).map(b => b.title) ?? [];
  const chapterBook = chapterSource?.book?.trim() || choice?.book || [...new Set(savedBooks)].join(" / ");
  const book = source?.book?.trim() || chapterBook;
  const pages = source?.pages?.trim() || (book === chapterBook ? chapterSource?.pages?.trim() ?? "" : "");
  return {
    topic, subject, source, chapter, book, pages, prompt: source?.prompt ?? "",
    status: choice ? revisionSubjectStatus(choice.completion) : "running" as const,
  };
}

function appendRevision(data: AppData, records: Revision[], topicId: string, subjectId: string,
  dueDate: string, step: number, notes = "", repeatOf?: string, id: string = uid()) {
  const record: Revision = {
    id, topicId, subjectId, dueDate, completedDate: "", stage: stages[step], notes, cycleStep: step,
    ...(repeatOf ? { repeatOf } : {}),
  };
  data.revisions.push(record);
  if (records !== data.revisions) records.push(record);
  return record;
}

function attachNext(record: Revision, next: Revision) {
  record.review ??= { gap: "" };
  record.review.nextId = next.id;
  record.review.nextDate ??= next.dueDate;
  record.review.nextStep ??= next.cycleStep;
}

// Import the previous adaptive history into the shared calendar exactly once.
// Keep manual entries (including existing bookings) and their notes and dates.
export function prepareRevisionWorkspace(data: AppData) {
  if (!data.revisionPlan && !data.revisions.length) return;
  const upgrading = data.revisionPlan?.version !== 2 || !!data.revisionPlan?.reviews.length;
  const plan = data.revisionPlan ??= createRevisionPlan();
  const groups = revisionGroups(data);
  const topics = new Map(data.topics.map(t => [t.id, t]));
  const subjects = new Map(plan.subjects.map(s => [s.subjectId, s]));
  if (upgrading) {
    for (const old of plan.reviews) {
      const topic = topics.get(old.topicId);
      if (!topic) continue;
      const records = groups.get(topic.id) ?? [];
      const matching = records.find(r => !r.demo && r.completedDate === old.date &&
        (!r.review?.rating || (r.review.rating === old.rating && r.review.minutes === old.minutes && r.review.gap === old.gap)));
      const record = matching ?? appendRevision(data, records, topic.id, topic.subjectId, old.date, 0);
      if (!matching) {
        record.completedDate = old.date;
        delete record.cycleStep;
      }
      record.review = { ...record.review, rating: old.rating, minutes: old.minutes, gap: old.gap, nextDate: addDays(old.date, old.interval) };
      groups.set(topic.id, records);
    }
    plan.reviews = [];
    plan.version = 2;
    for (const [topicId, records] of groups) {
      const topic = topics.get(topicId);
      if (!topic) continue;
      let step = 0, previousDate = "";
      const completed = records.filter(r => r.completedDate).sort((a, b) => a.completedDate.localeCompare(b.completedDate));
      for (const r of completed) {
        r.cycleStep ??= step;
        if (!r.demo && r.completedDate !== previousDate) {
          step = checkpointAfter(r.cycleStep, r.review?.rating).step;
          previousDate = r.completedDate;
        }
      }
      const pending = records.filter(r => !r.completedDate).sort(byDue);
      for (const r of pending) r.cycleStep ??= step;
      const last = latestRevision(records);
      if (last && !isRevisionPaused(data, { topicId: topic.id, subjectId: topic.subjectId })) {
        const next = pending[0] ?? appendRevision(data, records, topic.id, topic.subjectId,
          last.review?.nextDate || addDays(last.completedDate, 1), step, last.notes, last.id);
        if (last.review?.rating && !successfulRecall(last.review.rating))
          next.repair ??= last.review.gap || "Retrieve the missed points again before checking your source.";
        attachNext(last, next);
      }
    }
    // Carry forward a previous practice error if it is still awaiting a recall.
    for (const practice of plan.practice) {
      const ids = practice.repairTopicIds ?? (practice.repairTopicId ? [practice.repairTopicId] : []);
      for (const id of ids) {
        const records = groups.get(id) ?? [];
        const last = latestRevision(records);
        if (practice.date >= (last?.completedDate ?? "")) {
          const pending = records.filter(r => !r.completedDate).sort(byDue)[0];
          if (pending) flagRepair(pending, practice.date, practice.gap);
        }
      }
    }
  }

  // Ready topics acquire their first review only after the user starts the plan.
  // Existing due dates survive changes to the outline or daily availability.
  if (!plan.startedOn) return;
  for (const source of plan.topics) {
    const topic = topics.get(source.topicId);
    const subject = topic && subjects.get(topic.subjectId);
    if (!topic || !subject || subject.paused || source.paused) continue;
    const records = groups.get(topic.id) ?? [];
    if (records.some(r => !r.completedDate)) continue;
    const last = latestRevision(records);
    const first = source.addedOn > plan.startedOn ? source.addedOn : plan.startedOn;
    const next = appendRevision(data, records, topic.id, topic.subjectId,
      last ? last.review?.nextDate || addDays(last.completedDate, 1) : first,
      nextStep(records), last?.notes ?? "", last?.id);
    if (last) attachNext(last, next);
    groups.set(topic.id, records);
  }
}

function assertTopic(data: Readonly<AppData>, subjectId: string, topicId: string) {
  if (!data.topics.some(t => t.id === topicId && t.subjectId === subjectId))
    throw new Error("Choose a valid subject and topic.");
}

export interface RevisionBooking {
  id?: string;
  subjectId: string;
  topicId: string;
  dueDate: string;
  notes?: string;
}

export function scheduleRevision(data: AppData, booking: RevisionBooking) {
  assertTopic(data, booking.subjectId, booking.topicId);
  if (!validDay(booking.dueDate)) throw new Error("Choose a valid review date.");
  const records = data.revisions.filter(r => r.topicId === booking.topicId);
  const existing = (booking.id && data.revisions.find(r => r.id === booking.id)) || records.filter(r => !r.completedDate).sort(byDue)[0];
  if (existing) {
    if (existing.completedDate) throw new Error("This revision has already been completed.");
    if ((existing.topicId && existing.topicId !== booking.topicId) || (existing.subjectId && existing.subjectId !== booking.subjectId))
      throw new Error("A scheduled revision keeps its original topic.");
    Object.assign(existing, {
      subjectId: booking.subjectId, topicId: booking.topicId, dueDate: booking.dueDate, demo: false,
      cycleStep: existing.cycleStep ?? nextStep(records),
      ...(booking.notes !== undefined ? { notes: booking.notes } : {}),
    });
    return existing;
  }
  const last = latestRevision(records);
  const next = appendRevision(data, records, booking.topicId, booking.subjectId, booking.dueDate,
    nextStep(records), booking.notes ?? last?.notes ?? "", last?.id, booking.id);
  if (last) attachNext(last, next);
  return next;
}

export interface ReviewOutcome {
  date: string;
  rating?: RecallRating;
  minutes?: number;
  gap: string;
  nextDate?: string;
}

export interface ReviewPreview {
  step: number;
  nextStep: number;
  dueDate?: string;
  booked?: Revision;
  historical: boolean;
  sameDay: boolean;
  estimated: string;
}

function examInterval(data: Readonly<AppData>, record: Revision, date: string, days: number) {
  const phase = data.revisionPlan?.phase ?? "Prelims";
  const stage = data.subjects.find(s => s.id === record.subjectId)?.stage;
  if (stage && stage !== "Both" && stage !== phase && stage !== (phase === "Prelims" ? "CSAT" : "Optional")) return days;
  const exam = data.settings.examType === "State PSC" ? data.settings.statePscDate :
    phase === "Mains" ? data.settings.mainsDate : data.settings.prelimsDate;
  return exam && exam > date ? Math.min(days, Math.max(1, Math.floor(daysBetween(date, exam) / 2))) : days;
}

// The exact same calculation powers the preview and the saved completion.
export function previewRevision(data: Readonly<AppData>, record: Revision, result: ReviewOutcome): ReviewPreview {
  const related = data.revisions.filter(r => r.topicId === record.topicId && r.id !== record.id);
  const last = latestRevision(related);
  const before = latestRevision(related.filter(r => !r.completedDate || r.completedDate <= result.date));
  const historical = !!last && last.completedDate > result.date;
  const sameDay = !!before && before.completedDate === result.date;
  const booked = related.filter(r => !r.completedDate).sort(byDue)[0];
  const step = sameDay ? Math.min(record.cycleStep ?? nextStep(related), before?.cycleStep ?? 0)
    : record.cycleStep ?? nextStep(related.filter(r => r.completedDate <= result.date));
  const transition = checkpointAfter(step, result.rating);
  if (sameDay && before) {
    const prior = checkpointAfter(before.cycleStep ?? 0, before.review?.rating);
    prior.step = before.review?.nextStep ?? prior.step;
    if (transition.step > prior.step) {
      transition.step = prior.step;
      transition.days = Math.min(transition.days, prior.days);
    }
  }
  const estimated = addDays(result.date, examInterval(data, record, result.date, transition.days));
  const keepBooking = booked && booked.dueDate > result.date &&
    (successfulRecall(result.rating) || booked.dueDate <= estimated);
  return {
    step, nextStep: transition.step, historical, sameDay, booked, estimated,
    dueDate: historical ? booked?.dueDate :
      result.nextDate || (keepBooking ? booked.dueDate : estimated),
  };
}

export function reviewForLog(data: Readonly<AppData>, booking: RevisionBooking, date: string): Revision {
  const records = data.revisions.filter(r => r.topicId === booking.topicId && r.id !== booking.id);
  const latest = latestRevision(records);
  const pending = records.filter(r => !r.completedDate).sort(byDue)[0];
  if (pending && (!latest || latest.completedDate <= date)) return pending;
  return {
    id: booking.id ?? "", subjectId: booking.subjectId, topicId: booking.topicId,
    dueDate: date, completedDate: "", stage: "Revision 1", notes: booking.notes ?? "",
    cycleStep: nextStep(records.filter(r => r.completedDate && r.completedDate < date)),
  };
}

function validateOutcome(result: ReviewOutcome, today: string) {
  if (!validDay(result.date) || result.date > today) throw new Error("Enter the actual revision date, on or before today.");
  if (result.rating !== undefined && !recallRatings.includes(result.rating)) throw new Error("Choose how well you recalled the topic.");
  if (result.minutes !== undefined && (!Number.isInteger(result.minutes) || result.minutes < 1 || result.minutes > 240))
    throw new Error("Enter 1–240 minutes.");
  if (result.gap.length > 1000) throw new Error("Keep your revision gaps under 1,000 characters.");
  if (result.nextDate && (!validDay(result.nextDate) || result.nextDate <= result.date))
    throw new Error("Choose a next date after this completion.");
}

export function completeRevision(data: AppData, id: string, result: ReviewOutcome, today = dateKey()) {
  const record = data.revisions.find(r => r.id === id);
  if (!record) throw new Error("This review is no longer scheduled.");
  if (record.completedDate) return { completed: false, next: nextScheduledRevision(data, record.topicId), record };
  assertTopic(data, record.subjectId, record.topicId);
  validateOutcome(result, today);
  const preview = previewRevision(data, record, result);
  if (preview.historical && result.nextDate) throw new Error("A newer revision already determines the next date.");

  record.completedDate = result.date;
  record.demo = false;
  record.cycleStep = preview.step;
  record.stage = stages[preview.step];
  record.review = {
    ...(result.rating ? { rating: result.rating } : {}),
    ...(result.minutes !== undefined ? { minutes: result.minutes } : {}),
    gap: result.gap.trim(), nextStep: preview.nextStep,
  };
  const topic = data.topics.find(t => t.id === record.topicId)!;
  if (!preview.historical) {
    topic.demo = false;
    topic.revisionStage = stages[preview.step];
    if (topic.status !== "Mastered" || !successfulRecall(result.rating))
      topic.status = result.rating && !successfulRecall(result.rating) ? "Revision Due" : "Completed";
    topic.statusHistory.push({ date: result.date, status: topic.status });
  }
  let next = preview.booked;
  if (!preview.historical && preview.dueDate) {
    if (next) {
      next.dueDate = preview.dueDate;
      next.cycleStep = preview.nextStep;
      next.stage = stages[preview.nextStep];
      next.repeatOf ??= record.id;
      delete next.repair;
    } else {
      next = appendRevision(data, [], record.topicId, record.subjectId, preview.dueDate,
        preview.nextStep, record.notes, record.id);
    }
    if (!successfulRecall(result.rating)) next.repair = record.review.gap || "Retrieve the missed points again before checking your source.";
  }
  if (next) attachNext(record, next);
  return { completed: true, next, record };
}

export function logCompletedRevision(data: AppData, booking: RevisionBooking, result: ReviewOutcome, today = dateKey()) {
  assertTopic(data, booking.subjectId, booking.topicId);
  validateOutcome(result, today);
  const saved = booking.id && data.revisions.find(r => r.id === booking.id && r.completedDate);
  if (saved) return { completed: false, next: nextScheduledRevision(data, saved.topicId), record: saved };
  const duplicate = data.revisions.find(r => !r.demo && r.topicId === booking.topicId && r.completedDate === result.date);
  if (duplicate) throw new Error("This topic already has a revision logged on that date. Open History to review it.");
  const selected = reviewForLog(data, booking, result.date);
  let record = data.revisions.find(r => r.id === selected.id);
  if (!record) {
    record = { ...selected, id: booking.id || uid() };
    data.revisions.push(record);
  }
  if (booking.notes !== undefined) record.notes = booking.notes;
  return completeRevision(data, record.id, result, today);
}

export function flagRepair(record: Revision, date: string, gap: string) {
  const tomorrow = addDays(date, 1);
  if (record.dueDate > tomorrow) record.dueDate = tomorrow;
  record.repair = gap.trim() || "Re-answer the missed or guessed question.";
}

export function removeRevision(data: AppData, id: string) {
  const record = data.revisions.find(r => r.id === id);
  if (!record) return;
  data.revisions = data.revisions.filter(r => r.id !== id);
  const remaining = data.revisions.filter(r => r.topicId === record.topicId);
  const pending = remaining.filter(r => !r.completedDate).sort(byDue)[0];
  if (pending && record.completedDate) {
    pending.cycleStep = nextStep(remaining);
    pending.stage = stages[pending.cycleStep];
  }
  if (!pending && !record.completedDate) {
    const source = data.revisionPlan?.topics.find(t => t.topicId === record.topicId);
    if (source) source.paused = true;
  }
}
