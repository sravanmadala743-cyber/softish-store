export function ProductGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="product-grid product-grid--skeleton" role="status" aria-label="Loading products">
      {Array.from({ length: count }, (_, index) => (
        <article className="product-skeleton" key={index} aria-hidden="true">
          <div className="product-skeleton__art" />
          <div className="product-skeleton__eyebrow"><i /><i /></div>
          <i className="product-skeleton__title" />
          <i className="product-skeleton__copy" />
        </article>
      ))}
      <span className="sr-only">Loading approved products…</span>
    </div>
  );
}
