import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CurrencyService } from '../../core/currency.service';
import { describeOrderStatus, pillClass } from '../../core/order-status';
import { Order, OrdersService } from '../../core/orders.service';

@Component({
  selector: 'app-track-order-page',
  imports: [ReactiveFormsModule, DatePipe, RouterLink],
  templateUrl: './track-order-page.component.html',
  styleUrl: './track-order-page.component.css',
})
export class TrackOrderPageComponent {
  private readonly fb = inject(FormBuilder);
  private readonly ordersService = inject(OrdersService);
  private readonly currencyService = inject(CurrencyService);

  form = this.fb.group({
    orderId: ['', [Validators.required, Validators.pattern(/^#?\d+$/)]],
    email: ['', [Validators.required, Validators.email]],
  });

  order: Order | null = null;
  searching = false;
  errorMessage: string | null = null;

  readonly describe = describeOrderStatus;
  readonly pillClass = pillClass;

  /** The four stages shown in the progress bar. */
  readonly steps = ['Order placed', 'Paid', 'Shipped', 'Delivered'];

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { orderId, email } = this.form.getRawValue();
    this.searching = true;
    this.errorMessage = null;
    this.order = null;
    this.ordersService.track(orderId.replace('#', ''), email.trim()).subscribe({
      next: (order) => {
        this.searching = false;
        this.order = order;
      },
      error: (err) => {
        this.searching = false;
        this.errorMessage = err.error?.message || 'Something went wrong. Please try again.';
      },
    });
  }

  /** How many of the four stages this order has reached. */
  progress(order: Order): number {
    if (order.status === 'cancelled') return 0;
    if (order.status === 'pending') return 1;
    if (order.fulfillment_status === 'delivered') return 4;
    if (order.fulfillment_status === 'shipped') return 3;
    return 2;
  }

  formatAmount(amount: number): string {
    return this.currencyService.format(amount, this.order?.currency ?? 'USD');
  }
}
