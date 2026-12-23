const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const classify = require("../services/classification");
process.env.JWT_SECRET = randomBytes(32).toString("hex");
if(process.env.INTEGRATION==='1') require('dotenv').config();
process.env.DATABASE_URL ||= "postgresql://localhost:1/test";
process.env.AI_API_URL = "http://127.0.0.1:1";
let server, cleanup;
let url;
before(async () => {
  if(process.env.INTEGRATION==='1'){
    const db=await require('./isolated.cjs')(fn=>{cleanup=fn});
    process.env.SEED_PASSWORD=randomBytes(20).toString('hex');
    const password=await require('bcrypt').hash(process.env.SEED_PASSWORD,4);
    const ambulance=await db.ambulance.create({data:{latitude:0,longitude:0,vehicleNo:'sample',status:'AVAILABLE'}});
    await db.operator.createMany({data:[
      {name:'Admin',operatorId:'ADMIN-001',role:'ADMIN',password},
      {name:'Driver',operatorId:'AMB-001',role:'AMBULANCE',vehicleId:ambulance.id,password}
    ]});
  }
  server=require('../server');
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  await require("../socket").getIO().close();
  await require("../config/db").$disconnect();
  await cleanup?.();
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
    assert.equal((await fetch(url + "/api/responses", { headers })).status, 200);
  }
});

test("classifier outage requires manual review", integration, async () => {
  const db = require("../config/db");

  const response = await report("0", require('fs').readFileSync('../model/inference/test_image.jpg'));
  const result=await response.json();
  assert.equal(result.status,'PENDING');
  const event=await db.sOSEvent.findUniqueOrThrow({where:{id:result.id}});
  assert.equal(event.isVerified,false);
  await require('fs/promises').unlink(require('path').join(__dirname,'..',event.imageUrl));
});
