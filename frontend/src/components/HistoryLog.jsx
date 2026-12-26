import { AnimatePresence, motion } from "framer-motion";
import { Eraser, History } from "lucide-react";

function matchesEvent(event, query) {
  if (!query) return true;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const idStr = event.allocation_id != null ? `#${event.allocation_id}` : "";
  const statusStr = event.success ? "success ok" : "failed error";
  const tags = [
    event.split ? "split" : "",
    event.merged_prev || event.merged_next ? "merge coalesce merged" : "",
  ].join(" ");
  return (
    event.operation.toLowerCase().includes(q) ||
    idStr.includes(q) ||
    statusStr.includes(q) ||
    tags.includes(q) ||
    (event.message && event.message.toLowerCase().includes(q)) ||
    (event.error && event.error.toLowerCase().includes(q))
  );
}

export default function HistoryLog({
  events,
  onClear,
  searchQuery = "",
  expanded = false,
}) {
  const filtered = events.filter((e) => matchesEvent(e, searchQuery));

  return (
    <section
      className={`pin-card history ${expanded ? "expanded" : ""}`}
      aria-label="Operation history"
    >
      <div className="card-head compact">
        <div>
          <h2>
            <History size={16} /> Operation History
          </h2>
          <p className="card-sub">
            {searchQuery
              ? `${filtered.length} of ${events.length} matching events`
              : "Backend-recorded allocations, splits, frees & merges"}
          </p>
        </div>
        <div className="history-tools">
          <span className="count-badge mono">{events.length}</span>
          {events.length > 0 && (
            <button
              type="button"
              className="icon-btn"
              onClick={onClear}
              title="Clear history view"
              aria-label="Clear history view"
            >
              <Eraser size={14} />
            </button>
          )}
        </div>
      </div>

      {events.length === 0 ? (
        <div className="empty-box compact">
          No operations shown. Allocate or deallocate memory to see live C events.
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-box compact">
          No events match “{searchQuery}”.
        </div>
      ) : (
        <div className={`history-wrap ${expanded ? "expanded" : ""}`}>
          <table className="history-table">
            <thead>
              <tr>
                <th>Op</th>
                <th>ID</th>
                <th>Size</th>
                <th>Offset</th>
                <th>Event</th>
                <th>Result</th>
                <th>Time</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {filtered.map((event) => {
                  const merged = event.merged_prev || event.merged_next;
                  return (
                    <motion.tr
                      key={event.id}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16 }}
                    >
                      <td>
                        <span className="op-tag">{event.operation}</span>
                      </td>
                      <td className="mono">
                        {event.allocation_id != null ? `#${event.allocation_id}` : "—"}
                      </td>
                      <td className="mono">
                        {event.requested_size != null
                          ? `${event.requested_size}B`
                          : event.actual_size != null
                          ? `${event.actual_size}B`
                          : "—"}
                      </td>
                      <td className="mono muted">
                        {event.offset != null ? `+${event.offset}` : "—"}
                      </td>
                      <td>
                        {event.split && (
                          <span className="event-badge split">SPLIT</span>
                        )}
                        {merged && (
                          <span className="event-badge merge">
                            {event.merged_prev && event.merged_next
                              ? "COALESCE"
                              : event.merged_prev
                              ? "MERGE ←"
                              : "MERGE →"}
                          </span>
                        )}
                        {!event.split && !merged && (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`status-badge ${event.success ? "ok" : "fail"}`}
                        >
                          {event.success ? "Success" : "Failed"}
                        </span>
                      </td>
                      <td className="mono muted">{event.time}</td>
                      <td
                        className={`history-detail ${event.success ? "" : "error"}`}
                      >
                        {event.success ? event.message || "Completed" : event.error}
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
