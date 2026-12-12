import { useEffect, useState, type FormEvent } from "react";
import { BookOpen, Layers3, Plus } from "lucide-react";
import { useData } from "../hooks/useData";
import type { RevisionPlanTopic, Subject, Topic } from "../types";
import type { PlannedTopic } from "../utils/adaptiveRevision";
import { prettyDate } from "../utils/date";
import { addRevisionChapter, addRevisionTopics, outlineNameLimit, saveRevisionOutlineItem, setRevisionReady } from "../utils/revisionOutline";
import { Badge } from "./ui";

type Choice = Pick<Topic, "id" | "name">;
type OutlineItem = { topic: Topic; source: RevisionPlanTopic; progress?: PlannedTopic };

export function RevisionOutline({ subject, today, active }: { subject: Subject; today: string; active: PlannedTopic[] }) {
  const { data, updateRevisionPlan, notify } = useData();
  const [name, setName] = useState("");
  const [newChapter, setNewChapter] = useState("");
  const plan = data.revisionPlan;
  const topics = data.topics.filter(t => t.subjectId === subject.id);
  const byId = new Map(topics.map(t => [t.id, t]));
  const sources = new Map(plan?.topics.map(t => [t.topicId, t]));
  const progress = new Map(active.map(t => [t.topic.id, t]));
  const items = (plan?.topics ?? []).flatMap(source => {
    const topic = byId.get(source.topicId);
    return topic ? [{ topic, source, progress: progress.get(topic.id) }] : [];
  });
  const chapters = items.filter(t => t.source.isChapter);
  const choices = chapters.map(t => ({ id: t.topic.id, name: t.topic.name }));
  const loose = topics.filter(t => !sources.get(t.id)?.isChapter && !sources.get(t.id)?.chapterId);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    let chapterId = "";
    if (updateRevisionPlan((draft, workspace) => {
      chapterId = addRevisionChapter(draft, workspace, subject.id, name, today);
    })) {
      setNewChapter(chapterId);
      setName("");
      notify("Chapter added.");
    }
  };
  return <section className="adaptive-outline" aria-label={`${subject.name} revision outline`}>
    <div>
      <h4>Revision chapters</h4>
      <p className="small muted">Add your chapters in the order you study them.</p>
    </div>
    <form className="adaptive-add-chapter" onSubmit={submit}>
      <label>Chapter name<input value={name} onChange={e => setName(e.target.value)} maxLength={outlineNameLimit} required /></label>
      <button className="btn secondary small-btn" type="submit" disabled={!name.trim()}><Plus size={15} />Add chapter</button>
    </form>
    {chapters.map(chapter => <RevisionChapter key={chapter.topic.id} chapter={chapter}
      items={items.filter(t => t.source.chapterId === chapter.topic.id)}
      chapters={choices} today={today} initiallyOpen={chapter.topic.id === newChapter} started={!!plan?.startedOn} />)}
    {!!loose.length && <SyllabusTopics topics={loose} items={items.filter(t => !t.source.isChapter && !t.source.chapterId)}
      today={today} chapters={choices} started={!!plan?.startedOn} />}
  </section>;
}

