import { revisionCompletionItems, type AppData, type RevisionPlan, type RevisionPlanSubject, type RevisionPlanTopic, type RevisionSubjectCompletion, type Stage, type Topic } from "../types";
import { uid } from "./date";

export const outlineNameLimit = 160;
const nameKey = (name: string) => name.trim().normalize("NFKC").toLowerCase();

export function revisionCompletionCount(completion?: RevisionSubjectCompletion) {
  return revisionCompletionItems.filter(([id]) => completion?.[id] === true).length;
}

export function revisionSubjectStatus(completion?: RevisionSubjectCompletion): RevisionPlanSubject["status"] {
  return revisionCompletionCount(completion) === revisionCompletionItems.length ? "completed" : "running";
}

function outlineName(name: string) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > outlineNameLimit) throw new Error(`Enter a name of 1–${outlineNameLimit} characters.`);
  return trimmed;
}

export function addRevisionSubject(
  plan: RevisionPlan, workspace: AppData, name: string, stage: Stage,
  book: string, completion: RevisionSubjectCompletion,
) {
  const title = outlineName(name);
  if (workspace.subjects.some(s => nameKey(s.name) === nameKey(title)))
    throw new Error("That subject already exists. Choose it from the subject list.");
  const id = uid();
  workspace.subjects.push({ id, name: title, stage, paper: "", color: "#3158eb", priority: 3, targetAllocation: 5 });
  plan.subjects.push({ subjectId: id, status: revisionSubjectStatus(completion), book: book.trim(), completion });
  return id;
}

function newTopic(subjectId: string, name: string, parentId: string | null, today: string, ready = false): Topic {
  const status = ready ? "Completed" : "Not Started";
  return {
    id: uid(), subjectId, parentId, name, status, importance: 3, notes: "", createdAt: today,
    revisionStage: ready ? "First learning" : "New topic", statusHistory: [{ date: today, status }],
  };
}

export function addRevisionChapter(plan: RevisionPlan, workspace: AppData, subjectId: string, name: string, today: string) {
  if (!plan.subjects.some(s => s.subjectId === subjectId)) throw new Error("Save the subject before adding a chapter.");
  const title = outlineName(name);
  const existing = workspace.topics.find(t => t.subjectId === subjectId && !t.parentId && nameKey(t.name) === nameKey(title));
  const chapter = existing ?? newTopic(subjectId, title, null, today);
  const entry = plan.topics.find(t => t.topicId === chapter.id);
  if (entry?.isChapter) throw new Error("This chapter is already in the revision plan.");
  if (entry?.chapterId) throw new Error("Move the existing topic out of its chapter before using it as a chapter.");
  if (!existing) workspace.topics.push(chapter);
  if (entry) entry.isChapter = true;
  else plan.topics.push({ topicId: chapter.id, addedOn: today, isChapter: true, paused: true });
  return chapter.id;
}

export function addRevisionTopics(plan: RevisionPlan, workspace: AppData, chapterId: string, names: string, today: string, ready: boolean) {
  const chapter = workspace.topics.find(t => t.id === chapterId);
  if (!chapter || !plan.topics.some(t => t.topicId === chapterId && t.isChapter))
    throw new Error("Choose a revision chapter before adding topics.");
  const staged = new Set(plan.topics.filter(t => t.chapterId === chapterId).map(t => t.topicId));
  const known = new Set(workspace.topics.filter(t => t.parentId === chapterId || staged.has(t.id)).map(t => nameKey(t.name)));
  const titles = names.split(/\r?\n/).filter(line => line.trim()).map(outlineName);
  if (!titles.length) throw new Error("Enter at least one topic name.");
  for (const title of titles) {
    const key = nameKey(title);
    if (known.has(key)) throw new Error(`“${title}” is already listed in this chapter or in your entry.`);
    known.add(key);
  }
  for (const title of titles) {
    const topic = newTopic(chapter.subjectId, title, chapterId, today, ready);
    workspace.topics.push(topic);
    plan.topics.push({ topicId: topic.id, chapterId, addedOn: today, paused: !ready });
  }
  return titles.length;
}

export function setRevisionReady(entry: RevisionPlanTopic, ready: boolean, today: string) {
  if (entry.paused && ready) entry.addedOn = today;
  entry.paused = !ready;
}

export function saveRevisionOutlineItem(plan: RevisionPlan, workspace: AppData, id: string, today: string, details: {
  name: string; book: string; pages: string; prompt: string; theme: string; chapterId: string; ready: boolean;
}) {
  const entry = plan.topics.find(t => t.topicId === id);
  const topic = workspace.topics.find(t => t.id === id);
  if (!entry || !topic) throw new Error("This item is no longer in the revision plan.");
  const name = outlineName(details.name);
  const chapterId = details.chapterId || undefined;
  if (nameKey(name) !== nameKey(topic.name) || chapterId !== entry.chapterId) {
    const siblings = new Set(plan.topics.filter(t => t.isChapter === entry.isChapter && t.chapterId === chapterId).map(t => t.topicId));
    if (workspace.topics.some(t => t.id !== id && t.subjectId === topic.subjectId && siblings.has(t.id) && nameKey(t.name) === nameKey(name)))
      throw new Error("An item with that name already exists in this part of the plan.");
  }
  topic.name = name;
  Object.assign(entry, {
    book: details.book.trim(), pages: details.pages.trim(), prompt: details.prompt.trim(), theme: details.theme.trim(),
  });
  if (chapterId) entry.chapterId = chapterId;
  else delete entry.chapterId;
  setRevisionReady(entry, details.ready, today);
}
