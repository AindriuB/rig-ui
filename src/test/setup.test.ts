describe('jsdom polyfills', () => {
  it('provides ResizeObserver', () => {
    expect(typeof ResizeObserver).toBe('function');
  });
  it('provides matchMedia that never matches', () => {
    const mq = window.matchMedia('(min-width: 1px)');
    expect(mq.matches).toBe(false);
    expect(typeof mq.addEventListener).toBe('function');
    mq.addEventListener('change', () => {});
  });
  it('provides DOMMatrixReadOnly', () => {
    expect(typeof DOMMatrixReadOnly).toBe('function');
  });
  it('provides scrollIntoView', () => {
    expect(typeof Element.prototype.scrollIntoView).toBe('function');
  });
});
