import { NgClass } from '@angular/common';
import { Component, inject, Input } from '@angular/core';
import { Router } from '@angular/router';
import { IconComponent } from '../icon/icon.component';
import { CartService } from '../../core/cart.service';
import { CurrencyService } from '../../core/currency.service';
import { Product } from '../../models/catalog.models';

@Component({
    selector: 'app-product-card',
    imports: [IconComponent, NgClass],
    templateUrl: './product-card.component.html',
    styleUrl: './product-card.component.css'
})
export class ProductCardComponent {
  @Input({ required: true }) product!: Product;
  readonly currencyService = inject(CurrencyService);
  private readonly router = inject(Router);
  private readonly cartService = inject(CartService);

  justAdded = false;

  ratingDots(rating: number): boolean[] {
    return [0, 1, 2].map((i) => i < rating);
  }

  get soldOut(): boolean {
    return this.product.stock === 0;
  }

  goToDetail(): void {
    this.router.navigate(['/product', this.product.sku]);
  }

  onAddToCart(event: Event): void {
    event.stopPropagation();
    if (this.soldOut) return;
    this.cartService.add(this.product);
    this.justAdded = true;
    setTimeout(() => (this.justAdded = false), 1200);
  }
}
