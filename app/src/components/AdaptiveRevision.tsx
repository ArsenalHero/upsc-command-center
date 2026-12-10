import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Brain, Clock3 } from "lucide-react";
import { useData } from "../hooks/useData";
import { useToday } from "../hooks/useToday";
import { recallRatings, type AppData, type RecallRating, type RevisionPlan } from "../types";
import {
  buildRevisionSchedule, logRevisionSession, plannedTopics, practiceLabels, recallOptions,
  type PlannedPractice, type PlannedTopic, type RevisionPlanDay, type RevisionSessionResult,
} from "../utils/adaptiveRevision";
import { addDays, dateKey, prettyDate } from "../utils/date";
import { RevisionPlanSetup } from "./RevisionPlanSetup";
import { RevisionProgress } from "./RevisionProgress";
import { Badge } from "./ui";
import "../adaptive-revision.css";

const officialPapers = "https://www.upsc.gov.in/exam-documents/question-papers/";
const views = { plan: "Daily plan", setup: "Subjects & settings", progress: "Progress", history: "Activity" } as const;
type View = keyof typeof views;

export function AdaptiveRevision() {
  const { data } = useData();
  const today = useToday();
  const plan = data.revisionPlan;
  const [view, setView] = useState<View>("plan");
  const [selected, setSelected] = useState(today);
  const [weekIndex, setWeekIndex] = useState(0);
  const schedule = useMemo(() => buildRevisionSchedule(data, today, 14), [data, today]);
  const week = schedule.slice(weekIndex * 7, weekIndex * 7 + 7);
  const current = week.find(day => day.date === selected) ?? week[0];
  const topics = useMemo(() => plannedTopics(data, today), [data, today]);
  const openDay = (date: string) => {
    const index = schedule.findIndex(day => day.date === date);
    setWeekIndex(index >= 7 ? 1 : 0);
    setSelected(date);
    setView("plan");
  };
  return <section className="card adaptive-revision" aria-labelledby="adaptive-revision-title">
    <header className="adaptive-header">
      <span className="adaptive-icon"><Brain size={23} aria-hidden="true" /></span>
      <div>
        <h2 id="adaptive-revision-title">Adaptive revision</h2>
        <p>Daily recall, previous-year questions (PYQs) and timed mocks, planned around your topics.</p>
      </div>
    </header>
    <div className="adaptive-nav" role="group" aria-label="Adaptive revision views">
      {Object.entries(views).map(([id, label]) => <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id as View)}>{label}</button>)}
    </div>
    {view === "setup" && <RevisionPlanSetup today={today} onStart={() => openDay(today)} />}
    {view === "progress" && <RevisionProgress today={today} plan={plan} topics={topics} schedule={schedule} onOpenDay={openDay} />}
    {view === "history" && <RevisionActivity plan={plan} data={data} />}
    {view === "plan" && (plan && current && topics.length ? <>
      <div className="adaptive-forecast">
        <p className="small muted">{prettyDate(week[0].date)} – {prettyDate(week[week.length - 1].date)}</p>
        <div className="adaptive-forecast-controls" role="group" aria-label="Revision forecast window">
          {["Next 7 days", "Following 7 days"].map((label, index) => <button type="button" key={label}
            className="btn secondary small-btn" aria-pressed={weekIndex === index} onClick={() => {
              setWeekIndex(index);
              setSelected("");
            }}>{label}</button>)}
        </div>
      </div>
      <div className="adaptive-week" role="group" aria-label="Seven-day revision schedule">
        {week.map(day => <button key={day.date} type="button" aria-pressed={current.date === day.date}
          aria-label={`${day.date === today ? "Today, " : ""}${prettyDate(day.date, { weekday: "long", day: "numeric", month: "long" })}, ${day.budget ? `${day.doneMinutes + day.plannedMinutes} minutes` : "rest day"}`}
          onClick={() => setSelected(day.date)}>
          <small>{day.date === today ? "Today" : prettyDate(day.date, { weekday: "short" })}</small>
          <strong>{Number(day.date.slice(-2))}</strong>
          <small>{day.doneMinutes + day.plannedMinutes ? `${day.doneMinutes + day.plannedMinutes}m` : day.budget ? "—" : "Rest"}</small>
        </button>)}
      </div>
      <DailyRevision key={current.date} day={current} today={today} plan={plan} topics={topics} />
    </> : <div className="adaptive-start">
      <div>
        <h3>{plan?.startedOn ? "Choose active topics to resume your plan" : "Build your own revision schedule"}</h3>
        <p>{plan?.startedOn
          ? "Select ready topics or resume a paused subject in your settings."
          : "Add your running and completed subjects, your books, and the chapters and topics you want to revise. Start the plan when you have marked something ready."}</p>
      </div>
      <button className="btn primary" type="button" onClick={() => setView("setup")}>{plan?.startedOn ? "Manage subjects" : "Set up daily plan"}</button>
    </div>)}
    <RevisionMethod />
  </section>;
}

