import { useState, type FormEvent } from "react";
import { BookOpen, Plus } from "lucide-react";
import { useData } from "../hooks/useData";
import { defaultRevisionPlanMinutes, type RevisionPlan, type RevisionPlanSubject, type Stage, type Subject } from "../types";
import { plannedTopics } from "../utils/adaptiveRevision";
import { addRevisionSubject, outlineNameLimit } from "../utils/revisionOutline";
import { RevisionOutline } from "./RevisionOutline";
import { Badge } from "./ui";

export function RevisionPlanSetup({ today, onStart }: { today: string; onStart: () => void }) {
  const { data } = useData();
  const plan = data.revisionPlan;
  const [subjectId, setSubjectId] = useState(plan?.subjects[0]?.subjectId ?? "");
  const [adding, setAdding] = useState(false);
  const subject = data.subjects.find(s => s.id === subjectId);
  const entry = plan?.subjects.find(s => s.subjectId === subjectId);
  const active = plannedTopics(data, today);
  const subjects = [...data.subjects].sort((a, b) => a.name.localeCompare(b.name));
  const chooseSubject = (id: string) => { setSubjectId(id); setAdding(false); };
  return <div className="adaptive-setup">
    <section aria-labelledby="adaptive-sources-heading">
      <div className="adaptive-section-heading">
        <div>
          <h3 id="adaptive-sources-heading">Subjects, chapters and topics</h3>
          <p>Add a subject and its book, then build your chapters and topics. Mark material ready after you’ve studied it.</p>
        </div>
        <button type="button" className="btn secondary small-btn" aria-expanded={adding} onClick={() => setAdding(v => !v)}>
          <Plus size={16} />{adding ? "Close new subject" : "New subject"}
        </button>
      </div>
      {!!plan?.subjects.length && <div className="adaptive-subject-list" role="group" aria-label="Subjects in the plan">
        {plan.subjects.map(s => <button type="button" className="btn secondary small-btn" aria-pressed={!adding && s.subjectId === subjectId} key={s.subjectId} onClick={() => chooseSubject(s.subjectId)}>
          {subjects.find(x => x.id === s.subjectId)?.name}
          <Badge tone={s.paused ? "gray" : s.status === "running" ? "blue" : "green"}>{s.paused ? "Paused" : s.status === "running" ? "Running" : "Completed"}</Badge>
        </button>)}
      </div>}
      {!adding && <label className="adaptive-subject-select">Subject
        <select value={subjectId} onChange={e => chooseSubject(e.target.value)}>
          <option value="">Choose a syllabus subject</option>
          {subjects.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}
        </select>
      </label>}
      {adding
        ? <SubjectForm key="new-subject" onCreated={chooseSubject} />
        : subject && <SubjectForm key={`subject:${subject.id}`} subject={subject} entry={entry} onCreated={chooseSubject} />}
      {!adding && subject && entry && <RevisionOutline key={`outline:${subject.id}`} subject={subject} today={today} active={active} />}
    </section>
    <PlanPreferences plan={plan} ready={active.length} today={today} onStart={onStart} />
  </div>;
}

function SubjectForm({ subject, entry, onCreated }: {
  subject?: Subject; entry?: RevisionPlanSubject; onCreated: (id: string) => void;
}) {
  const { data, updateRevisionPlan, notify } = useData();
  const [name, setName] = useState("");
  const [stage, setStage] = useState<Stage>("Both");
  const [status, setStatus] = useState<RevisionPlanSubject["status"]>(entry?.status ?? "running");
  const [book, setBook] = useState(entry?.book ?? "");
  const [paused, setPaused] = useState(entry?.paused ?? false);
  const books = [...new Set(data.books?.plans.filter(p => p.subjectId === subject?.id).map(p => p.title) ?? [])];
  const valid = !!book.trim() && (!!subject || !!name.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    let addedId = "";
    if (updateRevisionPlan((plan, workspace) => {
      if (!subject) {
        addedId = addRevisionSubject(plan, workspace, name, stage, status, book);
        return;
      }
      const existing = plan.subjects.find(s => s.subjectId === subject.id);
      const next = { subjectId: subject.id, status, book: book.trim(), paused };
      if (existing) Object.assign(existing, next);
      else plan.subjects.push(next);
    })) {
      if (addedId) onCreated(addedId);
      notify(`${subject?.name ?? name.trim()} saved for revision.`);
    }
  };
  return <form className={`adaptive-subject-form${subject ? "" : " adaptive-new-subject"}`} onSubmit={submit}>
    {!subject && <div className="adaptive-fields">
      <label>Subject name<input value={name} onChange={e => setName(e.target.value)} maxLength={outlineNameLimit} required /></label>
      <label>Exam stage<select value={stage} onChange={e => setStage(e.target.value as Stage)}>
        <option value="Both">Prelims and Mains</option><option>Prelims</option><option>Mains</option><option>Optional</option><option>CSAT</option>
      </select></label>
    </div>}
    <div className="adaptive-fields">
      <label>Study status<select value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="running">Running</option><option value="completed">Completed</option></select></label>
      <label>Book or notes
        <input value={book} onChange={e => setBook(e.target.value)} list={books.length ? "adaptive-saved-books" : undefined} placeholder="Title of your revision source" maxLength={240} required />
        {!!books.length && <datalist id="adaptive-saved-books">{books.map(title => <option key={title} value={title} />)}</datalist>}
      </label>
    </div>
    <div className="adaptive-actions">
      <button className="btn primary small-btn" type="submit" disabled={!valid}>{subject ? entry ? "Save subject" : "Add subject to plan" : "Create subject"}</button>
      {entry && <label className="adaptive-check"><input type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)} />Pause this subject</label>}
    </div>
  </form>;
}

function PlanPreferences({ plan, ready, today, onStart }: { plan?: RevisionPlan; ready: number; today: string; onStart: () => void }) {
  const { updateRevisionPlan, notify } = useData();
  const [minutes, setMinutes] = useState(String(plan?.dailyMinutes ?? defaultRevisionPlanMinutes));
  const [phase, setPhase] = useState<RevisionPlan["phase"]>(plan?.phase ?? "Prelims");
  const started = !!plan?.startedOn;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready && !started) return;
    if (updateRevisionPlan(draft => {
      draft.dailyMinutes = Number(minutes);
      draft.phase = phase;
      draft.startedOn ||= today;
    })) {
      notify(started ? "Revision plan settings saved." : "Your daily revision plan is ready.");
      if (!started) onStart();
    }
  };
  return <form className="adaptive-preferences" onSubmit={submit} aria-labelledby="adaptive-preferences-heading">
    <h3 id="adaptive-preferences-heading">Daily plan settings</h3>
    <div className="adaptive-fields">
      <label>Daily minutes<input type="number" min={30} max={240} step={1} required value={minutes} onChange={e => setMinutes(e.target.value)} /></label>
      <label>Practice phase<select value={phase} onChange={e => setPhase(e.target.value as typeof phase)}><option>Prelims</option><option>Mains</option></select></label>
    </div>
    <p className="small muted">{ready ? `${ready} ready ${ready === 1 ? "review" : "reviews"} across your active subjects.` : "Mark at least one chapter or topic ready to start the plan."}</p>
    <button className="btn primary" type="submit" disabled={!started && !ready}>{started ? "Save plan settings" : "Start daily plan"}</button>
  </form>;
}
