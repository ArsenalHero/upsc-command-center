import { validateMechanical, type MechanicalWorkspace } from "../utils/mechanical";
import {
  createContext,
  useContext,
  useRef,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from "react";
import type {
  AppData,
  Collection,
  Entity,
  Settings,
  StudySession,
  PYQRecord,
  PYQDraft,
  PrelimsWorkspace,
  LectureWorkspace,
  BookWorkspace,
  AppearanceSettings,
  RevisionPlan,
  Revision,
} from "../types";
import {
  LocalStorageRepository,
  type DataRepository,
} from "../services/repository";
import {
  validateData,
  validateEntity,
  validatePYQDraft,
  validatePrelims,
} from "../services/validation";
import { createEmptyData } from "../data/defaults";
import { createDemoData } from "../data/demo";
import { dateKey, prettyDate, uid } from "../utils/date";
import { completeRevision, createRevisionPlan, logCompletedRevision, prepareRevisionWorkspace, removeRevision, scheduleRevision } from "../utils/revision";
import { normalizeAppearance } from "../utils/appearance";
import { useAppearance } from "./useAppearance";
const guestRepository = new LocalStorageRepository();

interface Editor {
  collection: Collection;
  record?: Entity;
  preset?: Record<string, unknown>;
  revisionMode?: "schedule" | "complete";
}
interface DataContextValue {
  data: AppData;
  error: string;
  toast: string;
  editor: Editor | null;
  setEditor: (e: Editor | null) => void;
  notify: (text: string) => void;
  saveRecord: (c: Collection, r: Entity) => boolean;
  deleteRecord: (c: Collection, id: string) => void;
  updateSettings: (s: Settings) => boolean;
  updateAppearance: (patch: Partial<AppearanceSettings>, mode?: Settings["theme"]) => boolean;
  replaceData: (d: AppData) => void;
  loadDemo: () => void;
  clearDemo: () => void;
  reset: () => void;
  setTopicStatus: (id: string, status: import("../types").TopicStatus) => void;
  savePYQDraft: (draft: PYQDraft | undefined) => boolean;
  submitPYQ: (record: PYQRecord, nextDraft: PYQDraft) => boolean;
  savePrelims: (workspace: PrelimsWorkspace, attempts?: PYQRecord[]) => boolean;
  saveLectures: (workspace: LectureWorkspace) => boolean;
  saveBooks: (workspace: BookWorkspace) => boolean;
  saveMechanical: (workspace: MechanicalWorkspace) => boolean;
  updateRevisionPlan: (change: (plan: RevisionPlan, workspace: AppData) => void) => boolean;
}
const Context = createContext<DataContextValue | null>(null);
export function DataProvider({
  children,
  repository = guestRepository,
}: {
  children: ReactNode;
  repository?: DataRepository;
}) {
  const [initial] = useState(() => {
    try {
      const loaded = repository.load();
      prepareRevisionWorkspace(loaded);
      return { data: loaded, error: "" };
    } catch (e) {
      return { data: createEmptyData(), error: (e as Error).message };
    }
  });
  const [data, setData] = useState(initial.data),
    [error, setError] = useState(initial.error),
    [toast, setToast] = useState(""),
    [editor, setEditor] = useState<Editor | null>(null);
  const ref = useRef(data);
  const { appearance, wallpaper, resolvedTheme } = useAppearance(data.settings);
  const notify = useCallback((t: string) => setToast(t), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const mode = data.settings.theme;
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.dataset.mode = mode;
  }, [data.settings.theme, resolvedTheme]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.palette = appearance.palette;
    root.dataset.wallpaper = !appearance.paused && wallpaper?.id || "none";
    root.style.setProperty("--wallpaper-image", wallpaper && !appearance.paused ? `url("${new URL(wallpaper.src, document.baseURI).href}")` : "none");
    root.style.setProperty("--wallpaper-visibility", String(appearance.visibility / 100));
    root.style.setProperty("--wallpaper-blur", `${appearance.blur}px`);
    root.style.setProperty("--wallpaper-position", appearance.position || "center");
    return () => {
      delete root.dataset.palette; delete root.dataset.wallpaper;
      ["--wallpaper-image", "--wallpaper-visibility", "--wallpaper-blur", "--wallpaper-position"].forEach(key => root.style.removeProperty(key));
    };
  }, [appearance.palette, appearance.visibility, appearance.blur, appearance.paused, appearance.position, wallpaper?.id]);
  const commit = useCallback(
    (mutate: (d: AppData) => void, fullValidation = false) => {
      try {
        const next = structuredClone(ref.current);
        mutate(next);
        if (fullValidation) validateData(next);
        repository.save(next);
        ref.current = next;
        setData(next);
        setError("");
        return true;
      } catch (e) {
        notify((e as Error).message);
        return false;
      }
    },
    [notify, repository],
  );
  const saveRecord = useCallback(
    (c: Collection, record: Entity) => {
      record = { ...record, demo: false } as Entity;
      try {
        validateEntity(c, record);
      } catch (e) {
        notify((e as Error).message);
        return false;
      }
      let notice = "Saved to your preparation workspace.";
      const ok = commit((d) => {
        if (c === "revisions") {
          const revision = record as Revision;
          const prior = d.revisions.find(r => r.id === revision.id);
          if (prior?.completedDate) {
            if (revision.completedDate !== prior.completedDate || revision.topicId !== prior.topicId || revision.subjectId !== prior.subjectId)
              throw new Error("Open the revision history to correct this completed record.");
            prior.notes = revision.notes;
          } else if (revision.completedDate) {
            const outcome = { date: revision.completedDate, rating: revision.review?.rating, minutes: revision.review?.minutes, gap: revision.review?.gap ?? "" };
            const saved = prior
              ? completeRevision(d, prior.id, outcome)
              : logCompletedRevision(d, revision, outcome);
            notice = saved.next ? `Revision completed. Next revision due ${prettyDate(saved.next.dueDate)}.` : "Revision completed.";
          } else {
            scheduleRevision(d, revision);
          }
          prepareRevisionWorkspace(d);
          return;
        }
        const list = d[c] as Entity[];
        const idx = list.findIndex((r) => r.id === record.id);
        if (idx >= 0) list[idx] = record;
        else list.push(record);
        if (c === "topics") {
          const t = record as AppData["topics"][number];
          const old = ref.current.topics.find((x) => x.id === t.id);
          if (!old || old.status !== t.status)
            t.statusHistory = [
              ...(old?.statusHistory || []),
              { date: dateKey(), status: t.status },
            ];
        }
        if (c === "sessions") {
          const s = record as StudySession;
          d.mcqs = d.mcqs.filter((m) => m.studySessionId !== s.id);
          if (
            s.questionsAttempted > 0 &&
            s.correct + s.incorrect === s.questionsAttempted
          )
            d.mcqs.push({
              id: s.id + "-mcq",
              date: s.date,
              subjectId: s.subjectId,
              topicId: s.topicId,
              stage: s.stage,
              difficulty: s.difficulty,
              seen: s.questionsAttempted,
              attempted: s.questionsAttempted,
              correct: s.correct,
              incorrect: s.incorrect,
              minutes: s.actualMinutes,
              errors: {},
              revisedErrors: 0,
              notes: s.problems,
              studySessionId: s.id,
            });
          const rid = s.id + "-revision";
          const previousSession = ref.current.sessions.find(r => r.id === s.id);
          const nextTopicId = s.subtopicId || s.topicId;
          const changedSchedule = !previousSession || previousSession.nextRevisionDate !== s.nextRevisionDate ||
            (previousSession.subtopicId || previousSession.topicId) !== nextTopicId ||
            previousSession.subjectId !== s.subjectId;
          if (changedSchedule) {
            let linked = d.revisions.find(r => r.id === rid);
            if (linked && !linked.completedDate && (!s.nextRevisionDate || linked.topicId !== nextTopicId)) {
              d.revisions = d.revisions.filter(r => r.id !== rid);
              linked = undefined;
            }
            if (s.nextRevisionDate && nextTopicId)
              scheduleRevision(d, {
                id: linked?.completedDate ? undefined : rid, subjectId: s.subjectId, topicId: nextTopicId,
                dueDate: s.nextRevisionDate, notes: s.notes || undefined,
              });
            prepareRevisionWorkspace(d);
          }
          d.tests = d.tests.filter((t) => t.studySessionId !== s.id);
          if (s.activity === "Mock Test")
            d.tests.push({
              id: s.id + "-test",
              date: s.date,
              name: `${d.subjects.find((x) => x.id === s.subjectId)?.name || "Study"} mock test`,
              seriesId: "",
              subjectId: s.subjectId,
              topicId: s.topicId,
              stage: s.stage,
              score: s.mockScore,
              maximum: s.maximumMarks,
              rank: 0,
              attempted: s.questionsAttempted,
              correct: s.correct,
              strongTopics: "",
              weakTopics: s.problems,
              errors: {},
              notes: s.notes,
              studySessionId: s.id,
            });
        }
      }, true);
      if (ok) {
        notify(notice);
        setEditor(null);
      }
      return ok;
    },
    [commit, notify],
  );
  const savePYQDraft = useCallback(
    (draft: PYQDraft | undefined) => {
      try {
        if (draft) validatePYQDraft(draft);
      } catch (e) {
        notify((e as Error).message);
        return false;
      }
      return commit((d) => {
        if (draft) d.pyqDraft = structuredClone(draft);
        else delete d.pyqDraft;
      });
    },
    [commit, notify],
  );
  const submitPYQ = useCallback(
    (record: PYQRecord, nextDraft: PYQDraft) => {
      try {
        validateEntity("pyqs", record);
        validatePYQDraft(nextDraft);
      } catch (e) {
        notify((e as Error).message);
        return false;
      }
      return commit((d) => {
        if (d.pyqs.some((p) => p.id === record.id))
          throw new Error(
            "This attempt is already saved. Resume the next question.",
          );
        d.pyqs.push({ ...record, demo: false });
        d.pyqDraft = structuredClone(nextDraft);
      }, true);
    },
    [commit, notify],
  );
  const savePrelims = useCallback((workspace: PrelimsWorkspace, attempts: PYQRecord[] = []) => {
    try { validatePrelims(workspace); attempts.forEach(r => validateEntity("pyqs", r)); }
    catch (e) { notify((e as Error).message); return false; }
    return commit(d => {
      d.prelims = structuredClone(workspace);
      for (const record of attempts) {
        const existing = d.pyqs.findIndex(r => r.id === record.id);
        if (existing < 0) d.pyqs.push({ ...record, demo: false });
        else if (d.pyqs[existing].attempt && record.attempt) {
          const old = d.pyqs[existing];
          d.pyqs[existing] = { ...old, conceptGap: record.conceptGap, revisionNeeded: record.revisionNeeded, attempt: { ...old.attempt!, notes: record.attempt.notes, confidence: record.attempt.confidence, errorType: record.attempt.errorType } };
        }
      }
    }, true);
  }, [commit, notify]);
  const saveLectures = useCallback((workspace: LectureWorkspace) => {
    const ok = commit(d => { d.lectures = structuredClone(workspace); }, true);
    if (ok) notify("Lecture progress saved.");
    return ok;
  }, [commit, notify]);
  const saveBooks = useCallback((workspace: BookWorkspace) => {
    const ok = commit(d => { d.books = structuredClone(workspace); }, true);
    if (ok) notify("Book progress saved.");
    return ok;
  }, [commit, notify]);
  const updateRevisionPlan = useCallback((change: (plan: RevisionPlan, workspace: AppData) => void) =>
    commit(d => {
      d.revisionPlan ??= createRevisionPlan();
      change(d.revisionPlan, d);
      prepareRevisionWorkspace(d);
    }, true), [commit]);
  const saveMechanical = useCallback((workspace: MechanicalWorkspace) => {
    try { validateMechanical(workspace); }
    catch (e) { notify((e as Error).message); return false; }
    return commit(d => { d.mechanical = structuredClone(workspace); }, true);
  }, [commit, notify]);
  const deleteRecord = useCallback(
    (c: Collection, id: string) => {
      const ok = commit((d) => {
        if (c === "revisions") removeRevision(d, id);
        else (d[c] as Entity[]) = (d[c] as Entity[]).filter((r) => r.id !== id);
        if (c === "sessions") {
          d.mcqs = d.mcqs.filter((m) => m.studySessionId !== id);
          d.tests = d.tests.filter((t) => t.studySessionId !== id);
          d.revisions = d.revisions.filter((r) => r.id !== id + "-revision" || !!r.completedDate);
          prepareRevisionWorkspace(d);
        }
      }, true);
      if (ok) notify("Record deleted.");
    },
    [commit, notify],
  );
  const updateSettings = useCallback(
    (s: Settings) =>
      commit((d) => {
        d.settings = s;
        d.subjects
          .filter(
            (x) =>
              x.stage === "Optional" &&
              (x.name === ref.current.settings.optional ||
                x.name === "Optional"),
          )
          .forEach((x) => (x.name = s.optional));
      }, true),
    [commit],
  );
  const updateAppearance = useCallback(
    (patch: Partial<AppearanceSettings>, mode?: Settings["theme"]) => commit(d => {
      d.settings.appearance = normalizeAppearance({ ...normalizeAppearance(d.settings.appearance), ...patch });
      if (mode) d.settings.theme = mode;
    }, true),
    [commit],
  );
  const replaceData = useCallback(
    (d: AppData) => {
      try {
        validateData(d);
        const next = structuredClone(d);
        prepareRevisionWorkspace(next);
        validateData(next);
        repository.save(next);
        ref.current = next;
        setData(next);
        setError("");
        notify("Your workspace is ready.");
      } catch (e) {
        notify((e as Error).message);
      }
    },
    [notify],
  );
  const clearDemo = () => {
    const ok = commit((d) => {
      for (const c of [
        "sessions",
        "mcqs",
        "tests",
        "answers",
        "essays",
        "ethics",
        "currentAffairs",
        "pyqs",
        "revisions",
        "resources",
        "catalog",
        "goals",
      ] as Collection[])
        (d[c] as Entity[]) = (d[c] as (Entity & { demo?: boolean })[]).filter(
          (r) => {
            const needed =
              (c === "resources" &&
                d.sessions.some((s) => s.resourceId === r.id)) ||
              (c === "catalog" && d.tests.some((t) => t.seriesId === r.id));
            if (needed) {
              r.demo = false;
              return true;
            }
            return !r.demo;
          },
        );
      if (d.demoDates) {
        if (d.settings.prelimsDate === d.demoDates.prelims)
          d.settings.prelimsDate = "";
        if (d.settings.mainsDate === d.demoDates.mains)
          d.settings.mainsDate = "";
        delete d.demoDates;
      }
      d.topics.forEach((t) => {
        t.statusHistory = t.statusHistory.filter((h) => !h.demo);
        if (t.demo) {
          t.status = "Not Started";
          t.revisionStage = "New topic";
          t.statusHistory = [{ date: dateKey(), status: "Not Started" }];
          t.notes = "";
          t.demo = false;
        } else if (!t.statusHistory.length) {
          t.statusHistory = [{ date: dateKey(), status: t.status }];
        }
      });
      prepareRevisionWorkspace(d);
    }, true);
    if (ok) notify("Fictional demo records cleared.");
  };
  const setTopicStatus = (
    id: string,
    status: import("../types").TopicStatus,
  ) => {
    commit((d) => {
      const t = d.topics.find((t) => t.id === id);
      if (t) {
        t.demo = false;
        t.status = status;
        t.statusHistory.push({ date: dateKey(), status });
        if (status === "Mastered") t.revisionStage = "Mastered";
      }
    }, true);
  };
  return (
    <Context.Provider
      value={{
        data,
        error,
        toast,
        editor,
        setEditor,
        notify,
        saveRecord,
        deleteRecord,
        updateSettings,
        updateAppearance,
        replaceData,
        loadDemo: () => replaceData(createDemoData()),
        clearDemo,
        reset: () => replaceData(createEmptyData()),
        setTopicStatus,
        savePYQDraft,
        submitPYQ,
        savePrelims,
        saveLectures,
        saveBooks,
        saveMechanical,
        updateRevisionPlan,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useData() {
  const c = useContext(Context);
  if (!c) throw new Error("DataProvider is missing.");
  return c;
}
