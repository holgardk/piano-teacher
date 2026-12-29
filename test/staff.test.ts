import { describe, expect, it } from 'vitest';
import { ledgerSteps, spell, staffPos } from '../shared/staff';

describe('staff geometry', () => {
  it('puts middle C on the first ledger line below the staff and E on the bottom line', () => {
    expect(staffPos(60)).toEqual({ step: 28, sharp: false });
    expect(staffPos(64).step).toBe(30);
    expect(staffPos(77).step).toBe(38); // F5, top line
  });

  it('draws a sharp on the letter below', () => {
    expect(staffPos(61)).toEqual({ step: 28, sharp: true });
    expect(staffPos(66)).toEqual({ step: 31, sharp: true });
  });

  it('adds ledger lines only where the note sits on or beyond them', () => {
    expect(ledgerSteps(28)).toEqual([28]);
    expect(ledgerSteps(26)).toEqual([28, 26]);
    expect(ledgerSteps(27)).toEqual([28]);
    expect(ledgerSteps(30)).toEqual([]);
    expect(ledgerSteps(39)).toEqual([]);
    expect(ledgerSteps(40)).toEqual([40]);
  });

  it('spells a key the way the music says: B flat is not A sharp, and C flat is a white key', () => {
    expect(spell(61)).toEqual({ step: 28, alter: 1 });
    expect(spell(70, -1)).toEqual({ step: 34, alter: -1 });
    expect(spell(71, -1)).toEqual({ step: 35, alter: -1 });
    expect(spell(65, 1)).toEqual({ step: 30, alter: 1 });
  });

  it('knows the ledger lines of the bass staff: middle C above, low E and C below', () => {
    expect(ledgerSteps(28, 'bass')).toEqual([28]);
    expect(ledgerSteps(14, 'bass')).toEqual([16, 14]);
    expect(ledgerSteps(22, 'bass')).toEqual([]);
  });
});
