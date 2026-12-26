# API Documentation — Variable-Sized First-Fit Allocator

Base URL (development): `http://127.0.0.1:5000`

Every mutating endpoint validates inputs in Flask, executes the real operation in the compiled C library (`backend/allocator.c`), and returns the fresh `state` snapshot.

## `GET /api/health`

```json
{
  "status": "ok",
  "backend": "flask+ctypes",
  "allocator": "c-first-fit-adapter",
  "strategy": "First Fit",
  "library": "allocator_ff_stats.dll",
  "header_size": 32,
  "alignment": 16,
  "pool_size": 256,
  "ready": true
}
```

## `GET /api/state`

Returns `initialized`, `total_pool_size`, `physical_occupied_memory`, `total_allocated_memory`, `total_free_memory`, `total_usable_free_memory`, `total_requested_memory`, `total_aligned_payload_memory`, `total_header_overhead`, `total_alignment_padding`, `total_allocator_slack_memory`, `largest_free_payload`, `header_size`, `alignment`, `min_pool_size`, `free_blocks`, `allocated_blocks`, `payload_utilization`, `physical_utilization` (`utilization` remains an alias), `pool_address`, ordered `regions[]`, address-ordered `free_list[]`, `allocated_regions[]` (scanned from pool headers), and `history[]`.

Compatibility names are included in the same `state` object: `total_pool`, `free_memory`, `allocated_memory`, `requested_payload`, `header_overhead`, `alignment_overhead`, `physical_occupied`, `free_regions[]`, `memory_regions[]`, and `allocation_history[]`.

`payload_utilization = total_requested_memory / total_pool_size * 100`.
`physical_utilization = physical_occupied_memory / total_pool_size * 100`.
`total_header_overhead = allocated_blocks * header_size`.
`total_alignment_padding = total_aligned_payload_memory - total_requested_memory`.
Physical occupied memory comes from the actual allocated C region sizes. When the allocator consumes an unsplittable remainder, it is reported separately as `total_allocator_slack_memory` so it is not mislabeled as alignment padding.

Accounting invariants: `total_pool_size == physical_occupied_memory + total_free_memory` and `physical_occupied_memory == total_requested_memory + total_header_overhead + total_alignment_padding + total_allocator_slack_memory`.

Each region exposes `requested_size`, `aligned_payload_size`, `alignment_padding`, `allocator_slack`, `header_size`, `total_size`, and its allocated/free status from the C memory-region snapshot.

## CORS

Local development allows `http://127.0.0.1:5173` and `http://localhost:5173`.
Production origins must be explicitly configured as a comma-separated
`CORS_ORIGINS` allowlist. Wildcard origins are rejected.

## `POST /api/allocate`

Request:
```json
{ "size": 20 }
```

Success (`200`): returns `allocation_id`, `requested_size`, `actual_size`, `offset`, `address`, `split`, `remainder_size`, `message`, and `state`.

Errors (`400`): missing/non-integer/zero/negative size, or insufficient contiguous free memory.

## `POST /api/deallocate`

Request:
```json
{ "allocation_id": 1 }
```

Success (`200`): resolves `allocation_id` to its exact C payload address, calls `mp_deallocate()`, and returns `freed_size`, `offset`, `address`, `merged_prev`, `merged_next`, `merged_size`, `message`, and `state`.

Errors (`400`): missing/non-integer ID, unknown ID, double deallocation, or invalid address rejected by C.

## `POST /api/reset`

Request (optional body keeps current pool size):
```json
{ "pool_size": 512 }
```

Success (`200`): destroys and reinitializes pool in C, invalidates previous allocation IDs, and returns 1 single free region in `state`.

Errors (`400`): non-integer or out-of-range `pool_size` (preserves active pool).
