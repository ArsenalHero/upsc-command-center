import { useState, type FormEvent } from "react";
import { BookOpen, Plus } from "lucide-react";
import { useData } from "../hooks/useData";
import { defaultRevisionPlanMinutes, type RevisionPlan, type RevisionPlanSubject, type RevisionPlanTopic, type Subject, type Topic } from "../types";
import { plannedTopics, type PlannedTopic } from "../utils/adaptiveRevision";
import { prettyDate } from "../utils/date";
import { Badge } from "./ui";

export function RevisionPlanSetup({ today, onStart }: { today: string; onStart: () => void }) {
  const { data, setEditor } = useData();
  const plan = data.revisionPlan;
  const [subjectId, setSubjectId] = useState(plan?.subjects[0]?.subjectId ?? "");
  const subject = data.subjects.find(s => s.id === subjectId);
  const entry = plan?.subjects.find(s => s.subjectId === subjectId);
  const active = plannedTopics(data, today);
  const subjects = [...data.subjects].sort((a, b) => a.name.localeCompare(b.name));
  return <div className="adaptive-setup">
    <section aria-labelledby="adaptive-sources-heading">
      <div className="adaptive-section-heading">
        <div>
          <h3 id="adaptive-sources-heading">Subjects, books and ready topics</h3>
          <p>Add your subjects and references. For running subjects, choose the topics you’ve already studied.</p>
        </div>
        <button type="button" className="btn secondary small-btn" onClick={() => setEditor({ collection: "subjects" })}><Plus size={16} />New syllabus subject</button>
      </div>
      {!!plan?.subjects.length && <div className="adaptive-subject-list" role="group" aria-label="Subjects in the plan">
        {plan.subjects.map(s => <button type="button" className="btn secondary small-btn" aria-pressed={s.subjectId === subjectId} key={s.subjectId} onClick={() => setSubjectId(s.subjectId)}>
          {subjects.find(x => x.id === s.subjectId)?.name}
          <Badge tone={s.paused ? "gray" : s.status === "running" ? "blue" : "green"}>{s.paused ? "Paused" : s.status === "running" ? "Running" : "Completed"}</Badge>
        </button>)}
      </div>}
      <label className="adaptive-subject-select">Subject
        <select value={subjectId} onChange={e => setSubjectId(e.target.value)}>
          <option value="">Choose a syllabus subject</option>
          {subjects.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}
        </select>
      </label>
      {subject && <SubjectForm key={`subject:${subject.id}`} subject={subject} entry={entry} />}
      {subject && entry && <TopicSettings key={`topics:${subject.id}`} subject={subject} today={today} active={active} />}
    </section>
    <PlanPreferences plan={plan} ready={active.length} today={today} onStart={onStart} />
  </div>;
}

function SubjectForm({ subject, entry }: { subject: Subject; entry?: RevisionPlanSubject }) {
  const { data, updateRevisionPlan, notify } = useData();
  const [status, setStatus] = useState<RevisionPlanSubject["status"]>(entry?.status ?? "running");
  const [book, setBook] = useState(entry?.book ?? "");
  const [paused, setPaused] = useState(entry?.paused ?? false);
  const books = [...new Set(data.books?.plans.filter(p => p.subjectId === subject.id).map(p => p.title) ?? [])];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!book.trim()) return;
    if (updateRevisionPlan(plan => {
      const existing = plan.subjects.find(s => s.subjectId === subject.id);
      const next = { subjectId: subject.id, status, book: book.trim(), paused };
      if (existing) Object.assign(existing, next);
      else plan.subjects.push(next);
    })) notify(`${subject.name} saved for revision.`);
  };
  return <form className="adaptive-subject-form" onSubmit={submit}>
    <div className="adaptive-fields">
      <label>Study status<select value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="running">Running</option><option value="completed">Completed</option></select></label>
      <label>Book or notes
        <input value={book} onChange={e => setBook(e.target.value)} list={books.length ? "adaptive-saved-books" : undefined} placeholder="Title of your revision source" maxLength={240} required />
        {!!books.length && <datalist id="adaptive-saved-books">{books.map(title => <option key={title} value={title} />)}</datalist>}
      </label>
    </div>
    <div className="adaptive-actions">
      <button className="btn primary small-btn" type="submit" disabled={!book.trim()}>{entry ? "Save subject" : "Add subject to plan"}</button>
      {entry && <label className="adaptive-check"><input type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)} />Pause this subject</label>}
    </div>
  </form>;
}

