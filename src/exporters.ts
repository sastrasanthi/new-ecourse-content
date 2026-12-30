import * as d from 'docx';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import type { Details, Logo, Material, Question } from './types';

const BLUE = '0B3D91', GOLD = 'F2B705', TINT = 'EAF1FB';
type Run = { text: string; sub?: boolean; sup?: boolean };
export function runs(s: string): Run[] {
  const out: Run[] = [];
  for (const p of String(s ?? '').split(/([_^]\{[^}]*\})/)) {
    if (!p) continue;
    const m = /^([_^])\{([^}]*)\}$/.exec(p);
    out.push(m ? { text: m[2], sub: m[1] === '_', sup: m[1] === '^' } : { text: p });
  }
  return out;
}
export const plain = (s: string) => runs(s).map(r => r.text).join('');
export const safeName = (s: string) => s.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, ' ').trim().replace(/\s+/g, '_').slice(0, 60) || 'topic';
const L = 'ABCD';

/** Drops ZIP folder entries (Word can refuse them) and repeated paragraph settings that lose bullets in PowerPoint. */
export async function tidy(bytes: Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  const src = await JSZip.loadAsync(bytes), out = new JSZip();
  for (const [name, f] of Object.entries(src.files)) {
    if (f.dir) continue;
    if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) {
      const xml = (await f.async('string')).replace(/<a:p>[\s\S]*?<\/a:p>/g, p => {
        let n = 0;
        return p.replace(/<a:pPr(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/a:pPr>)/g, x => (n++ ? '' : x));
      });
      out.file(name, xml, { createFolders: false });
    } else out.file(name, await f.async('uint8array'), { createFolders: false });
  }
  return out.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------- Word
const P = (s: string, o: Partial<d.IParagraphOptions> = {}, r: d.IRunOptions = {}) =>
  new d.Paragraph({ spacing: { after: 100 }, ...o, children: runs(s).map(x => new d.TextRun({ ...r, text: x.text, subScript: x.sub, superScript: x.sup })) });
const H = (s: string, level: 1 | 2 = 1) => P(s, { heading: level === 1 ? d.HeadingLevel.HEADING_1 : d.HeadingLevel.HEADING_2 });
const B = (s: string) => P(s, { bullet: { level: 0 } });
function table(widths: number[], rows: string[][]) {
  return new d.Table({
    columnWidths: widths, width: { size: widths.reduce((a, b) => a + b, 0), type: d.WidthType.DXA },
    rows: rows.map((row, i) => new d.TableRow({
      tableHeader: i === 0, cantSplit: true,
      children: row.map((c, j) => new d.TableCell({
        width: { size: widths[j], type: d.WidthType.DXA }, margins: { top: 60, bottom: 60, left: 90, right: 90 },
        shading: i === 0 ? { type: d.ShadingType.CLEAR, color: 'auto', fill: BLUE } : undefined,
        children: [P(c, { spacing: { after: 0 } }, i === 0 ? { color: 'FFFFFF', bold: true } : {})],
      })),
    })),
  });
}
const image = (logo: Logo, width: number) => ({
  type: logo.type, data: Uint8Array.from(atob(logo.data), c => c.charCodeAt(0)),
  transformation: { width, height: Math.round(width * logo.height / logo.width) },
});
type Block = d.Paragraph | d.Table;
async function word(det: Details, logo: Logo, m: Material, title: string, body: Block[]): Promise<Uint8Array> {
  const center = { alignment: d.AlignmentType.CENTER };
  const style = (size: number) => ({ run: { font: 'Calibri', size, bold: true, color: BLUE }, paragraph: { spacing: { before: 200, after: 100 }, keepNext: true } });
  const doc = new d.Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } }, heading1: style(30), heading2: style(25) } },
    sections: [{
      footers: { default: new d.Footer({ children: [new d.Paragraph({ ...center, children: [new d.TextRun({ children: [`${det.code}  |  Topic ${m.topic.id}  |  Page `, d.PageNumber.CURRENT, ' of ', d.PageNumber.TOTAL_PAGES], size: 18 })] })] }) },
      children: [
        new d.Paragraph({ ...center, children: [new d.ImageRun({ ...image(logo, 180), altText: { name: 'logo', title: 'Logo', description: 'Institution logo' } })] }),
        P(det.institution, center, { bold: true, color: BLUE, size: 28 }),
        P(`Topic ${m.topic.id} – ${m.topic.title}`, center, { bold: true, color: BLUE, size: 32 }),
        P(title, center, { size: 26 }),
        table([2600, 6400], [['Item', 'Detail'], ['Course', det.course], ['Course code', det.code], ['Course Coordinator', det.coordinator], ['Semester', det.semester], ['Academic year', det.year]]),
        ...body,
        H('References'), ...m.topic.references.map(B),
      ],
    }],
  });
  return tidy(await (await d.Packer.toBlob(doc)).arrayBuffer());
}
const tag = (q: { marks: number; bloom: string }) => `[${q.marks} mark(s) | ${q.bloom}]`;
const qa = (q: Question, n: string, key: boolean): Block[] => [P(`${n} ${q.question}  ${tag(q)}`, { keepNext: key }, { bold: key }), ...(key ? q.answer.map(B) : [])];

