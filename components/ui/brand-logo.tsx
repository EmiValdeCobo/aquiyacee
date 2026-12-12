/** Small grave-and-candle mark paired with the Aquí Yace wordmark. */
export function BrandLogo() {
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        width="30"
        height="30"
        focusable="false"
        style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: '8px' }}
      >
        <rect width="64" height="64" rx="14" fill="var(--grass-deep)" />
        <path d="M16 54V30a16 16 0 0 1 32 0v24H16Z" fill="var(--stone-light)" />
        <path d="M32 25c-5 6-5.5 8.5-3.2 11.4a5.4 5.4 0 0 0 6.4 0C37.5 33.5 37 31 32 25Z" fill="var(--grass-deep)" />
        <path d="M29.5 37h5v8h-5z" fill="var(--grass-deep)" />
      </svg>
      <span>Aquí Yace</span>
    </>
  );
}
