import { useMemo, useState } from "react";
import { ArrowRight, BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Plus, RotateCcw, Search } from "lucide-react";
import { useData } from "../hooks/useData";
import { useToday } from "../hooks/useToday";
import type { Revision as Review, RevisionPractice } from "../types";
import { addDays, dateRange, monthStart, monthsAgo, prettyDate, weekStart } from "../utils/date";
import { buildRevisionSchedule, plannedTopics, practiceLabels, recallOptions, type RevisionPlanDay } from "../utils/adaptiveRevision";
import { isRevisionPaused, latestRevision, nextScheduledRevision, pendingRevisions, revisionCheckpoints, revisionGroups, revisionMinutes, revisionSource, successfulRecall } from "../utils/revision";
import { Badge, EmptyState, PageHeader } from "../components/ui";
import { RevisionPlanSetup } from "../components/RevisionPlanSetup";
import { RevisionPracticeCard } from "../components/RevisionPractice";
import "../adaptive-revision.css";
import "../revision-planner.css";

const views = {
  daily: "Daily plan", scheduled: "All scheduled", history: "History",
  progress: "Progress", setup: "Subjects & settings",
} as const;
type View = keyof typeof views;
const fullDate = (date: string) => prettyDate(date, { day: "numeric", month: "short", year: "numeric" });

export default function Revision() {
  const { data, setEditor } = useData();
  const today = useToday();
  const [view, setView] = useState<View>("daily");
  const [selectedDate, setSelectedDate] = useState("");
  const [scheduledScope, setScheduledScope] = useState("all");
  const [dailyKey, setDailyKey] = useState(0);
  const scheduled = useMemo(() => pendingRevisions(data, true), [data]);
  const active = useMemo(() => pendingRevisions(data), [data]);
  const completed = useMemo(() => [...data.revisions].reverse().filter(r => r.completedDate)
    .sort((a, b) => b.completedDate.localeCompare(a.completedDate)), [data]);
  const forecast = useMemo(() => buildRevisionSchedule(data, today, 14), [data, today]);
  const latestIds = useMemo(() => new Set([...revisionGroups(data).values()].flatMap(records => {
    const last = latestRevision(records);
    return last ? [last.id] : [];
  })), [data]);
  const due = active.filter(r => r.dueDate <= today);
  const todayCompleted = completed.filter(r => r.completedDate === today);
  const upcoming = active.filter(r => r.dueDate > today);
  const openScheduled = (date = "", scope = "all") => { setSelectedDate(date); setScheduledScope(scope); setView("scheduled"); };
  const goToday = () => { setView("daily"); setDailyKey(key => key + 1); };
  const add = () => setEditor({ collection: "revisions", revisionMode: "schedule", preset: { dueDate: view === "scheduled" && selectedDate ? selectedDate : today } });
  const log = () => setEditor({ collection: "revisions", revisionMode: "complete", preset: { completedDate: today } });
  return <div className="revision-planner">
    <PageHeader title="Revision planner" description="Recall from memory, repair your gaps and keep every topic on a continuous review schedule."
      action={<div className="button-group rp-header-actions">
        <button type="button" className="btn secondary" onClick={log}><Check size={16} />Log completed revision</button>
        <button type="button" className="btn primary" onClick={add}><Plus size={16} />Schedule revision</button>
      </div>} />
    <section className="card rp-cycle" aria-label="Revision checkpoints">
      <div className="rp-cycle-title"><RotateCcw size={20} /><div><h2>Active recall + spaced repetition</h2><p>Every completion schedules the next review automatically.</p></div></div>
      <div className="rp-cycle-steps">{revisionCheckpoints.map((step, i) => <div key={step.label}>
        <span className="rp-cycle-step">{step.label}</span><strong>{step.name}</strong>{i === 4 && <small>Continues monthly</small>}
      </div>)}</div>
    </section>
    <div className="rp-metrics" aria-label="Revision queue totals">
      <button type="button" className="card rp-metric rp-overdue" onClick={goToday}><small>Overdue</small><strong>{due.filter(r => r.dueDate < today).length}</strong><span>Needs attention</span></button>
      <button type="button" className="card rp-metric" onClick={goToday}><small>Due today</small><strong>{due.filter(r => r.dueDate === today).length}</strong><span>{fullDate(today)}</span></button>
      <button type="button" className="card rp-metric" onClick={() => openScheduled("", "upcoming")}><small>Upcoming</small><strong>{upcoming.length}</strong><span>{upcoming[0] ? `Next ${fullDate(upcoming[0].dueDate)}` : "No future reviews"}</span></button>
      <button type="button" className="card rp-metric rp-done" onClick={() => setView("history")}><small>Completed today</small><strong>{todayCompleted.length}</strong><span>{todayCompleted.reduce((sum, r) => sum + (r.review?.minutes ?? 0), 0)} min logged</span></button>
    </div>
    <nav className="rp-tabs" role="tablist" aria-label="Revision views">
      {Object.entries(views).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => { setView(key as View); if (key === "scheduled") { setSelectedDate(""); setScheduledScope("all"); } }}>
        {label}{key === "daily" && due.length > 0 && <span>{due.length}</span>}{key === "scheduled" && scheduled.length > 0 && <span>{scheduled.length}</span>}
      </button>)}
    </nav>
    {view === "daily" && <DailyPlan key={dailyKey} today={today} forecast={forecast} active={active} completed={todayCompleted} latestIds={latestIds}
      onScheduled={openScheduled} onSetup={() => setView("setup")} onHistory={() => setView("history")} onAdd={add} />}
    {view === "scheduled" && <ScheduledReviews today={today} records={scheduled} completed={completed} selected={selectedDate} onSelect={setSelectedDate} status={scheduledScope} onStatus={setScheduledScope} onAdd={add} />}
    {view === "history" && <RevisionHistory records={completed} latestIds={latestIds} onLog={log} />}
    {view === "progress" && <Progress today={today} />}
    {view === "setup" && <section className="card adaptive-revision rp-setup" aria-label="Revision subjects and settings">
      <div className="rp-card-heading"><h2>Build your revision library</h2></div>
      <RevisionPlanSetup today={today} onStart={() => setView("daily")} />
    </section>}
    <RevisionMethod />
  </div>;
}