export function documents(m: Material): [string, string, Block[]][] {
  const c = m.content, x = m.discussion, a = m.assessment;
  const paper = (key: boolean): Block[] => [
    H('Part A: Multiple-choice questions'),
    ...a.mcqs.flatMap((q, i) => [
      P(`${i + 1}. ${q.question}  [1 mark | ${q.bloom} | ${q.level}]`, { keepNext: true }, { bold: key }),
      ...q.options.map((o, j) => P(`(${L[j]}) ${o}`, { indent: { left: 500 }, spacing: { after: 20 }, keepNext: j < 3 })),
      ...(key ? [P(`Answer: (${L[q.answer]}). ${q.reason}`)] : []),
    ]),
    H('Part B: Scenario-based questions'),
    ...a.scenarios.flatMap((s, i) => [H(`${16 + i}. ${s.title}`, 2), P(s.context), ...s.parts.flatMap((q, j) => qa(q, `(${'abc'[j] ?? j + 1})`, key))]),
    H('Part C: Questions by Bloom’s level'),
    ...a.bloom.flatMap((q, i) => qa(q, `${16 + a.scenarios.length + i}.`, key)),
  ];
  const acts = (key: boolean): Block[] => x.activities.flatMap(v => [
    H(`${v.kind}: ${v.title}`, 2), P(`Aim: ${v.aim}`), P(`Time: ${v.minutes} minutes`), P(`Materials: ${v.materials}`), ...v.steps.map((s, i) => P(`${i + 1}. ${s}`)),
    ...(key ? [P(`Expected result: ${v.expected}`), table([7000, 2000], [['Rubric criterion', 'Marks'], ...v.rubric.map(r => [r.criterion, String(r.marks)])])] : []),
  ]);
  return [
    ['Q2_Notes', 'Study Material', [H('Learning outcomes'), ...c.outcomes.map(B), ...c.notes.flatMap(n => [H(n.heading), ...n.paragraphs.map(p => P(p)), ...n.bullets.map(B)]), H('Definitions'), table([2600, 6400], [['Term', 'Meaning'], ...c.definitions.map(t => [t.term, t.meaning])])]],
    ['Q2_Summary', 'Summary', [H('Key points'), ...c.summary.map(B)]],
    ['Q2_Flashcards', 'Flashcards', [P('Print, then cut along the rows and fold down the middle.'), table([4500, 4500], [['Front', 'Back'], ...c.flashcards.map(f => [f.front, f.back])])]],
    ['Q3_Activities_and_Questions', 'Discussion and Engagement', [H('Activities'), ...acts(false), H('Discussion questions'), ...x.questions.map((q, i) => P(`${i + 1}. ${q.question}`)), H('Triggering questions'), ...x.triggers.map((q, i) => P(`${i + 1}. ${q.question}`))]],
    ['Q3_Teacher_Guide', 'Discussion and Engagement', [H('Activities'), ...acts(true), H('Discussion answer points'), ...x.questions.flatMap((q, i) => [P(`${i + 1}. ${q.question}`, {}, { bold: true }), ...q.points.map(B), P(`Follow-up: ${q.followUp}`)]), H('Triggering questions'), ...x.triggers.flatMap((q, i) => [P(`${i + 1}. ${q.question}`, {}, { bold: true }), P(`When: ${q.when}`), P(`Expected: ${q.expected}`), P(`Likely wrong answer: ${q.wrong}`), P(`Lead in: ${q.leadIn}`)])]],
    ['Q4_Question_Paper', 'Assessment', paper(false)],
    ['Q4_Answer_Key', 'Assessment', paper(true)],
  ];
}

