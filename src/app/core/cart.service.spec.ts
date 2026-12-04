import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { Product } from '../models/catalog.models';
import { CartService } from './cart.service';
import { CurrencyService } from './currency.service';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  clear(): void {
    this.data.clear();
  }
}

const mug: Product = { sku: 'GT-1', name: 'Mug', price: 24, priceRwf: 36000, icon: 'mug', tint: 'teal', rating: 3 };
const lamp: Product = { sku: 'GT-2', name: 'Lamp', price: 10, priceRwf: 15000, icon: 'lamp', tint: 'accent', rating: 2 };

function setup(): { cart: CartService; currency: CurrencyService } {
  const injector = Injector.create({ providers: [{ provide: CurrencyService, useClass: CurrencyService }] });
  const currency = injector.get(CurrencyService);
  const cart = runInInjectionContext(injector, () => new CartService());
  return { cart, currency };
}

describe('CartService', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
  });

  it('adds products and merges repeats into one line', () => {
    const { cart } = setup();
    cart.add(mug);
    cart.add(mug, 2);
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0].qty).toBe(3);
  });

  it('changes quantity and removes a line when it reaches zero', () => {
    const { cart } = setup();
    cart.add(mug);
    cart.setQty('GT-1', 5);
    expect(cart.items[0].qty).toBe(5);
    cart.setQty('GT-1', 0);
    expect(cart.items).toHaveLength(0);
  });

  it('counts units across lines', async () => {
    const { cart } = setup();
    cart.add(mug, 2);
    cart.add(lamp);
    expect(await firstValueFrom(cart.totalCount$)).toBe(3);
  });

  it('prices the subtotal in the chosen currency', async () => {
    const { cart, currency } = setup();
    cart.add(mug, 2);
    cart.add(lamp);
    currency.setCurrency('USD');
    expect(await firstValueFrom(cart.subtotal$)).toBe(58);
    currency.setCurrency('RWF');
    expect(await firstValueFrom(cart.subtotal$)).toBe(87000);
  });

  it('survives a reload through local storage and empties on clear', () => {
    const first = setup();
    first.cart.add(mug, 2);
    const second = setup();
    expect(second.cart.items[0].qty).toBe(2);
    second.cart.clear();
    expect(setup().cart.items).toHaveLength(0);
  });
});

describe('CurrencyService', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
  });

  it('ignores unknown currencies', () => {
    const { currency } = setup();
    currency.setCurrency('USD');
    currency.setCurrency('EUR');
    expect(currency.currency).toBe('USD');
  });

  it('picks the matching price and formats it', () => {
    const { currency } = setup();
    currency.setCurrency('RWF');
    expect(currency.price(24, 36000)).toBe(36000);
    expect(currency.formatProduct(24, 36000)).toContain('36,000');
    currency.setCurrency('USD');
    expect(currency.formatProduct(24, 36000)).toBe('$24');
  });
});