function ReviewCard({ record, today, recommended, compact = false }: {
  record: Review; today: string; recommended?: boolean; compact?: boolean;
}) {
  const { data, setEditor } = useData();
  const source = revisionSource(data, record.topicId);
  const paused = isRevisionPaused(data, record);
  const step = revisionCheckpoints[record.cycleStep ?? 0];
  const overdue = record.dueDate < today;
  const status = paused ? "Paused" : overdue ? "Overdue" : record.dueDate === today ? "Due today" : "Upcoming";
  return <article className={`rp-review ${compact ? "rp-review-compact" : ""} ${record.repair ? "rp-review-repair" : ""}`} data-review-id={record.id}>
    <div className="rp-review-main">
      <div className="rp-review-badges"><Badge tone={paused ? "gray" : overdue ? "red" : record.dueDate === today ? "amber" : "blue"}>{status}</Badge>
        <span>{step.label} · {step.name}</span>
        {recommended && <Badge tone="green">In daily plan</Badge>}
      </div>
      <h4>{source.topic?.name || "Saved revision"}</h4>
      <p className="rp-review-subject">{source.subject?.name || "Choose a topic"}{source.chapter && source.chapter.id !== record.topicId && ` · ${source.chapter.name}`}
        {data.revisionPlan?.subjects.some(s => s.subjectId === record.subjectId) && ` · ${source.status === "completed" ? "Completed subject" : "Running subject"}`}</p>
      <div className="rp-review-reference"><BookOpen size={15} /><span>{source.book || "Add a reference book in setup"}{source.pages && ` · ${source.pages}`}</span></div>
      {!compact && record.notes && <p className="small muted rp-review-note">{record.notes}</p>}
      {record.repair && <p className="rp-repair small">{record.repair}</p>}
    </div>
    <div className="rp-review-side">
      <div className="rp-review-date"><CalendarDays size={15} /><strong>{fullDate(record.dueDate)}</strong><span><Clock3 size={13} />{revisionMinutes(record)} min</span></div>
      <div className="rp-review-actions">
        <button type="button" className="btn primary small-btn" aria-label={`Complete ${source.topic?.name || "scheduled revision"} due ${fullDate(record.dueDate)}`}
          onClick={() => setEditor({ collection: "revisions", record, revisionMode: "complete" })}><Check size={15} />Complete</button>
        <button type="button" className="btn secondary small-btn" onClick={() => setEditor({ collection: "revisions", record, revisionMode: "schedule" })}>Reschedule</button>
      </div>
    </div>
  </article>;
}