function TopicSettings({ subject, today, active }: { subject: Subject; today: string; active: PlannedTopic[] }) {
  const { data, setEditor } = useData();
  const topics = data.topics.filter(t => t.subjectId === subject.id);
  const enrolled = new Map(data.revisionPlan?.topics.map(t => [t.topicId, t]));
  const selected = topics.filter(t => enrolled.has(t.id) && !enrolled.get(t.id)!.paused);
  const progress = new Map(active.map(t => [t.topic.id, t]));
  const [choosing, setChoosing] = useState(!selected.length);
  return <div className="adaptive-topic-settings">
    <div className="adaptive-section-heading">
      <div><h4>Ready topics</h4><p>{selected.length ? `${selected.length} selected for ${subject.name}` : "Choose the topics you’re ready to recall."}</p></div>
      <div className="adaptive-actions">
        <button className="btn secondary small-btn" type="button" onClick={() => setChoosing(v => !v)} aria-expanded={choosing}>{choosing ? "Close topic picker" : "Choose topics"}</button>
        <button className="btn secondary small-btn" type="button" onClick={() => setEditor({ collection: "topics", preset: { subjectId: subject.id } })}><Plus size={15} />New topic</button>
      </div>
    </div>
    {choosing && <TopicPicker topics={topics} selected={selected.map(t => t.id)} today={today} onSave={() => setChoosing(false)} />}
    {selected.map(t => <TopicSource key={t.id} topic={t} saved={enrolled.get(t.id)!} progress={progress.get(t.id)} />)}
  </div>;
}

function TopicPicker({ topics, selected, today, onSave }: { topics: Topic[]; selected: string[]; today: string; onSave: () => void }) {
  const { data, updateRevisionPlan, notify } = useData();
  const [picked, setPicked] = useState(() => new Set(selected));
  const [query, setQuery] = useState("");
  const visible = topics.filter(t => t.name.toLowerCase().includes(query.trim().toLowerCase()));
  const parents = new Map(topics.map(t => [t.id, t.name]));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (updateRevisionPlan(plan => {
      const current = new Map(plan.topics.map(t => [t.topicId, t]));
      for (const { id } of topics) {
        const topic = current.get(id);
        if (topic) topic.paused = !picked.has(id);
        else if (picked.has(id)) plan.topics.push({ topicId: id, addedOn: today });
      }
    })) { notify("Ready topics saved."); onSave(); }
  };
  if (!topics.length) return <p className="adaptive-empty">Add a syllabus topic to start selecting.</p>;
  return <form className="adaptive-topic-picker" onSubmit={submit}>
    <label>Find topics<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Filter by name" /></label>
    <fieldset className="adaptive-topic-checklist">
      <legend className="sr-only">Topics ready to revise</legend>
      {visible.map(topic => <label className="adaptive-check" key={topic.id}>
        <input type="checkbox" checked={picked.has(topic.id)} onChange={e => {
          const next = new Set(picked);
          if (e.target.checked) next.add(topic.id); else next.delete(topic.id);
          setPicked(next);
        }} />
        <span>{topic.name}{topic.parentId && <small className="muted"> · {parents.get(topic.parentId)}</small>}
          {!topic.demo && ["Completed", "Revision Due", "Mastered"].includes(topic.status) && <small className="muted"> · studied</small>}</span>
      </label>)}
      {!visible.length && <p>No matching topics.</p>}
    </fieldset>
    <div className="adaptive-actions"><button className="btn primary small-btn" type="submit">Save topics</button><span className="small muted">{picked.size} selected{data.revisionPlan?.startedOn ? " for the daily plan" : ""}</span></div>
  </form>;
}

function TopicSource({ topic, saved, progress }: { topic: Topic; saved: RevisionPlanTopic; progress?: PlannedTopic }) {
  const { updateRevisionPlan, notify, data } = useData();
  const [book, setBook] = useState(saved.book ?? "");
  const [pages, setPages] = useState(saved.pages ?? "");
  const [theme, setTheme] = useState(saved.theme ?? "");
  const isStarted = !!data.revisionPlan?.startedOn;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (updateRevisionPlan(plan => {
      const current = plan.topics.find(t => t.topicId === topic.id);
      if (current) Object.assign(current, { book: book.trim(), pages: pages.trim(), theme: theme.trim() });
    })) notify("Topic reference saved.");
  };
  return <details className="adaptive-topic-source">
    <summary>
      <BookOpen size={16} aria-hidden="true" /><span>{topic.name}<small className="muted">{saved.pages ? ` · ${saved.pages}` : ""}</small></span>
      {isStarted && progress && <small className="muted">{progress.reviews} recalls · due {prettyDate(progress.due)}</small>}
    </summary>
    <form onSubmit={submit}>
      <div className="adaptive-fields">
        <label>Topic-specific book <small>(optional)</small><input value={book} onChange={e => setBook(e.target.value)} maxLength={240} placeholder="Uses the subject reference by default" /></label>
        <label>Chapter or pages <small>(optional)</small><input value={pages} onChange={e => setPages(e.target.value)} maxLength={160} placeholder="E.g. Chapter 4, pp. 51–59" /></label>
        <label>Shared theme <small>(optional)</small><input value={theme} onChange={e => setTheme(e.target.value)} maxLength={80} placeholder="Use the same theme to link related topics" /></label>
      </div>
      <button className="btn secondary small-btn" type="submit">Save topic details</button>
    </form>
  </details>;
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
    <p className="small muted">{ready ? `${ready} ready ${ready === 1 ? "topic" : "topics"} across your active subjects.` : "Add a subject with a book or notes and select at least one ready topic."}</p>
    <button className="btn primary" type="submit" disabled={!started && !ready}>{started ? "Save plan settings" : "Start daily plan"}</button>
  </form>;
}
