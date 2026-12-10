import type { AppData, Revision } from "../types";
import { addDays, dateKey, uid } from "./date";

export const defaultSpacedRepetition = { enabled: false, days: 7, mode: "preset" as const };
export const presetReviewDays = [1, 7, 14, 30, 90] as const;
export const validRepetitionDays = (days: number) => Number.isInteger(days) && days >= 1 && days <= 365;
export const validPresetStep = (step: number) => Number.isInteger(step) && step >= 0 && step < presetReviewDays.length;

type Repetition = NonNullable<AppData["settings"]["spacedRepetition"]>;
type FollowUp = { dueDate: string; repetitionStep?: number; record?: Revision };

function repeatDate(repetition: Repetition, revision: Revision): FollowUp | undefined {
  const step = (repetition.mode || "custom") === "preset" ? (revision.repetitionStep ?? -1) + 1 : undefined;
  if (step !== undefined && step >= presetReviewDays.length) return;
  const interval = step === undefined ? repetition.days : presetReviewDays[step] - (step ? presetReviewDays[step - 1] : 0);
  return {
    dueDate: addDays(revision.completedDate, interval),
    ...(step === undefined ? {} : { repetitionStep: step }),
  };
}

function queueRepeat(data: AppData, revision: Revision, followUp: FollowUp): { created: boolean; next: Revision } {
  const { dueDate, repetitionStep } = followUp;
  const existing = followUp.record;
  if (existing) {
    if (!existing.repeatOf && existing.repetitionStep === undefined && existing.dueDate === dueDate) {
      existing.repeatOf = revision.id;
      if (repetitionStep !== undefined) existing.repetitionStep = repetitionStep;
    }
    return { created: false, next: existing };
  }
  const next: Revision = {
    id: uid(), subjectId: revision.subjectId, topicId: revision.topicId,
    dueDate, completedDate: "", stage: revision.stage, notes: revision.notes,
    repeatOf: revision.id, demo: false,
    ...(repetitionStep === undefined ? {} : { repetitionStep }),
  };
  data.revisions.push(next);
  return { created: true, next };
}

export function suggestRevisionFollowUp(data: Readonly<AppData>, revision: Revision, earliestDay = dateKey()): FollowUp | undefined {
  if (!revision.completedDate || !revision.subjectId || !revision.topicId) return;
  const linked = data.revisions.find(r => r.repeatOf === revision.id);
  if (linked) return { dueDate: linked.dueDate, record: linked };

  const related = data.revisions.filter(r => r.id !== revision.id && r.subjectId === revision.subjectId && r.topicId === revision.topicId);
  if (related.some(r => r.completedDate > revision.completedDate)) return;
  const pending = related.filter(r => !r.completedDate && r.dueDate >= revision.completedDate)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const proposal = repeatDate(data.settings.spacedRepetition || defaultSpacedRepetition, revision);
  if (pending) return { ...proposal, dueDate: pending.dueDate, record: pending };
  if (proposal) return { ...proposal, dueDate: proposal.dueDate < earliestDay ? earliestDay : proposal.dueDate };
}

export function scheduleRevisionFollowUp(data: AppData, id: string, today = dateKey()) {
  const revision = data.revisions.find(r => r.id === id);
  if (!revision) return;
  const suggestion = suggestRevisionFollowUp(data, revision, today);
  if (!suggestion || suggestion.record?.completedDate) return;
  if (suggestion.record) return { created: false, next: suggestion.record };
  return queueRepeat(data, revision, suggestion);
}

export function completeRevision(
  data: AppData,
  id: string,
  completedDate = dateKey(),
): { completed: boolean; created: boolean; next?: Revision } {
  const revision = data.revisions.find(r => r.id === id);
  if (!revision || revision.completedDate) return { completed: false, created: false };
  const repetition = data.settings.spacedRepetition || defaultSpacedRepetition;
  // Older enabled preferences continue to use the saved custom interval.
  const mode = repetition.mode || "custom";
  if (mode !== "preset" && mode !== "custom") throw new Error("Choose a preset or custom repetition interval.");
  if (revision.repetitionStep !== undefined && !validPresetStep(revision.repetitionStep))
    throw new Error("Invalid preset review step.");
  if (repetition.enabled && !validRepetitionDays(repetition.days))
    throw new Error("Use a whole number from 1 to 365 days for spaced repetition.");

  revision.completedDate = completedDate;
  revision.demo = false;
  const topic = data.topics.find(t => t.id === revision.topicId);
  if (topic) {
    topic.demo = false;
    topic.revisionStage = revision.stage;
    topic.status = "Completed";
    topic.statusHistory.push({ date: completedDate, status: "Completed" });
  }
  if (!repetition.enabled) return { completed: true, created: false };

  // On-time reviews land on days 1, 7, 14, 30, 90. Late reviews shift subsequent dates forward.
  const proposal = suggestRevisionFollowUp(data, revision, revision.completedDate);
  return proposal ? { completed: true, ...queueRepeat(data, revision, proposal) } : { completed: true, created: false };
}
