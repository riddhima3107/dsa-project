#include "allocator.h"
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>

/*
 * Variable-Sized First-Fit Memory Allocator — C Library Implementation
 *
 * Physical layout of a single block inside the contiguous pool:
 *   [ Block header (header_size bytes) ][ payload (aligned, >= alignment) ]
 *
 * Accounting invariant:
 *   totalSize == sum(block->size for every block in pool)
 *             == total_allocated_memory + total_free_memory
 *
 * Only ONE linked list exists: allocator->freeList (singly linked, sorted
 * by ascending memory address). Allocated regions are discovered directly
 * by traversing block headers inside [pool, pool + totalSize).
 *
 * No malloc/free is ever called during allocate() or deallocate().
 */

static MemoryAllocator *g_allocator = NULL;

static size_t get_alignment(void)
{
#if defined(__STDC_VERSION__) && __STDC_VERSION__ >= 201112L
    return _Alignof(max_align_t);
#else
    return sizeof(void *) >= 8 ? 16 : 8;
#endif
}

static size_t align_up(size_t value, size_t alignment)
{
    size_t rem = value % alignment;
    if (rem == 0)
        return value;
    return value + (alignment - rem);
}

static size_t get_header_size(void)
{
    return align_up(sizeof(Block), get_alignment());
}

static size_t get_min_pool_size(void)
{
    return get_header_size() + get_alignment();
}

const char *mp_strerror(int code)
{
    switch (code)
    {
        case MP_OK:                 return "Success";
        case MP_ERR_NOT_INIT:       return "Allocator is not initialized";
        case MP_ERR_NO_SPACE:       return "Not enough contiguous free memory";
        case MP_ERR_INVALID_SIZE:   return "Allocation size must be greater than 0";
        case MP_ERR_INVALID_ADDR:   return "Invalid memory address (not the start of an allocated block)";
        case MP_ERR_ALREADY_FREE:   return "Double deallocation: block is already free";
        case MP_ERR_INVALID_CONFIG: return "Invalid pool size configuration";
        case MP_ERR_OOM:            return "System failed to allocate memory pool";
        default:                    return "Unknown error";
    }
}

/* ============================================================================
 * Core Problem-Statement Allocator Implementation
 * ============================================================================ */

MemoryAllocator *createAllocator(size_t size)
{
    size_t alignment = get_alignment();
    size_t hdr = get_header_size();
    size_t aligned_total;
    MemoryAllocator *allocator;
    Block *first;

    if (size > MP_MAX_POOL_SIZE)
        return NULL;

    /* Round pool down to alignment boundary */
    aligned_total = size - (size % alignment);
    if (aligned_total < hdr + alignment)
        return NULL;

    allocator = (MemoryAllocator *)malloc(sizeof(MemoryAllocator));
    if (allocator == NULL)
        return NULL;

    allocator->pool = malloc(aligned_total);
    if (allocator->pool == NULL)
    {
        free(allocator);
        return NULL;
    }

    memset(allocator->pool, 0, aligned_total);
    allocator->totalSize = aligned_total;

    first = (Block *)allocator->pool;
    first->size = aligned_total;
    first->requestedSize = 0;
    first->isFree = 1;
    first->next = NULL;

    allocator->freeList = first;
    return allocator;
}