function RevisionChapter({ chapter, items, chapters, initiallyOpen, today, started }: {
  chapter: OutlineItem; items: OutlineItem[]; chapters: Choice[]; initiallyOpen: boolean; today: string; started: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const ready = items.filter(t => !t.source.paused).length;
  const mixReady = items.filter(t => (t.progress?.streak ?? 0) >= 2).length;
  return <details className="adaptive-chapter" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>
      <span className="adaptive-chapter-title"><Layers3 size={18} aria-hidden="true" /><strong>{chapter.topic.name}</strong>
        {!chapter.source.paused && <Badge tone="purple">Whole chapter ready</Badge>}
      </span>
      <small className="muted">{ready} of {items.length} topics ready{mixReady ? ` · ${mixReady} eligible for mixed review` : ""}</small>
    </summary>
    <div className="adaptive-chapter-body">
      <OutlineDetails item={chapter} chapters={chapters} today={today} started={started} />
      <AddChapterTopics chapter={chapter.topic} today={today} />
      {items.map(item => <OutlineDetails key={item.topic.id} item={item} chapters={chapters} today={today} started={started} />)}
    </div>
  </details>;
}

function AddChapterTopics({ chapter, today }: { chapter: Choice; today: string }) {
  const { updateRevisionPlan, notify } = useData();
  const [names, setNames] = useState("");
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    let count = 0;
    if (updateRevisionPlan((plan, workspace) => {
      count = addRevisionTopics(plan, workspace, chapter.id, names, today, ready);
    })) {
      setNames("");
      setReady(false);
      notify(count === 1 ? "Topic added." : `${count} topics added.`);
    }
  };
  return <div className="adaptive-add-topics">
    <button className="btn secondary small-btn" type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <Plus size={15} />{open ? "Close topic entry" : "Add topics"}
    </button>
    {open && <form className="adaptive-topic-picker" onSubmit={submit}>
      <label>Topic names, one per line<textarea value={names} onChange={e => setNames(e.target.value)} rows={3} maxLength={12000} required /></label>
      <label className="adaptive-check"><input type="checkbox" checked={ready} onChange={e => setReady(e.target.checked)} />Mark these topics ready for revision</label>
      <button className="btn primary small-btn" type="submit" disabled={!names.trim()}>Save new topics</button>
    </form>}
  </div>;
}

