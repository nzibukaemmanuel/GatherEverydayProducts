import { AsyncPipe } from '@angular/common';
import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService, AuthUser } from '../../core/auth.service';
import { CartItem, CartService } from '../../core/cart.service';
import { OrdersService } from '../../core/orders.service';
import { CurrencyCode, CurrencyService } from '../../core/currency.service';

const SHIPPING_FEE: Record<CurrencyCode, number> = { USD: 6, RWF: 9000 };
const FREE_SHIPPING_THRESHOLD: Record<CurrencyCode, number> = { USD: 75, RWF: 111000 };

@Component({
  selector: 'app-checkout-page',
  standalone: true,
  imports: [ReactiveFormsModule, AsyncPipe, RouterLink],
  templateUrl: './checkout-page.component.html',
  styleUrl: './checkout-page.component.css',
})
export class CheckoutPageComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly cartService = inject(CartService);
  private readonly authService = inject(AuthService);
  private readonly ordersService = inject(OrdersService);
  private readonly router = inject(Router);
  readonly currencyService = inject(CurrencyService);
  readonly currentUser$: Observable<AuthUser | null> = this.authService.currentUser$;
  items: CartItem[] = this.cartService.items;
  checkoutState: 'idle' | 'pending' | 'failed' = 'idle';
  submitting = false;
  errorMessage: string | null = null;

  shippingForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    name: ['', Validators.required],
    address: ['', Validators.required],
    city: ['', Validators.required],
    postal: ['', Validators.required],
    country: ['', Validators.required],
    phone: ['', [Validators.required, Validators.pattern(/^(\+?250|0)?7[2389]\d{7}$/)]],
  });

  ngOnInit(): void {
    // Paypack mobile money only supports RWF.
    this.currencyService.setCurrency('RWF');
    this.currentUser$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((user) => {
      if (user) {
        this.shippingForm.get('email')?.clearValidators();
        this.shippingForm.get('email')?.updateValueAndValidity();
      }
    });
  }

  get subtotal(): number {
    return this.items.reduce((sum, item) => sum + this.itemPrice(item) * item.qty, 0);
  }

  get shippingFee(): number {
    const currency = this.currencyService.currency;
    return this.subtotal >= FREE_SHIPPING_THRESHOLD[currency] ? 0 : SHIPPING_FEE[currency];
  }

  get total(): number {
    return this.subtotal + this.shippingFee;
  }

  itemPrice(item: CartItem): number {
    return this.currencyService.price(item.price, item.priceRwf);
  }

  formatAmount(amount: number): string {
    return this.currencyService.format(amount);
  }

  submit(): void {
    if (this.shippingForm.invalid || this.items.length === 0) {
      this.shippingForm.markAllAsTouched();
      return;
    }
    if (this.currencyService.currency === 'RWF' && this.items.some((item) => item.priceRwf <= 0)) {
      this.checkoutState = 'failed';
      this.errorMessage = 'One or more items do not have an RWF price yet.';
      return;
    }

    this.submitting = true;
    this.checkoutState = 'pending';
    this.errorMessage = null;

    const shipping = this.shippingForm.value;
    const isGuest = !this.authService.token;

    this.ordersService
      .create({
        items: this.items.map((item) => ({ sku: item.sku, qty: item.qty })),
        currency: this.currencyService.currency,
        shipping: {
          name: shipping.name!,
          address: shipping.address!,
          city: shipping.city!,
          postal: shipping.postal!,
          country: shipping.country!,
        },
        ...(isGuest ? { guestEmail: shipping.email! } : {}),
      })
      .subscribe({
        next: (order) => {
          this.ordersService.startPayment(order.id, shipping.phone!).subscribe({
            next: ({ reference }) => {
              this.router.navigate(['/order-confirmation', order.id], {
                queryParams: { tx_ref: reference },
              });
            },
            error: () => {
              this.submitting = false;
              this.checkoutState = 'failed';
              this.router.navigate(['/order-confirmation', order.id], {
                queryParams: { payment: 'initialization-failed' },
              });
            },
          });
        },
        error: (err) => {
          this.submitting = false;
          this.checkoutState = 'failed';
          this.errorMessage = err.error?.message || 'Something went wrong placing your order.';
        },
      });
  }
}
