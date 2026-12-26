
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <stddef.h>

#define POOL_SIZE 256
#define MAX_ALLOCATIONS 100

typedef struct Block {
    size_t size;
    size_t requestedSize;
    int isFree;
    struct Block *next;
} Block;

typedef struct MemoryAllocator {
    void *pool;
    size_t totalSize;
    Block *freeList;
} MemoryAllocator;


// Calculate aligned header size
size_t headerSize() {
    size_t a = _Alignof(max_align_t);
    size_t s = sizeof(Block);

    return ((s + a - 1) / a) * a;
}


// Align requested memory size
size_t alignSize(size_t size) {
    size_t a = _Alignof(max_align_t);

    return ((size + a - 1) / a) * a;
}


// Create memory pool
MemoryAllocator *createAllocator(size_t size) {

    size_t a = _Alignof(max_align_t);
    size -= size % a;

    if (size < headerSize() + a)
        return NULL;

    MemoryAllocator *allocator = malloc(sizeof(MemoryAllocator));

    if (allocator == NULL)
        return NULL;

    allocator->pool = malloc(size);

    if (allocator->pool == NULL) {
        free(allocator);
        return NULL;
    }

    allocator->totalSize = size;

    Block *first = (Block *)allocator->pool;

    first->size = size;
    first->requestedSize = 0;
    first->isFree = 1;
    first->next = NULL;

    allocator->freeList = first;

    return allocator;
}


// Allocate memory using First Fit
void *allocate(MemoryAllocator *allocator, size_t size) {

    if (allocator == NULL || size == 0)
        return NULL;

    size_t required = headerSize() + alignSize(size);

    Block *current = allocator->freeList;
    Block *previous = NULL;

    while (current != NULL) {

        if (current->size >= required) {

            size_t remaining = current->size - required;

            // Split block if enough space remains
            if (remaining >= headerSize() + _Alignof(max_align_t)) {

                Block *newBlock =
                    (Block *)((char *)current + required);

                newBlock->size = remaining;
                newBlock->requestedSize = 0;
                newBlock->isFree = 1;
                newBlock->next = current->next;

                if (previous == NULL)
                    allocator->freeList = newBlock;
                else
                    previous->next = newBlock;

                current->size = required;
            }

            else {

                // Use the entire free block
                if (previous == NULL)
                    allocator->freeList = current->next;
                else
                    previous->next = current->next;
            }

            current->requestedSize = size;
            current->isFree = 0;
            current->next = NULL;

            return (char *)current + headerSize();
        }

        previous = current;
        current = current->next;
    }

    printf("Allocation failed: Not enough memory.\n");
    return NULL;
}


// Insert a free block in address order and merge adjacent blocks
void insertFreeBlock(MemoryAllocator *allocator, Block *block) {

    Block *current = allocator->freeList;
    Block *previous = NULL;

    while (current != NULL &&
           (uintptr_t)current < (uintptr_t)block) {

        previous = current;
        current = current->next;
    }

    block->next = current;

    if (previous == NULL)
        allocator->freeList = block;
    else
        previous->next = block;

    // Merge with next block
    if (block->next != NULL &&
        (char *)block + block->size == (char *)block->next) {

        block->size += block->next->size;
        block->next = block->next->next;
    }

    // Merge with previous block
    if (previous != NULL &&
        (char *)previous + previous->size == (char *)block) {

        previous->size += block->size;
        previous->next = block->next;
    }
}


// Deallocate memory
int deallocate(MemoryAllocator *allocator, void *address) {

    if (allocator == NULL || address == NULL)
        return 0;

    Block *current = (Block *)allocator->pool;
    char *poolEnd = (char *)allocator->pool + allocator->totalSize;

    // Find the exact allocated block
    while ((char *)current + headerSize() <= poolEnd) {

        if (current->size < headerSize() ||
            (char *)current + current->size > poolEnd)
            return 0;

        void *blockAddress = (char *)current + headerSize();

        if (blockAddress == address) {

            if (current->isFree) {
                printf("Error: Block is already free.\n");
                return 0;
            }

            current->isFree = 1;
            current->requestedSize = 0;

            insertFreeBlock(allocator, current);

            printf("Memory deallocated successfully.\n");
            return 1;
        }

        current = (Block *)((char *)current + current->size);
    }

    printf("Error: Invalid memory address.\n");
    return 0;
}


