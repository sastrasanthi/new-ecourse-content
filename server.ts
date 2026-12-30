import express from 'express';
import app from './backend';
export { syllabusPart, checkMcqs } from './backend';

if (process.env.NODE_ENV === 'production') {
  app.use(express.static('dist'));
} else {
  const { createServer } = await import('vite');
  app.use((await createServer({ server: { middlewareMode: true }, appType: 'spa' })).middlewares);
}
const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Four Quadrant Studio on port ${PORT}`));
