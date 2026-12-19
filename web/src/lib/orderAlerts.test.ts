import { describe, expect, it } from 'vitest';
import { freshOrders, mergeSeen, type NewOrder } from './orderAlerts';

const o = (id: string): NewOrder => ({ id, order_no: id, name: 'A', total: 100, created_at: '2026-12-19T04:00:00Z' });

describe('order alerts', () => {
  it('announces nothing on the first run of a device', () => {
    expect(freshOrders([o('a'), o('b')], null)).toEqual([]);
  });
  it('announces only orders not seen before', () => {
    expect(freshOrders([o('a'), o('b'), o('c')], ['a']).map((x) => x.id)).toEqual(['b', 'c']);
  });
  it('remembers announced orders without repeats', () => {
    expect(mergeSeen(['a'], [o('a'), o('b')])).toEqual(['a', 'b']);
    expect(mergeSeen(null, [o('x')])).toEqual(['x']);
  });
});
