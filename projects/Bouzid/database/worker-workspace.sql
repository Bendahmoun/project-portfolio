-- Bouzid worker workspace: private API-backed approval queue and least-privilege role.
create table bouzid.worker_requests (
 id uuid primary key,
 kind text not null check (kind in ('product','receipt')),
 payload jsonb not null check (jsonb_typeof(payload)='object' and payload->>'kind'=kind),
 status text not null default 'pending' check (status in ('pending','approved','rejected')),
 created_by uuid not null references bouzid.app_users(id),
 created_at timestamptz not null default now(),
 reviewed_by uuid references bouzid.app_users(id),
 reviewed_at timestamptz,
 review_note text not null default '' check (length(review_note)<=500),
 result jsonb,
 check ((status='pending' and reviewed_by is null and reviewed_at is null and result is null)
     or (status<>'pending' and reviewed_by is not null and reviewed_at is not null and result is not null))
);
create index worker_requests_by_staff on bouzid.worker_requests(created_by,created_at desc);
create index worker_requests_waiting on bouzid.worker_requests(created_at desc) where status='pending';
alter table bouzid.worker_requests enable row level security;
revoke all on bouzid.worker_requests from public,anon,authenticated;
insert into bouzid.roles(code,name_ar,name_fr,name_en) values('shop_worker','عامل المتجر','Employé du magasin','Shop worker') on conflict(code) do nothing;
insert into bouzid.permissions(code,description) values
 ('worker.read','Read selling prices and shop stock without cost data'),
 ('worker.sell','Record sold quantities from available shop stock'),
 ('worker.submit','Submit new products and incoming stock for approval'),
 ('worker.approve','Approve or reject worker additions') on conflict(code) do nothing;
insert into bouzid.role_permissions(role_id,permission_id)
 select r.id,p.id from bouzid.roles r cross join bouzid.permissions p
 where (r.code='shop_worker' and p.code in ('worker.read','worker.sell','worker.submit'))
    or (r.code in ('owner','shop_owner','shop_online_operator') and p.code in ('worker.read','worker.sell','worker.submit','worker.approve'))
    or (r.code='provider' and p.code in ('worker.read','worker.approve'))
 on conflict do nothing;
alter table bouzid.account_approvals drop constraint account_approvals_role_code_check;
alter table bouzid.account_approvals add constraint account_approvals_role_code_check check(role_code in ('owner','shop_owner','shop_online_operator','shop_worker'));
