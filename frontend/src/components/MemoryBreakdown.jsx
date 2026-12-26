import { Info, Layers } from "lucide-react";

const ROWS = [
  {
    key: "total_requested_memory",
    label: "Requested payload",
    description: "Sum of caller-requested bytes stored in allocated C block headers.",
  },
  {
    key: "total_header_overhead",
    label: "Metadata / header overhead",
    description: "Allocated region count multiplied by the C allocator's header size.",
  },
  {
    key: "total_alignment_padding",
    label: "Alignment padding",
    description: "Aligned payload bytes reported by C minus requested payload bytes.",
  },
  {
    key: "total_allocator_slack_memory",
    label: "Unsplittable remainder",
    description:
      "Bytes retained inside allocated regions when a remainder is too small to split.",
  },
  {
    key: "physical_occupied_memory",
    label: "Total occupied",
    description:
      "Actual physical size of allocated regions, including headers and allocator slack.",
  },
  {
    key: "total_free_memory",
    label: "Remaining free memory",
    description: "Physical size of the regions currently on the C free list.",
  },
  {
    key: "total_pool_size",
    label: "Total pool size",
    description: "Physical occupied memory plus physical free memory.",
  },
  {
    key: "total_usable_free_memory",
    label: "Usable free payload",
    description: "Free-region bytes remaining after their in-pool headers.",
  },
  {
    key: "largest_free_payload",
    label: "Largest free payload",
    description: "Largest contiguous free region's payload capacity.",
  },
];

export default function MemoryBreakdown({ state }) {
  return (
    <section className="pin-card memory-breakdown" aria-label="Memory overhead breakdown">
      <div className="card-head compact">
        <h2>
          <Layers size={16} /> Memory Overhead Breakdown
        </h2>
        {state?.accounting_note && (
          <Info
            size={15}
            title={state.accounting_note}
            aria-label={state.accounting_note}
          />
        )}
      </div>
      <dl className="kv">
        {ROWS.map(({ key, label, description }) => (
          <div key={key}>
            <dt title={description}>{label}</dt>
            <dd className="mono">{state ? `${state[key]} B` : "—"}</dd>
          </div>
        ))}
        <div>
          <dt title="The C block metadata header size and the alignment used for payloads.">
            Header size / alignment
          </dt>
          <dd className="mono">
            {state ? `${state.header_size} B / ${state.alignment} B` : "—"}
          </dd>
        </div>
        <div>
          <dt title="Number of currently free C regions and allocated C regions.">
            Free / allocated regions
          </dt>
          <dd className="mono">
            {state
              ? `${state.free_blocks} / ${state.allocated_blocks}`
              : "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
