"""
Flask REST API integration tests for the variable-sized First-Fit C allocator.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

import app as allocator_api  # noqa: E402
from app import create_app  # noqa: E402


@pytest.fixture
def client():
    app = create_app()
    app.config["TESTING"] = True
    with app.test_client() as client:
        client.post("/api/reset", json={"pool_size": 256})
        yield client


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.get_json()
    assert body["status"] == "ok"
    assert body["allocator"] == "c-first-fit-adapter"
    assert body["strategy"] == "First Fit"
    assert body["ready"] is True
    assert body["header_size"] > 0
    assert body["alignment"] >= 8


def test_initial_state(client):
    state = client.get("/api/state").get_json()["state"]
    assert state["initialized"] is True
    assert state["total_pool_size"] == 256
    assert state["total_allocated_memory"] == 0
    assert state["physical_occupied_memory"] == 0
    assert state["total_free_memory"] == 256
    assert state["total_aligned_payload_memory"] == 0
    assert state["total_header_overhead"] == 0
    assert state["total_alignment_padding"] == 0
    assert state["free_blocks"] == 1
    assert state["allocated_blocks"] == 0
    assert state["utilization"] == 0.0
    assert len(state["regions"]) == 1
    assert len(state["free_list"]) == 1
    assert state["allocated_regions"] == []
    assert state["total_pool"] == state["total_pool_size"] == 256
    assert state["free_memory"] == state["total_free_memory"] == 256
    assert state["allocated_memory"] == state["physical_occupied"] == 0
    assert state["requested_payload"] == 0
    assert state["header_overhead"] == state["alignment_overhead"] == 0
    assert state["free_regions"] == state["memory_regions"] == state["regions"]
    assert state["allocation_history"] == state["history"]


def test_state_contract_fields_and_types(client):
    response = client.get("/api/state")
    assert response.status_code == 200
    state = response.get_json()["state"]
    required_numbers = (
        "total_pool",
        "free_memory",
        "allocated_memory",
        "requested_payload",
        "header_overhead",
        "alignment_overhead",
        "physical_occupied",
        "payload_utilization",
        "physical_utilization",
        "header_size",
        "alignment",
    )
    required_arrays = (
        "free_regions",
        "allocated_regions",
        "memory_regions",
        "free_list",
        "allocation_history",
    )
    assert type(state["initialized"]) is bool
    assert all(type(state[field]) in (int, float) for field in required_numbers)
    assert all(type(state[field]) is list for field in required_arrays)


def test_state_fails_if_c_region_snapshot_is_incomplete(client, monkeypatch):
    monkeypatch.setattr(allocator_api.lib, "mp_get_memory_regions", lambda *_: 0)
    with pytest.raises(RuntimeError, match="snapshot is incomplete"):
        client.get("/api/state")


def test_payload_and_physical_accounting_lifecycle(client):
    reset = client.post("/api/reset", json={"pool_size": 128}).get_json()["state"]
    assert reset["total_pool_size"] == 128
    assert reset["physical_occupied_memory"] == 0
    assert reset["total_header_overhead"] == 0
    assert reset["total_alignment_padding"] == 0
    assert reset["total_allocator_slack_memory"] == 0
    assert reset["payload_utilization"] == 0
    assert reset["physical_utilization"] == 0

    first = client.post("/api/allocate", json={"size": 30}).get_json()
    second = client.post("/api/allocate", json={"size": 20}).get_json()
    assert first["actual_size"] == second["actual_size"] == 64
    allocated = second["state"]
    assert allocated["total_pool_size"] == 128
    assert allocated["total_pool"] == 128
    assert allocated["total_requested_memory"] == 50
    assert allocated["requested_payload"] == 50
    assert allocated["total_aligned_payload_memory"] == 64
    assert allocated["total_header_overhead"] == 64
    assert allocated["header_overhead"] == 64
    assert allocated["total_alignment_padding"] == 14
    assert allocated["alignment_overhead"] == 14
    assert allocated["physical_occupied_memory"] == 128
    assert allocated["physical_occupied"] == 128
    assert allocated["total_free_memory"] == 0
    assert allocated["total_allocator_slack_memory"] == 0
    assert allocated["payload_utilization"] == pytest.approx(39.0625)
    assert allocated["physical_utilization"] == 100
    assert allocated["total_pool_size"] == (
        allocated["physical_occupied_memory"] + allocated["total_free_memory"]
    )
    assert [r["aligned_payload_size"] for r in allocated["allocated_regions"]] == [32, 32]

    freed_first = client.post(
        "/api/deallocate", json={"allocation_id": first["allocation_id"]}
    ).get_json()["state"]
    assert freed_first["total_requested_memory"] == 20
    assert freed_first["total_header_overhead"] == 32
    assert freed_first["total_aligned_payload_memory"] == 32
    assert freed_first["total_alignment_padding"] == 12
    assert freed_first["physical_occupied_memory"] == 64
    assert freed_first["total_free_memory"] == 64
    assert freed_first["payload_utilization"] == pytest.approx(15.625)
    assert freed_first["physical_utilization"] == 50
    assert freed_first["total_pool_size"] == (
        freed_first["physical_occupied_memory"] + freed_first["total_free_memory"]
    )

    freed_both = client.post(
        "/api/deallocate", json={"allocation_id": second["allocation_id"]}
    ).get_json()["state"]
    assert freed_both["total_requested_memory"] == 0
    assert freed_both["total_header_overhead"] == 0
    assert freed_both["total_alignment_padding"] == 0
    assert freed_both["physical_occupied_memory"] == 0
    assert freed_both["total_free_memory"] == 128
    assert freed_both["free_blocks"] == 1
    assert freed_both["payload_utilization"] == 0
    assert freed_both["physical_utilization"] == 0
    assert freed_both["total_pool_size"] == (
        freed_both["physical_occupied_memory"] + freed_both["total_free_memory"]
    )

    reset_again = client.post("/api/reset", json={"pool_size": 256}).get_json()["state"]
    assert reset_again["total_pool_size"] == 256
    assert reset_again["physical_occupied_memory"] == 0
    assert reset_again["total_free_memory"] == 256
    assert reset_again["free_blocks"] == 1


def test_unsplittable_remainder_is_not_mislabeled_as_alignment(client):
    client.post("/api/reset", json={"pool_size": 96})
    allocation = client.post("/api/allocate", json={"size": 17}).get_json()
    state = allocation["state"]
    region = state["allocated_regions"][0]
    assert allocation["actual_size"] == 96
    assert region["aligned_payload_size"] == 32
    assert region["alignment_padding"] == 15
    assert region["allocator_slack"] == 32
    assert state["total_header_overhead"] == 32
    assert state["total_alignment_padding"] == 15
    assert state["total_allocator_slack_memory"] == 32
    assert state["physical_occupied_memory"] == 96
    assert (
        state["total_requested_memory"]
        + state["total_header_overhead"]
        + state["total_alignment_padding"]
        + state["total_allocator_slack_memory"]
        == state["physical_occupied_memory"]
    )


def test_allocate_split_deallocate_merge(client):
    r1 = client.post("/api/allocate", json={"size": 20}).get_json()
    r2 = client.post("/api/allocate", json={"size": 30}).get_json()
    r3 = client.post("/api/allocate", json={"size": 10}).get_json()
    assert r1["success"] and r1["allocation_id"] == 1 and r1["split"] is True
    assert r2["success"] and r2["allocation_id"] == 2 and r2["split"] is True
    assert r3["success"] and r3["allocation_id"] == 3 and r3["split"] is True

    mid = client.get("/api/state").get_json()["state"]
    assert mid["allocated_blocks"] == 3
    assert mid["free_blocks"] == 1
    assert mid["total_pool_size"] == mid["total_allocated_memory"] + mid["total_free_memory"]

    # Deallocate second block -> hole in middle
    d2 = client.post("/api/deallocate", json={"allocation_id": 2}).get_json()
    assert d2["success"] is True
    assert d2["state"]["free_blocks"] == 2
    assert d2["state"]["allocated_blocks"] == 2
    assert [r["status"] for r in d2["state"]["regions"]] == [
        "allocated",
        "free",
        "allocated",
        "free",
    ]

    # Deallocate 1 & 3 -> merges into 1 full free region
    d1 = client.post("/api/deallocate", json={"allocation_id": 1}).get_json()
    assert d1["merged_next"] is True
    d3 = client.post("/api/deallocate", json={"allocation_id": 3}).get_json()
    assert d3["merged_prev"] is True and d3["merged_next"] is True
    final = d3["state"]
    assert final["allocated_blocks"] == 0
    assert final["free_blocks"] == 1
    assert final["total_free_memory"] == 256


def test_validation_and_error_responses(client):
    client.post("/api/allocate", json={"size": 24})

    for bad_alloc in ({}, {"size": 0}, {"size": -5}, {"size": True}, {"size": "abc"}, {"size": 99999}):
        res = client.post("/api/allocate", json=bad_alloc)
        assert res.status_code == 400
        body = res.get_json()
        assert body["success"] is False
        assert body["state"]["allocated_blocks"] == 1

    for bad_free in ({}, {"allocation_id": 999}, {"allocation_id": True}, {"allocation_id": "x"}):
        res = client.post("/api/deallocate", json=bad_free)
        assert res.status_code == 400
        assert res.get_json()["success"] is False
        assert res.get_json()["state"]["allocated_blocks"] == 1

    # Double deallocation
    assert client.post("/api/deallocate", json={"allocation_id": 1}).status_code == 200
    assert client.post("/api/deallocate", json={"allocation_id": 1}).status_code == 400


def test_reset_validation_and_new_size(client):
    client.post("/api/allocate", json={"size": 20})

    bad = client.post("/api/reset", json={"pool_size": 16})
    assert bad.status_code == 400
    assert bad.get_json()["state"]["allocated_blocks"] == 1

    ok = client.post("/api/reset", json={"pool_size": 512})
    assert ok.status_code == 200
    st = ok.get_json()["state"]
    assert st["total_pool_size"] == 512
    assert st["free_blocks"] == 1
    assert st["allocated_blocks"] == 0

    # Previous allocation ID #1 is invalidated after reset
    stale = client.post("/api/deallocate", json={"allocation_id": 1})
    assert stale.status_code == 400


def test_cors_origins_strips_trailing_slash(monkeypatch):
    monkeypatch.setenv(
        "CORS_ORIGINS", "https://mempool.vercel.app/, https://other.example.com/"
    )
    test_app = create_app()
    with test_app.test_client() as c:
        res = c.get("/api/health", headers={"Origin": "https://mempool.vercel.app"})
        assert res.headers.get("Access-Control-Allow-Origin") == "https://mempool.vercel.app"
        blocked = c.get("/api/health", headers={"Origin": "https://evil.example.com"})
        assert blocked.headers.get("Access-Control-Allow-Origin") is None


def test_default_cors_allows_local_vite_origins_only(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    test_app = create_app()
    with test_app.test_client() as c:
        for origin in ("http://127.0.0.1:5173", "http://localhost:5173"):
            res = c.get("/api/health", headers={"Origin": origin})
            assert res.headers.get("Access-Control-Allow-Origin") == origin
        blocked = c.get(
            "/api/health", headers={"Origin": "https://untrusted.example"}
        )
        assert blocked.headers.get("Access-Control-Allow-Origin") is None


def test_cors_rejects_wildcard_origins(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "*")
    with pytest.raises(ValueError, match="explicit origins"):
        create_app()