function DailyRevision({ day, today, plan, topics }: { day: RevisionPlanDay; today: string; plan: RevisionPlan; topics: PlannedTopic[] }) {
  const { data, updateRevisionPlan, notify } = useData();
  const isToday = day.date === today;
  const [open, setOpen] = useState("");
  const log = (result: RevisionSessionResult) => {
    let next = "";
    const ok = updateRevisionPlan((_, workspace) => {
      const date = dateKey();
      if (date !== day.date) throw new Error("The date has changed. Open the current day's plan to log this session.");
      next = logRevisionSession(workspace, date, result);
    });
    if (ok) {
      setOpen("");
      notify(next ? `Session saved. Next recall due ${prettyDate(next)}.` : "Practice session saved.");
    }
  };
  const count = day.recalls.length + Number(!!day.practice);
  const logged = plan.reviews.filter(r => r.date === day.date);
  const toggle = (id: string) => setOpen(prev => prev === id ? "" : id);
  return <section className="adaptive-day" aria-labelledby="adaptive-day-heading">
    <div className="adaptive-section-heading">
      <div>
        <h3 id="adaptive-day-heading">{isToday ? "Today's plan" : prettyDate(day.date, { weekday: "long", day: "numeric", month: "long" })}</h3>
        <p>{isToday
          ? `${day.doneMinutes} min logged · ${day.plannedMinutes} min planned · ${day.budget} min available`
          : `${day.plannedMinutes} min planned · ${day.budget} min available`}</p>
      </div>
      <Badge tone={day.budget && isToday ? "blue" : "gray"}>{!day.budget ? "Rest day" : isToday ? plan.phase : "Upcoming"}</Badge>
    </div>
    {!count && <p className="adaptive-empty">{!day.budget
      ? day.waiting ? "Scheduled rest day. Due reviews carry forward to study days." : "Scheduled rest day."
      : day.waiting
      ? "Due reviews carry forward until they fit your available time."
      : isToday && day.doneMinutes ? "You’re caught up for today. Check the schedule for your next session." : "No sessions are due on this day."}</p>}
    <div className="adaptive-sessions">
      {day.recalls.map(task => <RecallCard key={task.topic.id} task={task}
        isToday={isToday} open={open === task.topic.id} onToggle={() => toggle(task.topic.id)} onLog={log} />)}
      {day.practice && <PracticeCard task={day.practice} phase={plan.phase}
        topics={topics} isToday={isToday} open={open === "practice"} onToggle={() => toggle("practice")} onLog={log} />}
    </div>
    {!!count && !!day.waiting && <p className="small muted">{day.waiting} due {day.waiting === 1 ? "review carries" : "reviews carry"} forward.</p>}
    {!!logged.length && <section className="adaptive-next-recalls" aria-label="Next reviews for completed recalls">
      <h4>Next reviews</h4>
      <ul>{logged.map(review => {
        const due = topics.find(t => t.topic.id === review.topicId)?.due ?? addDays(review.date, review.interval);
        return <li key={review.topicId}>
          <strong>{data.topics.find(t => t.id === review.topicId)?.name}</strong>
          <span>Next due {prettyDate(due)}</span>
        </li>;
      })}</ul>
    </section>}
  </section>;
}

