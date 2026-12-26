import React, { useEffect, useRef, useState } from 'react';
import { PhotoError, preparePhoto } from './photo-resize';
const labels = {
    en: { add: 'Add product', edit: 'Edit product', search: 'Search code or product name…', empty: 'No products yet. Add your first model.', model: 'Product details', sku: 'Product code / SKU', nameAr: 'Arabic name', nameEn: 'English name', category: 'Category code', categoryAr: 'Category in Arabic', categoryEn: 'Category in English', brand: 'Brand', descriptionAr: 'Arabic description', descriptionEn: 'English description', status: 'Status', draft: 'Draft', active: 'Active', out_of_stock: 'Out of stock', archived: 'Archived', photos: 'Product photos', photoHint: 'Any phone photo · resized automatically · 20 photos maximum', addPhotos: 'Add photos', main: 'Main photo', makeMain: 'Set as main', remove: 'Remove', variants: 'Colors & sizes', variantHint: 'Each row is a size/color under this model. Initial stock is received into Main Shop. Existing stock is read-only here.', color: 'Color', size: 'Size', system: 'System', cost: 'Cost (MAD)', price: 'Selling price (MAD)', stock: 'Initial stock', available: 'Available', onHand: 'On hand', reserved: 'Reserved', allocated: 'Allocated', addVariant: 'Add variant', save: 'Save product', saving: 'Saving…', cancel: 'Close editor', bulkCost: 'Cost for all sizes/colors (MAD)', applyCost: 'Apply cost to all sizes/colors', bulkPrice: 'Selling price for all sizes/colors (MAD)', applyPrice: 'Apply selling price to all sizes/colors', bulkHint: 'Applies to all non-archived variants of this product. You can adjust individual prices afterward. Save product to keep changes.', defaults: 'Defaults for new variants', p_draft: 'Hidden from website (draft)', p_active: 'Shown on website', p_out_of_stock: 'Hidden from website (out of stock)', p_archived: 'Archived (hidden, history kept)', b_draft: 'Hidden', b_active: 'On website', b_out_of_stock: 'Hidden · out of stock', b_archived: 'Archived', websiteHint: 'Only products set to "Shown on website" appear on bouzid.online. Sizes with a selling price of 0 stay hidden.', moveLeft: 'Move left', moveRight: 'Move right', needsInternet: 'Needs internet', deleteProduct: 'Delete product', deleteConfirm: 'Click again to delete permanently', deleteHint: 'Delete is only for mistakes: products that never had stock, sales or requests. Otherwise choose Archived.', saved: 'Product saved.', partial: 'Product saved. Some photos are pending; retry Save product.', noPhotos: 'No photos', variantCount: 'variants', stockUnits: 'units available', stockNote: 'Initial stock is a receipt, not a stock overwrite.', archiveHint: 'Archive an existing variant to preserve its history.', codeHint: 'Variant reference uses product code + color + size.', required: 'Please complete the required fields.', imageError: 'Choose photo files (JPEG, PNG or WebP) up to 60 MB.', imageUnreadable: 'This photo could not be opened. If it is a HEIC photo, set the phone camera to save JPEG, or share it as JPEG.', preparing: 'Preparing photos…', tooMany: 'Maximum 20 photos.', view: 'Variants', none: 'No matches', existingCategory: 'Existing category names are shared across products.', permission: 'Catalog editing is unavailable for this account.' },
    ar: { add: 'إضافة منتج', edit: 'تعديل المنتج', search: 'ابحث بالرمز أو اسم المنتج…', empty: 'لا توجد منتجات بعد. أضف أول موديل.', model: 'بيانات المنتج', sku: 'رمز المنتج / SKU', nameAr: 'الاسم بالعربية', nameEn: 'الاسم بالإنجليزية', category: 'رمز الفئة', categoryAr: 'الفئة بالعربية', categoryEn: 'الفئة بالإنجليزية', brand: 'العلامة التجارية', descriptionAr: 'الوصف بالعربية', descriptionEn: 'الوصف بالإنجليزية', status: 'الحالة', draft: 'مسودة', active: 'نشط', out_of_stock: 'نفد المخزون', archived: 'مؤرشف', photos: 'صور المنتج', photoHint: 'أي صورة من الهاتف · يتم تصغيرها تلقائياً · 20 صورة كحد أقصى', addPhotos: 'إضافة صور', main: 'الصورة الرئيسية', makeMain: 'تعيين كرئيسية', remove: 'إزالة', variants: 'الألوان والمقاسات', variantHint: 'كل صف مقاس ولون من نفس الموديل. يُستلم المخزون الأولي في المحل الرئيسي. لا يُعدّل المخزون الحالي من هنا.', color: 'اللون', size: 'المقاس', system: 'النظام', cost: 'التكلفة (درهم)', price: 'ثمن البيع (درهم)', stock: 'المخزون الأولي', available: 'المتاح', onHand: 'الموجود', reserved: 'المحجوز', allocated: 'المخصص', addVariant: 'إضافة مقاس / لون', save: 'حفظ المنتج', saving: 'جارٍ الحفظ…', cancel: 'إغلاق المحرر', bulkCost: 'تكلفة جميع المقاسات والألوان (درهم)', applyCost: 'تطبيق التكلفة على جميع المقاسات والألوان', bulkPrice: 'ثمن بيع جميع المقاسات والألوان (درهم)', applyPrice: 'تطبيق ثمن البيع على جميع المقاسات والألوان', bulkHint: 'يُطبّق على المقاسات والألوان غير المؤرشفة لهذا المنتج. يمكنك تعديل ثمن كل صف بعد ذلك. احفظ المنتج لتثبيت التغييرات.', defaults: 'القيم الافتراضية للمقاسات الجديدة', p_draft: 'مخفي من الموقع (مسودة)', p_active: 'معروض في الموقع', p_out_of_stock: 'مخفي من الموقع (نفد المخزون)', p_archived: 'مؤرشف (مخفي، السجل محفوظ)', b_draft: 'مخفي', b_active: 'في الموقع', b_out_of_stock: 'مخفي · نفد', b_archived: 'مؤرشف', websiteHint: 'تظهر في bouzid.online فقط المنتجات المضبوطة على "معروض في الموقع". المقاسات التي ثمن بيعها 0 تبقى مخفية.', moveLeft: 'تحريك لليسار', moveRight: 'تحريك لليمين', needsInternet: 'يحتاج إنترنت', deleteProduct: 'حذف المنتج', deleteConfirm: 'اضغط مرة أخرى للحذف النهائي', deleteHint: 'الحذف للأخطاء فقط: منتجات لم يكن لها مخزون أو مبيعات أو طلبات. وإلا اختر مؤرشف.', saved: 'تم حفظ المنتج.', partial: 'حُفظ المنتج، لكن بعض الصور لم تُرفع. أعد الضغط على حفظ المنتج.', noPhotos: 'بدون صور', variantCount: 'مقاسات وألوان', stockUnits: 'وحدات متاحة', stockNote: 'المخزون الأولي يُسجّل كاستلام، ولا يستبدل المخزون الحالي.', archiveHint: 'أرشف المقاس الحالي للحفاظ على سجله.', codeHint: 'مرجع المقاس يتكون من رمز المنتج واللون والمقاس.', required: 'يرجى إكمال الحقول المطلوبة.', imageError: 'اختر صوراً (JPEG أو PNG أو WebP) حتى 60 ميغابايت.', imageUnreadable: 'تعذر فتح هذه الصورة. إذا كانت بصيغة HEIC، اضبط كاميرا الهاتف على JPEG أو شاركها بصيغة JPEG.', preparing: 'جارٍ تجهيز الصور…', tooMany: '20 صورة كحد أقصى.', view: 'المقاسات', none: 'لا توجد نتائج', existingCategory: 'أسماء الفئات الحالية مشتركة بين المنتجات.', permission: 'هذا الحساب لا يملك صلاحية تعديل المنتجات.' }
};
const statuses = ['draft', 'active', 'out_of_stock', 'archived'];
const variantStatuses = statuses.slice(1);
function fromProduct(p: any) {
    return { sku: p?.sku || '', nameAr: p?.name_ar || '', nameEn: p?.name_en || '', categoryCode: p?.category_code || '', categoryAr: p?.category_ar || '', categoryEn: p?.category_en || '', brand: p?.brand || 'Bouzid', descriptionAr: p?.description_ar || '', descriptionEn: p?.description_en || '', status: p?.status || 'draft', variants: p?.variants?.map((v: any) => ({ id: v.id, color: v.color, size: v.size_label, sizeSystem: v.size_system, cost: Number(v.current_cost || 0), price: Number(v.selling_price || 0), stock: 0, status: v.status, available: v.available, on_hand: v.on_hand, reserved: v.reserved, allocated: v.allocated })) || [{ color: '', size: '', sizeSystem: 'EU', cost: 0, price: 0, stock: 0, status: 'active' }] };
}
export function Products({ rows, lang, api, refresh, canWrite, direct, afterDirect, online = true }: any) {
    const t: any = labels[lang as 'ar' | 'en'];
    const [editing, setEditing] = useState<any>(undefined), [query, setQuery] = useState(''), [expanded, setExpanded] = useState<string | null>(null);
    const filtered = rows.filter((p: any) => `${p.sku} ${p.name_ar || ''} ${p.name_en || ''}`.toLowerCase().includes(query.toLowerCase()));
    return <>
  <div className="catalog-toolbar"><input aria-label={t.search} placeholder={t.search} value={query} onChange={e => setQuery(e.target.value)}/>{canWrite && <button onClick={() => setEditing(null)}>+ {t.add}</button>}</div>
  {editing !== undefined && <ProductEditor key={editing?.id || 'new'} product={editing} lang={lang} api={api} refresh={refresh} direct={direct || api} afterDirect={afterDirect || refresh} online={online} close={() => setEditing(undefined)}/>}
  {!rows.length ? <div className="card empty">{t.empty}</div> : !filtered.length ? <div className="card empty">{t.none}</div> : <div className="product-grid">{filtered.map((p: any) => {
                const live = p.variants.filter((v: any) => v.status !== 'archived');
                return <article className="card product-card" key={p.id}>
    <div className="cover">{p.media[0] ? <img src={p.media[0].url} alt={lang === 'ar' ? p.name_ar : p.name_en || p.sku} loading="lazy"/> : <span>{t.noPhotos}</span>}<span className={`badge ${p.status}`}>{p.pending ? (lang==='ar'?'بانتظار المزامنة':'Pending sync') : t['b_' + p.status]}</span></div>
    <div className="product-info"><small dir="ltr">{p.sku} · {p.brand}</small><h3 dir="auto">{(lang === 'ar' ? p.name_ar : p.name_en) || p.sku}</h3><p>{live.length} {t.variantCount} · {live.reduce((sum: number, v: any) => sum + v.available, 0)} {t.stockUnits}</p><div className="actions"><button className="secondary" onClick={() => setExpanded(expanded === p.id ? null : p.id)}>{t.view}</button>{canWrite && !p.pending && <button onClick={() => setEditing(p)}>{t.edit}</button>}</div></div>
    {expanded === p.id && <div className="table"><table><thead><tr><th>{t.color}</th><th>{t.size}</th><th>{t.price}</th><th>{t.available}</th><th>{t.status}</th></tr></thead><tbody>{p.variants.map((v: any) => <tr key={v.id}><td dir="auto">{v.color}</td><td dir="ltr">{v.size_system} {v.size_label}</td><td>{v.selling_price}</td><td>{v.available}</td><td>{t[v.status]}</td></tr>)}</tbody></table></div>}
   </article>;
            })}</div>}
 </>;
}
function ProductEditor({ product, lang, api, refresh, close, direct, afterDirect, online }: any) {
    const t: any = labels[lang as 'ar' | 'en'];
    const [id, setId] = useState(product?.id), [f, setF] = useState<any>(() => fromProduct(product)), [command, setCommand] = useState(() => crypto.randomUUID());
    const [options, setOptions] = useState<any>({ categories: [], brands: [] }), [media, setMedia] = useState<any[]>(product?.media || []), [confirmDelete, setConfirmDelete] = useState(false), [pending, setPending] = useState<any[]>([]), [primary, setPrimary] = useState<string | null>(null);
    const [defaults, setDefaults] = useState({ cost: 0, price: 0 }), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
    useEffect(() => { api('/api/catalog/options').then(setOptions).catch((e: any) => setError(e.message)); }, []);
    // Object URLs are released on removal, successful upload and editor close.
    const urls = useRef(new Set<string>());
    useEffect(() => () => { urls.current.forEach(url => URL.revokeObjectURL(url)); }, []);
    const change = (k: string, v: any) => { setF((old: any) => ({ ...old, [k]: v })); setCommand(crypto.randomUUID()); setNotice(''); };
    const [bulkPrices, setBulkPrices] = useState({ cost: '', price: '' });
    const validBulkPrice = (k: 'cost' | 'price') => {
        const value = Number(bulkPrices[k]);
        return bulkPrices[k].trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 9999999999.99 && Math.abs(value * 100 - Math.round(value * 100)) < 0.0001;
    };
    const applyPrice = (k: 'cost' | 'price') => {
        if (!validBulkPrice(k)) return;
        const value = Number(bulkPrices[k]);
        change('variants', f.variants.map((v: any) => v.status === 'archived' ? v : { ...v, [k]: value }));
        setDefaults(old => ({ ...old, [k]: value }));
    };
    const variant = (i: number, k: string, v: any) => change('variants', f.variants.map((row: any, j: number) => j === i ? { ...row, [k]: v } : row));
    const field = (key: string, label: string, opts: any = {}) => <label>{label}<input required={opts.required !== false} dir={opts.dir || 'auto'} {...opts} value={f[key]} onChange={e => change(key, e.target.value)}/></label>;
    async function addFiles(files: FileList | null) {
        if (!files)
            return;
        const list = Array.from(files);
        if (media.length + pending.length + list.length > 20) {
            setError(t.tooMany);
            return;
        }
        setError('');
        setNotice(t.preparing);
        setBusy(true);
        try {
            // Shrink every photo first; nothing is added unless all of them worked.
            const ready: File[] = [];
            for (const file of list)
                ready.push(await preparePhoto(file));
            setPending(old => [...old, ...ready.map(file => { const url = URL.createObjectURL(file); urls.current.add(url); return { file, id: crypto.randomUUID(), url }; })]);
        }
        catch (e) {
            setError(e instanceof PhotoError && e.reason === 'unreadable' ? t.imageUnreadable : t.imageError);
        }
        finally {
            setNotice('');
            setBusy(false);
        }
    }
    function moved<T extends { id: string }>(list: T[], itemId: string, step: number) {
        const from = list.findIndex(x => x.id === itemId), to = from + step;
        if (from < 0 || to < 0 || to >= list.length)
            return list;
        const next = [...list];
        [next[from], next[to]] = [next[to], next[from]];
        return next;
    }
    async function movePhoto(itemId: string, step: number, local: boolean) {
        if (local) {
            setPending(old => moved(old, itemId, step));
            return;
        }
        const next = moved(media, itemId, step);
        if (next === media)
            return;
        const before = media;
        setMedia(next);
        setBusy(true);
        setError('');
        try {
            await direct(`/api/catalog/products/${id}/media-order`, { method: 'PUT', body: JSON.stringify({ ids: next.map((m: any) => m.id) }) });
            await afterDirect();
        }
        catch (e: any) {
            setMedia(before);
            setError(e.message);
        }
        finally {
            setBusy(false);
        }
    }
    async function removeProduct() {
        if (!confirmDelete) {
            setConfirmDelete(true);
            return;
        }
        setBusy(true);
        setError('');
        try {
            await direct(`/api/catalog/products/${id}`, { method: 'DELETE' });
            await afterDirect();
            close();
        }
        catch (e: any) {
            setConfirmDelete(false);
            setError(e.message);
        }
        finally {
            setBusy(false);
        }
    }
    async function mediaAction(action: () => Promise<any>) { setBusy(true); setError(''); try {
        await action();
        const rows = await api('/api/catalog/products');
        setMedia(rows.find((p: any) => p.id === id)?.media || []);
        await refresh();
    }
    catch (e: any) {
        setError(e.message);
    }
    finally {
        setBusy(false);
    } }
    async function save(e: React.FormEvent) {
        e.preventDefault();
        if (busy)
            return;
        setBusy(true);
        setError('');
        setNotice('');
        let saved = false, savedId = id;
        try {
            const payload = { ...f, commandId: command, variants: f.variants.map(({ available, on_hand, reserved, allocated, ...v }: any) => v) };
            const result = await api(id ? `/api/catalog/products/${id}` : '/api/catalog/products', { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload) });
            if (result.queued) {
                for (const p of pending) await api(`/api/catalog/products/${result.productId}/media`, {method:'POST',body:p.file,headers:{'Content-Type':p.file.type,'X-Image-Id':p.id}});
                if(primary) await api(`/api/catalog/products/${result.productId}/media/${primary}/primary`,{method:'PATCH'});
                await refresh(); close(); return;
            }
            saved = true;
            savedId = result.productId;
            setId(result.productId);
            setCommand(crypto.randomUUID());
            setF((old: any) => ({ ...old, variants: old.variants.map((v: any, i: number) => ({ ...v, id: result.variantIds[i], stock: 0 })) }));
            const rows = await api('/api/catalog/products');
            const current = rows.find((p: any) => p.id === result.productId);
            if (!current)
                throw new Error('Saved product could not be reloaded');
            setF(fromProduct(current));
            setMedia(current.media);
            for (const p of pending) {
                await api(`/api/catalog/products/${result.productId}/media`, { method: 'POST', body: p.file, headers: { 'Content-Type': p.file.type, 'X-Image-Id': p.id } });
                setPending(old => old.filter(n => n.id !== p.id));
            }
            if (primary) {
                await api(`/api/catalog/products/${result.productId}/media/${primary}/primary`, { method: 'PATCH' });
                setPrimary(null);
            }
            const updated = await api('/api/catalog/products');
            setMedia(updated.find((p: any) => p.id === result.productId)?.media || []);
            setNotice(t.saved);
            await refresh();
        }
        catch (e: any) {
            setError(`${saved ? t.partial + ' ' : ''}${e.message}`);
            if (saved)
                try {
                    const rows = await api('/api/catalog/products');
                    const current = rows.find((p: any) => p.id === savedId);
                    if (current) {
                        setF(fromProduct(current));
                        setMedia(current.media);
                    }
                    await refresh();
                }
                catch { /* Keep saved IDs and pending photos for a later retry. */ }
        }
        finally {
            setBusy(false);
        }
    }
    return <form className="card editor" onSubmit={save}>
  <div className="section-title"><h2>{id ? t.edit : t.add}</h2><button type="button" className="secondary" disabled={busy} onClick={close}>{t.cancel}</button></div>
  <fieldset disabled={busy}><legend>{t.model}</legend><div className="grid">
   {field('sku', t.sku, { dir: 'ltr', maxLength: 200 })}{field('nameAr', t.nameAr, { dir: 'rtl', maxLength: 200 })}{field('nameEn', t.nameEn, { dir: 'ltr', maxLength: 200 })}
   <label>{t.category}<input required list="category-options" value={f.categoryCode} onChange={e => { const c = options.categories.find((c: any) => c.code === e.target.value); setF((old: any) => ({ ...old, categoryCode: e.target.value, categoryAr: c?.name_ar || '', categoryEn: c?.name_en || '' })); setCommand(crypto.randomUUID()); }}/><datalist id="category-options">{options.categories.map((c: any) => <option key={c.id} value={c.code}>{(lang === 'ar' ? c.name_ar : c.name_en) || c.code}</option>)}</datalist></label>
   {field('categoryAr', t.categoryAr, { dir: 'rtl', readOnly: !!options.categories.find((c: any) => c.code === f.categoryCode)?.name_ar })}{field('categoryEn', t.categoryEn, { dir: 'ltr', readOnly: !!options.categories.find((c: any) => c.code === f.categoryCode)?.name_en })}
   <label>{t.brand}<input required list="brand-options" value={f.brand} onChange={e => change('brand', e.target.value)}/><datalist id="brand-options">{options.brands.map((b: any) => <option key={b.id} value={b.name}/>)}</datalist></label>
   <label>{t.status}<select value={f.status} onChange={e => change('status', e.target.value)}>{statuses.map(s => <option key={s} value={s}>{t['p_' + s]}</option>)}</select><small>{t.websiteHint}</small></label>
  </div><p className="hint">{t.existingCategory}</p><div className="description-grid"><label>{t.descriptionAr}<textarea dir="rtl" value={f.descriptionAr} onChange={e => change('descriptionAr', e.target.value)}/></label><label>{t.descriptionEn}<textarea dir="ltr" value={f.descriptionEn} onChange={e => change('descriptionEn', e.target.value)}/></label></div></fieldset>
  <fieldset disabled={busy}><legend>{t.photos}</legend><p className="hint">{t.photoHint}</p><label className="file-button">+ {t.addPhotos}<input type="file" accept="image/*" multiple onChange={e => { addFiles(e.target.files); e.target.value = ''; }}/></label>
   <div className="photo-grid">{[...media, ...pending].map(m => { const local = pending.some(p => p.id === m.id); const isMain = primary ? primary === m.id : !!m.is_primary || (!media.length && pending[0]?.id === m.id); return <div className={`photo ${isMain ? 'primary' : ''}`} key={m.id}><img src={m.url} alt={f.nameAr || f.nameEn || t.photos}/>{isMain && <span className="photo-label">{t.main}</span>}<div className="actions">{(local ? pending.length : media.length) > 1 && <><button type="button" className="secondary" aria-label={t.moveLeft} title={!local && !online ? t.needsInternet : t.moveLeft} disabled={!local && !online} onClick={() => movePhoto(m.id, lang === 'ar' ? 1 : -1, local)}>←</button><button type="button" className="secondary" aria-label={t.moveRight} title={!local && !online ? t.needsInternet : t.moveRight} disabled={!local && !online} onClick={() => movePhoto(m.id, lang === 'ar' ? -1 : 1, local)}>→</button></>}<button type="button" className="secondary" onClick={() => local ? setPrimary(m.id) : mediaAction(() => api(`/api/catalog/products/${id}/media/${m.id}/primary`, { method: 'PATCH' }))}>{t.makeMain}</button><button type="button" className="danger" onClick={() => { if (primary === m.id)
        setPrimary(null); if (local)
        setPending(old => old.filter(p => p.id !== m.id));
    else
        mediaAction(() => api(`/api/catalog/products/${id}/media/${m.id}`, { method: 'DELETE' })); }}>{t.remove}</button></div></div>; })}</div>
  </fieldset>
  <fieldset disabled={busy}><legend>{t.variants}</legend><p className="hint">{t.variantHint}</p><div className="defaults"><span>{t.defaults}</span>{(['cost', 'price'] as const).map(k => <label key={k}>{t[k]}<input type="number" min="0" step="0.01" value={defaults[k]} onChange={e => setDefaults({ ...defaults, [k]: Number(e.target.value) })}/></label>)}</div>
   {(['cost', 'price'] as const).map(k => <div className="defaults" key={k}><label>{k === 'cost' ? t.bulkCost : t.bulkPrice}<input type="number" min="0" max="9999999999.99" step="0.01" value={bulkPrices[k]} onChange={e => setBulkPrices(old => ({ ...old, [k]: e.target.value }))}/></label><button type="button" className="secondary" disabled={!validBulkPrice(k)} onClick={() => applyPrice(k)}>{k === 'cost' ? t.applyCost : t.applyPrice}</button></div>)}<p className="hint">{t.bulkHint}</p>
   <div className="variant-list">{f.variants.map((v: any, i: number) => <div className="variant-row" key={v.id || i}><div className="variant-fields"><label>{t.color}<input required value={v.color} dir="auto" onChange={e => variant(i, 'color', e.target.value)}/></label><label>{t.size}<input required value={v.size} dir="ltr" onChange={e => variant(i, 'size', e.target.value)}/></label><label>{t.system}<select value={v.sizeSystem} onChange={e => variant(i, 'sizeSystem', e.target.value)}>{['EU', 'UK', 'US'].map(s => <option key={s}>{s}</option>)}</select></label>{(['cost', 'price'] as const).map(k => <label key={k}>{t[k]}<input required type="number" min="0" max="9999999999.99" step="0.01" value={v[k]} onChange={e => variant(i, k, Number(e.target.value))}/></label>)}<label>{v.id ? t.available : t.stock}<input required type="number" min="0" step="1" value={v.id ? v.available : v.stock} readOnly={!!v.id} onChange={e => variant(i, 'stock', Number(e.target.value))}/></label><label>{t.status}<select value={v.status} onChange={e => variant(i, 'status', e.target.value)}>{variantStatuses.map(s => <option key={s} value={s}>{t[s]}</option>)}</select></label></div><small>{v.id ? `${t.onHand}: ${v.on_hand} · ${t.reserved}: ${v.reserved} · ${t.allocated}: ${v.allocated}` : t.stockNote}</small>{!v.id && f.variants.length > 1 && <button type="button" className="danger" onClick={() => change('variants', f.variants.filter((_: any, j: number) => j !== i))}>{t.remove}</button>}</div>)}</div>
   <button type="button" className="secondary" onClick={() => change('variants', [...f.variants, { color: '', size: '', sizeSystem: 'EU', cost: defaults.cost, price: defaults.price, stock: 0, status: 'active' }])}>+ {t.addVariant}</button><p className="hint">{t.archiveHint} {t.codeHint}</p>
  </fieldset>
  {error && <p role="alert" className="error banner">{error}</p>}{notice && <p role="status" className="success">{notice}</p>}
  <div className="save-bar">{id && <button type="button" className="danger" disabled={busy || !online} title={online ? t.deleteHint : t.needsInternet} onClick={removeProduct}>{confirmDelete ? t.deleteConfirm : t.deleteProduct}</button>}<button disabled={busy} type="submit">{busy ? t.saving : t.save}</button></div>{id && confirmDelete && <p className="hint">{t.deleteHint}</p>}
 </form>;
}
