import { DatePipe } from '@angular/common';
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IconComponent } from '../../components/icon/icon.component';
import { CartService } from '../../core/cart.service';
import { CurrencyService } from '../../core/currency.service';
import { Order, OrdersService, PaymentVerification } from '../../core/orders.service';

const POLL_INTERVAL_MS = 4000;
const MAX_POLLS = 45; // about 3 minutes for the customer to approve the prompt

@Component({
    selector: 'app-order-confirmation-page',
    imports: [RouterLink, IconComponent, FormsModule, DatePipe],
    templateUrl: './order-confirmation-page.component.html',
    styleUrl: './order-confirmation-page.component.css'
})
export class OrderConfirmationPageComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly ordersService = inject(OrdersService);
  private readonly cartService = inject(CartService);
  private readonly currencyService = inject(CurrencyService);
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private polls = 0;
  order: Order | null = null;
  notFound = false;
  paymentStatus: PaymentVerification['paymentStatus'] | null = null;
  paymentError: string | null = null;
  retryingPayment = false;
  cancelling = false;
  retryPhone = '';

  ngOnInit(): void {
    const orderId = this.route.snapshot.paramMap.get('id');
    if (!orderId) {
      this.notFound = true;
      return;
    }

    const reference = this.route.snapshot.queryParamMap.get('tx_ref');
    if (this.route.snapshot.queryParamMap.get('payment') === 'initialization-failed') {
      this.paymentStatus = 'failed';
      this.paymentError = 'Could not start the payment. You can try again below.';
    }

    if (!reference) {
      this.loadOrder(orderId);
      return;
    }

    this.checkPayment(orderId, reference);
  }

  ngOnDestroy(): void {
    this.stopPolling();
  }

  retryPayment(): void {
    if (!this.order || this.order.status !== 'pending') return;
    if (!/^(\+?250|0)?7[2389]\d{7}$/.test(this.retryPhone.replace(/[\s-]/g, ''))) {
      this.paymentError = 'Enter a valid MTN or Airtel mobile money number, e.g. 0788123456.';
      return;
    }
    const orderId = String(this.order.id);
    this.retryingPayment = true;
    this.paymentError = null;
    this.ordersService.startPayment(this.order.id, this.retryPhone).subscribe({
      next: ({ reference }) => {
        this.retryingPayment = false;
        this.paymentStatus = 'pending';
        this.stopPolling();
        this.polls = 0;
        this.checkPayment(orderId, reference);
      },
      error: (err) => {
        this.retryingPayment = false;
        this.paymentError = err.error?.message || 'Could not start the payment. Please try again.';
      },
    });
  }

  cancelOrder(): void {
    if (!this.order || this.order.status !== 'pending' || this.cancelling) return;
    if (!confirm('Cancel this order? Nothing has been charged.')) return;
    this.cancelling = true;
    this.paymentError = null;
    this.stopPolling();
    this.ordersService.cancel(this.order.id).subscribe({
      next: (order) => {
        this.cancelling = false;
        this.order = order;
      },
      error: (err) => {
        this.cancelling = false;
        this.paymentError = err.error?.message || 'Could not cancel the order. Please try again.';
      },
    });
  }

  formatAmount(amount: number): string {
    return this.currencyService.format(amount, this.order?.currency ?? 'USD');
  }

  private checkPayment(orderId: string, reference: string): void {
    this.ordersService.verifyPayment(orderId, reference).subscribe({
      next: (result) => {
        if (String(result.orderId) !== orderId) {
          this.notFound = true;
          return;
        }
        this.paymentStatus = result.paymentStatus;
        this.paymentError = null;
        if (result.orderStatus === 'paid') this.cartService.clear();
        this.loadOrder(orderId);

        // Mobile money is approved on the customer's phone, so keep checking while pending.
        if (result.paymentStatus === 'pending' && this.polls < MAX_POLLS) {
          this.polls++;
          this.pollTimer = setTimeout(() => this.checkPayment(orderId, reference), POLL_INTERVAL_MS);
        }
      },
      error: () => {
        this.paymentStatus = 'pending';
        this.paymentError =
          'We could not confirm the payment yet. Check back shortly or retry the payment.';
        this.loadOrder(orderId);
      },
    });
  }

  private stopPolling(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private loadOrder(orderId: string): void {
    this.ordersService.getById(orderId).subscribe({
      next: (order) => {
        this.order = order;
        if (
          order.payment_status === 'successful' ||
          order.payment_status === 'failed' ||
          this.paymentStatus === null
        ) {
          this.paymentStatus = order.payment_status;
        }
      },
      error: () => (this.notFound = true),
    });
  }
}
