const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const publicDir = path.join(root, 'public');
const statePath = path.join(root, 'data', 'state.json');
const port = 4310;

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readState() {
  const raw = await fs.readFile(statePath, 'utf8');
  return JSON.parse(raw);
}

async function writeState(state) {
  await fs.writeFile(statePath, JSON.stringify(state, null, 2));
}

async function parseBody(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

function normalizeTask(task) {
  return {
    ...task,
    acceptanceCriteria: Array.isArray(task.acceptanceCriteria) ? task.acceptanceCriteria : []
  };
}

async function handleApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/api/state') {
    const state = await readState();
    return sendJson(res, 200, state);
  }

  if (req.method === 'POST' && url.pathname === '/api/tasks') {
    const body = await parseBody(req);
    const state = await readState();
    const now = new Date().toISOString();
    const task = normalizeTask({
      id: `task_${randomUUID().slice(0, 8)}`,
      title: String(body.title || '').trim(),
      description: String(body.description || '').trim(),
      figmaUrl: String(body.figmaUrl || '').trim(),
      status: 'queued',
      priority: body.priority || 'medium',
      activeTurn: 'design-lead',
      stopRequested: false,
      currentIteration: 0,
      createdAt: now,
      acceptanceCriteria: []
    });

    if (!task.title || !task.description || !task.figmaUrl) {
      return sendJson(res, 400, { error: 'title, description, and figmaUrl are required' });
    }

    state.tasks.unshift(task);
    state.events.unshift({
      id: `event_${randomUUID().slice(0, 8)}`,
      taskId: task.id,
      actor: 'user',
      type: 'task_created',
      summary: `Created task: ${task.title}`,
      details: task.description,
      figmaUrl: task.figmaUrl,
      createdAt: now
    });

    await writeState(state);
    return sendJson(res, 201, task);
  }

  const taskMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskMatch && req.method === 'PATCH') {
    const taskId = taskMatch[1];
    const body = await parseBody(req);
    const state = await readState();
    const task = state.tasks.find((entry) => entry.id === taskId);
    if (!task) return sendJson(res, 404, { error: 'task not found' });

    const now = new Date().toISOString();

    if (body.action === 'stop') {
      task.stopRequested = true;
      task.status = 'stopped';
      state.events.unshift({
        id: `event_${randomUUID().slice(0, 8)}`,
        taskId,
        actor: 'user',
        type: 'stopped',
        summary: 'Stopped task loop.',
        details: 'User manually interrupted the review cycle.',
        figmaUrl: task.figmaUrl,
        createdAt: now
      });
    }

    if (body.action === 'advance') {
      if (task.status === 'queued') {
        task.status = 'lead_preparing';
        task.activeTurn = 'design-lead';
      } else if (task.status === 'lead_preparing' || task.status === 'revision_requested') {
        task.status = 'designer_working';
        task.activeTurn = 'designer';
        task.currentIteration += 1;
      } else if (task.status === 'designer_working') {
        task.status = 'in_review';
        task.activeTurn = 'design-lead';
      } else if (task.status === 'in_review') {
        task.status = 'approved';
        task.activeTurn = 'none';
      }

      state.events.unshift({
        id: `event_${randomUUID().slice(0, 8)}`,
        taskId,
        actor: 'system',
        type: 'state_changed',
        summary: `Moved task to ${task.status}.`,
        details: `Active turn: ${task.activeTurn}.`,
        figmaUrl: task.figmaUrl,
        createdAt: now
      });
    }

    await writeState(state);
    return sendJson(res, 200, task);
  }

  const eventMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)\/events$/);
  if (eventMatch && req.method === 'POST') {
    const taskId = eventMatch[1];
    const body = await parseBody(req);
    const state = await readState();
    const task = state.tasks.find((entry) => entry.id === taskId);
    if (!task) return sendJson(res, 404, { error: 'task not found' });

    const now = new Date().toISOString();
    const event = {
      id: `event_${randomUUID().slice(0, 8)}`,
      taskId,
      actor: body.actor || 'design-lead',
      type: body.type || 'note',
      summary: String(body.summary || '').trim(),
      details: String(body.details || '').trim(),
      figmaUrl: String(body.figmaUrl || task.figmaUrl).trim(),
      createdAt: now
    };

    if (!event.summary) {
      return sendJson(res, 400, { error: 'summary is required' });
    }

    state.events.unshift(event);

    if (Array.isArray(body.acceptanceCriteria)) {
      task.acceptanceCriteria = body.acceptanceCriteria.filter(Boolean);
    }

    if (body.nextStatus) task.status = body.nextStatus;
    if (body.nextTurn) task.activeTurn = body.nextTurn;
    if (body.nextStatus === 'designer_working') task.currentIteration += 1;
    if (body.nextStatus === 'approved') task.activeTurn = 'none';

    await writeState(state);
    return sendJson(res, 201, event);
  }

  return sendJson(res, 404, { error: 'not found' });
}

async function handleStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let filePath = url.pathname === '/' ? path.join(publicDir, 'index.html') : path.join(publicDir, url.pathname);
  filePath = path.normalize(filePath);

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/api/')) {
      await handleApi(req, res);
      return;
    }
    await handleStatic(req, res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: 'internal server error' });
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Cubicle running at http://127.0.0.1:${port}`);
});