static void *allocate_internal(
    MemoryAllocator *allocator,
    size_t size,
    int *out_did_split,
    size_t *out_block_size,
    size_t *out_remainder_size,
    int *out_err
)
{
    size_t alignment = get_alignment();
    size_t hdr = get_header_size();
    size_t aligned_payload;
    size_t required;
    Block *current;
    Block *previous = NULL;

    if (out_did_split) *out_did_split = 0;
    if (out_block_size) *out_block_size = 0;
    if (out_remainder_size) *out_remainder_size = 0;

    if (allocator == NULL || allocator->pool == NULL)
    {
        if (out_err) *out_err = MP_ERR_NOT_INIT;
        return NULL;
    }

    if (size == 0)
    {
        if (out_err) *out_err = MP_ERR_INVALID_SIZE;
        return NULL;
    }

    /* Guard against integer overflow when aligning and adding header */
    if (size > SIZE_MAX - alignment || size > allocator->totalSize)
    {
        if (out_err) *out_err = MP_ERR_NO_SPACE;
        return NULL;
    }

    aligned_payload = align_up(size, alignment);
    if (aligned_payload > SIZE_MAX - hdr)
    {
        if (out_err) *out_err = MP_ERR_NO_SPACE;
        return NULL;
    }

    required = hdr + aligned_payload;
    if (required > allocator->totalSize)
    {
        if (out_err) *out_err = MP_ERR_NO_SPACE;
        return NULL;
    }

    /* First-Fit scan through the singly linked free list */
    current = allocator->freeList;
    while (current != NULL)
    {
        if (current->isFree && current->size >= required)
        {
            size_t remaining = current->size - required;

            if (remaining >= hdr + alignment)
            {
                /* Split block: create new free node directly after current */
                Block *newBlock = (Block *)((char *)current + required);
                newBlock->size = remaining;
                newBlock->requestedSize = 0;
                newBlock->isFree = 1;
                newBlock->next = current->next;

                if (previous == NULL)
                    allocator->freeList = newBlock;
                else
                    previous->next = newBlock;

                current->size = required;

                if (out_did_split) *out_did_split = 1;
                if (out_remainder_size) *out_remainder_size = remaining;
            }
            else
            {
                /* Consume entire free block (avoid unusable tiny splinter) */
                if (previous == NULL)
                    allocator->freeList = current->next;
                else
                    previous->next = current->next;
            }

            current->requestedSize = size;
            current->isFree = 0;
            current->next = NULL;

            if (out_block_size) *out_block_size = current->size;
            if (out_err) *out_err = MP_OK;
            return (void *)((char *)current + hdr);
        }

        previous = current;
        current = current->next;
    }

    if (out_err) *out_err = MP_ERR_NO_SPACE;
    return NULL;
}

void *allocate(MemoryAllocator *allocator, size_t size)
{
    return allocate_internal(allocator, size, NULL, NULL, NULL, NULL);
}

static void insert_and_coalesce(
    MemoryAllocator *allocator,
    Block *block,
    int *out_merged_prev,
    int *out_merged_next,
    size_t *out_merged_size
)
{
    Block *current = allocator->freeList;
    Block *previous = NULL;
    Block *result = block;

    if (out_merged_prev) *out_merged_prev = 0;
    if (out_merged_next) *out_merged_next = 0;

    /* Insert in ascending address order */
    while (current != NULL && (uintptr_t)current < (uintptr_t)block)
    {
        previous = current;
        current = current->next;
    }

    block->next = current;
    if (previous == NULL)
        allocator->freeList = block;
    else
        previous->next = block;

    /* Merge with next adjacent free block */
    if (block->next != NULL &&
        (char *)block + block->size == (char *)block->next)
    {
        block->size += block->next->size;
        block->next = block->next->next;
        if (out_merged_next) *out_merged_next = 1;
    }

    /* Merge with previous adjacent free block */
    if (previous != NULL &&
        (char *)previous + previous->size == (char *)block)
    {
        previous->size += block->size;
        previous->next = block->next;
        result = previous;
        if (out_merged_prev) *out_merged_prev = 1;
    }

    if (out_merged_size) *out_merged_size = result->size;
}

