# MemPool — Variable-Sized First-Fit Memory Allocator

A full-stack DSA memory allocator project featuring:
- A **contiguous preallocated memory pool** with **in-pool `Block` headers**
- A **single address-ordered singly linked Free List** (no separate allocated linked list)
- **First-Fit allocation** with **block splitting**
- **Address-ordered deallocation** with **bidirectional coalescing** (merges previous and next adjacent free blocks)
- Strict `max_align_t` alignment and exact pool byte accounting

## Preserved & Active Files

| File | Role |
|---|---|
| `original/original_allocator.c` | Preserved backup of the original fixed-size console program (unmodified). |
| `allocator.c` | Standalone variable-sized First-Fit console demonstration (`POOL_SIZE 256`). |
| `backend/allocator.h` / `backend/allocator.c` | C11 shared-library adapter compiled to `allocator_ff_stats.dll` (Windows) / `allocator.so` (Linux). |
| `backend/app.py` | Thread-safe Flask REST API bridging React to C via `ctypes`. |
| `frontend/` | Pinterest-inspired light-theme React + Vite dashboard with a proportional memory map. |
| `backend/tests/` | 16 automated pytest tests covering C allocator invariants and Flask REST endpoints. |

## Accounting Definition

Every physical block inside the pool stores an aligned `Block` header directly ahead of its payload:

```text
[ Block header (header_size bytes) ][ aligned payload (>= alignment bytes) ]
```

Therefore, **at every point in time**:

```text
total_pool_size == total_allocated_memory + total_free_memory
physical_occupied_memory == requested_payload + header_overhead
                             + alignment_padding + allocator_slack
```

The dashboard reports payload utilization (`requested payload / total pool`)
separately from physical utilization (`allocated region sizes / total pool`).
Alignment padding is derived from the C allocator's aligned payload sizes.
An unsplittable remainder is shown separately as allocator slack rather than
being mislabeled as alignment padding.

On 64-bit Linux/Windows (`_Alignof(max_align_t) = 16`), `header_size = 32` bytes and `alignment = 16` bytes.
For example, on a **256-byte** pool:
- Allocate `20 B` → `32 + 32 = 64 B` block (split tail `192 B`)
- Allocate `30 B` → `32 + 32 = 64 B` block (split tail `128 B`)
- Allocate `10 B` → `32 + 16 = 48 B` block (split tail `80 B`)
- Deallocate `#2` → `[Alloc 64B][Free 64B][Alloc 48B][Free 80B]` (`64 + 64 + 48 + 80 = 256 B`)
- Deallocate `#1` & `#3` → coalesces into **1 free region of `256 B`**

> Note: A literal 100-byte raw buffer cannot physically fit three 32-byte `struct Block` headers plus 60 bytes of payload (`156 > 100`). Passing `pool_size = 100` honestly rounds down to `96` bytes with `32`-byte header (`64` B usable payload).

## Quick Start (Windows)

### 1. Compile C Adapter (64-bit MinGW-w64)

```bat
cd backend
compile.bat
```

Produces `backend\allocator_ff_stats.dll` (compiled with `-std=c11 -Wall -Wextra -shared -O2`).

### 2. Run Flask API

```bat
cd backend
pip install -r requirements.txt
python app.py
```

### 3. Run React Dashboard

```bat
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. (Vite proxies `/api` to `http://127.0.0.1:5000`.)
Leave `VITE_API_URL` unset for local development so requests use this proxy. If
you configure a direct backend URL instead, set it to `http://127.0.0.1:5000`.

### 4. Standalone Console Program (Optional)

```bat
gcc -std=c11 allocator.c -o allocator.exe
allocator.exe
```

## Run Automated Tests

```bat
python -m pytest backend\tests -v
```

Covers all 10 functional areas: basic allocation, middle deallocation, bidirectional merging, First-Fit splitting & reuse, OOM failure preserving state, invalid frees (NULL, random, interior, double-free), random-order complete deallocation, odd-size alignment (`1, 7, 13, 25`), reset invalidation, 100-byte pool honest header accounting, REST API contracts, and CORS normalization.

## REST API Endpoints

- `GET /api/health` — backend status, strategy (`First Fit`), header size, alignment, pool size.
- `GET /api/state` — full pool snapshot (`regions`, `free_list`, `allocated_regions`, `history`, totals, payload/physical utilization, and memory-overhead breakdown).
- `POST /api/allocate` — body: `{ "size": 20 }`. Returns `allocation_id`, `offset`, `address`, `split`, `remainder_size`, `state`.
- `POST /api/deallocate` — body: `{ "allocation_id": 1 }`. Resolves handle to exact C address, frees in C, reports `merged_prev`, `merged_next`, `merged_size`, `state`.
- `POST /api/reset` — optional body: `{ "pool_size": 256 }`. Reinitializes pool and invalidates prior handles.

## Production Deployment

- **Backend (Render Docker):** uses `render.yaml` and `backend/Dockerfile` (compiles `allocator.so` with `gcc -std=c11 -Wall -Wextra -shared -fPIC -O2`, honors `$PORT`, runs Gunicorn `--workers 1 --threads 4`). Set `CORS_ORIGINS` to an explicit comma-separated allowlist containing your Vercel origin; wildcard origins are rejected.
- **Frontend (Vercel):** root directory `frontend`, framework **Vite**. Set `VITE_API_URL` to your Render backend URL (no trailing slash) before building and redeploy after changing it. Without it, Vercel's SPA fallback serves the frontend for `/api/*` rather than forwarding those requests to Flask. `frontend/vercel.json` handles SPA rewrites.
