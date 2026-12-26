import type {Audience,Style} from './storefront';

type Category = {category?:string;category_ar?:string;category_en?:string};
type Classification = {audiences:Audience[];styles:Style[];types:string[];groups:string[]};

/** Classify only explicit catalog labels, never names, prices or shoe sizes.
 * Existing codes can be extended in Catalog, e.g. MEN/CLASSIC/LOAFERS,
 * WOMEN/SPORT/SNEAKERS or KIDS/GIRLS/SANDALS. No new stock identity is created.
 */
export function classifyCategory(p:Category):Classification {
  const text=[p.category,p.category_ar,p.category_en].filter(Boolean).join(' ').normalize('NFKC').toLocaleLowerCase();
  const tokens=text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const has=(...terms:string[])=>terms.some(term=>tokens.includes(term));
  const audiences:Audience[]=[],styles:Style[]=[],types:string[]=[],groups:string[]=[];
  if(has('men','man','mens','homme','hommes','رجال','الرجال','رجالي'))audiences.push('men');
  if(has('women','woman','womens','femme','femmes','نساء','النساء','نسائي','نسائية'))audiences.push('women');
  if(has('kids','kid','children','child','enfants','enfant','أطفال','الأطفال','اطفال','صغار','الصغار'))audiences.push('kids');
  if(has('unisex','mixte','للجنسين')){audiences.push('men','women');}
  if(has('girls','girl','filles','fille','بنات','البنات')){audiences.push('kids');groups.push('girls');}
  if(has('boys','boy','garçons','garçon','اولاد','أولاد','الأولاد')){audiences.push('kids');groups.push('boys');}
  if(has('classic','classique','formal','dress','كلاسيك','الكلاسيك','كلاسيكي','رسمية'))styles.push('classic');
  if(has('casual','everyday','quotidien','quotidienne','يومية','يومي'))styles.push('casual');
  if(has('sport','sports','athletic','رياضة','الرياضة','رياضي','رياضية'))styles.push('sport');
  if(has('sneaker','sneakers','baskets','basket','snk','سنيكرز')){styles.push('casual','sport');types.push('sneakers');}
  if(has('running','run','الجري','جري')){styles.push('sport');types.push('running');}
  if(has('training','trainer','entraînement','تدريب','التدريب')){styles.push('sport');types.push('training');}
  if(has('sandals','sandal','sandales','sandale','صنادل','الصنادل')){styles.push('sandals');types.push('sandals');}
  if(has('slides','slide','claquettes','claquette','شبشب','شابو','صابو','sab','clogs','clog')){styles.push('sandals','casual');types.push('slides');}
  if(has('heels','heel','talons','talon','كعب','الكعب')){styles.push('heels');types.push('heels');}
  if(has('flats','flat','ballet','مسطحة')){styles.push('casual','heels');types.push('flats');}
  if(has('loafers','loafer','mocassins','mocassin','موكاسان')){styles.push('classic');types.push('loafers');}
  if(has('laceups','laceup','oxfords','oxford','derby','lacets','برباط')){styles.push('classic','casual');types.push('laceups');}
  if(has('shoes','shoe','chaussures','chaussure','أحذية','احذية','الأحذية','حذاء'))types.push('shoes');
  return {audiences:[...new Set(audiences)],styles:[...new Set(styles)],types:[...new Set(types)],groups:[...new Set(groups)]};
}

export function matchesCollection(p:Category,audience:Audience|null,style:Style|null,type='all',group='all') {
  if(!audience)return true;
  const c=classifyCategory(p);
  if(!c.audiences.includes(audience))return false;
  if(style&&style!=='shoes'&&!c.styles.includes(style))return false;
  if(style==='shoes'&&c.styles.includes('sandals')&&!c.types.some(t=>t!=='sandals'&&t!=='slides'))return false;
  if(type!=='all'&&!(type==='shoes'?c.types.some(t=>t!=='sandals'&&t!=='slides'):c.types.includes(type)))return false;
  if(audience==='kids'&&group!=='all'&&c.groups.length&&!c.groups.includes(group))return false;
  return true;
}
