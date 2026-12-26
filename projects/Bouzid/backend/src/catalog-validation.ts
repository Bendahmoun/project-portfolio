import { z } from 'zod';

const text = z.string().trim().min(1).max(200);
const money = z.number().finite().nonnegative().max(9999999999.99)
  .refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.0001, 'Use at most two decimal places');
export const productInput = z.object({
  commandId: z.string().uuid(),
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  sku: text, nameAr: text, nameEn: text,
  categoryCode: text, categoryAr: text, categoryEn: text, brand: text,
  descriptionAr: z.string().max(10000).default(''), descriptionEn: z.string().max(10000).default(''),
  status: z.enum(['draft', 'active', 'out_of_stock', 'archived']),
  variants: z.array(z.object({
    id: z.string().uuid().optional(), color: text, size: text,
    sizeSystem: z.enum(['EU', 'UK', 'US']).default('EU'),
    cost: money, price: money, stock: z.number().int().min(0).max(1000000).default(0),
    status: z.enum(['active', 'out_of_stock', 'archived']).default('active')
  })).min(1).max(200)
}).superRefine((x, ctx) => {
  const seen = new Set<string>(), ids = new Set<string>();
  for (const [i, v] of x.variants.entries()) {
    const key = JSON.stringify([v.color.toLowerCase(), v.sizeSystem, v.size.toLowerCase()]);
    if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['variants', i], message: 'Duplicate color / size' });
    if (v.id && ids.has(v.id)) ctx.addIssue({ code: 'custom', path: ['variants', i], message: 'Duplicate variant ID' });
    if (v.id && v.stock) ctx.addIssue({ code: 'custom', path: ['variants', i, 'stock'], message: 'Use inventory receipts to change existing stock' });
    seen.add(key); if (v.id) ids.add(v.id);
  }
});

export function imageType(bytes: Buffer, claimed: string) {
  if (bytes.length === 0 || bytes.length > 10 * 1024 * 1024) throw new Error('Image must be between 1 byte and 10 MB');
  const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  const type = png ? ['image/png', 'png'] : jpeg ? ['image/jpeg', 'jpg'] : webp ? ['image/webp', 'webp'] : null;
  if (!type || type[0] !== claimed) throw new Error('Choose a JPEG, PNG or WebP image');
  return { mime: type[0], extension: type[1] };
}
