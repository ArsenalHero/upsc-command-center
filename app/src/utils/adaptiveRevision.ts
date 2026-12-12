import type {
  AppData, RecallRating, Revision, RevisionPlan, RevisionPlanTopic, RevisionPracticeKind, Subject, Topic,
} from "../types";
import { defaultRevisionPlanMinutes, defaultRevisionPracticeCadence } from "../types";
import { addDays, dateKey, parseDate } from "./date";
import {
  byDue, flagRepair, latestRevision, pendingRevisions, revisionGroups, revisionMinutes, revisionSource,
  scheduleRevision, successfulRecall,
} from "./revision";

export const recallOptions = {
  forgot: { label: "Forgot", hint: "Could barely retrieve the main idea." },
  partial: { label: "Partial", hint: "Missed key facts or steps." },
  recalled: { label: "Recalled", hint: "Retrieved the key points with effort." },
  fluent: { label: "Fluent", hint: "Retrieved and applied the idea accurately." },
} satisfies Record<RecallRating, { label: string; hint: string }>;

export const practiceLabels = {
  pyq: "PYQ practice",
  mixed: "Mixed-topic recall",
  mock: "Mock practice",
} satisfies Record<RevisionPracticeKind, string>;

export interface PlannedTopic {
  topic: Topic;
  subject: Subject;
  source: RevisionPlanTopic;
  chapter?: Topic;
  status: "running" | "completed";
  book: string;
  pages: string;
  firstDue: string;
  due: string;
  record?: Revision;
  reviews: number;
  streak: number;
  weakStreak: number;
  lastReview?: Revision;
  gap: string;
  repair: boolean;
}

export interface PlannedPractice {
  kind: RevisionPracticeKind;
  due: string;
  minutes: number;
  topics: PlannedTopic[];
  fullLength: boolean;
}

export interface PlannedReview {
  record: Revision;
  minutes: number;
}

export interface RevisionPlanDay {
  date: string;
  budget: number;
  recalls: PlannedReview[];
  practice?: PlannedPractice;
  doneMinutes: number;
  plannedMinutes: number;
  waiting: number;
}

export function plannedTopics(data: Readonly<AppData>, today: string, includePaused = false): PlannedTopic[] {
  const plan = data.revisionPlan;
  const groups = revisionGroups(data);
  const sources = new Map(plan?.topics.map(t => [t.topicId, t]));
  const choices = new Map(plan?.subjects.map(s => [s.subjectId, s]));
  const repairs = new Map<string, string>();
  for (const practice of plan?.practice ?? []) {
    if (practice.date > today) continue;
    for (const id of practice.repairTopicIds ?? (practice.repairTopicId ? [practice.repairTopicId] : []))
      if (practice.date > (repairs.get(id) ?? "")) repairs.set(id, practice.date);
  }
  const ids = new Set([...sources.keys(), ...groups.keys()]);
  const active: PlannedTopic[] = [];
  for (const id of ids) {
    const source = sources.get(id);
    const records = groups.get(id) ?? [];
    const pending = records.filter(r => !r.completedDate).sort(byDue)[0];
    const context = revisionSource(data, id);
    const { topic, subject, chapter, book, pages, status } = context;
    if (!topic || !subject || (!includePaused && (choices.get(subject.id)?.paused || source?.paused)) ||
      (!source && !pending && !includePaused)) continue;
    const reviews = records.filter(r => !r.demo && r.completedDate && r.completedDate <= today)
      .sort((a, b) => a.completedDate.localeCompare(b.completedDate));
    const reviewDays = new Map<string, Revision>();
    for (const review of reviews) {
      const first = reviewDays.get(review.completedDate);
      if (!first || (!first.review?.rating && review.review?.rating)) reviewDays.set(review.completedDate, review);
    }
    let streak = 0, weakStreak = 0;
    for (const r of reviewDays.values()) {
      if (r.completedDate <= (repairs.get(id) ?? "")) continue;
      const success = successfulRecall(r.review?.rating);
      streak = success ? streak + 1 : 0;
      weakStreak = r.review?.rating && !success ? weakStreak + 1 : 0;
    }
    const lastReview = latestRevision(reviews);
    const firstDue = source
      ? (plan?.startedOn && plan.startedOn > source.addedOn ? plan.startedOn : source.addedOn)
      : reviews[0]?.completedDate || pending?.dueDate || records[0]?.dueDate || today;
    active.push({
      topic, subject, chapter, book, pages, status, firstDue,
      source: source ?? { topicId: id, addedOn: firstDue },
      record: pending, due: pending?.dueDate ?? firstDue, reviews: reviews.length,
      streak: pending?.repair ? 0 : streak, weakStreak, lastReview,
      gap: pending?.repair || lastReview?.review?.gap || "", repair: !!pending?.repair,
    });
  }
  return active;
}

