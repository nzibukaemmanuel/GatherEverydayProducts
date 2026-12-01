import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { combineLatest, map } from 'rxjs';
import { Product } from '../models/catalog.models';
import { CurrencyService } from './currency.service';

export interface CartItem {
  sku: string;
  name: string;
  price: number;
  priceRwf: number;
  icon: string;
  tint: Product['tint'];
  qty: number;
}

const STORAGE_KEY = 'gather-cart-v2';

@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly currencyService = inject(CurrencyService);
  private readonly itemsSubject = new BehaviorSubject<CartItem[]>(this.readStored());
  readonly items$ = this.itemsSubject.asObservable();

  readonly totalCount$ = this.items$.pipe(map((items) => items.reduce((n, item) => n + item.qty, 0)));
  readonly subtotal$ = combineLatest([this.items$, this.currencyService.currency$]).pipe(
    map(([items, currency]) =>
      items.reduce(
        (sum, item) => sum + (currency === 'RWF' ? item.priceRwf : item.price) * item.qty,
        0,
      ),
    ),
  );

  get items(): CartItem[] {
    return this.itemsSubject.value;
  }

  add(product: Product, qty = 1): void {
    const items = [...this.itemsSubject.value];
    const existing = items.find((item) => item.sku === product.sku);
    if (existing) {
      existing.qty += qty;
      existing.price = product.price;
      existing.priceRwf = product.priceRwf;
    } else {
      items.push({
        sku: product.sku,
        name: product.name,
        price: product.price,
        priceRwf: product.priceRwf,
        icon: product.icon,
        tint: product.tint,
        qty,
      });
    }
    this.update(items);
  }

  setQty(sku: string, qty: number): void {
    if (qty <= 0) {
      this.remove(sku);
      return;
    }
    this.update(this.itemsSubject.value.map((item) => (item.sku === sku ? { ...item, qty } : item)));
  }

  remove(sku: string): void {
    this.update(this.itemsSubject.value.filter((item) => item.sku !== sku));
  }

  clear(): void {
    this.update([]);
  }

  private update(items: CartItem[]): void {
    this.itemsSubject.next(items);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }

  private readStored(): CartItem[] {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  }
}