function DailyPlan({ today, forecast, active, completed, latestIds, onScheduled, onSetup, onHistory, onAdd }: {
  today: string; forecast: RevisionPlanDay[]; active: Review[]; completed: Review[]; latestIds: Set<string>;
  onScheduled: (date?: string) => void; onSetup: () => void; onHistory: () => void; onAdd: () => void;
}) {
  const { data } = useData();
  const plan = data.revisionPlan;
  const [week, setWeek] = useState(0);
  const [date, setDate] = useState(today);
  const [limit, setLimit] = useState(30);
  const days = forecast.slice(week * 7, week * 7 + 7);
  const day = days.find(d => d.date === date) ?? days[0];
  const isToday = day.date === today;
  const recommended = new Set(day.recalls.map(r => r.record.id));
  const due = active.filter(r => isToday ? r.dueDate <= today : r.dueDate === day.date);
  const rows = [...day.recalls.map(r => r.record), ...due.filter(r => !recommended.has(r.id))];
  const next = active.filter(r => r.dueDate > day.date && !recommended.has(r.id));
  const pausedSubjects = new Set(plan?.subjects.filter(s => s.paused).map(s => s.subjectId));
  const readyTopics = new Set(plan?.topics.filter(t => !t.paused).map(t => t.topicId));
  const hasReady = data.topics.some(t => readyTopics.has(t.id) && !pausedSubjects.has(t.subjectId));
  const budget = day.budget;
  const elapsed = Math.min(100, budget ? day.doneMinutes / budget * 100 : 0);
  const planned = Math.min(100 - elapsed, budget ? day.plannedMinutes / budget * 100 : 0);
  return <>
    {!plan?.startedOn && (hasReady || (!active.length && !completed.length)) && <section className="card rp-onboarding">
      <div><h2>{hasReady ? "Your topics are ready" : "Start with your subjects and books"}</h2><p>{hasReady ? "Choose your available review time and start your daily plan in settings." : "Add your running and completed subjects, chapters and topics. Mark studied topics ready to build your daily plan."}</p></div>
      <button type="button" className="btn primary" onClick={onSetup}>{hasReady ? "Finish setup" : "Set up subjects & topics"} <ArrowRight size={16} /></button>
    </section>}
    <section className="card rp-forecast" aria-label="Fourteen-day revision forecast">
      <div className="rp-card-heading"><div><h2>Daily schedule</h2><p className="small muted">{fullDate(days[0].date)} – {fullDate(days.at(-1)!.date)}</p></div>
        <div className="button-group"><button className="icon-btn" aria-label="Previous seven days" disabled={week === 0} onClick={() => { setWeek(0); setDate(today); setLimit(30); }}><ChevronLeft size={20} /></button>
          <button type="button" className="text-btn" onClick={() => { setWeek(0); setDate(today); setLimit(30); }}>Today</button>
          <button className="icon-btn" aria-label="Following seven days" disabled={week === 1} onClick={() => { setWeek(1); setDate(forecast[7].date); setLimit(30); }}><ChevronRight size={20} /></button></div>
      </div>
      <div className="rp-days" role="group" aria-label="Select a study day">{days.map(d => {
        const count = active.filter(r => r.dueDate === d.date).length;
        return <button key={d.date} type="button" aria-pressed={d.date === day.date} aria-label={`${fullDate(d.date)}, ${count} scheduled, ${d.plannedMinutes} minutes planned`} onClick={() => { setDate(d.date); setLimit(30); }}>
          <small>{d.date === today ? "Today" : prettyDate(d.date, { weekday: "short" })}</small><strong>{Number(d.date.slice(-2))}</strong>
          <span>{!d.budget ? "Rest" : d.plannedMinutes ? `${d.plannedMinutes}m` : "—"}</span>{count > 0 && <i>{count} due</i>}
        </button>;
      })}</div>
      <div className="rp-budget"><div><strong>{prettyDate(day.date, { weekday: "long", day: "numeric", month: "short" })}</strong><span>{budget ? `${day.doneMinutes} min logged · ${day.plannedMinutes} min planned · ${budget} min available` : "Rest day · All scheduled reviews are available"}</span></div>
        {budget > 0 && <div className="rp-budget-track" aria-label={`${day.doneMinutes} logged and ${day.plannedMinutes} planned of ${budget} minutes`}><span style={{ width: `${elapsed}%` }} /><span style={{ width: `${planned}%` }} /></div>}
      </div>
    </section>
    {isToday && completed.length > 0 && <section className="card rp-today-completed" aria-label="Completed today and next reviews">
      <div className="rp-card-heading"><div className="rp-section-title"><Check size={19} /><h2>Completed today</h2></div><button type="button" className="text-btn" onClick={onHistory}>View history <ArrowRight size={14} /></button></div>
      <div className="rp-receipts">{completed.slice(0, 5).map(r => <HistoryReview key={r.id} record={r} latest={latestIds.has(r.id)} compact />)}</div>
    </section>}
    <div className="rp-daily-layout">
      <section className="card rp-queue" aria-label="Reviews for selected day">
        <div className="rp-card-heading"><div><h2>{isToday ? "Today's review queue" : "Reviews for this day"}</h2>
          <p className="small muted">{rows.length} scheduled · {day.recalls.length} fit your planned time{day.waiting > 0 && ` · ${day.waiting} carry forward`}</p></div>
          <button type="button" className="text-btn" onClick={() => onScheduled(isToday ? "" : day.date)}>View all <ArrowRight size={14} /></button></div>
        {!rows.length ? <EmptyState title={isToday ? "You're caught up with due reviews." : "No recalls planned for this day."}
          text={active.length ? "Your upcoming reviews are available below." : "Choose a topic you've studied and schedule its first recall."}
          action={!active.length ? "Schedule revision" : undefined} onAction={!active.length ? onAdd : undefined} /> :
          <div className="rp-review-list">{rows.slice(0, limit).map(r => <ReviewCard key={r.id} record={r} today={today} recommended={recommended.has(r.id)} />)}</div>}
        {rows.length > limit && <button type="button" className="btn secondary small-btn" onClick={() => setLimit(n => n + 30)}>Show more reviews</button>}
      </section>
      <div className="rp-daily-side">
        {day.practice ? <RevisionPracticeCard key={`${day.date}:${day.practice.kind}:${day.practice.topics.map(t => t.topic.id).join(",")}`} task={day.practice} phase={plan?.phase ?? "Prelims"} today={today} /> :
          <section className="card rp-practice-card"><h3>Exam practice</h3><p>{plan?.startedOn ? "PYQs, mixed recall and mocks will appear here as their next sessions become due." : "Add ready topics and start your plan to get PYQ and mock suggestions."}</p>
            {!plan?.startedOn && <button type="button" className="btn secondary small-btn" onClick={onSetup}>Manage topics</button>}</section>}
        <section className="card rp-next" aria-label="Next scheduled reviews"><div className="rp-card-heading"><h3>Next scheduled reviews</h3><button type="button" className="text-btn" onClick={() => onScheduled()}>All <ArrowRight size={14} /></button></div>
          {next.length ? <div className="rp-review-list">{next.slice(0, 5).map(r => <ReviewCard key={r.id} record={r} today={today} compact />)}</div>
            : <p className="small muted">Complete a review to schedule its next date.</p>}
        </section>
      </div>
    </div>
  </>;
}

