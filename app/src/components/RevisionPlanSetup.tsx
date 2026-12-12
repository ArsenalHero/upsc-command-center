import { useState, type FormEvent } from "react";
import { Plus, Check } from "lucide-react";
import { useData } from "../hooks/useData";
import {
  defaultRevisionPlanMinutes, defaultRevisionPracticeCadence, revisionCompletionItems,
  type RevisionPlan, type RevisionPlanSubject, type RevisionSubjectCompletion, type Stage, type Subject,
} from "../types";
import { plannedTopics } from "../utils/adaptiveRevision";
import { dateKey, prettyDate } from "../utils/date";
import { addRevisionSubject, outlineNameLimit, revisionCompletionCount, revisionSubjectStatus } from "../utils/revisionOutline";
import { RevisionOutline } from "./RevisionOutline";
import { latestRevision, nextScheduledRevision } from "../utils/revision";
import { Badge } from "./ui";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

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
        {plan.subjects.map(s => {
          const completed = revisionSubjectStatus(s.completion) === "completed";
          return <button type="button" className="btn secondary small-btn" aria-pressed={!adding && s.subjectId === subjectId} key={s.subjectId} onClick={() => chooseSubject(s.subjectId)}>
            {subjects.find(x => x.id === s.subjectId)?.name}
            <Badge tone={s.paused ? "gray" : completed ? "green" : "blue"}>{s.paused ? "Paused" : completed ? "Completed" : "Running"}</Badge>
          </button>;
        })}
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
    <PlanPreferences plan={plan} ready={active.filter(t => plan?.topics.some(s => s.topicId === t.topic.id)).length} today={today} onStart={onStart} />
  </div>;
}

