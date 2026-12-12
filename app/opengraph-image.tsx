import { ImageResponse } from 'next/og';

export const alt = 'Job tracker for freshers and juniors: X, Reddit, LinkedIn and Naukri in one list';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// Same palette as globals.css.
export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#fbf8f1', color: '#1c1b19', padding: '64px 72px', fontFamily: 'serif' }}>
        <div style={{ display: 'flex', fontSize: 24, letterSpacing: 3, color: '#6e695f', fontFamily: 'monospace' }}>
          FRESHERS + JUNIORS · INDIA · X, REDDIT, LINKEDIN, NAUKRI
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 88, fontWeight: 700, lineHeight: 1.05 }}>
          <span>Job tracker for</span>
          <span style={{ display: 'flex' }}>
            <span style={{ background: 'rgba(255, 222, 64, 0.75)', padding: '0 12px' }}>freshers and juniors</span>
          </span>
        </div>
        <div style={{ display: 'flex', fontSize: 30, color: '#1c1b19', fontFamily: 'sans-serif', borderTop: '2px solid #1c1b19', paddingTop: 26 }}>
          4 sources in one list · sorted by level · listings over 30 days old thrown out
        </div>
      </div>
    ),
    size,
  );
}
