import { describe, expect, it } from 'vitest';
import { href, parseRoute } from '../../src/app/router';

describe('Training-Adressen', () => {
  it('Startbrett öffnet genau dieses Puzzle; alte „mehr“-Links führen zu meinen Fehlern', () => {
    const id = 'chesscom-abc:13';
    const link = href({ page: 'training', mode: 'fehler', start: id });
    expect(link).toBe('#/training/fehler/chesscom-abc%3A13');
    expect(parseRoute(link)).toEqual({ page: 'training', mode: 'fehler', start: id });
    expect(parseRoute('#/training/fehler')).toEqual({ page: 'training', mode: 'fehler' });
    expect(parseRoute('#/training/mehr')).toEqual({ page: 'training', mode: 'fehler' });
  });
});
