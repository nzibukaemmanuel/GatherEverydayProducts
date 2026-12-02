import { DatePipe } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrencyService } from '../../core/currency.service';
import { describeOrderStatus, pillClass } from '../../core/order-status';
import { Order, OrdersService } from '../../core/orders.service';

@Component({
  selector: 'app-my-orders-page',
  imports: [RouterLink, DatePipe],
  templateUrl: './my-orders-page.component.html',
  styleUrl: './my-orders-page.component.css',
})
export class MyOrdersPageComponent implements OnInit {
  private readonly ordersService = inject(OrdersService);
  private readonly currencyService = inject(CurrencyService);

  orders: Order[] = [];
  loading = true;
  errorMessage: string | null = null;

  readonly describe = describeOrderStatus;
  readonly pillClass = pillClass;

  ngOnInit(): void {
    this.ordersService.listMine().subscribe({
      next: (orders) => {
        this.orders = orders;
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.errorMessage = err.error?.message || 'We could not load your orders. Please try again.';
      },
    });
  }

  formatAmount(order: Order, amount: number): string {
    return this.currencyService.format(amount, order.currency);
  }

  itemSummary(order: Order): string {
    return order.items.map((item) => `${item.qty} × ${item.name}`).join(', ');
  }
}
