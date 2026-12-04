import { Routes } from '@angular/router';
import { HomePageComponent } from './pages/home/home-page.component';
import { ProductListPageComponent } from './pages/product-list/product-list-page.component';
import { ProductDetailPageComponent } from './pages/product-detail/product-detail-page.component';
import { SearchPageComponent } from './pages/search/search-page.component';
import { CheckoutPageComponent } from './pages/checkout/checkout-page.component';
import { OrderConfirmationPageComponent } from './pages/order-confirmation/order-confirmation-page.component';

import { AddProductPageComponent } from './pages/add-product/add-product-page.component';
import { adminGuard } from './core/admin.guard';
import { authGuard } from './core/auth.guard';
import { AccountSettingsPageComponent } from './pages/account-settings/account-settings-page.component';
import { TrackOrderPageComponent } from './pages/track-order/track-order-page.component';
import { AdminOrdersPageComponent } from './pages/admin-orders/admin-orders-page.component';
import { AdminProductsPageComponent } from './pages/admin-products/admin-products-page.component';
import { ContactPageComponent } from './pages/contact/contact-page.component';
import { InfoPageComponent } from './pages/info/info-page.component';
import { MyOrdersPageComponent } from './pages/my-orders/my-orders-page.component';

export const routes: Routes = [
  { path: 'admin/products/new', component: AddProductPageComponent, canActivate: [adminGuard] },
  { path: 'admin/products/:sku/edit', component: AddProductPageComponent, canActivate: [adminGuard] },
  { path: 'admin/products', component: AdminProductsPageComponent, canActivate: [adminGuard] },
  { path: 'admin/orders', component: AdminOrdersPageComponent, canActivate: [adminGuard] },
  { path: 'account/orders', component: MyOrdersPageComponent, canActivate: [authGuard] },
  { path: 'account/settings', component: AccountSettingsPageComponent, canActivate: [authGuard] },
  { path: '', component: HomePageComponent },
  { path: 'category/:slug', component: ProductListPageComponent },
  { path: 'products', component: ProductListPageComponent },
  { path: 'new-arrivals', component: ProductListPageComponent, data: { badge: 'New' } },
  { path: 'sale', component: ProductListPageComponent, data: { badge: 'Sale', heading: 'Sale' } },
  { path: 'product/:sku', component: ProductDetailPageComponent },
  { path: 'search', component: SearchPageComponent },
  { path: 'track-order', component: TrackOrderPageComponent },
  { path: 'contact', component: ContactPageComponent },
  { path: 'shipping-returns', component: InfoPageComponent, data: { slug: 'shipping-returns' } },
  { path: 'faq', component: InfoPageComponent, data: { slug: 'faq' } },
  { path: 'privacy', component: InfoPageComponent, data: { slug: 'privacy' } },
  { path: 'terms', component: InfoPageComponent, data: { slug: 'terms' } },
  { path: 'about', component: InfoPageComponent, data: { slug: 'about' } },
  { path: 'journal', component: InfoPageComponent, data: { slug: 'journal' } },
  { path: 'gift-cards', component: InfoPageComponent, data: { slug: 'gift-cards' } },
  { path: 'checkout', component: CheckoutPageComponent },
  { path: 'reset-password', component: HomePageComponent },
  { path: 'order-confirmation/:id', component: OrderConfirmationPageComponent },
  { path: '**', redirectTo: '' },
];
