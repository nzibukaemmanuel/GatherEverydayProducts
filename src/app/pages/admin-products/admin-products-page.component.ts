import { Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrencyService } from '../../core/currency.service';
import { ProductsService } from '../../core/products.service';
import { Product } from '../../models/catalog.models';

@Component({
  selector: 'app-admin-products-page',
  imports: [RouterLink],
  templateUrl: './admin-products-page.component.html',
  styleUrl: './admin-products-page.component.css',
})
export class AdminProductsPageComponent implements OnInit {
  private readonly productsService = inject(ProductsService);
  readonly currencyService = inject(CurrencyService);

  products: Product[] = [];
  loading = true;
  errorMessage: string | null = null;
  deletingSku: string | null = null;

  ngOnInit(): void {
    this.productsService.list().subscribe({
      next: (products) => {
        this.products = products;
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.errorMessage = 'Could not load products.';
      },
    });
  }

  stockLabel(product: Product): string {
    const stock = product.stock ?? 0;
    if (stock === 0) return 'Sold out';
    return stock <= 5 ? `Low: ${stock}` : String(stock);
  }

  remove(product: Product): void {
    if (!confirm(`Delete "${product.name}"? This cannot be undone.`)) return;
    this.deletingSku = product.sku;
    this.errorMessage = null;
    this.productsService.remove(product.sku).subscribe({
      next: () => {
        this.deletingSku = null;
        this.products = this.products.filter((p) => p.sku !== product.sku);
      },
      error: (err) => {
        this.deletingSku = null;
        this.errorMessage = err.error?.message || 'Could not delete the product.';
      },
    });
  }
}
