import { motion } from "framer-motion";
import { Plus, RotateCcw, Search, Wifi, WifiOff, X } from "lucide-react";

const FILTER_CHIPS = [
  { id: "all", label: "All Regions" },
  { id: "free", label: "Free Regions" },
  { id: "allocated", label: "Allocated" },
  { id: "stats", label: "Memory Statistics" },
  { id: "history", label: "Recent Operations" },
];

export default function TopBar({
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  connected,
  connectionStatus,
  busy,
  onQuickAllocate,
  onReset,
  matchSummary,
}) {
  const backendResponded =
    connected ||
    connectionStatus === "uninitialized" ||
    connectionStatus === "incompatible";
  const statusText = connected
    ? "Connected"
    : connectionStatus === "loading"
    ? "Connecting"
    : connectionStatus === "uninitialized"
    ? "Not initialized"
    : connectionStatus === "incompatible"
    ? "API mismatch"
    : "Offline";
  const statusTitle = connected
    ? "Flask + C First-Fit backend connected"
    : connectionStatus === "uninitialized"
    ? "Flask is reachable, but the allocator is not initialized"
    : connectionStatus === "incompatible"
    ? "Flask responded with an incompatible API schema"
    : connectionStatus === "loading"
    ? "Connecting to the Flask backend"
    : "Backend unreachable";

  return (
    <header className="top-shell">
      <div className="toolbar">
        <div className="search-wrap" role="search">
          <Search size={17} className="search-icon" aria-hidden="true" />
          <input
            type="text"
            className="search-input"
            aria-label="Search regions or operations"
            placeholder="Search regions (#1, free, offset, 0x…) or events (split, merge, failed)…"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              title="Clear search"
            >
              <X size={15} />
            </button>
          )}
          {searchQuery && matchSummary && (
            <span className="search-count mono">{matchSummary}</span>
          )}
        </div>

        <div className="toolbar-actions">
          <div
            className={`status-pill ${connected ? "online" : "offline"}`}
            title={statusTitle}
          >
            <span className="status-dot" />
            {backendResponded ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span className="status-text">{statusText}</span>
          </div>

          <motion.button
            type="button"
            className="pill-btn primary"
            whileTap={{ scale: 0.97 }}
            onClick={onQuickAllocate}
            disabled={busy || !connected}
            title="Quick allocate 20 bytes"
          >
            <Plus size={15} />
            <span>+20 B</span>
          </motion.button>

          <motion.button
            type="button"
            className="pill-btn icon-only"
            whileTap={{ scale: 0.95 }}
            onClick={onReset}
            disabled={busy || !connected}
            title="Reset memory pool"
            aria-label="Reset memory pool"
          >
            <RotateCcw size={15} />
          </motion.button>
        </div>
      </div>

      <nav className="chip-row" aria-label="View filters">
        {FILTER_CHIPS.map((chip) => {
          const active = activeFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              className={`chip ${active ? "active" : ""}`}
              onClick={() => onFilterChange(chip.id)}
              aria-pressed={active}
            >
              {active && (
                <motion.span
                  layoutId="active-filter-chip"
                  className="chip-bg"
                  transition={{ type: "spring", stiffness: 460, damping: 32 }}
                />
              )}
              <span className="chip-label">{chip.label}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