function RevisionCalendar({ today, records, completed, selected, onSelect }: {
  today: string; records: Review[]; completed: Review[]; selected: string; onSelect: (date: string) => void;
}) {
  const [month, setMonth] = useState(monthStart(selected || today));
  const dates = dateRange(weekStart(month), addDays(weekStart(month), 41));
  const counts = useMemo(() => {
    const result = new Map<string, { pending: number; completed: number }>();
    for (const r of records) {
      const count = result.get(r.dueDate) ?? { pending: 0, completed: 0 };
      count.pending++; result.set(r.dueDate, count);
    }
    for (const r of completed) {
      const count = result.get(r.completedDate) ?? { pending: 0, completed: 0 };
      count.completed++; result.set(r.completedDate, count);
    }
    return result;
  }, [records, completed]);
  return <section className="card rp-calendar" aria-label="Revision calendar">
    <div className="rp-card-heading"><h2>{prettyDate(month, { month: "long", year: "numeric" })}</h2><div className="button-group">
      <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(monthsAgo(month, 1))}><ChevronLeft size={20} /></button>
      <button type="button" className="text-btn" onClick={() => { setMonth(monthStart(today)); onSelect(today); }}>Today</button>
      <button type="button" className="icon-btn" aria-label="Next month" onClick={() => setMonth(monthsAgo(month, -1))}><ChevronRight size={20} /></button>
    </div></div>
    <div className="rp-calendar-grid">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <span className="rp-weekday" key={d}>{d}</span>)}
      {dates.map(date => {
        const count = counts.get(date);
        return <button type="button" key={date} aria-pressed={date === selected} className={`rp-calendar-cell ${date.slice(0, 7) !== month.slice(0, 7) ? "rp-outside" : ""} ${date === today ? "rp-today" : ""}`}
          aria-label={`${fullDate(date)}, ${count?.pending ?? 0} scheduled, ${count?.completed ?? 0} completed`} onClick={() => onSelect(date)}>
          <strong>{Number(date.slice(-2))}</strong>
          {(count?.pending ?? 0) > 0 && <small className={date < today ? "rp-calendar-late" : "rp-calendar-due"}>{count!.pending} due</small>}
          {(count?.completed ?? 0) > 0 && <small className="rp-calendar-complete">{count!.completed} done</small>}
        </button>;
      })}</div>
    <p className="small muted">Select any date to see its scheduled reviews.</p>
  </section>;
}

