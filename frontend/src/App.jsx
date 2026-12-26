import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CircleAlert,
  LoaderCircle,
  RefreshCw,
  ServerOff,
  ShieldCheck,
} from "lucide-react";
import { api } from "./api";
import Sidebar from "./components/Sidebar.jsx";
import TopBar from "./components/TopBar.jsx";
import StatsBar from "./components/StatsBar.jsx";
import MemoryBreakdown from "./components/MemoryBreakdown.jsx";
import MemoryGrid from "./components/MemoryGrid.jsx";
import LinkedListView from "./components/LinkedListView.jsx";
import OperationsPanel from "./components/OperationsPanel.jsx";
import BlockInspector from "./components/BlockInspector.jsx";
import HistoryLog from "./components/HistoryLog.jsx";
import Toast from "./components/Toast.jsx";

const VIEW_META = {
  overview: {
    title: "Memory Overview",
    subtitle:
      "Variable-sized First-Fit memory pool with in-pool headers, splitting, and coalescing.",
  },
  pool: {
    title: "Memory Pool Map",
    subtitle:
      "Proportional contiguous layout of allocated and free regions inside the C heap pool.",
  },
  "free-list": {
    title: "Free List",
    subtitle:
      "Single address-ordered singly linked list stored directly inside free memory regions.",
  },
  "allocated-list": {
    title: "Allocated Regions",
    subtitle:
      "Active allocations discovered by walking in-pool Block headers (no separate allocated list).",
  },
  operations: {
    title: "Operations",
    subtitle:
      "Allocate arbitrary byte sizes, deallocate by Allocation ID, and test edge cases.",
  },
  history: {
    title: "Operation History",
    subtitle:
      "Backend-recorded log of allocations, splits, deallocations, coalescing merges, and errors.",
  },
  settings: {
    title: "Configuration & Engine",
    subtitle:
      "Reinitialize the contiguous memory pool and inspect the active Flask + C First-Fit adapter.",
  },
};

