import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Plus, RefreshCw, SlidersHorizontal, Trash2 } from "lucide-react";

const SIZE_PRESETS = [16, 20, 30, 64];
const POOL_PRESETS = [128, 256, 512, 1024];

export default function OperationsPanel({
  state,
  selectedRegion,
  busy,
  onAllocate,
  onDeallocate,
  onReset,
  mode = "full",
}) {
  const [reqSize, setReqSize] = useState("20");
  const [deallocInput, setDeallocInput] = useState("");
  const [poolSize, setPoolSize] = useState(String(state?.total_pool_size || 256));

  useEffect(() => {
    if (state?.total_pool_size) setPoolSize(String(state.total_pool_size));
  }, [state?.total_pool_size]);

  useEffect(() => {
    if (selectedRegion && !selectedRegion.is_free && selectedRegion.allocation_id != null) {
      setDeallocInput(String(selectedRegion.allocation_id));
    }
  }, [selectedRegion]);

  const handleAllocate = (e) => {
    e?.preventDefault();
    onAllocate(reqSize.trim());
  };

  const handleDeallocate = (e) => {
    e?.preventDefault();
    if (deallocInput.trim() === "") return;
    onDeallocate(deallocInput.trim());
  };

  const handleApplyConfig = (e) => {
    e?.preventDefault();
    onReset(poolSize.trim());
  };

  const showActions = mode === "full" || mode === "actions";
  const showConfig = mode === "full" || mode === "config";
  const minPool = state?.min_pool_size || 48;

  return (
    <section className="pin-card" aria-label="Allocator operations">
      <div className="card-head compact">
        <div>
          <h2>
            <SlidersHorizontal size={16} />{" "}
            {mode === "config" ? "Pool Configuration" : "Operations"}
          </h2>
          <p className="card-sub">
            {mode === "config"
              ? `Initialize a contiguous pool (${minPool}–65536 B).`
              : "First-Fit C allocation, splitting & coalescing."}
          </p>
        </div>
      </div>

      {showActions && (
        <div className="op-section">
          <form onSubmit={handleAllocate}>
            <label className="field-label" htmlFor={`alloc-size-${mode}`}>
              Allocate size (bytes)
            </label>
            <div className="dealloc-row">
              <input
                id={`alloc-size-${mode}`}
                type="number"
                step="1"
                placeholder="e.g. 20"
                value={reqSize}
                onChange={(e) => setReqSize(e.target.value)}
              />
              <motion.button
                type="submit"
                className="pill-btn primary"
                whileTap={{ scale: 0.98 }}
                disabled={busy || reqSize.trim() === ""}
              >
                <Plus size={15} />
                Allocate
              </motion.button>
            </div>
            <div className="preset-row">
              {SIZE_PRESETS.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className="mini-chip mono"
                  onClick={() => setReqSize(String(sz))}
                >
                  {sz} B
                </button>
              ))}
            </div>
          </form>

          <form onSubmit={handleDeallocate} className="divided-sm">
            <label className="field-label" htmlFor={`dealloc-id-${mode}`}>
              Deallocate by Allocation ID
            </label>
            <div className="dealloc-row">
              <input
                id={`dealloc-id-${mode}`}
                type="number"
                step="1"
                placeholder="e.g. 1 or 99"
                value={deallocInput}
                onChange={(e) => setDeallocInput(e.target.value)}
              />
              <motion.button
                type="submit"
                className="pill-btn secondary"
                whileTap={{ scale: 0.98 }}
                disabled={busy || deallocInput.trim() === ""}
              >
                <Trash2 size={14} />
                Free{deallocInput.trim() !== "" ? ` #${deallocInput.trim()}` : ""}
              </motion.button>
            </div>
          </form>

          <p className="hint">
            Backend maps each Allocation ID to its exact C payload address. Try{" "}
            <code>0</code> bytes or ID <code>99</code> to verify C error handling.
          </p>
        </div>
      )}

      {showConfig && (
        <form
          className={`config ${showActions ? "divided" : ""}`}
          onSubmit={handleApplyConfig}
        >
          <label>
            Pool size in bytes ({minPool}–65536)
            <input
              type="number"
              step="1"
              min={minPool}
              max={65536}
              value={poolSize}
              onChange={(e) => setPoolSize(e.target.value)}
            />
          </label>
          <div className="preset-row">
            {POOL_PRESETS.map((sz) => (
              <button
                key={sz}
                type="button"
                className="mini-chip mono"
                onClick={() => setPoolSize(String(sz))}
              >
                {sz} B
              </button>
            ))}
          </div>
          <button
            type="submit"
            className={`pill-btn full ${mode === "config" ? "primary" : "ghost"}`}
            disabled={busy}
          >
            <RefreshCw size={14} />
            Initialize & reset pool
          </button>
        </form>
      )}
    </section>
  );
}