function reviewPriority(a: PlannedTopic, b: PlannedTopic) {
  return a.due.localeCompare(b.due) || Number(b.repair) - Number(a.repair) ||
    b.weakStreak - a.weakStreak || b.topic.importance - a.topic.importance ||
    b.subject.priority - a.subject.priority || a.topic.id.localeCompare(b.topic.id);
}

function isExamTopic(topic: PlannedTopic, phase: RevisionPlan["phase"]) {
  const stage = topic.subject.stage;
  return stage === "Both" || stage === phase || stage === (phase === "Prelims" ? "CSAT" : "Optional");
}

function affinity(a: PlannedTopic, b: PlannedTopic) {
  if (a.chapter && a.chapter.id === b.chapter?.id) return 4;
  const theme = a.source.theme?.trim().toLowerCase();
  if (theme && theme === b.source.theme?.trim().toLowerCase()) return 3;
  if (a.topic.parentId && a.topic.parentId === b.topic.parentId) return 2;
  return Number(a.subject.id === b.subject.id);
}

const practicePriority = { mock: 0, mixed: 1, pyq: 2 };
function suggestPractice(
  plan: RevisionPlan,
  date: string,
  topics: PlannedTopic[],
  nextPractice: Record<RevisionPracticeKind, string>,
  lastUsed: Map<string, string>,
  budget: number,
): PlannedPractice[] {
  const choices: PlannedPractice[] = [];
  const ready = topics.filter(t => t.firstDue <= date && (t.record || t.reviews));
  const examTopics = ready.filter(t => isExamTopic(t, plan.phase));
  const used = (kind: RevisionPracticeKind, t: PlannedTopic) => lastUsed.get(`${kind}:${t.topic.id}`) ?? "";
  if (examTopics.length && nextPractice.pyq <= date) {
    const ranked = [...examTopics].sort((a, b) =>
      Number(b.repair) - Number(a.repair) || used("pyq", a).localeCompare(used("pyq", b)) || reviewPriority(a, b));
    choices.push({ kind: "pyq", due: nextPractice.pyq, minutes: plan.phase === "Prelims" ? 15 : 20, topics: ranked.slice(0, 1), fullLength: false });
  }
  const mixedReady = ready.filter(t => !t.source.isChapter && t.streak >= 2 && t.lastReview!.completedDate < date);
  if (mixedReady.length >= 2 && nextPractice.mixed <= date) {
    mixedReady.sort((a, b) => used("mixed", a).localeCompare(used("mixed", b)) || reviewPriority(a, b));
    const first = mixedReady[0];
    const others = mixedReady.slice(1).sort((a, b) =>
      affinity(first, b) - affinity(first, a) || used("mixed", a).localeCompare(used("mixed", b)) || reviewPriority(a, b));
    const mixed = [first, others[0]];
    if (others[1] && affinity(first, others[1]) > 0) mixed.push(others[1]);
    const available = addDays(mixed.reduce((latest, t) => t.lastReview!.completedDate > latest ? t.lastReview!.completedDate : latest, ""), 1);
    choices.push({ kind: "mixed", due: available > nextPractice.mixed ? available : nextPractice.mixed, minutes: 15, topics: mixed, fullLength: false });
  }
  if (examTopics.length && nextPractice.mock <= date) {
    const fullMinutes = plan.phase === "Prelims" ? 150 : 210;
    const ranked = [...examTopics].sort((a, b) => used("mock", a).localeCompare(used("mock", b)) || reviewPriority(a, b));
    const consolidated = ranked.filter(t => t.status === "completed" && !t.source.isChapter && t.streak >= 2);
    const other = consolidated.find(t => t.subject.id !== consolidated[0]?.subject.id);
    const fullLength = budget >= fullMinutes && consolidated.length >= 3 && !!other;
    const mockTopics = fullLength && other
      ? [consolidated[0], other, consolidated.find(t => t !== consolidated[0] && t !== other)!]
      : ranked.filter(t => t.subject.id === ranked[0].subject.id).slice(0, 3);
    choices.push({ kind: "mock", due: nextPractice.mock, minutes: fullLength ? fullMinutes : plan.phase === "Prelims" ? 25 : 30, topics: mockTopics, fullLength });
  }
  return choices.sort((a, b) => a.due.localeCompare(b.due) || practicePriority[a.kind] - practicePriority[b.kind]);
}

