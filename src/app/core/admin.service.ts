import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Order } from './orders.service';

export interface AdminOrder extends Order {
  customer_email: string;
}

export interface AdminStats {
  products: number;
  outOfStock: number;
  lowStock: number;
  pendingOrders: number;
  toShip: number;
  subscribers: number;
}

export type FulfillmentStatus = Order['fulfillment_status'];

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/admin`;

  stats(): Observable<AdminStats> {
    return this.http.get<AdminStats>(`${this.base}/stats`);
  }

  listOrders(status?: Order['status']): Observable<AdminOrder[]> {
    return this.http.get<AdminOrder[]>(`${this.base}/orders`, {
      params: status ? { status } : {},
    });
  }

  setFulfillment(
    id: number,
    status: FulfillmentStatus,
    trackingNote: string,
  ): Observable<AdminOrder> {
    return this.http.patch<AdminOrder>(`${this.base}/orders/${id}/fulfillment`, {
      status,
      trackingNote,
    });
  }

  cancelOrder(id: number): Observable<AdminOrder> {
    return this.http.post<AdminOrder>(`${this.base}/orders/${id}/cancel`, {});
  }
}