static int deallocate_internal(
    MemoryAllocator *allocator,
    void *address,
    int *out_merged_prev,
    int *out_merged_next,
    size_t *out_freed_size,
    size_t *out_merged_size
)
{
    size_t hdr = get_header_size();
    char *poolStart;
    char *poolEnd;
    char *cursor;

    if (out_merged_prev) *out_merged_prev = 0;
    if (out_merged_next) *out_merged_next = 0;
    if (out_freed_size) *out_freed_size = 0;
    if (out_merged_size) *out_merged_size = 0;

    if (allocator == NULL || allocator->pool == NULL)
        return MP_ERR_NOT_INIT;
    if (address == NULL)
        return MP_ERR_INVALID_ADDR;

    poolStart = (char *)allocator->pool;
    poolEnd = poolStart + allocator->totalSize;

    /* Quick bounds check before walking headers */
    if ((uintptr_t)address < (uintptr_t)poolStart ||
        (uintptr_t)address >= (uintptr_t)poolEnd)
    {
        return MP_ERR_INVALID_ADDR;
    }

    cursor = poolStart;
    while (cursor + hdr <= poolEnd)
    {
        Block *current = (Block *)cursor;
        size_t remaining = (size_t)(poolEnd - cursor);
        void *payloadPtr;

        if (current->size < hdr || current->size > remaining)
            return MP_ERR_INVALID_ADDR;

        payloadPtr = (void *)(cursor + hdr);
        if (payloadPtr == address)
        {
            if (current->isFree)
                return MP_ERR_ALREADY_FREE;

            if (out_freed_size) *out_freed_size = current->size;

            current->isFree = 1;
            current->requestedSize = 0;

            insert_and_coalesce(
                allocator,
                current,
                out_merged_prev,
                out_merged_next,
                out_merged_size
            );
            return MP_OK;
        }

        cursor += current->size;
    }

    return MP_ERR_INVALID_ADDR;
}

int deallocate(MemoryAllocator *allocator, void *address)
{
    return deallocate_internal(allocator, address, NULL, NULL, NULL, NULL) == MP_OK ? 1 : 0;
}

size_t getFreeBlocks(MemoryAllocator *allocator)
{
    size_t count = 0;
    Block *current;
    if (allocator == NULL || allocator->pool == NULL)
        return 0;
    current = allocator->freeList;
    while (current != NULL)
    {
        count++;
        current = current->next;
    }
    return count;
}

size_t getAllocatedBlocks(MemoryAllocator *allocator)
{
    size_t hdr = get_header_size();
    size_t count = 0;
    char *cursor;
    char *poolEnd;

    if (allocator == NULL || allocator->pool == NULL)
        return 0;

    cursor = (char *)allocator->pool;
    poolEnd = cursor + allocator->totalSize;

    while (cursor + hdr <= poolEnd)
    {
        Block *current = (Block *)cursor;
        if (current->size < hdr || current->size > (size_t)(poolEnd - cursor))
            break;
        if (!current->isFree)
            count++;
        cursor += current->size;
    }
    return count;
}

void displayMemory(MemoryAllocator *allocator)
{
    size_t hdr = get_header_size();
    char *cursor;
    char *poolEnd;
    int first = 1;

    if (allocator == NULL || allocator->pool == NULL)
    {
        printf("[Uninitialized]\n");
        return;
    }

    cursor = (char *)allocator->pool;
    poolEnd = cursor + allocator->totalSize;

    printf("[");
    while (cursor + hdr <= poolEnd)
    {
        Block *current = (Block *)cursor;
        if (current->size < hdr || current->size > (size_t)(poolEnd - cursor))
            break;
        if (!first) printf(", ");
        if (current->isFree)
            printf("Free: %zu", current->size);
        else
            printf("Allocated: %zu (req %zu)", current->size, current->requestedSize);
        first = 0;
        cursor += current->size;
    }
    printf("]\n");
}

void destroyAllocator(MemoryAllocator *allocator)
{
    if (allocator != NULL)
    {
        free(allocator->pool);
        allocator->pool = NULL;
        allocator->totalSize = 0;
        allocator->freeList = NULL;
        free(allocator);
    }
}

/* ============================================================================
 * Singleton Adapter API for Flask / Python ctypes
 * ============================================================================ */

int mp_init(size_t pool_size)
{
    MemoryAllocator *next;

    if (pool_size < get_min_pool_size() || pool_size > MP_MAX_POOL_SIZE)
        return MP_ERR_INVALID_CONFIG;

    next = createAllocator(pool_size);
    if (next == NULL)
        return MP_ERR_OOM;

    if (g_allocator != NULL)
        destroyAllocator(g_allocator);

    g_allocator = next;
    return MP_OK;
}

