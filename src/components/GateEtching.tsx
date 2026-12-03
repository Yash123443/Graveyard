import { memo } from 'react'

const spearHeights = [138, 132, 126, 120, 114, 108, 103, 99]
const graves = [[67, 202, 0.64], [99, 200, 0.47], [128, 199, 0.9], [175, 201, 0.58], [498, 197, 0.8], [549, 200, 0.6], [595, 203, 1.15]]

/** A small two-colour engraving for first paint, before WebGL or scene textures arrive. */
export const GateEtching = memo(function GateEtching() {
  return <svg className="gate-etching" viewBox="0 0 680 258" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="ge-horizon" x2="0" y2="1">
        <stop stopColor="#121b23" stopOpacity="0" /><stop offset=".65" stopColor="#49505f" stopOpacity=".82" />
        <stop offset="1" stopColor="#736451" stopOpacity=".34" />
      </linearGradient>
      <radialGradient id="ge-moon" cx=".32" cy=".3" r=".84">
        <stop stopColor="#ffedc5" /><stop offset=".67" stopColor="#d2bb8b" /><stop offset="1" stopColor="#8c8064" />
      </radialGradient>
      <radialGradient id="ge-halo"><stop stopColor="#e3c695" stopOpacity=".38" /><stop offset="1" stopColor="#d5bc84" stopOpacity="0" /></radialGradient>
      <radialGradient id="ge-glow"><stop stopColor="#ffd478" stopOpacity=".96" /><stop offset=".3" stopColor="#ffac45" stopOpacity=".52" /><stop offset="1" stopColor="#ea8d39" stopOpacity="0" /></radialGradient>
      <pattern id="ge-hatch" width="3.6" height="3.6" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
        <path d="M0 0V3.6" stroke="#c0a783" strokeWidth=".8" opacity=".57" />
      </pattern>
      <pattern id="ge-scrape" width="14" height="6" patternUnits="userSpaceOnUse">
        <path d="M0 2h8m2 3h3" fill="none" stroke="#6f654f" strokeWidth=".65" />
      </pattern>
      <clipPath id="ge-disc"><circle cx="384" cy="82" r="53" /></clipPath>
      <path id="ge-bat" d="M0 1l-1.2-2.4L-2 .4C-5-3-9-3.3-14-2c4.2.9 5.2 3.2 5.6 5.3 2.6-1.4 3.7-.9 5.7 1.1L0 6l2.7-1.6c2-2 3.1-2.5 5.7-1.1.4-2.1 1.4-4.4 5.6-5.3C9-3.3 5-3 2 .4l-.8-2.8Z" />
      <g id="ge-headstone"><path d="M-6 0v-12q0-8 6-9 6 1 6 9V0m-14 0H8v3H-8Z" /><path d="M-4-12q0-5 4-6m0 4v7m-2-5h4" fill="none" stroke="#a6aa90" strokeWidth=".8" /></g>
      <g id="ge-lantern">
        <circle className="ge-lantern-glow" cy="-5" r="23" fill="url(#ge-glow)" />
        <path d="M-3 1h6l3-12-6-6-6 6Zm-4-12H7M-2-17l2-4 2 4" fill="#2e2822" stroke="#bc9666" strokeWidth=".9" />
        <path d="M-3.8-10h3v8h-1.8Zm4.7 0h3l-1.3 8H.9Z" fill="#ffc263" />
        <path d="M0-1q-2-1.6.3-6 .3 2 1 3.6Q2-2 0-1Z" fill="#fff0bd" />
      </g>
      <g id="ge-pier">
        <path d="M-12 208V120l-4-4v-4l5-3 3-5h16l3 5 5 3v4l-4 4v88l4 3v4h-32v-4Z" fill="#202725" stroke="#9f8768" />
        <path d="M-11 120H9M-12 135H9m-21 16H9m-21 17H9m-21 17H9m-21 17H9m-15-66v15m9 0v17m-9 0v17m9 0v17m-16 8h24" fill="none" stroke="#7a7462" strokeWidth=".8" />
        <path d="M-11 121h9v85h-9Z" fill="url(#ge-hatch)" />
        <path d="M8 120h4v87H8Z" fill="#a18d6e" opacity=".55" />
        <path d="M-15 113h30m-23-8h16m-23 107h30" fill="none" stroke="#d0ad79" />
        <use href="#ge-lantern" y="103" />
      </g>
      <g id="ge-leaf">
        <path d="M236 142Q280 137 337 101v111H236Z" fill="#10191b" fillOpacity=".64" stroke="#161d1d" strokeWidth="3" />
        {spearHeights.map((top, i) => <g key={top} transform={`translate(${241 + i * 13} 0)`}>
          <path d={`M0 ${top}V211`} stroke="#141c1c" strokeWidth="3.4" /><path d={`M.9 ${top}V211`} stroke="#a58a66" strokeWidth=".9" />
          <path d={`M0 ${top - 6}l2.1 5.3L0 ${top + 2}l-2.1-2.7Z`} fill="#cfb586" />
        </g>)}
        <path d="M235 143Q282 138 337 101m-102 48q47-5 102-42m-102 85h102m-102 16h102" fill="none" stroke="#c4a97f" strokeWidth="1.3" />
        <path d="M237 190c18-22 33-17 32-8-.7 7-11 6-9 0 2-5 8 0 3 1m6-2c4-14 14-18 25-15 14 4 19-14 12-17-8-4-12 7-5 8m-9 10c23 4 26 17 19 19-5 2-6-5-2-5m-25-44 10 10 13-22" fill="none" stroke="#bf9866" strokeWidth="1.65" strokeLinecap="round" />
      </g>
      <g id="ge-bough" fill="#12191a">
        <path d="M0 191c10-26 20-48 28-80l-7-29 3-26-7-15 10 13-1 27 7 17c4-27 8-46 20-62l8-28 2 5-6 25 15-8 18-20-15 23-18 10c-10 14-14 35-16 50l27-18 15-18 14-1 13-8-12 10-13 2-13 19-33 26c-3 20-11 47-15 61l19-10-9 10-14 7-10 25Z" />
        <path d="m39 94 12-28 10-7 10-19 1 5-9 18-9 6-10 29m-19-15L12 72 2 48 0 41l-1 7 10 27 18 15m31-50 2-17 11-15-8 16-2 14m13 39 23-7 12-14-11 17-25 9" />
        <path d="M6 176c15-34 23-58 28-80m1-5c4-20 9-34 15-46m-18 64 32-25" fill="none" stroke="#9a9079" strokeOpacity=".64" strokeWidth=".8" />
      </g>
    </defs>
    <rect width="680" height="217" fill="url(#ge-horizon)" />
    <circle cx="384" cy="82" r="98" fill="url(#ge-halo)" />
    <circle cx="384" cy="82" r="53" fill="url(#ge-moon)" stroke="#dfcda9" />
    <g clipPath="url(#ge-disc)" fill="#807e67" opacity=".43">
      <path d="M352 58C349 48 360 40 371 42C380 43 384 50 392 52C401 54 404 62 398 69C393 75 384 73 379 79C373 85 364 82 358 76C353 71 354 64 352 58Z M401 78C403 71 411 70 416 74C421 79 418 87 411 89C405 90 399 85 401 78Z M349 96C351 90 359 89 364 92C368 96 364 102 358 104C352 104 347 101 349 96Z" fill="#6b625d" fillOpacity=".34" />
      <path d="M372 104C375 98 384 99 391 101C399 103 404 108 399 113C394 118 384 117 377 114C371 111 370 107 372 104Z M401 47C404 41 412 41 415 46C417 51 412 55 407 55C402 54 399 51 401 47Z M340 76C343 72 349 73 350 78C351 83 346 87 342 85C338 83 338 79 340 76Z" fill="#3f3d3e" fillOpacity=".26" />
      <path d="M404 32q-4 23 14 30t12 41c-4 17-14 27-30 35h40V28Z" fill="url(#ge-hatch)" />
      <circle cx="384" cy="82" r="55" fill="url(#ge-scrape)" opacity=".56" />
      <path d="m364 88 9-3 5-6m-7 7 6 2m-4-4 8-1m16 23 10-7m-6 3 7 1m-40 8 9 2" fill="none" stroke="#fbeac3" strokeWidth=".9" />
    </g>
    <g className="ge-clouds" fill="#303847"><path d="M225 66q29-7 43-5c18 1 35-7 51-4 16 4 25 5 49 2-10 5-30 6-44 6-22-1-38 4-64 3Zm178 22c17-2 20-7 33-6l14-4c23-4 30 2 44 2l37-3c-16 7-44 7-57 7-22-2-33 6-71 4Z" opacity=".84" />
      <path d="M185 78c34-8 48-3 75-7l46-2-41 6c-26 2-56 2-80 3Zm177 19 39-3 26 1 35-4 17 1-42 6-19-1Z" fill="#8a8b94" opacity=".64" />
    </g>
    <path d="M0 184q62-24 111-16c38 5 72-10 103-6s44 10 64 8c55-8 77-11 123-6s77-13 113-9 89 25 166 5v54H0Z" fill="#343d49" />
    <g fill="#202e30"><path d="M127 181v-37l20-15 20 15v37Zm14-49v-17l6-23 6 23v17Zm-5-16 11-23 11 23Z" /><path d="M145 96v-7m-3 3h7" fill="none" stroke="#273536" /><path d="M142 164v-12q5-10 10 0v12Z" fill="#cba774" opacity=".58" /></g>
    <path d="M0 197q86-17 172-7t149-1c87-8 161-1 230-13 54-8 101-3 129-5v46H0Z" fill="#272e37" />
    <g fill="#151f1f">{graves.map(([x,y,s]) => <use key={x} href="#ge-headstone" transform={`translate(${x} ${y}) scale(${s})`}/>)}</g>
    <g stroke="#87816c" fill="none" strokeWidth="1">
      <path d="M66 167q77 14 144 1m-145 30q76 5 145-2m259-27q72 14 151-4m-151 29q73 8 151-5" />
      {Array.from({length:14},(_,i)=> <path key={i} d={`M${74+i*10} 163v41m${399} -40v39`} />)}
    </g>
    <use href="#ge-leaf" /><use href="#ge-leaf" transform="translate(680 0) scale(-1 1)" />
    <path d="M339 211V94l1-6 1 6v117m-8-57 7-9 7 9-7 10Z" fill="#2c3130" stroke="#d2ae78" strokeWidth="1.4" />
    <use href="#ge-pier" x="222" /><use href="#ge-pier" x="458" />
    <path d="M0 208q83-13 165-3l49 5h250q89-18 216-14v34q-91-14-187-6l-61 2q-87-13-145-8l-60 7c-86 8-141 2-227 9Z" fill="#10191b" />
    <g fill="none" stroke="#a18c68" opacity=".53" strokeWidth=".9"><path d="M184 216l72-1m8-1 54-2m37 3 58-2m26 1 38 2m-165 3-20 3-30 1m99-5 25 3 41 1m-106 3-37 4m75-4 27 6m-64 6-35 4m48-1 19 2" /></g>
    <use href="#ge-bough" transform="translate(22 -4) scale(1.23 1.13)" />
    <use href="#ge-bough" transform="translate(667 -23) scale(-1.48 1.26)" />
    <g fill="#141c20"><use href="#ge-bat" transform="translate(362 58) rotate(-12) scale(.63)" /><use href="#ge-bat" transform="translate(385 53) rotate(13) scale(.43)" /><use href="#ge-bat" transform="translate(309 46) rotate(-19) scale(.38)" /></g>
  </svg>
})
