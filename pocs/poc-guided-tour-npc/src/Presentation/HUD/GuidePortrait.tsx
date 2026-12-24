// O retrato da guia, desenhado na PoC (SVG, sem imagem a baixar): o rosto, o cabelo e o crachá. É decorativo: o nome
// dela está escrito ao lado, então o leitor de tela pula o desenho.
export function GuidePortrait() {
  return (
    <svg className="guide-portrait" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="32" fill="#0c8599" />
      <path d="M12 64c2-14 10-20 20-20s18 6 20 20z" fill="#fab005" />
      <rect x="27" y="50" width="10" height="7" rx="1.5" fill="#f8fafc" />
      <path d="M16 30c0-12 7-19 16-19s16 7 16 19c0 6-2 10-4 12H20c-2-2-4-6-4-12z" fill="#5c3d2e" />
      <ellipse cx="32" cy="31" rx="11" ry="13" fill="#f1c27d" />
      <path d="M21 26c3-7 8-9 11-9s9 2 11 9c-5-3-12-4-22 0z" fill="#5c3d2e" />
      <circle cx="27.5" cy="31" r="1.6" fill="#1b1c1f" />
      <circle cx="36.5" cy="31" r="1.6" fill="#1b1c1f" />
      <path d="M27.5 37.5c2.5 2.4 6.5 2.4 9 0" stroke="#9c3d2e" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}
