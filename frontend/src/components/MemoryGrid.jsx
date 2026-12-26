import { AnimatePresence, motion } from "framer-motion";
import { RectangleHorizontal } from "lucide-react";

function matchesRegion(region, query) {
  if (!query) return true;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const idTag = region.allocation_id != null ? `#${region.allocation_id}` : "";
  const idNum = region.allocation_id != null ? String(region.allocation_id) : "";
  return (
    region.status.includes(q) ||
    idTag.includes(q) ||
    (idNum && idNum === q) ||
    String(region.total_size).includes(q) ||
    String(region.requested_size).includes(q) ||
    `+${region.offset}`.includes(q) ||
    (region.address && region.address.toLowerCase().includes(q))
  );
}

export default function MemoryGrid({
  state,
  selectedOffset,
  onSelect,
  filterMode = "all",
  searchQuery = "",
  expanded = false,
}) {
  const regions = state?.regions || [];
  const totalPool = state?.total_pool_size || 1;
  const firstFreeOffset = state?.free_list?.[0]?.offset ?? null;

  const visibleCards = regions.filter((region) => {
    if (filterMode === "free" && !region.is_free) return false;
    if (filterMode === "allocated" && region.is_free) return false;
    return matchesRegion(region, searchQuery);
  });

  const subtitle = state
    ? `${state.total_pool_size} B contiguous pool · header ${state.header_size} B · align ${state.alignment} B · base ${state.pool_address || "—"}`
    : "Waiting for Flask + C backend";

  return (
    <section
      className={`pin-card pool-card ${expanded ? "expanded" : ""}`}
      aria-label="Proportional memory pool map"
    >
      <div className="card-head">
        <div>
          <h2>
            <RectangleHorizontal size={17} /> Memory Pool Map
          </h2>
          <p className="card-sub mono">{subtitle}</p>
        </div>
        <div className="legend" aria-label="Region legend">
          <span className="legend-item">
            <i className="swatch free" /> Free
          </span>
          <span className="legend-item">
            <i className="swatch allocated" /> Allocated
          </span>
          <span className="legend-item">
            <i className="swatch selected" /> Selected
          </span>
        </div>
      </div>

      {regions.length === 0 ? (
        <div className="empty-box">
          No memory pool loaded yet. Waiting for Flask + C backend state…
        </div>
      ) : (
        <>
          {/* Proportional Contiguous Memory Map */}
          <div className="mem-map-wrap" aria-label="Proportional memory bar">
            <div className="mem-map-bar">
              <AnimatePresence initial={false}>
                {regions.map((region) => {
                  const pct = (region.total_size / totalPool) * 100;
                  const selected = selectedOffset === region.offset;
                  const dimByFilter =
                    (filterMode === "free" && !region.is_free) ||
                    (filterMode === "allocated" && region.is_free) ||
                    (searchQuery.trim() !== "" && !matchesRegion(region, searchQuery));
                  const isHead = region.is_free && region.offset === firstFreeOffset;

                  return (
                    <motion.button
                      key={`seg-${region.offset}-${region.status}`}
                      type="button"
                      layout
                      className={`map-segment ${region.status} ${
                        selected ? "selected" : ""
                      } ${dimByFilter ? "dimmed" : ""} ${isHead ? "is-head" : ""}`}
                      style={{
                        flexGrow: region.total_size,
                        flexBasis: `${Math.max(pct, 6)}%`,
                      }}
                      onClick={() => onSelect(region.offset)}
                      title={
                        region.is_free
                          ? `Free · requested 0 B · header ${region.header_size} B · physical region ${region.total_size} B · offset +${region.offset}`
                          : `Allocated #${region.allocation_id} · requested ${region.requested_size} B · header ${region.header_size} B · aligned payload ${region.aligned_payload_size} B · physical region ${region.total_size} B · offset +${region.offset}`
                      }
                      initial={{ opacity: 0.4, scaleY: 0.94 }}
                      animate={{ opacity: dimByFilter ? 0.28 : 1, scaleY: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ type: "spring", stiffness: 320, damping: 28 }}
                    >
                      <span className="seg-top mono">
                        {region.is_free
                          ? `Free`
                          : `#${region.allocation_id ?? "?"}`}
                      </span>
                      <span className="seg-size mono">
                        {region.total_size} B
                      </span>
                      <span className="seg-sub mono">
                        {region.is_free
                          ? `${region.payload_size}B free`
                          : `req ${region.requested_size}B · hdr ${region.header_size}B`}
                      </span>
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            </div>
            <div className="map-ruler mono" aria-hidden="true">
              <span>+0 B</span>
              <span>+{Math.round(totalPool / 2)} B</span>
              <span>+{totalPool} B</span>
            </div>
          </div>

          {/* Clickable Variable-Size Region Detail Cards */}
          {visibleCards.length === 0 ? (
            <div className="empty-box compact" style={{ marginTop: 14 }}>
              No regions match the current filter
              {searchQuery ? ` (“${searchQuery}”)` : ""}.
            </div>
          ) : (
            <div className={`region-strip ${expanded ? "expanded" : ""}`}>
              <AnimatePresence mode="popLayout">
                {visibleCards.map((region) => {
                  const selected = selectedOffset === region.offset;
                  const isHead = region.is_free && region.offset === firstFreeOffset;
                  return (
                    <motion.button
                      layout
                      key={`card-${region.offset}-${region.status}-${region.total_size}`}
                      type="button"
                      className={`region-card ${region.status} ${
                        selected ? "selected" : ""
                      }`}
                      onClick={() => onSelect(region.offset)}
                      initial={{ scale: 0.94, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.94, opacity: 0 }}
                      whileHover={{ y: -2 }}
                      transition={{ type: "spring", stiffness: 400, damping: 28 }}
                    >
                      <div className="mem-tile-top">
                        <span className="mem-id">
                          {region.is_free
                            ? "Free"
                            : `Alloc #${region.allocation_id ?? "?"}`}
                        </span>
                        {isHead ? (
                          <span className="head-chip">HEAD</span>
                        ) : (
                          <span className={`status-indicator ${region.status}`} />
                        )}
                      </div>
                      <div className="region-size mono">
                        {region.total_size} B physical
                      </div>
                      <div className="region-breakdown mono">
                        <span>Status</span>
                        <strong>{region.status}</strong>
                        <span>Allocation ID</span>
                        <strong>
                          {region.is_free
                            ? "—"
                            : `#${region.allocation_id ?? "?"}`}
                        </strong>
                        <span>Requested size</span>
                        <strong>{region.requested_size} B</strong>
                        <span>Header size</span>
                        <strong>{region.header_size} B</strong>
                        <span>Aligned payload</span>
                        <strong>
                          {region.is_free
                            ? "—"
                            : `${region.aligned_payload_size} B`}
                        </strong>
                        <span>Total physical region</span>
                        <strong>{region.total_size} B</strong>
                      </div>
                      <div className="mem-tile-bottom mono">
                        <span className="mem-offset">+{region.offset} B</span>
                        <span className="mem-offset">
                          {((region.total_size / totalPool) * 100).toFixed(0)}%
                        </span>
                      </div>
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </>
      )}
    </section>
  );
}