// ---------- PowerPoint
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const rich = (s: string, extra: PptxGenJS.TextPropsOptions = {}): PptxGenJS.TextProps[] => runs(s).map(r => ({ text: r.text, options: { ...extra, subscript: r.sub, superscript: r.sup } }));

export async function pptx(det: Details, logo: Logo, m: Material): Promise<Uint8Array> {
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_WIDE';
  const img = `image/${logo.type === 'jpg' ? 'jpeg' : 'png'};base64,${logo.data}`;
  const ratio = logo.width / logo.height;
  const fit = (maxW: number, maxH: number) => ratio > maxW / maxH ? { w: maxW, h: maxW / ratio } : { w: maxH * ratio, h: maxH };
  const slides = m.content.slides, total = slides.length + 1;
  const foot = (s: PptxGenJS.Slide, n: number) => {
    s.addText(`${det.code} | Topic ${m.topic.id}`, { x: 0.4, y: 7.0, w: 6, h: 0.35, fontSize: 12, color: BLUE, isTextBox: true });
    s.addText(`${n}/${total}`, { x: 11.9, y: 7.0, w: 1.1, h: 0.35, fontSize: 12, bold: true, fill: { color: GOLD }, align: 'center', isTextBox: true });
  };
  const first = pres.addSlide();
  const big = fit(3.4, 1.4);
  first.addImage({ data: img, x: (13.333 - big.w) / 2, y: 0.3, ...big });
  first.addText(`Topic ${m.topic.id} – ${m.topic.title}`, { x: 0.6, y: 2.0, w: 12.1, h: 1.6, fontSize: 34, bold: true, color: 'FFFFFF', fill: { color: BLUE }, align: 'center', fit: 'shrink', isTextBox: true });
  first.addText([det.institution, `Course: ${det.course} (${det.code})`, `Course Coordinator: ${det.coordinator}`, `Semester: ${det.semester}    Academic year: ${det.year}`, `Duration: ${m.topic.hours} hour(s)`].join('\n'), { x: 1, y: 3.9, w: 11.3, h: 2.8, fontSize: 22, align: 'center', isTextBox: true });
  foot(first, 1);
  slides.forEach((sl, i) => {
    const s = pres.addSlide(), small = fit(1.8, 0.8);
    s.addImage({ data: img, x: 12.95 - small.w, y: 0.2, ...small });
    s.addText(rich(sl.title), { x: 0.4, y: 0.2, w: 10.6, h: 0.9, fontSize: 30, bold: true, color: BLUE, fit: 'shrink', isTextBox: true });
    const h = sl.formula ? 4.5 : 5.6;
    const cols = chunk(sl.bullets, Math.max(1, Math.ceil(sl.bullets.length / 2)));
    const size = sl.bullets.join('').length > 520 ? 18 : 22;
    cols.forEach((col, c) => s.addText(col.flatMap(b => rich(b).map((r, k, all) => ({ text: r.text, options: { ...r.options, bullet: k === 0, breakLine: k === all.length - 1 } }))),
      { x: 0.4 + c * 6.35, y: 1.25, w: 6.1, h, fontSize: size, valign: 'top', paraSpaceAfter: 10, fit: 'shrink', isTextBox: true }));
    if (sl.formula) s.addText(rich(sl.formula), { x: 0.4, y: 5.95, w: 12.5, h: 0.85, fontSize: 22, fontFace: 'Cambria', align: 'center', fill: { color: TINT }, line: { color: BLUE }, fit: 'shrink', isTextBox: true });
    foot(s, i + 2);
    s.addNotes(`Suggested time: ${sl.minutes} minute(s)\n\n${plain(sl.notes)}`);
  });
  return tidy(await pres.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
}

// ---------- LaTeX Beamer
const TEX: Record<string, string> = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#', _: '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};
const MATH: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', θ: 'theta', λ: 'lambda', μ: 'mu', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'varphi', ω: 'omega',
  Δ: 'Delta', Σ: 'Sigma', Φ: 'Phi', Ω: 'Omega', '∑': 'sum', '∏': 'prod', '√': 'surd', '∞': 'infty', '∈': 'in', '→': 'rightarrow', '←': 'leftarrow', '↔': 'leftrightarrow',
  '⇒': 'Rightarrow', '≤': 'leq', '≥': 'geq', '≠': 'neq', '≈': 'approx', '×': 'times', '÷': 'div', '±': 'pm', '·': 'cdot', '⊙': 'odot', '⊕': 'oplus', '⊗': 'otimes',
  '∂': 'partial', '∇': 'nabla', '∀': 'forall', '∃': 'exists', '∪': 'cup', '∩': 'cap', '⊂': 'subset', '⊆': 'subseteq', '°': 'circ',
};
export function tex(s: string): string {
  const esc = (t: string) => Array.from(t.normalize('NFC')).map(ch => {
    if (TEX[ch]) return TEX[ch];
    if (MATH[ch]) return ch === '°' ? '\\ensuremath{^\\circ}' : `\\ensuremath{\\${MATH[ch]}}`;
    if (ch === '−') return '\\ensuremath{-}';
    if (ch === 'ℝ') return '\\ensuremath{\\mathbb{R}}';
    if (ch === 'h̃'[1]) return ''; // combining tilde without a base
    const code = ch.codePointAt(0)!;
    const low = '₀₁₂₃₄₅₆₇₈₉'.indexOf(ch); if (low >= 0) return `\\textsubscript{${low}}`;
    const up = '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(ch); if (up >= 0) return `\\textsuperscript{${up}}`;
    return code < 0x250 || '–—‘’“”…•'.includes(ch) ? ch : '?';
  }).join('');
  const tilde = (t: string) => t.normalize('NFD').split(/(.\u0303)/u).map(p => /^.\u0303$/u.test(p) ? `\\ensuremath{\\tilde{${p[0]}}}` : esc(p)).join('');
  return runs(s).map(r => r.sub ? `\\textsubscript{${tilde(r.text)}}` : r.sup ? `\\textsuperscript{${tilde(r.text)}}` : tilde(r.text)).join('');
}
export function beamer(det: Details, logo: Logo, m: Material): string {
  const items = (a: string[]) => `\\begin{itemize}\n${a.map(b => `  \\item ${tex(b)}`).join('\n')}\n\\end{itemize}`;
  return `% Compile twice with pdfLaTeX (for slide totals). Keep logo.${logo.type} beside this file.
\\documentclass[aspectratio=169]{beamer}
\\usetheme{Madrid}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{amssymb,graphicx}
\\definecolor{sastrablue}{HTML}{${BLUE}}
\\setbeamercolor{structure}{fg=sastrablue}
\\setbeamertemplate{navigation symbols}{}
\\setbeamertemplate{footline}{%
  \\leavevmode\\hbox{\\begin{beamercolorbox}[wd=\\paperwidth,ht=2.5ex,dp=1ex,leftskip=1em,rightskip=1em]{author in head/foot}%
  ${tex(det.coordinator)}\\hfill\\insertframenumber/\\inserttotalframenumber\\end{beamercolorbox}}}
\\title[Topic ${tex(m.topic.id)}]{Topic ${tex(m.topic.id)} -- ${tex(m.topic.title)}}
\\subtitle{${tex(det.course)} (${tex(det.code)})}
\\author{${tex(det.coordinator)}}
\\institute{${tex(det.institution)}}
\\date{Semester ${tex(det.semester)}, ${tex(det.year)}}
\\titlegraphic{\\includegraphics[height=1.3cm]{logo.${logo.type}}}
\\begin{document}
{\\setbeamertemplate{footline}{}\\begin{frame}\\titlepage\\end{frame}}
${m.content.slides.map(s => `\\begin{frame}[shrink=5]{${tex(s.title)}}
${s.bullets.length ? items(s.bullets) : ''}
${s.formula ? `\\begin{block}{Formula}\\centering ${tex(s.formula)}\\end{block}` : ''}
\\note{${tex(s.notes).replace(/\n+/g, ' ')}}
\\end{frame}`).join('\n')}
\\end{document}
`;
}

