import { useData } from "../hooks/useData";
import type { Revision } from "../types";
import { dateKey, prettyDate } from "../utils/date";
import { suggestRevisionFollowUp } from "../utils/revision";

export function RevisionFollowUp({ revision, today = dateKey() }: { revision: Revision; today?: string }) {
  const { data, scheduleFollowUp } = useData();
  const next = suggestRevisionFollowUp(data, revision, today);
  if (!next) return null;
  if (next.record?.completedDate) return <span className="small positive">Follow-up completed {prettyDate(next.record.completedDate)}</span>;
  return <div className="manual-follow-up">
    <span className="small">{next.record ? "Next revision due" : "Suggested next revision"} <strong>{prettyDate(next.dueDate)}</strong></span>
    {!next.record && <button type="button" className="btn secondary small-btn" onClick={() => scheduleFollowUp(revision.id)}>Schedule follow-up</button>}
  </div>;
}