export function budgetForDay(plan: RevisionPlan | undefined, date: string) {
  return plan?.weekdayMinutes?.[(parseDate(date).getDay() + 6) % 7] ?? plan?.dailyMinutes ?? defaultRevisionPlanMinutes;
}

// This forecast allocates time around the saved due dates. Every record remains
// actionable in the queue even if it falls outside the day's budget.
export function buildRevisionSchedule(data: Readonly<AppData>, today: string, dayCount = 14): RevisionPlanDay[] {
  const plan = data.revisionPlan;
  const topics = plannedTopics(data, today);
  const context = new Map(topics.map(t => [t.topic.id, t]));
  const pending = pendingRevisions(data).sort((a, b) => {
    const x = context.get(a.topicId), y = context.get(b.topicId);
    const aPriority = a.repair ? addDays(a.dueDate, -2) : a.dueDate;
    const bPriority = b.repair ? addDays(b.dueDate, -2) : b.dueDate;
    return aPriority.localeCompare(bPriority) || a.dueDate.localeCompare(b.dueDate) ||
      (y?.topic.importance ?? 0) - (x?.topic.importance ?? 0) || a.id.localeCompare(b.id);
  });
  const done = new Map<string, number>();
  const reviewed = new Map<string, Set<string>>();
  const addMinutes = (date: string, minutes: number) => done.set(date, (done.get(date) ?? 0) + minutes);
  for (const r of data.revisions) {
    if (!r.completedDate || r.demo || r.completedDate < today) continue;
    if (r.review?.minutes) addMinutes(r.completedDate, r.review.minutes);
    const ids = reviewed.get(r.completedDate) ?? new Set<string>();
    ids.add(r.topicId);
    reviewed.set(r.completedDate, ids);
  }
  const cadence = { ...(plan?.practiceCadence ?? defaultRevisionPracticeCadence), mixed: 5 };
  const start = plan?.startedOn || today;
  const nextPractice = { pyq: addDays(start, 2), mixed: start, mock: addDays(start, cadence.mock - 1) };
  const lastUsed = new Map<string, string>();
  const practiceDays = new Set<string>();
  function notePractice(kind: RevisionPracticeKind, date: string, ids: string[]) {
    const next = addDays(date, cadence[kind]);
    if (next > nextPractice[kind]) nextPractice[kind] = next;
    for (const id of ids) {
      const key = `${kind}:${id}`;
      if (date > (lastUsed.get(key) ?? "")) lastUsed.set(key, date);
    }
  }
  for (const p of plan?.practice ?? []) {
    if (p.date >= today) addMinutes(p.date, p.minutes);
    if (p.date <= today) notePractice(p.kind, p.date, p.topicIds);
    practiceDays.add(`${p.date}:${p.kind}`);
  }
  const placed = new Set<string>();
  return Array.from({ length: dayCount }, (_, index) => {
    const date = addDays(today, index);
    const budget = budgetForDay(plan, date), doneMinutes = done.get(date) ?? 0;
    let remaining = Math.max(0, budget - doneMinutes);
    const due = pending.filter(r => r.dueDate <= date && !placed.has(r.id));
    const usedTopics = new Set(reviewed.get(date));
    const eligible = due.filter(r => !usedTopics.has(r.topicId));
    const first = eligible.find(r => revisionMinutes(r) <= remaining);
    const reserve = first ? revisionMinutes(first) : 0;
    let practice: PlannedPractice | undefined;
    if (plan?.startedOn && plan.startedOn <= date && remaining) {
      const choose = (available: number) => suggestPractice(plan, date, topics, nextPractice, lastUsed, available)
        .find(p => p.minutes <= available && !practiceDays.has(`${date}:${p.kind}`));
      practice = choose(remaining - reserve);
      if (!practice) {
        const overdue = choose(remaining);
        if (overdue && overdue.due <= addDays(date, -2)) practice = overdue;
      }
      if (practice) {
        remaining -= practice.minutes;
        notePractice(practice.kind, date, practice.topics.map(t => t.topic.id));
      }
    }
    const other = first && eligible.find(r => context.get(r.topicId)?.status !== context.get(first.topicId)?.status);
    const ordered = first && other && revisionMinutes(first) + revisionMinutes(other) <= remaining
      ? [first, other, ...eligible.filter(r => r !== first && r !== other)] : eligible;
    const recalls: PlannedReview[] = [];
    for (const record of ordered) {
      const minutes = revisionMinutes(record);
      if (usedTopics.has(record.topicId) || minutes > remaining) continue;
      remaining -= minutes;
      placed.add(record.id);
      usedTopics.add(record.topicId);
      recalls.push({ record, minutes });
    }
    return { date, budget, recalls, practice, doneMinutes,
      plannedMinutes: recalls.reduce((sum, r) => sum + r.minutes, 0) + (practice?.minutes ?? 0),
      waiting: due.length - recalls.length };
  });
}

