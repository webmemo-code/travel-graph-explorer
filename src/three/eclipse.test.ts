import { describe, expect, it } from 'vitest';
import { eclipsing } from './eclipse';

const at = (x: number, y = 0, z = 44) => ({ x, y, z });

describe('eclipsing marks (#161)', () => {
  it('hides a logo drawn almost on top of the selected one', () => {
    // 25hours Hotels and GetYourGuide ended up 0.12 units apart.
    const hidden = eclipsing({ key: '25h', at: at(0), r: 1.1 }, [{ key: 'gyg', at: at(0.12), r: 1.1 }]);
    expect([...hidden]).toEqual(['gyg']);
  });

  it('keeps marks that only sit nearby, and never the selection itself', () => {
    const sel = { key: 'aman', at: at(0), r: 1.1 };
    const hidden = eclipsing(sel, [sel, { key: 'far', at: at(4), r: 1.1 }, { key: 'small', at: at(1.8), r: 0.3 }]);
    expect(hidden.size).toBe(0);
  });

  it('counts the size of both marks', () => {
    const sel = { key: 'a', at: at(0), r: 1.1 };
    expect(eclipsing(sel, [{ key: 'big', at: at(2.5), r: 1.4 }]).has('big')).toBe(true);
    expect(eclipsing(sel, [{ key: 'dot', at: at(2.5), r: 0.25 }]).has('dot')).toBe(false);
  });
});
