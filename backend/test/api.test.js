const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const classify = require("../services/classification");
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.DATABASE_URL ||= "postgresql://localhost:1/test";
process.env.AI_API_URL = "http://127.0.0.1:1";
const server = require("../server");
let url;
before(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  await require("../socket").getIO().close();
  await require("../config/db").$disconnect();
});

test("liveness is public, source files are private", async () => {
  assert.equal((await fetch(url + "/health/live")).status, 200);
  assert.equal((await fetch(url + "/server.js")).status, 404);
});

test("anonymous requests cannot read reports, change dispatches or download media", async () => {
  for (const path of ["/api/sos", "/api/dispatch", "/api/auth/operators", "/uploads/photo.jpg"]) {
    assert.equal((await fetch(url + path)).status, 401);
  }
  assert.equal((await fetch(url + "/api/dispatch", { method: "POST" })).status, 401);
});

test("rejects origins outside the configured list", async () => {
  const response = await fetch(url + "/health/live", { headers: { Origin: "https://invalid.example" } });
  assert.equal(response.status, 403);
});

function report(latitude, bytes) {
  const body = new FormData();
  body.set("latitude", latitude);
  body.set("longitude", "0");
  body.set("emergencyType", "ACCIDENT");
  body.set("emergencyImage", new Blob([bytes], { type: "image/jpeg" }), "test.jpg");
  return fetch(url + "/api/sos/verify", { method: "POST", body });
}
test("coordinates and upload signatures are checked before processing", async () => {
  assert.equal((await report("91", "bad")).status, 400);
  assert.equal((await report("12abc", "bad")).status, 400);
  assert.equal((await report("0", "bad")).status, 415);
});

test("classification requires explicit flags and a bounded confidence", () => {
  const data = { accident_detected: true, fire_detected: false, confidence: 0.87 };
  assert.equal(classify(data).event_type, "ACCIDENT");
  assert.equal(classify({ ...data, fire_detected: true }).event_type, "FIRE");
  assert.equal(classify({ ...data, accident_detected: false }).event_type, "NONE");
  assert.throws(() => classify({}));
  assert.throws(() => classify({ ...data, confidence: 3 }));
});

const integration = { skip: process.env.INTEGRATION !== "1" };
test("database readiness, operator login and admin permissions", integration, async () => {
  assert.equal((await fetch(url + "/health/ready")).status, 200);
  for (const [operatorId, expected] of [["ADMIN-001", 200], ["AMB-001", 403]]) {
    const login = await fetch(url + "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operatorId, password: process.env.SEED_PASSWORD }),
    });
    assert.equal(login.status, 200);
    const { token } = await login.json();
    const headers = { Authorization: "Bearer " + token };
    const result = await fetch(url + "/api/auth/operators", { headers });
    assert.equal(result.status, expected);
    assert.equal((await fetch(url + "/api/dispatch", { headers })).status, 200);
  }
});

test("classifier outage cannot manufacture an incident", integration, async () => {
  const db = require("../config/db");
  const count = await db.sOSEvent.count();
  assert.equal((await report("0", Buffer.from("ffd8ffe0", "hex"))).status, 503);
  assert.equal(await db.sOSEvent.count(), count);
});

test("inference credentials authorize callbacks only", async () => {
  const key = randomBytes(32).toString("hex");
  process.env.INFERENCE_KEY = key;
  try {
    const post = (path, credential) => fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Inference-Key": credential },
      body: JSON.stringify({ accident_detected: false, confidence: 0 }),
    });
    assert.equal((await post("/api/ai/ai-callback", "invalid")).status, 401);
    assert.equal((await post("/api/ai/ai-callback", key)).status, 200);
    assert.equal((await post("/api/predictive/density", "invalid")).status, 401);
    assert.equal((await post("/api/demo/toggle", key)).status, 401);
  } finally {
    delete process.env.INFERENCE_KEY;
  }
});
