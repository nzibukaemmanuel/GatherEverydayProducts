import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type CurrencyCode = 'USD' | 'RWF';

const STORAGE_KEY = 'gather-currency';

@Injectable({ providedIn: 'root' })
export class CurrencyService {
  private readonly currencySubject = new BehaviorSubject<CurrencyCode>(this.readStoredCurrency());
  readonly currency$ = this.currencySubject.asObservable();

  get currency(): CurrencyCode {
    return this.currencySubject.value;
  }

  setCurrency(currency: string): void {
    if (currency !== 'USD' && currency !== 'RWF') return;
    this.currencySubject.next(currency);
    localStorage.setItem(STORAGE_KEY, currency);
  }

  price(usd: number, rwf: number): number {
    return this.currency === 'RWF' ? rwf : usd;
  }

  format(amount: number, currency = this.currency): string {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: currency === 'USD' ? 2 : 0,
    }).format(amount);
  }

  formatProduct(usd: number, rwf: number): string {
    return this.format(this.price(usd, rwf));
  }

  private readStoredCurrency(): CurrencyCode {
    return localStorage.getItem(STORAGE_KEY) === 'RWF' ? 'RWF' : 'USD';
  }
}
