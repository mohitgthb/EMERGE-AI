const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

module.exports = async function isolated(after) {
  const schema='test_response_'+randomBytes(10).toString('hex');
  const connectionString=process.env.DATABASE_URL;
  const client=new (require('pg').Client)({connectionString});
  await client.connect();
  await client.query('CREATE SCHEMA '+schema);
  after(async()=>{
    await client.query('DROP SCHEMA '+schema+' CASCADE');
    await client.end();
  });
  await client.query('SET search_path TO '+schema);
  for (const name of fs.readdirSync('prisma/migrations').filter(x=>/^\d/.test(x)).sort()) {
    await client.query(fs.readFileSync('prisma/migrations/'+name+'/migration.sql','utf8'));
  }
  const {PrismaPg}=require('@prisma/adapter-pg');
  const {PrismaClient}=require('@prisma/client');
  const db=new PrismaClient({adapter:new PrismaPg({connectionString,options:'-c search_path='+schema},{schema})});
  const modulePath=require.resolve('../config/db');
  require.cache[modulePath]={exports:db,loaded:true};
  return db;
};