function SyllabusTopics({ topics, items, chapters, today, started }: {
  topics: Topic[]; items: OutlineItem[]; chapters: Choice[]; today: string; started: boolean;
}) {
  const { updateRevisionPlan, notify } = useData();
  const [choosing, setChoosing] = useState(!items.length && !chapters.length);
  const [picked, setPicked] = useState(() => new Set(items.filter(t => !t.source.paused).map(t => t.topic.id)));
  const [chapterId, setChapterId] = useState("");
  const [query, setQuery] = useState("");
  const visible = topics.filter(t => t.name.toLowerCase().includes(query.trim().toLowerCase()));
  const parents = new Map(topics.map(t => [t.id, t.name]));
  const pick = (id: string, checked: boolean) => setPicked(past => {
    const next = new Set(past);
    if (checked) next.add(id); else next.delete(id);
    return next;
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (updateRevisionPlan(draft => {
      const current = new Map(draft.topics.map(t => [t.topicId, t]));
      for (const { id } of topics) {
        const entry = current.get(id);
        const ready = picked.has(id);
        if (entry) {
          setRevisionReady(entry, ready, today);
          if (ready && chapterId) entry.chapterId = chapterId;
        } else if (ready) {
          draft.topics.push({ topicId: id, addedOn: today, ...(chapterId ? { chapterId } : {}) });
        }
      }
    })) {
      notify("Syllabus topics saved.");
      setChoosing(false);
    }
  };
  const begin = () => {
    setPicked(new Set(items.filter(t => !t.source.paused).map(t => t.topic.id)));
    setChapterId("");
    setChoosing(true);
  };
  return <section className="adaptive-topic-settings" aria-label="Existing syllabus topics">
    <div className="adaptive-section-heading">
      <div><h4>Existing syllabus topics</h4><p>Bring in topics you’ve already added to the syllabus.</p></div>
      <button type="button" className="btn secondary small-btn" aria-expanded={choosing} onClick={() => choosing ? setChoosing(false) : begin()}>{choosing ? "Close topic picker" : "Choose topics"}</button>
    </div>
    {choosing && <form className="adaptive-topic-picker" onSubmit={submit}>
      <label>Find topics<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Filter by name" /></label>
      <fieldset className="adaptive-topic-checklist">
        <legend className="sr-only">Topics ready to revise</legend>
        {visible.map(topic => <label className="adaptive-check" key={topic.id}>
          <input type="checkbox" checked={picked.has(topic.id)} onChange={e => pick(topic.id, e.target.checked)} />
          <span>{topic.name}{topic.parentId && parents.has(topic.parentId) && <small className="muted"> · {parents.get(topic.parentId)}</small>}</span>
        </label>)}
        {!visible.length && <p>No matching topics.</p>}
      </fieldset>
      {!!chapters.length && <label>Place selected topics in
        <select value={chapterId} onChange={e => setChapterId(e.target.value)}><option value="">No chapter</option>
          {chapters.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>}
      <div className="adaptive-actions"><button className="btn primary small-btn" type="submit">Save topics</button><span className="small muted">{picked.size} selected</span></div>
    </form>}
    {items.map(item => <OutlineDetails key={item.topic.id} item={item} chapters={chapters} today={today} started={started} />)}
  </section>;
}

function OutlineDetails({ item, chapters, today, started }: {
  item: OutlineItem; chapters: Choice[]; today: string; started: boolean;
}) {
  const { updateRevisionPlan, notify, setEditor } = useData();
  const { topic, source, progress } = item;
  const isChapter = !!source.isChapter;
  const [details, setDetails] = useState({
    name: topic.name, book: source.book ?? "", pages: source.pages ?? "", prompt: source.prompt ?? "",
    theme: source.theme ?? "", chapterId: source.chapterId ?? "", ready: !source.paused,
  });
  useEffect(() => setDetails(v => ({ ...v, ready: !source.paused })), [source.paused]);
  const change = (key: keyof typeof details, value: string | boolean) => setDetails(v => ({ ...v, [key]: value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (updateRevisionPlan((plan, workspace) => saveRevisionOutlineItem(plan, workspace, topic.id, today, details)))
      notify(isChapter ? "Chapter details saved." : "Topic details saved.");
  };
  return <details className="adaptive-topic-source">
    <summary>
      <BookOpen size={16} aria-hidden="true" /><span>{isChapter ? "Chapter settings" : topic.name}</span>
      {!isChapter && <Badge tone={source.paused ? "gray" : "green"}>{source.paused ? "Not ready" : "Ready"}</Badge>}
      {started && progress && <small className="muted adaptive-outline-due">{progress.reviews} recalls · due {prettyDate(progress.due)}</small>}
    </summary>
    <form onSubmit={submit}>
      <div className="adaptive-fields">
        <label>{isChapter ? "Chapter title" : "Topic title"}<input value={details.name} onChange={e => change("name", e.target.value)} maxLength={outlineNameLimit} required /></label>
        <label>{isChapter ? "Chapter book" : "Topic book"} <small>(optional)</small>
          <input value={details.book} onChange={e => change("book", e.target.value)} maxLength={240} placeholder={isChapter ? "Uses the subject book" : "Uses the chapter or subject book"} />
        </label>
        <label>Pages or section <small>(optional)</small><input value={details.pages} onChange={e => change("pages", e.target.value)} maxLength={160} placeholder="E.g. pp. 51–59" /></label>
        {!isChapter && <label>Shared theme <small>(optional)</small><input value={details.theme} onChange={e => change("theme", e.target.value)} maxLength={80} placeholder="Link related topics" /></label>}
        {!isChapter && !!chapters.length && <label>Revision chapter<select value={details.chapterId} onChange={e => change("chapterId", e.target.value)}>
          <option value="">No chapter</option>{chapters.map(t => <option value={t.id} key={t.id}>{t.name}</option>)}
        </select></label>}
      </div>
      <label>Recall question <small>(optional)</small>
        <textarea value={details.prompt} onChange={e => change("prompt", e.target.value)} maxLength={1000} rows={2} placeholder="A question to answer from memory" />
      </label>
      <label className="adaptive-check"><input type="checkbox" checked={details.ready} onChange={e => change("ready", e.target.checked)} />
        {isChapter ? "Schedule a whole-chapter recall" : "Ready for revision"}
      </label>
      <button className="btn secondary small-btn" type="submit" disabled={!details.name.trim()}>{isChapter ? "Save chapter details" : "Save topic details"}</button>
    </form>
    {progress?.record && <div className="adaptive-actions">
      <button type="button" className="btn primary small-btn" onClick={() => setEditor({ collection: "revisions", record: progress.record, revisionMode: "complete" })}>Complete review</button>
      <button type="button" className="btn secondary small-btn" onClick={() => setEditor({ collection: "revisions", record: progress.record })}>Reschedule</button>
    </div>}
  </details>;
}
