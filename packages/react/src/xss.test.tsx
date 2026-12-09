// @vitest-environment jsdom
import { toSafeString } from '@super-pagination/core';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const PAYLOADS = [
  '<img src=x onerror="window.__xss = 1">',
  '"><script>window.__xss = 1</script>',
  "'`<svg onload=window.__xss=1>",
  '<a href="javascript:window.__xss=1">x</a>',
];

describe('XSS: документированные способы вывода записей', () => {
  it.each(PAYLOADS)('текстовый узел React не создаёт элементов: %s', (payload) => {
    const { container } = render(<li>{payload}</li>);
    expect(container.querySelectorAll('img, script, svg, a')).toHaveLength(0);
    expect(container.textContent).toBe(payload);
  });

  it.each(PAYLOADS)('dangerouslySetInnerHTML + toSafeString не создаёт элементов: %s', (payload) => {
    const { container } = render(<li dangerouslySetInnerHTML={{ __html: toSafeString(payload) }} />);
    expect(container.querySelectorAll('img, script, svg, a')).toHaveLength(0);
    expect(container.textContent).toBe(payload);
    expect(Reflect.get(window, '__xss')).toBeUndefined();
  });

  it('атрибут title с toSafeString не выходит из кавычек', () => {
    const { container } = render(<li title={toSafeString('" onmouseover="window.__xss=1')}>x</li>);
    const li = container.querySelector('li');
    expect(li?.getAttributeNames()).toEqual(['title']);
  });
});
