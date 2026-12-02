import { DatePipe } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AdminOrder, AdminService, AdminStats, FulfillmentStatus } from '../../core/admin.service';
import { CurrencyService } from '../../core/currency.service';
import { describeOrderStatus, pillClass } from '../../core/order-status';
import { Order } from '../../core/orders.service';

type Filter = 'all' | Order['status'];

@Component({
  selector: 'app-admin-orders-page',
  imports: [FormsModule, DatePipe, RouterLink],
  templateUrl: './admin-orders-page.component.html',
  styleUrl: './admin-orders-page.component.css',
})
export class AdminOrdersPageComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly currencyService = inject(CurrencyService);

  readonly filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'pending', label: 'Awaiting payment' },
    { value: 'paid', label: 'Paid' },
    { value: 'cancelled', label: 'Cancelled' },
  ];

  filter: Filter = 'all';
  orders: AdminOrder[] = [];
  stats: AdminStats | null = null;
  loading = true;
  errorMessage: string | null = null;
  busyId: number | null = null;
  /** Tracking notes being typed, keyed by order id. */
  notes: Record<number, string> = {};

  readonly describe = describeOrderStatus;
  readonly pillClass = pillClass;

  ngOnInit(): void {
    this.load();
  }

  setFilter(filter: Filter): void {
    this.filter = filter;
    this.load();
  }

  load(): void {
    this.loading = true;
    this.errorMessage = null;
    this.admin.stats().subscribe((stats) => (this.stats = stats));
    this.admin.listOrders(this.filter === 'all' ? undefined : this.filter).subscribe({
      next: (orders) => {
        this.orders = orders;
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.errorMessage = err.error?.message || 'Could not load orders.';
      },
    });
  }

  formatAmount(order: Order, amount: number): string {
    return this.currencyService.format(amount, order.currency);
  }

  fulfil(order: AdminOrder, status: FulfillmentStatus): void {
    this.run(order, this.admin.setFulfillment(order.id, status, this.notes[order.id] ?? order.tracking_note ?? ''));
  }

  cancel(order: AdminOrder): void {
    if (!confirm(`Cancel order #${order.id}? Its stock will go back on sale.`)) return;
    this.run(order, this.admin.cancelOrder(order.id));
  }

  private run(order: AdminOrder, request: ReturnType<AdminService['cancelOrder']>): void {
    this.busyId = order.id;
    this.errorMessage = null;
    request.subscribe({
      next: (updated) => {
        this.busyId = null;
        this.orders = this.orders.map((o) => (o.id === updated.id ? updated : o));
        this.admin.stats().subscribe((stats) => (this.stats = stats));
      },
      error: (err) => {
        this.busyId = null;
        this.errorMessage = err.error?.message || 'That change could not be saved.';
      },
    });
  }
}
