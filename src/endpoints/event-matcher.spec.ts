import { matchesEventType } from './event-matcher';

describe('matchesEventType', () => {
  it('matches everything when no patterns are set', () => {
    expect(matchesEventType([], 'order.created')).toBe(true);
  });

  it('matches exact types only', () => {
    expect(matchesEventType(['order.created'], 'order.created')).toBe(true);
    expect(matchesEventType(['order.created'], 'order.updated')).toBe(false);
  });

  it('supports trailing wildcards without leaking into sibling prefixes', () => {
    expect(matchesEventType(['order.*'], 'order.created')).toBe(true);
    expect(matchesEventType(['order.*'], 'order.item.added')).toBe(true);
    expect(matchesEventType(['order.*'], 'orders.created')).toBe(false);
  });

  it('supports a global wildcard', () => {
    expect(matchesEventType(['*'], 'anything.at.all')).toBe(true);
  });
});
