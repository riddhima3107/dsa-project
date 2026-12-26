"""
Flask REST API for MemPool — Variable-Sized First-Fit Memory Allocator.

Loads the compiled C adapter library (backend/allocator_ff_stats.dll on Windows,
backend/allocator.so on Linux) via Python ctypes.

All real allocation, First-Fit search, block splitting, address-ordered
free-list insertion, bidirectional coalescing, and address validation
execute inside C. Python only maintains:
  - A thread-safe allocation_id <-> C address map for safe browser requests
  - An operation history log (including real C split/merge events)
  - Input validation, CORS, and JSON serialization
"""

from __future__ import annotations

import atexit
import os
import subprocess
import sys
import threading
import time
from ctypes import CDLL, POINTER, Structure, c_char_p, c_int, c_size_t, c_ulonglong
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
FRONTEND_DIST = Path(
    os.environ.get("FRONTEND_DIST", PROJECT_ROOT / "frontend" / "dist")
)
LIB_NAME = "allocator_ff_stats.dll" if sys.platform == "win32" else "allocator.so"
LIB_PATH = BACKEND_DIR / LIB_NAME

MP_OK = 0
MP_DEFAULT_POOL_SIZE = 256
MP_MAX_POOL_SIZE = 65536
MP_MAX_REGIONS = 1024
MAX_HISTORY = 80


class MPRegionInfo(Structure):
    _fields_ = [
        ("address", c_ulonglong),
        ("header_address", c_ulonglong),
        ("offset", c_size_t),
        ("payload_offset", c_size_t),
        ("total_size", c_size_t),
        ("header_size", c_size_t),
        ("payload_size", c_size_t),
        ("requested_size", c_size_t),
        ("is_free", c_int),
        ("next_free_addr", c_ulonglong),
        ("aligned_payload_size", c_size_t),
    ]


class MPFreeNodeInfo(Structure):
    _fields_ = [
        ("address", c_ulonglong),
        ("header_address", c_ulonglong),
        ("offset", c_size_t),
        ("payload_offset", c_size_t),
        ("total_size", c_size_t),
        ("payload_size", c_size_t),
        ("next_address", c_ulonglong),
    ]


lock = threading.Lock()
lib: CDLL | None = None

# Safe dashboard handle mapping: allocation_id -> actual C payload address (int)
next_alloc_id = 1
id_to_addr: dict[int, int] = {}
addr_to_id: dict[int, int] = {}
history: list[dict] = []
next_event_id = 1


def _now_label() -> str:
    return time.strftime("%H:%M:%S")


def _record_event(
    operation: str,
    success: bool,
    *,
    allocation_id: int | None = None,
    requested_size: int | None = None,
    actual_size: int | None = None,
    offset: int | None = None,
    address: str | None = None,
    split: bool = False,
    remainder_size: int | None = None,
    merged_prev: bool = False,
    merged_next: bool = False,
    merged_size: int | None = None,
    message: str | None = None,
    error: str | None = None,
) -> dict:
    global next_event_id
    entry = {
        "id": next_event_id,
        "time": _now_label(),
        "operation": operation,
        "success": success,
        "allocation_id": allocation_id,
        "requested_size": requested_size,
        "actual_size": actual_size,
        "offset": offset,
        "address": address,
        "split": split,
        "remainder_size": remainder_size,
        "merged_prev": merged_prev,
        "merged_next": merged_next,
        "merged_size": merged_size,
        "message": message,
        "error": error,
    }
    next_event_id += 1
    history.insert(0, entry)
    if len(history) > MAX_HISTORY:
        del history[MAX_HISTORY:]
    return entry


def _gcc_machine(gcc: str) -> str:
    try:
        result = subprocess.run(
            [gcc, "-dumpmachine"], capture_output=True, text=True, check=False
        )
        return (result.stdout or "").strip()
    except OSError:
        return ""


