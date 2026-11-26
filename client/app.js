const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

let currentUser = null;
let csrfToken = '';
let toastTimer = null;
let appliedJobIds = new Set();
let savedJobIds = new Set();
let registeredEventIds = new Set();

function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (ch) => {
    const map = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[ch];
  });
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

async function fetchCsrfToken() {
  const res = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.csrfToken) {
    csrfToken = data.csrfToken;
  }
  return csrfToken;
}

async function api(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    if (!csrfToken) {
      await fetchCsrfToken();
    }
    headers['X-CSRF-Token'] = csrfToken;
  }

  const res = await fetch('/api' + url, {
    credentials: 'same-origin',
    ...options,
    method,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function statusClass(status = '') {
  const normalized = status.toLowerCase();
  if (normalized === 'selected') return 'selected';
  if (normalized === 'rejected') return 'rejected';
  if (normalized === 'screening') return 'screening';
  if (normalized.includes('technical')) return 'technical';
  return '';
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function showPage(id) {
  if (!document.getElementById(id)) return;
  $$('.page').forEach((page) => page.classList.toggle('active', page.id === id));
  $$('nav button').forEach((btn) => btn.classList.toggle('active', btn.dataset.page === id));
  history.replaceState(null, '', '#' + id);

  if (id === 'jobs') loadJobs();
  if (id === 'internships') loadInternships();
  if (id === 'applications') loadApplications();
  if (id === 'saved') loadSaved();
  if (id === 'events') loadEvents();
  if (id === 'profile') loadProfile();
  if (id === 'messages') loadMessages();
  if (id === 'recruiter') loadRecruiterWorkspace();
  if (id === 'security') loadSecurity();
  if (id === 'companies') loadCompanies();
  if (id === 'notifications') loadNotifications();
}

function clearPrivateViews() {
  appliedJobIds = new Set();
  savedJobIds = new Set();
  registeredEventIds = new Set();

  $('#appCount').textContent = '—';
  $('#notifBadge').textContent = '0';
  $('#notifBadge').classList.add('hidden');

  const signInEmpty = '<div class="empty">Please sign in to view this section.</div>';
  $('#applicationsList').innerHTML = signInEmpty;
  $('#savedList').innerHTML = signInEmpty;
  $('#myEvents').innerHTML = signInEmpty;
  $('#messagesList').innerHTML = signInEmpty;
  $('#notificationsList').innerHTML = signInEmpty;
  $('#candidatesList').innerHTML = signInEmpty;
  $('#recruiterJobsList').innerHTML = signInEmpty;
  $('#securityList').innerHTML = signInEmpty;

  $('#profileForm').reset();
  $('#messageForm').reset();
  $('#jobForm').reset();
  $('#securityForm').reset();
}

function updateAuthUI() {
  const loggedIn = Boolean(currentUser);
  $('#userBadge').textContent = loggedIn
    ? `${currentUser.name} · ${currentUser.role}`
    : 'Guest';
  $('#authButton').classList.toggle('hidden', loggedIn);
  $('#logoutButton').classList.toggle('hidden', !loggedIn);
}

async function syncUserState() {
  if (!currentUser) {
    clearPrivateViews();
    return;
  }

  const tasks = [
    api('/notifications')
      .then((data) => {
        const badge = $('#notifBadge');
        const unread = Number(data.unreadCount || 0);
        badge.textContent = String(unread);
        badge.classList.toggle('hidden', unread === 0);
      })
      .catch(() => {}),
  ];

  if (currentUser.role === 'student') {
    tasks.push(
      api('/applications')
        .then((data) => {
          appliedJobIds = new Set(data.applications.map((item) => Number(item.jobId)));
          $('#appCount').textContent = String(data.applications.length);
        })
        .catch(() => {}),
      api('/saved')
        .then((data) => {
          savedJobIds = new Set(data.jobs.map((item) => Number(item.id)));
        })
        .catch(() => {}),
      api('/events/mine')
        .then((data) => {
          registeredEventIds = new Set(data.events.map((item) => Number(item.id)));
        })
        .catch(() => {})
    );
  } else {
    $('#appCount').textContent = '0';
  }

  await Promise.all(tasks);
}

function renderJobCard(job) {
  const id = Number(job.id);
  const isApplied = appliedJobIds.has(id);
  const isSaved = savedJobIds.has(id);
  const skillsHtml = (job.requiredSkills || [])
    .slice(0, 4)
    .map((skill) => `<span class="tag skill">${esc(skill)}</span>`)
    .join('');

  return `
    <article class="job-card">
      <div class="tags">
        <span class="tag">${esc(job.type)}</span>
        <span class="tag">${esc(job.category)}</span>
      </div>
      <h3>${esc(job.title)}</h3>
      <b>${esc(job.company)}</b>
      <p>${esc(job.location)} · ${esc(job.salary || 'Salary not specified')}</p>
      <p>${esc(job.description)}</p>
      ${skillsHtml ? `<div class="tags">${skillsHtml}</div>` : ''}
      <div class="card-actions">
        <button class="btn ${isApplied ? 'success' : ''}" data-apply="${id}" type="button" ${
          isApplied ? 'disabled' : ''
        }>${isApplied ? 'Applied ✓' : 'Apply'}</button>
        <button class="btn secondary" data-save="${id}" type="button">${
          isSaved ? 'Saved ♥' : '♡ Save'
        }</button>
        <button class="btn ghost small" data-details="${id}" type="button">Details &amp; Match</button>
      </div>
    </article>
  `;
}

function bindJobButtons(container) {
  container.querySelectorAll('[data-apply]').forEach((btn) => {
    btn.onclick = () => applyJob(Number(btn.dataset.apply));
  });
  container.querySelectorAll('[data-save]').forEach((btn) => {
    btn.onclick = () => toggleSaveJob(Number(btn.dataset.save));
  });
  container.querySelectorAll('[data-details]').forEach((btn) => {
    btn.onclick = () => openJobModal(Number(btn.dataset.details));
  });
}

async function openJobModal(jobId) {
  try {
    const { job } = await api('/jobs/' + jobId);
    let eligibilityHtml = '<p class="muted">Sign in as a student to check your skill match score.</p>';

    if (currentUser?.role === 'student') {
      try {
        const { eligibility } = await api(`/jobs/${jobId}/eligibility`);
        const matched = eligibility.matchedSkills
          .map((s) => `<span class="tag match">${esc(s)}</span>`)
          .join('');
        const missing = eligibility.missingSkills
          .map((s) => `<span class="tag missing">${esc(s)}</span>`)
          .join('');
        eligibilityHtml = `
          <div class="eligibility-box">
            <b>Skill Eligibility: ${esc(eligibility.matchScore)}% match (${
              eligibility.eligible ? 'Eligible' : 'Build skills'
            })</b>
            ${matched ? `<p>Matched skills:</p><div class="tags">${matched}</div>` : ''}
            ${missing ? `<p>Recommended skills:</p><div class="tags">${missing}</div>` : ''}
          </div>
        `;
      } catch (err) {
        eligibilityHtml = `<p class="muted">${esc(err.message)}</p>`;
      }
    }

    const skills = (job.requiredSkills || [])
      .map((s) => `<span class="tag skill">${esc(s)}</span>`)
      .join('');

    $('#modalBody').innerHTML = `
      <div class="tags">
        <span class="tag">${esc(job.type)}</span>
        <span class="tag">${esc(job.category)}</span>
      </div>
      <h2>${esc(job.title)}</h2>
      <p><b>${esc(job.company)}</b> · ${esc(job.location)} · ${esc(job.salary || 'Salary not specified')}</p>
      <p>${esc(job.description)}</p>
      ${skills ? `<div class="tags">${skills}</div>` : ''}
      ${eligibilityHtml}
    `;
    $('#modal').classList.remove('hidden');
  } catch (err) {
    toast(err.message);
  }
}

async function loadJobs() {
  try {
    const q = $('#jobSearch')?.value.trim() || '';
    const type = $('#jobType')?.value || '';
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (type) params.set('type', type);

    const data = await api('/jobs?' + params.toString());
    const target = $('#jobsList');
    target.innerHTML = data.jobs.length
      ? data.jobs.map(renderJobCard).join('')
      : '<div class="empty">No matching opportunities found.</div>';
    bindJobButtons(target);

    if (!q && !type) {
      $('#jobCount').textContent = String(data.jobs.length);
      $('#featuredJobs').innerHTML = data.jobs
        .slice(0, 2)
        .map(
          (job) => `
          <div class="job-card">
            <h3>${esc(job.title)}</h3>
            <b>${esc(job.company)}</b>
            <p>${esc(job.location)} · ${esc(job.salary || 'Competitive')}</p>
            <div class="card-actions">
              <button class="btn secondary small" data-go="jobs" type="button">View opportunities</button>
            </div>
          </div>`
        )
        .join('');
    }
  } catch (err) {
    toast(err.message);
  }
}

async function loadInternships() {
  try {
    const q = $('#internSearch')?.value.trim() || '';
    const params = new URLSearchParams({ type: 'internship' });
    if (q) params.set('q', q);

    const data = await api('/jobs?' + params.toString());
    const target = $('#internList');
    target.innerHTML = data.jobs.length
      ? data.jobs.map(renderJobCard).join('')
      : '<div class="empty">No matching internships found.</div>';
    bindJobButtons(target);
  } catch (err) {
    toast(err.message);
  }
}

async function applyJob(jobId) {
  try {
    await api('/applications', {
      method: 'POST',
      body: JSON.stringify({ jobId }),
    });
    appliedJobIds.add(jobId);
    toast('Application submitted successfully.');
    await syncUserState();
    const activePage = $('.page.active')?.id;
    if (activePage === 'internships') loadInternships();
    else loadJobs();
  } catch (err) {
    toast(err.message);
  }
}

async function toggleSaveJob(jobId) {
  try {
    if (savedJobIds.has(jobId)) {
      await api('/saved/' + jobId, { method: 'DELETE' });
      savedJobIds.delete(jobId);
      toast('Removed from saved jobs.');
    } else {
      await api('/saved/' + jobId, { method: 'POST' });
      savedJobIds.add(jobId);
      toast('Job saved to your list.');
    }
    const activePage = $('.page.active')?.id;
    if (activePage === 'internships') loadInternships();
    else if (activePage === 'saved') loadSaved();
    else loadJobs();
  } catch (err) {
    toast(err.message);
  }
}

async function loadApplications() {
  try {
    const data = await api('/applications');
    appliedJobIds = new Set(data.applications.map((item) => Number(item.jobId)));
    $('#appCount').textContent = String(data.applications.length);
    const list = $('#applicationsList');
    list.innerHTML = data.applications.length
      ? data.applications
          .map((app) => {
            const canWithdraw = ['Applied', 'Screening'].includes(app.status);
            return `
              <article class="job-card">
                <h3>${esc(app.title)}</h3>
                <b>${esc(app.company)}</b>
                <p>${esc(app.location)}</p>
                <span class="status ${statusClass(app.status)}">${esc(app.status)}</span>
                ${
                  canWithdraw
                    ? `<div class="card-actions"><button class="btn danger small" data-withdraw="${Number(
                        app.id
                      )}" type="button">Withdraw</button></div>`
                    : ''
                }
              </article>
            `;
          })
          .join('')
      : '<div class="empty">You have not applied to any jobs yet.</div>';

    list.querySelectorAll('[data-withdraw]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api('/applications/' + Number(btn.dataset.withdraw), { method: 'DELETE' });
          toast('Application withdrawn.');
          await loadApplications();
        } catch (err) {
          toast(err.message);
        }
      };
    });
  } catch (err) {
    $('#applicationsList').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function loadSaved() {
  try {
    const data = await api('/saved');
    savedJobIds = new Set(data.jobs.map((job) => Number(job.id)));
    const list = $('#savedList');
    list.innerHTML = data.jobs.length
      ? data.jobs
          .map(
            (job) => `
          <article class="job-card">
            <h3>${esc(job.title)}</h3>
            <b>${esc(job.company)}</b>
            <p>${esc(job.location)} · ${esc(job.salary || 'Salary not specified')}</p>
            <div class="card-actions">
              <button class="btn small" data-apply-saved="${Number(job.id)}" type="button">Apply</button>
              <button class="btn secondary small" data-unsave="${Number(job.id)}" type="button">Remove</button>
            </div>
          </article>`
          )
          .join('')
      : '<div class="empty">No saved jobs yet.</div>';

    list.querySelectorAll('[data-unsave]').forEach((btn) => {
      btn.onclick = () => toggleSaveJob(Number(btn.dataset.unsave));
    });
    list.querySelectorAll('[data-apply-saved]').forEach((btn) => {
      btn.onclick = () => applyJob(Number(btn.dataset.applySaved));
    });
  } catch (err) {
    $('#savedList').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function loadEvents() {
  try {
    const [all, mine] = await Promise.all([
      api('/events'),
      currentUser ? api('/events/mine').catch(() => ({ events: [] })) : Promise.resolve({ events: [] }),
    ]);

    registeredEventIds = new Set(mine.events.map((ev) => Number(ev.id)));
    $('#eventCount').textContent = String(all.events.length);

    $('#eventsList').innerHTML =
      all.events
        .map((ev) => {
          const id = Number(ev.id);
          const isReg = registeredEventIds.has(id);
          return `
            <article class="job-card">
              <h3>${esc(ev.title)}</h3>
              <p>${esc(formatDate(ev.eventAt))}</p>
              <p>${esc(ev.description)}</p>
              <div class="card-actions">
                <button class="btn ${isReg ? 'success' : ''}" data-event="${id}" type="button" ${
                  isReg ? 'disabled' : ''
                }>${isReg ? 'Registered ✓' : 'Register'}</button>
              </div>
            </article>
          `;
        })
        .join('') || '<div class="empty">No upcoming events.</div>';

    $('#myEvents').innerHTML =
      mine.events
        .map(
          (ev) => `
        <article class="job-card">
          <b>${esc(ev.title)}</b>
          <p>${esc(formatDate(ev.eventAt))}</p>
          <span class="status selected">Registered</span>
        </article>`
        )
        .join('') || '<div class="empty">No registrations yet.</div>';

    $$('[data-event]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api(`/events/${Number(btn.dataset.event)}/register`, { method: 'POST' });
          toast('Registered for event.');
          await syncUserState();
          await loadEvents();
        } catch (err) {
          toast(err.message);
        }
      };
    });
  } catch (err) {
    toast(err.message);
  }
}

async function loadProfile() {
  try {
    const { profile } = await api('/profile');
    const form = $('#profileForm');
    form.elements.namedItem('name').value = profile.name || '';
    form.elements.namedItem('degree').value = profile.degree || '';
    form.elements.namedItem('about').value = profile.about || '';
    form.elements.namedItem('skills').value = Array.isArray(profile.skills)
      ? profile.skills.join(', ')
      : '';
  } catch (err) {
    toast(err.message);
  }
}

async function loadMessages() {
  try {
    const data = await api('/messages');
    $('#messagesList').innerHTML =
      data.messages
        .map(
          (msg) => `
        <article class="job-card">
          <div class="tags">
            <span class="tag">${msg.direction === 'sent' ? 'Sent' : 'Inbox'}</span>
          </div>
          <b>${esc(msg.sender)} → ${esc(msg.recipient)}</b>
          <p>${esc(msg.body)}</p>
          <small class="muted">${esc(formatDate(msg.createdAt))}</small>
        </article>`
        )
        .join('') || '<div class="empty">No messages yet.</div>';
  } catch (err) {
    $('#messagesList').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function loadRecruiterWorkspace() {
  await Promise.all([loadRecruiterJobs(), loadCandidates()]);
}

async function loadRecruiterJobs() {
  try {
    const data = await api('/recruiter/jobs');
    const list = $('#recruiterJobsList');
    list.innerHTML =
      data.jobs
        .map(
          (job) => `
        <article class="job-card">
          <span class="status ${job.isActive ? 'active-role' : 'closed-role'}">${
            job.isActive ? 'Open' : 'Closed'
          }</span>
          <h3>${esc(job.title)}</h3>
          <b>${esc(job.company)} · ${esc(job.location)}</b>
          <p>${esc(job.applicantCount)} applicant(s)</p>
          <div class="card-actions">
            <button class="btn secondary small" data-toggle-job="${Number(job.id)}" data-next-active="${
              job.isActive ? '0' : '1'
            }" type="button">${job.isActive ? 'Close role' : 'Reopen role'}</button>
          </div>
        </article>`
        )
        .join('') || '<div class="empty">You have not published any roles yet.</div>';

    list.querySelectorAll('[data-toggle-job]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const isActive = btn.dataset.nextActive === '1';
          await api('/recruiter/jobs/' + Number(btn.dataset.toggleJob), {
            method: 'PATCH',
            body: JSON.stringify({ isActive }),
          });
          toast(isActive ? 'Job reopened.' : 'Job closed.');
          await loadRecruiterJobs();
          await loadJobs();
        } catch (err) {
          toast(err.message);
        }
      };
    });
  } catch (err) {
    $('#recruiterJobsList').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function loadCandidates() {
  try {
    const data = await api('/recruiter/candidates');
    const list = $('#candidatesList');
    list.innerHTML =
      data.candidates
        .map((candidate) => {
          const isTerminal =
            currentUser?.role !== 'admin' &&
            ['Selected', 'Rejected'].includes(candidate.status);
          const id = Number(candidate.id);
          return `
            <article class="job-card">
              <h3>${esc(candidate.name)}</h3>
              <b>${esc(candidate.jobTitle)} · ${esc(candidate.company)}</b>
              <p>${esc(candidate.email)}</p>
              <span class="status ${statusClass(candidate.status)}">${esc(candidate.status)}</span>
              <div class="card-actions">
                <button class="btn secondary small" data-status="Screening" data-id="${id}" type="button" ${
                  isTerminal ? 'disabled' : ''
                }>Screen</button>
                <button class="btn secondary small" data-status="Technical Round" data-id="${id}" type="button" ${
                  isTerminal ? 'disabled' : ''
                }>Technical</button>
                <button class="btn success small" data-status="Selected" data-id="${id}" type="button" ${
                  isTerminal ? 'disabled' : ''
                }>Select</button>
                <button class="btn danger small" data-status="Rejected" data-id="${id}" type="button" ${
                  isTerminal ? 'disabled' : ''
                }>Reject</button>
              </div>
            </article>
          `;
        })
        .join('') || '<div class="empty">No applicants for your roles yet.</div>';

    list.querySelectorAll('[data-status]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api('/recruiter/applications/' + Number(btn.dataset.id), {
            method: 'PATCH',
            body: JSON.stringify({ status: btn.dataset.status }),
          });
          toast(`Application updated to ${btn.dataset.status}.`);
          await loadCandidates();
        } catch (err) {
          toast(err.message);
        }
      };
    });
  } catch (err) {
    $('#candidatesList').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function loadSecurity() {
  try {
    const data = await api('/security-reviews');
    $('#securityList').innerHTML =
      data.findings
        .map(
          (item) => `
        <article class="job-card">
          <span class="status">${esc(item.severity)} · ${esc(item.verification)}</span>
          <h3>${esc(item.finding)}</h3>
          <p>${esc(item.category)} · ${esc(item.codeLocation)}</p>
          <p>${esc(item.evidence)}</p>
          <b>Correction</b>
          <p>${esc(item.correction)}</p>
        </article>`
        )
        .join('') || '<div class="empty">No security review records entered yet.</div>';
  } catch (err) {
    $('#securityList').innerHTML = `<div class="empty">${esc(err.message)} Security records require an admin account.</div>`;
  }
}

async function loadCompanies() {
  try {
    const data = await api('/companies');
    const list = $('#companiesList');
    list.innerHTML =
      data.companies
        .map(
          (item) => `
        <article class="job-card">
          <h3>${esc(item.company)}</h3>
          <p>${esc(item.openings)} open opportunity(ies)</p>
          <div class="card-actions">
            <button class="btn secondary small" data-company="${esc(item.company)}" type="button">View roles</button>
          </div>
        </article>`
        )
        .join('') || '<div class="empty">No companies currently hiring.</div>';

    list.querySelectorAll('[data-company]').forEach((btn) => {
      btn.onclick = () => {
        $('#jobSearch').value = btn.dataset.company;
        $('#jobType').value = '';
        showPage('jobs');
      };
    });
  } catch (err) {
    toast(err.message);
  }
}

async function loadNotifications() {
  try {
    const data = await api('/notifications');
    const badge = $('#notifBadge');
    const unread = Number(data.unreadCount || 0);
    badge.textContent = String(unread);
    badge.classList.toggle('hidden', unread === 0);

    $('#notificationsList').innerHTML =
      data.notifications
        .map(
          (item) => `
        <article class="job-card ${item.readAt ? '' : 'unread'}">
          <b>${esc(item.title)}</b>
          <p>${esc(item.body)}</p>
          <small class="muted">${esc(formatDate(item.createdAt))}${
            item.readAt ? ' · Read' : ' · Unread'
          }</small>
        </article>`
        )
        .join('') || '<div class="empty">No notifications yet.</div>';
  } catch (err) {
    $('#notificationsList').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

function openAuthModal() {
  const modal = $('#modal');
  $('#modalBody').innerHTML = `
    <h2>Sign in to TalentHub</h2>
    <p class="muted">Use your account or register a new student account.</p>

    <div class="demo-box">
      <p><b>Local Demo Accounts (Development Only)</b> — see <code>README.md</code> for local seed passwords.</p>
      <div class="demo-actions">
        <button class="btn secondary small" type="button" data-demo-email="student@talenthub.local">Student Email</button>
        <button class="btn secondary small" type="button" data-demo-email="recruiter@talenthub.local">Recruiter Email</button>
        <button class="btn secondary small" type="button" data-demo-email="admin@talenthub.local">Admin Email</button>
      </div>
    </div>

    <form id="loginForm" class="form">
      <label>
        Email
        <input name="email" type="email" required />
      </label>
      <label>
        Password
        <input name="password" type="password" required />
      </label>
      <button class="btn" type="submit">Sign in</button>
    </form>

    <hr class="modal-divider" />

    <form id="registerForm" class="form">
      <h3>Create student account</h3>
      <label>
        Full name
        <input name="name" required minlength="2" maxlength="100" />
      </label>
      <label>
        Email
        <input name="email" type="email" required />
      </label>
      <label>
        Password (10+ chars, upper, lower, number, symbol)
        <input name="password" type="password" required minlength="10" maxlength="72" />
      </label>
      <button class="btn secondary" type="submit">Register</button>
    </form>
  `;

  modal.classList.remove('hidden');

  $('#modalBody')
    .querySelectorAll('[data-demo-email]')
    .forEach((btn) => {
      btn.onclick = () => {
        const form = $('#loginForm');
        form.elements.namedItem('email').value = btn.dataset.demoEmail;
        form.elements.namedItem('password').focus();
      };
    });

  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    await handleAuth('/auth/login', Object.fromEntries(new FormData(e.currentTarget)));
  };

  $('#registerForm').onsubmit = async (e) => {
    e.preventDefault();
    await handleAuth('/auth/register', Object.fromEntries(new FormData(e.currentTarget)));
  };
}

async function handleAuth(path, body) {
  try {
    const data = await api(path, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    currentUser = data.user;
    await fetchCsrfToken();
    updateAuthUI();
    await syncUserState();
    $('#modal').classList.add('hidden');
    toast('Welcome, ' + currentUser.name);
    showPage('dashboard');
    loadJobs();
  } catch (err) {
    toast(err.message);
  }
}

// Event bindings
$$('nav button').forEach((btn) => {
  btn.addEventListener('click', () => showPage(btn.dataset.page));
});

// Delegated navigation for static & dynamically rendered [data-go] buttons
document.addEventListener('click', (e) => {
  const trigger = e.target.closest('[data-go]');
  if (!trigger) return;
  if (trigger.tagName === 'A') e.preventDefault();
  showPage(trigger.dataset.go);
});

$('#profileForm').onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  const skills = String(fd.get('skills') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const data = await api('/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name: fd.get('name'),
        degree: fd.get('degree'),
        about: fd.get('about'),
        skills,
      }),
    });
    if (currentUser && data.profile?.name) {
      currentUser.name = data.profile.name;
      updateAuthUI();
    }
    toast('Profile saved.');
  } catch (err) {
    toast(err.message);
  }
};

$('#messageForm').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  try {
    await api('/messages', {
      method: 'POST',
      body: JSON.stringify({
        recipientEmail: form.recipientEmail.value,
        body: form.body.value,
      }),
    });
    form.reset();
    toast('Message sent.');
    await loadMessages();
  } catch (err) {
    toast(err.message);
  }
};

$('#jobForm').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const raw = Object.fromEntries(new FormData(form));
  const requiredSkills = String(raw.requiredSkills || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    await api('/jobs', {
      method: 'POST',
      body: JSON.stringify({ ...raw, requiredSkills }),
    });
    form.reset();
    toast('Job published.');
    await loadRecruiterJobs();
    await loadJobs();
  } catch (err) {
    toast(err.message);
  }
};

$('#securityForm').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  try {
    await api('/security-reviews', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    form.reset();
    toast('Security review record saved.');
    await loadSecurity();
  } catch (err) {
    toast(err.message);
  }
};

$('#authButton').onclick = openAuthModal;
$('#logoutButton').onclick = async () => {
  try {
    await api('/auth/logout', { method: 'POST' });
    currentUser = null;
    await fetchCsrfToken();
    clearPrivateViews();
    updateAuthUI();
    toast('Signed out.');
    showPage('dashboard');
    loadJobs();
  } catch (err) {
    toast(err.message);
  }
};

$('#closeModal').onclick = () => $('#modal').classList.add('hidden');
$('#modal').onclick = (e) => {
  if (e.target.id === 'modal') $('#modal').classList.add('hidden');
};

$('#practiceBtn').onclick = () => $('#practicePanel').classList.toggle('hidden');
$('#savePractice').onclick = () => {
  localStorage.setItem('talenthub_practice_notes', $('#practiceAnswer').value);
  toast('Practice notes saved in this browser.');
};
$('#practiceAnswer').value = localStorage.getItem('talenthub_practice_notes') || '';

$('#readAllBtn').onclick = async () => {
  try {
    await api('/notifications/read-all', { method: 'POST' });
    toast('Notifications marked as read.');
    await loadNotifications();
  } catch (err) {
    toast(err.message);
  }
};

$('#homeSearchBtn').onclick = () => {
  $('#jobSearch').value = $('#homeSearch').value;
  $('#jobType').value = '';
  showPage('jobs');
};
$('#homeSearch').onkeydown = (e) => {
  if (e.key === 'Enter') $('#homeSearchBtn').click();
};
$('#searchBtn').onclick = () => loadJobs();
$('#jobSearch').onkeydown = (e) => {
  if (e.key === 'Enter') loadJobs();
};
$('#jobType').onchange = () => loadJobs();

$('#internSearchBtn').onclick = () => loadInternships();
$('#internSearch').onkeydown = (e) => {
  if (e.key === 'Enter') loadInternships();
};

async function init() {
  await fetchCsrfToken().catch(() => {});
  try {
    const data = await api('/auth/me');
    currentUser = data.user;
  } catch {
    currentUser = null;
  }
  updateAuthUI();
  await syncUserState();

  // Populate public dashboard metrics
  await Promise.all([
    loadJobs(),
    api('/events')
      .then((data) => {
        $('#eventCount').textContent = String(data.events.length);
      })
      .catch(() => {}),
  ]);

  const hash = location.hash.slice(1);
  showPage(document.getElementById(hash) ? hash : 'dashboard');
}

init();