function ScheduledReviews({ today, records, completed, selected, onSelect, status, onStatus, onAdd }: {
  today: string; records: Review[]; completed: Review[]; selected: string; onSelect: (date: string) => void; status: string; onStatus: (status: string) => void; onAdd: () => void;
}) {
  const { data } = useData();
  const [query, setQuery] = useState(""), [subjectId, setSubjectId] = useState(""), [limit, setLimit] = useState(30);
  const term = query.trim().toLowerCase();
  const visible = records.filter(r => {
    if ((selected && r.dueDate !== selected) || (subjectId && r.subjectId !== subjectId)) return false;
    const paused = isRevisionPaused(data, r);
    if (status === "due" && (paused || r.dueDate > today)) return false;
    if (status === "upcoming" && (paused || r.dueDate <= today)) return false;
    if (status === "paused" && !paused) return false;
    if (!term) return true;
    const context = revisionSource(data, r.topicId);
    return [context.topic?.name, context.subject?.name, context.chapter?.name, context.book].some(s => s?.toLowerCase().includes(term));
  });
  const ids = new Set(records.map(r => r.subjectId));
  return <div className="rp-scheduled-layout">
    <RevisionCalendar today={today} records={records} completed={completed} selected={selected} onSelect={date => { onSelect(date); setLimit(30); }} />
    <section className="card rp-queue" aria-label="All scheduled reviews">
      <div className="rp-card-heading"><div><h2>{selected ? fullDate(selected) : "All scheduled reviews"}</h2><p className="small muted">{visible.length} {visible.length === 1 ? "review" : "reviews"}</p></div>
        {selected && <button type="button" className="text-btn" onClick={() => { onSelect(""); setLimit(30); }}>All dates</button>}</div>
      <div className="rp-filters">
        <label className="rp-search"><Search size={16} /><input type="search" aria-label="Find scheduled reviews" placeholder="Find subject, chapter, topic or book" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} /></label>
        <label><span className="sr-only">Subject filter</span><select aria-label="Subject filter" value={subjectId} onChange={e => { setSubjectId(e.target.value); setLimit(30); }}><option value="">All subjects</option>
          {data.subjects.filter(s => ids.has(s.id)).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label><span className="sr-only">Review status</span><select aria-label="Review status" value={status} onChange={e => { onStatus(e.target.value); setLimit(30); }}><option value="all">All statuses</option><option value="due">Due and overdue</option><option value="upcoming">Upcoming</option><option value="paused">Paused</option></select></label>
        <label><span className="sr-only">Review date filter</span><input type="date" aria-label="Review date filter" value={selected} onChange={e => { onSelect(e.target.value); setLimit(30); }} /></label>
      </div>
      {visible.length ? <div className="rp-review-list">{visible.slice(0, limit).map(r => <ReviewCard key={r.id} record={r} today={today} />)}</div>
        : <EmptyState title="No scheduled reviews match." text="Choose another date or add a review to your schedule." action="Schedule revision" onAction={onAdd} />}
      {visible.length > limit && <button type="button" className="btn secondary small-btn" onClick={() => setLimit(n => n + 30)}>Show more reviews</button>}
    </section>
  </div>;
}