def find_gcc() -> str:
    python_64 = sys.maxsize > 2**32
    env_cc = os.environ.get("MEMPOOL_CC") or os.environ.get("CC")
    candidates = []
    if env_cc:
        candidates.append(env_cc)
    local = (
        Path(os.environ.get("LOCALAPPDATA", ""))
        / "MemPoolTools"
        / "w64devkit"
        / "bin"
        / "gcc.exe"
    )
    if local.exists():
        candidates.append(str(local))
    candidates.append("gcc")

    tried = []
    for gcc in candidates:
        machine = _gcc_machine(gcc)
        tried.append(f"{gcc} ({machine or 'unavailable'})")
        if not machine:
            continue
        is_64 = "x86_64" in machine or "amd64" in machine
        is_32 = machine.startswith("mingw32") or "i686" in machine or "i386" in machine
        if python_64 and is_32:
            continue
        if (not python_64) and is_64:
            continue
        return gcc
    raise RuntimeError(
        "No matching gcc for this Python architecture. "
        "Install a 64-bit MinGW-w64 toolchain (w64devkit / WinLibs) and set MEMPOOL_CC. "
        f"Tried: {', '.join(tried)}"
    )


def compile_library() -> None:
    source = BACKEND_DIR / "allocator.c"
    gcc = find_gcc()
    cmd = [gcc, "-std=c11", "-shared", "-O2", "-o", str(LIB_PATH), str(source)]
    if sys.platform != "win32":
        cmd = [
            gcc,
            "-std=c11",
            "-shared",
            "-fPIC",
            "-O2",
            "-o",
            str(LIB_PATH),
            str(source),
        ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(
            "Failed to compile C allocator.\n"
            f"Command: {' '.join(cmd)}\n"
            f"stdout: {result.stdout}\n"
            f"stderr: {result.stderr}"
        )


def _bind_signatures(loaded: CDLL) -> None:
    loaded.mp_init.argtypes = [c_size_t]
    loaded.mp_init.restype = c_int

    loaded.mp_reset.argtypes = [c_size_t]
    loaded.mp_reset.restype = c_int

    loaded.mp_destroy.argtypes = []
    loaded.mp_destroy.restype = None

    loaded.mp_is_initialized.argtypes = []
    loaded.mp_is_initialized.restype = c_int

    loaded.mp_allocate.argtypes = [
        c_size_t,
        POINTER(c_ulonglong),
        POINTER(c_int),
        POINTER(c_size_t),
        POINTER(c_size_t),
    ]
    loaded.mp_allocate.restype = c_int

    loaded.mp_deallocate.argtypes = [
        c_ulonglong,
        POINTER(c_int),
        POINTER(c_int),
        POINTER(c_size_t),
        POINTER(c_size_t),
    ]
    loaded.mp_deallocate.restype = c_int

    loaded.mp_get_alignment.argtypes = []
    loaded.mp_get_alignment.restype = c_size_t

    loaded.mp_get_header_size.argtypes = []
    loaded.mp_get_header_size.restype = c_size_t

    loaded.mp_get_min_pool_size.argtypes = []
    loaded.mp_get_min_pool_size.restype = c_size_t

    loaded.mp_get_total_size.argtypes = []
    loaded.mp_get_total_size.restype = c_size_t

    loaded.mp_get_pool_address.argtypes = []
    loaded.mp_get_pool_address.restype = c_ulonglong

    loaded.mp_get_free_count.argtypes = []
    loaded.mp_get_free_count.restype = c_size_t

    loaded.mp_get_allocated_count.argtypes = []
    loaded.mp_get_allocated_count.restype = c_size_t

    loaded.mp_get_total_free_memory.argtypes = []
    loaded.mp_get_total_free_memory.restype = c_size_t

    loaded.mp_get_total_allocated_memory.argtypes = []
    loaded.mp_get_total_allocated_memory.restype = c_size_t

    loaded.mp_get_total_usable_free_memory.argtypes = []
    loaded.mp_get_total_usable_free_memory.restype = c_size_t

    loaded.mp_get_total_requested_memory.argtypes = []
    loaded.mp_get_total_requested_memory.restype = c_size_t

    loaded.mp_get_total_aligned_payload_memory.argtypes = []
    loaded.mp_get_total_aligned_payload_memory.restype = c_size_t

    loaded.mp_get_largest_free_payload.argtypes = []
    loaded.mp_get_largest_free_payload.restype = c_size_t

    loaded.mp_get_memory_regions.argtypes = [POINTER(MPRegionInfo), c_int]
    loaded.mp_get_memory_regions.restype = c_int

    loaded.mp_get_free_list.argtypes = [POINTER(MPFreeNodeInfo), c_int]
    loaded.mp_get_free_list.restype = c_int

    loaded.mp_strerror.argtypes = [c_int]
    loaded.mp_strerror.restype = c_char_p


def load_library() -> CDLL:
    if not LIB_PATH.exists():
        compile_library()
    try:
        loaded = CDLL(str(LIB_PATH))
        _bind_signatures(loaded)
        return loaded
    except (OSError, AttributeError):
        # Rebuild if binary is incompatible or still exports the old fixed-size API
        compile_library()
        try:
            loaded = CDLL(str(LIB_PATH))
            _bind_signatures(loaded)
            return loaded
        except (OSError, AttributeError) as retry_exc:
            raise RuntimeError(
                "Could not load the variable-sized C allocator library. "
                "Ensure Python and gcc share the same architecture (64-bit MinGW-w64)."
            ) from retry_exc


def err_message(code: int) -> str:
    raw = lib.mp_strerror(code)
    if raw is None:
        return "Unknown error"
    if isinstance(raw, bytes):
        return raw.decode("utf-8", errors="replace")
    return str(raw)


def _clear_tracking(keep_history: bool = False) -> None:
    global next_alloc_id, next_event_id
    id_to_addr.clear()
    addr_to_id.clear()
    next_alloc_id = 1
    if not keep_history:
        history.clear()
        next_event_id = 1


def snapshot() -> dict:
    if lib is None or not lib.mp_is_initialized():
        raise RuntimeError("C allocator is not initialized")

    total_size = int(lib.mp_get_total_size())
    header_size = int(lib.mp_get_header_size())
    alignment = int(lib.mp_get_alignment())
    min_pool_size = int(lib.mp_get_min_pool_size())
    pool_addr = int(lib.mp_get_pool_address())

    free_count = int(lib.mp_get_free_count())
    allocated_count = int(lib.mp_get_allocated_count())
    total_free_mem = int(lib.mp_get_total_free_memory())
    total_alloc_mem = int(lib.mp_get_total_allocated_memory())
    total_usable_free = int(lib.mp_get_total_usable_free_memory())
    total_requested = int(lib.mp_get_total_requested_memory())
    total_aligned_payload = int(lib.mp_get_total_aligned_payload_memory())
    largest_free_payload = int(lib.mp_get_largest_free_payload())
    if total_size <= 0 or header_size <= 0 or alignment <= 0 or pool_addr == 0:
        raise RuntimeError("C allocator returned invalid initialized-pool metadata")
    if free_count + allocated_count > MP_MAX_REGIONS:
        raise RuntimeError(
            "C allocator region count exceeds the snapshot capacity; refusing to return partial state"
        )

    total_header_overhead = allocated_count * header_size
    total_alignment_padding = total_aligned_payload - total_requested
    total_allocator_slack = (
        total_alloc_mem - total_header_overhead - total_aligned_payload
    )

    if total_alignment_padding < 0 or total_allocator_slack < 0:
        raise RuntimeError("C allocator returned inconsistent allocation accounting")
    if total_size != total_alloc_mem + total_free_mem:
        raise RuntimeError("C allocator pool accounting invariant was violated")

    reg_buf = (MPRegionInfo * MP_MAX_REGIONS)()
    reg_count = int(lib.mp_get_memory_regions(reg_buf, MP_MAX_REGIONS))
    if reg_count < 0 or reg_count > MP_MAX_REGIONS:
        raise RuntimeError("C allocator returned an invalid memory-region count")
    if reg_count != free_count + allocated_count:
        raise RuntimeError(
            "C allocator memory-region snapshot is incomplete or inconsistent"
        )

    regions = []
    allocated_regions = []
    for idx in range(reg_count):
        r = reg_buf[idx]
        addr_int = int(r.address)
        is_free = bool(r.is_free)
        alloc_id = None if is_free else addr_to_id.get(addr_int)
        requested_size = int(r.requested_size)
        aligned_payload_size = int(r.aligned_payload_size)
        alignment_padding = aligned_payload_size - requested_size
        allocator_slack = (
            int(r.total_size) - int(r.header_size) - aligned_payload_size
            if not is_free
            else 0
        )
        if alignment_padding < 0 or allocator_slack < 0:
            raise RuntimeError("C allocator returned an inconsistent memory region")
        item = {
            "index": idx,
            "status": "free" if is_free else "allocated",
            "is_free": is_free,
            "allocation_id": alloc_id,
            "address": hex(addr_int) if addr_int else None,
            "header_address": hex(int(r.header_address)) if r.header_address else None,
            "offset": int(r.offset),
            "payload_offset": int(r.payload_offset),
            "size": int(r.total_size),
            "total_size": int(r.total_size),
            "header_size": int(r.header_size),
            "payload_size": int(r.payload_size),
            "requested_size": requested_size,
            "aligned_payload_size": aligned_payload_size,
            "alignment_padding": alignment_padding,
            "allocator_slack": allocator_slack,
            "internal_padding": 0 if is_free else int(r.payload_size) - requested_size,
            "next_free_address": hex(int(r.next_free_addr)) if r.next_free_addr else None,
        }
        regions.append(item)
        if not is_free:
            allocated_regions.append(item)

    free_regions = [region for region in regions if region["is_free"]]

    free_buf = (MPFreeNodeInfo * MP_MAX_REGIONS)()
    free_node_count = int(lib.mp_get_free_list(free_buf, MP_MAX_REGIONS))
    if free_node_count < 0 or free_node_count > MP_MAX_REGIONS:
        raise RuntimeError("C allocator returned an invalid free-list count")
    if free_node_count != free_count:
        raise RuntimeError(
            "C allocator free-list snapshot is incomplete or inconsistent"
        )
    addr_to_free_idx = {int(free_buf[i].address): i for i in range(free_node_count)}

    free_list = []
    for i in range(free_node_count):
        n = free_buf[i]
        next_int = int(n.next_address)
        free_list.append(
            {
                "node_index": i,
                "address": hex(int(n.address)) if n.address else None,
                "header_address": hex(int(n.header_address)) if n.header_address else None,
                "offset": int(n.offset),
                "payload_offset": int(n.payload_offset),
                "size": int(n.total_size),
                "total_size": int(n.total_size),
                "payload_size": int(n.payload_size),
                "next_address": hex(next_int) if next_int else None,
                "next_node_index": addr_to_free_idx.get(next_int) if next_int else None,
            }
        )

    if len(allocated_regions) != allocated_count or len(free_regions) != free_count:
        raise RuntimeError("C allocator region statuses do not match its block counts")
    region_physical = sum(region["total_size"] for region in regions)
    allocated_physical = sum(
        region["total_size"] for region in allocated_regions
    )
    free_physical = sum(region["total_size"] for region in free_regions)
    if (
        region_physical != total_size
        or allocated_physical != total_alloc_mem
        or free_physical != total_free_mem
        or sum(region["requested_size"] for region in allocated_regions)
        != total_requested
        or sum(region["aligned_payload_size"] for region in allocated_regions)
        != total_aligned_payload
    ):
        raise RuntimeError("C allocator region details do not match its statistics")

    physical_utilization = (
        round((total_alloc_mem * 100.0) / total_size, 2) if total_size else 0.0
    )
    payload_utilization = (
        (total_requested * 100.0) / total_size if total_size else 0.0
    )
    operation_history = list(history)

    return {
        "initialized": True,
        "engine": "c-first-fit-adapter",
        "strategy": "First Fit",
        "accounting_note": (
            "Physical occupancy includes allocated headers and aligned payload. "
            "Any unsplittable remainder is reported separately as allocator slack. "
            "total_pool_size == physical_occupied_memory + total_free_memory."
        ),
        "total_pool_size": total_size,
        "total_allocated_memory": total_alloc_mem,
        "physical_occupied_memory": total_alloc_mem,
        "total_free_memory": total_free_mem,
        "total_usable_free_memory": total_usable_free,
        "total_requested_memory": total_requested,
        "total_aligned_payload_memory": total_aligned_payload,
        "total_header_overhead": total_header_overhead,
        "total_alignment_padding": total_alignment_padding,
        "total_allocator_slack_memory": total_allocator_slack,
        "largest_free_payload": largest_free_payload,
        "header_size": header_size,
        "alignment": alignment,
        "min_pool_size": min_pool_size,
        "free_blocks": free_count,
        "allocated_blocks": allocated_count,
        "utilization": physical_utilization,
        "physical_utilization": physical_utilization,
        "payload_utilization": payload_utilization,
        "pool_address": hex(pool_addr) if pool_addr else None,
        "regions": regions,
        "free_list": free_list,
        "allocated_regions": allocated_regions,
        "history": operation_history,
        "total_pool": total_size,
        "free_memory": total_free_mem,
        "allocated_memory": total_alloc_mem,
        "requested_payload": total_requested,
        "header_overhead": total_header_overhead,
        "alignment_overhead": total_alignment_padding,
        "physical_occupied": total_alloc_mem,
        "free_regions": free_regions,
        "memory_regions": regions,
        "allocation_history": operation_history,
    }


def _safe_snapshot() -> dict | None:
    try:
        if lib is not None and lib.mp_is_initialized():
            return snapshot()
    except RuntimeError:
        return None
    return None


def _configured_cors_origins() -> list[str]:
    raw_cors = (os.environ.get("CORS_ORIGINS") or "").strip()
    if not raw_cors:
        return ["http://127.0.0.1:5173", "http://localhost:5173"]

    origins = [
        item.strip().rstrip("/")
        for item in raw_cors.split(",")
        if item.strip().rstrip("/")
    ]
    if not origins:
        return ["http://127.0.0.1:5173", "http://localhost:5173"]
    if "*" in origins:
        raise ValueError(
            "CORS_ORIGINS must contain explicit origins; wildcard CORS is not supported"
        )
    return origins


def _parse_strict_int(value, field_name: str) -> int:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be an integer")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            raise ValueError(f"{field_name} must be an integer")
        try:
            return int(stripped, 10)
        except ValueError as exc:
            raise ValueError(f"{field_name} must be an integer") from exc
    raise ValueError(f"{field_name} must be an integer")


def _cleanup_pool() -> None:
    global lib
    if lib is None:
        return
    try:
        with lock:
            if lib.mp_is_initialized():
                lib.mp_destroy()
            _clear_tracking()
    except Exception:
        pass


def create_app() -> Flask:
    global lib
    cors_origins = _configured_cors_origins()
    lib = load_library()
    with lock:
        _clear_tracking()
        code = lib.mp_init(MP_DEFAULT_POOL_SIZE)
        if code != MP_OK:
            raise RuntimeError(err_message(code))
        _record_event(
            "init",
            True,
            actual_size=int(lib.mp_get_total_size()),
            offset=0,
            message=f"Initialized {int(lib.mp_get_total_size())}-byte memory pool",
        )
    atexit.register(_cleanup_pool)

    app = Flask(__name__)
    CORS(app, origins=cors_origins)

    @app.get("/api/health")
    def health():
        with lock:
            ready = bool(lib.mp_is_initialized())
            header_size = int(lib.mp_get_header_size()) if ready else 0
            alignment = int(lib.mp_get_alignment()) if ready else 0
            pool_size = int(lib.mp_get_total_size()) if ready else 0
        return jsonify(
            {
                "status": "ok" if ready else "degraded",
                "backend": "flask+ctypes",
                "allocator": "c-first-fit-adapter",
                "strategy": "First Fit",
                "library": LIB_NAME,
                "header_size": header_size,
                "alignment": alignment,
                "pool_size": pool_size,
                "ready": ready,
            }
        )

    @app.get("/api/state")
    def state():
        with lock:
            if not lib.mp_is_initialized():
                return (
                    jsonify(
                        {
                            "success": False,
                            "error": "Allocator is not initialized",
                            "state": None,
                        }
                    ),
                    503,
                )
            return jsonify({"success": True, "state": snapshot()})

    @app.post("/api/allocate")
    def allocate_route():
        global next_alloc_id
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or "size" not in payload:
            with lock:
                state_now = _safe_snapshot()
            return (
                jsonify(
                    {
                        "success": False,
                        "operation": "allocate",
                        "error": "Request body must include size (positive integer bytes)",
                        "state": state_now,
                    }
                ),
                400,
            )

        try:
            req_size = _parse_strict_int(payload.get("size"), "size")
        except ValueError as exc:
            with lock:
                state_now = _safe_snapshot()
            return (
                jsonify(
                    {
                        "success": False,
                        "operation": "allocate",
                        "error": str(exc),
                        "state": state_now,
                    }
                ),
                400,
            )

        if req_size <= 0:
            with lock:
                _record_event(
                    "allocate",
                    False,
                    requested_size=req_size,
                    error="Allocation size must be greater than 0",
                )
                state_now = _safe_snapshot()
            return (
                jsonify(
                    {
                        "success": False,
                        "operation": "allocate",
                        "requested_size": req_size,
                        "error": "Allocation size must be greater than 0",
                        "state": state_now,
                    }
                ),
                400,
            )

        out_addr = c_ulonglong(0)
        did_split = c_int(0)
        block_size = c_size_t(0)
        remainder = c_size_t(0)

        with lock:
            code = lib.mp_allocate(
                req_size, out_addr, did_split, block_size, remainder
            )
            if code != MP_OK:
                msg = err_message(code)
                _record_event(
                    "allocate",
                    False,
                    requested_size=req_size,
                    error=msg,
                )
                return (
                    jsonify(
                        {
                            "success": False,
                            "operation": "allocate",
                            "requested_size": req_size,
                            "error": msg,
                            "code": code,
                            "state": _safe_snapshot(),
                        }
                    ),
                    400,
                )

            addr_int = int(out_addr.value)
            pool_base = int(lib.mp_get_pool_address())
            hdr = int(lib.mp_get_header_size())
            alloc_id = next_alloc_id
            next_alloc_id += 1
            id_to_addr[alloc_id] = addr_int
            addr_to_id[addr_int] = alloc_id
            offset = (addr_int - pool_base - hdr) if pool_base else 0
            split_bool = bool(did_split.value)
            rem_int = int(remainder.value) if split_bool else 0
            actual_int = int(block_size.value)

            detail = f"Allocated {req_size} B (block {actual_int} B) as #{alloc_id}"
            if split_bool:
                detail += f" · split free tail {rem_int} B"

            _record_event(
                "allocate",
                True,
                allocation_id=alloc_id,
                requested_size=req_size,
                actual_size=actual_int,
                offset=offset,
                address=hex(addr_int),
                split=split_bool,
                remainder_size=rem_int if split_bool else None,
                message=detail,
            )

            return jsonify(
                {
                    "success": True,
                    "operation": "allocate",
                    "allocation_id": alloc_id,
                    "requested_size": req_size,
                    "actual_size": actual_int,
                    "offset": offset,
                    "address": hex(addr_int),
                    "split": split_bool,
                    "remainder_size": rem_int,
                    "message": detail,
                    "state": snapshot(),
                }
            )

    @app.post("/api/deallocate")
    def deallocate_route():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or "allocation_id" not in payload:
            with lock:
                state_now = _safe_snapshot()
            return (
                jsonify(
                    {
                        "success": False,
                        "operation": "deallocate",
                        "error": "Request body must include allocation_id",
                        "state": state_now,
                    }
                ),
                400,
            )

        try:
            alloc_id = _parse_strict_int(payload.get("allocation_id"), "allocation_id")
        except ValueError as exc:
            with lock:
                state_now = _safe_snapshot()
            return (
                jsonify(
                    {
                        "success": False,
                        "operation": "deallocate",
                        "error": str(exc),
                        "state": state_now,
                    }
                ),
                400,
            )

        with lock:
            if alloc_id not in id_to_addr:
                err = f"Invalid allocation ID #{alloc_id} (unknown or already deallocated)"
                _record_event(
                    "deallocate",
                    False,
                    allocation_id=alloc_id,
                    error=err,
                )
                return (
                    jsonify(
                        {
                            "success": False,
                            "operation": "deallocate",
                            "allocation_id": alloc_id,
                            "error": err,
                            "state": _safe_snapshot(),
                        }
                    ),
                    400,
                )

            addr_int = id_to_addr[alloc_id]
            pool_base = int(lib.mp_get_pool_address())
            hdr = int(lib.mp_get_header_size())
            offset = (addr_int - pool_base - hdr) if pool_base else 0

            merged_prev = c_int(0)
            merged_next = c_int(0)
            freed_size = c_size_t(0)
            merged_size = c_size_t(0)

            code = lib.mp_deallocate(
                addr_int, merged_prev, merged_next, freed_size, merged_size
            )
            if code != MP_OK:
                msg = err_message(code)
                _record_event(
                    "deallocate",
                    False,
                    allocation_id=alloc_id,
                    address=hex(addr_int),
                    error=msg,
                )
                return (
                    jsonify(
                        {
                            "success": False,
                            "operation": "deallocate",
                            "allocation_id": alloc_id,
                            "error": msg,
                            "code": code,
                            "state": _safe_snapshot(),
                        }
                    ),
                    400,
                )

            del id_to_addr[alloc_id]
            addr_to_id.pop(addr_int, None)

            mp_bool = bool(merged_prev.value)
            mn_bool = bool(merged_next.value)
            freed_int = int(freed_size.value)
            merged_int = int(merged_size.value)

            merge_parts = []
            if mp_bool:
                merge_parts.append("previous")
            if mn_bool:
                merge_parts.append("next")

            detail = f"Freed #{alloc_id} ({freed_int} B)"
            if merge_parts:
                detail += f" · merged with {' & '.join(merge_parts)} → {merged_int} B"

            _record_event(
                "deallocate",
                True,
                allocation_id=alloc_id,
                actual_size=freed_int,
                offset=offset,
                address=hex(addr_int),
                merged_prev=mp_bool,
                merged_next=mn_bool,
                merged_size=merged_int if merge_parts else None,
                message=detail,
            )

            return jsonify(
                {
                    "success": True,
                    "operation": "deallocate",
                    "allocation_id": alloc_id,
                    "freed_size": freed_int,
                    "offset": offset,
                    "address": hex(addr_int),
                    "merged_prev": mp_bool,
                    "merged_next": mn_bool,
                    "merged_size": merged_int,
                    "message": detail,
                    "state": snapshot(),
                }
            )

    @app.post("/api/reset")
    def reset_route():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            payload = {}

        with lock:
            min_size = int(lib.mp_get_min_pool_size())
            current_size = int(lib.mp_get_total_size()) or MP_DEFAULT_POOL_SIZE

        if "pool_size" in payload:
            try:
                target_size = _parse_strict_int(payload.get("pool_size"), "pool_size")
            except ValueError as exc:
                with lock:
                    state_now = _safe_snapshot()
                return (
                    jsonify(
                        {
                            "success": False,
                            "operation": "reset",
                            "error": str(exc),
                            "state": state_now,
                        }
                    ),
                    400,
                )
        else:
            target_size = current_size

        if target_size < min_size or target_size > MP_MAX_POOL_SIZE:
            with lock:
                state_now = _safe_snapshot()
            return (
                jsonify(
                    {
                        "success": False,
                        "operation": "reset",
                        "error": (
                            f"pool_size must be between {min_size} and {MP_MAX_POOL_SIZE} bytes"
                        ),
                        "state": state_now,
                    }
                ),
                400,
            )

        with lock:
            code = lib.mp_reset(target_size)
            if code != MP_OK:
                return (
                    jsonify(
                        {
                            "success": False,
                            "operation": "reset",
                            "error": err_message(code),
                            "code": code,
                            "state": _safe_snapshot(),
                        }
                    ),
                    400,
                )

            _clear_tracking()
            actual_pool = int(lib.mp_get_total_size())
            msg = f"Pool reset to {actual_pool} bytes (1 free region)"
            _record_event(
                "reset",
                True,
                actual_size=actual_pool,
                offset=0,
                message=msg,
            )
            return jsonify(
                {
                    "success": True,
                    "operation": "reset",
                    "pool_size": actual_pool,
                    "message": msg,
                    "state": snapshot(),
                }
            )

    @app.get("/")
    def index():
        if FRONTEND_DIST.exists():
            return send_from_directory(FRONTEND_DIST, "index.html")
        return jsonify(
            {
                "service": "MemPool API (Variable-Sized First-Fit Allocator)",
                "health": "/api/health",
                "state": "/api/state",
            }
        )

    @app.get("/<path:path>")
    def static_or_spa(path: str):
        if path.startswith("api/"):
            return jsonify({"error": "Not found"}), 404
        target = FRONTEND_DIST / path
        if FRONTEND_DIST.exists() and target.exists():
            return send_from_directory(FRONTEND_DIST, path)
        if FRONTEND_DIST.exists():
            return send_from_directory(FRONTEND_DIST, "index.html")
        return jsonify({"error": "Not found"}), 404

    return app


app = create_app()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug, threaded=True)
