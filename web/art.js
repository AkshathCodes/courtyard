// Original Courtyard artwork: arch logo and layered apartment panorama (static SVG, no user data).
import { raw } from './ui.js';

export const logo = (title = 'Courtyard') =>
  raw(
    `<svg viewBox="0 0 48 48" role="img" aria-label="${title}"><rect x="1" y="1" width="46" height="46" rx="14" fill="currentColor"/><path d="M12 38V21a12 12 0 0 1 24 0v17" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M18.5 38V24.5a5.5 5.5 0 0 1 11 0V38" fill="none" stroke="#c8f1de" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="14.5" r="1.6" fill="#c8f1de"/><path d="M9 38h30" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`,
  );

const R = (x, y, w, h, f, e = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${e ? ' ' + e : ''}/>`;
const tree = (x, g, s = 1, c = ['#0a7d55', '#139a68', '#5fcf9f']) =>
  `<g transform="translate(${x} ${g}) scale(${s})"><rect x="-3" y="-34" width="6" height="34" rx="2" fill="#6b5a4a"/><circle cx="-14" cy="-44" r="18" fill="${c[0]}"/><circle cx="12" cy="-48" r="20" fill="${c[1]}"/><circle cx="-2" cy="-66" r="20" fill="${c[1]}"/><circle cx="6" cy="-58" r="9" fill="${c[2]}" opacity=".55"/><circle cx="-12" cy="-52" r="6" fill="${c[2]}" opacity=".45"/></g>`;
const cypress = (x, g, h = 70) =>
  `<g transform="translate(${x} ${g})"><rect x="-2" y="-10" width="4" height="10" fill="#6b5a4a"/><path d="M0 ${-h}C14 ${-h * 0.6} 13 -14 0 -8C-13 -14 -14 ${-h * 0.6} 0 ${-h}Z" fill="#0b6e4b"/><path d="M2 ${-h + 10}C9 ${-h * 0.55} 8 -20 2 -14" fill="none" stroke="#3fbf8a" stroke-width="2" opacity=".5"/></g>`;

function tower(x, y, w, h, floors) {
  // white modern tower with glass balconies, wood fins and planters
  let s =
    R(x, y, w, h, '#ffffff', 'stroke="#d5e1e6"') +
    R(x - 4, y - 6, w + 8, 8, '#e6eef1') +
    R(x + w - 26, y, 26, h, '#f1f6f8');
  const fh = (h - 30) / floors;
  for (let i = 0; i < floors; i++) {
    const fy = y + 14 + i * fh;
    s += R(x + 8, fy, w - 42, fh - 12, '#2b4552', 'opacity=".9"');
    for (let k = 1; k < 4; k++)
      s += R(x + 8 + (k * (w - 42)) / 4, fy, 1.5, fh - 12, '#e8f1f4', 'opacity=".7"');
    if ((i * 7 + x) % 5 === 1)
      s += R(
        x + 10 + (((i * 13) % 3) * (w - 42)) / 4,
        fy + 2,
        (w - 42) / 4 - 4,
        fh - 16,
        '#ffe2a6',
        'opacity=".85"',
      );
    s +=
      R(x + 2, fy + fh - 16, w - 30, 10, '#bfeedb', 'opacity=".55"') +
      R(x + 2, fy + fh - 17, w - 30, 1.6, '#0e1a22', 'opacity=".55"') +
      R(x, fy + fh - 6, w - 24, 4, '#dbe6ea');
    if (i % 2 === 0)
      s += `<circle cx="${x + 14 + ((i * 17) % (w - 50))}" cy="${fy + fh - 19}" r="5" fill="#139a68"/><circle cx="${x + 22 + ((i * 17) % (w - 50))}" cy="${fy + fh - 20}" r="4" fill="#5fcf9f"/>`;
    s += R(x + w - 20, fy, 4, fh - 8, '#d2ab83') + R(x + w - 12, fy, 4, fh - 8, '#d2ab83');
  }
  return s;
}
function block(x, y, w, h, tint, cols, rows) {
  let s = R(x, y, w, h, tint, 'stroke="#d3e0e5"') + R(x, y, w, 6, '#ffffff', 'opacity=".7"');
  const cw = (w - 16) / cols,
    rh = (h - 26) / rows;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const lit = (r * 31 + c * 17 + x) % 9 === 0;
      s += R(
        x + 8 + c * cw + 3,
        y + 14 + r * rh,
        cw - 6,
        rh - 9,
        lit ? '#ffe2a6' : '#3a5664',
        `rx="2" opacity="${lit ? 0.9 : 0.78}"`,
      );
      if (c % 2 === 0)
        s += R(x + 6 + c * cw, y + 14 + r * rh + rh - 9, cw * 2 - 4, 3, '#ffffff', 'opacity=".9"');
    }
  return s;
}

let cache;
export function panorama() {
  if (cache) return cache;
  const G = 340;
  let s = `<defs><linearGradient id="pSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dff0f3"/><stop offset=".75" stop-color="#f3f9fa"/></linearGradient>
<linearGradient id="pFade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f3f9fa" stop-opacity="1"/><stop offset=".34" stop-color="#f3f9fa" stop-opacity=".92"/><stop offset=".5" stop-color="#f3f9fa" stop-opacity="0"/></linearGradient>
<pattern id="pWin" width="14" height="18" patternUnits="userSpaceOnUse"><rect x="4" y="5" width="6" height="8" fill="#eef5f7"/></pattern></defs>
<rect width="1200" height="${G}" fill="url(#pSky)"/>
<circle cx="1010" cy="74" r="40" fill="#fff7e2"/><circle cx="1010" cy="74" r="60" fill="#fff7e2" opacity=".35"/>
<g fill="#fff" opacity=".9"><ellipse cx="860" cy="60" rx="46" ry="10"/><ellipse cx="890" cy="52" rx="28" ry="10"/><ellipse cx="1120" cy="118" rx="38" ry="8"/><ellipse cx="640" cy="92" rx="30" ry="7"/></g>
<path d="M760 70l6 4 6-4M782 82l5 3 5-3" fill="none" stroke="#7b8a95" stroke-width="1.4" stroke-linecap="round"/>`;
  // far skyline
  for (const [x, y, w] of [
    [470, 168, 60],
    [536, 138, 52],
    [594, 176, 70],
    [668, 118, 48],
    [720, 150, 80],
    [806, 104, 56],
    [866, 146, 74],
    [944, 126, 58],
    [1006, 160, 66],
    [1076, 110, 52],
    [1132, 150, 70],
  ])
    s += R(x, y, w, G - y, '#d6e5ea') + R(x, y, w, G - y, 'url(#pWin)', 'opacity=".8"');
  // mid layer
  s += block(560, 178, 120, G - 178, '#e9f2f4', 4, 5) + block(1050, 150, 150, G - 150, '#eaf3f0', 5, 6);
  // hero buildings
  s += tower(690, 58, 170, G - 58, 8) + block(872, 128, 190, G - 128, '#f7fbfc', 6, 6);
  // courtyard pavilion with arches (echoes the logo)
  s += R(600, 268, 330, 72, '#ffffff', 'stroke="#d5e1e6"') + R(596, 262, 338, 8, '#e3ecef');
  for (let i = 0; i < 5; i++) {
    const ax = 618 + i * 62;
    s += `<path d="M${ax} ${G}v-38a20 20 0 0 1 40 0v38z" fill="#c8f1de" opacity=".7"/><path d="M${ax + 8} ${G}v-34a12 12 0 0 1 24 0v34" fill="none" stroke="#0a7d55" stroke-width="2.4"/>`;
  }
  // ground, path, lamps, bench
  s +=
    R(0, G - 16, 1200, 16, '#e3eee8') +
    `<path d="M380 ${G}C520 ${G - 12} 640 ${G - 12} 760 ${G - 8}S1100 ${G - 10} 1200 ${G - 6}V${G}Z" fill="#d5e7dd"/>`;
  for (const lx of [430, 960])
    s += `<rect x="${lx}" y="${G - 70}" width="3" height="60" fill="#0e1a22" opacity=".7"/><path d="M${lx - 8} ${G - 72}h19l-4 -8h-11z" fill="#0e1a22" opacity=".75"/><circle cx="${lx + 1.5}" cy="${G - 68}" r="7" fill="#ffe2a6" opacity=".6"/>`;
  s += `<g opacity=".8"><rect x="470" y="${G - 30}" width="46" height="5" rx="2" fill="#d2ab83"/><rect x="474" y="${G - 25}" width="3" height="12" fill="#475763"/><rect x="509" y="${G - 25}" width="3" height="12" fill="#475763"/></g>`;
  // trees
  s += cypress(588, G - 14, 84) + cypress(940, G - 14, 74) + cypress(1186, G - 14, 90);
  s +=
    tree(540, G - 12, 1.1) +
    tree(676, G - 12, 0.95, ['#0b6e4b', '#0a7d55', '#5fcf9f']) +
    tree(1035, G - 12, 1.15) +
    tree(1130, G - 12, 0.9, ['#0b6e4b', '#139a68', '#8fe0bb']) +
    tree(400, G - 12, 0.7, ['#7fcfa9', '#9fdcbf', '#c8f1de']) +
    tree(330, G - 12, 0.5, ['#b9e4cf', '#cdebdc', '#e3f5ec']);
  s += `<g fill="#0a7d55"><ellipse cx="620" cy="${G - 12}" rx="26" ry="9"/><ellipse cx="860" cy="${G - 12}" rx="30" ry="10" fill="#139a68"/><ellipse cx="990" cy="${G - 11}" rx="20" ry="8"/></g>`;
  s += `<rect width="1200" height="${G}" fill="url(#pFade)"/>`;
  return (cache = raw(
    `<svg class="pano" viewBox="0 0 1200 ${G}" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">${s}</svg>`,
  ));
}
