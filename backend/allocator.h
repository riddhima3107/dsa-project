#ifndef MEMPOOL_ALLOCATOR_H
#define MEMPOOL_ALLOCATOR_H

/*
 * Variable-Sized First-Fit Memory Allocator — C Library Adapter
 *
 * Manages a single preallocated contiguous memory pool with:
 *   - In-pool Block headers (metadata stored directly inside the pool)
 *   - A single singly linked Free List (ordered by memory address)
 *   - No separate allocated linked list (allocated regions are found by
 *     walking the physical pool headers)
 *   - First-Fit allocation with block splitting
 *   - Bidirectional coalescing (merges with prev & next adjacent free blocks)
 *   - Strict alignment using max_align_t
 *
 * Standalone console program (preserved separately): allocator.c
 * Legacy fixed-size backup (preserved separately): original/original_allocator.c
 */

#include <stddef.h>
#include <stdint.h>

#ifdef _WIN32
#define MP_API __declspec(dllexport)
#else
#define MP_API
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Status codes */
#define MP_OK                  0
#define MP_ERR_NOT_INIT        1
#define MP_ERR_NO_SPACE        2
#define MP_ERR_INVALID_SIZE    3
#define MP_ERR_INVALID_ADDR    4
#define MP_ERR_ALREADY_FREE    5
#define MP_ERR_INVALID_CONFIG  6
#define MP_ERR_OOM             7

/* Default & validation limits */
#define MP_DEFAULT_POOL_SIZE   256
#define MP_MAX_POOL_SIZE       65536
#define MP_MAX_REGIONS         1024

/* Core problem-statement structures */
typedef struct Block {
    size_t size;           /* Total physical size incl. header bytes */
    size_t requestedSize;  /* Caller's requested payload size (0 if free) */
    int isFree;            /* 1 = free, 0 = allocated */
    struct Block *next;    /* Next node in Free List (NULL if allocated) */
} Block;

typedef struct MemoryAllocator {
    void *pool;
    size_t totalSize;
    Block *freeList;
} MemoryAllocator;

/* Snapshot structs exported cleanly to Python ctypes */
typedef struct MPRegionInfo {
    unsigned long long address;       /* Starting payload address */
    unsigned long long header_address;/* Header address inside pool */
    size_t offset;                    /* Header offset from pool start */
    size_t payload_offset;            /* Payload offset from pool start */
    size_t total_size;                /* Total block size (header + payload) */
    size_t header_size;               /* Aligned Block header size */
    size_t payload_size;              /* Usable payload capacity */
    size_t requested_size;            /* Requested size (0 when free) */
    int is_free;                      /* 1 = free, 0 = allocated */
    unsigned long long next_free_addr;/* Payload address of next free node (0 if NULL) */
    size_t aligned_payload_size;      /* Requested payload rounded to allocator alignment */
} MPRegionInfo;

typedef struct MPFreeNodeInfo {
    unsigned long long address;
    unsigned long long header_address;
    size_t offset;
    size_t payload_offset;
    size_t total_size;
    size_t payload_size;
    unsigned long long next_address;  /* 0 if NULL */
} MPFreeNodeInfo;

/* Core allocator functions matching the problem statement */
MP_API MemoryAllocator *createAllocator(size_t size);
MP_API void *allocate(MemoryAllocator *allocator, size_t size);
MP_API int deallocate(MemoryAllocator *allocator, void *address);
MP_API size_t getFreeBlocks(MemoryAllocator *allocator);
MP_API size_t getAllocatedBlocks(MemoryAllocator *allocator);
MP_API void displayMemory(MemoryAllocator *allocator);
MP_API void destroyAllocator(MemoryAllocator *allocator);

/* Singleton adapter API for Flask + ctypes */
MP_API int mp_init(size_t pool_size);
MP_API int mp_reset(size_t pool_size);
MP_API void mp_destroy(void);
MP_API int mp_is_initialized(void);

MP_API int mp_allocate(
    size_t size,
    unsigned long long *out_address,
    int *out_did_split,
    size_t *out_block_size,
    size_t *out_remainder_size
);

MP_API int mp_deallocate(
    unsigned long long address,
    int *out_merged_prev,
    int *out_merged_next,
    size_t *out_freed_size,
    size_t *out_merged_size
);

MP_API size_t mp_get_alignment(void);
MP_API size_t mp_get_header_size(void);
MP_API size_t mp_get_min_pool_size(void);
MP_API size_t mp_get_total_size(void);
MP_API unsigned long long mp_get_pool_address(void);

MP_API size_t mp_get_free_count(void);
MP_API size_t mp_get_allocated_count(void);
MP_API size_t mp_get_total_free_memory(void);
MP_API size_t mp_get_total_allocated_memory(void);
MP_API size_t mp_get_total_usable_free_memory(void);
MP_API size_t mp_get_total_requested_memory(void);
MP_API size_t mp_get_total_aligned_payload_memory(void);
MP_API size_t mp_get_largest_free_payload(void);

MP_API int mp_get_memory_regions(MPRegionInfo *out, int max_count);
MP_API int mp_get_free_list(MPFreeNodeInfo *out, int max_count);
MP_API const char *mp_strerror(int code);

#ifdef __cplusplus
}
#endif

#endif
