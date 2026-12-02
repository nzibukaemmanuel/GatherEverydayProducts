import { describe, expect, it } from 'vitest';
import { describeOrderStatus, pillClass } from './order-status';

describe('describeOrderStatus', () => {
  it('reports cancelled orders as bad', () => {
    expect(describeOrderStatus({ status: 'cancelled', fulfillment_status: 'processing' })).toEqual({
      label: 'Cancelled',
      tone: 'bad',
    });
  });

  it('reports unpaid orders as awaiting payment', () => {
    expect(describeOrderStatus({ status: 'pending', fulfillment_status: 'processing' }).label).toBe(
      'Awaiting payment',
    );
  });

  it('follows fulfillment once an order is paid', () => {
    const label = (fulfillment_status: 'processing' | 'shipped' | 'delivered') =>
      describeOrderStatus({ status: 'paid', fulfillment_status }).label;
    expect(label('processing')).toBe('Paid · preparing');
    expect(label('shipped')).toBe('Shipped');
    expect(label('delivered')).toBe('Delivered');
  });
});

describe('pillClass', () => {
  it('maps tones to pill styles', () => {
    expect(pillClass('ok')).toBe('pill pill--ok');
    expect(pillClass('bad')).toBe('pill pill--bad');
    expect(pillClass('neutral')).toBe('pill');
  });
});
