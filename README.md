# Four Quadrant Studio

Upload a syllabus and a logo, choose topics, and download teaching material.

| Folder | Files |
|---|---|
| Q1 E-Tutorial | Editable PowerPoint with speaker script, LaTeX Beamer (Madrid, SASTRA blue) |
| Q2 E-Content | Notes, summary, flashcards (Word), mind map (SVG) |
| Q3 Discussion | Activities and questions (Word), teacher guide (Word) |
| Q4 Assessment | Question paper and answer key: MCQ, scenario and Bloom questions (Word) |

## Open in Google AI Studio
1. Unzip this folder.
2. Create a new **private** GitHub repository and upload all the files, keeping the `src` folder.
3. In Google AI Studio, open **Build**, press **+ (Add files)** and choose **Import from GitHub**.
4. In Settings, open **Secrets** and check that `GEMINI_API_KEY` is set.
5. Run the preview. If AI Studio reports a start-up error, ask its assistant: "Make this Express + Vite app run in this environment without changing its features."

## Run on your own computer
    npm install
    GEMINI_API_KEY=your_key npm run dev
Open http://localhost:3000 (Node.js 22 or later).

## Good to know
- The model is `gemini-3.8-flash`. To use another, set `GEMINI_MODEL`.
- Each topic uses four model calls. Start with one topic to see quality and usage.
- Check AI-written facts, answers and references before giving them to students.
- The Beamer file is for English and mathematics. Tamil and other scripts appear as "?" there.
- DOCX syllabus: text and tables are read; pictures inside it are not.
- Compile the `.tex` twice with pdfLaTeX (for slide totals), with the logo file beside it.
