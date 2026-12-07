import { useState } from "react";
import type { RevisionPlan } from "../types";
import { recallOptions, recalledSuccessfully, type PlannedTopic, type RevisionPlanDay } from "../utils/adaptiveRevision";
import { addDays, prettyDate } from "../utils/date";
import { Badge } from "./ui";

const filters = {
  all: "All reviews",
  due: "Due or overdue",
  attention: "Needs attention",
  new: "Awaiting first recall",
  mixed: "Ready for mixed review",
} as const;
type Filter = keyof typeof filters;

const needsAttention = (topic: PlannedTopic) => topic.repair || topic.weakStreak > 0;
const mixedReady = (topic: PlannedTopic) => !topic.source.isChapter && topic.streak >= 2;

function matchesFilter(topic: PlannedTopic, filter: Filter, today: string) {
  switch (filter) {
    case "all": return true;
    case "due": return topic.due <= today;
    case "attention": return needsAttention(topic);
    case "new": return !topic.lastReview;
    case "mixed": return mixedReady(topic);
  }
}

export function RevisionProgress({ today, plan, topics, schedule, onOpenDay }: {
  today: string; plan?: RevisionPlan; topics: PlannedTopic[]; schedule: RevisionPlanDay[]; onOpenDay: (date: string) => void;
}) {
  const [subjectId, setSubjectId] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  if (!plan?.startedOn || !topics.length) return <p className="adaptive-empty">Start a plan with an active chapter or topic to track revision progress.</p>;

  const from = addDays(today, -6);
  const recent = plan.reviews.filter(review => review.date >= from && review.date <= today);
  const recalled = recent.filter(review => recalledSuccessfully(review.rating)).length;
  const overdue = topics.filter(topic => topic.due < today).length;
  const attention = topics.filter(needsAttention).length;
  const subjects = new Map(topics.map(topic => [topic.subject.id, topic.subject.name]));
  const scheduled = new Map(schedule.flatMap(day => day.recalls.map(task => [task.topic.id, day.date] as const)));
  const term = query.toLowerCase().trim();
  const visible = topics.filter(topic =>
    (!subjectId || topic.subject.id === subjectId) &&
    matchesFilter(topic, filter, today) &&
    (!term || [topic.topic.name, topic.chapter?.name, topic.book].some(name => name?.toLowerCase().includes(term))),
  ).sort((a, b) => a.due.localeCompare(b.due) || a.topic.name.localeCompare(b.topic.name));

  return <section className="adaptive-progress" aria-labelledby="revision-progress-heading">
    <h3 id="revision-progress-heading">Recall progress</h3>
    <dl className="adaptive-progress-totals">
      <div><dt>Overdue</dt><dd>{overdue}</dd></div>
      <div><dt>Needs attention</dt><dd>{attention}</dd></div>
      <div><dt>Successful first tries · last 7 days</dt><dd>{recent.length ? `${recalled} of ${recent.length}` : "—"}</dd></div>
    </dl>
    <div className="adaptive-fields">
      <label>Find a chapter or topic<input type="search" value={query} onChange={e => { setQuery(e.target.value); setLimit(20); }} /></label>
      <label>Progress subject<select value={subjectId} onChange={e => { setSubjectId(e.target.value); setLimit(20); }}>
        <option value="">All subjects</option>
        {[...subjects].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Show<select value={filter} onChange={e => { setFilter(e.target.value as Filter); setLimit(20); }}>
        {Object.entries(filters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    {visible.length ? <ul className="adaptive-progress-list">
      {visible.slice(0, limit).map(topic => {
        const day = scheduled.get(topic.topic.id);
        return <li key={topic.topic.id}>
          <div>
            <strong>{topic.topic.name}</strong>
            <p className="small muted">{topic.subject.name}{topic.chapter && ` · ${topic.chapter.name}`}{topic.source.isChapter && " · Whole chapter"}</p>
            <div className="adaptive-meta">
              {topic.lastReview && <Badge tone={recalledSuccessfully(topic.lastReview.rating) ? "green" : "amber"}>{recallOptions[topic.lastReview.rating].label} · {prettyDate(topic.lastReview.date)}</Badge>}
              {topic.repair && <Badge tone="amber">Practice follow-up</Badge>}
              {topic.weakStreak > 1 && <Badge tone="amber">{topic.weakStreak} weak recalls in a row</Badge>}
              {!topic.lastReview && <Badge tone="gray">First recall pending</Badge>}
              {mixedReady(topic) && <Badge tone="purple">Mixed review ready</Badge>}
            </div>
          </div>
          <div className="adaptive-progress-dates">
            <span className={topic.due < today ? "red-text" : undefined}>Due {prettyDate(topic.due)}</span>
            {day && <button type="button" className="text-btn"
              aria-label={`Open the plan for ${topic.topic.name} on ${prettyDate(day)}`}
              onClick={() => onOpenDay(day)}>Planned {prettyDate(day)}</button>}
          </div>
        </li>;
      })}
    </ul> : <p className="adaptive-empty">No reviews match these filters.</p>}
    {visible.length > limit && <button type="button" className="btn secondary small-btn" onClick={() => setLimit(n => n + 20)}>Show more reviews</button>}
  </section>;
}
