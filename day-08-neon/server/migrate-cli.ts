import pg from 'pg';
import { initSchema } from './db.js';
import { verifyStoredImages } from './migration.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
const branch = process.env.MIGRATION_BRANCH_ID;
if (!branch || !/^br-[a-z0-9-]+$/.test(branch)) throw new Error('Set MIGRATION_BRANCH_ID to the intended Neon branch ID');
if (!process.env.AWS_ENDPOINT_URL_S3) throw new Error('AWS_ENDPOINT_URL_S3 is not configured');
const storageEndpoint = new URL(process.env.AWS_ENDPOINT_URL_S3);
if (!storageEndpoint.hostname.split('.').includes(branch) && !storageEndpoint.pathname.split('/').includes(branch)) throw new Error('Storage endpoint does not match MIGRATION_BRANCH_ID');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();
try {
  const result = await client.query("SELECT current_setting('neon.branch_id', true) AS branch_id");
  if (result.rows[0]?.branch_id !== branch) throw new Error('Database does not match MIGRATION_BRANCH_ID');
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('fitting-schema-migration'))");
  const query = async (sql: string, params?: unknown[]) => ({ rows: (await client.query(sql, params)).rows });
  if (process.argv.includes('--drop-legacy-bytes')) {
    await query('LOCK TABLE fitting.profiles, fitting.items, fitting.hair_photos, fitting.looks, fitting.body_photos IN ACCESS EXCLUSIVE MODE');
    await verifyStoredImages(query);
    await query(`ALTER TABLE fitting.profiles DROP COLUMN IF EXISTS image;
      ALTER TABLE fitting.items DROP COLUMN IF EXISTS image, DROP COLUMN IF EXISTS original;
      ALTER TABLE fitting.hair_photos DROP COLUMN IF EXISTS image;
      ALTER TABLE fitting.looks DROP COLUMN IF EXISTS image;
      ALTER TABLE fitting.body_photos DROP COLUMN IF EXISTS image, DROP COLUMN IF EXISTS original`);
    console.log('Verified objects and dropped legacy byte columns');
  } else {
    await initSchema(query);
    await verifyStoredImages(query);
    console.log('Copied and verified legacy images');
  }
  await client.query('COMMIT');
} catch (err) {
  await client.query('ROLLBACK');
  throw err;
} finally { client.release(); await pool.end(); }
