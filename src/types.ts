export interface Details { institution: string; course: string; code: string; coordinator: string; semester: string; year: string }
export interface Topic { id: string; unit: string; title: string; hours: number; outcome: string; references: string[] }
export interface Outline { course: string; code: string; credits: string; topics: Topic[]; references: string[]; problems: string[] }
export interface Slide { title: string; bullets: string[]; formula: string; notes: string; minutes: number }
export interface Mcq { question: string; options: string[]; answer: number; reason: string; level: string; bloom: string }
export interface Question { question: string; bloom: string; marks: number; answer: string[] }
export interface Scenario { title: string; context: string; parts: Question[] }
export interface Branch { name: string; leaves: string[] }
export interface Activity { kind: string; title: string; aim: string; minutes: number; materials: string; steps: string[]; expected: string; rubric: { criterion: string; marks: number }[] }
export interface Content {
  outcomes: string[];
  notes: { heading: string; paragraphs: string[]; bullets: string[] }[];
  definitions: { term: string; meaning: string }[];
  slides: Slide[];
  summary: string[];
  mindmap: Branch[];
  flashcards: { front: string; back: string }[];
}
export interface Discussion {
  activities: Activity[];
  questions: { question: string; points: string[]; followUp: string }[];
  triggers: { question: string; when: string; expected: string; wrong: string; leadIn: string }[];
}
export interface Assessment { mcqs: Mcq[]; scenarios: Scenario[]; bloom: Question[] }
export interface Material { topic: Topic; content: Content; discussion: Discussion; assessment: Assessment; warnings: string[] }
export interface Logo { data: string; type: 'png' | 'jpg'; width: number; height: number }
export interface Upload { name: string; data: string }
