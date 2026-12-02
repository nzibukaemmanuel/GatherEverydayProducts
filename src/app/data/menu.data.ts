import { MenuSection } from '../models/catalog.models';

/** Every entry routes to a page that exists; add a section here when its category is created. */
export const MENU_SECTIONS: MenuSection[] = [
  { name: 'New arrivals', icon: 'plant', categorySlug: 'new-arrivals' },
  { name: 'Fashion', icon: 'bag', categorySlug: 'fashion' },
  { name: 'Kitchen', icon: 'bowl', categorySlug: 'kitchen' },
  { name: 'Living', icon: 'chair', categorySlug: 'living' },
  { name: 'Bath', icon: 'candle', categorySlug: 'bath' },
  { name: 'Garden', icon: 'leaf', categorySlug: 'garden' },
  { name: 'Desk & office', icon: 'lamp', categorySlug: 'desk' },
];