function RecallCard({ task, isToday, open, onToggle, onLog }: {
  task: PlannedTopic; isToday: boolean; open: boolean; onToggle: () => void; onLog: (result: RevisionSessionResult) => void;
}) {
  const [rating, setRating] = useState<RecallRating>();
  const [gap, setGap] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (rating) onLog({ kind: "recall", topicId: task.topic.id, rating, gap });
  };
  return <article className="adaptive-session">
    <div className="adaptive-session-heading">
      <div>
        <div className="adaptive-meta">
          <Badge tone={task.status === "running" ? "blue" : "green"}>{task.status === "running" ? "Running subject" : "Completed subject"}</Badge>
          {task.source.isChapter && <Badge tone="purple">Whole chapter</Badge>}
          {task.repair && <Badge tone="amber">Practice follow-up</Badge>}
          {task.weakStreak > 1 && <Badge tone="amber">Repeated weak recall</Badge>}
        </div>
        <h4>{task.topic.name}</h4>
        <p className="small muted">{task.subject.name}{task.chapter && ` · ${task.chapter.name}`} · {task.reviews ? `Recall ${task.reviews + 1}` : "First recall"} · {task.due < dateKey() ? "Was due" : "Due"} {prettyDate(task.due)}</p>
      </div>
      <span className="adaptive-duration"><Clock3 size={15} aria-hidden="true" />{task.minutes} min</span>
    </div>
    <p className="adaptive-reference"><BookOpen size={16} aria-hidden="true" /><span><strong>{task.book}</strong>{task.pages && ` · ${task.pages}`}</span></p>
    {task.gap && <p className="adaptive-gap">Retest <strong>{task.gap}</strong></p>}
    {isToday && <button className="btn secondary small-btn" type="button" aria-expanded={open} onClick={onToggle} aria-label={open ? "Close recall" : `Start recall for ${task.topic.name}`}>{open ? "Close recall" : "Start recall"}</button>}
    {open && <form onSubmit={submit} className="adaptive-session-form">
      <ol className="adaptive-steps">
        <li>{task.source.prompt ? <>Close your source and answer from memory. <strong className="adaptive-prompt">{task.source.prompt}</strong></>
          : task.weakStreak > 1 ? "Close your source. Work through the part you keep missing and explain it with one example."
          : task.source.isChapter ? "Close your source. Sketch the chapter's main ideas from memory and explain how they connect."
          : task.subject.stage === "CSAT"
          ? "Solve a representative problem with your source closed. Explain how you chose the method."
          : "Close your source. Write three key points from memory and explain one example or common confusion."}</li>
        <li>Check your answer against the book or notes. Correct gaps, close the source, and recall the missed points again.</li>
      </ol>
      <fieldset>
        <legend>How well did you recall on the first try?</legend>
        <div className="adaptive-ratings">{recallRatings.map(value => <label className="adaptive-rating" key={value}>
          <input type="radio" name={`rating-${task.topic.id}`} value={value} checked={rating === value} onChange={() => setRating(value)} />
          <span><strong>{recallOptions[value].label}</strong><small>{recallOptions[value].hint}</small></span>
        </label>)}</div>
      </fieldset>
      <label>Gap to retest <small>(optional)</small><input value={gap} onChange={e => setGap(e.target.value)} maxLength={1000} placeholder="A cue for your next review" /></label>
      <button type="submit" className="btn primary small-btn" disabled={!rating}>Save recall</button>
    </form>}
  </article>;
}

function PracticeCard({ task, phase, topics, isToday, open, onToggle, onLog }: {
  task: PlannedPractice; phase: RevisionPlan["phase"]; topics: PlannedTopic[]; isToday: boolean;
  open: boolean; onToggle: () => void; onLog: (result: RevisionSessionResult) => void;
}) {
  const { data } = useData();
  const [gap, setGap] = useState("");
  const [repairTopicId, setRepairTopicId] = useState("");
  const focus = task.topics[0];
  const stateExam = data.settings.examType === "State PSC";
  const paperURL = stateExam ? undefined : officialPapers;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onLog({ kind: task.kind, gap, repairTopicId: repairTopicId || undefined });
  };
  const chapter = task.kind === "mixed" && focus.chapter && task.topics.every(t => t.chapter?.id === focus.chapter?.id) ? focus.chapter : undefined;
  const practiceTitle = chapter ? `Mixed chapter review · ${chapter.name}` :
    task.kind === "mock" ? `${task.fullLength ? "Full-length" : "Sectional"} mock practice` : practiceLabels[task.kind];
  const instructions = task.kind === "mixed"
    ? "Alternate short questions from these topics. Explain which concept fits each question and why. Use your sources to check the distinctions you missed."
    : task.kind === "pyq" ? phase === "Prelims"
      ? "Answer five past questions closed-book. Check the key and explain why you missed or guessed an answer."
      : "Outline an answer to one past question in 10 minutes. Use the next 10 to check the demand, evidence, and gaps."
    : task.fullLength ? `Simulate one timed paper (${phase === "Prelims" ? 120 : 180} min), then spend 30 min reviewing missed, guessed, or slow answers.`
      : phase === "Prelims"
        ? "Use 15 minutes for a timed set on the topics below, then 10 minutes to review. Pick a short mock or a timed excerpt from a longer test."
        : "Write two timed answers in 20 minutes, then spend 10 minutes checking coverage, examples, and time use.";
  return <article className="adaptive-session adaptive-practice">
    <div className="adaptive-session-heading">
      <div>
        <div className="adaptive-meta"><Badge tone="purple">{task.kind === "mixed" ? "Interleaving" : phase}</Badge></div>
        <h4>{practiceTitle}</h4>
        <p>{instructions}</p>
      </div>
      <span className="adaptive-duration"><Clock3 size={15} aria-hidden="true" />{task.minutes} min</span>
    </div>
    <ul className="adaptive-practice-topics" aria-label="Practice topics and reference books">
      {task.topics.map(t => <li key={t.topic.id}><strong>{t.topic.name}</strong><span>{t.book}{t.pages && ` · ${t.pages}`}</span></li>)}
    </ul>
    {isToday && <div className="adaptive-actions">
      {task.kind === "pyq" && (phase === "Prelims" || stateExam) &&
        <Link className="btn secondary small-btn" to={`/pyqs?revision=${encodeURIComponent(focus.topic.id)}`}>Open PYQ practice</Link>}
      {task.kind === "mock" && phase === "Prelims" && !stateExam &&
        <Link className="btn secondary small-btn" to={`/tests/prelims/${task.fullLength ? "full-length" : focus.subject.stage === "CSAT" ? "csat" : "sectional"}`}>Find a mock in Golden Gate</Link>}
      {task.kind !== "mixed" && phase === "Mains" && paperURL &&
        <a className="btn secondary small-btn" href={paperURL} target="_blank" rel="noreferrer">Find UPSC Mains papers</a>}
      {task.kind === "mock" && stateExam &&
        <Link className="btn secondary small-btn" to={`/pyqs?revision=${encodeURIComponent(focus.topic.id)}`}>Find past questions for a timed set</Link>}
      <button className="btn primary small-btn" type="button" aria-expanded={open} onClick={onToggle}>{open ? "Close practice log" : "Log practice"}</button>
    </div>}
    {open && <form className="adaptive-session-form" onSubmit={submit}>
      <label>Topic to retest <small>(optional)</small><select value={repairTopicId} onChange={e => setRepairTopicId(e.target.value)}>
        <option value="">No follow-up topic</option>
        {topics.map(t => <option value={t.topic.id} key={t.topic.id}>{t.subject.name} · {t.topic.name}</option>)}
      </select></label>
      <label>What went wrong or needs another try? <small>(optional)</small><input value={gap} onChange={e => setGap(e.target.value)} maxLength={1000} placeholder="E.g. I mixed up two similar rules" /></label>
      <p className="small muted">Choosing a topic brings its next recall forward if it’s due after tomorrow.</p>
      <button type="submit" className="btn primary small-btn">Save practice</button>
    </form>}
  </article>;
}

