import type { Example } from "./store";

/** Invented reports for trying the app. The people do not exist. */
export const EXAMPLES: Example[] = [
  {
    label: "Hiker, Adirondacks", category: "hiker", zone: "America/New_York", at: { lat: 44.1589, lng: -73.9507 },
    text: "Caller reports her brother overdue. Male, 34, experienced hiker, left Marcy Dam alone around 1pm heading south toward Avalanche Lake. Grey rain jacket, small blue daypack, no headlamp. Phone goes straight to voicemail.",
  },
  {
    label: "\uce58\ub9e4 \uc5b4\ub974\uc2e0, \uc11c\uc6b8", category: "dementia", setting: "urban", zone: "Asia/Seoul", at: { lat: 37.6109, lng: 127.0028 },
    text: "\uc5b4\uba38\ub2c8\uac00 \uc624\ud6c4 2\uc2dc\ucbe4 \uc815\ub989\ub3d9 \uc9d1\uc5d0\uc11c \ub098\uac00\uc2e0 \ub4a4 \uc548 \ub3cc\uc544\uc624\uc168\uc5b4\uc694. 78\uc138\uc774\uace0 \uce58\ub9e4\uac00 \uc788\uc73c\uc138\uc694. \ubcf4\ub77c\uc0c9 \uc870\ub07c\uc5d0 \uac80\uc740 \ubc14\uc9c0\ub97c \uc785\uc73c\uc168\uace0 \ud608\uc555\uc57d\uc744 \ub4dc\uc154\uc57c \ud574\uc694.",
  },
  {
    label: "Child, Blue Mountains", category: "child", setting: "mountain", zone: "Australia/Sydney", at: { lat: -33.7278, lng: 150.3119 },
    text: "8 year old girl missing from the picnic area near Echo Point, last seen about 40 minutes ago. Pink hoodie, white sneakers. She was playing with her cousins and wandered off.",
  },
  {
    label: "Senderista, Guadarrama", category: "hiker", zone: "Europe/Madrid", at: { lat: 40.7867, lng: -4.0126 },
    text: "Var\u00f3n de 52 a\u00f1os, senderista, sali\u00f3 del Puerto de Navacerrada esta ma\u00f1ana a las 9 hacia el norte y no ha vuelto. Lleva chaqueta roja y es diab\u00e9tico.",
  },
];
