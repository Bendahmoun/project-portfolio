import React from 'react';
import type {Lang} from './storefront';

// Reference photographs are deliberately separate from Product and Variant.
// They have no inventory identifiers, price, or basket actions.
const photographs = [
  {src: new URL('./bouzid-preview-black.png', import.meta.url).href,
    names: {ar: 'سنيكرز بالأسود', fr: 'Baskets noires', en: 'Black sneakers'}},
  {src: new URL('./bouzid-preview-dark-white.png', import.meta.url).href,
    names: {ar: 'سنيكرز داكنة بتفاصيل بيضاء', fr: 'Baskets foncées, détails blancs', en: 'Dark sneakers with white details'}},
  {src: new URL('./bouzid-preview-navy-white.png', import.meta.url).href,
    names: {ar: 'سنيكرز كحلية وبيضاء', fr: 'Baskets bleu marine et blanches', en: 'Navy and white sneakers'}},
];
const copy = {
  ar: {title: 'نظرة على اللي كنوجدو', label: 'معاينة المجموعة', note: 'صور مرجعية فقط. التوفر، الأثمنة والمقاسات باقي ما تأكدو؛ هاد المعاينة ما مفتوحاش للطلب.', badge: 'التوفر غير مؤكد'},
  fr: {title: 'Un aperçu de ce que nous préparons', label: 'Aperçu de collection', note: 'Photos de référence uniquement. Disponibilité, prix et pointures restent à confirmer ; cet aperçu ne peut pas être commandé.', badge: 'Disponibilité non confirmée'},
  en: {title: 'A look at what we’re preparing', label: 'Collection preview', note: 'Reference photos only. Availability, prices and sizes are still unconfirmed; these previews cannot be ordered.', badge: 'Availability unconfirmed'},
};

export function PreviewCollection({lang}: {lang: Lang}) {
  const t = copy[lang];
  return <section className="bc-catalogue bc-preview-collection" id="collection-preview" aria-labelledby="preview-title">
    <div className="bc-section-title"><div><p className="bc-kicker">{t.label}</p><h2 id="preview-title">{t.title}</h2></div></div>
    <p className="bc-preview-note">{t.note}</p>
    <div className="bz-grid">{photographs.map((photo, index) => <figure className="bc-preview-card" key={photo.src}>
      <div className="bc-preview-photo"><img src={photo.src} alt={photo.names[lang]} loading="lazy" decoding="async" /></div>
      <figcaption><span className="bc-preview-reference" dir="ltr">BOUZID / {String(index + 1).padStart(2, '0')}</span><h3>{photo.names[lang]}</h3><span className="bc-preview-badge">{t.badge}</span></figcaption>
    </figure>)}</div>
    <style>{`
      .bc-preview-note{max-width:780px;line-height:1.8;margin:0 0 26px;color:var(--muted,#586b60)}
      .bc-preview-card{margin:0;overflow:hidden;border:1px solid rgba(66,95,78,.13);border-radius:24px;background:#fff}
      .bc-preview-photo{aspect-ratio:1;background:#fff;display:flex;align-items:center;justify-content:center;padding:12px}
      .bc-preview-photo img{width:100%;height:100%;object-fit:contain;display:block}
      .bc-preview-card figcaption{padding:22px}
      .bc-preview-reference{font-size:10px;letter-spacing:.16em;color:#627666}
      .bc-preview-card h3{font-size:19px;font-weight:500;margin:12px 0 18px;line-height:1.5}
      .bc-preview-badge{display:inline-block;background:#edf2e9;color:#3b5748;padding:8px 12px;border-radius:30px;font-size:12px}
      @media(max-width:600px){.bc-preview-card figcaption{padding:18px}.bc-preview-card h3{font-size:17px}.bc-preview-note{font-size:14px}}
    `}</style>
  </section>;
}