function RevisionActivity({ plan, data }: { plan?: RevisionPlan; data: AppData }) {
  const names = new Map(data.topics.map(topic => [topic.id, topic.name]));
  const [limit, setLimit] = useState(20);
  const entries = [
    ...(plan?.reviews ?? []).map(r => ({
      key: `${r.date}:${r.topicId}`, date: r.date, title: names.get(r.topicId),
      result: `${recallOptions[r.rating].label} · next recall set for ${prettyDate(addDays(r.date, r.interval))}`, minutes: r.minutes, gap: r.gap,
    })),
    ...(plan?.practice ?? []).map(p => ({
      key: `${p.date}:${p.kind}`, date: p.date, title: practiceLabels[p.kind],
      result: p.topicIds.map(id => names.get(id)).join(" · "), minutes: p.minutes,
      gap: p.repairTopicId ? [names.get(p.repairTopicId), p.gap].filter(Boolean).join(" · ") : p.gap,
    })),
  ].reverse().sort((a, b) => b.date.localeCompare(a.date));
  return <div className="adaptive-activity">
    <h3>Recent revision activity</h3>
    {entries.length ? <>
      <ul>{entries.slice(0, limit).map(entry => <li key={entry.key}>
        <div><strong>{entry.title}</strong><p>{entry.result}</p>{entry.gap && <p className="small muted">{entry.gap}</p>}</div>
        <span className="small muted">{prettyDate(entry.date)} · {entry.minutes} min</span>
      </li>)}</ul>
      {entries.length > limit && <button className="btn secondary small-btn" type="button" onClick={() => setLimit(n => n + 20)}>Show older sessions</button>}
    </> : <p className="adaptive-empty">Your recall ratings and practice notes will appear here as you log sessions.</p>}
  </div>;
}

function RevisionMethod() {
  return <details className="adaptive-method">
    <summary>Revision method and research</summary>
    <ul>
      <li>Recall first, check your source, then retrieve the missed points again. Repeat on a later day. <a href="https://eric.ed.gov/?id=EJ1036741" target="_blank" rel="noreferrer">Rawson, Dunlosky &amp; Sciartelli, 2013</a></li>
      <li>After a miss, recall again the next day. Successful retrieval widens the gap. The schedule also takes your upcoming exam date into account when you log a review. <a href="https://pubmed.ncbi.nlm.nih.gov/19076480/" target="_blank" rel="noreferrer">Cepeda et al., 2008</a></li>
      <li>Once topics have each been recalled successfully on two separate days, mix questions that require choosing between concepts. Related topics are prioritised when available. <a href="https://pubmed.ncbi.nlm.nih.gov/31556629/" target="_blank" rel="noreferrer">Brunmair &amp; Richter, 2019</a></li>
    </ul>
    <p className="small muted">The ratings, intervals and practice cadence are planning defaults. Use your first closed-book attempt to rate recall.</p>
  </details>;
}
