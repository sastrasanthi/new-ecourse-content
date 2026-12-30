import { useState } from 'react';
import { bundle, mindmap, plain } from './exporters';
import type { Details, Logo, Material, Outline, Topic, Upload } from './types';

const read = (f: File) => new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(f); });
async function api<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 413) throw new Error('The upload is too large for the hosting server. Use a syllabus under 3 MB or split it into smaller files.');
    if (r.status === 404) throw new Error('The API endpoint is not deployed. Please check the Vercel deployment.');
    if (r.status === 504) throw new Error('Generation timed out. Please try again with one topic and a smaller syllabus.');
    throw new Error(typeof j?.error === 'string' ? j.error : `Server error ${r.status}. Please try again.`);
  }
  if (j === null) throw new Error('The server did not return valid data. Please check the API deployment.');
  return j as T;
}
const blank: Details = { institution: '', course: '', code: '', coordinator: '', semester: '', year: '' };
const labels: Record<keyof Details, string> = { institution: 'Institution', course: 'Course name', code: 'Course code', coordinator: 'Course coordinator', semester: 'Semester', year: 'Academic year' };
const TABS = ['Notes', 'Slides', 'Summary', 'Mind map', 'Flashcards', 'MCQ', 'Bloom & scenarios', 'Discussion'] as const;

