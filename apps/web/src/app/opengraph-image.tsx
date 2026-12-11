import { ImageResponse } from 'next/og';

export const alt = 'Reiy Finance: clear commands for US stocks on Solana';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/**
 * The social card. Satori renders it outside the page, so it cannot read the CSS tokens: it uses
 * plain black, white and white at reduced opacity, the same monochrome the site uses.
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 72,
        padding: '0 96px',
        background: 'black',
        backgroundImage:
          'radial-gradient(60% 80% at 20% 30%, rgba(255,255,255,0.10), transparent 70%)',
        color: 'white',
      }}
    >
      <svg width="260" height="260" viewBox="0 0 512 512" fill="none">
        <path d="M242 32H312V204.308L242 273.231V32Z" fill="white" />
        <path d="M172 414.462L102 483.385V385.923L172 317V414.462Z" fill="white" />
        <path d="M172 93L102 161.923V134.923L172 66V93Z" fill="#202020" />
        <path d="M172 127L102 195.923V168.923L172 100V127Z" fill="#3A3A3A" />
        <path d="M172 161L102 229.923V202.923L172 134V161Z" fill="#3A3A3A" />
        <path d="M172 219L102 287.923V236.923L172 168V219Z" fill="#727272" />
        <path d="M172 310L102 378.923V294.923L172 226V310Z" fill="#B2B2B2" />
        <path d="M409 231L339 299.923V273.23L409 204.308V231Z" fill="#202020" />
        <path d="M409 260.692L339 329.615V302.923L409 234V260.692Z" fill="#3A3A3A" />
        <path d="M409 290.692L339 359.615V332.923L409 264V290.692Z" fill="#727272" />
        <path d="M409 338.692L339 407.615V362.923L409 294V338.692Z" fill="#B2B2B2" />
        <path d="M409 409.692L339 478.615V410.923L409 342V409.692Z" fill="white" />
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ fontSize: 34, letterSpacing: 6, color: 'rgba(255,255,255,0.6)' }}>
          REIY FINANCE
        </div>
        <div style={{ fontSize: 72, lineHeight: 1.05, letterSpacing: -2, maxWidth: 680 }}>
          US stocks on Solana, one clear command at a time.
        </div>
        <div style={{ fontSize: 30, color: 'rgba(255,255,255,0.6)' }}>
          Safety-checked. Gasless from USDC.
        </div>
      </div>
    </div>,
    size,
  );
}
