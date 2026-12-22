// Ilustrações leves em SVG no lugar das capturas do produto (o labs é público e não leva telas do produto; na Etapa 2
// entram as capturas reais). Cada uma é uma imagem com nome acessível, sem nada clicável dentro.
interface Props {
  label: string;
}

const SKY = '#1f2a44';

export function CityIllustration({ label }: Props) {
  const buildings = [
    { x: 30, h: 70, c: '#4f7cff' },
    { x: 80, h: 110, c: '#7c5cff' },
    { x: 130, h: 85, c: '#2fb3a3' },
    { x: 180, h: 130, c: '#f2a541' },
    { x: 230, h: 95, c: '#e25d7a' },
  ];
  return (
    <svg viewBox="0 0 300 180" role="img" aria-label={label} className="illustration">
      <rect width="300" height="180" fill={SKY} />
      <polygon points="0,150 150,120 300,150 150,180" fill="#2e3b5e" />
      {buildings.map((b) => (
        <g key={b.x}>
          <rect x={b.x} y={150 - b.h} width="36" height={b.h} fill={b.c} rx="3" />
          <rect x={b.x + 8} y={150 - b.h + 10} width="8" height="8" fill="#fff" opacity="0.7" />
          <rect x={b.x + 20} y={150 - b.h + 10} width="8" height="8" fill="#fff" opacity="0.7" />
        </g>
      ))}
      <circle cx="155" cy="160" r="5" fill="#fff" />
    </svg>
  );
}

export function RoomIllustration({ label }: Props) {
  return (
    <svg viewBox="0 0 300 180" role="img" aria-label={label} className="illustration">
      <rect width="300" height="180" fill="#26324f" />
      <polygon points="0,130 300,130 300,180 0,180" fill="#3a4870" />
      <rect x="40" y="35" width="90" height="55" fill="#f4f6fb" rx="3" />
      <rect x="50" y="47" width="60" height="6" fill="#4f7cff" />
      <rect x="50" y="60" width="45" height="6" fill="#9aa7c7" />
      <rect x="160" y="35" width="90" height="55" fill="#111827" rx="3" />
      <polygon points="198,52 198,74 216,63" fill="#fff" />
      <rect x="125" y="105" width="50" height="30" fill="#f2a541" rx="4" />
      <text x="150" y="125" textAnchor="middle" fontSize="14" fill="#1f2a44" fontFamily="sans-serif">?</text>
    </svg>
  );
}

export function EditorIllustration({ label }: Props) {
  const cells = Array.from({ length: 5 }, (_, i) => i);
  return (
    <svg viewBox="0 0 300 180" role="img" aria-label={label} className="illustration">
      <rect width="300" height="180" fill="#f4f6fb" />
      {cells.map((i) => (
        <line key={`v${i}`} x1={40 + i * 55} y1="20" x2={40 + i * 55} y2="160" stroke="#d5dbea" />
      ))}
      {cells.map((i) => (
        <line key={`h${i}`} x1="40" y1={20 + i * 35} x2="260" y2={20 + i * 35} stroke="#d5dbea" />
      ))}
      <rect x="50" y="30" width="45" height="25" fill="#4f7cff" rx="3" />
      <rect x="160" y="65" width="45" height="25" fill="#2fb3a3" rx="3" />
      <rect x="105" y="100" width="45" height="25" fill="#e25d7a" rx="3" stroke="#1f2a44" strokeWidth="2" strokeDasharray="4 3" />
    </svg>
  );
}