export interface PracticeOutcome {
  date: string;
  minutes: number;
  gap: string;
  repairTopicIds: string[];
  attempted?: number;
  correct?: number;
}

export function logRevisionPractice(data: AppData, task: PlannedPractice, result: PracticeOutcome, today = dateKey()) {
  const plan = data.revisionPlan;
  if (!plan?.startedOn || result.date < plan.startedOn || result.date > today)
    throw new Error("Enter a practice date from the start of your plan through today.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result.date) || dateKey(parseDate(result.date)) !== result.date)
    throw new Error("Enter a valid practice date.");
  if (plan.practice.some(p => p.date === result.date && p.kind === task.kind))
    throw new Error("This type of practice is already logged on that date.");
  if (!Number.isInteger(result.minutes) || result.minutes < 1 || result.minutes > 240)
    throw new Error("Enter 1–240 practice minutes.");
  if (result.gap.length > 1000) throw new Error("Keep the practice notes under 1,000 characters.");
  if ((result.attempted !== undefined || result.correct !== undefined) &&
      (!Number.isInteger(result.attempted) || result.attempted! < 0 || result.attempted! > 1000 ||
       !Number.isInteger(result.correct) || result.correct! < 0 || result.correct! > result.attempted!))
    throw new Error("Enter valid question counts. Correct answers cannot exceed attempted questions.");
  const ids = task.topics.map(t => t.topic.id);
  const active = new Map(plannedTopics(data, today).map(t => [t.topic.id, t]));
  if (!ids.length || ids.some(id => !active.has(id))) throw new Error("A topic in this practice session is no longer active.");
  const repairIds = [...new Set(result.repairTopicIds)];
  if (repairIds.some(id => !ids.includes(id))) throw new Error("Choose a topic from this practice session.");
  plan.practice.push({
    kind: task.kind, date: result.date, topicIds: ids, minutes: result.minutes, gap: result.gap.trim(),
    ...(repairIds.length ? { repairTopicIds: repairIds } : {}),
    ...(result.attempted !== undefined ? { attempted: result.attempted, correct: result.correct } : {}),
  });
  for (const id of repairIds) {
    const t = active.get(id)!;
    if (t.lastReview && t.lastReview.completedDate > result.date) continue;
    const record = t.record ?? scheduleRevision(data, {
      topicId: id, subjectId: t.subject.id, dueDate: addDays(result.date, 1),
    });
    flagRepair(record, result.date, result.gap);
  }
}
