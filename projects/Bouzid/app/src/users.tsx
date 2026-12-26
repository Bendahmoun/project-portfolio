import React, { useEffect, useState } from 'react';
const labels = {
  en: { title: 'Add an account', name: 'Name', email: 'Email', access: 'Access', status: 'Status', add: 'Approve email', main: 'Main administrator — full access', shop: 'Father / shop owner — physical shop only', both: 'Friend / operator — shop + online', hint: 'Approve their email here. They then open Bouzid, choose Create approved account, confirm their email and sign in. Existing accounts can simply sign in. This screen does not send an invitation email. Approval expires after 30 days.', pending: 'Waiting for first sign-in', accounts: 'Accounts', cancel: 'Cancel approval', save: 'Save access', active: 'Active', disabled: 'Disabled', expires: 'Expires', self: 'Your current administrator account', success: 'Email approved. They can now create their account and sign in.', saved: 'Access updated.', cancelled: 'Approval cancelled.', empty: 'No pending approvals.', loading: 'Loading accounts…' },
  ar: { title: 'إضافة حساب', name: 'الاسم', email: 'البريد الإلكتروني', access: 'الصلاحيات', status: 'الحالة', add: 'اعتماد البريد', main: 'المسؤول الرئيسي — جميع الصلاحيات', shop: 'الأب / صاحب المتجر — المتجر فقط', both: 'الصديق / المشغّل — المتجر والإنترنت', hint: 'اعتمد البريد هنا. بعدها يفتح الشخص بوزيد ويختار إنشاء حساب معتمد ثم يؤكد بريده ويسجل الدخول. إذا كان لديه حساب بالفعل، يكفي تسجيل الدخول. هذه الشاشة لا ترسل رسالة دعوة. تنتهي الموافقة بعد 30 يومًا.', pending: 'في انتظار أول دخول', accounts: 'الحسابات', cancel: 'إلغاء الموافقة', save: 'حفظ الصلاحيات', active: 'نشط', disabled: 'معطّل', expires: 'تنتهي', self: 'حسابك الإداري الحالي', success: 'تم اعتماد البريد. يمكنه الآن إنشاء حساب وتسجيل الدخول.', saved: 'تم تحديث الصلاحيات.', cancelled: 'تم إلغاء الموافقة.', empty: 'لا توجد موافقات معلقة.', loading: 'جار تحميل الحسابات…' }
};
export function Users({ lang, api, currentId }: { lang: 'ar' | 'en'; api: (path: string, options?: any) => Promise<any>; currentId: string }) {
  const t = labels[lang], [data, setData] = useState<any>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ displayName: '', email: '', role: 'shop_online_operator' });
  const [edits, setEdits] = useState<Record<string, { role: string; status: string }>>({});
  const workerLabel=lang==='ar'?'عامل — أسعار البيع والمبيعات وطلبات الإضافة':'Worker — selling prices, sold stock and addition requests';
  const roleName = (role: string) => role === 'owner' ? t.main : role === 'shop_owner' ? t.shop : role === 'shop_online_operator' ? t.both : role === 'shop_worker' ? workerLabel : role;
  function choices() { return <><option value="owner">{t.main}</option><option value="shop_owner">{t.shop}</option><option value="shop_online_operator">{t.both}</option><option value="shop_worker">{workerLabel}</option></>; }
  async function load() { const next = await api('/api/users'); setData(next); setEdits({}); }
  useEffect(() => { let live = true; api('/api/users').then(next => { if (live) setData(next); }).catch(e => { if (live) setError(e.message); }); return () => { live = false; }; }, [api]);
  async function act(fn: () => Promise<any>, message: string) { setBusy(true); setError(''); setNotice(''); try { await fn(); await load(); setNotice(message); } catch (e: any) { setError(e.message); } finally { setBusy(false); } }
  return <>
    {error && <p role="alert" className="error banner">{error}</p>}{notice && <p role="status" className="success">{notice}</p>}
    <form className="card form" onSubmit={e => { e.preventDefault(); act(async () => { await api('/api/users/approvals', { method: 'POST', body: JSON.stringify(form) }); setForm({ displayName: '', email: '', role: 'shop_online_operator' }); }, t.success); }}>
      <h2>{t.title}</h2><p className="hint">{t.hint}</p><fieldset disabled={busy}><div className="grid">
        <label>{t.name}<input required maxLength={100} value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })}/></label>
        <label>{t.email}<input required type="email" autoComplete="off" maxLength={254} dir="ltr" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}/></label>
        <label>{t.access}<select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>{choices()}</select></label>
      </div><button type="submit">{t.add}</button></fieldset>
    </form>
    {!data ? <p>{t.loading}</p> : <>
      <section className="card form"><h2>{t.pending}</h2>{!data.approvals.length && <p>{t.empty}</p>}{data.approvals.map((a: any) => <div className="account-row" key={a.id}><div><strong>{a.display_name}</strong><p dir="ltr">{a.email}</p><small>{roleName(a.role_code)} · {t.expires}: {new Date(a.expires_at).toLocaleDateString(lang)}</small></div><button className="danger" disabled={busy} onClick={() => act(() => api('/api/users/approvals/' + a.id, { method: 'DELETE' }), t.cancelled)}>{t.cancel}</button></div>)}</section>
      <section className="card form"><h2>{t.accounts}</h2>{data.users.map((u: any) => {
        const knownRole = u.roles.find((r: string) => ['owner', 'shop_owner', 'shop_online_operator','shop_worker'].includes(r));
        const value = edits[u.id] || { role: knownRole || '', status: u.status === 'active' ? 'active' : 'disabled' };
        return <div className="account-row" key={u.id}><div><strong>{u.display_name}</strong><p dir="ltr">{u.email}</p>{u.id === currentId ? <small>{t.self}</small> : <div className="actions"><label>{t.access}<select disabled={busy} value={value.role} onChange={e => setEdits({ ...edits, [u.id]: { ...value, role: e.target.value } })}>{!knownRole && <option value="">{u.roles.join(', ')}</option>}{choices()}</select></label><label>{t.status}<select disabled={busy} value={value.status} onChange={e => setEdits({ ...edits, [u.id]: { ...value, status: e.target.value } })}><option value="active">{t.active}</option><option value="disabled">{t.disabled}</option></select></label><button disabled={busy || !edits[u.id] || !value.role} onClick={() => act(() => api('/api/users/' + u.id, { method: 'PATCH', body: JSON.stringify(value) }), t.saved)}>{t.save}</button></div>}</div></div>;
      })}</section>
    </>}
  </>;
}