export default function App() {
  const [state, setState] = useState(null);
  const [health, setHealth] = useState(null);
  const [connected, setConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState("loading");
  const [connectionError, setConnectionError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selectedOffset, setSelectedOffset] = useState(null);
  const [clearedAfterEventId, setClearedAfterEventId] = useState(0);
  const [toast, setToast] = useState(null);

  const [activeView, setActiveView] = useState("overview");
  const [activeFilter, setActiveFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const toastTimer = useRef(null);
  const latestState = useRef(null);

  const notify = useCallback((message, kind = "ok") => {
    if (toastTimer.current) {
      window.clearTimeout(toastTimer.current);
    }
    setToast({ message, kind, key: Date.now() });
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      toastTimer.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const applyState = useCallback((next) => {
    if (!next) return;
    latestState.current = next;
    setState(next);
    setConnected(true);
    setConnectionStatus("connected");
    setSelectedOffset((prev) =>
      prev != null && next.regions?.some((r) => r.offset === prev) ? prev : null
    );
  }, []);

  const load = useCallback(async () => {
    if (!latestState.current) setConnectionStatus("loading");
    setRefreshing(true);
    try {
      const h = await api.health();
      setHealth(h);
      if (h.ready === false) {
        latestState.current = null;
        setState(null);
        setConnected(false);
        setConnectionStatus("uninitialized");
        setConnectionError("");
        return;
      }
      const body = await api.state();
      if (!body.state.initialized) {
        latestState.current = null;
        setState(null);
        setConnected(false);
        setConnectionStatus("uninitialized");
        setConnectionError("");
        return;
      }
      applyState(body.state);
      setConnectionError("");
    } catch (error) {
      if (
        error.status === 503 &&
        /allocator is not initialized/i.test(error.message)
      ) {
        latestState.current = null;
        setState(null);
        setConnected(false);
        setConnectionStatus("uninitialized");
        setConnectionError(error.message);
        return;
      }
      if (
        ["API_CONFIG", "API_NON_JSON", "API_SCHEMA_MISMATCH"].includes(error.code)
      ) {
        setConnected(false);
        setConnectionStatus("incompatible");
        setConnectionError(error.message);
        return;
      }
      setConnected(false);
      setConnectionStatus("disconnected");
      setConnectionError(error.message);
    } finally {
      setRefreshing(false);
    }
  }, [applyState]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 10000);
    return () => window.clearInterval(id);
  }, [load]);

  const run = async (fn, fallbackMsg = "Operation succeeded") => {
    setBusy(true);
    try {
      const body = await fn();
      applyState(body.state);
      if (body.operation === "reset") {
        setClearedAfterEventId(0);
      }
      if (typeof body.offset === "number" && body.operation === "allocate") {
        setSelectedOffset(body.offset);
      }
      notify(body.message || fallbackMsg, "ok");
    } catch (error) {
      const body = error.body;
      const isNetworkOrServerDown = !error.status || error.status >= 502;
      if (body?.state) {
        applyState(body.state);
      } else if (
        error.status === 503 &&
        /allocator is not initialized/i.test(error.message)
      ) {
        latestState.current = null;
        setState(null);
        setConnected(true);
        setConnectionStatus("uninitialized");
        setConnectionError(error.message);
      } else if (
        ["API_CONFIG", "API_NON_JSON", "API_SCHEMA_MISMATCH"].includes(
          error.code
        )
      ) {
        setConnected(false);
        setConnectionStatus("incompatible");
        setConnectionError(error.message);
      } else if (isNetworkOrServerDown) {
        setConnected(false);
        setConnectionStatus("disconnected");
        setConnectionError(error.message);
      }
      notify(body?.error || error.message, "fail");
    } finally {
      setBusy(false);
    }
  };

  const handleNavigate = (viewId) => {
    setActiveView(viewId);
    if (viewId === "free-list") setActiveFilter("free");
    else if (viewId === "allocated-list") setActiveFilter("allocated");
    else if (viewId === "history") setActiveFilter("history");
    else setActiveFilter("all");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleFilterChange = (chipId) => {
    setActiveFilter(chipId);
    if (chipId === "all" || chipId === "stats") {
      if (activeView !== "overview" && activeView !== "pool") {
        setActiveView("overview");
      }
    } else if (chipId === "free" && activeView === "allocated-list") {
      setActiveView("free-list");
    } else if (chipId === "allocated" && activeView === "free-list") {
      setActiveView("allocated-list");
    } else if (chipId === "history" && activeView !== "overview") {
      setActiveView("history");
    }
  };

  const events = useMemo(() => {
    const raw = state?.history || [];
    if (!clearedAfterEventId) return raw;
    return raw.filter((e) => e.id > clearedAfterEventId);
  }, [state?.history, clearedAfterEventId]);

  const handleClearHistory = () => {
    const topId = state?.history?.[0]?.id || 0;
    setClearedAfterEventId(topId);
  };

  const selectedRegion = useMemo(
    () => state?.regions?.find((r) => r.offset === selectedOffset) || null,
    [state?.regions, selectedOffset]
  );

  const matchSummary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return "";
    const regCount = (state?.regions || []).filter((r) => {
      const idTag = r.allocation_id != null ? `#${r.allocation_id}` : "";
      return (
        r.status.includes(q) ||
        idTag.includes(q) ||
        String(r.total_size).includes(q) ||
        String(r.requested_size).includes(q) ||
        `+${r.offset}`.includes(q) ||
        (r.address && r.address.toLowerCase().includes(q))
      );
    }).length;
    const evCount = events.filter((e) => {
      const idStr = e.allocation_id != null ? `#${e.allocation_id}` : "";
      const tags = `${e.split ? "split" : ""} ${
        e.merged_prev || e.merged_next ? "merge coalesce" : ""
      }`;
      return (
        e.operation.toLowerCase().includes(q) ||
        idStr.includes(q) ||
        tags.includes(q) ||
        (e.success ? "success ok" : "failed error").includes(q) ||
        (e.message && e.message.toLowerCase().includes(q)) ||
        (e.error && e.error.toLowerCase().includes(q))
      );
    }).length;
    return `${regCount}R · ${evCount}E`;
  }, [searchQuery, state?.regions, events]);

  const poolFilterMode =
    activeFilter === "free"
      ? "free"
      : activeFilter === "allocated"
      ? "allocated"
      : "all";

  const viewMeta = VIEW_META[activeView] || VIEW_META.overview;
  const successCount = events.filter((e) => e.success).length;
  const failCount = events.length - successCount;

  const opsProps = {
    state,
    selectedRegion,
    busy: busy || !connected,
    onAllocate: (size) => run(() => api.allocate(size)),
    onDeallocate: (id) => run(() => api.deallocate(id)),
    onReset: (poolSize) => run(() => api.reset(poolSize)),
  };

  return (
    <div className="app-frame">
      <Sidebar activeView={activeView} onNavigate={handleNavigate} />

      <div className="app-body">
        <TopBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          activeFilter={activeFilter}
          onFilterChange={handleFilterChange}
          connected={connected}
          connectionStatus={connectionStatus}
          busy={busy}
          onQuickAllocate={() => opsProps.onAllocate(20)}
          onReset={() => opsProps.onReset(state?.total_pool_size)}
          matchSummary={matchSummary}
        />

        <main className="page-container">
          <div className="page-heading">
            <div>
              <h1>{viewMeta.title}</h1>
              <p>{viewMeta.subtitle}</p>
            </div>
            {state && (
              <div className="heading-meta mono">
                {state.strategy} · {state.total_pool_size} B pool ·{" "}
                {state.header_size} B hdr
              </div>
            )}
          </div>

          {state &&
            ["disconnected", "incompatible"].includes(connectionStatus) && (
            <motion.div
              className="banner"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span>
                {connectionStatus === "disconnected"
                  ? "Backend disconnected."
                  : "The connected API is incompatible."}{" "}
                Showing the last successful allocator snapshot.{" "}
                {connectionError}
              </span>
              <button
                className="pill-btn sm ghost"
                onClick={load}
                disabled={refreshing}
              >
                <RefreshCw
                  size={14}
                  className={refreshing ? "connection-spinner" : undefined}
                />
                {refreshing ? "Retrying…" : "Retry"}
              </button>
            </motion.div>
          )}

          {!state ? (
            <motion.section
              className={`connection-state ${connectionStatus}`}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <div className="connection-state-icon" aria-hidden="true">
                {connectionStatus === "loading" ? (
                  <LoaderCircle className="connection-spinner" size={20} />
                ) : connectionStatus !== "disconnected" ? (
                  <CircleAlert size={20} />
                ) : (
                  <ServerOff size={20} />
                )}
              </div>
              <div>
                <h2>
                  {connectionStatus === "loading"
                    ? "Connecting to MemPool backend"
                    : connectionStatus === "uninitialized"
                    ? "Backend connected; allocator not initialized"
                    : connectionStatus === "incompatible"
                    ? "Connected API is incompatible"
                    : "Backend disconnected"}
                </h2>
                <p>
                  {connectionStatus === "loading"
                    ? "Fetching live statistics from Flask and the C allocator…"
                    : connectionStatus === "uninitialized"
                    ? connectionError ||
                      "The Flask API is reachable, but its C allocator is not initialized."
                    : connectionStatus === "incompatible"
                    ? connectionError
                    : connectionError ||
                      "Could not load allocator statistics from Flask."}
                </p>
              </div>
              {connectionStatus !== "loading" && (
                <button
                  className="pill-btn sm ghost"
                  onClick={load}
                  disabled={busy || refreshing}
                >
                  <RefreshCw
                    size={14}
                    className={refreshing ? "connection-spinner" : undefined}
                  />
                  {refreshing ? "Retrying…" : "Retry"}
                </button>
              )}
            </motion.section>
          ) : (
            <AnimatePresence mode="wait">
            <motion.div
              key={`${activeView}-${activeFilter}`}
              className="view-stage"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
            >
              {/* ---------------- OVERVIEW ---------------- */}
              {activeView === "overview" && (
                <>
                  <StatsBar
                    state={state}
                    onQuickFilter={(chip) => handleFilterChange(chip)}
                  />

                  {activeFilter === "history" ? (
                    <div className="modular-grid history-focus">
                      <div className="span-main">
                        <HistoryLog
                          events={events}
                          onClear={handleClearHistory}
                          searchQuery={searchQuery}
                          expanded
                        />
                      </div>
                      <div className="span-side">
                        <OperationsPanel {...opsProps} mode="actions" />
                        <BlockInspector
                          state={state}
                          selectedOffset={selectedOffset}
                          busy={busy || !connected}
                          onDeallocate={opsProps.onDeallocate}
                        />
                      </div>
                    </div>
                  ) : activeFilter === "stats" ? (
                    <div className="modular-grid">
                      <div className="span-main">
                        <LinkedListView
                          state={state}
                          selectedOffset={selectedOffset}
                          onSelect={setSelectedOffset}
                          searchQuery={searchQuery}
                        />
                        <MemoryGrid
                          state={state}
                          selectedOffset={selectedOffset}
                          onSelect={setSelectedOffset}
                          filterMode="all"
                          searchQuery={searchQuery}
                        />
                      </div>
                      <div className="span-side">
                        <MemoryBreakdown state={state} />
                        <HistoryLog
                          events={events}
                          onClear={handleClearHistory}
                          searchQuery={searchQuery}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="modular-grid">
                      <div className="span-main">
                        <MemoryGrid
                          state={state}
                          selectedOffset={selectedOffset}
                          onSelect={setSelectedOffset}
                          filterMode={poolFilterMode}
                          searchQuery={searchQuery}
                        />
                        <LinkedListView
                          state={state}
                          selectedOffset={selectedOffset}
                          onSelect={setSelectedOffset}
                          only={
                            poolFilterMode === "all" ? null : poolFilterMode
                          }
                          searchQuery={searchQuery}
                        />
                        <HistoryLog
                          events={events}
                          onClear={handleClearHistory}
                          searchQuery={searchQuery}
                        />
                      </div>

                      <div className="span-side">
                        <MemoryBreakdown state={state} />
                        <OperationsPanel {...opsProps} mode="full" />
                        <BlockInspector
                          state={state}
                          selectedOffset={selectedOffset}
                          busy={busy || !connected}
                          onDeallocate={opsProps.onDeallocate}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* ---------------- MEMORY MAP ---------------- */}
              {activeView === "pool" && (
                <>
                  <StatsBar
                    state={state}
                    onQuickFilter={(chip) => handleFilterChange(chip)}
                  />
                  <div className="modular-grid">
                    <div className="span-main">
                      <MemoryGrid
                        state={state}
                        selectedOffset={selectedOffset}
                        onSelect={setSelectedOffset}
                        filterMode={poolFilterMode}
                        searchQuery={searchQuery}
                        expanded
                      />
                    </div>
                    <div className="span-side">
                      <BlockInspector
                        state={state}
                        selectedOffset={selectedOffset}
                        busy={busy || !connected}
                        onDeallocate={opsProps.onDeallocate}
                      />
                      <OperationsPanel {...opsProps} mode="actions" />
                    </div>
                  </div>
                </>
              )}

              {/* ---------------- FREE LIST ---------------- */}
              {activeView === "free-list" && (
                <div className="modular-grid">
                  <div className="span-main">
                    <LinkedListView
                      state={state}
                      selectedOffset={selectedOffset}
                      onSelect={setSelectedOffset}
                      only="free"
                      searchQuery={searchQuery}
                    />
                    <MemoryGrid
                      state={state}
                      selectedOffset={selectedOffset}
                      onSelect={setSelectedOffset}
                      filterMode="free"
                      searchQuery={searchQuery}
                    />
                  </div>
                  <div className="span-side">
                    <OperationsPanel {...opsProps} mode="actions" />
                    <BlockInspector
                      state={state}
                      selectedOffset={selectedOffset}
                      busy={busy || !connected}
                      onDeallocate={opsProps.onDeallocate}
                    />
                  </div>
                </div>
              )}

              {/* ---------------- ALLOCATED REGIONS ---------------- */}
              {activeView === "allocated-list" && (
                <div className="modular-grid">
                  <div className="span-main">
                    <LinkedListView
                      state={state}
                      selectedOffset={selectedOffset}
                      onSelect={setSelectedOffset}
                      only="allocated"
                      searchQuery={searchQuery}
                    />
                    <MemoryGrid
                      state={state}
                      selectedOffset={selectedOffset}
                      onSelect={setSelectedOffset}
                      filterMode="allocated"
                      searchQuery={searchQuery}
                    />
                  </div>
                  <div className="span-side">
                    <OperationsPanel {...opsProps} mode="actions" />
                    <BlockInspector
                      state={state}
                      selectedOffset={selectedOffset}
                      busy={busy || !connected}
                      onDeallocate={opsProps.onDeallocate}
                    />
                  </div>
                </div>
              )}

              {/* ---------------- OPERATIONS ---------------- */}
              {activeView === "operations" && (
                <div className="modular-grid">
                  <div className="span-main">
                    <OperationsPanel {...opsProps} mode="full" />
                    <LinkedListView
                      state={state}
                      selectedOffset={selectedOffset}
                      onSelect={setSelectedOffset}
                      searchQuery={searchQuery}
                    />
                  </div>
                  <div className="span-side">
                    <BlockInspector
                      state={state}
                      selectedOffset={selectedOffset}
                      busy={busy || !connected}
                      onDeallocate={opsProps.onDeallocate}
                    />
                    <HistoryLog
                      events={events}
                      onClear={handleClearHistory}
                      searchQuery={searchQuery}
                    />
                  </div>
                </div>
              )}

              {/* ---------------- HISTORY ---------------- */}
              {activeView === "history" && (
                <>
                  <div className="history-summary-row">
                    <div className="pin-card mini-stat">
                      <span className="stat-kicker">Total events</span>
                      <strong className="mono">{events.length}</strong>
                    </div>
                    <div className="pin-card mini-stat free">
                      <span className="stat-kicker">Succeeded</span>
                      <strong className="mono">{successCount}</strong>
                    </div>
                    <div className="pin-card mini-stat error">
                      <span className="stat-kicker">Failed / Rejected</span>
                      <strong className="mono">{failCount}</strong>
                    </div>
                  </div>
                  <HistoryLog
                    events={events}
                    onClear={handleClearHistory}
                    searchQuery={searchQuery}
                    expanded
                  />
                </>
              )}

              {/* ---------------- SETTINGS ---------------- */}
              {activeView === "settings" && (
                <div className="modular-grid">
                  <div className="span-main">
                    <OperationsPanel {...opsProps} mode="config" />
                  </div>
                  <div className="span-side">
                    <section className="pin-card">
                      <div className="card-head compact">
                        <h2>
                          <ShieldCheck size={16} /> Backend & Integrity
                        </h2>
                      </div>
                      <dl className="kv">
                        <div>
                          <dt>Status</dt>
                          <dd className={`status-word ${connected ? "free" : "error"}`}>
                            {connected ? "Connected" : "Offline"}
                          </dd>
                        </div>
                        <div>
                          <dt>Strategy</dt>
                          <dd className="mono">{health?.strategy || "First Fit"}</dd>
                        </div>
                        <div>
                          <dt>API bridge</dt>
                          <dd className="mono">{health?.backend || "flask+ctypes"}</dd>
                        </div>
                        <div>
                          <dt>Engine</dt>
                          <dd className="mono">
                            {health?.allocator || "c-first-fit-adapter"}
                          </dd>
                        </div>
                        <div>
                          <dt>Shared library</dt>
                          <dd className="mono">{health?.library || "—"}</dd>
                        </div>
                        <div>
                          <dt>Header / align</dt>
                          <dd className="mono">
                            {health?.header_size ?? 0} B / {health?.alignment ?? 0} B
                          </dd>
                        </div>
                        <div>
                          <dt>Console program</dt>
                          <dd className="mono">allocator.c</dd>
                        </div>
                        <div>
                          <dt>Legacy backup</dt>
                          <dd className="mono">original/original_allocator.c</dd>
                        </div>
                      </dl>
                    </section>
                  </div>
                </div>
              )}
            </motion.div>
            </AnimatePresence>
          )}
        </main>

        <footer className="footer">
          <span>
            Engine: <code>backend/allocator.c</code> (Variable-Sized First-Fit C
            allocator via Flask + ctypes)
          </span>
          <span>
            Standalone console: <code>allocator.c</code> · Legacy backup preserved
            in <code>original/original_allocator.c</code>
          </span>
        </footer>
      </div>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
