import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Check, Clock3, ListChecks, PencilRuler } from "lucide-react";
import { useData } from "../hooks/useData";
import type { RevisionPlan } from "../types";
import { logRevisionPractice, practiceLabels, type PlannedPractice } from "../utils/adaptiveRevision";
import { dateKey, prettyDate } from "../utils/date";
import { Badge, Modal } from "./ui";

const officialPapers = "https://www.upsc.gov.in/exam-documents/question-papers/";

export function RevisionPracticeCard({ task, phase, today }: {
  task: PlannedPractice; phase: RevisionPlan["phase"]; today: string;
}) {
  const { data } = useData();
  const [open, setOpen] = useState(false);
  const focus = task.topics[0];
  const stateExam = data.settings.examType === "State PSC";
  const chapter = task.kind === "mixed" && focus.chapter && task.topics.every(t => t.chapter?.id === focus.chapter?.id) ? focus.chapter : undefined;
  const title = task.kind === "mock" ? `${task.fullLength ? "Full-length" : "Sectional"} mock`
    : chapter ? `Mixed review · ${chapter.name}` : practiceLabels[task.kind];
  const instruction = task.kind === "mixed"
    ? "Alternate short questions across the topics. Explain the differences and connections from memory, then check the sources."
    : task.kind === "pyq" ? phase === "Prelims"
      ? "Attempt 5–10 previous-year questions closed-book. Review every miss and guess."
      : "Attempt a previous-year written question, then check its demand, reasoning and evidence."
    : task.fullLength
      ? `Simulate one timed paper (${phase === "Prelims" ? 120 : 180} min) and spend 30 minutes analysing mistakes.`
      : phase === "Prelims" ? "Use 15 minutes for a timed sectional set and 10 minutes for error analysis."
        : "Write two timed answers in 20 minutes and spend 10 minutes checking structure and coverage.";
  return <article className="card rp-practice-card">
    <div className="rp-card-heading"><div className="rp-section-title">{task.kind === "mock" ? <PencilRuler size={18} /> : <ListChecks size={18} />}<h3>Suggested practice</h3></div>
      <Badge tone="purple">{task.minutes} min</Badge></div>
    <h4>{title}</h4>
    <p>{instruction}</p>
    <ul className="rp-practice-topics">{task.topics.map(t => <li key={t.topic.id}>
      <strong>{t.topic.name}</strong><small>{t.subject.name}{t.book && ` · ${t.book}`}{t.pages && ` · ${t.pages}`}</small>
    </li>)}</ul>
    <p className="small muted"><Clock3 size={13} /> Practice due {prettyDate(task.due)}</p>
    <div className="rp-practice-actions">
      {task.kind === "pyq" && (phase === "Prelims" || stateExam) && <Link className="btn secondary small-btn" to={`/pyqs?revision=${encodeURIComponent(focus.topic.id)}`}>Open PYQs</Link>}
      {task.kind === "mock" && phase === "Prelims" && !stateExam && <Link className="btn secondary small-btn" to={`/tests/prelims/${task.fullLength ? "full-length" : focus.subject.stage === "CSAT" ? "csat" : "sectional"}`}>Open mock tests</Link>}
      {task.kind === "mock" && stateExam && <Link className="btn secondary small-btn" to={`/pyqs?revision=${encodeURIComponent(focus.topic.id)}`}>Open timed practice</Link>}
      {task.kind !== "mixed" && phase === "Mains" && !stateExam && <a className="btn secondary small-btn" href={officialPapers} target="_blank" rel="noreferrer">UPSC Mains papers</a>}
      <button type="button" className="btn primary small-btn" onClick={() => setOpen(true)}><Check size={15} />Log practice</button>
    </div>
    {open && <PracticeLog task={task} title={title} today={today} onClose={() => setOpen(false)} />}
  </article>;
}

function PracticeLog({ task, title, today, onClose }: { task: PlannedPractice; title: string; today: string; onClose: () => void }) {
  const { data, updateRevisionPlan, notify, toast } = useData();
  const [date, setDate] = useState(today);
  const [minutes, setMinutes] = useState(String(task.minutes));
  const [gap, setGap] = useState("");
  const [repairs, setRepairs] = useState<string[]>([]);
  const [attempted, setAttempted] = useState("");
  const [correct, setCorrect] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const start = data.revisionPlan?.startedOn || "";
  const counts = attempted !== "" || correct !== "";
  const validCounts = !counts || (attempted !== "" && correct !== "" && Number.isInteger(+attempted) && +attempted >= 0 && +attempted <= 1000 && Number.isInteger(+correct) && +correct >= 0 && +correct <= +attempted);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!validCounts) return;
    const ok = updateRevisionPlan((_, workspace) => logRevisionPractice(workspace, task, {
      date, minutes: Number(minutes), gap, repairTopicIds: repairs,
      ...(counts ? { attempted: Number(attempted), correct: Number(correct) } : {}),
    }, dateKey()));
    if (ok) {
      notify(repairs.length ? "Practice saved. Selected topics have an earlier repair review." : "Practice saved.");
      onClose();
    } else setSaveFailed(true);
  };
  return <Modal title={`Log ${title.toLowerCase()}`} wide className="revision-editor" onClose={onClose}>
    <form onSubmit={submit}>
      <div className="modal-body revision-editor-body">
        <div className="rp-fields">
          <label>Practice date<input type="date" required min={start} max={today} value={date} onChange={e => setDate(e.target.value)} /></label>
          <label>Minutes spent<input type="number" min={1} max={240} required step={1} value={minutes} onChange={e => setMinutes(e.target.value)} /></label>
        </div>
        {task.kind !== "mixed" && <div className="rp-fields">
          <label>Questions attempted <small>(optional)</small><input type="number" min={0} max={1000} step={1} value={attempted} onChange={e => setAttempted(e.target.value)} /></label>
          <label>Correct answers <small>(optional)</small><input type="number" min={0} max={attempted || 1000} step={1} value={correct} onChange={e => setCorrect(e.target.value)} /></label>
        </div>}
        <fieldset className="rp-practice-repairs">
          <legend>Topics needing another attempt</legend>
          {task.topics.map(t => <label key={t.topic.id}><input type="checkbox" checked={repairs.includes(t.topic.id)} onChange={e => {
            const checked = e.target.checked;
            setRepairs(old => checked ? [...old, t.topic.id] : old.filter(id => id !== t.topic.id));
          }} />{t.topic.name}</label>)}
          <p className="small muted">Each selected topic gets a repair review due by the day after practice.</p>
        </fieldset>
        <label>Errors and lessons<textarea rows={3} maxLength={1000} value={gap} onChange={e => setGap(e.target.value)} placeholder="Missed facts, uncertain guesses or slow answers" /></label>
        {saveFailed && <p className="rp-save-error" role="alert">{toast || "Saving failed. Try again."}</p>}
      </div>
      <div className="modal-foot"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button type="submit" className="btn primary" disabled={!validCounts}>Save practice</button></div>
    </form>
  </Modal>;
}
