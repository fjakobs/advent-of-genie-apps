import { randomUUID, randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  BrochureSchema,
  PlanSchema,
  PropertySnapshotSchema,
  ReservationSchema,
  SearchSpecSchema,
  TripDetailsSchema,
  accommodationEstimate,
  type Brochure,
  type Plan,
  type PropertySnapshot,
  type Reservation,
  type SearchSpec,
  type TripDetails,
} from '../shared/travel';

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

export async function initStore(db: Db): Promise<void> {
  await db.query('CREATE SCHEMA IF NOT EXISTS elf');
  await db.query(`CREATE TABLE IF NOT EXISTS elf.saved_properties (
    user_id TEXT NOT NULL,
    property_id BIGINT NOT NULL,
    snapshot JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, property_id)
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS elf.plans (
    id UUID PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    query TEXT NOT NULL,
    spec JSONB NOT NULL,
    property JSONB NOT NULL,
    trip JSONB NOT NULL,
    brochure JSONB,
    reservation_ref TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS plans_user_idx ON elf.plans (user_id, updated_at DESC)');
  await db.query(`CREATE TABLE IF NOT EXISTS elf.reservations (
    ref TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan_id UUID NOT NULL,
    details JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS elf.preferences (
    user_id TEXT PRIMARY KEY,
    prefs JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
}

const ts = z.union([z.date(), z.string()]).transform((v) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString()));

const PlanRow = z.object({
  id: z.string(), title: z.string(), query: z.string(), spec: SearchSpecSchema, property: PropertySnapshotSchema,
  trip: TripDetailsSchema, brochure: BrochureSchema.nullable(), reservation_ref: z.string().nullable(),
  created_at: ts, updated_at: ts,
});
const toPlan = (row: unknown): Plan => {
  const r = PlanRow.parse(row);
  return PlanSchema.parse({
    id: r.id, title: r.title, query: r.query, spec: r.spec, property: r.property, trip: r.trip,
    brochure: r.brochure, reservationRef: r.reservation_ref, createdAt: r.created_at, updatedAt: r.updated_at,
  });
};

/* Saved properties */

export async function listSaved(db: Db, userId: string): Promise<PropertySnapshot[]> {
  const { rows } = await db.query('SELECT snapshot FROM elf.saved_properties WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
  return rows.map((r) => z.object({ snapshot: PropertySnapshotSchema }).parse(r).snapshot);
}

export async function saveProperty(db: Db, userId: string, snapshot: PropertySnapshot): Promise<void> {
  await db.query(
    `INSERT INTO elf.saved_properties (user_id, property_id, snapshot) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, property_id) DO UPDATE SET snapshot = EXCLUDED.snapshot`,
    [userId, snapshot.propertyId, JSON.stringify(snapshot)],
  );
}

export async function unsaveProperty(db: Db, userId: string, propertyId: number): Promise<void> {
  await db.query('DELETE FROM elf.saved_properties WHERE user_id = $1 AND property_id = $2', [userId, propertyId]);
}

/* Plans */

export async function listPlans(db: Db, userId: string): Promise<Plan[]> {
  const { rows } = await db.query('SELECT * FROM elf.plans WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 50', [userId]);
  return rows.map(toPlan);
}

export async function getPlan(db: Db, userId: string, id: string): Promise<Plan | null> {
  const { rows } = await db.query('SELECT * FROM elf.plans WHERE user_id = $1 AND id = $2', [userId, id]);
  return rows[0] ? toPlan(rows[0]) : null;
}

export async function createPlan(
  db: Db,
  userId: string,
  input: { title: string; query: string; spec: SearchSpec; property: PropertySnapshot; trip: TripDetails },
): Promise<Plan> {
  const id = randomUUID();
  const { rows } = await db.query(
    `INSERT INTO elf.plans (id, user_id, title, query, spec, property, trip) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [id, userId, input.title, input.query, JSON.stringify(input.spec), JSON.stringify(input.property), JSON.stringify(input.trip)],
  );
  return toPlan(rows[0]);
}

export async function updatePlan(
  db: Db,
  userId: string,
  id: string,
  patch: { title?: string; trip?: TripDetails; brochure?: Brochure | null },
): Promise<Plan | null> {
  const { rows } = await db.query(
    `UPDATE elf.plans SET
       title = COALESCE($3, title),
       trip = COALESCE($4::jsonb, trip),
       brochure = CASE WHEN $5::boolean THEN $6::jsonb ELSE brochure END,
       updated_at = now()
     WHERE user_id = $1 AND id = $2 RETURNING *`,
    [
      userId, id, patch.title ?? null, patch.trip ? JSON.stringify(patch.trip) : null,
      patch.brochure !== undefined, patch.brochure ? JSON.stringify(patch.brochure) : null,
    ],
  );
  return rows[0] ? toPlan(rows[0]) : null;
}

export async function deletePlan(db: Db, userId: string, id: string): Promise<void> {
  await db.query('DELETE FROM elf.plans WHERE user_id = $1 AND id = $2', [userId, id]);
}

/* Simulated reservations */

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRef = () => `ELF-${Array.from({ length: 6 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join('')}`;

const ReservationRow = z.object({ details: ReservationSchema });

export async function reservePlan(db: Db, userId: string, travellerName: string, plan: Plan): Promise<Reservation> {
  if (plan.reservationRef) {
    const existing = await getReservation(db, userId, plan.reservationRef);
    if (existing) return existing;
  }
  const ref = newRef();
  const reservation: Reservation = {
    ref,
    planId: plan.id,
    property: plan.property,
    trip: plan.trip,
    holidayTitle: plan.brochure?.title ?? plan.title,
    estimatedCost: accommodationEstimate(plan.property.price, plan.trip.nights, plan.trip.travellers).total,
    createdAt: new Date().toISOString(),
    travellerName,
  };
  await db.query('INSERT INTO elf.reservations (ref, user_id, plan_id, details) VALUES ($1, $2, $3, $4)', [ref, userId, plan.id, JSON.stringify(reservation)]);
  await db.query('UPDATE elf.plans SET reservation_ref = $3, updated_at = now() WHERE user_id = $1 AND id = $2', [userId, plan.id, ref]);
  return reservation;
}

export async function getReservation(db: Db, userId: string, ref: string): Promise<Reservation | null> {
  const { rows } = await db.query('SELECT details FROM elf.reservations WHERE user_id = $1 AND ref = $2', [userId, ref]);
  return rows[0] ? ReservationRow.parse(rows[0]).details : null;
}

export async function listReservations(db: Db, userId: string): Promise<Reservation[]> {
  const { rows } = await db.query('SELECT details FROM elf.reservations WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
  return rows.map((r) => ReservationRow.parse(r).details);
}

/* Travel preferences */

export const PreferencesSchema = z.object({
  travellers: z.number().int().min(1).max(30).nullable(),
  nights: z.number().int().min(1).max(60).nullable(),
  lastQuery: z.string().max(500).nullable(),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export async function getPreferences(db: Db, userId: string): Promise<Preferences | null> {
  const { rows } = await db.query('SELECT prefs FROM elf.preferences WHERE user_id = $1', [userId]);
  return rows[0] ? z.object({ prefs: PreferencesSchema }).parse(rows[0]).prefs : null;
}

export async function setPreferences(db: Db, userId: string, prefs: Preferences): Promise<void> {
  await db.query(
    `INSERT INTO elf.preferences (user_id, prefs) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET prefs = EXCLUDED.prefs, updated_at = now()`,
    [userId, JSON.stringify(prefs)],
  );
}
