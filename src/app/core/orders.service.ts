import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { CurrencyCode } from './currency.service';

export interface ShippingDetails {
  name: string;
  address: string;
  city: string;
  postal: string;
  country: string;
}

export interface OrderItemInput {
  sku: string;
  qty: number;
}

export interface CreateOrderRequest {
  items: OrderItemInput[];
  shipping: ShippingDetails;
  guestEmail?: string;
  currency: CurrencyCode;
}

export interface OrderItem {
  sku: string;
  name: string;
  price: number;
  qty: number;
}

export interface Order {
  id: number;
  user_id: number | null;
  guest_email: string | null;
  currency: CurrencyCode;
  status: 'pending' | 'paid' | 'cancelled';
  payment_status: 'pending' | 'successful' | 'failed' | null;
  subtotal: number;
  shipping_fee: number;
  total: number;
  shipping_name: string;
  shipping_address: string;
  shipping_city: string;
  shipping_postal: string;
  shipping_country: string;
  created_at: string;
  fulfillment_status: 'processing' | 'shipped' | 'delivered';
  shipped_at: string | null;
  tracking_note: string | null;
  items: OrderItem[];
}

interface CreateOrderResponse extends Order {
  guestAccessToken?: string;
}

export interface PaymentVerification {
  orderId: number;
  orderStatus: Order['status'];
  paymentStatus: 'pending' | 'successful' | 'failed';
}

@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly http = inject(HttpClient);

  create(order: CreateOrderRequest): Observable<Order> {
    return this.http.post<CreateOrderResponse>(`${environment.apiUrl}/orders`, order).pipe(
      tap((response: CreateOrderResponse) => {
        if (response.guestAccessToken) {
          sessionStorage.setItem(this.guestTokenKey(response.id), response.guestAccessToken);
        }
      }),
    );
  }

  getById(id: number | string): Observable<Order> {
    return this.http.get<Order>(`${environment.apiUrl}/orders/${id}`, {
      headers: this.guestTokenHeaders(id),
    });
  }

  /** The signed-in customer's own orders, newest first. */
  listMine(): Observable<Order[]> {
    return this.http.get<Order[]>(`${environment.apiUrl}/orders`);
  }

  /** Looks an order up by its number and the email it was placed with. */
  track(orderId: number | string, email: string): Observable<Order> {
    return this.http.post<Order>(`${environment.apiUrl}/orders/track`, { orderId, email });
  }

  cancel(id: number | string): Observable<Order> {
    return this.http.post<Order>(
      `${environment.apiUrl}/orders/${id}/cancel`,
      {},
      { headers: this.guestTokenHeaders(id) },
    );
  }

  startPayment(id: number | string, phone: string): Observable<{ reference: string }> {
    return this.http.post<{ reference: string }>(
      `${environment.apiUrl}/payments/orders/${id}/checkout`,
      { phone },
      { headers: this.guestTokenHeaders(id) },
    );
  }

  verifyPayment(id: number | string, reference: string): Observable<PaymentVerification> {
    return this.http.post<PaymentVerification>(
      `${environment.apiUrl}/payments/paypack/verify`,
      { reference },
      { headers: this.guestTokenHeaders(id) },
    );
  }

  private guestTokenHeaders(id: number | string): Record<string, string> {
    const guestAccessToken = sessionStorage.getItem(this.guestTokenKey(id));
    return guestAccessToken ? { 'X-Guest-Order-Token': guestAccessToken } : {};
  }

  private guestTokenKey(id: number | string): string {
    return `gather-guest-order-${id}`;
  }
}
