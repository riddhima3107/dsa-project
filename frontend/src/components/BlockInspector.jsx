import { motion } from "framer-motion";
import { ScanSearch, Trash2 } from "lucide-react";

export default function BlockInspector({
  state,
  selectedOffset,
  busy,
  onDeallocate,
}) {
  const region = state?.regions?.find((item) => item.offset === selectedOffset);

  return (
    <section className="pin-card inspector" aria-label="Region inspector">
      <div className="card-head compact">
        <h2>
          <ScanSearch size={16} /> Region Inspector
        </h2>
        {region && (
          <span className={`pill ${region.status}`}>
            {region.status.toUpperCase()}
          </span>
        )}
      </div>

      {!region ? (
        <div className="empty-box compact">
          Click any region in the memory map, free list, or active list to inspect
          its in-pool C Block header.
        </div>
      ) : (
        <motion.div
          key={`${region.offset}-${region.status}-${region.total_size}`}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
        >
          <div className="inspector-hero">
            <span className={`hero-block-id ${region.status} mono`}>
              {region.is_free ? "FREE" : `#${region.allocation_id ?? "?"}`}
            </span>
            <div>
              <div className="hero-block-title">
                {region.total_size} bytes total block
              </div>
              <div className="hero-block-sub mono">
                {region.is_free
                  ? `${region.payload_size} B usable · Free List`
                  : `req ${region.requested_size} B · aligned ${region.aligned_payload_size} B · hdr ${region.header_size} B`}
              </div>
            </div>
          </div>

          <dl className="kv">
            {!region.is_free && (
              <div>
                <dt>Allocation ID</dt>
                <dd className="mono">#{region.allocation_id ?? "—"}</dd>
              </div>
            )}
            <div>
              <dt>Requested size</dt>
              <dd className="mono">
                {region.is_free ? "0 bytes (free)" : `${region.requested_size} bytes`}
              </dd>
            </div>
            <div>
              <dt>Payload capacity</dt>
              <dd className="mono">{region.payload_size} bytes</dd>
            </div>
            <div>
              <dt>Aligned payload size</dt>
              <dd className="mono">
                {region.is_free ? "—" : `${region.aligned_payload_size} bytes`}
              </dd>
            </div>
            {!region.is_free && (
              <>
                <div>
                  <dt>Alignment padding</dt>
                  <dd className="mono">{region.alignment_padding} bytes</dd>
                </div>
                <div>
                  <dt>Unsplittable remainder</dt>
                  <dd className="mono">{region.allocator_slack} bytes</dd>
                </div>
              </>
            )}
            <div>
              <dt>Header size</dt>
              <dd className="mono">{region.header_size} bytes</dd>
            </div>
            <div>
              <dt>Total physical region</dt>
              <dd className="mono">{region.total_size} bytes</dd>
            </div>
            <div>
              <dt>Header offset</dt>
              <dd className="mono">+{region.offset} B</dd>
            </div>
            <div>
              <dt>Payload offset</dt>
              <dd className="mono">+{region.payload_offset} B</dd>
            </div>
            <div>
              <dt>Payload address</dt>
              <dd className="mono addr">{region.address || "n/a"}</dd>
            </div>
            <div>
              <dt>Header address</dt>
              <dd className="mono">{region.header_address || "n/a"}</dd>
            </div>
            {region.is_free && (
              <div>
                <dt>Next free ptr</dt>
                <dd className="mono addr">{region.next_free_address || "NULL"}</dd>
              </div>
            )}
          </dl>

          {!region.is_free && region.allocation_id != null && (
            <button
              type="button"
              className="pill-btn danger-outline full sm inspector-action"
              disabled={busy}
              onClick={() => onDeallocate(region.allocation_id)}
            >
              <Trash2 size={14} />
              Deallocate #{region.allocation_id}
            </button>
          )}
        </motion.div>
      )}
    </section>
  );
}
