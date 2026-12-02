import { Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProductCardComponent } from '../product-card/product-card.component';
import { ProductsService } from '../../core/products.service';
import { Product } from '../../models/catalog.models';

@Component({
    selector: 'app-product-grid',
    imports: [ProductCardComponent, RouterLink],
    templateUrl: './product-grid.component.html',
    styleUrl: './product-grid.component.css'
})
export class ProductGridComponent implements OnInit {
  products: Product[] = [];

  private readonly productsService = inject(ProductsService);

  ngOnInit(): void {
    this.productsService.list({ featured: true }).subscribe((products) => (this.products = products));
  }
}
