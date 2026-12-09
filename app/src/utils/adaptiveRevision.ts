import type {
  AppData, RecallRating, RevisionPlan, RevisionPlanSubject, RevisionPlanTopic,
  RevisionPracticeKind, RevisionRecall, Subject, Topic,
} from "../types";
import { defaultRevisionPracticeCadence } from "../types";
import { addDays, daysBetween, parseDate } from "./date";
import { revisionSubjectStatus } from "./revisionOutline";

export const recallOptions = {
  forgot: { label: "Forgot", hint: "Could barely retrieve the idea." },
  partial: { label: "Partial", hint: "Missed a key fact, distinction, or step." },
  recalled: { label: "Recalled", hint: "Retrieved the key points with effort." },
  fluent: { label: "Fluent", hint: "Retrieved and applied the idea accurately." },
} satisfies Record<RecallRating, { label: string; hint: string }>;

export const practiceLabels = {
  pyq: "PYQ practice",
  mixed: "Mixed-topic recall",
  mock: "Mock practice",
} satisfies Record<RevisionPracticeKind, string>;

const practicePriority: Record<RevisionPracticeKind, number> = { mock: 0, mixed: 1, pyq: 2 };
export const recalledSuccessfully = (rating: RecallRating) => rating === "recalled" || rating === "fluent";

