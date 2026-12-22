/** Eigen tekening: kranen, containers en lampen op de kade. */
export function Harbour() {
  const lamps = [90, 330, 560, 800, 1010, 1250];
  const crane = (x: number, s: number) => (
    <g key={x} transform={`translate(${x} ${300 - 210 * s}) scale(${s})`} fill="none" stroke="#1c3338" strokeWidth="7">
      <path d="M20 210V60M80 210V60M20 60h60M20 135h60M20 210l60-75M80 135L20 60M-90 60H190M50 60V10M50 10L-90 60M50 10L190 60" />
      <path d="M-60 60v60" strokeWidth="2" />
      <rect x="-78" y="120" width="36" height="16" fill="#1c3338" stroke="none" />
    </g>
  );
  const boxes = [
    [180, 2], [226, 3], [272, 1], [470, 2], [516, 1], [690, 3], [736, 2], [890, 1], [936, 3], [1110, 2], [1156, 2], [1330, 1],
  ] as const;
  return (
    <svg viewBox="0 0 1400 460" preserveAspectRatio="xMidYMax slice" aria-hidden="true" className="h-full w-full">
      <defs>
        <radialGradient id="gloed">
          <stop offset="0" stopColor="#f5a53a" stopOpacity=".5" />
          <stop offset="1" stopColor="#f5a53a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="spiegel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f5a53a" stopOpacity=".55" />
          <stop offset="1" stopColor="#f5a53a" stopOpacity="0" />
        </linearGradient>
      </defs>
      {crane(380, 1.1)}
      {crane(1020, 1.25)}
      {crane(690, 0.75)}
      {boxes.map(([x, height]) =>
        Array.from({ length: height }, (_, i) => (
          <rect key={`${x}-${i}`} x={x} y={278 - i * 22} width="44" height="20" fill={i % 2 ? "#1a3035" : "#21393f"} />
        )),
      )}
      <rect y="298" width="1400" height="8" fill="#274046" />
      <rect y="306" width="1400" height="154" fill="#0c181b" />
      {lamps.map((x, i) => (
        <g key={x}>
          <path d={`M${x} 298V212`} stroke="#274046" strokeWidth="3" />
          <circle cx={x} cy="210" r="85" fill="url(#gloed)" />
          <circle cx={x} cy="210" r="4.5" fill="#ffd9a0" />
          {Array.from({ length: 8 }, (_, n) => (
            <rect
              key={n}
              x={x - 11 + ((n * 7 + i * 5) % 9) - 4}
              y={314 + n * 15}
              width={26 - n * 2}
              height="4"
              fill="url(#spiegel)"
              opacity={1 - n * 0.11}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
