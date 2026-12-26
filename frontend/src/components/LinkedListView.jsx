import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

export default function LinkedListView({
  state,
  selectedOffset,
  onSelect,
  only = null,
  searchQuery = "",
}) {
  const freeList = state?.free_list || [];
  const allocatedRegions = state?.allocated_regions || [];
  const q = (searchQuery || "").trim().toLowerCase();

  const showFree = only === null || only === "free";
  const showAlloc = only === null || only === "allocated";

  return (
    <div className={`lists-stack ${only ? "single" : ""}`}>
      {showFree && (
        <section className="pin-card list-card free" aria-label="Singly linked Free List">
          <div className="card-head compact">
            <div className="list-title">
              <span className="list-dot free" aria-hidden="true" />
              <h3>Free List (Singly Linked, Address-Ordered)</h3>
              <span className="card-sub">
                Internal nodes stored inside free regions · First Fit + coalescing
              </span>
            </div>
            <span className="count-badge mono">
              {freeList.length} node{freeList.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="chain">
            <span className="token head">HEAD</span>
            <span className="arrow" aria-hidden="true">
              <ArrowRight size={13} />
            </span>
            <AnimatePresence mode="popLayout">
              {freeList.map((node, idx) => {
                const isMatch =
                  !q ||
                  "free".includes(q) ||
                  String(node.total_size).includes(q) ||
                  `+${node.offset}`.includes(q) ||
                  (node.address && node.address.toLowerCase().includes(q));
                return (
                  <motion.span
                    key={`free-${node.offset}-${node.total_size}`}
                    className="node-wrap"
                    layout
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: isMatch ? 1 : 0.35 }}
                    exit={{ scale: 0.85, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 400, damping: 28 }}
                  >
                    <motion.button
                      type="button"
                      className={`node-card free ${
                        selectedOffset === node.offset ? "active" : ""
                      } ${idx === 0 ? "is-head" : ""}`}
                      onClick={() => onSelect?.(node.offset)}
                      whileHover={{ y: -2 }}
                      whileTap={{ scale: 0.97 }}
                      title={`Free node · ${node.total_size} B (${node.payload_size} B usable) · ${node.address || ""}`}
                    >
                      <span className="node-card-title mono">
                        {node.total_size} B{" "}
                        <small>({node.payload_size}B usable)</small>
                      </span>
                      <span className="node-card-sub mono">
                        +{node.offset} · {node.address || "n/a"}
                      </span>
                      <span className="node-card-next mono">
                        next → {node.next_address || "NULL"}
                      </span>
                    </motion.button>
                    <span className="arrow" aria-hidden="true">
                      <ArrowRight size={13} />
                    </span>
                  </motion.span>
                );
              })}
            </AnimatePresence>
            <span className="token null">NULL</span>
          </div>
        </section>
      )}

      {showAlloc && (
        <section
          className="pin-card list-card allocated"
          aria-label="Active allocated regions"
        >
          <div className="card-head compact">
            <div className="list-title">
              <span className="list-dot allocated" aria-hidden="true" />
              <h3>Allocated Memory Regions</h3>
              <span className="card-sub">
                Scanned from in-pool Block headers (no separate C allocated list)
              </span>
            </div>
            <span className="count-badge mono">
              {allocatedRegions.length} active
            </span>
          </div>

          {allocatedRegions.length === 0 ? (
            <div className="empty-box compact">
              No active allocations. All pool bytes are in the Free List.
            </div>
          ) : (
            <div className="alloc-card-grid">
              <AnimatePresence mode="popLayout">
                {allocatedRegions.map((reg) => {
                  const idLabel = `#${reg.allocation_id ?? "?"}`;
                  const isMatch =
                    !q ||
                    idLabel.includes(q) ||
                    "allocated".includes(q) ||
                    String(reg.requested_size).includes(q) ||
                    String(reg.total_size).includes(q) ||
                    `+${reg.offset}`.includes(q) ||
                    (reg.address && reg.address.toLowerCase().includes(q));
                  return (
                    <motion.button
                      key={`alloc-${reg.offset}-${reg.allocation_id}`}
                      type="button"
                      layout
                      className={`alloc-region-chip ${
                        selectedOffset === reg.offset ? "active" : ""
                      }`}
                      style={{ opacity: isMatch ? 1 : 0.35 }}
                      onClick={() => onSelect?.(reg.offset)}
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: isMatch ? 1 : 0.35 }}
                      exit={{ scale: 0.9, opacity: 0 }}
                      whileHover={{ y: -2 }}
                    >
                      <div className="alloc-chip-top">
                        <span className="mono alloc-chip-id">Alloc {idLabel}</span>
                        <span className="pill allocated">IN USE</span>
                      </div>
                      <div className="alloc-chip-mid mono">
                        req {reg.requested_size} B · block {reg.total_size} B
                      </div>
                      <div className="alloc-chip-sub mono">
                        +{reg.offset} B · {reg.address || "n/a"}
                      </div>
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
