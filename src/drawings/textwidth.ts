/** Widths of the letters of the drawing font in thousandths of its size: the characters from space to ~, then those in MORE. */
const MORE = '£§°±²³µ·½¼¾×ØøÉéüöä–—‘’“”•…′″₹€→←↑↓≈≤≥√−ΔΣσφ';
const REGULAR = [
  212, 258, 382, 637, 538, 837, 626, 220, 302, 302, 414, 540, 248, 360, 248, 349, 540, 540, 540, 540, 540, 540, 540, 540, 540, 540, 258, 258, 540, 540, 540, 431, 803,
  579, 589, 561, 607, 526, 505, 627, 637, 362, 462, 574, 453, 730, 638, 638, 548, 638, 578, 525, 516, 611, 549, 808, 555, 534, 524, 286, 349, 286, 540, 508, 540, 483,
  524, 454, 524, 495, 294, 477, 513, 228, 228, 477, 247, 787, 513, 504, 524, 524, 332, 439, 318, 513, 445, 698, 459, 451, 421, 310, 288, 310, 540, 535, 526, 422, 540,
  320, 320, 518, 296, 760, 732, 722, 540, 638, 504, 526, 495, 513, 504, 483, 528, 702, 248, 248, 431, 431, 358, 729, 220, 382, 546, 563, 780, 780, 780, 780, 540, 540,
  540, 540, 540, 574, 514, 525, 646,
];
const MEDIUM = [
  212, 272, 411, 605, 537, 857, 637, 230, 303, 303, 475, 540, 263, 360, 264, 380, 540, 540, 540, 540, 540, 540, 540, 540, 540, 540, 278, 278, 540, 540, 540, 440, 808,
  596, 595, 573, 617, 536, 515, 635, 644, 377, 481, 598, 465, 735, 645, 640, 568, 640, 592, 538, 521, 619, 570, 840, 578, 553, 534, 293, 380, 293, 540, 505, 540, 497,
  535, 460, 535, 501, 314, 486, 525, 244, 245, 497, 260, 796, 525, 506, 535, 535, 347, 446, 328, 525, 464, 723, 477, 470, 440, 322, 323, 322, 540, 526, 519, 422, 540,
  320, 320, 530, 308, 760, 728, 718, 540, 640, 509, 536, 501, 525, 506, 497, 528, 702, 263, 263, 459, 459, 372, 766, 230, 411, 552, 563, 798, 798, 798, 798, 540, 540,
  540, 540, 540, 595, 529, 526, 670,
];

const more = new Map([...MORE].map((c, i) => [c, 95 + i]));

/** Font size for a cap height. */
export const fontSize = (cap: number): number => cap / 0.7;

/** Length of a line of text, in the unit in which its cap height is given. */
export function textWidth(text: string, cap: number, bold = false): number {
  const table = bold ? MEDIUM : REGULAR;
  let w = 0;
  for (const c of text) {
    const n = c.codePointAt(0)!;
    w += (n >= 32 && n < 127 ? table[n - 32] : table[more.get(c) ?? -1]) ?? 540;
  }
  return (w / 1000) * fontSize(cap);
}

/** Breaks text into lines that are no longer than a width. Long words are cut. */
export function wrapText(text: string, cap: number, width: number, bold = false): string[] {
  const out: string[] = [];
  for (const par of text.split('\n')) {
    let line = '';
    for (let word of par.split(/\s+/).filter(Boolean)) {
      if (line && textWidth(`${line} ${word}`, cap, bold) <= width) {
        line += ` ${word}`;
        continue;
      }
      if (line) out.push(line);
      while (word.length > 1 && textWidth(word, cap, bold) > width) {
        let n = word.length - 1;
        while (n > 1 && textWidth(word.slice(0, n), cap, bold) > width) n--;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

/** Cuts a line short with an ellipsis when it does not fit. */
export function clipText(text: string, cap: number, width: number, bold = false): string {
  if (textWidth(text, cap, bold) <= width) return text;
  let n = text.length - 1;
  while (n > 0 && textWidth(`${text.slice(0, n).trimEnd()}…`, cap, bold) > width) n--;
  return n > 0 ? `${text.slice(0, n).trimEnd()}…` : '';
}
