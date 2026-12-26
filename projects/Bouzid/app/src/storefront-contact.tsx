import React from 'react';
import {MessageCircle, Phone} from 'lucide-react';
import {contact} from './contact-config';
import './storefront-contact.css';

type Lang = 'ar' | 'fr' | 'en';
const digits = (v: string) => v.replace(/\D/g, '');
const handle = (v: string) => v.trim().replace(/^@/, '').replace(/[^\w.\-]/g, '');
const label = {
  ar: {wa: 'واتساب', call: 'اتصل بنا', msg: 'سلام، بغيت نسول على الأحذية ديالكم.'},
  fr: {wa: 'WhatsApp', call: 'Appeler', msg: 'Bonjour, j’ai une question sur vos chaussures.'},
  en: {wa: 'WhatsApp', call: 'Call us', msg: 'Hello, I have a question about your shoes.'},
};

export function hasContact() {
  return Boolean(digits(contact.whatsapp) || digits(contact.phone) || handle(contact.instagram) || handle(contact.facebook) || handle(contact.tiktok));
}

export function ContactLinks({lang}: {lang: Lang}) {
  const t = label[lang];
  const wa = digits(contact.whatsapp);
  const ph = digits(contact.phone);
  const ig = handle(contact.instagram);
  const fb = handle(contact.facebook);
  const tt = handle(contact.tiktok);
  if (!(wa || ph || ig || fb || tt)) return null;
  return <div className="bz-contact-links">
    {wa && <a href={`https://wa.me/${wa}?text=${encodeURIComponent(t.msg)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} aria-hidden="true"/>{t.wa}</a>}
    {ph && <a href={`tel:+${ph}`}><Phone size={16} aria-hidden="true"/><span dir="ltr">+{ph}</span></a>}
    {ig && <a href={`https://instagram.com/${ig}`} target="_blank" rel="noopener noreferrer">Instagram</a>}
    {fb && <a href={/^\d+$/.test(fb) ? `https://www.facebook.com/profile.php?id=${fb}` : `https://www.facebook.com/${fb}`} target="_blank" rel="noopener noreferrer">Facebook</a>}
    {tt && <a href={`https://www.tiktok.com/@${tt}`} target="_blank" rel="noopener noreferrer">TikTok</a>}
  </div>;
}

export function WhatsAppFloat({lang}: {lang: Lang}) {
  const wa = digits(contact.whatsapp);
  if (!wa) return null;
  const t = label[lang];
  return <a className="bz-wa-float" href={`https://wa.me/${wa}?text=${encodeURIComponent(t.msg)}`} target="_blank" rel="noopener noreferrer" aria-label={t.wa}>
    <MessageCircle size={26} aria-hidden="true"/>
  </a>;
}
