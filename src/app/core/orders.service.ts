import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';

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
  status: 'pending' | 'paid' | 'cancelled';
  subtotal: number;
  shipping_fee: number;
  total: number;
  shipping_name: string;
  shipping_address: string;
  shipping_city: string;
  shipping_postal: string;
  shipping_country: string;
  created_at: string;
  items: OrderItem[];
}

interface CreateOrderResponse extends Order {
  guestAccessToken?: string;
}

@Injectable({ providedIn: 'root' })
export class OrdersService {
  constructor(private readonly http: HttpClient) {}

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
    const guestAccessToken = sessionStorage.getItem(this.guestTokenKey(id));
    return this.http.get<Order>(`${environment.apiUrl}/orders/${id}`, {
      headers: guestAccessToken ? { 'X-Guest-Order-Token': guestAccessToken } : {},
    });
  }

  private guestTokenKey(id: number | string): string {
    return `gather-guest-order-${id}`;
  }
}
