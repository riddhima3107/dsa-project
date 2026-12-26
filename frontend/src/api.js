const API_BASE = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");

function endpoint(path) {
  if (!API_BASE) return path;

  let base;
  try {
    base = new URL(API_BASE);
  } catch {
    const error = new Error(
      "VITE_API_URL must be an absolute Flask URL, such as http://127.0.0.1:5000."
    );
    error.code = "API_CONFIG";
    throw error;
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") {
    const error = new Error("VITE_API_URL must use HTTP or HTTPS.");
    error.code = "API_CONFIG";
    throw error;
  }
  return `${API_BASE}${path}`;
}

async function request(path, options = {}) {
  const url = endpoint(path);
  let response;
  try {
    response = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
  } catch (error) {
    const target = API_BASE ? url : `${window.location.origin}${path}`;
    throw new Error(
      `Cannot reach the MemPool Flask API at ${target}. Check that Flask is running and that VITE_API_URL or the Vite /api proxy points to it. ${error.message}`
    );
  }

  let body;
  try {
    body = await response.json();
  } catch {
    const error = new Error(
      `The API returned a non-JSON response (${response.status}) from ${url}. Check VITE_API_URL or the Vite /api proxy target.`
    );
    error.code = "API_NON_JSON";
    throw error;
  }
  if (!response.ok) {
    const error = new Error(body?.error || `Request failed (${response.status})`);
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

function requireState(body) {
  const state = body?.state;
  const numberFields = [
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
    "total_pool_size",
    "total_free_memory",
    "total_allocated_memory",
    "physical_occupied_memory",
    "total_usable_free_memory",
    "total_requested_memory",
    "total_aligned_payload_memory",
    "total_header_overhead",
    "total_alignment_padding",
    "total_allocator_slack_memory",
    "free_blocks",
    "allocated_blocks",
    "utilization",
  ];
  const arrayFields = [
    "free_regions",
    "allocated_regions",
    "memory_regions",
    "free_list",
    "allocation_history",
    "regions",
    "history",
  ];
  const invalidFields = [];

  if (!state || typeof state !== "object" || Array.isArray(state)) {
    invalidFields.push("state (expected object)");
  } else {
    if (typeof state.initialized !== "boolean") {
      invalidFields.push("initialized (expected boolean)");
    }
    for (const field of numberFields) {
      if (typeof state[field] !== "number" || !Number.isFinite(state[field])) {
        invalidFields.push(`${field} (expected finite number)`);
      }
    }
    for (const field of arrayFields) {
      if (!Array.isArray(state[field])) {
        invalidFields.push(`${field} (expected array)`);
      }
    }
  }

  if (invalidFields.length) {
    const error = new Error(
      `Flask responded, but /api/state is incompatible: ${invalidFields.join(
        ", "
      )}. Expected the variable-sized MemPool C allocator schema; check VITE_API_URL or the Vite /api proxy target.`
    );
    error.code = "API_SCHEMA_MISMATCH";
    error.invalidFields = invalidFields;
    throw error;
  }
  return body;
}

export const api = {
  health: () => request("/api/health"),
  state: async () => requireState(await request("/api/state")),
  allocate: async (size) =>
    requireState(
      await request("/api/allocate", {
        method: "POST",
        body: JSON.stringify({ size: Number(size) }),
      })
    ),
  deallocate: async (allocationId) =>
    requireState(
      await request("/api/deallocate", {
        method: "POST",
        body: JSON.stringify({ allocation_id: Number(allocationId) }),
      })
    ),
  reset: async (poolSize) =>
    requireState(
      await request("/api/reset", {
        method: "POST",
        body: JSON.stringify(
          poolSize !== undefined && poolSize !== null && poolSize !== ""
            ? { pool_size: Number(poolSize) }
            : {}
        ),
      })
    ),
};
