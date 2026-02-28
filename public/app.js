const taskList = document.getElementById('task-list');
const queueCount = document.getElementById('queue-count');
const detail = document.getElementById('task-detail');
const taskForm = document.getElementById('task-form');
const taskTemplate = document.getElementById('task-item-template');
const agentStrip = document.getElementById('agent-strip');

let state = { agents: [], tasks: [], events: [] };
let activeTaskId = null;

async function request(url, options) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || 'Request failed');
  }
  return response.json();
}

function formatDate(value) {
  return new Date(value).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function byTask(taskId) {
  return state.events.filter((event) => event.taskId === taskId);
}

function statusLabel(status) {
  return status.replace(/_/g, ' ');
}

function parseCriteria(value) {
  return String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function renderAgents() {
  agentStrip.innerHTML = state.agents.map((agent) => `
    <article class="agent-card">
      <p class="section-kicker">${agent.role}</p>
      <h2>${agent.name}</h2>
      <div class="detail-grid">
        <span class="badge">${agent.id}</span>
        <span class="badge">${agent.status}</span>
      </div>
    </article>
  `).join('');
}

function renderQueue() {
  taskList.innerHTML = '';
  queueCount.textContent = `${state.tasks.length} task${state.tasks.length === 1 ? '' : 's'}`;

  state.tasks.forEach((task) => {
    const node = taskTemplate.content.firstElementChild.cloneNode(true);
    node.classList.toggle('is-active', task.id === activeTaskId);
    node.querySelector('h3').textContent = task.title;
    node.querySelector('.task-item__priority').textContent = task.priority;
    node.querySelector('.task-item__status').textContent = statusLabel(task.status);
    node.querySelector('.task-item__description').textContent = task.description;
    node.addEventListener('click', () => {
      activeTaskId = task.id;
      render();
    });
    taskList.appendChild(node);
  });
}

function eventForm(task) {
  return `
    <form class="inline-form" data-event-form>
      <input name="summary" maxlength="160" placeholder="Short summary" required />
      <textarea name="details" placeholder="Feedback, review notes, or handoff details"></textarea>
      <textarea name="acceptanceCriteria" placeholder="Acceptance criteria, one per line"></textarea>
      <input name="figmaUrl" type="url" value="${task.figmaUrl}" placeholder="https://www.figma.com/file/..." />
      <div class="inline-form-actions">
        <button type="submit" data-next-status="designer_working" data-next-turn="designer" data-actor="design-lead" data-type="brief">Send Brief</button>
        <button type="submit" data-next-status="revision_requested" data-next-turn="designer" data-actor="design-lead" data-type="revision_requested">Request Revision</button>
        <button type="submit" data-next-status="approved" data-next-turn="none" data-actor="design-lead" data-type="approved">Approve</button>
        <button type="submit" data-next-status="in_review" data-next-turn="design-lead" data-actor="designer" data-type="submission">Submit Pass</button>
      </div>
    </form>
  `;
}

function renderDetail() {
  const task = state.tasks.find((entry) => entry.id === activeTaskId) || state.tasks[0];
  if (!task) {
    detail.innerHTML = '<div class="empty">No tasks yet.</div>';
    return;
  }

  activeTaskId = task.id;
  const events = byTask(task.id);
  const criteria = task.acceptanceCriteria.length
    ? `<ul class="criteria-list">${task.acceptanceCriteria.map((item) => `<li>${item}</li>`).join('')}</ul>`
    : '<p class="detail-note">No acceptance criteria yet. Lead should define them first.</p>';

  detail.innerHTML = `
    <div class="detail">
      <div class="detail-head">
        <p class="section-kicker">Active Task</p>
        <h2>${task.title}</h2>
        <p class="detail-copy">${task.description}</p>
        <div class="detail-grid">
          <span class="badge">${statusLabel(task.status)}</span>
          <span class="badge">Priority ${task.priority}</span>
          <span class="badge">Turn ${task.activeTurn}</span>
          <span class="badge">Iteration ${task.currentIteration}</span>
          ${task.stopRequested ? '<span class="badge">Stop requested</span>' : ''}
        </div>
        <div class="detail-toolbar">
          <a href="${task.figmaUrl}" target="_blank" rel="noreferrer">Open Figma</a>
          <button type="button" data-action="advance">Advance State</button>
          <button type="button" data-action="stop">Stop Task</button>
        </div>
      </div>

      <section class="detail-section">
        <h3>Acceptance Criteria</h3>
        ${criteria}
      </section>

      <section class="detail-section">
        <h3>Add Review / Submission</h3>
        ${eventForm(task)}
      </section>

      <section class="detail-section">
        <h3>Timeline</h3>
        <div class="timeline">
          ${events.map((event) => `
            <article class="timeline-item">
              <div class="timeline-item__meta">
                <span class="badge">${event.actor}</span>
                <span class="badge">${event.type.replace(/_/g, ' ')}</span>
                <span class="badge">${formatDate(event.createdAt)}</span>
              </div>
              <p><strong>${event.summary}</strong></p>
              <p>${event.details || ''}</p>
              ${event.figmaUrl ? `<p><a href="${event.figmaUrl}" target="_blank" rel="noreferrer">View Figma result</a></p>` : ''}
            </article>
          `).join('')}
        </div>
      </section>
    </div>
  `;

  detail.querySelector('[data-action="advance"]').addEventListener('click', async () => {
    await request(`/api/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'advance' }) });
    await load();
  });

  detail.querySelector('[data-action="stop"]').addEventListener('click', async () => {
    await request(`/api/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'stop' }) });
    await load();
  });

  detail.querySelector('[data-event-form]').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submitter = event.submitter;
    const form = new FormData(event.currentTarget);
    const body = {
      actor: submitter.dataset.actor,
      type: submitter.dataset.type,
      summary: form.get('summary'),
      details: form.get('details'),
      acceptanceCriteria: parseCriteria(form.get('acceptanceCriteria')),
      figmaUrl: form.get('figmaUrl'),
      nextStatus: submitter.dataset.nextStatus,
      nextTurn: submitter.dataset.nextTurn
    };
    await request(`/api/tasks/${task.id}/events`, { method: 'POST', body: JSON.stringify(body) });
    await load();
  });
}

function render() {
  renderAgents();
  renderQueue();
  renderDetail();
}

async function load() {
  state = await request('/api/state');
  if (!activeTaskId && state.tasks.length) activeTaskId = state.tasks[0].id;
  render();
}

taskForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(taskForm);
  const task = await request('/api/tasks', {
    method: 'POST',
    body: JSON.stringify({
      title: form.get('title'),
      figmaUrl: form.get('figmaUrl'),
      description: form.get('description'),
      priority: form.get('priority')
    })
  });
  taskForm.reset();
  activeTaskId = task.id;
  await load();
});

load();