function SubjectForm({ subject, entry, onCreated }: {
  subject?: Subject; entry?: RevisionPlanSubject; onCreated: (id: string) => void;
}) {
  const { data, updateRevisionPlan, notify, setEditor } = useData();
  const [name, setName] = useState("");
  const [stage, setStage] = useState<Stage>("Both");
  const [completion, setCompletion] = useState<RevisionSubjectCompletion>(() => entry?.completion ?? {
    lectures: false, standardBooks: false, pyqs: false, sectionalTest: false, revision: false,
  });
  const [book, setBook] = useState(entry?.book ?? "");
  const [paused, setPaused] = useState(entry?.paused ?? false);
  const status = revisionSubjectStatus(completion);
  const completedItems = revisionCompletionCount(completion);
  const books = [...new Set(data.books?.plans.filter(p => p.subjectId === subject?.id).map(p => p.title) ?? [])];
  const lastRevision = subject && entry && latestRevision(data.revisions.filter(r => r.subjectId === subject.id));
  const nextRevision = lastRevision && nextScheduledRevision(data, lastRevision.topicId);
  const valid = !!book.trim() && (!!subject || !!name.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    let addedId = "";
    if (updateRevisionPlan((plan, workspace) => {
      if (!subject) {
        addedId = addRevisionSubject(plan, workspace, name, stage, book, completion);
        return;
      }
      const existing = plan.subjects.find(s => s.subjectId === subject.id);
      const next = { subjectId: subject.id, status, book: book.trim(), paused, completion };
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
    <label>Book or notes
      <input value={book} onChange={e => setBook(e.target.value)} list={books.length ? "adaptive-saved-books" : undefined} placeholder="Title of your revision source" maxLength={240} required />
      {!!books.length && <datalist id="adaptive-saved-books">{books.map(title => <option key={title} value={title} />)}</datalist>}
    </label>
    <fieldset className="adaptive-completion">
      <legend>Completion checklist</legend>
      <p className="adaptive-meta small" role="status">
        <Badge tone={status === "completed" ? "green" : "blue"}>{status === "completed" ? "Completed" : "Running"}</Badge>
        <span>{completedItems} of {revisionCompletionItems.length} done</span>
      </p>
      {entry?.status === "completed" && !entry.completion &&
        <p className="small muted">Confirm the checklist for this previously completed subject.</p>}
      <div className="adaptive-completion-items">
        {revisionCompletionItems.map(([id, label]) => <label className="adaptive-check" key={id}>
          <input type="checkbox" checked={completion[id]} onChange={e => {
            const checked = e.target.checked;
            setCompletion(current => ({ ...current, [id]: checked }));
          }} />
          {label}
        </label>)}
      </div>
      {subject && entry && <div className="adaptive-checklist-log">
        <button type="button" className="btn secondary small-btn" onClick={() => {
          const today = dateKey();
          setEditor({ collection: "revisions", revisionMode: "complete", preset: { subjectId: subject.id, completedDate: today } });
        }}>Log completed revision</button>
        <p className="small muted">Log a dated topic review here to schedule its next session. Confirm the subject-level milestone when its revision is complete.</p>
      </div>}
      {nextRevision && <div className="adaptive-actions small"><span>Next review {prettyDate(nextRevision.dueDate)}</span>
        <button type="button" className="btn secondary small-btn" onClick={() => setEditor({ collection: "revisions", record: nextRevision, revisionMode: "complete" })}><Check size={14} />Complete review</button>
      </div>}
    </fieldset>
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
  const [weekdayMinutes, setWeekdayMinutes] = useState(() => plan?.weekdayMinutes?.map(String) ?? []);
  const [varyByDay, setVaryByDay] = useState(weekdayMinutes.length > 0);
  const [pyqDays, setPyqDays] = useState(String(plan?.practiceCadence?.pyq ?? defaultRevisionPracticeCadence.pyq));
  const [mockDays, setMockDays] = useState(String(plan?.practiceCadence?.mock ?? defaultRevisionPracticeCadence.mock));
  const started = !!plan?.startedOn;
  const toggleWeekdays = (checked: boolean) => {
    if (checked && !weekdayMinutes.length) setWeekdayMinutes(weekdays.map(() => minutes));
    setVaryByDay(checked);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready && !started) return;
    if (updateRevisionPlan(draft => {
      if (varyByDay) draft.weekdayMinutes = weekdayMinutes.map(Number);
      else {
        draft.dailyMinutes = Number(minutes);
        delete draft.weekdayMinutes;
      }
      draft.phase = phase;
      draft.practiceCadence = { pyq: Number(pyqDays), mock: Number(mockDays) };
      draft.startedOn ||= today;
    })) {
      notify(started ? "Revision plan settings saved." : "Your daily revision plan is ready.");
      if (!started) onStart();
    }
  };
  return <form className="adaptive-preferences" onSubmit={submit} aria-labelledby="adaptive-preferences-heading">
    <h3 id="adaptive-preferences-heading">Daily plan settings</h3>
    <div className="adaptive-fields">
      {!varyByDay && <label>Daily minutes<input type="number" min={30} max={240} step={1} required value={minutes} onChange={e => setMinutes(e.target.value)} /></label>}
      <label>Practice phase<select value={phase} onChange={e => setPhase(e.target.value as typeof phase)}><option>Prelims</option><option>Mains</option></select></label>
    </div>
    <label className="adaptive-check"><input type="checkbox" checked={varyByDay} onChange={e => toggleWeekdays(e.target.checked)} />Set minutes by weekday</label>
    {varyByDay && <fieldset className="adaptive-settings-fields">
      <legend>Minutes available</legend>
      <p className="small muted">Enter 0 for a rest day.</p>
      <div className="adaptive-weekday-inputs">
        {weekdays.map((day, index) => <label key={day}>{day.slice(0, 3)}
          <input type="number" min={0} max={240} step={1} required aria-label={`${day} minutes`}
            value={weekdayMinutes[index]} onChange={e => {
              const value = e.target.value;
              setWeekdayMinutes(previous => previous.map((v, i) => i === index ? value : v));
            }} />
        </label>)}
      </div>
    </fieldset>}
    <fieldset className="adaptive-settings-fields">
      <legend>Practice frequency</legend>
      <div className="adaptive-fields">
        <label>Days between PYQ sessions<input type="number" min={1} max={90} step={1} required value={pyqDays} onChange={e => setPyqDays(e.target.value)} /></label>
        <label>Days between mocks<input type="number" min={1} max={90} step={1} required value={mockDays} onChange={e => setMockDays(e.target.value)} /></label>
      </div>
    </fieldset>
    <p className="small muted">{ready ? `${ready} ready ${ready === 1 ? "review" : "reviews"} across your active subjects.` : "Mark at least one chapter or topic ready to start the plan."}</p>
    <button className="btn primary" type="submit" disabled={!started && !ready}>{started ? "Save plan settings" : "Start daily plan"}</button>
  </form>;
}