function HistoryReview({ record, latest, compact = false }: { record: Review; latest: boolean; compact?: boolean }) {
  const { data, setEditor } = useData();
  const context = revisionSource(data, record.topicId);
  const next = latest ? nextScheduledRevision(data, record.topicId) : undefined;
  const rating = record.review?.rating;
  return <article className={`rp-history-review ${compact ? "rp-history-compact" : ""}`} data-completed-id={record.id}>
    <div><div className="rp-review-badges"><Badge tone={rating ? successfulRecall(rating) ? "green" : "amber" : "gray"}>{rating ? recallOptions[rating].label : "Completed"}</Badge>
      <small>{fullDate(record.completedDate)}{record.review?.minutes && ` · ${record.review.minutes} min`}</small></div>
      <h4>{context.topic?.name || "Saved revision"}</h4>
      {!compact && <p className="small muted">{context.subject?.name}{context.chapter && ` · ${context.chapter.name}`}</p>}
      {record.review?.gap && <p className="small rp-repair">{record.review.gap}</p>}
      {!compact && <button type="button" className="text-btn" onClick={() => setEditor({ collection: "revisions", record })}>View / edit notes</button>}
    </div>
    {next ? <div className="rp-history-next">
      <small>Next review scheduled</small><strong>{fullDate(next.dueDate)}</strong><span>{revisionCheckpoints[next.cycleStep ?? 0].label} · {revisionCheckpoints[next.cycleStep ?? 0].name}</span>
      <div className="rp-review-actions"><button type="button" className="btn primary small-btn" onClick={() => setEditor({ collection: "revisions", record: next, revisionMode: "complete" })}>Complete next</button>
        <button type="button" className="btn secondary small-btn" onClick={() => setEditor({ collection: "revisions", record: next })}>Reschedule</button></div>
    </div> : !compact && record.review?.nextDate && <div className="rp-history-next"><small>Follow-up date at completion</small><strong>{fullDate(record.review.nextDate)}</strong></div>}
  </article>;
}

function PracticeHistory({ practice }: { practice: RevisionPractice }) {
  const { data } = useData();
  const names = new Map(data.topics.map(t => [t.id, t.name]));
  const repairs = practice.repairTopicIds ?? (practice.repairTopicId ? [practice.repairTopicId] : []);
  return <article className="rp-history-review"><div>
    <div className="rp-review-badges"><Badge tone="purple">Practice</Badge><small>{fullDate(practice.date)} · {practice.minutes} min</small></div>
    <h4>{practiceLabels[practice.kind]}</h4><p>{practice.topicIds.map(id => names.get(id)).filter(Boolean).join(" · ")}</p>
    {practice.gap && <p className="small rp-repair">{practice.gap}</p>}{repairs.length > 0 && <p className="small muted">Repair topics — {repairs.map(id => names.get(id)).filter(Boolean).join(", ")}</p>}
  </div>{practice.attempted !== undefined && <div className="rp-history-next"><small>Correct answers</small><strong>{practice.correct} / {practice.attempted}</strong></div>}</article>;
}

