#include <stdio.h>
#include <stdlib.h>
#define TOTAL_BLOCKS 10
#define BLOCK_SIZE 64
//memory block
typedef struct Block
{
    int id;
    void *memory;
    struct Block *next;
} Block;

// Memory pool
char *memoryPool = NULL;
Block *freeList = NULL;
Block *allocatedList = NULL;
// Initialize memory pool
void initializePool()
{
    int i;
    memoryPool = malloc(TOTAL_BLOCKS * BLOCK_SIZE);
    if (memoryPool == NULL)
    {
        printf("Memory allocation failed!\n");
        exit(1);
    }
    // Create block descriptors
    for (i = TOTAL_BLOCKS - 1; i >= 0; i--)
    {
        Block *newNode = malloc(sizeof(Block));
        if (newNode == NULL)
        {
            printf("Descriptor allocation failed!\n");
            exit(1);
        }
        newNode->id = i;
        newNode->memory = memoryPool + i * BLOCK_SIZE;
        newNode->next = freeList;
        freeList = newNode;
    }
    printf("\nMemory Pool Initialized Successfully!\n");
}
// Allocate a memory block
void allocateBlock()
{
    Block *temp;
    if (freeList == NULL)
    {
        printf("\nNo Free Blocks Available!\n");
        return;
    }
    // Remove first node from free list
    temp = freeList;
    freeList = freeList->next;
    // Insert into allocated list
    temp->next = allocatedList;
    allocatedList = temp;
    printf("\nBlock Allocated Successfully!\n");
    printf("Block ID: %d\n", temp->id);
}
// Deallocate a memory block
void deallocateBlock()
{
    int id;
    Block *temp, *prev = NULL;
    printf("\nEnter Block ID to deallocate: ");
    if (scanf("%d", &id) != 1)
        return;
    temp = allocatedList;
    // Search for block
    while (temp != NULL && temp->id != id)
    {
        prev = temp;
        temp = temp->next;
    }
    if (temp == NULL)
    {
        printf("\nInvalid ID or Block Already Free!\n");
        return;
    }
    // Remove from allocated list
    if (prev == NULL)
        allocatedList = temp->next;
    else
        prev->next = temp->next;
    // Insert into free list
    temp->next = freeList;
    freeList = temp;
    printf("\nBlock %d Deallocated Successfully!\n", id);
}
// Display free blocks
void displayFreeBlocks()
{
    Block *temp = freeList;
    printf("\nFREE LIST:\n");
    if (temp == NULL)
    {
        printf("Empty\n");
        return;
    }
    while (temp != NULL)
    {
        printf("B%d -> ", temp->id);
        temp = temp->next;
    }
    printf("NULL\n");
}
// Display allocated blocks
void displayAllocatedBlocks()
{
    Block *temp = allocatedList;
    printf("\nALLOCATED LIST:\n");
    if (temp == NULL)
    {
        printf("Empty\n");
        return;
    }
    while (temp != NULL)
    {
        printf("B%d -> ", temp->id);
        temp = temp->next;
    }
    printf("NULL\n");
}
// Display memory pool status
void displayStatus()
{
    int i;
    Block *temp;
    printf("\nMEMORY POOL STATUS:\n");
    for (i = 0; i < TOTAL_BLOCKS; i++)
    {
        temp = allocatedList;
        while (temp != NULL && temp->id != i)
            temp = temp->next;
        if (temp != NULL)
            printf("Block %d : ALLOCATED\n", i);
        else
            printf("Block %d : FREE\n", i);
    }
}
// Display memory statistics
void displayStatistics()
{
    int freeCount = 0, usedCount = 0;
    Block *temp;
    temp = freeList;
    while (temp != NULL)
    {
        freeCount++;
        temp = temp->next;
    }
    temp = allocatedList;
    while (temp != NULL)
    {
        usedCount++;
        temp = temp->next;
    }
    printf("\n------ MEMORY STATISTICS ------\n");
    printf("Total Blocks     : %d\n", TOTAL_BLOCKS);
    printf("Free Blocks      : %d\n", freeCount);
    printf("Allocated Blocks : %d\n", usedCount);
    printf("Total Memory     : %d bytes\n",TOTAL_BLOCKS * BLOCK_SIZE);
    printf("Free Memory      : %d bytes\n",freeCount * BLOCK_SIZE);
    printf("Used Memory      : %d bytes\n",usedCount * BLOCK_SIZE);
    printf("Memory Utilization: %.2f%%\n",(usedCount * 100.0) / TOTAL_BLOCKS);
}
// Release all memory
void destroyPool()
{
    Block *temp;
    while (freeList != NULL)
    {
        temp = freeList;
        freeList = freeList->next;
        free(temp);
    }
    while (allocatedList != NULL)
    {
        temp = allocatedList;
        allocatedList = allocatedList->next;
        free(temp);
    }
    free(memoryPool);
    memoryPool = NULL;
}
// Main function
int main()
{
    int choice;
    initializePool();
    do
    {
        printf("\n===== MEMPOOL MEMORY ALLOCATOR =====\n");
        printf("1. Allocate Memory Block\n");
        printf("2. Deallocate Memory Block\n");
        printf("3. Display Free Blocks\n");
        printf("4. Display Allocated Blocks\n");
        printf("5. Display Memory Pool Status\n");
        printf("6. Display Memory Statistics\n");
        printf("7. Exit\n");
        printf("\nEnter your choice: ");
        if (scanf("%d", &choice) != 1)
            break;
        switch (choice)
        {
            case 1:
                allocateBlock();
                break;
            case 2:
                deallocateBlock();
                break;
            case 3:
                displayFreeBlocks();
                break;
            case 4:
                displayAllocatedBlocks();
                break;
            case 5:
                displayStatus();
                break;
            case 6:
                displayStatistics();
                break;
            case 7:
                printf("\nExiting MemPool...\n");
                break;
            default:
                printf("\nInvalid Choice!\n");
        }
    } while (choice != 7);
    destroyPool();
    return 0;
}
