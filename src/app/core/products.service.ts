import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Category, Product } from '../models/catalog.models';

export interface ProductFilter {
  category?: string;
  subcategory?: string;
  q?: string;
  badge?: string;
  featured?: boolean;
}

@Injectable({ providedIn: 'root' })
export class ProductsService {
  private readonly http = inject(HttpClient);

  list(filter: ProductFilter = {}): Observable<Product[]> {
    let params = new HttpParams();
    if (filter.category) params = params.set('category', filter.category);
    if (filter.subcategory) params = params.set('sub', filter.subcategory);
    if (filter.q) params = params.set('q', filter.q);
    if (filter.badge) params = params.set('badge', filter.badge);
    if (filter.featured !== undefined) params = params.set('featured', String(filter.featured));
    return this.http.get<Product[]>(`${environment.apiUrl}/products`, { params });
  }

  getBySku(sku: string): Observable<Product> {
    return this.http.get<Product>(`${environment.apiUrl}/products/${sku}`);
  }

  create(data: FormData): Observable<Product> {
    return this.http.post<Product>(`${environment.apiUrl}/products`, data);
  }

  update(sku: string, data: FormData): Observable<Product> {
    return this.http.put<Product>(`${environment.apiUrl}/products/${sku}`, data);
  }

  remove(sku: string): Observable<void> {
    return this.http.delete<void>(`${environment.apiUrl}/products/${sku}`);
  }

  createCategory(name: string): Observable<Category> {
    return this.http.post<Category>(`${environment.apiUrl}/categories`, { name });
  }

  listCategories():Observable<Category[]> {
    return this.http.get<Category[]>(`${environment.apiUrl}/categories`);
  }
}
