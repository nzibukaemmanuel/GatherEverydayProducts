import { Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IconComponent } from '../../components/icon/icon.component';
import { CartService } from '../../core/cart.service';
import { CurrencyService } from '../../core/currency.service';
import { Order, OrdersService, PaymentVerification } from '../../core/orders.service';

@Component({
  selector: 'app-order-confirmation-page',
  standalone: true,
  imports: [RouterLink, IconComponent],
  templateUrl: './order-confirmation-page.component.html',
  styleUrl: './order-confirmation-page.component.css',
})
export class OrderConfirmationPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly ordersService = inject(OrdersService);
  private readonly cartService = inject(CartService);
  private readonly currencyService = inject(CurrencyService);
  order: Order | null = null;
  notFound = false;
  paymentStatus: PaymentVerification['paymentStatus'] | null = null;
  paymentError: string | null = null;
  retryingPayment = false;

  ngOnInit(): void {
    const orderId = this.route.snapshot.paramMap.get('id');
    if (!orderId) {
      this.notFound = true;
      return;
    }

    const reference = this.route.snapshot.queryParamMap.get('tx_ref');
    const transactionId = this.route.snapshot.queryParamMap.get('transaction_id');
    if (this.route.snapshot.queryParamMap.get('payment') === 'initialization-failed') {
      this.paymentStatus = 'failed';
      this.paymentError = 'Could not start checkout. You can try again below.';
    }

    if (!reference) {
      this.loadOrder(orderId);
      return;
    }

    this.ordersService.verifyPayment(orderId, reference, transactionId).subscribe({
      next: (result) => {
        if (String(result.orderId) !== orderId) {
          this.notFound = true;
          return;
        }
        this.paymentStatus = result.paymentStatus;
        if (result.orderStatus === 'paid') this.cartService.clear();
        this.loadOrder(orderId);
      },
      error: () => {
        this.paymentStatus = 'pending';
        this.paymentError =
          'We could not confirm the payment yet. Check back shortly or retry checkout.';
        this.loadOrder(orderId);
      },
    });
  }

  retryPayment(): void {
    if (!this.order || this.order.status !== 'pending') return;
    this.retryingPayment = true;
    this.paymentError = null;
    this.ordersService.startPayment(this.order.id).subscribe({
      next: ({ checkoutUrl }) => window.location.assign(checkoutUrl),
      error: () => {
        this.retryingPayment = false;
        this.paymentError = 'Could not start checkout. Please try again.';
      },
    });
  }

  formatAmount(amount: number): string {
    return this.currencyService.format(amount, this.order?.currency ?? 'USD');
  }

  private loadOrder(orderId: string): void {
    this.ordersService.getById(orderId).subscribe({
      next: (order) => {
        this.order = order;
        if (order.payment_status === 'successful' || order.payment_status === 'failed') {
          this.paymentStatus = order.payment_status;
        } else if (this.paymentStatus === null) {
          this.paymentStatus = order.payment_status;
        }
      },
      error: () => (this.notFound = true),
    });
  }
}
