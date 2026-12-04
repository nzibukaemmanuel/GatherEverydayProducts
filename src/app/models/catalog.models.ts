export type Tint = 'accent' | 'teal' | 'sand';

export interface Category {
  slug: string;
  name: string;
  icon: string;
  tint: Tint;
}

export interface MenuSection {
  name: string;
  icon: string;
  /** Sub-links shown in the dropdown; omit for a plain top-level link. */
  links?: string[];
  /** Category slug this section routes to; omit if there's no backing category yet. */
  categorySlug?: string;
  /** Router path for sections that aren't a category, e.g. ['/sale']. */
  path?: string[];
}

export interface Product {
  sku: string;
  name: string;
  description?: string;
  price: number;
  priceRwf: number;
  icon: string;
  tint: Tint;
  badge?: string;
  /** rating shown as 0–3 filled dots, matching the design's simplified rating device */
  rating: number;
  /** Uploaded photo path (served by the API); products without one fall back to the icon. */
  imageUrl?: string | null;
  /** All photos, cover first. */
  images?: string[];
  /** Units available to buy; 0 means sold out. */
  stock?: number;
  /** category slug, present on products returned by the API */
  category?: string;
  /** Optional sub-section within the category, e.g. "Cookware". */
  subcategory?: string | null;
}