// Count free blocks
size_t getFreeBlocks(MemoryAllocator *allocator) {

    size_t count = 0;
    Block *current = allocator->freeList;

    while (current != NULL) {
        count++;
        current = current->next;
    }

    return count;
}


// Count allocated blocks
size_t getAllocatedBlocks(MemoryAllocator *allocator) {

    size_t count = 0;

    Block *current = (Block *)allocator->pool;
    char *poolEnd = (char *)allocator->pool + allocator->totalSize;

    while ((char *)current + headerSize() <= poolEnd) {

        if (current->size < headerSize() ||
            (char *)current + current->size > poolEnd)
            break;

        if (!current->isFree)
            count++;

        current = (Block *)((char *)current + current->size);
    }

    return count;
}


// Display memory status
void displayMemory(MemoryAllocator *allocator) {

    Block *current = (Block *)allocator->pool;
    char *poolEnd = (char *)allocator->pool + allocator->totalSize;

    printf("\n---------- MEMORY STATUS ----------\n");

    while ((char *)current + headerSize() <= poolEnd) {

        if (current->size < headerSize() ||
            (char *)current + current->size > poolEnd)
            break;

        if (current->isFree) {
            printf("[Free: %zu bytes]\n",
                   current->size - headerSize());
        }
        else {
            printf("[Allocated: %zu bytes]\n",
                   current->requestedSize);
        }

        current = (Block *)((char *)current + current->size);
    }

    printf("-----------------------------------\n");
}


// Destroy memory pool
void destroyAllocator(MemoryAllocator *allocator) {

    if (allocator != NULL) {
        free(allocator->pool);
        free(allocator);
    }
}


// Main function
int main() {

    MemoryAllocator *allocator = createAllocator(POOL_SIZE);

    if (allocator == NULL) {
        printf("Memory pool creation failed.\n");
        return 1;
    }

    void *allocations[MAX_ALLOCATIONS] = {NULL};
    size_t allocationCount = 0;

    int choice;
    size_t size;
    int id;

    printf("Memory pool of %d bytes created successfully.\n",
           POOL_SIZE);

    while (1) {

        printf("\n========== MEMORY ALLOCATOR ==========\n");
        printf("1. Allocate Memory\n");
        printf("2. Deallocate Memory\n");
        printf("3. Display Memory\n");
        printf("4. Get Free Blocks\n");
        printf("5. Get Allocated Blocks\n");
        printf("6. Exit\n");

        printf("Enter your choice: ");

        if (scanf("%d", &choice) != 1) {
            printf("Invalid input.\n");
            break;
        }

        switch (choice) {

            case 1: {
                printf("Enter size to allocate: ");
                if (scanf("%zu", &size) != 1)
                    goto invalid_input;

                if (allocationCount >= MAX_ALLOCATIONS) {
                    printf("Allocation limit reached.\n");
                    break;
                }

                void *address = allocate(allocator, size);

                if (address != NULL) {
                    allocations[allocationCount] = address;

                    printf("Memory allocated successfully.\n");
                    printf("Allocation ID: %zu\n",
                           allocationCount + 1);

                    allocationCount++;
                }

                break;
            }

            case 2: {
                printf("Enter Allocation ID: ");

                if (scanf("%d", &id) != 1)
                    goto invalid_input;

                if (id < 1 || id > (int)allocationCount ||
                    allocations[id - 1] == NULL) {

                    printf("Invalid ID or block already deallocated.\n");
                    break;
                }

                if (deallocate(allocator, allocations[id - 1]))
                    allocations[id - 1] = NULL;

                break;
            }

            case 3:
                displayMemory(allocator);
                break;

            case 4:
                printf("Free Blocks: %zu\n",
                       getFreeBlocks(allocator));
                break;

            case 5:
                printf("Allocated Blocks: %zu\n",
                       getAllocatedBlocks(allocator));
                break;

            case 6:
                destroyAllocator(allocator);
                printf("Memory pool destroyed successfully.\n");
                printf("Exiting program...\n");
                return 0;

            default:
                printf("Invalid choice. Try again.\n");
        }
    }

    destroyAllocator(allocator);
    return 1;

invalid_input:
    printf("Invalid input. Exiting program.\n");
    destroyAllocator(allocator);
    return 1;
}
