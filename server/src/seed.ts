import { db, transaction } from './db';

const CATEGORIES = [
  { slug: 'kitchen', name: 'Kitchen', icon: 'bowl', tint: 'teal' },
  { slug: 'living', name: 'Living', icon: 'chair', tint: 'accent' },
  { slug: 'bath', name: 'Bath', icon: 'candle', tint: 'sand' },
  { slug: 'garden', name: 'Garden', icon: 'leaf', tint: 'teal' },
  { slug: 'desk', name: 'Desk', icon: 'lamp', tint: 'accent' },
  { slug: 'fashion', name: 'Fashion', icon: 'bag', tint: 'accent' },
];

const PRODUCTS = [
  {
    sku: 'GT-0142',
    name: 'Kessel Stoneware Mug',
    description:
      'A hand-glazed stoneware mug with a wide grip and a satisfying weight — built for everyday coffee, not the display shelf.',
    price: 24,
    priceRwf: 36000,
    icon: 'mug',
    tint: 'teal',
    badge: 'New',
    rating: 2,
    category: 'kitchen',
  },
  {
    sku: 'GT-0087',
    name: 'Terra Planter, Small',
    description:
      'A compact terracotta planter with a built-in drainage saucer, sized for windowsill herbs and small succulents.',
    price: 38,
    priceRwf: 56000,
    icon: 'plant',
    tint: 'accent',
    badge: null,
    rating: 3,
    category: 'garden',
  },
  {
    sku: 'GT-0203',
    name: 'Wick Table Lamp',
    description:
      'A soft-glow table lamp with a fabric shade and a solid oak base — reading light that looks good switched off, too.',
    price: 96,
    priceRwf: 142000,
    icon: 'lamp',
    tint: 'sand',
    badge: 'Bestseller',
    rating: 3,
    category: 'desk',
  },
  {
    sku: 'GT-0056',
    name: 'Field Tote, Canvas',
    description:
      'A heavyweight canvas tote with reinforced straps and an interior pocket — built to carry groceries or a laptop equally well.',
    price: 52,
    priceRwf: 77000,
    icon: 'bag',
    tint: 'teal',
    badge: null,
    rating: 1,
    category: 'living',
  },
  {
    sku: 'GT-0119',
    name: 'Ash Taper Candle Set',
    description: 'A set of six unscented taper candles in a soft ash hue, hand-dipped for a slow, even burn.',
    price: 19,
    priceRwf: 28000,
    icon: 'candle',
    tint: 'accent',
    badge: null,
    rating: 2,
    category: 'bath',
  },
  {
    sku: 'GT-0031',
    name: 'Hearth Serving Bowl',
    description: 'A wide stoneware serving bowl with a matte glaze, sized for salads, sides, or fruit on the counter.',
    price: 44,
    priceRwf: 65000,
    icon: 'bowl',
    tint: 'sand',
    badge: 'New',
    rating: 3,
    category: 'kitchen',
  },
];

/** Fills an empty database with the starter categories and products. Does nothing otherwise. */
export async function seedIfEmpty(): Promise<void> {
  const existing = await db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM categories');
  if (existing && existing.n > 0) return;

  await transaction(async (tx) => {
    for (const category of CATEGORIES) {
      await tx.run('INSERT INTO categories (slug, name, icon, tint) VALUES ($1, $2, $3, $4)', [
        category.slug,
        category.name,
        category.icon,
        category.tint,
      ]);
    }
    for (const product of PRODUCTS) {
      await tx.run(
        `INSERT INTO products (sku, name, description, price, price_rwf, icon, tint, badge, rating,
                               category_id, featured, stock)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                 (SELECT id FROM categories WHERE slug = $10), 1, 25)`,
        [
          product.sku,
          product.name,
          product.description,
          product.price,
          product.priceRwf,
          product.icon,
          product.tint,
          product.badge,
          product.rating,
          product.category,
        ],
      );
    }
  });
  console.log('[db] seeded starter catalogue');
}