// ---------- Mind map (SVG)
export function mindmap(m: Material): string {
  const x = (s: string) => plain(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const wrap = (s: string, n: number) => plain(s).split(/\s+/).reduce<string[]>((l, w) => {
    if (l.length && (l[l.length - 1] + ' ' + w).length <= n) l[l.length - 1] += ' ' + w; else l.push(w);
    return l;
  }, []);
  const text = (s: string, cx: number, cy: number, n: number, fill: string, size: number) => {
    const lines = wrap(s, n);
    return lines.map((t, i) => `<text x="${cx}" y="${cy + (i - (lines.length - 1) / 2) * size * 1.15 + size * 0.35}" text-anchor="middle" font-size="${size}" fill="${fill}">${x(t)}</text>`).join('');
  };
  const box = (cx: number, cy: number, w: number, h: number, fill: string) => `<rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="#${BLUE}"/>`;
  const branches = m.content.mindmap, rows: number[] = [];
  let y = 20;
  for (const b of branches) { const h = Math.max(1, b.leaves.length) * 74; rows.push(y + h / 2); y += h + 24; }
  const H = y, mid = H / 2;
  const body = branches.map((b, i) => {
    const by = rows[i], top = by - (b.leaves.length - 1) * 37;
    return `<path d="M250 ${mid}C320 ${mid} 300 ${by} 370 ${by}" fill="none" stroke="#${GOLD}" stroke-width="3"/>` +
      b.leaves.map((l, j) => `<path d="M590 ${by}C630 ${by} 610 ${top + j * 74} 650 ${top + j * 74}" fill="none" stroke="#${BLUE}"/>${box(850, top + j * 74, 400, 66, '#fff')}${text(l, 850, top + j * 74, 46, '#111', 14)}`).join('') +
      box(480, by, 220, 66, `#${TINT}`) + text(b.name, 480, by, 22, `#${BLUE}`, 16);
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="${H}" viewBox="0 0 1060 ${H}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>${body}${box(135, mid, 230, 120, `#${BLUE}`)}${text(m.topic.title, 135, mid, 22, '#fff', 17)}</svg>`;
}

export async function bundle(det: Details, logo: Logo, materials: Material[]): Promise<Uint8Array> {
  const zip = new JSZip();
  const used = new Set<string>();
  for (const m of materials) {
    let base = safeName(`${m.topic.id}_${m.topic.title}`);
    while (used.has(base)) base += '_2';
    used.add(base);
    const dir = zip.folder(base)!;
    const q1 = dir.folder('Q1_E-Tutorial')!;
    q1.file(`Q1_${base}.pptx`, await pptx(det, logo, m));
    q1.file(`Q1_${base}_beamer.tex`, beamer(det, logo, m));
    q1.file(`logo.${logo.type}`, logo.data, { base64: true });
    const folders: Record<string, string> = { Q2: 'Q2_E-Content', Q3: 'Q3_Discussion', Q4: 'Q4_Assessment' };
    for (const [name, title, body] of documents(m))
      dir.folder(folders[name.slice(0, 2)])!.file(`${name}_${base}.docx`, await word(det, logo, m, title, body));
    dir.folder('Q2_E-Content')!.file(`Q2_Mindmap_${base}.svg`, mindmap(m));
    if (m.warnings.length) dir.file('CHECK_THESE.txt', m.warnings.join('\n'));
  }
  return zip.generateAsync({ type: 'uint8array' });
}
