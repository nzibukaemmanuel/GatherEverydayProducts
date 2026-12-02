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
import { MyOrdersPageComponent } from './pages/my-orders/my-orders-page.component';

export const routes: Routes = [
  { path: 'admin/products/new', component: AddProductPageComponent, canActivate: [adminGuard] },
  { path: 'account/orders', component: MyOrdersPageComponent, canActivate: [authGuard] },
  { path: 'account/settings', component: AccountSettingsPageComponent, canActivate: [authGuard] },
  { path: '', component: HomePageComponent },
  { path: 'category/:slug', component: ProductListPageComponent },
  { path: 'products', component: ProductListPageComponent },
  { path: 'new-arrivals', component: ProductListPageComponent, data: { badge: 'New' } },
  { path: 'product/:sku', component: ProductDetailPageComponent },
  { path: 'search', component: SearchPageComponent },
  { path: 'track-order', component: TrackOrderPageComponent },
  { path: 'checkout', component: CheckoutPageComponent },
  { path: 'reset-password', component: HomePageComponent },
  { path: 'order-confirmation/:id', component: OrderConfirmationPageComponent },
  { path: '**', redirectTo: '' },
];
