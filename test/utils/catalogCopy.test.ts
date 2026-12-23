import { describe, expect, test } from 'bun:test';
import { copyName, copyCatalogCode } from '../../utils/catalogCopy';

describe('catalog copy suggestions', () => {
  test('checks names case-insensitively even after truncating at the package limit', () => {
    const name = '📦'.repeat(150);
    const first = copyName(name, [], 150, 'Copia');
    const second = copyName(name, [{ name: first.toUpperCase() }], 150, 'Copia');
    expect(first).toBe('📦'.repeat(142) + ' (Copia)');
    expect(second).toBe('📦'.repeat(140) + ' (Copia 2)');
    expect(copyName('a'.repeat(255), [], 255, 'Copy')).toBe('a'.repeat(248) + ' (Copy)');
  });

  test('reserves space for the code suffix and requires a new code for invalid legacy values', () => {
    expect(copyCatalogCode('a'.repeat(50), [])).toBe('a'.repeat(45) + '-COPY');
    expect(copyCatalogCode('PV_1', [null, 'pv_1-copy', 'PV_1-COPY-2'])).toBe('PV_1-COPY-3');
    expect(copyCatalogCode('', [])).toBe('');
    expect(copyCatalogCode('A/B', [])).toBe('');
  });
});
