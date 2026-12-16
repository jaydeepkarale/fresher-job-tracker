import { ImageResponse } from 'next/og';

export const alt = 'Job tracker for freshers and juniors: X, Reddit, LinkedIn and Naukri in one run';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// Same palette as globals.css: the run as a metro line, one colour per source.
const stations = [
  { name: 'X', c: '#1d2433' },
  { name: 'Reddit', c: '#e8590c' },
  { name: 'LinkedIn', c: '#1c64d9' },
  { name: 'Naukri', c: '#e0a800' },
];

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#f6f7f9', color: '#111a2c', padding: '72px 80px', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 84, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2 }}>Job tracker for freshers and juniors</div>
          <div style={{ display: 'flex', fontSize: 32, color: '#566176', marginTop: 24 }}>One run, sorted by experience, nothing older than 30 days, fee-charging drives flagged.</div>
        </div>
        <div style={{ display: 'flex', position: 'relative', justifyContent: 'space-between', padding: '0 40px' }}>
          <div style={{ position: 'absolute', left: 80, right: 80, top: 17, height: 10, display: 'flex' }}>
            {stations.slice(1).map((s) => <div key={s.name} style={{ flex: 1, background: s.c }} />)}
          </div>
          {stations.map((s) => (
            <div key={s.name} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 120 }}>
              <div style={{ width: 44, height: 44, borderRadius: 22, background: '#fff', border: `9px solid ${s.c}` }} />
              <div style={{ fontSize: 30, fontWeight: 700, marginTop: 14 }}>{s.name}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
