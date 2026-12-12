import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, BookOpen, CalendarDays, Check, RotateCcw, Trash2 } from "lucide-react";
import { useData } from "../hooks/useData";
import { useToday } from "../hooks/useToday";
import { recallRatings, type RecallRating, type Revision } from "../types";
import { validDate } from "../services/validation";
import { addDays, dateKey, prettyDate, uid } from "../utils/date";
import { recallOptions } from "../utils/adaptiveRevision";
import {
  completeRevision, logCompletedRevision, nextScheduledRevision, previewRevision, removeRevision,
  reviewForLog, revisionCheckpoints, revisionMinutes, revisionSource, scheduleRevision,
  type RevisionBooking, type ReviewOutcome,
} from "../utils/revision";
import { Badge, ConfirmDialog, Modal } from "./ui";
import "../revision-planner.css";

const fullDate = (date: string) => prettyDate(date, { day: "numeric", month: "short", year: "numeric" });

export function RevisionEditor({ record, preset, revisionMode, onClose }: {
  record?: Revision;
  preset?: Record<string, unknown>;
  revisionMode?: "schedule" | "complete";
  onClose: () => void;
}) {
  const { data, updateRevisionPlan, notify, setEditor, toast } = useData();
  const today = useToday();
  const id = useRef(uid());
  const current = record && data.revisions.find(r => r.id === record.id);
  const history = !!current?.completedDate;
  const [mode, setMode] = useState(revisionMode ?? (preset?.completedDate ? "complete" : "schedule"));
  const [subjectId, setSubjectId] = useState(String(record?.subjectId || preset?.subjectId || ""));
  const [topicId, setTopicId] = useState(String(record?.topicId || preset?.topicId || ""));
  const [dueDate, setDueDate] = useState(String(record?.dueDate || preset?.dueDate || today));
  const [completedDate, setCompletedDate] = useState(String(current?.completedDate || preset?.completedDate || today));
  const [rating, setRating] = useState<RecallRating>();
  const [minutes, setMinutes] = useState<string>();
  const [gap, setGap] = useState(current?.review?.gap ?? "");
  const [notes, setNotes] = useState(String(record?.notes ?? preset?.notes ?? ""));
  const [override, setOverride] = useState<string>();
  const [confirm, setConfirm] = useState<"discard" | "delete">();
  const [saveFailed, setSaveFailed] = useState(false);
  const initial = useRef(JSON.stringify({ mode, subjectId, topicId, dueDate, completedDate, rating, minutes, gap, notes, override }));
  const dirty = initial.current !== JSON.stringify({ mode, subjectId, topicId, dueDate, completedDate, rating, minutes, gap, notes, override });
  const close = () => dirty ? setConfirm("discard") : onClose();

  const source = revisionSource(data, topicId);
  const validTopic = !!source.topic && source.topic.subjectId === subjectId;
  const booking: RevisionBooking = { id: current?.id, subjectId, topicId, dueDate, notes };
  const prior = topicId && nextScheduledRevision(data, topicId);
  const target = current
    ? { ...current, subjectId, topicId }
    : reviewForLog(data, { ...booking, id: id.current }, completedDate);
  const step = revisionCheckpoints[target.cycleStep ?? 0];
  const usedMinutes = minutes ?? String(revisionMinutes(target));
  const outcome: ReviewOutcome = { date: completedDate, rating, minutes: Number(usedMinutes), gap, nextDate: override };
  const validCompletionDate = validDate(completedDate) && completedDate <= today;
  const preview = validTopic && validCompletionDate && rating
    ? previewRevision(data, target, { ...outcome, nextDate: undefined }) : undefined;
  const nextDate = preview?.historical ? preview.dueDate : override ?? preview?.dueDate;
  const validNext = !!preview && (preview.historical || (!!nextDate && validDate(nextDate) && nextDate > completedDate));
  const validMinutes = usedMinutes !== "" && Number.isInteger(Number(usedMinutes)) && Number(usedMinutes) >= 1 && Number(usedMinutes) <= 240;
  const canSave = history || (validTopic && (mode === "schedule" ? validDate(dueDate) : validCompletionDate && !!rating && validMinutes && validNext));
  const title = history ? "Completed revision" : mode === "complete" ? current ? "Complete revision" : "Log completed revision" : current ? "Reschedule revision" : "Schedule revision";

  const changeSubject = (value: string) => { setSubjectId(value); setTopicId(""); setRating(undefined); setMinutes(undefined); setOverride(undefined); };
  const changeTopic = (value: string) => { setTopicId(value); setRating(undefined); setMinutes(undefined); setOverride(undefined); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    let message = "";
    const ok = updateRevisionPlan((_, workspace) => {
      if (history && current) {
        const saved = workspace.revisions.find(r => r.id === current.id && r.completedDate);
        if (!saved) throw new Error("This review is no longer in your history.");
        saved.notes = notes;
        if (saved.review) saved.review.gap = gap.trim();
        else if (gap.trim()) saved.review = { gap: gap.trim() };
        message = "Revision notes saved.";
      } else if (mode === "schedule") {
        const saved = scheduleRevision(workspace, { ...booking, notes: current || notes ? notes : undefined });
        message = `Review scheduled for ${fullDate(saved.dueDate)}.`;
      } else {
        const review = { ...outcome, nextDate: preview?.historical ? undefined : override };
        let saved;
        if (current) {
          if (!current.topicId || !current.subjectId) scheduleRevision(workspace, { ...booking, dueDate: current.dueDate });
          saved = completeRevision(workspace, current.id, review, dateKey());
        } else {
          saved = logCompletedRevision(workspace, { ...booking, id: id.current, notes: notes || undefined }, review, dateKey());
        }
        message = saved.next ? `Revision completed. Next review scheduled for ${fullDate(saved.next.dueDate)}.` : "Revision saved in your history.";
      }
    });
    if (ok) { notify(message); onClose(); }
    else setSaveFailed(true);
  };
  const remove = () => {
    if (!current) return;
    if (updateRevisionPlan((_, workspace) => removeRevision(workspace, current.id))) {
      notify("Revision removed.");
      onClose();
    } else setSaveFailed(true);
  };
  const sourceName = source.chapter && source.chapter.id !== topicId ? `${source.subject?.name} · ${source.chapter.name}` : source.subject?.name;

  return <>
    <Modal title={title} onClose={close} wide className="revision-editor">
      <form onSubmit={submit}>
        <div className="modal-body revision-editor-body">
          {!history && <div className="rp-mode" role="group" aria-label="Revision entry mode">
            <button type="button" aria-pressed={mode === "schedule"} onClick={() => setMode("schedule")}><CalendarDays size={16} />Schedule</button>
            <button type="button" aria-pressed={mode === "complete"} onClick={() => setMode("complete")}><Check size={16} />Complete</button>
          </div>}
          {(current?.topicId && current.subjectId) || history ? <div className="rp-editor-topic">
            <div><h3>{source.topic?.name || "Saved revision"}</h3><p>{sourceName}</p></div>
            <Badge tone={history ? "green" : "blue"}>{history ? "Completed" : step.label}</Badge>
          </div> : <div className="rp-fields">
            <label>Subject<select aria-label="Revision subject" value={subjectId} onChange={e => changeSubject(e.target.value)} required>
              <option value="">Choose a subject</option>
              {[...data.subjects].sort((a, b) => a.name.localeCompare(b.name)).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></label>
            <label>Chapter / topic<select aria-label="Revision topic" value={topicId} onChange={e => changeTopic(e.target.value)} required disabled={!subjectId}>
              <option value="">Choose a chapter or topic</option>
              {data.topics.filter(t => t.subjectId === subjectId).map(t => {
                const parentId = data.revisionPlan?.topics.find(s => s.topicId === t.id)?.chapterId || t.parentId;
                const parent = data.topics.find(p => p.id === parentId);
                return <option key={t.id} value={t.id}>{parent ? `${parent.name} › ${t.name}` : t.name}</option>;
              })}
            </select></label>
          </div>}
          {topicId && <div className="rp-reference"><BookOpen size={18} />
            <div><strong>{source.book || "Reference book or notes"}</strong><span>{source.book ? source.pages || source.chapter?.name || "Use your chosen source after recall." : "Add a source in Subjects & settings."}</span></div>
          </div>}
          {history && current ? <>
            <div className="rp-history-facts">
              <div><small>Completed</small><strong>{fullDate(current.completedDate)}</strong></div>
              <div><small>Recall result</small><strong>{current.review?.rating ? recallOptions[current.review.rating].label : "Unrated"}</strong></div>
              <div><small>Minutes</small><strong>{current.review?.minutes ?? "—"}</strong></div>
            </div>
            {prior && <div className="rp-next-preview"><div><small>Current next review</small><strong>{fullDate(prior.dueDate)}</strong></div>
              <button type="button" className="btn secondary small-btn" onClick={() => setEditor({ collection: "revisions", record: prior, revisionMode: "complete" })}>Open review <ArrowRight size={14} /></button></div>}
            <label>Gaps or mistakes<textarea value={gap} onChange={e => setGap(e.target.value)} maxLength={1000} rows={3} /></label>
            <label>Revision notes<textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} /></label>
          </> : mode === "schedule" ? <>
            <label>Review date<input type="date" aria-label="Scheduled review date" value={dueDate} onChange={e => setDueDate(e.target.value)} required /></label>
            {!current && prior && <p className="form-note">This topic already has a review on {fullDate(prior.dueDate)}. Saving updates that booking.</p>}
            <label>Revision focus <small>(optional)</small><textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} placeholder="Pages, questions or concepts to cover" /></label>
          </> : <>
            <div className="rp-recall-instructions">
              <div className="rp-section-title"><RotateCcw size={17} /><strong>{step.label} · {step.name}</strong></div>
              <p>{step.method}</p>
              {source.prompt && <p className="rp-prompt">Your recall question — {source.prompt}</p>}
              {target.notes && <p className="small">Review focus — {target.notes}</p>}
              {target.repair && <p className="rp-repair">Focus on — {target.repair}</p>}
            </div>
            <div className="rp-fields">
              <label>Completion date<input type="date" aria-label="Completion date" value={completedDate} max={today} required onChange={e => { setCompletedDate(e.target.value); setOverride(undefined); }} /></label>
              <label>Minutes spent<input type="number" aria-label="Minutes spent" min={1} max={240} step={1} required value={usedMinutes} onChange={e => setMinutes(e.target.value)} /></label>
            </div>
            {current && current.dueDate > today && <p className="small muted">Scheduled for {fullDate(current.dueDate)}. Your next review will use the date you actually revise.</p>}
            <fieldset className="rp-rating-fieldset">
              <legend>How well did you recall it on your first closed-book attempt?</legend>
              <div className="rp-ratings">{recallRatings.map(value => <label className={`rp-rating rp-rating-${value}`} key={value}>
                <input type="radio" name="recall-rating" value={value} checked={rating === value} onChange={() => { setRating(value); setOverride(undefined); }} required />
                <div><strong>{recallOptions[value].label}</strong><small>{recallOptions[value].hint}</small></div>
              </label>)}</div>
            </fieldset>
            {preview ? <div className="rp-next-preview" role="status">
              <div><small>{preview.historical ? "Current next review" : "Next review will be scheduled"}</small><strong>{nextDate && validDate(nextDate) ? fullDate(nextDate) : "Choose a date"}</strong>
                {!preview.historical && <span>{revisionCheckpoints[preview.nextStep].label} · {revisionCheckpoints[preview.nextStep].name}</span>}
              </div>
              {!preview.historical && <div className="rp-next-adjust">
                <label>Next review date<input type="date" aria-label="Next review date" value={nextDate ?? ""} min={addDays(completedDate, 1)} required onChange={e => setOverride(e.target.value)} /></label>
                {override !== undefined && <button type="button" className="text-btn" onClick={() => setOverride(undefined)}>Use suggested date</button>}
              </div>}
              {preview.historical && <p className="small">This earlier review will join your history.</p>}
              {!preview.historical && preview.sameDay && <p className="small">Same-day reinforcement counts as one spacing checkpoint.</p>}
              {!preview.historical && preview.booked && <p className="small">Your existing booking will be reused.</p>}
              {!preview.historical && preview.booked && preview.estimated !== preview.dueDate &&
                <p className="small">Recall-based date {fullDate(preview.estimated)}. <button type="button" className="text-btn" onClick={() => setOverride(preview.estimated)}>Use this date</button></p>}
            </div> : <p className="form-note">Choose a recall rating to calculate and schedule your next review.</p>}
            <label>Gaps to repair <small>(optional)</small><textarea aria-label="Gaps to repair" maxLength={1000} rows={2} value={gap} onChange={e => setGap(e.target.value)} placeholder="Record the facts or concepts you missed." /></label>
          </>}
          {saveFailed && <p className="rp-save-error" role="alert">{toast || "Saving failed. Try again."}</p>}
        </div>
        <div className="modal-foot rp-editor-footer">
          {current && <button type="button" className="btn secondary rp-remove" onClick={() => setConfirm("delete")}><Trash2 size={15} />Remove</button>}
          {!history && mode === "complete" && preview && nextDate && validDate(nextDate) && <div className="rp-footer-date">
            <small>Next review</small><strong>{fullDate(nextDate)}</strong>
          </div>}
          <button type="button" className="btn secondary" onClick={close}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!canSave}>
            {history ? "Save notes" : mode === "complete" ? <><Check size={17} />Complete & schedule next</> : <><CalendarDays size={17} />Save schedule</>}
          </button>
        </div>
      </form>
    </Modal>
    {confirm === "discard" && <ConfirmDialog title="Discard unsaved changes?" text="You can keep editing or discard this draft." label="Discard changes" cancelLabel="Keep editing" onClose={() => setConfirm(undefined)} onConfirm={onClose} />}
    {confirm === "delete" && <ConfirmDialog title={history ? "Remove this completed revision?" : "Remove this scheduled review?"}
      text={history ? "This removes the selected history entry. Any pending review stays on your schedule." : "This removes the booking. If it is the last scheduled review for an enrolled topic, that topic is paused until you resume it."}
      label="Remove revision" danger onClose={() => setConfirm(undefined)} onConfirm={remove} />}
  </>;
}