function RevisionHistory({ records, latestIds, onLog }: { records: Review[]; latestIds: Set<string>; onLog: () => void }) {
  const { data } = useData();
  const [query, setQuery] = useState(""), [kind, setKind] = useState("all"), [limit, setLimit] = useState(30);
  const term = query.trim().toLowerCase();
  const names = new Map(data.topics.map(t => [t.id, t.name]));
  const reviews = (kind === "practice" ? [] : records).filter(r => {
    if (!term) return true;
    const source = revisionSource(data, r.topicId);
    return [source.topic?.name, source.subject?.name, source.chapter?.name, source.book].some(v => v?.toLowerCase().includes(term));
  }).map(r => ({ key: r.id, date: r.completedDate, element: <HistoryReview record={r} latest={latestIds.has(r.id)} /> }));
  const practice = (kind === "reviews" ? [] : data.revisionPlan?.practice ?? []).filter(p =>
    !term || practiceLabels[p.kind].toLowerCase().includes(term) || p.topicIds.some(id => names.get(id)?.toLowerCase().includes(term)),
  ).map(p => ({ key: `${p.date}:${p.kind}`, date: p.date, element: <PracticeHistory practice={p} /> }));
  const entries = [...reviews, ...practice].sort((a, b) => b.date.localeCompare(a.date));
  return <section className="card rp-history"><div className="rp-card-heading"><div><h2>Revision history</h2><p className="small muted">{entries.length} logged sessions</p></div>
    <button type="button" className="btn secondary small-btn" onClick={onLog}>Log completed revision</button></div>
    <div className="rp-filters"><label className="rp-search"><Search size={16} /><input type="search" aria-label="Search revision history" placeholder="Find a topic or practice" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} /></label>
      <select aria-label="History type" value={kind} onChange={e => { setKind(e.target.value); setLimit(30); }}><option value="all">All sessions</option><option value="reviews">Recalls</option><option value="practice">Practice</option></select></div>
    {entries.length ? <div className="rp-review-list">{entries.slice(0, limit).map(entry => <div key={entry.key}>{entry.element}</div>)}</div>
      : <EmptyState title="No sessions here yet." text="Log a completed revision to start tracking your recall and next dates." action="Log completed revision" onAction={onLog} />}
    {entries.length > limit && <button type="button" className="btn secondary small-btn" onClick={() => setLimit(n => n + 30)}>Show older sessions</button>}
  </section>;
}