int mp_reset(size_t pool_size)
{
    size_t target = pool_size;

    if (target == 0)
        target = (g_allocator != NULL) ? g_allocator->totalSize : MP_DEFAULT_POOL_SIZE;

    /* Validate BEFORE destroying the active pool */
    if (target < get_min_pool_size() || target > MP_MAX_POOL_SIZE)
        return MP_ERR_INVALID_CONFIG;

    return mp_init(target);
}

void mp_destroy(void)
{
    if (g_allocator != NULL)
    {
        destroyAllocator(g_allocator);
        g_allocator = NULL;
    }
}

int mp_is_initialized(void)
{
    return (g_allocator != NULL && g_allocator->pool != NULL) ? 1 : 0;
}

int mp_allocate(
    size_t size,
    unsigned long long *out_address,
    int *out_did_split,
    size_t *out_block_size,
    size_t *out_remainder_size
)
{
    int err = MP_OK;
    void *ptr;

    if (out_address) *out_address = 0ULL;
    if (!mp_is_initialized())
        return MP_ERR_NOT_INIT;

    ptr = allocate_internal(
        g_allocator,
        size,
        out_did_split,
        out_block_size,
        out_remainder_size,
        &err
    );
    if (ptr == NULL)
        return (err != MP_OK) ? err : MP_ERR_NO_SPACE;

    if (out_address)
        *out_address = (unsigned long long)(uintptr_t)ptr;
    return MP_OK;
}

int mp_deallocate(
    unsigned long long address,
    int *out_merged_prev,
    int *out_merged_next,
    size_t *out_freed_size,
    size_t *out_merged_size
)
{
    if (!mp_is_initialized())
        return MP_ERR_NOT_INIT;

    return deallocate_internal(
        g_allocator,
        (void *)(uintptr_t)address,
        out_merged_prev,
        out_merged_next,
        out_freed_size,
        out_merged_size
    );
}

size_t mp_get_alignment(void) { return get_alignment(); }
size_t mp_get_header_size(void) { return get_header_size(); }
size_t mp_get_min_pool_size(void) { return get_min_pool_size(); }
size_t mp_get_total_size(void) { return mp_is_initialized() ? g_allocator->totalSize : 0; }
unsigned long long mp_get_pool_address(void)
{
    return mp_is_initialized() ? (unsigned long long)(uintptr_t)g_allocator->pool : 0ULL;
}

size_t mp_get_free_count(void) { return getFreeBlocks(g_allocator); }
size_t mp_get_allocated_count(void) { return getAllocatedBlocks(g_allocator); }

size_t mp_get_total_free_memory(void)
{
    size_t total = 0;
    Block *cur;
    if (!mp_is_initialized()) return 0;
    cur = g_allocator->freeList;
    while (cur != NULL)
    {
        total += cur->size;
        cur = cur->next;
    }
    return total;
}

size_t mp_get_total_allocated_memory(void)
{
    size_t hdr = get_header_size();
    size_t total = 0;
    char *cursor;
    char *poolEnd;

    if (!mp_is_initialized()) return 0;
    cursor = (char *)g_allocator->pool;
    poolEnd = cursor + g_allocator->totalSize;

    while (cursor + hdr <= poolEnd)
    {
        Block *cur = (Block *)cursor;
        if (cur->size < hdr || cur->size > (size_t)(poolEnd - cursor)) break;
        if (!cur->isFree) total += cur->size;
        cursor += cur->size;
    }
    return total;
}

size_t mp_get_total_usable_free_memory(void)
{
    size_t hdr = get_header_size();
    size_t total = 0;
    Block *cur;
    if (!mp_is_initialized()) return 0;
    cur = g_allocator->freeList;
    while (cur != NULL)
    {
        if (cur->size > hdr) total += (cur->size - hdr);
        cur = cur->next;
    }
    return total;
}

