// Loyalty card stamps: a gold coin with a saree border around the shop logo, and the gift in the last place.
const N = 28;
const turns = Array.from({ length: N }, (_, i) => (360 / N) * i);

export function CoinStamp({ logo }: { logo: string }) {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="100" r="98" fill="#c9a227" />
      <circle cx="100" cy="100" r="93" fill="#f0cf5b" />
      {turns.map((a) => (
        <g key={a} transform={`rotate(${a} 100 100)`} fill="#4b1d6b"><path d="M93 22 L100 8 L107 22Z" /><circle cx="100" cy="29" r="2.4" /></g>
      ))}
      <circle cx="100" cy="100" r="64" fill="#4b1d6b" stroke="#c9a227" strokeWidth="4" />
      <image href={logo} x="44" y="44" width="112" height="112" />
    </svg>
  );
}

export function GiftPlace({ label }: { label: string }) {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="100" r="93" fill="none" stroke="#b79fcb" strokeWidth="5" strokeDasharray="13 10" />
      <path d="M62 72H138V90H62ZM69 90V122H131V90M100 72V122M100 71C78 71 74 48 88 48C97 48 100 62 100 71C100 62 103 48 112 48C126 48 122 71 100 71"
        fill="none" stroke="#f3d977" strokeWidth="6" strokeLinejoin="round" />
      <text x="100" y="158" fontSize={label.length > 5 ? 26 : 32} fontWeight="800" textAnchor="middle" fill="#f3d977">{label}</text>
    </svg>
  );
}
