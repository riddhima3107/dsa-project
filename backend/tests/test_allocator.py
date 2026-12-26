"""
Direct ctypes tests against the variable-sized First-Fit C allocator.

Covers all required functional test cases:
  1. Basic allocation & accounting (20, 30, 10 bytes)
  2. Deallocation of middle allocation
  3. Bidirectional adjacent block merging (coalescing)
  4. First-Fit block splitting
  5. Allocation failure (OOM returns error, state preserved)
  6. Invalid deallocation (random, interior, double free, NULL)
  7. Complete deallocation in arbitrary orders
  8. Alignment on odd-sized allocations (1, 7, 13, 25 bytes)
  9. Reset invalidating old pool and restoring 1 free region
  10. Small/100-byte pool honest header-accounting behavior
"""

from __future__ import annotations

import sys
from ctypes import c_int, c_size_t, c_ulonglong
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app import (  # noqa: E402
    MP_MAX_REGIONS,
    MP_OK,
    MPFreeNodeInfo,
    MPRegionInfo,
    load_library,
)


@pytest.fixture
def alloc_lib():
    lib = load_library()
    assert lib.mp_init(256) == MP_OK
    yield lib
    lib.mp_destroy()


def regions(lib):
    buf = (MPRegionInfo * MP_MAX_REGIONS)()
    n = lib.mp_get_memory_regions(buf, MP_MAX_REGIONS)
    return [buf[i] for i in range(n)]


def free_nodes(lib):
    buf = (MPFreeNodeInfo * MP_MAX_REGIONS)()
    n = lib.mp_get_free_list(buf, MP_MAX_REGIONS)
    return [buf[i] for i in range(n)]


def do_alloc(lib, size: int):
    addr = c_ulonglong(0)
    did_split = c_int(0)
    bsize = c_size_t(0)
    rem = c_size_t(0)
    code = lib.mp_allocate(size, addr, did_split, bsize, rem)
    return code, int(addr.value), bool(did_split.value), int(bsize.value), int(rem.value)


def do_free(lib, addr: int):
    mp = c_int(0)
    mn = c_int(0)
    fs = c_size_t(0)
    ms = c_size_t(0)
    code = lib.mp_deallocate(addr, mp, mn, fs, ms)
    return code, bool(mp.value), bool(mn.value), int(fs.value), int(ms.value)


def assert_invariants(lib):
    total = int(lib.mp_get_total_size())
    alloc_mem = int(lib.mp_get_total_allocated_memory())
    free_mem = int(lib.mp_get_total_free_memory())
    assert total == alloc_mem + free_mem

    regs = regions(lib)
    assert sum(int(r.total_size) for r in regs) == total
    # Offsets must be strictly contiguous with no overlap or gaps
    expected_offset = 0
    for r in regs:
        assert int(r.offset) == expected_offset
        expected_offset += int(r.total_size)
    assert expected_offset == total

    # Free list must be strictly sorted by ascending address and match free count
    nodes = free_nodes(lib)
    assert len(nodes) == int(lib.mp_get_free_count())
    for i in range(len(nodes) - 1):
        assert int(nodes[i].address) < int(nodes[i + 1].address)
        assert int(nodes[i].next_address) == int(nodes[i + 1].address)
        # Adjacent free blocks must ALWAYS be coalesced!
        assert int(nodes[i].offset) + int(nodes[i].total_size) < int(nodes[i + 1].offset)
    if nodes:
        assert int(nodes[-1].next_address) == 0


def test_1_basic_allocation_and_accounting(alloc_lib):
    lib = alloc_lib
    c1, a1, s1, _, _ = do_alloc(lib, 20)
    c2, a2, s2, _, _ = do_alloc(lib, 30)
    c3, a3, s3, _, _ = do_alloc(lib, 10)
    assert (c1, c2, c3) == (MP_OK, MP_OK, MP_OK)
    assert s1 and s2 and s3
    assert len({a1, a2, a3}) == 3
    assert int(lib.mp_get_allocated_count()) == 3
    assert int(lib.mp_get_free_count()) == 1
    assert_invariants(lib)


def test_2_deallocate_middle_allocation(alloc_lib):
    lib = alloc_lib
    _, a1, _, _, _ = do_alloc(lib, 20)
    _, a2, _, b2, _ = do_alloc(lib, 30)
    _, a3, _, _, _ = do_alloc(lib, 10)

    code, mp, mn, freed, _ = do_free(lib, a2)
    assert code == MP_OK
    assert not mp and not mn
    assert freed == b2
    assert int(lib.mp_get_allocated_count()) == 2
    assert int(lib.mp_get_free_count()) == 2

    regs = regions(lib)
    assert [bool(r.is_free) for r in regs] == [False, True, False, True]
    assert int(regs[0].requested_size) == 20
    assert int(regs[2].requested_size) == 10
    assert_invariants(lib)