export interface PlannedTopic {
  topic: Topic;
  subject: Subject;
  source: RevisionPlanTopic;
  chapter?: Topic;
  status: RevisionPlanSubject["status"];
  book: string;
  pages: string;
  firstDue: string;
  due: string;
  priorityDate: string;
  minutes: number;
  reviews: number;
  streak: number;
  weakStreak: number;
  lastReview?: RevisionRecall;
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

export interface RevisionPlanDay {
  date: string;
  budget: number;
  recalls: PlannedTopic[];
  practice?: PlannedPractice;
  doneMinutes: number;
  plannedMinutes: number;
  waiting: number;
}

export type RevisionSessionResult =
  | { kind: "recall"; topicId: string; rating: RecallRating; gap: string }
  | { kind: RevisionPracticeKind; repairTopicId?: string; gap: string };

export function plannedTopics(data: Readonly<AppData>, today: string): PlannedTopic[] {
  const plan = data.revisionPlan;
  if (!plan) return [];
  const subjects = new Map(data.subjects.map(s => [s.id, s]));
  const topics = new Map(data.topics.map(t => [t.id, t]));
  const enrolled = new Map(plan.subjects.map(s => [s.subjectId, s]));
  const sources = new Map(plan.topics.map(t => [t.topicId, t]));
  const recallHistory = new Map<string, { latest: RevisionRecall; count: number; streak: number; weakStreak: number }>();
  for (const review of [...plan.reviews].sort((a, b) => a.date.localeCompare(b.date))) {
    if (review.date > today) break;
    const past = recallHistory.get(review.topicId);
    const success = recalledSuccessfully(review.rating);
    recallHistory.set(review.topicId, {
      latest: review,
      count: (past?.count ?? 0) + 1,
      streak: success ? (past?.streak ?? 0) + 1 : 0,
      weakStreak: success ? 0 : (past?.weakStreak ?? 0) + 1,
    });
  }
  const repairs = new Map<string, { date: string; gap: string }>();
  for (const { date, repairTopicId, gap } of plan.practice) {
    if (repairTopicId && date <= today && date > (repairs.get(repairTopicId)?.date ?? ""))
      repairs.set(repairTopicId, { date, gap });
  }
  return plan.topics.flatMap(source => {
    const topic = topics.get(source.topicId);
    const subject = topic && subjects.get(topic.subjectId);
    const choice = subject && enrolled.get(subject.id);
    if (!topic || !subject || !choice || choice.paused || source.paused) return [];
    const status = revisionSubjectStatus(choice.completion);
    const chapter = source.chapterId ? topics.get(source.chapterId) : undefined;
    const chapterSource = chapter && sources.get(chapter.id);
    const chapterBook = chapterSource?.book?.trim() || choice.book;
    const book = source.book?.trim() || chapterBook;
    const pages = source.pages?.trim() || (book === chapterBook ? chapterSource?.pages?.trim() ?? "" : "");
    const past = recallHistory.get(topic.id);
    const lastReview = past?.latest;
    const followUp = repairs.get(topic.id);
    const repair = followUp && followUp.date >= (lastReview?.date ?? "");
    const firstDue = plan.startedOn > source.addedOn ? plan.startedOn : source.addedOn;
    const spacedDue = lastReview ? addDays(lastReview.date, lastReview.interval) : firstDue;
    const repairDue = repair && addDays(followUp.date, 1);
    const due = repairDue && repairDue < spacedDue ? repairDue : spacedDue;
    const weakStreak = past?.weakStreak ?? 0;
    // Briefly raise weak topics above equally due work while older backlog still gains priority.
    const priorityBoost = Math.min(3, weakStreak + Number(lastReview?.rating === "forgot")) + (repair ? 3 : 0);
    return [{
      topic, subject, source, chapter, status, book, pages,
      firstDue, due, priorityDate: priorityBoost ? addDays(due, -priorityBoost) : due,
      minutes: source.isChapter || repair || weakStreak ? 15 : status === "running" ? 10 : 12,
      reviews: past?.count ?? 0, streak: repair ? 0 : past?.streak ?? 0, weakStreak, lastReview,
      gap: repair ? followUp.gap || "Retry the missed or guessed question." : lastReview?.gap ?? "",
      repair: !!repair,
    }];
  });
}

function reviewPriority(a: PlannedTopic, b: PlannedTopic) {
  return a.priorityDate.localeCompare(b.priorityDate) || a.due.localeCompare(b.due) || Number(b.repair) - Number(a.repair) ||
    b.topic.importance - a.topic.importance || b.subject.priority - a.subject.priority ||
    (a.lastReview?.date ?? "").localeCompare(b.lastReview?.date ?? "") || a.topic.id.localeCompare(b.topic.id);
}

function isExamTopic(topic: PlannedTopic, phase: RevisionPlan["phase"]) {
  const stage = topic.subject.stage;
  return stage === "Both" || stage === phase || (phase === "Prelims" ? stage === "CSAT" : stage === "Optional");
}

function affinity(a: PlannedTopic, b: PlannedTopic) {
  if (a.chapter && a.chapter.id === b.chapter?.id) return 4;
  const aTheme = a.source.theme?.trim().toLowerCase();
  if (aTheme && aTheme === b.source.theme?.trim().toLowerCase()) return 3;
  if (a.topic.parentId && a.topic.parentId === b.topic.parentId) return 2;
  return Number(a.subject.id === b.subject.id);
}

function suggestPractice(
  plan: RevisionPlan,
  date: string,
  topics: PlannedTopic[],
  nextPractice: Record<RevisionPracticeKind, string>,
  lastUsed: Map<string, string>,
  minutes: number,
) {
  const choices: PlannedPractice[] = [];
  const examTopics = topics.filter(t => isExamTopic(t, plan.phase));
  if (examTopics.length && nextPractice.pyq <= date) {
    const ranked = [...examTopics].sort((a, b) =>
      Number(b.repair) - Number(a.repair) ||
      (lastUsed.get(`pyq:${a.topic.id}`) ?? "").localeCompare(lastUsed.get(`pyq:${b.topic.id}`) ?? "") ||
      (a.lastReview ? Number(recalledSuccessfully(a.lastReview.rating)) : 0) -
        (b.lastReview ? Number(recalledSuccessfully(b.lastReview.rating)) : 0) ||
      reviewPriority(a, b),
    );
    choices.push({ kind: "pyq", due: nextPractice.pyq, minutes: plan.phase === "Prelims" ? 15 : 20, topics: [ranked[0]], fullLength: false });
  }
  const ready = topics.filter(t => !t.source.isChapter && t.streak >= 2 && t.lastReview!.date < date);
  if (ready.length >= 2 && nextPractice.mixed <= date) {
    const lastMixed = (t: PlannedTopic) => lastUsed.get(`mixed:${t.topic.id}`) ?? "";
    ready.sort((a, b) => lastMixed(a).localeCompare(lastMixed(b)) || reviewPriority(a, b));
    const chapterSizes = new Map<string, number>();
    for (const { chapter } of ready) if (chapter)
      chapterSizes.set(chapter.id, (chapterSizes.get(chapter.id) ?? 0) + 1);
    const first = ready.find(t => t.chapter && (chapterSizes.get(t.chapter.id) ?? 0) > 1 && lastMixed(t) === lastMixed(ready[0])) ?? ready[0];
    const others = ready.filter(t => t !== first);
    others.sort((a, b) => affinity(first, b) - affinity(first, a) || lastMixed(a).localeCompare(lastMixed(b)));
    const mixed = [first, others[0]];
    const sameChapter = first.chapter && first.chapter.id === others[0].chapter?.id;
    if (others[1] && (sameChapter ? first.chapter?.id === others[1].chapter?.id : affinity(first, others[1]) > 0)) mixed.push(others[1]);
    const firstMixedDate = addDays(mixed.reduce((latest, t) => t.lastReview!.date > latest ? t.lastReview!.date : latest, ""), 1);
    choices.push({ kind: "mixed", due: firstMixedDate > nextPractice.mixed ? firstMixedDate : nextPractice.mixed, minutes: 15, topics: mixed, fullLength: false });
  }
  if (examTopics.length && nextPractice.mock <= date) {
    const fullMinutes = plan.phase === "Prelims" ? 150 : 210;
    const readyCompleted = examTopics.filter(t => !t.source.isChapter && t.status === "completed" && t.streak >= 2);
    const subjectCoverage = new Set(readyCompleted.map(t => t.subject.id));
    const fullLength = minutes >= fullMinutes && readyCompleted.length >= 3 && subjectCoverage.size >= 2;
    const ranked = [...examTopics].sort((a, b) =>
      (lastUsed.get(`mock:${a.topic.id}`) ?? "").localeCompare(lastUsed.get(`mock:${b.topic.id}`) ?? "") || reviewPriority(a, b),
    );
    const focus = ranked.filter(t => t.subject.id === ranked[0].subject.id).slice(0, 3);
    choices.push({
      kind: "mock", due: nextPractice.mock, fullLength,
      minutes: fullLength ? fullMinutes : plan.phase === "Prelims" ? 25 : 30,
      topics: fullLength ? readyCompleted.slice(0, 3) : focus,
    });
  }
  return choices.sort((a, b) => a.due.localeCompare(b.due) || practicePriority[a.kind] - practicePriority[b.kind]);
}

export function buildRevisionSchedule(data: Readonly<AppData>, today: string, dayCount = 7): RevisionPlanDay[] {
  const plan = data.revisionPlan;
  if (!plan?.startedOn || plan.startedOn > today) return [];
  const topics = plannedTopics(data, today).sort(reviewPriority);
  const reviewsDone = new Map<string, Set<string>>();
  const minutesDone = new Map<string, number>();
  const addMinutes = (date: string, minutes: number) => minutesDone.set(date, (minutesDone.get(date) ?? 0) + minutes);
  for (const review of plan.reviews) {
    if (review.date < today) continue;
    const topics = reviewsDone.get(review.date) ?? new Set<string>();
    topics.add(review.topicId);
    reviewsDone.set(review.date, topics);
    addMinutes(review.date, review.minutes);
  }
  const intervals = { ...(plan.practiceCadence ?? defaultRevisionPracticeCadence), mixed: 5 };
  const nextPractice = { pyq: plan.startedOn, mixed: plan.startedOn, mock: addDays(plan.startedOn, intervals.mock - 1) };
  const lastUsed = new Map<string, string>();
  const practiceDone = new Set<string>();
  const notePractice = (kind: RevisionPracticeKind, date: string, topics: string[]) => {
    const next = addDays(date, intervals[kind]);
    if (next > nextPractice[kind]) nextPractice[kind] = next;
    for (const id of topics) {
      const key = `${kind}:${id}`;
      if (date > (lastUsed.get(key) ?? "")) lastUsed.set(key, date);
    }
  };
  for (const practice of plan.practice) {
    if (practice.date >= today) addMinutes(practice.date, practice.minutes);
    practiceDone.add(practice.date);
    if (practice.date <= today) notePractice(practice.kind, practice.date, practice.topicIds);
  }
  const placed = new Set<string>();
  return Array.from({ length: dayCount }, (_, index) => {
    const date = addDays(today, index);
    const budget = plan.weekdayMinutes?.[(parseDate(date).getDay() + 6) % 7] ?? plan.dailyMinutes;
    const doneMinutes = minutesDone.get(date) ?? 0;
    let remaining = Math.max(0, budget - doneMinutes);
    const reviewed = reviewsDone.get(date);
    const due = topics.filter(t => t.due <= date && !placed.has(t.topic.id) && !reviewed?.has(t.topic.id));

    const priorityRecall = due.find(t => t.minutes <= remaining);
    const catchUpMinutes = priorityRecall && (priorityRecall.due < date || priorityRecall.repair || priorityRecall.weakStreak)
      ? priorityRecall.minutes : 0;
    let practice: PlannedPractice | undefined;
    if (remaining && !practiceDone.has(date)) {
      const available = topics.filter(t => t.firstDue <= date);
      const practiceBudget = remaining - catchUpMinutes;
      practice = suggestPractice(plan, date, available, nextPractice, lastUsed, practiceBudget).find(p => p.minutes <= practiceBudget);
      // Practice can use the full day if it has already waited through two calendar days.
      const late = addDays(date, -2);
      if (catchUpMinutes && (!practice || practice.due > late)) {
        practice = suggestPractice(plan, date, available, nextPractice, lastUsed, remaining)
          .find(p => p.minutes <= remaining && p.due <= late) ?? practice;
      }
    }
    if (practice) {
      remaining -= practice.minutes;
      notePractice(practice.kind, date, practice.topics.map(t => t.topic.id));
    }

    const first = due[0];
    const otherTrack = first && due.find(t => t.status !== first.status);
    const ordered = otherTrack && first.minutes + otherTrack.minutes <= remaining ?
      [first, otherTrack, ...due.filter(t => t !== first && t !== otherTrack)] : due;
    const recalls = ordered.filter(t => {
      if (t.minutes > remaining) return false;
      remaining -= t.minutes;
      placed.add(t.topic.id);
      return true;
    });
    return { date, budget, recalls, practice, doneMinutes, plannedMinutes: Math.max(0, budget - doneMinutes - remaining), waiting: due.length - recalls.length };
  });
}

export function recallInterval(topic: PlannedTopic, rating: RecallRating, date: string, examDate: string) {
  const last = topic.lastReview;
  const span = last ? Math.max(1, Math.min(last.interval, daysBetween(last.date, date))) : 0;
  const earlier = topic.status === "running";
  const suggested = {
    forgot: 1,
    partial: Math.max(2, Math.min(4, Math.floor(span / 2))),
    recalled: Math.max(earlier ? 2 : 3, span * 2),
    fluent: Math.max(earlier ? 4 : 5, Math.ceil(span * 2.6)),
  }[rating];
  const horizon = examDate > date ? Math.max(1, Math.floor(daysBetween(date, examDate) / 2)) : 90;
  return Math.min(90, suggested, horizon);
}

export function logRevisionSession(data: Readonly<AppData>, date: string, result: RevisionSessionResult): string {
  const plan = data.revisionPlan;
  const today = buildRevisionSchedule(data, date, 1)[0];
  if (!plan || !today) throw new Error("Start your revision plan first.");
  const gap = result.gap.trim();
  if (result.kind === "recall") {
    const task = today.recalls.find(t => t.topic.id === result.topicId);
    if (!task) throw new Error("This recall is no longer in today's plan.");
    const { settings } = data;
    const examDate = settings.examType === "State PSC" ? settings.statePscDate ?? "" :
      plan.phase === "Mains" ? settings.mainsDate : settings.prelimsDate;
    const interval = recallInterval(task, result.rating, date, examDate);
    plan.reviews.push({ topicId: task.topic.id, date, rating: result.rating, interval, minutes: task.minutes, gap });
    return addDays(date, interval);
  }
  const practice = today.practice;
  if (practice?.kind !== result.kind) throw new Error("This practice is no longer in today's plan.");
  const repairTopic = result.repairTopicId && plannedTopics(data, date).find(t => t.topic.id === result.repairTopicId);
  if (result.repairTopicId && !repairTopic) throw new Error("Choose an active topic to retest.");
  plan.practice.push({
    kind: practice.kind, date, topicIds: practice.topics.map(t => t.topic.id),
    minutes: practice.minutes, gap, ...(repairTopic ? { repairTopicId: repairTopic.topic.id } : {}),
  });
  return repairTopic ? (repairTopic.due < addDays(date, 1) ? repairTopic.due : addDays(date, 1)) : "";
}