function Progress({ today }: { today: string }) {
  const { data, setEditor } = useData();
  const [query, setQuery] = useState(""), [filter, setFilter] = useState("all"), [limit, setLimit] = useState(30);
  const topics = useMemo(() => plannedTopics(data, today, true).filter(t => t.record || t.reviews), [data, today]);
  const last7 = data.revisions.filter(r => !r.demo && !!r.review?.rating && r.completedDate >= addDays(today, -6) && r.completedDate <= today);
  const success = last7.filter(r => successfulRecall(r.review?.rating)).length;
  const paused = (t: (typeof topics)[number]) => isRevisionPaused(data, { subjectId: t.subject.id, topicId: t.topic.id });
  const needsAttention = (t: (typeof topics)[number]) => !paused(t) && (t.repair || t.weakStreak > 0 || !!t.record && t.due < today);
  const readyToMix = (t: (typeof topics)[number]) => !paused(t) && !t.source.isChapter && t.streak >= 2;
  const term = query.trim().toLowerCase();
  const visible = topics.filter(t => {
    if (filter === "weak" && !needsAttention(t)) return false;
    if (filter === "mixed" && !readyToMix(t)) return false;
    if ((filter === "running" || filter === "completed") && t.status !== filter) return false;
    return !term || [t.topic.name, t.subject.name, t.chapter?.name, t.book].some(v => v?.toLowerCase().includes(term));
  }).sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || a.due.localeCompare(b.due));
  return <section className="card rp-progress"><div className="rp-card-heading"><h2>Recall progress</h2></div>
    <div className="rp-progress-metrics">
      <div><small>Successful first attempts · last 7 days</small><strong>{last7.length ? `${Math.round(success / last7.length * 100)}%` : "—"}</strong><span>{success} of {last7.length} rated recalls</span></div>
      <div><small>Topics needing attention</small><strong>{topics.filter(needsAttention).length}</strong><span>Weak recall or overdue</span></div>
      <div><small>Ready to combine</small><strong>{topics.filter(readyToMix).length}</strong><span>2+ successful recall days</span></div>
    </div>
    <div className="rp-filters"><label className="rp-search"><Search size={16} /><input type="search" aria-label="Find topic progress" placeholder="Find subject, topic or book" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} /></label>
      <select aria-label="Progress filter" value={filter} onChange={e => { setFilter(e.target.value); setLimit(30); }}><option value="all">All topics</option><option value="weak">Needs attention</option><option value="mixed">Ready for mixed review</option><option value="running">Running subjects</option><option value="completed">Completed subjects</option></select></div>
    <div className="rp-review-list">{visible.slice(0, limit).map(t => {
      const step = t.record?.cycleStep ?? t.lastReview?.cycleStep ?? 0;
      const paused = isRevisionPaused(data, { subjectId: t.subject.id, topicId: t.topic.id });
      return <article key={t.topic.id} className="rp-progress-row"><div><h4>{t.topic.name}</h4><p className="small muted">{t.subject.name}{t.chapter && ` · ${t.chapter.name}`}</p>
        <div className="rp-review-badges"><Badge tone={paused ? "gray" : t.status === "completed" ? "green" : "blue"}>{paused ? "Paused" : t.status === "completed" ? "Completed subject" : "Running subject"}</Badge>
          {t.lastReview?.review?.rating && <Badge tone={successfulRecall(t.lastReview.review.rating) ? "green" : "amber"}>{recallOptions[t.lastReview.review.rating].label}</Badge>}
          <span>{t.reviews} reviews · {t.streak} successful days</span></div>
        <div className="rp-checkpoint-bar" aria-label={`Current checkpoint ${revisionCheckpoints[step].label}`}>{revisionCheckpoints.map((checkpoint, i) => <span key={checkpoint.label} className={i < step ? "rp-stage-done" : i === step ? "rp-stage-current" : ""}>{checkpoint.label}</span>)}</div>
      </div><div className="rp-progress-action">{t.record ? <><small>Next due</small><strong>{fullDate(t.record.dueDate)}</strong><button type="button" className="btn primary small-btn" onClick={() => setEditor({ collection: "revisions", record: t.record, revisionMode: "complete" })}>Complete review</button></> : <span className="small muted">No review scheduled</span>}</div></article>;
    })}</div>
    {!visible.length && <p className="rp-empty">Topic progress appears when you schedule or log a review.</p>}
    {visible.length > limit && <button type="button" className="btn secondary small-btn" onClick={() => setLimit(n => n + 30)}>Show more topics</button>}
  </section>;
}

function RevisionMethod() {
  return <details className="card rp-method"><summary>How the planner chooses review dates</summary>
    <div className="rp-method-content">
      <p>Day 1 is the day you learn a ready topic. Successful on-time recalls lead to Day 3, Day 7, Day 21 and then maintenance. Late or early completions use the actual date you enter.</p>
      <ul>
        <li><strong>Forgot.</strong> Retry tomorrow and rebuild from Day 1.</li>
        <li><strong>Partial.</strong> Repeat the current checkpoint in 1–2 days.</li>
        <li><strong>Recalled or fluent.</strong> Advance to the next checkpoint. Maintenance reviews repeat every 21–30 days.</li>
        <li>Nearby exam dates shorten the interval. You can also choose your own next date. Your available daily minutes guide the plan.</li>
        <li>After two successful recall days, suitable topics enter mixed review. PYQs and timed mocks help reveal new gaps.</li>
      </ul>
      <p className="small muted">Retrieval practice and distributed study are supported by learning research. The 1–3–7–21 sequence, ratings and daily minutes are practical planning defaults.</p>
      <p className="rp-research"><a href="https://pubmed.ncbi.nlm.nih.gov/16507066/" target="_blank" rel="noreferrer">Retrieval practice · Roediger & Karpicke (2006)</a>
        <a href="https://pubmed.ncbi.nlm.nih.gov/16719566/" target="_blank" rel="noreferrer">Spacing · Cepeda et al. (2006)</a>
        <a href="https://pubmed.ncbi.nlm.nih.gov/31556629/" target="_blank" rel="noreferrer">Interleaving · Brunmair & Richter (2019)</a></p>
    </div>
  </details>;
}
