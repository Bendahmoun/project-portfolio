import type express from 'express';
import { z } from 'zod';
export const accountRole = z.enum(['owner', 'shop_owner', 'shop_online_operator', 'shop_worker']);
const invitation = z.object({ email: z.string().trim().email().max(254).transform(s => s.toLowerCase()), displayName: z.string().trim().min(1).max(100), role: accountRole });
const change = z.object({ role: accountRole, status: z.enum(['active', 'disabled']) });
const uuid = z.string().uuid();
type DB = any;
const lock = (tx: DB) => tx`select pg_advisory_xact_lock(164247, 1)`;
async function assertManager(tx: DB, id: string) {
  const [manager] = await tx`select au.id from bouzid.app_users au
    join bouzid.user_roles ur on ur.user_id=au.id
    join bouzid.role_permissions rp on rp.role_id=ur.role_id
    join bouzid.permissions p on p.id=rp.permission_id
    where au.id=${id}::uuid and au.status='active' and p.code='users.manage' limit 1`;
  if (!manager) throw new Error('Administrator access has changed. Sign in again.');
}
// Email and confirmation are obtained from Auth.getUser, never client metadata.
export async function claimApprovedAccount(db: DB, user: { id: string; email?: string; email_confirmed_at?: string }) {
  if (!user.email || !user.email_confirmed_at) return;
  const known = await db`select id from bouzid.app_users where auth_user_id=${user.id}::uuid`;
  if (known.length) return;
  await db.begin(async (tx: DB) => {
    await lock(tx);
    const existing = await tx`select id from bouzid.app_users where auth_user_id=${user.id}::uuid`;
    if (existing.length) return;
    const [pending] = await tx`select id,display_name,role_code from bouzid.account_approvals
      where email=${user.email!.trim().toLowerCase()} and status='pending' and expires_at>now() for update`;
    if (!pending) return;
    const role = accountRole.parse(pending.role_code);
    const [created] = await tx`insert into bouzid.app_users(auth_user_id,display_name,status)
      values(${user.id}::uuid,${pending.display_name},'active') returning id`;
    await tx`insert into bouzid.user_roles(user_id,role_id) select ${created.id}::uuid,id from bouzid.roles where code=${role}`;
    await tx`update bouzid.account_approvals set status='accepted',accepted_by=${created.id}::uuid,accepted_at=now() where id=${pending.id}::uuid`;
  });
}
export function installUsers(app: express.Express, db: DB, requirePermission: (code: string) => express.RequestHandler) {
  const guard = requirePermission('users.manage');
  app.get('/api/users', guard, async (_req, res) => {
    const users = await db`select au.id,au.display_name,au.status,u.email,
      coalesce(array_agg(r.code) filter(where r.code is not null),'{}') as roles
      from bouzid.app_users au join auth.users u on u.id=au.auth_user_id
      left join bouzid.user_roles ur on ur.user_id=au.id left join bouzid.roles r on r.id=ur.role_id
      group by au.id,u.email order by au.created_at`;
    const approvals = await db`select id,email,display_name,role_code,expires_at from bouzid.account_approvals where status='pending' order by created_at desc`;
    res.json({ users, approvals });
  });
  app.post('/api/users/approvals', guard, async (req, res) => {
    try {
      const x = invitation.parse(req.body);
      const result = await db.begin(async (tx: DB) => {
        await lock(tx); await assertManager(tx, req.actor!.id);
        const existing = await tx`select au.id from bouzid.app_users au join auth.users u on u.id=au.auth_user_id where lower(u.email)=${x.email}`;
        if (existing.length) throw new Error('This email already has an account. Edit its access in the account list.');
        const pending = await tx`select id from bouzid.account_approvals where email=${x.email} and status='pending' and expires_at>now()`;
        if (pending.length) throw new Error('This email already has a pending approval. Cancel it before changing access.');
        await tx`update bouzid.account_approvals set status='revoked' where email=${x.email} and status='pending'`;
        const [r] = await tx`insert into bouzid.account_approvals(email,display_name,role_code,created_by)
          values(${x.email},${x.displayName},${x.role},${req.actor!.id}::uuid) returning id,email,expires_at`;
        return r;
      });
      res.status(201).json(result);
    } catch (e: any) { res.status(400).json({ error: e instanceof z.ZodError ? 'Enter a valid name, email and access level.' : e.message }); }
  });
  app.delete('/api/users/approvals/:id', guard, async (req, res) => {
    try {
      const id = uuid.parse(req.params.id);
      await db.begin(async (tx: DB) => {
        await lock(tx); await assertManager(tx, req.actor!.id);
        await tx`update bouzid.account_approvals set status='revoked' where id=${id}::uuid and status='pending'`;
      });
      res.json({ ok: true });
    } catch (e: any) { res.status(400).json({ error: e instanceof z.ZodError ? 'Invalid approval.' : e.message }); }
  });
  app.patch('/api/users/:id', guard, async (req, res) => {
    try {
      const id = uuid.parse(req.params.id), x = change.parse(req.body);
      if (id === req.actor!.id) return res.status(400).json({ error: 'You cannot change your own access here.' });
      await db.begin(async (tx: DB) => {
        await lock(tx); await assertManager(tx, req.actor!.id);
        const [target] = await tx`select id from bouzid.app_users where id=${id}::uuid for update`;
        if (!target) throw new Error('Account not found.');
        if (x.status !== 'active' || x.role !== 'owner') {
          const [remaining] = await tx`select count(distinct au.id)::int as count from bouzid.app_users au
            join bouzid.user_roles ur on ur.user_id=au.id join bouzid.roles r on r.id=ur.role_id
            where au.id<>${id}::uuid and au.status='active' and r.code='owner'`;
          if (!remaining?.count) throw new Error('At least one active main administrator must remain.');
        }
        await tx`delete from bouzid.user_roles where user_id=${id}::uuid`;
        await tx`insert into bouzid.user_roles(user_id,role_id) select ${id}::uuid,id from bouzid.roles where code=${x.role}`;
        await tx`update bouzid.app_users set status=${x.status},updated_at=now() where id=${id}::uuid`;
      });
      res.json({ ok: true });
    } catch (e: any) { res.status(400).json({ error: e instanceof z.ZodError ? 'Invalid account change.' : e.message }); }
  });
}
