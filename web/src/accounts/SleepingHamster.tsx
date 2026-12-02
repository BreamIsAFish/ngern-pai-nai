export default function SleepingHamster() {
  return <span aria-hidden="true" className="sleeping-hamster">
    <i className="hamster-z hamster-z-one">z</i><i className="hamster-z hamster-z-two">z</i><i className="hamster-z hamster-z-three">z</i>
    <svg viewBox="0 0 120 84" width="104" height="72" role="img" aria-label="Golden hamster sleeping">
      <defs><radialGradient id="hamster-fur" cx="38%" cy="28%" r="80%"><stop offset="0" stopColor="#f8c58a"/><stop offset=".55" stopColor="#e9a25f"/><stop offset="1" stopColor="#dc9150"/></radialGradient></defs>
      <ellipse cx="60" cy="80" rx="40" ry="3.5" fill="#000" opacity=".2"/>
      <g className="hamster-breath">
        <ellipse cx="36" cy="27" rx="10" ry="9.5" fill="#e3964f"/><ellipse cx="36.5" cy="28" rx="5.6" ry="5.2" fill="#f4a9a8"/>
        <ellipse cx="84" cy="27" rx="10" ry="9.5" fill="#e3964f"/><ellipse cx="83.5" cy="28" rx="5.6" ry="5.2" fill="#f4a9a8"/>
        <path d="M13 64C13 36 33 21 60 21s47 15 47 43c0 11-8 16-19 16H32c-11 0-19-5-19-16Z" fill="url(#hamster-fur)"/>
        <path d="M60 23c-4 4-5 10-3 14m3-14c4 4 5 10 3 14" stroke="#d88d4c" strokeWidth="2" fill="none" strokeLinecap="round" opacity=".6"/>
        <ellipse cx="60" cy="59" rx="28" ry="20" fill="#fff3df"/><path d="M44 52q5.5 4.5 11 0M65 52q5.5 4.5 11 0" stroke="#4a3328" strokeWidth="2.4" fill="none" strokeLinecap="round"/>
        <ellipse cx="40" cy="60" rx="5.5" ry="3.4" fill="#f7a3a0" opacity=".75"/><ellipse cx="80" cy="60" rx="5.5" ry="3.4" fill="#f7a3a0" opacity=".75"/><ellipse cx="60" cy="57.5" rx="2.8" ry="2" fill="#e5868c"/>
        <path d="M57 61q3 2.6 6 0" stroke="#a0614c" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <ellipse cx="51" cy="75" rx="6.5" ry="4.2" fill="#ffe7c9" stroke="#e8b98a" strokeWidth=".8"/><ellipse cx="69" cy="75" rx="6.5" ry="4.2" fill="#ffe7c9" stroke="#e8b98a" strokeWidth=".8"/>
        <path d="M48.5 74v2.5M51 73.5v3M53.5 74v2.5M66.5 74v2.5M69 73.5v3M71.5 74v2.5" stroke="#e0a978" strokeWidth=".9" strokeLinecap="round"/>
      </g>
    </svg>
  </span>
}
