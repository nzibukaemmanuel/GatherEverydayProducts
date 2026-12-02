import { Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { switchMap } from 'rxjs/operators';
import { ProductCardComponent } from '../../components/product-card/product-card.component';
import { ProductsService } from '../../core/products.service';
import { Product } from '../../models/catalog.models';

@Component({
    selector: 'app-search-page',
    imports: [ProductCardComponent],
    templateUrl: './search-page.component.html',
    styleUrl: './search-page.component.css'
})
export class SearchPageComponent implements OnInit {
  products: Product[] = [];
  query = '';
  loading = true;

  private readonly route = inject(ActivatedRoute);
  private readonly productsService = inject(ProductsService);

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(
        switchMap((params) => {
          this.query = params.get('q') ?? '';
          this.loading = true;
          return this.productsService.list({ q: this.query });
        }),
      )
      .subscribe((products) => {
        this.products = products;
        this.loading = false;
      });
  }
}
