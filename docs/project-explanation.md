# Project Explanation — MemPool

## Introduction

Operating systems and language runtimes rarely give every `malloc` a brand-new page from the kernel. They keep a **memory pool** and hand out pieces of it. This project implements a teaching-scale version of that idea: a **fixed-size block allocator** using two singly linked lists.

## Problem statement

Design and demonstrate a custom memory allocator that:

- Reserves one contiguous pool up front.
- Splits it into equal blocks.
- Tracks free vs allocated blocks with linked lists.
- Supports allocate, deallocate, status, statistics, and cleanup.
- Visualises the real list order in a web dashboard powered by C (not a JavaScript fake).

## Objectives

1. Preserve the original C console program for viva / DSA evaluation.
2. Reuse the same allocator logic in a C shared library.
3. Expose operations through a Flask REST API.
4. Animate pool and list state in a React dashboard **only after** backend responses.
5. Document complexity, architecture, and a demo script for presentation.

## Fixed-size memory allocation

Every block has the same size (default **64 bytes**, matching the original). This makes allocation O(1): take the next free descriptor. The trade-off is internal fragmentation if the caller needs less than one block, and inability to satisfy a request larger than one block.

## Memory pool

`malloc(TOTAL_BLOCKS * BLOCK_SIZE)` creates the pool. Block `i` starts at `pool + i * BLOCK_SIZE`. Descriptors store that pointer so the dashboard can show a real address from the C heap.

## Free List

Holds unused block descriptors. After init (original order): `0 → 1 → 2 → …`. Allocation always takes the **head**. Deallocation inserts at the **head**, so recently freed blocks are reused first (LIFO).

## Allocated List

Holds blocks currently checked out. New allocations are inserted at the **head**, so the visual order is the reverse of allocation order until a middle node is removed.

## Allocation process

```
Free List empty? → error "No Free Blocks"
else:
    temp = freeList
    freeList = freeList->next
    temp->next = allocatedList
    allocatedList = temp
```

## Deallocation process

```
Scan allocatedList for id
not found? → invalid / already free
unlink node
node->next = freeList
freeList = node
```

## Linked-list operations used

| Operation | Where | Cost |
|---|---|---|
| Insert at head | allocate, deallocate | O(1) |
| Delete head | allocate | O(1) |
| Search + delete | deallocate | O(n) |
| Traversal | display / API snapshot | O(n) |

`n` is the number of blocks (default 10, max 64 in the adapter).

## Time complexity

- **Allocate:** O(1)
- **Deallocate:** O(n) (linear search of Allocated List)
- **Statistics / state:** O(n)
- **Init / destroy:** O(n)

Space: O(n) descriptors plus `n * block_size` pool bytes.

## Backend architecture

Python Flask loads `allocator_ff_stats.dll` on Windows or `allocator.so` on Linux with ctypes. Endpoints: health, state, allocate, deallocate, reset. See `docs/api-documentation.md`.

## API communication

The React app calls `/api/*`. Dev: Vite proxy. Prod: `VITE_API_URL`. The UI never invents free/allocated IDs.

## Frontend functionality

- Connection chip
- Stats and utilisation bar
- Colour-coded pool (green free, violet allocated)
- Live Free / Allocated list chains
- Inspector with C addresses
- History of successes and failures

## Final output

A folder you can open in Cursor/VS Code: original C for DSA, Flask+C for the live demo, React dashboard, tests, Docker files, and presentation notes.
