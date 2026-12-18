const icons = {
  history: '<path d="M3 11A9 9 0 1 1 5 18M3 5v6h6M12 7v5l3 2"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4 2.8c-1 .5-1 1-1 2M12 17h.01"/>',
  plus: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v9M7.5 12h9"/>',
  enter: '<path d="M13 3h6q2 0 2 2v14q0 2-2 2h-6M2 12h13M10 7l5 5-5 5"/>',
  invite: '<circle cx="9" cy="7" r="4"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2m3-13v6m-3-3h6"/>',
  edit: '<path d="m4 15 12-12a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1 1-6ZM14 5l5 5"/>',
  dice: '<g transform="rotate(12 12 12)"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8h.1M16 8h.1M12 12h.1M8 16h.1M16 16h.1" stroke-width="3"/></g>',
  check: '<path d="m5 12 5 5 9-10"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  back: '<path d="m10 5-7 7 7 7M4 12h17"/>',
  arrow: '<path d="m14 5 7 7-7 7M3 12h17"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 4q0-2-3-2H5Q2 2 2 5v8q0 3 3 3"/>',
  menu: '<path stroke-width="4" d="M5 12h.01M12 12h.01M19 12h.01"/>',
  smile: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9h.01M15 9h.01M8.5 14q3.5 5 7 0"/>',
  crown: '<path fill="#ffc341" d="m3 17-2-11 6 4 5-8 5 8 6-4-2 11zM5 21h14"/>',
  log: '<path d="M5 3h14a1 1 0 0 1 1 1v17l-4-2-4 2-4-2-4 2V4a1 1 0 0 1 1-1ZM8 8h8M8 13h6"/>',
  qr: '<path d="M3 3h7v7H3zM3 14h7v7H3zM14 3h7v7h-7zM14 14h3v3h4m-7 4h3m4 0h.01M21 14h.01"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  people:
    '<circle cx="9" cy="7" r="4"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2m0-17a4 4 0 0 1 0 8m2 3q4 1 4 6"/>',
};

export function icon(key, size = 20) {
  return `<svg class="icon" width="${size}" height="${size}" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[key]}</svg>`;
}

const pets = [
  ['#ffcd59', '#ff9a2f', 'cat'],
  ['#b7e3fd', '#fff7e4', 'dog'],
  ['#b5ebc6', '#fffdf2', 'panda'],
  ['#ffbbb8', '#fffaf3', 'bunny'],
  ['#d6c4fa', '#453b3b', 'cat'],
  ['#ffe192', '#b97a46', 'bear'],
  ['#c8e4f6', '#ffa9a5', 'pig'],
  ['#ffe48d', '#9bdd79', 'frog'],
  ['#c8f0db', '#ffce40', 'chick'],
  ['#ffc7a4', '#f16b31', 'fox'],
  ['#f5c5da', '#afbed3', 'koala'],
  ['#bfd3ff', '#dca6ff', 'cat'],
];

export function avatar(index) {
  const [bg, fur, type] = pets[index];
  const ears = {
    cat: '<path d="M9 36 11 14Q12 8 25 21M39 21Q52 8 53 14L55 36"/>',
    fox: '<path d="M10 37 6 9 29 24M36 24 58 9 54 37"/>',
    dog: '<path fill="#b66a37" d="M21 18Q10 14 4 33Q0 49 12 43L23 28M43 18Q56 14 60 33Q64 49 52 43L41 28"/>',
    pig: '<path d="M12 33Q-3 7 24 18M40 18Q67 7 52 33"/>',
    bunny: '<path d="M18 27Q7 0 19 2Q28 3 28 24M36 24Q37 3 45 2Q57 0 46 27"/>',
    chick: '<path d="M28 19Q19 5 30 12Q37 1 36 17"/>',
    frog: '<circle cx="19" cy="24" r="10"/><circle cx="45" cy="24" r="10"/>',
  };
  const roundEars = `<g fill="${type === 'panda' ? '#382c27' : fur}"><circle cx="14" cy="23" r="10"/><circle cx="50" cy="23" r="10"/></g>`;
  const eyesY = type === 'frog' ? 25 : 34;
  const details = {
    cat: '<path fill="#d4671b" d="M22 20q2 13 4-2l4-1q2 18 5 0l4 1q2 14 4 2Q33 13 22 20"/>',
    panda:
      '<g fill="#382c27"><ellipse cx="21" cy="34" rx="7" ry="8"/><ellipse cx="43" cy="34" rx="7" ry="8"/></g>',
    fox: '<path fill="#fff7e7" d="M10 34Q30 38 32 48 39 37 54 34Q59 56 32 56 7 56 10 34"/>',
  };
  const muzzle = {
    pig: '<ellipse cx="32" cy="43" rx="9" ry="6" fill="#ff808c"/><path d="M29 42v2m6-2v2"/>',
    chick: '<path d="M25 40 32 36 39 40 32 45Z" fill="#ff8b27"/>',
    koala: '<ellipse cx="32" cy="39" rx="5" ry="7" fill="#382c27"/>',
    frog: '<path d="M21 39Q32 53 43 39" fill="none"/>',
  };
  return `<svg class="avatar" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="32" fill="${bg}"/>
    <g fill="${fur}" stroke="#291e19" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">
    ${ears[type] || roundEars}
    <path d="M10 32Q14 17 32 17T54 32Q64 58 32 58T10 32Z"/>
    ${type === 'cat' ? '<path stroke="none" d="M11 36 13 16 28 27H36L51 16 53 36Z"/>' : ''}
    <g stroke="none">
    ${index === 0 || type !== 'cat' ? details[type] || '' : ''}
    ${['cat', 'bear', 'dog'].includes(type) ? '<ellipse cx="32" cy="46" rx="15" ry="10" fill="#fff6df"/>' : ''}
    <g fill="${index === 4 || index === 2 ? '#fff8ed' : '#251a17'}"><ellipse cx="21" cy="${eyesY}" rx="2.7" ry="3.6"/><ellipse cx="43" cy="${eyesY}" rx="2.7" ry="3.6"/></g>
    <path d="M14 41h4m28 0h4" stroke="#ff8370" stroke-width="4"/></g>
    ${muzzle[type] || '<path d="M26 42q2 5 6 0 4 5 6 0M32 42v-3" fill="none"/><path d="M30 38h4l-2 2Z"/>'}
    </g></svg>`;
}
