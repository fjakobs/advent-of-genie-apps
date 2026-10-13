import { createApp, server, lakebase } from '@databricks/appkit';
import type { Request, Response, NextFunction, Application } from 'express';
import { z } from 'zod';
import { computeDraw } from './draw';

// In the App Builder preview the platform injects PGUSER = the app service
// principal, but ambient Databricks auth is the *editor* identity — which mints
// an OAuth token for a different principal, causing a 28P01 auth failure.
// Capture the SP role, then clear PGUSER in dev so AppKit resolves the editor's
// own Postgres role (the Lakebase project owner) and connects. We re-grant the
// SP full access below so the deployed app (which runs as the SP) works too.
const APP_SP_USER = (process.env.PGUSER ?? process.env.DATABRICKS_CLIENT_ID ?? '').replace(/"/g, '').trim();
if (process.env.NODE_ENV !== 'production') {
  // Force AppKit to resolve the editor's own Postgres role (via currentUser.me)
  // and mint a matching editor PAT token. Otherwise PGUSER / DATABRICKS_CLIENT_ID
  // select the app SP while the token is the editor's → 28P01.
  delete process.env.PGUSER;
  delete process.env.DATABRICKS_CLIENT_ID;
  delete process.env.DATABRICKS_CLIENT_SECRET;
}

const GIFT_STATUSES = ['not_started', 'brainstorming', 'purchased', 'wrapped', 'ready'] as const;

createApp({
  plugins: [server(), lakebase()],
  async onPluginsReady(appkit) {
    // ---- Schema -------------------------------------------------------------
    await appkit.lakebase.query(`
      CREATE SCHEMA IF NOT EXISTS santa;

      CREATE TABLE IF NOT EXISTS santa.exchanges (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        gift_budget TEXT,
        exchange_date DATE,
        instructions TEXT,
        organizer_email TEXT NOT NULL,
        join_code TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        drawn_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS santa.participants (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        exchange_id UUID NOT NULL REFERENCES santa.exchanges(id) ON DELETE CASCADE,
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        preferences TEXT,
        joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (exchange_id, email)
      );

      CREATE TABLE IF NOT EXISTS santa.wishlist_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        participant_id UUID NOT NULL REFERENCES santa.participants(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        url TEXT,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS santa.exclusions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        exchange_id UUID NOT NULL REFERENCES santa.exchanges(id) ON DELETE CASCADE,
        giver_id UUID NOT NULL REFERENCES santa.participants(id) ON DELETE CASCADE,
        receiver_id UUID NOT NULL REFERENCES santa.participants(id) ON DELETE CASCADE,
        UNIQUE (exchange_id, giver_id, receiver_id)
      );

      CREATE TABLE IF NOT EXISTS santa.assignments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        exchange_id UUID NOT NULL REFERENCES santa.exchanges(id) ON DELETE CASCADE,
        giver_id UUID NOT NULL REFERENCES santa.participants(id) ON DELETE CASCADE,
        receiver_id UUID NOT NULL REFERENCES santa.participants(id) ON DELETE CASCADE,
        gift_status TEXT NOT NULL DEFAULT 'not_started',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (exchange_id, giver_id),
        UNIQUE (exchange_id, receiver_id)
      );

      CREATE TABLE IF NOT EXISTS santa.messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        assignment_id UUID NOT NULL REFERENCES santa.assignments(id) ON DELETE CASCADE,
        sender TEXT NOT NULL CHECK (sender IN ('santa','giftee')),
        body TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_messages_assignment
        ON santa.messages(assignment_id, created_at);
    `);

    // Ensure the app service principal can use the schema the editor created in
    // preview (and vice-versa). Idempotent; failures are non-fatal (e.g. in
    // production when the SP already owns everything).
    if (APP_SP_USER) {
      const role = `"${APP_SP_USER}"`;
      const grants = [
        `GRANT USAGE, CREATE ON SCHEMA santa TO ${role}`,
        `GRANT ALL ON ALL TABLES IN SCHEMA santa TO ${role}`,
        `GRANT ALL ON ALL SEQUENCES IN SCHEMA santa TO ${role}`,
        `ALTER DEFAULT PRIVILEGES IN SCHEMA santa GRANT ALL ON TABLES TO ${role}`,
        `ALTER DEFAULT PRIVILEGES IN SCHEMA santa GRANT ALL ON SEQUENCES TO ${role}`,
      ];
      for (const g of grants) {
        try {
          await appkit.lakebase.query(g);
        } catch (e) {
          console.warn('[santa] grant skipped:', (e as Error).message);
        }
      }
    }

    // ---- Helpers ------------------------------------------------------------
    const isDev = process.env.NODE_ENV !== 'production';

    function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      return appkit.lakebase.query(sql, params).then((r) => r.rows as T[]);
    }

    class HttpError extends Error {
      constructor(
        public status: number,
        message: string
      ) {
        super(message);
      }
    }

    /** Read a route param as a single string (Express 5 types allow arrays). */
    function param(req: Request, key: string): string {
      const v = req.params[key];
      return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
    }

    /** Resolve the signed-in user's email from the Databricks Apps proxy. */
    function emailOf(req: Request): string {
      if (isDev) {
        const override = (typeof req.query.as === 'string' ? req.query.as : undefined) || req.header('x-dev-user');
        if (override) return override.trim().toLowerCase();
      }
      const fwd = req.header('x-forwarded-email') || req.header('x-forwarded-preferred-username');
      if (fwd) return fwd.trim().toLowerCase();
      if (isDev) return 'preview@databricks.com';
      throw new HttpError(401, 'You must be signed in.');
    }

    function nameFromEmail(email: string): string {
      const local = email.split('@')[0] || email;
      return (
        local
          .split(/[._-]+/)
          .filter(Boolean)
          .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
          .join(' ') || email
      );
    }

    function newJoinCode(): string {
      const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      let out = '';
      for (let i = 0; i < 7; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
      return out;
    }

    const wrap =
      (fn: (req: Request, res: Response) => void | Promise<void>) =>
      (req: Request, res: Response, next: NextFunction) => {
        void Promise.resolve(fn(req, res)).catch(next);
      };

    // Row types
    interface ExchangeRow {
      id: string;
      name: string;
      gift_budget: string | null;
      exchange_date: string | null;
      instructions: string | null;
      organizer_email: string;
      join_code: string;
      status: string;
      created_at: string;
      drawn_at: string | null;
    }
    interface ParticipantRow {
      id: string;
      exchange_id: string;
      email: string;
      display_name: string;
      preferences: string | null;
    }

    async function getExchange(id: string): Promise<ExchangeRow> {
      const rows = await q<ExchangeRow>('SELECT * FROM santa.exchanges WHERE id = $1', [id]);
      if (rows.length === 0) throw new HttpError(404, 'Exchange not found.');
      return rows[0];
    }

    function exchangeView(ex: ExchangeRow) {
      return {
        id: ex.id,
        name: ex.name,
        giftBudget: ex.gift_budget,
        exchangeDate: ex.exchange_date,
        instructions: ex.instructions,
        organizerEmail: ex.organizer_email,
        joinCode: ex.join_code,
        status: ex.status,
        createdAt: ex.created_at,
        drawnAt: ex.drawn_at,
      };
    }

    // ---- Routes -------------------------------------------------------------
    appkit.server.extend((app: Application) => {
      // Who am I
      app.get(
        '/api/whoami',
        wrap((req, res) => {
          const email = emailOf(req);
          res.json({ email, name: nameFromEmail(email) });
        })
      );

      // List exchanges I organize or participate in
      app.get(
        '/api/exchanges',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const rows = await q<ExchangeRow & { participant_count: string }>(
            `SELECT e.*,
                    (SELECT COUNT(*) FROM santa.participants p WHERE p.exchange_id = e.id) AS participant_count
             FROM santa.exchanges e
             WHERE e.organizer_email = $1
                OR EXISTS (SELECT 1 FROM santa.participants p
                           WHERE p.exchange_id = e.id AND p.email = $1)
             ORDER BY e.created_at DESC`,
            [email]
          );
          res.json(
            rows.map((e) => ({
              ...exchangeView(e),
              isOrganizer: e.organizer_email === email,
              participantCount: Number(e.participant_count),
            }))
          );
        })
      );

      // Create exchange (organizer auto-joins as a participant)
      const createSchema = z.object({
        name: z.string().trim().min(1).max(120),
        giftBudget: z.string().trim().max(60).optional().default(''),
        exchangeDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .or(z.literal('')),
        instructions: z.string().trim().max(2000).optional().default(''),
        organizerName: z.string().trim().min(1).max(80).optional(),
      });
      app.post(
        '/api/exchanges',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const parsed = createSchema.safeParse(req.body);
          if (!parsed.success) {
            throw new HttpError(400, 'Please fill in a name for your exchange.');
          }
          const { name, giftBudget, exchangeDate, instructions, organizerName } = parsed.data;

          let code = newJoinCode();
          for (let tries = 0; tries < 5; tries++) {
            const clash = await q('SELECT 1 FROM santa.exchanges WHERE join_code = $1', [code]);
            if (clash.length === 0) break;
            code = newJoinCode();
          }

          const [ex] = await q<ExchangeRow>(
            `INSERT INTO santa.exchanges
               (name, gift_budget, exchange_date, instructions, organizer_email, join_code)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
            [name, giftBudget || null, exchangeDate || null, instructions || null, email, code]
          );
          await q(
            `INSERT INTO santa.participants (exchange_id, email, display_name)
             VALUES ($1,$2,$3)`,
            [ex.id, email, organizerName?.trim() || nameFromEmail(email)]
          );
          res.status(201).json(exchangeView(ex));
        })
      );

      // Seed a fully-populated sample exchange for demos / screen recordings.
      // Creates fabricated co-participants directly (not via identity), so it
      // works in both preview and the deployed app. The caller is the organizer
      // and a participant, so they can reveal their own match and chat.
      app.post(
        '/api/sample',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const year = new Date().getFullYear();

          const people = [
            {
              name: 'Alice Nguyen',
              prefs: 'Loves loose-leaf tea, hiking, and sci-fi novels. No chocolate, please.',
              items: [
                ['Loose-leaf tea sampler', '', 'Green & herbal blends'],
                ['Trail map of local parks', '', 'Laminated if possible'],
              ],
            },
            {
              name: 'Bob Martel',
              prefs: 'Into specialty coffee gear and vinyl records.',
              items: [
                ['Gooseneck pour-over kettle', '', ''],
                ['A jazz record', '', 'Blue Note era'],
              ],
            },
            {
              name: 'Carol Diaz',
              prefs: 'Plants, candles, and very cozy socks.',
              items: [
                ['Trailing pothos', '', 'In a small terracotta pot'],
                ['Soy candle', '', 'Cedar / amber scents'],
              ],
            },
            {
              name: 'Dev Patel',
              prefs: 'Board games, hot sauce, and brain-teaser puzzles.',
              items: [
                ['Co-op board game', '', 'Pandemic-style'],
                ['Hot sauce trio', '', 'Medium heat'],
              ],
            },
            {
              name: 'Erin Walsh',
              prefs: 'Stationery, baking, and (always) more houseplants.',
              items: [
                ['Fountain pen', '', 'Fine nib, dark ink'],
                ['Ceramic mixing bowls', '', ''],
              ],
            },
          ];

          // Unique join code
          let code = newJoinCode();
          for (let tries = 0; tries < 5; tries++) {
            const clash = await q('SELECT 1 FROM santa.exchanges WHERE join_code = $1', [code]);
            if (clash.length === 0) break;
            code = newJoinCode();
          }

          const [ex] = await q<ExchangeRow>(
            `INSERT INTO santa.exchanges
               (name, gift_budget, exchange_date, instructions, organizer_email, join_code)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
            [
              'Holiday Gift Exchange ' + year,
              '$30',
              `${year}-12-18`,
              "Meet in the break room at 3pm on the 18th. Keep it cozy, fun, and under budget — handmade gifts always welcome!",
              email,
              code,
            ]
          );

          // Organizer (the caller) joins, with their own wishlist.
          const [me] = await q<{ id: string }>(
            `INSERT INTO santa.participants (exchange_id, email, display_name, preferences)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [
              ex.id,
              email,
              nameFromEmail(email),
              'Fan of good coffee, warm scarves, and a great paperback.',
            ]
          );
          await q(
            `INSERT INTO santa.wishlist_items (participant_id, title, url, notes)
             VALUES ($1,$2,$3,$4),($1,$5,$6,$7)`,
            [me.id, 'A good paperback', '', 'Mystery or literary fiction', 'Wool scarf', '', 'Neutral colors']
          );

          // Fabricated co-participants + their wishlists.
          const ids: string[] = [me.id];
          for (let i = 0; i < people.length; i++) {
            const p = people[i];
            const [row] = await q<{ id: string }>(
              `INSERT INTO santa.participants (exchange_id, email, display_name, preferences)
               VALUES ($1,$2,$3,$4) RETURNING id`,
              [ex.id, `sample-${i + 1}@example.com`, p.name, p.prefs]
            );
            ids.push(row.id);
            for (const [title, url, notes] of p.items) {
              await q(
                `INSERT INTO santa.wishlist_items (participant_id, title, url, notes)
                 VALUES ($1,$2,$3,$4)`,
                [row.id, title, url || null, notes || null]
              );
            }
          }

          // A mutual exclusion (Alice & Bob are "partners").
          const aliceId = ids[1];
          const bobId = ids[2];
          await q(
            `INSERT INTO santa.exclusions (exchange_id, giver_id, receiver_id)
             VALUES ($1,$2,$3),($1,$3,$2) ON CONFLICT DO NOTHING`,
            [ex.id, aliceId, bobId]
          );

          // Draw names respecting the exclusion.
          const result = computeDraw({
            participantIds: ids,
            exclusions: [
              { giverId: aliceId, receiverId: bobId },
              { giverId: bobId, receiverId: aliceId },
            ],
          });
          if (!result.ok) {
            throw new HttpError(500, 'Could not generate sample draw.');
          }

          const statuses: (typeof GIFT_STATUSES)[number][] = [
            'ready',
            'wrapped',
            'purchased',
            'brainstorming',
            'not_started',
            'purchased',
          ];
          const assignmentIdByGiver = new Map<string, string>();
          for (let i = 0; i < result.assignments.length; i++) {
            const a = result.assignments[i];
            const [row] = await q<{ id: string }>(
              `INSERT INTO santa.assignments (exchange_id, giver_id, receiver_id, gift_status)
               VALUES ($1,$2,$3,$4) RETURNING id`,
              [ex.id, a.giverId, a.receiverId, statuses[i % statuses.length]]
            );
            assignmentIdByGiver.set(a.giverId, row.id);
          }
          await q(`UPDATE santa.exchanges SET status = 'drawn', drawn_at = NOW() WHERE id = $1`, [
            ex.id,
          ]);

          // Seed a couple of anonymous messages so the chat demo isn't empty.
          const mySanta = result.assignments.find((a) => a.receiverId === me.id);
          if (mySanta) {
            const assignmentId = assignmentIdByGiver.get(mySanta.giverId);
            if (assignmentId) {
              await q(
                `INSERT INTO santa.messages (assignment_id, sender, body)
                 VALUES ($1,'santa',$2)`,
                [assignmentId, "Ho ho ho! Any color you'd love — or one to avoid? 🎁"]
              );
            }
          }
          const myGiftee = assignmentIdByGiver.get(me.id);
          if (myGiftee) {
            await q(
              `INSERT INTO santa.messages (assignment_id, sender, body)
               VALUES ($1,'santa',$2),($1,'giftee',$3)`,
              [
                myGiftee,
                'Hi! Hope your season is off to a cozy start 🎄',
                'It is! Thanks, mystery Santa 😄',
              ]
            );
          }

          res.status(201).json({ id: ex.id });
        })
      );

      // Public-ish join preview by code
      app.get(
        '/api/join/:code',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const rows = await q<ExchangeRow>('SELECT * FROM santa.exchanges WHERE join_code = $1', [
            param(req, 'code').toUpperCase(),
          ]);
          if (rows.length === 0) throw new HttpError(404, 'That invite link is not valid.');
          const ex = rows[0];
          const mine = await q('SELECT 1 FROM santa.participants WHERE exchange_id = $1 AND email = $2', [
            ex.id,
            email,
          ]);
          res.json({
            ...exchangeView(ex),
            alreadyJoined: mine.length > 0,
            isOrganizer: ex.organizer_email === email,
          });
        })
      );

      // Join by code
      const joinSchema = z.object({
        displayName: z.string().trim().min(1).max(80),
        preferences: z.string().trim().max(2000).optional().default(''),
      });
      app.post(
        '/api/join/:code',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const parsed = joinSchema.safeParse(req.body);
          if (!parsed.success) throw new HttpError(400, 'Please enter your name.');
          const rows = await q<ExchangeRow>('SELECT * FROM santa.exchanges WHERE join_code = $1', [
            param(req, 'code').toUpperCase(),
          ]);
          if (rows.length === 0) throw new HttpError(404, 'That invite link is not valid.');
          const ex = rows[0];
          if (ex.status !== 'open') {
            throw new HttpError(
              409,
              'This exchange has already drawn names and is no longer accepting new participants.'
            );
          }
          await q(
            `INSERT INTO santa.participants (exchange_id, email, display_name, preferences)
             VALUES ($1,$2,$3,$4)
             ON CONFLICT (exchange_id, email)
             DO UPDATE SET display_name = EXCLUDED.display_name,
                           preferences = EXCLUDED.preferences`,
            [ex.id, email, parsed.data.displayName, parsed.data.preferences || null]
          );
          res.status(201).json({ exchangeId: ex.id });
        })
      );

      // Full exchange detail (role-aware, confidentiality-enforced)
      app.get(
        '/api/exchanges/:id',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const ex = await getExchange(param(req, 'id'));
          const isOrganizer = ex.organizer_email === email;

          const participants = await q<ParticipantRow & { wishlist_count: string; gift_status: string | null }>(
            `SELECT p.*,
                    (SELECT COUNT(*) FROM santa.wishlist_items w WHERE w.participant_id = p.id) AS wishlist_count,
                    (SELECT a.gift_status FROM santa.assignments a WHERE a.giver_id = p.id) AS gift_status
             FROM santa.participants p
             WHERE p.exchange_id = $1
             ORDER BY p.joined_at ASC`,
            [ex.id]
          );
          const me = participants.find((p) => p.email === email) || null;

          if (!isOrganizer && !me) {
            throw new HttpError(403, 'You are not part of this exchange.');
          }

          // My wishlist
          const myWishlist = me
            ? await q(
                `SELECT id, title, url, notes, created_at AS "createdAt"
                 FROM santa.wishlist_items WHERE participant_id = $1
                 ORDER BY created_at ASC`,
                [me.id]
              )
            : [];

          // Exclusions (organizer only)
          const exclusions = isOrganizer
            ? await q(
                `SELECT x.id, x.giver_id AS "giverId", x.receiver_id AS "receiverId",
                        g.display_name AS "giverName", r.display_name AS "receiverName"
                 FROM santa.exclusions x
                 JOIN santa.participants g ON g.id = x.giver_id
                 JOIN santa.participants r ON r.id = x.receiver_id
                 WHERE x.exchange_id = $1
                 ORDER BY g.display_name`,
                [ex.id]
              )
            : [];

          // My assignment — ONLY ever my own. Organizer included: still only theirs.
          let myAssignment: unknown = null;
          const threads: {
            asSanta: { recipientName: string; messages: unknown[] } | null;
            asGiftee: { messages: unknown[] } | null;
          } = { asSanta: null, asGiftee: null };

          if (ex.status === 'drawn' && me) {
            const asGiver = await q<{
              id: string;
              receiver_id: string;
              gift_status: string;
              recipient_name: string;
              recipient_prefs: string | null;
            }>(
              `SELECT a.id, a.receiver_id, a.gift_status,
                      r.display_name AS recipient_name, r.preferences AS recipient_prefs
               FROM santa.assignments a
               JOIN santa.participants r ON r.id = a.receiver_id
               WHERE a.exchange_id = $1 AND a.giver_id = $2`,
              [ex.id, me.id]
            );
            if (asGiver.length > 0) {
              const a = asGiver[0];
              const recipientWishlist = await q(
                `SELECT id, title, url, notes FROM santa.wishlist_items
                 WHERE participant_id = $1 ORDER BY created_at ASC`,
                [a.receiver_id]
              );
              myAssignment = {
                recipient: {
                  id: a.receiver_id,
                  displayName: a.recipient_name,
                  preferences: a.recipient_prefs,
                },
                recipientWishlist,
                giftStatus: a.gift_status,
              };
              const santaMsgs = await q(
                `SELECT sender, body, created_at AS "createdAt"
                 FROM santa.messages WHERE assignment_id = $1 ORDER BY created_at ASC`,
                [a.id]
              );
              threads.asSanta = {
                recipientName: a.recipient_name,
                messages: santaMsgs,
              };
            }
            // Thread where I am the giftee (my secret santa writes to me, anonymous)
            const asReceiver = await q<{ id: string }>(
              `SELECT id FROM santa.assignments
               WHERE exchange_id = $1 AND receiver_id = $2`,
              [ex.id, me.id]
            );
            if (asReceiver.length > 0) {
              const gifteeMsgs = await q(
                `SELECT sender, body, created_at AS "createdAt"
                 FROM santa.messages WHERE assignment_id = $1 ORDER BY created_at ASC`,
                [asReceiver[0].id]
              );
              threads.asGiftee = { messages: gifteeMsgs };
            }
          }

          res.json({
            exchange: exchangeView(ex),
            isOrganizer,
            me: me
              ? {
                  id: me.id,
                  email: me.email,
                  displayName: me.display_name,
                  preferences: me.preferences,
                }
              : null,
            participants: participants.map((p) => ({
              id: p.id,
              displayName: p.display_name,
              email: isOrganizer || p.email === email ? p.email : null,
              preferences: isOrganizer || p.email === email ? p.preferences : null,
              wishlistCount: Number(p.wishlist_count),
              giftStatus: p.gift_status,
              isMe: p.email === email,
            })),
            exclusions,
            myWishlist,
            myAssignment,
            threads,
          });
        })
      );

      // Update my participant profile (name / preferences)
      const profileSchema = z.object({
        displayName: z.string().trim().min(1).max(80),
        preferences: z.string().trim().max(2000).optional().default(''),
      });
      app.put(
        '/api/exchanges/:id/me',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const parsed = profileSchema.safeParse(req.body);
          if (!parsed.success) throw new HttpError(400, 'Please enter your name.');
          const rows = await q(
            `UPDATE santa.participants SET display_name = $1, preferences = $2
             WHERE exchange_id = $3 AND email = $4 RETURNING id`,
            [parsed.data.displayName, parsed.data.preferences || null, param(req, 'id'), email]
          );
          if (rows.length === 0) throw new HttpError(403, 'You are not part of this exchange.');
          res.json({ ok: true });
        })
      );

      async function requireParticipant(exchangeId: string, email: string): Promise<ParticipantRow> {
        const rows = await q<ParticipantRow>('SELECT * FROM santa.participants WHERE exchange_id = $1 AND email = $2', [
          exchangeId,
          email,
        ]);
        if (rows.length === 0) throw new HttpError(403, 'You are not part of this exchange.');
        return rows[0];
      }

      // Wishlist CRUD (always my own)
      const itemSchema = z.object({
        title: z.string().trim().min(1).max(200),
        url: z.string().trim().max(500).optional().default(''),
        notes: z.string().trim().max(1000).optional().default(''),
      });
      app.post(
        '/api/exchanges/:id/wishlist',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const me = await requireParticipant(param(req, 'id'), email);
          const parsed = itemSchema.safeParse(req.body);
          if (!parsed.success) throw new HttpError(400, 'Please add a title for your gift idea.');
          const [row] = await q(
            `INSERT INTO santa.wishlist_items (participant_id, title, url, notes)
             VALUES ($1,$2,$3,$4)
             RETURNING id, title, url, notes, created_at AS "createdAt"`,
            [me.id, parsed.data.title, parsed.data.url || null, parsed.data.notes || null]
          );
          res.status(201).json(row);
        })
      );
      app.delete(
        '/api/exchanges/:id/wishlist/:itemId',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const me = await requireParticipant(param(req, 'id'), email);
          await q('DELETE FROM santa.wishlist_items WHERE id = $1 AND participant_id = $2', [
            param(req, 'itemId'),
            me.id,
          ]);
          res.status(204).send();
        })
      );

      // Exclusions (organizer only)
      async function requireOrganizer(exchangeId: string, email: string): Promise<ExchangeRow> {
        const ex = await getExchange(exchangeId);
        if (ex.organizer_email !== email) throw new HttpError(403, 'Only the organizer can do that.');
        return ex;
      }
      const exclusionSchema = z.object({
        giverId: z.string().uuid(),
        receiverId: z.string().uuid(),
        mutual: z.boolean().optional().default(false),
      });
      app.post(
        '/api/exchanges/:id/exclusions',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const ex = await requireOrganizer(param(req, 'id'), email);
          if (ex.status === 'drawn')
            throw new HttpError(409, 'Names are already drawn — reset the draw to change exclusions.');
          const parsed = exclusionSchema.safeParse(req.body);
          if (!parsed.success) throw new HttpError(400, 'Pick two different participants.');
          const { giverId, receiverId, mutual } = parsed.data;
          if (giverId === receiverId) throw new HttpError(400, 'An exclusion needs two different people.');
          await q(
            `INSERT INTO santa.exclusions (exchange_id, giver_id, receiver_id)
             VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [ex.id, giverId, receiverId]
          );
          if (mutual) {
            await q(
              `INSERT INTO santa.exclusions (exchange_id, giver_id, receiver_id)
               VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
              [ex.id, receiverId, giverId]
            );
          }
          res.status(201).json({ ok: true });
        })
      );
      app.delete(
        '/api/exchanges/:id/exclusions/:exclusionId',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const ex = await requireOrganizer(param(req, 'id'), email);
          if (ex.status === 'drawn')
            throw new HttpError(409, 'Names are already drawn — reset the draw to change exclusions.');
          await q('DELETE FROM santa.exclusions WHERE id = $1 AND exchange_id = $2', [
            param(req, 'exclusionId'),
            ex.id,
          ]);
          res.status(204).send();
        })
      );

      // Delete an exchange (organizer only) — cascades everything
      app.delete(
        '/api/exchanges/:id',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const ex = await requireOrganizer(param(req, 'id'), email);
          await q('DELETE FROM santa.exchanges WHERE id = $1', [ex.id]);
          res.status(204).send();
        })
      );

      // Run the draw (organizer only)
      app.post(
        '/api/exchanges/:id/draw',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const ex = await requireOrganizer(param(req, 'id'), email);
          if (ex.status === 'drawn') throw new HttpError(409, 'Names have already been drawn for this exchange.');

          const parts = await q<{ id: string }>('SELECT id FROM santa.participants WHERE exchange_id = $1', [ex.id]);
          const exclusions = await q<{ giver_id: string; receiver_id: string }>(
            'SELECT giver_id, receiver_id FROM santa.exclusions WHERE exchange_id = $1',
            [ex.id]
          );

          const result = computeDraw({
            participantIds: parts.map((p) => p.id),
            exclusions: exclusions.map((e) => ({
              giverId: e.giver_id,
              receiverId: e.receiver_id,
            })),
          });

          if (!result.ok) {
            res.status(422).json({ ok: false, reason: result.reason, error: result.reason });
            return;
          }

          // Persist atomically-ish: clear then insert, then flip status.
          await q('DELETE FROM santa.assignments WHERE exchange_id = $1', [ex.id]);
          for (const a of result.assignments) {
            await q(
              `INSERT INTO santa.assignments (exchange_id, giver_id, receiver_id)
               VALUES ($1,$2,$3)`,
              [ex.id, a.giverId, a.receiverId]
            );
          }
          await q(`UPDATE santa.exchanges SET status = 'drawn', drawn_at = NOW() WHERE id = $1`, [ex.id]);
          res.json({ ok: true });
        })
      );

      // Reset the draw (organizer only) — clears assignments & messages
      app.post(
        '/api/exchanges/:id/reset-draw',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const ex = await requireOrganizer(param(req, 'id'), email);
          await q('DELETE FROM santa.assignments WHERE exchange_id = $1', [ex.id]);
          await q(`UPDATE santa.exchanges SET status = 'open', drawn_at = NULL WHERE id = $1`, [ex.id]);
          res.json({ ok: true });
        })
      );

      // Update my gift readiness status (as a giver)
      const statusSchema = z.object({ status: z.enum(GIFT_STATUSES) });
      app.put(
        '/api/exchanges/:id/gift-status',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const me = await requireParticipant(param(req, 'id'), email);
          const parsed = statusSchema.safeParse(req.body);
          if (!parsed.success) throw new HttpError(400, 'Unknown status.');
          const rows = await q(
            `UPDATE santa.assignments SET gift_status = $1
             WHERE exchange_id = $2 AND giver_id = $3 RETURNING id`,
            [parsed.data.status, param(req, 'id'), me.id]
          );
          if (rows.length === 0) throw new HttpError(409, 'You can set gift status once names are drawn.');
          res.json({ ok: true });
        })
      );

      // Anonymous messaging between a santa and their giftee
      const messageSchema = z.object({
        role: z.enum(['santa', 'giftee']),
        body: z.string().trim().min(1).max(1000),
      });
      app.post(
        '/api/exchanges/:id/messages',
        wrap(async (req, res) => {
          const email = emailOf(req);
          const me = await requireParticipant(param(req, 'id'), email);
          const parsed = messageSchema.safeParse(req.body);
          if (!parsed.success) throw new HttpError(400, 'Write a message first.');
          const { role, body } = parsed.data;
          const column = role === 'santa' ? 'giver_id' : 'receiver_id';
          const assignment = await q<{ id: string }>(
            `SELECT id FROM santa.assignments WHERE exchange_id = $1 AND ${column} = $2`,
            [param(req, 'id'), me.id]
          );
          if (assignment.length === 0) throw new HttpError(409, 'Messaging opens once names are drawn.');
          const [row] = await q(
            `INSERT INTO santa.messages (assignment_id, sender, body)
             VALUES ($1,$2,$3)
             RETURNING sender, body, created_at AS "createdAt"`,
            [assignment[0].id, role, body]
          );
          res.status(201).json(row);
        })
      );

      // Error handler for our routes
      app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
        if (res.headersSent) {
          next(err);
          return;
        }
        if (err instanceof HttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        console.error('Unhandled API error:', err);
        res.status(500).json({ error: 'Something went wrong on our end.' });
      });
    });
  },
}).catch(console.error);
