import { NgClass } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { switchMap } from 'rxjs/operators';
import { IconComponent } from '../../components/icon/icon.component';
import { ProductCardComponent } from '../../components/product-card/product-card.component';
import { CartDrawerService } from '../../core/cart-drawer.service';
import { CartService } from '../../core/cart.service';
import { CurrencyService } from '../../core/currency.service';
import { ProductsService } from '../../core/products.service';
import { Product } from '../../models/catalog.models';

@Component({
    selector: 'app-product-detail-page',
    imports: [NgClass, IconComponent, ProductCardComponent, RouterLink],
    templateUrl: './product-detail-page.component.html',
    styleUrl: './product-detail-page.component.css'
})
export class ProductDetailPageComponent implements OnInit {
  readonly currencyService = inject(CurrencyService);
  private readonly route = inject(ActivatedRoute);
  private readonly productsService = inject(ProductsService);
  private readonly cartService = inject(CartService);
  private readonly cartDrawer = inject(CartDrawerService);
  product: Product | null = null;
  selectedImage: string | null = null;

  /** All photos of the product, cover first. */
  get gallery(): string[] {
    if (!this.product) return [];
    return this.product.images?.length ? this.product.images : this.product.imageUrl ? [this.product.imageUrl] : [];
  }

  get activeImage(): string | null {
    return this.selectedImage && this.gallery.includes(this.selectedImage) ? this.selectedImage : (this.gallery[0] ?? null);
  }
  related: Product[] = [];
  notFound = false;
  qty = 1;

  ngOnInit(): void {
    this.route.paramMap
      .pipe(switchMap((params) => this.productsService.getBySku(params.get('sku')!)))
      .subscribe({
        next: (product) => {
          this.product = product;
          this.selectedImage = null;
          this.notFound = false;
          this.qty = 1;
          if (product.category) {
            this.productsService.list({ category: product.category }).subscribe((products) => {
              this.related = products.filter((p) => p.sku !== product.sku).slice(0, 3);
            });
          }
        },
        error: () => {
          this.product = null;
          this.notFound = true;
        },
      });
  }

  ratingDots(rating: number): boolean[] {
    return [0, 1, 2].map((i) => i < rating);
  }

  get soldOut(): boolean {
    return this.product?.stock === 0;
  }

  get lowStock(): boolean {
    const stock = this.product?.stock ?? Infinity;
    return stock > 0 && stock <= 5;
  }

  changeQty(delta: number): void {
    const max = this.product?.stock ?? Infinity;
    this.qty = Math.min(Math.max(1, this.qty + delta), Math.max(1, max));
  }

  addToCart(): void {
    if (!this.product || this.soldOut) return;
    this.cartService.add(this.product, this.qty);
    this.cartDrawer.open();
  }
}