export default function App() {
  const [det, setDet] = useState(blank);
  const [syllabus, setSyllabus] = useState<Upload>();
  const [logo, setLogo] = useState<Logo>();
  const [outline, setOutline] = useState<Outline>();
  const [picked, setPicked] = useState<number[]>([]);
  const [done, setDone] = useState<Material[]>([]);
  const [view, setView] = useState(0);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Notes');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const run = async (fn: () => Promise<void>) => {
    setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(''); }
  };
  const onSyllabus = (f?: File) => f && run(async () => {
    if (f.size > 15e6) throw new Error('Please use a syllabus smaller than 15 MB.');
    setSyllabus({ name: f.name, data: (await read(f)).split(',')[1] });
    setOutline(undefined); setDone([]); setPicked([]);
  });
  const onLogo = (f?: File) => f && run(async () => {
    if (!/image\/(png|jpeg)/.test(f.type)) throw new Error('The logo must be a PNG or JPG image.');
    const url = await read(f);
    const img = new Image(); img.src = url; await img.decode();
    setLogo({ data: url.split(',')[1], type: f.type === 'image/png' ? 'png' : 'jpg', width: img.width, height: img.height });
  });
  const analyse = () => run(async () => {
    setBusy('Reading the syllabus…');
    const o = await api<Outline>('/api/outline', { syllabus });
    setOutline(o); setDone([]); setPicked([]);
    setDet(d => ({ ...d, course: d.course || o.course, code: d.code || o.code }));
  });
  const generate = () => run(async () => {
    for (const [n, i] of picked.entries()) {
      const topic: Topic = outline!.topics[i];
      if (done.some(m => m.topic === topic)) continue;
      const part = async <T,>(p: string, label: string) => {
        setBusy(`Topic ${n + 1} of ${picked.length}: ${topic.id} – writing ${label}…`);
        return api<T>('/api/generate', { syllabus, topic, part: p });
      };
      const content = await part<Material['content']>('content', 'notes, slides and flashcards');
      const discussion = await part<Material['discussion']>('discussion', 'activities and discussion');
      const { warnings, ...assessment } = await part<Material['assessment'] & { warnings: string[] }>('assessment', 'questions and answer key');
      setDone(prev => [...prev, { topic, content, discussion, assessment, warnings }]);
    }
  });
  const download = () => run(async () => {
    setBusy('Building files…');
    const zip = await bundle(det, logo!, done);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
    a.download = `${(det.code || 'course').replace(/\W+/g, '_')}_four_quadrants.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });

  const m = done[view];
  const ready = syllabus && logo && Object.values(det).every(v => v.trim());
  const list = (a: string[]) => <ul>{a.map((s, i) => <li key={i}>{plain(s)}</li>)}</ul>;
  return (
    <main>
      <header>{logo && <img src={`data:image/${logo.type === 'jpg' ? 'jpeg' : 'png'};base64,${logo.data}`} alt="Logo" />}<h1>Four Quadrant Studio</h1></header>
      <section>
        <h2>1. Your syllabus, logo and course details</h2>
        <div className="grid">
          <label>Syllabus (PDF, DOCX or TXT)<input type="file" accept=".pdf,.docx,.txt,.md" onChange={e => onSyllabus(e.target.files?.[0])} /></label>
          <label>Logo (PNG or JPG)<input type="file" accept="image/png,image/jpeg" onChange={e => onLogo(e.target.files?.[0])} /></label>
          {(Object.keys(labels) as (keyof Details)[]).map(k => <label key={k}>{labels[k]}<input value={det[k]} onChange={e => setDet({ ...det, [k]: e.target.value })} /></label>)}
        </div>
        <button disabled={!syllabus || !!busy} onClick={analyse}>Read syllabus</button>
      </section>
      {busy && <p className="busy" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {outline && <section>
        <h2>2. Choose topics</h2>
        {outline.problems.length > 0 && <div className="warn"><b>Please check in your syllabus:</b>{list(outline.problems)}</div>}
        <button className="link" disabled={!!busy} onClick={() => setPicked(picked.length === outline.topics.length ? [] : outline.topics.map((_, i) => i))}>Select all / none</button>
        <div className="topics">{outline.topics.map((t, i) => <label key={i}><input type="checkbox" disabled={!!busy} checked={picked.includes(i)} onChange={() => setPicked(picked.includes(i) ? picked.filter(x => x !== i) : [...picked, i].sort((a, b) => a - b))} />{t.id} {t.title} <small>({t.hours} h)</small></label>)}</div>
        <button disabled={!ready || !picked.length || !!busy} onClick={generate}>Create materials for {picked.length} topic(s)</button>
        {!ready && <small> Add the syllabus, logo and all course details first.</small>}
      </section>}
      {m && <section>
        <h2>3. Review and download</h2>
        <p><select value={view} onChange={e => setView(Number(e.target.value))}>{done.map((x, i) => <option key={i} value={i}>{x.topic.id} {x.topic.title}</option>)}</select>{' '}
          <button disabled={!!busy || !ready} onClick={download}>Download all files (ZIP)</button></p>
        <p className="warn">AI-written material can contain mistakes. Check facts, answers and references before sharing.</p>
        {m.warnings.length > 0 && <div className="error">{list(m.warnings)}</div>}
        <nav>{TABS.map(t => <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</nav>
        {tab === 'Notes' && m.content.notes.map((n, i) => <div key={i}><h3>{plain(n.heading)}</h3>{n.paragraphs.map((p, j) => <p key={j}>{plain(p)}</p>)}{list(n.bullets)}</div>)}
        {tab === 'Slides' && m.content.slides.map((s, i) => <details key={i}><summary>{i + 2}. {plain(s.title)}</summary>{list(s.bullets)}<p>{plain(s.formula)}</p><p><i>{plain(s.notes)}</i></p></details>)}
        {tab === 'Summary' && list(m.content.summary)}
        {tab === 'Mind map' && <div className="map"><img alt="Mind map" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(mindmap(m))}`} /></div>}
        {tab === 'Flashcards' && <div className="cards">{m.content.flashcards.map((f, i) => <details key={`${view}-${i}`}><summary>{plain(f.front)}</summary>{plain(f.back)}</details>)}</div>}
        {tab === 'MCQ' && m.assessment.mcqs.map((q, i) => <div key={`${view}-${i}`}><p><b>{i + 1}. {plain(q.question)}</b></p><ol type="A">{q.options.map((o, j) => <li key={j}>{plain(o)}</li>)}</ol><details><summary>Answer</summary>{'ABCD'[q.answer]}. {plain(q.reason)}</details></div>)}
        {tab === 'Bloom & scenarios' && <>{m.assessment.scenarios.map((s, i) => <div key={i}><h3>{plain(s.title)}</h3><p>{plain(s.context)}</p>{list(s.parts.map(p => `${p.question} [${p.marks} | ${p.bloom}]`))}</div>)}<h3>Bloom’s questions</h3>{list(m.assessment.bloom.map(q => `${q.question} [${q.marks} | ${q.bloom}]`))}</>}
        {tab === 'Discussion' && <>{m.discussion.activities.map((a, i) => <div key={i}><h3>{a.kind}: {plain(a.title)}</h3>{list(a.steps)}</div>)}<h3>Discussion questions</h3>{list(m.discussion.questions.map(q => q.question))}<h3>Triggering questions</h3>{list(m.discussion.triggers.map(q => q.question))}</>}
      </section>}
    </main>
  );
}
