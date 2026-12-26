import { motion } from "framer-motion";
import { CheckCircle2, HardDrive, Layers } from "lucide-react";

function formatPercent(percent) {
  if (percent == null) return "—";

  const twoDecimals = percent.toFixed(2);
  const useThreeDecimals =
    Math.abs(percent - Number(twoDecimals)) >= 0.005;
  return (useThreeDecimals ? percent.toFixed(3) : twoDecimals).replace(
    /\.?0+$/,
    ""
  );
}

function UtilizationRing({ percent }) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const r = 30;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (clamped / 100) * circ;

  return (
    <div className="ring-wrap" aria-hidden="true">
      <svg width="76" height="76" viewBox="0 0 76 76">
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          stroke="#EFF1F5"
          strokeWidth="7"
        />
        <motion.circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          stroke="#536FE5"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ type: "spring", stiffness: 120, damping: 22 }}
          transform="rotate(-90 38 38)"
        />
      </svg>
      <span className="ring-text mono">
        {percent == null ? "—" : `${formatPercent(percent)}%`}
      </span>
    </div>
  );
}

export default function StatsBar({ state, onQuickFilter }) {
  const hasState = state != null;
  const totalPool = state?.total_pool_size ?? 0;
  const freeMem = state?.total_free_memory ?? 0;
  const physicalMem =
    state?.physical_occupied_memory ?? state?.total_allocated_memory ?? 0;
  const usableFree = state?.total_usable_free_memory ?? 0;
  const requestedMem = state?.total_requested_memory ?? 0;
  const freeBlocks = state?.free_blocks ?? 0;
  const allocatedBlocks = state?.allocated_blocks ?? 0;
  const payloadUtil = hasState
    ? Number(state.payload_utilization ?? 0)
    : null;
  const physicalUtil = hasState
    ? Number(state.physical_utilization ?? state.utilization ?? 0)
    : null;

  return (
    <section className="stats-bento" aria-label="Memory statistics">
      <motion.button
        type="button"
        className="pin-card stat-tile hero-util"
        title="Payload utilization uses only the bytes requested by allocations. It excludes headers and alignment padding."
        onClick={() => onQuickFilter?.("all")}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.16 }}
      >
        <div className="util-copy">
          <div className="stat-tile-top">
            <span className="stat-kicker">Payload utilization</span>
            <span className="tile-icon alloc">
              <Layers size={16} />
            </span>
          </div>
          <motion.div
            className="stat-big mono"
            key={`payload-util-${payloadUtil ?? "pending"}`}
            initial={{ opacity: 0.4, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
          >
            {payloadUtil == null ? "—" : `${formatPercent(payloadUtil)}%`}
          </motion.div>
          <span className="stat-meta">
            {hasState
              ? `${requestedMem} B requested / ${totalPool} B pool`
              : "Waiting for backend"}
          </span>
          <div className="meter" aria-hidden="true">
            <motion.span
              initial={{ width: 0 }}
              animate={{ width: `${Math.min(100, payloadUtil ?? 0)}%` }}
              transition={{ type: "spring", stiffness: 130, damping: 22 }}
            />
          </div>
        </div>
        <UtilizationRing percent={payloadUtil} />
      </motion.button>

      <motion.button
        type="button"
        className="pin-card stat-tile hero-util"
        title="Physical utilization includes each allocated in-pool header, aligned payload, and any unsplittable remainder."
        onClick={() => onQuickFilter?.("all")}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.16 }}
      >
        <div className="util-copy">
          <div className="stat-tile-top">
            <span className="stat-kicker">Physical pool utilization</span>
            <span className="tile-icon">
              <HardDrive size={16} />
            </span>
          </div>
          <motion.div
            className="stat-big mono"
            key={`physical-util-${physicalUtil ?? "pending"}`}
            initial={{ opacity: 0.4, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
          >
            {physicalUtil == null ? "—" : `${formatPercent(physicalUtil)}%`}
          </motion.div>
          <span className="stat-meta">
            {hasState
              ? `${physicalMem} B occupied / ${totalPool} B pool`
              : "Waiting for backend"}
          </span>
          <div className="meter" aria-hidden="true">
            <motion.span
              initial={{ width: 0 }}
              animate={{ width: `${Math.min(100, physicalUtil ?? 0)}%` }}
              transition={{ type: "spring", stiffness: 130, damping: 22 }}
            />
          </div>
        </div>
        <UtilizationRing percent={physicalUtil} />
      </motion.button>

      <motion.button
        type="button"
        className="pin-card stat-tile neutral"
        onClick={() => onQuickFilter?.("all")}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.16 }}
      >
        <div className="stat-tile-top">
          <span className="stat-kicker">Total pool</span>
          <span className="tile-icon">
            <HardDrive size={16} />
          </span>
        </div>
        <motion.div
          className="stat-big mono"
          key={`pool-${totalPool}`}
          initial={{ opacity: 0.4, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {hasState ? `${totalPool} B` : "—"}
        </motion.div>
        <span className="stat-meta">
          {hasState
            ? `Header ${state.header_size} B · align ${state.alignment} B`
            : "Waiting for backend"}
        </span>
      </motion.button>

      <motion.button
        type="button"
        className="pin-card stat-tile free"
        onClick={() => onQuickFilter?.("free")}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.16 }}
      >
        <div className="stat-tile-top">
          <span className="stat-kicker">Free memory</span>
          <span className="tile-icon free">
            <CheckCircle2 size={16} />
          </span>
        </div>
        <motion.div
          className="stat-big mono"
          key={`free-${freeMem}`}
          initial={{ opacity: 0.4, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {hasState ? `${freeMem} B` : "—"}
        </motion.div>
        <span className="stat-meta">
          {hasState
            ? `${freeBlocks} free region${freeBlocks === 1 ? "" : "s"} · ${usableFree} B usable`
            : "Waiting for backend"}
        </span>
      </motion.button>

      <motion.button
        type="button"
        className="pin-card stat-tile alloc"
        onClick={() => onQuickFilter?.("allocated")}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.16 }}
      >
        <div className="stat-tile-top">
          <span className="stat-kicker">Allocated</span>
          <span className="tile-icon alloc">
            <Layers size={16} />
          </span>
        </div>
        <motion.div
          className="stat-big mono"
          key={`alloc-${physicalMem}`}
          initial={{ opacity: 0.4, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {hasState ? `${physicalMem} B` : "—"}
        </motion.div>
        <span className="stat-meta">
          {hasState
            ? `${allocatedBlocks} active region${allocatedBlocks === 1 ? "" : "s"} · ${requestedMem} B requested`
            : "Waiting for backend"}
        </span>
      </motion.button>
    </section>
  );
}