def test_3_adjacent_block_merging(alloc_lib):
    lib = alloc_lib
    _, a1, _, _, _ = do_alloc(lib, 20)
    _, a2, _, _, _ = do_alloc(lib, 30)
    _, a3, _, _, _ = do_alloc(lib, 10)

    assert do_free(lib, a2)[0] == MP_OK
    # Freeing a1 merges with free a2 (next)
    code1, mp1, mn1, _, _ = do_free(lib, a1)
    assert code1 == MP_OK and not mp1 and mn1
    # Freeing a3 merges with BOTH previous (a1+a2) AND next (tail)
    code3, mp3, mn3, _, merged3 = do_free(lib, a3)
    assert code3 == MP_OK and mp3 and mn3
    assert merged3 == int(lib.mp_get_total_size())
    assert int(lib.mp_get_allocated_count()) == 0
    assert int(lib.mp_get_free_count()) == 1
    assert_invariants(lib)


def test_4_first_fit_splitting_and_reuse(alloc_lib):
    lib = alloc_lib
    _, a1, _, _, _ = do_alloc(lib, 64)
    _, a2, _, _, _ = do_alloc(lib, 32)
    assert do_free(lib, a1)[0] == MP_OK

    # Request smaller size than freed first hole -> must reuse first hole & split!
    code, a3, did_split, _, rem = do_alloc(lib, 16)
    assert code == MP_OK
    assert a3 == a1
    assert did_split is True
    assert rem >= int(lib.mp_get_min_pool_size())
    assert_invariants(lib)


def test_5_allocation_failure_preserves_state(alloc_lib):
    lib = alloc_lib
    _, a1, _, _, _ = do_alloc(lib, 20)
    before_regs = [(int(r.offset), int(r.total_size), bool(r.is_free)) for r in regions(lib)]

    code, addr, _, _, _ = do_alloc(lib, 9999)
    assert code != MP_OK and addr == 0

    after_regs = [(int(r.offset), int(r.total_size), bool(r.is_free)) for r in regions(lib)]
    assert after_regs == before_regs
    assert int(lib.mp_get_allocated_count()) == 1
    assert_invariants(lib)

    # Zero-size allocation also rejected safely
    assert do_alloc(lib, 0)[0] != MP_OK


def test_6_invalid_deallocations(alloc_lib):
    lib = alloc_lib
    _, a1, _, _, _ = do_alloc(lib, 32)

    assert do_free(lib, 0)[0] != MP_OK            # NULL
    assert do_free(lib, 0xDEADBEEF)[0] != MP_OK   # Random address
    assert do_free(lib, a1 + 4)[0] != MP_OK       # Interior address
    assert do_free(lib, a1)[0] == MP_OK           # Valid free
    assert do_free(lib, a1)[0] != MP_OK           # Double free
    assert_invariants(lib)


def test_7_complete_deallocation_various_orders(alloc_lib):
    lib = alloc_lib
    sizes = [12, 24, 16, 8, 32]
    addrs = []
    for s in sizes:
        code, a, _, _, _ = do_alloc(lib, s)
        if code == MP_OK:
            addrs.append(a)
    assert len(addrs) >= 3

    # Free in shuffled order: middle, last, first, remaining
    order = [addrs[len(addrs) // 2], addrs[-1], addrs[0]] + [
        a for i, a in enumerate(addrs) if i not in (0, len(addrs) // 2, len(addrs) - 1)
    ]
    for a in order:
        assert do_free(lib, a)[0] == MP_OK
        assert_invariants(lib)

    assert int(lib.mp_get_allocated_count()) == 0
    assert int(lib.mp_get_free_count()) == 1
    assert int(lib.mp_get_total_free_memory()) == int(lib.mp_get_total_size())


def test_8_alignment_for_odd_sizes(alloc_lib):
    lib = alloc_lib
    assert lib.mp_reset(512) == MP_OK
    alignment = int(lib.mp_get_alignment())
    for odd in (1, 7, 13, 25):
        code, addr, _, _, _ = do_alloc(lib, odd)
        assert code == MP_OK
        assert addr % alignment == 0
    assert_invariants(lib)


def test_9_reset_invalidates_old_pool(alloc_lib):
    lib = alloc_lib
    _, a1, _, _, _ = do_alloc(lib, 20)
    assert lib.mp_reset(512) == MP_OK
    assert int(lib.mp_get_total_size()) == 512
    assert int(lib.mp_get_allocated_count()) == 0
    assert int(lib.mp_get_free_count()) == 1
    # Invalid reset MUST NOT destroy the live 512-byte pool
    assert lib.mp_reset(8) != MP_OK
    assert int(lib.mp_get_total_size()) == 512
    # Old pointer from previous pool is rejected
    assert do_free(lib, a1)[0] != MP_OK
    assert_invariants(lib)


def test_10_small_100_byte_pool_honest_header_accounting():
    lib = load_library()
    assert lib.mp_init(100) == MP_OK
    try:
        alignment = int(lib.mp_get_alignment())
        hdr = int(lib.mp_get_header_size())
        # 100 rounds down to alignment boundary (96 on 16-byte align)
        assert int(lib.mp_get_total_size()) == 100 - (100 % alignment)
        # First 20B allocation fits, further 30B fails honestly due to in-pool header bytes
        c1, a1, _, _, _ = do_alloc(lib, 20)
        assert c1 == MP_OK and a1 % alignment == 0
        assert hdr >= 16
        c2, _, _, _, _ = do_alloc(lib, 30)
        if int(lib.mp_get_total_size()) < 2 * hdr + 20 + 30:
            assert c2 != MP_OK
        assert_invariants(lib)
    finally:
        lib.mp_destroy()
