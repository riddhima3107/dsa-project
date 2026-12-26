# MemPool Architecture — Variable-Sized First-Fit Allocator

```mermaid
flowchart LR
    UI["React + Vite Dashboard<br/>(Proportional Map, Free List, History)"] -->|REST JSON /api/*| API["Flask API (backend/app.py)<br/>Thread Lock + Handle Map + Validation"]
    API -->|ctypes FFI| LIB["C11 Adapter Library<br/>(backend/allocator.c -> .dll/.so)"]
    LIB --> POOL["Single Contiguous Pool<br/>[Header|Payload][Header|Payload]..."]
    LIB --> FL["Single Singly Linked Free List<br/>(address-ordered, stored inside free blocks)"]
```

## Key Design Decisions

1. **In-Pool Headers:** Each block stores `struct Block { size_t size; size_t requestedSize; int isFree; struct Block *next; }` directly at the start of its memory region. Zero per-allocation `malloc`/`free` calls.
2. **One Linked List Only:** Only `freeList` exists (sorted ascending by address). Allocated regions are discovered by walking physical block headers from `pool` to `pool + totalSize`.
3. **First-Fit + Splitting:** Scans `freeList` for the first node with `node->size >= headerSize + alignUp(requestedSize)`. Splits off a trailing free node when `remaining >= headerSize + alignment`.
4. **Address-Ordered Free + Bidirectional Coalescing:** Inserts freed block into `freeList` in ascending address order, then merges with its `next` and `previous` adjacent free neighbors whenever physically contiguous.
5. **Safe Browser Handles:** Flask maps `allocation_id` ↔ C payload pointer internally and always validates addresses inside C before modifying memory.
6. **Preserved Standalone Programs:**
   - `allocator.c` — standalone variable-sized First-Fit console demo (`POOL_SIZE 256`).
   - `original/original_allocator.c` — preserved backup of the original fixed-size allocator.