size_t mp_get_total_requested_memory(void)
{
    size_t hdr = get_header_size();
    size_t total = 0;
    char *cursor;
    char *poolEnd;

    if (!mp_is_initialized()) return 0;
    cursor = (char *)g_allocator->pool;
    poolEnd = cursor + g_allocator->totalSize;

    while (cursor + hdr <= poolEnd)
    {
        Block *cur = (Block *)cursor;
        if (cur->size < hdr || cur->size > (size_t)(poolEnd - cursor)) break;
        if (!cur->isFree) total += cur->requestedSize;
        cursor += cur->size;
    }
    return total;
}

size_t mp_get_total_aligned_payload_memory(void)
{
    size_t hdr = get_header_size();
    size_t alignment = get_alignment();
    size_t total = 0;
    char *cursor;
    char *poolEnd;

    if (!mp_is_initialized()) return 0;
    cursor = (char *)g_allocator->pool;
    poolEnd = cursor + g_allocator->totalSize;

    while (cursor + hdr <= poolEnd)
    {
        Block *cur = (Block *)cursor;
        if (cur->size < hdr || cur->size > (size_t)(poolEnd - cursor)) break;
        if (!cur->isFree) total += align_up(cur->requestedSize, alignment);
        cursor += cur->size;
    }
    return total;
}

size_t mp_get_largest_free_payload(void)
{
    size_t hdr = get_header_size();
    size_t best = 0;
    Block *cur;
    if (!mp_is_initialized()) return 0;
    cur = g_allocator->freeList;
    while (cur != NULL)
    {
        if (cur->size > hdr && (cur->size - hdr) > best)
            best = cur->size - hdr;
        cur = cur->next;
    }
    return best;
}

int mp_get_memory_regions(MPRegionInfo *out, int max_count)
{
    size_t hdr = get_header_size();
    char *poolStart;
    char *poolEnd;
    char *cursor;
    int count = 0;

    if (!mp_is_initialized() || out == NULL || max_count <= 0)
        return 0;

    poolStart = (char *)g_allocator->pool;
    poolEnd = poolStart + g_allocator->totalSize;
    cursor = poolStart;

    while (cursor + hdr <= poolEnd && count < max_count)
    {
        Block *cur = (Block *)cursor;
        MPRegionInfo *info;

        if (cur->size < hdr || cur->size > (size_t)(poolEnd - cursor))
            break;

        info = &out[count];
        info->header_address = (unsigned long long)(uintptr_t)cursor;
        info->address = (unsigned long long)(uintptr_t)(cursor + hdr);
        info->offset = (size_t)(cursor - poolStart);
        info->payload_offset = info->offset + hdr;
        info->total_size = cur->size;
        info->header_size = hdr;
        info->payload_size = cur->size - hdr;
        info->requested_size = cur->isFree ? 0 : cur->requestedSize;
        info->is_free = cur->isFree ? 1 : 0;
        info->next_free_addr = (cur->isFree && cur->next != NULL)
            ? (unsigned long long)(uintptr_t)((char *)cur->next + hdr)
            : 0ULL;
        info->aligned_payload_size = cur->isFree
            ? 0
            : align_up(cur->requestedSize, get_alignment());

        count++;
        cursor += cur->size;
    }
    return count;
}

int mp_get_free_list(MPFreeNodeInfo *out, int max_count)
{
    size_t hdr = get_header_size();
    char *poolStart;
    Block *cur;
    int count = 0;

    if (!mp_is_initialized() || out == NULL || max_count <= 0)
        return 0;

    poolStart = (char *)g_allocator->pool;
    cur = g_allocator->freeList;

    while (cur != NULL && count < max_count)
    {
        MPFreeNodeInfo *info = &out[count];
        info->header_address = (unsigned long long)(uintptr_t)cur;
        info->address = (unsigned long long)(uintptr_t)((char *)cur + hdr);
        info->offset = (size_t)((char *)cur - poolStart);
        info->payload_offset = info->offset + hdr;
        info->total_size = cur->size;
        info->payload_size = cur->size - hdr;
        info->next_address = (cur->next != NULL)
            ? (unsigned long long)(uintptr_t)((char *)cur->next + hdr)
            : 0ULL;

        count++;
        cur = cur->next;
    }
    return count;
}
