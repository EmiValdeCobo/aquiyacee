import { ImageResponse } from 'next/og';

export async function renderBrandSocialImage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const isSpanish = locale === 'es';
  const headline = isSpanish
    ? 'Aquí yacen las ideas que esperan a alguien.'
    : 'Here lie the ideas that are waiting for someone.';
  const supportingText = isSpanish
    ? 'Una vela, una flor, unas palabras de aliento. Cada idea merece un lugar donde descansar.'
    : 'A candle, a flower, a little encouragement. Every idea deserves a place to rest.';

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          padding: 34,
          display: 'flex',
          backgroundColor: '#2F4A2A',
          color: '#ECE8DC',
        }}
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            padding: '48px 58px',
            display: 'flex',
            alignItems: 'center',
            border: '1px solid #6F8A4F',
            borderRadius: 22,
            backgroundColor: '#18261A',
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', paddingRight: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <svg width="68" height="68" viewBox="0 0 64 64">
                <rect width="64" height="64" rx="14" fill="#22361F" />
                <path d="M16 54V30a16 16 0 0 1 32 0v24H16Z" fill="#C3C0B4" />
                <path d="M32 25c-5 6-5.5 8.5-3.2 11.4a5.4 5.4 0 0 0 6.4 0C37.5 33.5 37 31 32 25Z" fill="#22361F" />
                <path d="M29.5 37h5v8h-5z" fill="#22361F" />
              </svg>
              <div style={{ fontSize: 36, fontWeight: 600 }}>Aquí Yace</div>
            </div>
            <div
              style={{
                marginTop: 44,
                maxWidth: 625,
                fontSize: 49,
                fontWeight: 600,
                lineHeight: 1.15,
              }}
            >
              {headline}
            </div>
            <div style={{ marginTop: 24, maxWidth: 580, fontSize: 23, lineHeight: 1.45, color: '#AEB2A0' }}>
              {supportingText}
            </div>
          </div>
          <div style={{ width: 320, height: 390, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="300" height="350" viewBox="0 0 300 350">
              <ellipse cx="150" cy="317" rx="126" ry="22" fill="#22361F" />
              <path
                d="M72 296V139a78 78 0 0 1 156 0v157H72Z"
                fill="#99968A"
                stroke="#C3C0B4"
                strokeWidth="8"
              />
              <path d="M116 197h68" fill="none" stroke="#6A675E" strokeWidth="7" strokeLinecap="round" />
              <rect x="137" y="258" width="26" height="43" rx="3" fill="#EFE6CF" />
              <path d="M150 225c-13 16-14 25-7 33a10 10 0 0 0 14 0c7-8 6-17-7-33Z" fill="#F2B84B" />
            </svg>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
