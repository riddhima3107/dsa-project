# Presentation guide

Suggested length: 8–12 minutes.

## 1. Open the folder (30 s)

Show `MemPool/` in Cursor. Point at:

- `allocator.c` — original console program (also copied to `original/original_allocator.c`)
- `backend/` — Flask + C adapter
- `frontend/` — dashboard
- `docs/` — this explanation

## 2. Original C (2 min)

Open `allocator.c`. Walk:

1. `Block` struct
2. `initializePool` — pool + Free List from N-1 to 0
3. `allocateBlock` — pop free, push allocated
4. `deallocateBlock` — search allocated, move to free
5. `destroyPool`
6. `main` menu

If asked to run the console app:

```bat
gcc allocator.c -o allocator.exe
allocator.exe
```

## 3. Adapter honesty (30 s)

Open `backend/allocator.c`. Say clearly:

> The website talks to this adapter through Flask. It uses the same lists and the same allocate/deallocate steps. It is not the original `main()`.

## 4. Architecture slide (1 min)

Use the diagram in `docs/architecture.md`. Keywords: ctypes, REST, no JS fake allocator.

## 5. Live dashboard (4 min)

```bat
python backend/app.py
```

Second terminal:

```bat
cd frontend
npm install
npm run dev
```

Demo sequence:

1. Show all-green pool, Free List `0→1→…→9`.
2. Allocate three times. Allocated List becomes `2→1→0`. Block 0,1,2 turn violet.
3. Click B1, inspect address and list name.
4. Deallocate B1. Node moves to Free List head.
5. Allocate until full, then one more — error in history.
6. Deallocate the same ID twice — double-free error.
7. Reset with a different block count.

## 6. Complexity (1 min)

Allocate O(1), deallocate O(n), space O(n).

## 7. Tests (30 s)

```bat
cd backend
pip install -r requirements.txt
python -m pytest tests -q
```

## 8. Close

Re-state: original C unchanged, dashboard driven by a C library, lists are real.

## Flowcharts (speak while drawing / showing)

### Allocate

```
Start → Free List empty? --yes→ Fail
                 \--no→ temp = head(free)
                         free = temp.next
                         temp.next = allocated
                         allocated = temp
                         Success
```

### Deallocate

```
Start → id in range? --no→ Invalid ID
          \--yes→ search allocated
                   found? --no→ Already free
                          \--yes→ unlink
                                  push onto free head
                                  Success
```
