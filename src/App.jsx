import { createPortal } from 'react-dom';
import { calendarPeriods, startOf, periodRange, taskFrequency, canPunchOn } from './periods.js';
import React, { Fragment, useEffect, useState } from 'react';
import { calculateEntryScore } from './scoring.js';
import './style.css';

const DEFAULT_TASKS = [
  { id: 't1', name: 'Daily Production Planning & BOM Check', defaultType: 'Daily Task', maxPoints: 20, allowedMins: 90 },
  { id: 't2', name: 'Job Costing & Material Sheet Update', defaultType: 'Daily Task', maxPoints: 20, allowedMins: 60 },
  { id: 't3', name: 'Vendor Follow-up & Dispatch Schedule', defaultType: 'Daily Task', maxPoints: 15, allowedMins: 45 },
  { id: 't4', name: 'Priority Task Assigned by BM Sir', defaultType: 'Assign by BM Sir', maxPoints: 25, allowedMins: 90 },
  { id: 't5', name: 'Priority Task Assigned by LM Sir', defaultType: 'LM Sir', maxPoints: 25, allowedMins: 90 },
  { id: 't6', name: 'MIS Report & Documentation', defaultType: 'Other', maxPoints: 15, allowedMins: 45 }
];

const categories = ['Daily Task', 'Assign by BM Sir', 'LM Sir', 'Other'];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const round = value => Number(value.toFixed(2));

async function api(path, method = 'GET', value) {
  const response = await fetch('/api/' + path, {
    method,
    ...(value && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`GMS login or records API is unavailable (HTTP ${response.status}). Check the deployment and database connection.`);
  }
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function Input({ label, ...props }) {
  return <label>{label}<input required {...props} /></label>;
}

function Select({ label, children, ...props }) {
  return <label>{label}<select required {...props}>{children}</select></label>;
}

function Form({ children, action, submit = 'Save', className = '', clear = false, canSubmit = true }) {
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (busy) return;
    setBusy(true);
    setError('');
    setSuccess(false);
    try {
      await action(Object.fromEntries(new FormData(form)));
      if (clear) form.reset();
      setSuccess(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={save} className={className}>
    <fieldset disabled={busy}>{children}<button disabled={!canSubmit}>{busy ? 'Saving…' : submit}</button></fieldset>
    {success && <p role="status">Saved.</p>}
    {error && <p role="alert" className="error">{error}</p>}
  </form>;
}

function Login({ user, setUser, logout }) {
  const [visible, setVisible] = useState(false);
  const minimum = user?.role === 'Employee' ? 8 : 12;
  const [reset, setReset] = useState(() => new URLSearchParams(location.search).get('admin-recovery') === '1');
  const [forgot, setForgot] = useState(false);
  const [requested, setRequested] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);
  if (forgot && !user) return <section className="login panel">
    <span className="brand-logo login-logo"><img src="/gms-logo-v2.webp" alt="GMS" /></span>
    <h1>Forgot password?</h1>
    {requested ? <p role="status">If this email matches an employee account, your request is now in the admin dashboard. Your admin can share a temporary password with you.</p> : <>
      <p>Enter your work email to ask your admin for a temporary password.</p>
      <Form submit="Request password reset" action={async ({ email }) => {
        await api('password-reset-request', 'POST', { email });
        setRequested(true);
      }}>
        <Input label="Work email" name="email" type="email" autoComplete="username" />
      </Form>
    </>}
    <button type="button" className="secondary" onClick={() => { setForgot(false); setRequested(false); }}>Back to sign in</button>
  </section>;
  if (reset && !user) return <section className="login panel">
    <h1>Reset admin password</h1>
    <p>Use the one-time recovery code from the GMS Vercel project owner.</p>
    <Form submit="Set new admin password" action={async ({ code, next, confirm }) => {
      if (next !== confirm) throw new Error('New passwords do not match.');
      await api('admin/password-reset', 'POST', { code: code.trim(), next });
      setReset(false);
      setResetComplete(true);
    }}>
      <Input label="Recovery code" name="code" type="password" maxLength={64} autoComplete="off" />
      <Input label="New password" name="next" type="password" minLength={12} maxLength={128} autoComplete="new-password" />
      <Input label="Confirm new password" name="confirm" type="password" minLength={12} maxLength={128} autoComplete="new-password" />
    </Form>
    <button type="button" className="secondary" onClick={() => setReset(false)}>Back to sign in</button>
  </section>;
  const googleMessage = {
    setup: 'Google sign-in is awaiting setup. You can still sign in with email and password.',
    retry: 'Google sign-in was interrupted. Please try again.',
    account: 'Use the Google account that matches your registered work email.',
    activate: 'Sign in with your temporary password once before using Google sign-in.'
  }[new URLSearchParams(location.search).get('google')];
  return <section className={'login panel' + (user ? '' : ' split-login')}>
    {!user && <aside className="login-brand-panel">
      <svg aria-hidden="true" focusable="false" viewBox="0 0 260 108" width="260" height="108"
        style={{ width: '100%', maxWidth: 260, height: 'auto', alignSelf: 'flex-start', marginBottom: 8 }}>
        <style>{`
          @media (prefers-reduced-motion: no-preference) {
            .login-checklist-tick { animation: login-checklist-complete 5s linear infinite both; }
          }
          @keyframes login-checklist-complete {
            0%, 8%, 92%, 100% { opacity: 0; }
            15%, 83% { opacity: 1; }
          }
        `}</style>
        <rect x="1" y="1" width="258" height="106" rx="16" fill="#fff" fillOpacity=".13" stroke="#fff" strokeOpacity=".4" />
        {[0, 1, 2].map(index => (
          <g key={index} transform={`translate(0 ${index * 27})`}>
            <rect x="17" y="16" width="226" height="22" rx="8" fill="#fff" fillOpacity=".16" />
            <rect x="26" y="20" width="14" height="14" rx="4" fill="none" stroke="#fff" strokeOpacity=".85" />
            <rect x="51" y="24" width={[106, 134, 84][index]} height="6" rx="3" fill="#fff" fillOpacity=".7" />
            <g className="login-checklist-tick" style={{ animationDelay: `${index * 0.6}s` }}>
              <rect x="26" y="20" width="14" height="14" rx="4" fill="#fff8ee" />
              <path d="m29 27 3 3 5-6" fill="none" stroke="#9b3900" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </g>
        ))}
      </svg>
      <strong>Employee Performance</strong>
      <p>Submit tasks, view reports and track your points.</p>
    </aside>}
    <div className="login-content">
    {!user && <span className="brand-logo" style={{ width: 94, height: 52, marginBottom: 8 }}><img src="/gms-logo-v2.webp" alt="GMS" /></span>}
    {typeof googleMessage === 'string' && !user && <p role="status" className="google-sign-in-message">{googleMessage}</p>}
    {resetComplete && <p role="status">Admin password updated. Sign in with the new password.</p>}
    {user && <h1>Change your password</h1>}
    {user && <p>Enter the temporary password for {user.email}, then choose a new password of at least {minimum} characters.</p>}
    <Form submit={user ? 'Set password' : 'Sign in'} action={async data => {
      if (user && data.next !== data.confirm) throw new Error('New passwords do not match.');
      setUser(await api(user ? 'password' : 'login', 'POST', user ? { current: data.current, next: data.next } : data));
    }}>
      {user ? <>
        <Input label="Temporary password" name="current" type={visible ? "text" : "password"} autoComplete="current-password" />
        <Input label="New password" name="next" type={visible ? "text" : "password"} minLength={minimum} maxLength={128} autoComplete="new-password" />
        <Input label="Confirm new password" name="confirm" type={visible ? "text" : "password"} minLength={minimum} maxLength={128} autoComplete="new-password" />
      </> : <>
        <Input label="Email ID" name="email" type="email" autoComplete="username" />
        <Input label="Password" name="password" type={visible ? "text" : "password"} autoComplete="current-password" />
      </>}
      <button type="button" className="secondary" aria-pressed={visible} onClick={() => setVisible(value => !value)}>
        {visible ? 'Hide password' : 'Show password'}
      </button>
    </Form>
    {!user && <button type="button" className="forgot-link" onClick={() => setForgot(true)}>Forgot password?</button>}

    {!user && <div className="google-sign-in">
      <span>Or</span>
      <a href="/api/google/start"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
        <path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.07 6.17v5.13h6.6c3.86-3.55 6.08-8.78 6.08-14.8Z" />
        <path fill="#34A853" d="M24 44c5.5 0 10.12-1.82 13.49-4.74l-6.6-5.13c-1.83 1.23-4.17 1.96-6.89 1.96-5.32 0-9.82-3.59-11.43-8.42H5.76v5.3A20 20 0 0 0 24 44Z" />
        <path fill="#FBBC05" d="M12.57 27.67a12 12 0 0 1 0-7.34v-5.3H5.76a20 20 0 0 0 0 17.94l6.81-5.3Z" />
        <path fill="#EA4335" d="M24 11.91c3 0 5.69 1.03 7.81 3.06l5.85-5.85C34.11 5.83 29.49 4 24 4A20 20 0 0 0 5.76 15.03l6.81 5.3c1.61-4.83 6.11-8.42 11.43-8.42Z" />
      </svg><span>Sign in with Google</span></a>
    </div>}
    {user && <button className="secondary" onClick={logout}>Sign out</button>}
    </div>
  </section>;
}

function EmployeeSelect({ people }) {
  return <Select label="Employee" name="userId" defaultValue="">
    <option value="" disabled>Select employee</option>
    {people.filter(person => !person.archivedOn).map(person => <option key={person.id} value={person.id}>{person.name} · {person.email}</option>)}
  </Select>;
}

function TaskForm({ people, person, task, refresh }) {
  const [category, setCategory] = useState(task?.taskType ?? 'Daily Task');
  const [frequency, setFrequency] = useState(task?.repeatDaily || task?.repeatSource != null
    ? taskFrequency(task) : task ? 'Once' : 'Daily');
  const daily = category === 'Daily Task' || frequency !== 'Once';
  const locked = !!task && !!taskFrequency(task) && !!task.updatedAt;
  return <Form className="grid-form" clear={!task} submit={task ? 'Save assignment' : 'Assign task'} action={async data => {
    await api(task ? 'tasks/' + task.id : 'tasks', task ? 'PATCH' : 'POST', {
      ...data, revision: task?.revision, userId: Number(data.userId), maxPoints: Number(data.maxPoints),
      allowedMins: Number(data.allowedMins), received: Number(data.received),
      ...(data.awardedMarks !== undefined && { awardedMarks: data.awardedMarks === '' ? null : Number(data.awardedMarks) }),
      ...(task?.repeatSource == null && { frequency })
    });
    if (!task) { setCategory('Daily Task'); setFrequency('Daily'); }
    refresh();
  }}>
    {!task && (person
      ? <input type="hidden" name="userId" value={person.id} />
      : <EmployeeSelect people={people} />)}
    {!task && <Select label="Task template (optional)" defaultValue="" required={false} onChange={event => {
      const template = DEFAULT_TASKS.find(item => item.id === event.target.value);
      if (!template) return;
      const fields = event.currentTarget.form.elements;
      fields.taskName.value = template.name;
      setCategory(template.defaultType);
      setFrequency(template.defaultType === 'Daily Task' ? 'Daily' : 'Once');
      fields.maxPoints.value = template.maxPoints;
      if (fields.allowedMins) fields.allowedMins.value = template.allowedMins;
    }}>
      <option value="">Enter a custom task</option>
      {DEFAULT_TASKS.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}
    </Select>}
    <Input label="Task date" name="taskDate" type="date" defaultValue={task?.taskDate || today()} readOnly={locked || !!task?.repeatDaily || task?.repeatSource != null} />
    <Input label="Task name" name="taskName" defaultValue={task?.taskName} maxLength={200} />
    {locked ? <input type="hidden" name="taskType" value={category} /> :
      <Select label="Category" name="taskType" value={category} onChange={event => setCategory(event.target.value)}>
        {categories.map(item => <option key={item}>{item}</option>)}
      </Select>}
    {task?.repeatSource == null && <Select label="Task frequency" value={frequency}
      onChange={event => setFrequency(event.target.value)}>
      {[...calendarPeriods, 'Once'].map(item => <option key={item}>{item}</option>)}
    </Select>}
    <Input label="Maximum marks" name="maxPoints" type="number" min="0" step="any" defaultValue={task?.maxPoints ?? 20} />
    {task && <Input label="Marks awarded by Admin" name="awardedMarks" type="number" min="0"
      step="any" required={false} defaultValue={task?.awardedMarks ?? ''} />}
    {daily ? <>
      <input type="hidden" name="received" value={task?.received ?? 0} />
      <input type="hidden" name="allowedMins" value={task?.allowedMins ?? 60} />
    </> : <>
      <Input label="Received quantity" name="received" type="number" min="0" step="any" defaultValue={task?.received ?? 0} />
      <Input label="Allowed minutes" name="allowedMins" type="number" min="1" step="any" defaultValue={task?.allowedMins ?? 60} />
    </>}
  </Form>;
}

function AuditForm({ people, refresh }) {
  return <Form className="grid-form" clear submit="Record deduction" action={async data => {
    await api('audits', 'POST', { ...data, userId: Number(data.userId), penaltyPoints: Number(data.penaltyPoints) });
    refresh();
  }}>
    <EmployeeSelect people={people} />
    <Input label="Mistake date" name="auditDate" type="date" defaultValue={today()} />
    <Input label="Deduction points" name="penaltyPoints" type="number" min="0.01" step="any" />
    <Input label="Mistake description" name="description" maxLength={2000} />
  </Form>;
}

function PeopleForms({ people, accounts, refresh }) {
  const [newRole, setNewRole] = useState('Employee');
  const [notice, setNotice] = useState('');
  return <>
    <h3>Login accounts</h3>
    <div className="table-wrap"><table>
      <thead><tr><th>Name</th><th>Login email</th><th>Role</th><th>Password status</th><th>Action</th></tr></thead>
      <tbody>{accounts.map(account => <tr key={account.id}>
        <td>{account.name}</td><td>{account.email}</td><td>{account.role}</td>
        <td>{account.resetRequested ? <strong className="reset-requested">Password reset requested</strong> : account.archivedOn ? 'Archived' : account.temporary ? 'Temporary · Change on next sign-in' : 'Password set'}</td>
        <td>{account.role === 'Employee' && !account.archivedOn && <Form submit="Archive login" action={async () => {
          if (!window.confirm('Archive ' + account.email + '? Access will end. Previous task records will be kept.')) return;
          await api('employees/' + account.id + '/archive', 'PATCH', {});
          setNotice('Login archived. You can now create a new account with ' + account.email);
          refresh();
        }} />}</td>
      </tr>)}</tbody>
    </table></div>
    <h3>Create a login</h3>
    <p className="muted">Employee temporary passwords need at least 8 characters. Admin temporary passwords need at least 12. Share the temporary password privately with the employee.</p>
    <Form className="grid-form" clear submit="Create account" action={async data => { setNotice(''); await api('accounts', 'POST', data); setNotice('Login created for ' + data.email.trim()); refresh(); }}>
      <Input label="Full name" name="name" maxLength={200} />
      <Select label="Role" name="role" value={newRole} onChange={event => setNewRole(event.target.value)}><option>Employee</option><option>Admin</option></Select>
      <Input label="Email ID" name="email" type="email" />
      <Input label="Temporary password" name="password" type="password" minLength={newRole === 'Employee' ? 8 : 12} maxLength={128} autoComplete="new-password" />
    </Form>
    {!!people.length && <>
      <h3>Reset employee password</h3>
      <Form className="grid-form" clear submit="Reset password" action={async ({ userId, password }) => {
        setNotice('');
        await api('employees/' + userId + '/password', 'PATCH', { password });
        setNotice('Temporary password set for ' + people.find(person => String(person.id) === userId)?.email);
        refresh();
      }}>
        <EmployeeSelect people={people} />
        <Input label="New temporary password" name="password" type="password" minLength={8} maxLength={128} autoComplete="new-password" />
      </Form>
    </>}
    {notice && <p role="status">{notice}</p>}
  </>;
}

function ProgressForm({ task, refresh }) {
  const daily = !!taskFrequency(task);
  const [punchStatus, setPunchStatus] = useState('Completed');
  return <Form className="grid-form" submit={daily ? 'Submit and lock punch' : 'Save progress'} action={async data => {
    await api('tasks/' + task.id + '/progress', 'PATCH', {
      ...data, revision: task.revision, done: Number(data.done), actualMins: Number(data.actualMins),
      ...(data.received !== undefined && { received: Number(data.received) })
    });
    refresh();
  }}>
    {daily && <Select label="Status" name="punchStatus" value={punchStatus}
      onChange={event => setPunchStatus(event.target.value)}>
      {['Completed', 'Pending', 'On hold', 'Carried forward'].map(item => <option key={item}>{item}</option>)}
    </Select>}
    {daily && punchStatus === 'Carried forward' && <Input label="Carry forward to" name="carryDate" type="date" />}
    {!!taskFrequency(task) && <Input label="Received quantity for this date" name="received"
      type="number" min="0" step="any" defaultValue={task.received} />}
    <Input label="Done quantity" name="done" type="number" min="0" max={!!taskFrequency(task) ? undefined : task.received} step="any" defaultValue={task.done} />
    {!daily && <>
      <Input label="Actual minutes" name="actualMins" type="number" min="0" step="any" defaultValue={task.actualMins} />
      <Input label="Completion date (optional)" name="completionDate" type="date" required={false} min={task.taskDate} defaultValue={task.completionDate} />
    </>}
    <Input label={daily ? "From (IST)" : "Work start (optional)"} name="shiftStart" type="time" required={daily && punchStatus === 'Completed'} defaultValue={task.shiftStart} />
    <Input label={daily ? "To (IST)" : "Work end (optional)"} name="shiftEnd" type="time" required={daily && punchStatus === 'Completed'} defaultValue={task.shiftEnd} />
    <Input label={daily && punchStatus !== 'Completed' ? "Reason / remarks" : "Remarks"} name="remarks" required={daily && punchStatus !== 'Completed'} maxLength={2000} defaultValue={task.remarks} />
  </Form>;
}

const officeClock = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true
});
const officeCalendar = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
});

function OfficeClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <div className="office-clock">
    <time dateTime={now.toISOString()}><strong>{officeClock.format(now)} IST</strong></time>
    <span>{officeCalendar.format(now)}</span>
  </div>;
}

function TaskNotifications({ userId, tasks, onOpen }) {
  const readKey = 'employee-performance:task-notifications:' + userId;
  const [read, setRead] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(readKey) || '[]')); }
    catch { return new Set(); }
  });
  const [alerts, setAlerts] = useState(() => typeof Notification === 'undefined' ? 'unavailable' : Notification.permission);
  const [message, setMessage] = useState('');
  const known = React.useRef(null);
  const unread = tasks.filter(task => !read.has(task.id));

  useEffect(() => {
    const previous = known.current;
    known.current = new Set(tasks.map(task => task.id));
    if (!previous || alerts !== 'granted') return;
    const added = tasks.filter(task => !previous.has(task.id) && !read.has(task.id));
    if (added.length) {
      try {
        new Notification('Employee Performance', {
          body: added.length === 1 ? 'A new task has been assigned.' : added.length + ' new tasks assigned.',
          tag: 'employee-performance-assignment'
        });
      } catch {
        setMessage('Browser alerts are unavailable. New assignments still appear here.');
      }
    }
  }, [tasks, alerts, read]);

  function markRead(ids) {
    const next = new Set([...read, ...ids]);
    setRead(next);
    try { localStorage.setItem(readKey, JSON.stringify([...next].slice(-1000))); } catch {}
  }

  async function enableAlerts() {
    try {
      const result = await Notification.requestPermission();
      setAlerts(result);
      if (result === 'denied') setMessage('Allow notifications in your browser settings to receive alerts.');
    } catch {
      setMessage('Browser alerts are unavailable. New assignments still appear here.');
    }
  }

  return <details className="task-notifications" onKeyDown={event => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return;
    event.currentTarget.open = false;
    event.currentTarget.querySelector('summary')?.focus();
  }}>
    <summary className="notification-bell" aria-label={unread.length + ' unread task notifications'} title="Task notifications">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8a6 6 0 0 0-12 0c0 6-2 7-2 8h16c0-1-2-2-2-8M10 20a2 2 0 0 0 4 0" />
      </svg>
      {unread.length > 0 && <span className="notification-badge" aria-hidden="true">{unread.length > 99 ? '99+' : unread.length}</span>}
    </summary>
    <div className="notification-dropdown">
      <div className="notification-heading">
        <h2>Notifications</h2>
        {unread.length > 0 && <button type="button" className="notification-read" onClick={() => markRead(unread.map(task => task.id))}>Mark all as read</button>}
      </div>
      {tasks.length ? <ol className="notification-list">{tasks.map((task, index) => {
        const isNew = !read.has(task.id);
        return <li key={task.id}>
          <button type="button" className={'notification-row' + (isNew ? ' notification-new' : '')} onClick={event => {
            event.currentTarget.closest('details').open = false;
            markRead([task.id]);
            onOpen(task.id);
          }}>
            <span className="notification-number" aria-hidden="true">{index + 1}</span>
            <span className="notification-task">
              <strong>{task.taskName}</strong>
              <small>{isNew ? 'New assignment' : 'Assigned task'}</small>
            </span>
            {isNew && <span className="notification-dot" aria-hidden="true" />}
          </button>
        </li>;
      })}</ol> : <p className="notification-empty">No active assignments.</p>}
      <div className="notification-footer">
        {alerts === 'default' && <button type="button" className="notification-read" onClick={enableAlerts}>Enable browser alerts</button>}
        {alerts === 'granted' && <small>Browser alerts on while the app is open</small>}
        {alerts === 'denied' && <small>Browser alerts blocked in browser settings</small>}
        {message && <small role="status">{message}</small>}
      </div>
    </div>
  </details>;
}

function FillTask({ tasks, refresh, selected, onSelect = () => {}, late = false }) {
  const [submittedIds, setSubmittedIds] = useState([]);
  const [punchStatus, setPunchStatus] = useState('Completed');
  const available = tasks.filter(item => !item.updatedAt && !submittedIds.includes(item.id) && (late ? item.canLatePunch : canPunchOn(item, today())));
  const index = Math.max(0, available.findIndex(item => item.id === selected));
  const task = available[index];
  useEffect(() => { setPunchStatus('Completed'); }, [task?.id]);
  const [feedback, setFeedback] = useState('');
  return <section className="panel task-entry">
    <div className="section-heading"><h2>{late ? 'Late punch' : 'Tasks to submit'}</h2><span className="count-label">{available.length} available</span></div>
    {feedback && <p role="status" className="submission-feedback">{feedback}</p>}
    {task && <>
      <label>
        Select an assigned task
        <select value={task.id} onChange={event => onSelect(available.find(item => String(item.id) === event.target.value)?.id)}>
          {available.map(item => <option key={item.id} value={item.id}>
            {item.taskName} · {officeCalendar.format(new Date(item.taskDate + 'T00:00:00Z'))}
          </option>)}
        </select>
      </label>
      <p className="muted">Finished the task? Choose Done and submit it below.</p>
    </>}
    {task ? <Form key={task.id} className="task-entry-form" submit={late ? "Submit late punch" : available.length > 1 ? "Submit and go to next task" : "Submit task"} canSubmit={!!task} action={async data => {
      await api('tasks/' + task.id + '/progress?view=mine', 'PATCH', { ...data, revision: task.revision });
      setFeedback(task.taskName + ' submitted. View it in My reports.');
      setSubmittedIds(ids => [...ids, task.id]);
      onSelect(available[index + 1]?.id ?? available[index - 1]?.id ?? null);
      setPunchStatus('Completed');
      refresh();
    }}>
      <div className="task-entry-heading">
        <h3>{task.taskName}</h3>
        <span>Assigned for <time dateTime={task.taskDate}>{officeCalendar.format(new Date(task.taskDate + 'T00:00:00Z'))}</time></span>
      </div>
      <fieldset className="task-status-options">
        <legend>Task status</legend>
        <div>
          {[
            ['Completed', 'Done', 'done'],
            ['Pending', 'Pending', 'pending'],
            ['On hold', 'On hold', 'hold'],
            ['Carried forward', 'Carry forward', 'forward']
          ].map(([value, name, tone]) => <label className={'task-status-option task-tone-' + tone} key={value}>
            <input type="radio" name="punchStatus" value={value} checked={punchStatus === value}
              onChange={() => setPunchStatus(value)} />
            <span>{name}</span>
          </label>)}
        </div>
      </fieldset>
      {punchStatus === 'Carried forward' && <div className="carry-date-field"><Input label="Carry forward to" name="carryDate" type="date" /></div>}
      <label>
        {late ? 'Reason for late punch' : punchStatus === 'Completed' ? 'Remarks (optional)' : 'Reason or remarks'}
        <textarea name="remarks" rows={3} maxLength={2000} required={late || punchStatus !== 'Completed'}
          placeholder={late ? 'Explain why the punch was missed' : punchStatus === 'Completed' ? 'Add a note about the completed work' : 'Tell us why the task is still open'} />
      </label>
      <details className="task-timing">
        <summary>Work dates &amp; time <small>Time is optional</small></summary>
        <div className="timing-fields">
      <Input label="From date (IST)" name="workStartDate" type="date" min={task?.taskDate} max={today()} defaultValue={late ? task.taskDate : today()} />
      <Input label="From time (IST, optional)" name="shiftStart" type="time" required={false} />
      <Input label="Till date (IST)" name="completionDate" type="date" min={task?.taskDate} max={today()} defaultValue={late ? task.taskDate : today()} />
      <div>
        <Input label="Till time (IST, optional)" name="shiftEnd" type="time" required={false} />
        <button type="button" className="secondary" onClick={event => {
          const { completionDate, shiftEnd } = event.currentTarget.form.elements;
          const now = new Date();
          completionDate.value = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
          }).format(now);
          shiftEnd.value = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
          }).format(now);
        }}>Use current IST time</button>
      </div>
        </div>
      </details>
    </Form> : !available.length && <p>No assigned tasks are waiting to be submitted.</p>}
  </section>;
}

function status(task) {
  if (task.schedulecompleted && !task.updatedAt && !task.missed) return 'Permanently completed';
  if (task.missed) return task.remarks ? 'Missed · Reason submitted' : 'Missed · Reason required';
  if (task.punchStatus === 'Completed') return 'Done';
  if (task.punchStatus || taskFrequency(task)) return task.updatedAt ? (task.punchStatus || 'Punch locked') : 'Pending punch';
  if (!task.updatedAt) return 'Pending update';
  if (!task.received) return 'Excluded';
  return task.done >= task.received ? 'Completed' : 'In progress';
}

function isCompleted(task) {
  return !!task.updatedAt && ['Done', 'Completed'].includes(status(task));
}
function completionPercent(completed, assigned) {
  return assigned ? round(completed / assigned * 100) : null;
}
function summary(tasks, audits) {
  let max = 0;
  let earned = 0;
  let updated = 0;
  let completed = 0;
  let total = 0;
  for (const task of tasks) {
    if (!task.carryDate || task.awardedMarks != null) total += task.maxPoints;
    if (task.updatedAt) updated++;
    if (isCompleted(task)) completed++;
    const score = calculateEntryScore(task);
    if (score.marked) max += task.maxPoints;
    earned += score.netPoints;
  }
  const deduction = round(audits.reduce((sum, audit) => sum + audit.penaltyPoints, 0));
  const net = round(Math.max(0, earned - deduction));
  return { max: round(max), total: round(total), net, deduction, updated, completed, percent: completionPercent(completed, tasks.length) };
}
const pct = value => value === null ? '—' : value + '%';

function PerformanceGauge({ percent, label }) {
  const value = Math.min(100, Math.max(0, percent ?? 0));
  return <div className="performance-gauge" role="img"
    aria-label={label + ': ' + (percent === null ? 'No marked tasks' : pct(percent))}>
    <div className="gauge-arc" aria-hidden="true" style={{ '--gauge-fill': value * 1.8 + 'deg' }} />
    <strong aria-hidden="true">{pct(percent)}</strong>
  </div>;
}

function ScoreCheck({ data, from, to }) {
  const names = new Map(data.people.map(person => [person.id, person.name]));
  const unscored = data.tasks.filter(task => task.updatedAt && task.awardedMarks == null);
  const missing = unscored.filter(task => ['Done', 'Completed'].includes(status(task)));
  return <details className="panel">
    <summary><strong>Score Check</strong> · {missing.length} completed without marks · {unscored.length - missing.length} incomplete without marks</summary>
    {unscored.length > 0 && <div className="table-wrap"><table>
      <thead><tr><th>Employee</th><th>Date</th><th>Task</th><th>Check</th></tr></thead>
      <tbody>{unscored.map(task => <tr key={task.id}>
        <td><a href={'?' + new URLSearchParams({ employee: task.userId, from, to })}>{names.get(task.userId)}</a></td>
        <td>{task.taskDate}</td><td>{task.taskName}</td>
        <td>{['Done', 'Completed'].includes(status(task)) ? 'Missing marks · Check Detailed Report' : status(task)}</td>
      </tr>)}</tbody>
    </table></div>}
  </details>;
}

function SubmissionChart({ tasks }) {
  if (!tasks.length) return null;
  const completed = tasks.filter(isCompleted).length;
  const submitted = tasks.filter(task => task.updatedAt).length;
  const groups = [
    { name: 'Completed', count: completed, tone: 'done' },
    { name: 'Other submitted', count: submitted - completed, tone: 'pending' },
    { name: 'Not submitted', count: tasks.length - submitted, tone: 'open' }
  ];
  return <figure className="points-chart submission-chart">
    <figcaption>Task status</figcaption>
    <ul>{groups.map(({ name, count, tone }) => <li key={name} className={'status-' + tone}>
      <span>{name}</span><meter aria-label={name} min={0} max={tasks.length} value={count} /><strong>{count}</strong>
    </li>)}</ul>
  </figure>;
}

function TodayOverview({ data, available, onReports }) {
  const date = today();
  const tasks = data.tasks.filter(task => task.taskDate === date);
  const audits = data.audits.filter(audit => audit.auditDate === date);
  const { net, total, deduction, updated } = summary(tasks, audits);
  return <section className="panel today-overview">
    <div className="section-heading">
      <h2>Today at a glance</h2>
      <button type="button" className="secondary" onClick={onReports}>View my reports</button>
    </div>
    <dl className="metrics">
      <div><dt>Tasks ready to submit</dt><dd>{available}</dd></div>
      <div><dt>Today's submissions</dt><dd>{updated} / {tasks.length}</dd></div>
      <div><dt>Today's points</dt><dd>{net} / {total}</dd></div>
      <div><dt>Today's deductions</dt><dd>{deduction}</dd></div>
    </dl>
    {tasks.length > 0 ? <SubmissionChart tasks={tasks} /> : <p className="muted">No tasks scheduled for today.</p>}
  </section>;
}

function Reports({ data, from, to }) {
  if (!data.people.length) return <p>Create an employee account to begin.</p>;
  const grouped = new Map(data.people.map(person => [person.id, { person, tasks: [], audits: [] }]));
  for (const task of data.tasks) grouped.get(task.userId)?.tasks.push(task);
  for (const audit of data.audits) grouped.get(audit.userId)?.audits.push(audit);
  const rows = [...grouped.values()].map(({ person, tasks, audits }) => ({
    ...person, count: tasks.length,
    latePunches: tasks.filter(task => task.latePunchOn).length,
    awaitingMarks: tasks.filter(task => task.updatedAt && task.awardedMarks == null).length,
    ...summary(tasks, audits)
  }));

  const rankedRows = [...rows].sort((a, b) =>
    (b.percent ?? -1) - (a.percent ?? -1) || a.name.localeCompare(b.name));

  const submitted = rows.reduce((total, row) => total + row.updated, 0);
  const completed = rows.reduce((total, row) => total + row.completed, 0);
  const scored = rows.filter(row => row.count > 0);

  return <div className="dashboard-report">
    <dl className="dashboard-kpis">
      <div><dt>Team task completion</dt><dd>{pct(completionPercent(completed, data.tasks.length))}</dd>
        <small>{completed} / {data.tasks.length} tasks completed</small></div>
      <div><dt>Tasks submitted</dt><dd>{submitted}</dd>
        <small>Of {data.tasks.length} assigned in this period</small></div>
      <div><dt>Employees with assigned tasks</dt><dd>{scored.length}</dd>
        <small>Of {rows.length} employees</small></div>
    </dl>
    <SubmissionChart tasks={data.tasks} />
    <figure className="points-chart">
      <figcaption>Employee performance</figcaption>
      <p className="muted">Highest to lowest by task completion percentage</p>
      <ul>
        {rankedRows.map(row => <li key={row.id}>
          <span>
            <a href={'?' + new URLSearchParams({ employee: row.id, from, to })}>{row.name}</a>
            <small>{row.completed} / {row.count} completed{row.awaitingMarks > 0 && ` · ${row.awaitingMarks} awaiting marks`}</small>
            {row.deduction > 0 && <small>{row.deduction} pts deducted</small>}
          </span>
          <div className="points-track percentage-track" aria-hidden="true">
            <div className="points-earned" style={{ width: Math.min(100, row.percent ?? 0) + '%' }} />
          </div>
          <span>{row.net} / {row.max} pts</span>
          <PerformanceGauge percent={row.percent} label={row.name + ' performance'} />
        </li>)}
      </ul>
    </figure>
    <section className="panel dashboard-details">
      <h2>Employee breakdown</h2>
      <div className="table-wrap"><table>
      <thead><tr><th>Employee</th><th>Completed / Assigned</th><th>Late punches</th><th>Net / Max</th><th>Audit deduction</th><th>Completion</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td><a href={'?' + new URLSearchParams({ employee: row.id, from, to })} target="_blank" rel="noopener">{row.name} ↗</a><small>{row.email}</small></td>
        <td>{row.completed} / {row.count}</td><td>{row.latePunches}</td><td>{row.net} / {row.max}</td><td>{row.deduction}</td>
        <td className="performance"><PerformanceGauge percent={row.percent} label={row.name + ' performance'} /></td>
      </tr>)}</tbody>
      </table></div>
    </section>
  </div>;
}

function exportCsv(tasks, people) {
  const names = new Map(people.map(person => [person.id, person.email]));
  const rows = [['Email', 'Task date', 'Completion date', 'Category', 'Task', 'Received', 'Done',
    'Max points', 'Allowed minutes', 'Actual minutes', 'Work start', 'Work end', 'Base points', 'Time penalty', 'Net points', 'Awarded marks', 'Status', 'Remarks']];
  for (const task of tasks) {
    const score = calculateEntryScore(task);
    rows.push([names.get(task.userId), task.taskDate, task.completionDate, task.taskType, task.taskName,
      task.received, task.done, task.maxPoints, task.allowedMins, task.actualMins, task.shiftStart, task.shiftEnd, score.baseEarned,
      score.timePenalty, score.marked ? score.netPoints : '', task.awardedMarks, status(task), task.remarks]);
  }
  const csv = rows.map(row => row.map(value => {
    const plain = String(value ?? '');
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(plain) ? "'" + plain : plain;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: 'gms-master-sheet.csv' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AssignmentCompletion({ task, refresh }) {
  if (task.schedulecompleted) return <p>Assignment permanently completed</p>;
  return <Form submit="Permanently complete" action={async () => {
    if (!window.confirm('Permanently complete this assignment? Future repeats will stop and existing records will be kept.')) return;
    await api('tasks/' + task.id + '/complete-assignment', 'PATCH', {});
    refresh();
  }} />;
}

function DeleteTask({ task, refresh }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function remove() {
    const message = task.repeatDaily
      ? 'Delete this assignment and stop future repeats? Previous daily entries will be kept.'
      : 'Delete this task and remove its marks from reports?';
    if (!window.confirm(message)) return;
    setPending(true);
    setError('');
    try {
      await api('tasks/' + task.id, 'DELETE', { revision: task.revision });
      refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }
  return <>
    <button type="button" className="secondary" disabled={pending} onClick={remove}>
      {pending ? 'Deleting…' : 'Delete task'}
    </button>
    {error && <p role="alert">{error}</p>}
  </>;
}

function timeTaken(task) {
  if (!task.updatedAt || (!task.shiftStart && !task.shiftEnd && !task.actualMins)) return '—';
  let minutes = task.actualMins;
  if (!task.workStartDate && task.shiftStart && task.shiftEnd) {
    const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    minutes = toMinutes(task.shiftEnd) - toMinutes(task.shiftStart);
  } else if (!minutes) {
    return '—';
  }
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining ? `${hours} hr ${remaining} min` : `${hours} hr`;
}

function displayedFrequency(task) {
  return (task.repeatDaily || task.repeatSource != null) ? taskFrequency(task) || 'Once' : 'Once';
}

function TaskList({ data, admin, refresh }) {
  const [openTask, setOpenTask] = useState(null);
  const names = new Map(data.people.map(person => [person.id, person.name]));
  return <section className="panel">
    <div className="section-heading"><h2>{admin ? 'Master sheet' : 'My assigned tasks'}</h2>
      {!!data.tasks.length && <button className="secondary" onClick={() => exportCsv(data.tasks, data.people)}>Export CSV</button>}
    </div>
    {!data.tasks.length ? <p>No tasks in this period.</p> : <div className="table-wrap">
      <table className="task-tracker">
        <thead><tr>
          <th>Date</th><th>No.</th><th>Team member</th><th>Task / responsibility</th>
          <th>Week</th><th>Category</th><th>Frequency</th><th>Assigned by</th><th>Status</th>
          <th>Earned / Max marks</th><th>From–To (IST)</th><th>Time taken</th><th>Comments / notes</th>
        </tr></thead>
        <tbody>{data.tasks.map((task, index) => {
          const score = calculateEntryScore(task);
          const daily = !!taskFrequency(task);
          const expanded = openTask === task.id;
          const thursday = new Date(startOf('Weekly', task.taskDate) + 'T00:00:00Z');
          thursday.setUTCDate(thursday.getUTCDate() + 3);
          const week = Math.ceil(((thursday - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
          const state = status(task);
          return <Fragment key={task.id}>
            <tr className="tracker-row">
              <td>{task.taskDate}</td><td>{index + 1}</td><td>{names.get(task.userId) || '—'}</td>
              <td><button type="button" className="tracker-task" aria-expanded={expanded}
                onClick={() => setOpenTask(expanded ? null : task.id)}>{task.taskName}</button></td>
              <td>{week}</td><td>{task.taskType}</td>
              <td>{displayedFrequency(task)}</td>
              <td>{task.assignedBy || '—'}</td>
              <td className={state === 'Done' || state === 'Completed' ? 'tracker-done' : ''}>{state}{task.latePunchOn && <small>Late punch · {task.latePunchOn} IST</small>}</td>
              <td>{score.marked ? score.netPoints : 'Awaiting marks'} / {task.maxPoints}</td>
              <td>{task.shiftStart && task.shiftEnd ? <>
                {task.workStartDate && task.workStartDate !== task.completionDate && <>{task.workStartDate} </>}
                {task.shiftStart}–{task.workStartDate && task.workStartDate !== task.completionDate && <>{task.completionDate} </>}{task.shiftEnd}
              </> : '—'}</td>
              <td>{timeTaken(task)}</td>
              <td>{task.remarks || '—'}</td>
            </tr>
            {expanded && <tr><td colSpan={13}><div className="task-content">
          {daily
            ? <p>{task.updatedAt ? `Received ${task.received} · Completed ${task.done} · ${task.shiftStart || '—'}–${task.shiftEnd || '—'} IST · Time taken ${timeTaken(task)}` : `${task.maxPoints} maximum marks`}</p>
            : <p>Received {task.received} · Done {task.done} · Actual {task.actualMins} min · Allowed {task.allowedMins} min · Max {task.maxPoints} pts</p>}
          {score.marked && <ol>{score.steps.map(step => <li key={step}>{step.replace(/^\d+\. /, '')}</li>)}</ol>}
          {(task.updatedAt || task.missed) && task.remarks && <p><strong>Remarks:</strong> {task.remarks}</p>}
          {!admin && task.canLatePunch && <FillTask tasks={[task]} refresh={refresh} late />}
          {!admin && task.missed && !task.canLatePunch && <Form key={task.revision} submit="Save reason" action={async ({ reason }) => {
            await api('tasks/' + task.id + '/missed-reason', 'PATCH', { reason, revision: task.revision });
            refresh();
          }}>
            <Input name="reason" label="Reason for missing this task" maxLength={2000} defaultValue={task.remarks} />
          </Form>}
          {task.carryDate && <p>Carried forward to {task.carryDate}</p>}
          {daily && task.updatedAt && <p>Submitted · Locked</p>}
          {admin && !daily && !task.punchStatus && <>
            <h3>Update progress</h3>
            <ProgressForm key={'progress-' + task.revision} task={task} refresh={refresh} />
          </>}
          {admin && <>
            <h3>Edit assignment and marks</h3>
            <TaskForm key={'edit-' + task.revision} task={task} refresh={refresh} />
            <AssignmentCompletion task={task} refresh={refresh} />
            <DeleteTask task={task} refresh={refresh} />
          </>}
            </div></td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
    </div>}
  </section>;
}

function AssignmentSchedules({ data, refresh }) {
  const names = new Map(data.people.map(person => [person.id, person.name]));
  return <section className="panel">
    <h2>Recurring assignments</h2>
    {data.schedules?.length ? <div className="table-wrap"><table>
      <thead><tr><th>Employee</th><th>Task</th><th>Frequency</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{data.schedules.map(task => <tr key={task.id}>
        <td>{names.get(task.userId)}</td>
        <td>{task.taskName}</td>
        <td>{displayedFrequency(task)}</td>
        <td>{task.paused ? 'Disabled' : 'Active'}</td>
        <td><Form submit={task.paused ? 'Activate' : 'Disable'} action={async () => {
          await api('tasks/' + task.id + '/assignment-activity', 'PATCH', { active: !!task.paused });
          refresh();
        }} /><DeleteTask task={task} refresh={refresh} /></td>
      </tr>)}</tbody>
    </table></div> : <p>No recurring assignments found.</p>}
  </section>;
}

function EmployeeTaskBreakdown({ data, refresh }) {
  const [expanded, setExpanded] = useState(null);
  const [frequency, setFrequency] = useState('All');
  const frequencies = [...calendarPeriods, 'Once'];
  const currentDate = today();
  const holiday = data.holidays?.some(item => item.holidayDate === currentDate);
  const byEmployee = new Map(data.people.map(person => [person.id, { tasks: [], audits: [] }]));
  for (const task of data.tasks) byEmployee.get(task.userId)?.tasks.push(task);
  for (const audit of data.audits) byEmployee.get(audit.userId)?.audits.push(audit);

  return <section className="panel">
    <h2>Employee tasks and marks</h2>
    <p className="muted">Select an employee to see task details for the period above.</p>
    {data.people.map(person => {
      const entries = byEmployee.get(person.id);
      const scores = summary(entries.tasks, entries.audits);
      const open = expanded === person.id;
      const counts = new Map(frequencies.map(item => [item, 0]));
      for (const task of entries.tasks) {
        const key = displayedFrequency(task);
        if (counts.has(key)) counts.set(key, counts.get(key) + 1);
      }
      const openToday = entries.tasks.filter(task =>
        !task.updatedAt && !task.schedulecompleted && canPunchOn(task, currentDate) &&
        !(holiday && taskFrequency(task) === 'Daily'));
      const listedTasks = entries.tasks.filter(task =>
        frequency === 'All' || displayedFrequency(task) === frequency);
      return <details className="task" key={person.id} open={open}>
        <summary onClick={event => {
          event.preventDefault();
          setExpanded(open ? null : person.id);
          setFrequency('All');
        }}>
          <div>
            <strong>{person.name}</strong>
            <small>{frequencies.map(item => item + ' ' + counts.get(item)).join(' · ')}</small>
          </div>
          <span>{entries.tasks.length} tasks · {openToday.length} open today · {scores.net} / {scores.total} pts</span>
        </summary>
        {open && <>
          {openToday.length > 0 && <p><strong>Open today:</strong> {openToday.map(task => task.taskName).join(', ')}</p>}
          <div className="toolbar">
            <Select label="Task frequency" value={frequency} onChange={event => setFrequency(event.target.value)}>
              <option value="All">All frequencies</option>
              {frequencies.map(item => <option key={item}>{item}</option>)}
            </Select>
          </div>
          <TaskList data={{ people: [person], tasks: listedTasks }} admin refresh={refresh} />
        </>}
      </details>;
    })}
    {!data.people.length && <p>No employees yet.</p>}
  </section>;
}

function DailyTaskHistory({ data, admin, refresh }) {
  const days = new Map();
  function day(date) {
    if (!days.has(date)) days.set(date, { tasks: [], audits: [], excluded: [] });
    return days.get(date);
  }
  for (const task of data.tasks) day(task.taskDate).tasks.push(task);
  for (const task of data.leaveTasks ?? []) day(task.taskDate).excluded.push(task);
  for (const audit of data.audits) day(audit.auditDate).audits.push(audit);
  const rows = [...days].sort(([a], [b]) => b.localeCompare(a)).map(([date, entries]) =>
    ({ date, entries, ...summary(entries.tasks, entries.audits) }));
  const names = new Map(data.people.map(person => [person.id, person.name]));
  if (!rows.length) return <p>No tasks or deductions in this period.</p>;
  return <section className="panel">
    <h2>Tasks and marks by date</h2>
    <p className="muted">{admin ? "Open a date to see task details and late punches." : "Open a past date and select an unsubmitted task to enter a late punch."}</p>
    <figure className="points-chart">
      <figcaption>Earned / total marks</figcaption>
      <ul>{[...rows].reverse().map(row => <li key={row.date}>
        <span>{row.date}</span>
        <meter min="0" max={row.total || 1} value={row.net} aria-label={row.date + ' earned marks'} />
        <span>{row.net} / {row.total} pts</span>
      </li>)}</ul>
    </figure>
    {rows.map(({ date, entries, net, total, updated, completed }) => <details className="task" key={date}>
      <summary>{date} · {completed} / {entries.tasks.length} completed · {updated} submitted · {entries.tasks.length - updated} not submitted{entries.excluded.length > 0 && ` · ${entries.excluded.length} on leave`} · {net} / {total} pts</summary>
      {entries.tasks.length > 0 && <TaskList data={{ ...data, tasks: entries.tasks }} admin={admin} refresh={refresh} />}
      {entries.excluded.length > 0 && <ul>{entries.excluded.map(task => <li key={task.id}>
        {admin && `${names.get(task.userId) ?? 'Employee'} · `}{task.taskName} · {task.updatedAt ? status(task) : 'Not submitted'} · Leave (excluded)
        {task.remarks && ` · ${task.remarks}`}
      </li>)}</ul>}
      {entries.audits.length > 0 && <ul>{entries.audits.map(audit =>
        <li key={audit.id}>{audit.description} · −{audit.penaltyPoints} pts</li>)}</ul>}
    </details>)}
  </section>;
}

function AssignmentMarks({ data, refresh }) {
  const [employee, setEmployee] = useState('');
  const names = new Map(data.people.map(person => [person.id, person.name]));
  const tasks = (data.markAssignments ?? []).filter(task => !employee || String(task.userId) === employee);
  return <section className="panel">
    <h2>Task Marks</h2>
    <p className="muted">Set marks once per assignment. The app awards these marks when the employee completes a task.</p>
    <div className="toolbar">
      <Select label="Employee" value={employee} onChange={event => setEmployee(event.target.value)} required={false}>
        <option value="">All employees</option>
        {data.people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </Select>
    </div>
    {tasks.length ? <div className="table-wrap"><table>
      <thead><tr><th>Employee</th><th>Task</th><th>Frequency</th><th>Max marks</th><th>Default marks on completion</th><th>Manage assignment</th></tr></thead>
      <tbody>{tasks.map(task => <tr key={task.id}>
        <td>{names.get(task.userId)}</td><td>{task.taskName}</td>
        <td>{displayedFrequency(task)}</td><td>{task.maxPoints}</td>
        <td><Form key={task.revision} className="marks-form" submit="Save" action={async ({ marks }) => {
          await api('tasks/' + task.id + '/default-marks', 'PATCH', {
            defaultMarks: marks === '' ? null : Number(marks), revision: task.revision
          });
          refresh();
        }}>
          <input aria-label={'Default marks for ' + task.taskName} name="marks" type="number"
            min="0" max={task.maxPoints} step="any" placeholder="Uses max marks" defaultValue={task.defaultMarks ?? ''} />
        </Form></td>
        <td><details>
          <summary>Edit or delete</summary>
          <TaskForm key={task.revision} task={task} refresh={refresh} />
          <AssignmentCompletion task={task} refresh={refresh} />
          <DeleteTask task={task} refresh={refresh} />
        </details></td>
      </tr>)}</tbody>
    </table></div> : <p>No assignments found.</p>}
  </section>;
}

function TaskMarks({ data, refresh }) {
  const [employee, setEmployee] = useState('');
  const [marking, setMarking] = useState('All tasks');
  const [openTask, setOpenTask] = useState(null);
  const names = new Map(data.people.map(person => [person.id, person.name]));
  const tasks = data.tasks.filter(task =>
    (!employee || String(task.userId) === employee) &&
    (marking === 'All tasks' || (marking === 'Awaiting marks' ? task.awardedMarks == null : task.awardedMarks != null)));
  return <section className="panel">
    <h2>Detailed Report</h2>
    <details className="task-content">
      <summary>Add employee task</summary>
      <TaskForm key={employee} people={data.people}
        person={data.people.find(person => String(person.id) === employee)} refresh={refresh} />
    </details>
    <div className="toolbar">
      <Select label="Employee" value={employee} onChange={event => setEmployee(event.target.value)} required={false}>
        <option value="">All employees</option>
        {data.people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </Select>
      <Select label="Marking status" value={marking} onChange={event => setMarking(event.target.value)}>
        {['All tasks', 'Awaiting marks', 'Marked'].map(item => <option key={item}>{item}</option>)}
      </Select>
    </div>
    {tasks.length ? <div className="table-wrap"><table className="task-tracker">
      <thead><tr><th>Date</th><th>Employee</th><th>Task</th><th>Status</th><th>Remarks</th><th>Max marks</th><th>Awarded marks</th><th>Actions</th></tr></thead>
      <tbody>{tasks.map(task => <Fragment key={task.id}>
        <tr className="tracker-row">
          <td>{task.taskDate}</td><td>{names.get(task.userId) || '—'}</td>
          <td><button type="button" className="tracker-task" aria-expanded={openTask === task.id}
            onClick={() => setOpenTask(openTask === task.id ? null : task.id)}>{task.taskName}</button></td>
          <td>{status(task)}</td><td>{task.remarks || '—'}</td><td>{task.maxPoints}</td>
          <td><Form key={task.revision} className="marks-form" submit="Save" action={async ({ marks }) => {
            await api('tasks/' + task.id + '/marks', 'PATCH', {
              awardedMarks: marks === '' ? null : Number(marks), revision: task.revision
            });
            refresh();
          }}>
            <input aria-label={'Awarded marks for ' + task.taskName} name="marks" type="number"
              min="0" max={task.maxPoints} step="any" placeholder="Awaiting marks" defaultValue={task.awardedMarks ?? ''} />
          </Form></td>
          <td><DeleteTask task={task} refresh={refresh} /></td>
        </tr>
        {openTask === task.id && <tr><td colSpan={8}><div className="task-content">
          <h3>Edit assignment</h3>
          <AssignmentCompletion task={task} refresh={refresh} />
          <TaskForm key={task.revision} task={task} refresh={refresh} />
        </div></td></tr>}
      </Fragment>)}</tbody>
    </table></div> : <p>No tasks match these filters.</p>}
  </section>;
}

const cleanupLogTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata'
});

function CleanupCounts({ counts }) {
  return <ul>
    <li>{counts.task_rows} past task records</li>
    <li>{counts.punches} submissions</li>
    <li>{counts.marks} awarded marks entries</li>
    <li>{counts.deductions} deductions</li>
  </ul>;
}

function PerformanceCleanup({ refresh }) {
  const [data, setData] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function loadPreview() {
    setError('');
    try {
      setData(await api('performance-reset'));
    } catch (failure) {
      setError(failure.message);
    }
  }

  return <details className="panel" onToggle={event => {
    if (event.currentTarget.open) loadPreview();
  }}>
    <summary>Clear past performance &amp; cleanup log</summary>
    {result && <div role="status">
      <strong>{Number(result.task_rows) || Number(result.deductions)
        ? 'Cleanup completed.' : 'Cleanup completed. No eligible records to clear.'}</strong>
      <p>Records cleared before {result.cutoff} (IST)</p>
      <CleanupCounts counts={result} />
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
    {!data && !error && <p role="status">Loading cleanup preview…</p>}
    {data && <>
      <h3>What will be cleared</h3>
      <p>Preview for dates before {data.cutoff} (IST). Submissions and marks entries are included in the task record count.</p>
      <CleanupCounts counts={data.preview} />
      <p>Today’s tasks, current recurring periods, open one-time assignments and assignment settings are kept.</p>
      <Form clear submit="Clear past performance for everyone" action={async values => {
        const completed = await api('performance-reset', 'POST', values);
        setResult(completed);
        await loadPreview();
        refresh();
      }}>
        <input type="hidden" name="cutoff" value={data.cutoff} />
        <label>Type CLEAR PAST PERFORMANCE to confirm
          <input name="confirmation" required pattern="CLEAR PAST PERFORMANCE" autoComplete="off" />
        </label>
      </Form>
      <h3>Cleanup log</h3>
      {data.history.length ? <ul>{data.history.map(record => <li key={record.id}>
        <details>
          <summary>{cleanupLogTime.format(new Date(record.performed_at))} IST · {record.actor} · Before {record.cutoff}</summary>
          <CleanupCounts counts={record} />
        </details>
      </li>)}</ul> : <p>No logged cleanups yet.</p>}
    </>}
  </details>;
}

function EmployeeLeaves({ people, refresh }) {
  const [leaves, setLeaves] = useState(null);
  const [error, setError] = useState('');
  const names = new Map(people.map(person => [person.id, person.name]));

  async function loadLeaves() {
    setLeaves(await api('leaves'));
    setError('');
  }

  useEffect(() => {
    loadLeaves().catch(failure => setError(failure.message));
  }, []);

  return <section className="panel">
    <h2>Employee leave</h2>
    <p className="muted">Both dates are included. Daily and one-time tasks and deductions on leave dates are excluded from performance.</p>
    <Form className="grid-form" clear submit="Save leave" action={async data => {
      await api('leaves', 'POST', data);
      await loadLeaves();
      refresh();
    }}>
      <label>Employee
        <select name="userId" required defaultValue="">
          <option value="" disabled>Select an employee</option>
          {people.filter(person => !person.archivedOn).map(person =>
            <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </label>
      <Input label="From date" name="leaveFrom" type="date" />
      <Input label="To date" name="leaveTo" type="date" />
    </Form>
    {error && <p role="alert">{error}</p>}
    {leaves && (leaves.length ? <ul>{leaves.map(leave => <li key={leave.id}>
      <span>{names.get(leave.userId) ?? 'Employee'} · {leave.leaveFrom} to {leave.leaveTo}</span>
      <Form submit="Remove leave" action={async () => {
        if (!window.confirm('Remove this leave and count eligible tasks and deductions for these dates again?')) return;
        await api('leaves/' + leave.id, 'DELETE');
        await loadLeaves();
        refresh();
      }} />
    </li>)}</ul> : <p>No employee leave recorded.</p>)}
  </section>;
}

function Holidays({ refresh }) {
  const [holidays, setHolidays] = useState(null);
  const [error, setError] = useState('');
  async function loadHolidays() {
    setHolidays(await api('holidays'));
  }
  useEffect(() => {
    loadHolidays().catch(failure => setError(failure.message));
  }, []);
  return <section className="panel">
    <h2>Holidays</h2>
    <p className="muted">Unsubmitted daily tasks on these dates are excluded from performance. Weekly, monthly and yearly tasks follow their normal schedules.</p>
    <Form className="grid-form" clear submit="Save holiday" action={async data => {
      await api('holidays', 'POST', data);
      refresh();
      await loadHolidays();
    }}>
      <Input label="Holiday date" name="holidayDate" type="date" />
      <Input label="Holiday name" name="name" maxLength={200} />
    </Form>
    {error && <p role="alert">{error}</p>}
    {holidays && (holidays.length ? <ul>{holidays.map(holiday => <li key={holiday.holidayDate}>
      <span>{holiday.holidayDate} · {holiday.name}</span>
      <Form submit="Remove holiday" action={async () => {
        if (!window.confirm('Remove this holiday and count its daily tasks in performance again?')) return;
        await api('holidays/' + holiday.holidayDate, 'DELETE');
        refresh();
        await loadHolidays();
      }} />
    </li>)}</ul> : <p>No holidays added.</p>)}
  </section>;
}

function Dashboard({ user, personalView, notificationHost }) {
  const admin = user.role === 'Admin' && !personalView;
  const params = new URLSearchParams(admin ? location.search : '');
  const employee = params.get('employee') || '';
  const [period, setPeriod] = useState(employee ? 'Custom' : admin ? 'Weekly' : 'Daily');
  const [referenceDate, setReferenceDate] = useState(today);
  const [customFrom, setCustomFrom] = useState(params.get('from') || startOf('Weekly', today()));
  const [customTo, setCustomTo] = useState(params.get('to') || today());
  const calendar = calendarPeriods.includes(period);
  const [from, to] = calendar ? periodRange(period, referenceDate)
    : [customFrom, period === 'From date to today' ? today() : customTo];
  const [state, setState] = useState({});
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState('dashboard');
  const [myView, setMyView] = useState('submit');
  const [selectedTask, setSelectedTask] = useState(null);
  const showMyReports = !admin && myView === 'reports';
  const refresh = () => setVersion(value => value + 1);
  const query = new URLSearchParams({ from, to, ...(employee && { employee }), ...(personalView && { view: 'mine' }), ...(admin && tab === 'assign' && { schedules: '1' }), ...(admin && tab === 'marks' && { markAssignments: '1' }), ...(admin && tab === 'people' && { accounts: '1' }) }).toString();

  useEffect(() => {
    if (!from || !to || from > to) return;
    let active = true;
    api('data?' + query).then(data => {
      if (active) setState({ query, data });
    }).catch(error => {
      if (active) setState({ query, error: error.message });
    });
    let busy = false;
    const timer = admin ? null : setInterval(async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const data = await api('data?' + query);
        if (active) setState({ query, data });
      } catch {
        // Keep the last successful report available during background retries.
      } finally { busy = false; }
    }, 20000);
    return () => { active = false; if (timer !== null) clearInterval(timer); };
  }, [query, version, from, to, employee, admin]);

  const report = state.query === query ? state.data : null;
  const person = report?.people.find(item => String(item.id) === employee);
  const holidayDates = new Set(report?.holidays?.map(holiday => holiday.holidayDate));
  const performance = report && {
    ...report,
    tasks: report.tasks.filter(task =>
      task.updatedAt || taskFrequency(task) !== 'Daily' || !holidayDates.has(task.taskDate))
  };
  const personal = performance && summary(performance.tasks, performance.audits);

  const navigation = [
    ['Tasks & scoring', [['assign', 'Assign tasks'], ['marks', 'Task marks'], ['audits', 'Deductions']]],
    ['Reports', [['dashboard', 'Dashboard'], ['detail', 'Detailed report'], ['tasks', 'Master sheet']]],
    ['Team settings', [['people', 'Employees'], ['holidays', 'Holidays & leave']]]
  ];
  const showDateFilters = showMyReports || (admin && (employee || ['dashboard', 'detail', 'tasks', 'assign', 'audits'].includes(tab)));
  function changePeriod(next) {
    setCustomFrom(from);
    setCustomTo(to);
    setPeriod(next);
  }
  return <div className="workspace">
    <div className="section-heading page-title">
      <div className="workspace-heading"><span className="brand-logo dashboard-logo"><img src="/gms-logo-v2.webp" alt="GMS" /></span><div><h1>{employee ? person?.name || 'Employee details' : admin ? 'Performance dashboard' : 'My work'}</h1>
      <p className="muted">Shift 10:00 AM–6:30 PM IST</p></div></div>
      {employee && <a href="./">Back to dashboard</a>}
      {!admin && <OfficeClock />}
    </div>
    {admin && !employee && <nav className="section-nav admin-nav" aria-label="Admin sections">
      {navigation.map(([group, links]) => <div className="admin-nav-group" key={group} role="group" aria-label={group}>
        <span>{group}</span>
        <div>{links.map(([id, name]) => <button type="button" key={id} aria-current={tab === id ? 'page' : undefined}
          className={tab === id ? '' : 'secondary'} onClick={() => setTab(id)}>{name}</button>)}</div>
      </div>)}
    </nav>}
    {!admin && <nav className="workspace-switch" aria-label="My work sections">
      <button type="button" aria-pressed={!showMyReports} className={showMyReports ? 'secondary' : ''} onClick={() => {
        if (!showMyReports) return;
        setReferenceDate(today());
        setPeriod('Daily');
        setMyView('submit');
      }}>Submit a task</button>
      <button type="button" aria-pressed={showMyReports} className={showMyReports ? '' : 'secondary'} onClick={() => setMyView('reports')}>My reports</button>
    </nav>}
    {showDateFilters && <section className="panel report-filters" aria-label="Date filters">
      <div className="period-control">
        <span>Report period</span>
        <div className="period-switch" role="group" aria-label="Report period">
          {[...calendarPeriods, 'From date to today', 'Custom'].map(option =>
            <button type="button" key={option} aria-pressed={period === option}
              className={period === option ? '' : 'secondary'} onClick={() => changePeriod(option)}>
              {option}
            </button>)}
        </div>
      </div>
      <div className="filter-dates">
      {calendar ? <>
        <Input label={period === 'Daily' ? 'Date' : 'Date within period'} type="date" value={referenceDate}
          onChange={event => setReferenceDate(event.target.value)} />
        {from && from !== to && <span className="period-dates">{from} to {to}</span>}
      </> : <>
        <Input label="From date" type="date" value={from} onChange={event => setCustomFrom(event.target.value)} />
        <Input label="To date" type="date" value={to} disabled={period === 'From date to today'}
          onChange={event => setCustomTo(event.target.value)} />
      </>}
      <button type="button" className="secondary" onClick={refresh}>Refresh</button>
      </div>
    </section>}
    {(!from || !to || from > to) ? <p role="alert">Select a valid date range.</p> : !report ?
      <p role={state.query === query && state.error ? 'alert' : 'status'}>{(state.query === query && state.error) || 'Loading performance…'}</p> : <>
        {admin && !employee && tab === 'dashboard' && <>
          <Reports data={performance} from={from} to={to} />
          <ScoreCheck data={performance} from={from} to={to} />
          <DailyTaskHistory data={performance} admin={admin} refresh={refresh} />
        </>}
        {(showMyReports || employee) && <section className="panel">
          <h2>Performance for selected dates</h2>
          <dl className="metrics">
            <div><dt>Task completion</dt><dd>{pct(personal.percent)}</dd></div>
            <div><dt>Points earned / total</dt><dd>{personal.net} / {personal.total}</dd></div>
            <div><dt>Filled</dt><dd>{personal.updated}</dd></div>
            <div><dt>Not filled</dt><dd>{performance.tasks.length - personal.updated}</dd></div>
            <div><dt>Completed / assigned</dt><dd>{personal.completed} / {performance.tasks.length}</dd></div>
            {admin && <div><dt>Late punches</dt><dd>{performance.tasks.filter(task => task.latePunchOn).length}</dd></div>}
            <div><dt>Audit deduction</dt><dd>{personal.deduction}</dd></div>
          </dl>
          <SubmissionChart tasks={performance.tasks} />
        </section>}
        {admin && person && <details className="panel">
          <summary>Add task for {person.name}</summary>
          <TaskForm person={person} refresh={refresh} />
        </details>}
        {!admin && !showMyReports && report.onLeaveToday && <p className="panel">
          You are on leave today. Today's daily and one-time tasks are excluded from performance.
        </p>}
        {!admin && !showMyReports && holidayDates.has(today()) && <p className="panel">
          Today is a holiday · {report.holidays.find(holiday => holiday.holidayDate === today())?.name}.
          Unsubmitted daily tasks are skipped and excluded from performance.
        </p>}
        {personalView && !showMyReports && <details className="panel">
          <summary>Add my task</summary>
          <TaskForm person={user} refresh={refresh} />
        </details>}
        {!admin && notificationHost && createPortal(<TaskNotifications userId={user.id} tasks={report.activeTasks ?? []} onOpen={id => {
          setSelectedTask(id);
          setReferenceDate(today());
          setPeriod('Daily');
          setMyView('submit');
        }} />, notificationHost)}
        {!admin && !showMyReports && <TodayOverview data={performance}
          available={report.activeTasks?.length ?? 0} onReports={() => setMyView('reports')} />}
        {!admin && !showMyReports && <FillTask tasks={report.activeTasks ?? report.tasks} refresh={refresh}
          selected={selectedTask} onSelect={setSelectedTask} />}
        {(showMyReports || employee) && <DailyTaskHistory data={performance} admin={admin} refresh={refresh} />}
        {admin && !employee && tab === 'marks' && <AssignmentMarks data={report} refresh={refresh} />}
        {admin && !employee && tab === 'detail' && <TaskMarks data={report} refresh={refresh} />}
        {admin && !employee && tab === 'tasks' && <TaskList data={report} admin={admin} refresh={refresh} />}
        {admin && !employee && tab === 'assign' && <>
          <section className="panel"><h2>Assign an individual task</h2>
            {report.people.length ? <TaskForm people={report.people} refresh={refresh} /> : <p>Create an employee account first.</p>}
          </section>
          <AssignmentSchedules data={report} refresh={refresh} />
          <EmployeeTaskBreakdown data={report} refresh={refresh} />
        </>}
        {admin && !employee && tab === 'people' && <>
          {user.email === 'pc.2@mrengineers.com' && report.accounts?.some(account =>
            account.email === 'hr@mrengineers.com' && account.role === 'Admin') && <section className="panel">
            <h2>Set HR admin password</h2>
            <p>Updates the password for hr@mrengineers.com and signs out its current sessions.</p>
            <Form clear submit="Set HR password" action={async ({ password }) => {
              await api('accounts/hr-admin-password', 'PATCH', { password });
            }}>
              <Input label="New password" name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" />
            </Form>
          </section>}
          <section className="panel">
            <h2>Employee tasks</h2>
            {report.people.length ? <ul>{report.people.map(item => <li key={item.id}>
              <a href={'?' + new URLSearchParams({ employee: item.id, from, to })}>Manage tasks for {item.name}</a>
            </li>)}</ul> : <p>Create an employee account first.</p>}
          </section>
          <section className="panel"><h2>Employee accounts</h2><PeopleForms accounts={report.accounts ?? []} people={(report.accounts ?? []).filter(item => item.role === 'Employee' && !item.archivedOn)} refresh={refresh} /></section>
          <PerformanceCleanup refresh={refresh} />
        </>}
        {admin && !employee && tab === 'holidays' && <>
          <EmployeeLeaves people={report.people} refresh={refresh} />
          <Holidays refresh={refresh} />
        </>}
        {admin && !employee && tab === 'audits' && <section className="panel"><h2>Record a mistake and deduct points</h2>
          {report.people.length ? <AuditForm people={report.people} refresh={refresh} /> : <p>Create an employee account first.</p>}
        </section>}
        {((admin && tab === 'audits') || employee || showMyReports) && <section className="panel"><h2>Audit deductions</h2>
          {report.audits.length ? <ul>{report.audits.map(audit => <li key={audit.id}>
            {audit.auditDate} · {audit.cycle} · {admin && report.people.find(person => person.id === audit.userId)?.name + ' · '}
            {audit.description} · −{audit.penaltyPoints} pts
          </li>)}</ul> : <p>No audit deductions in this period.</p>}
        </section>}
      </>}
  </div>;
}

export default function App() {
  const [user, setUser] = useState(undefined);
  const [notificationHost, setNotificationHost] = useState(null);
  const [personalView, setPersonalView] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api('me').then(setUser).catch(failure => setError(failure.message)); }, []);
  async function logout() {
    try {
      await api('logout', 'POST');
      setUser(null);
      setPersonalView(false);
      setError('');
    } catch (failure) {
      setError(failure.message);
    }
  }
  return <>
    <header><div className="shell header-content"><div className="brand">{user && <span className="brand-logo"><img src="/gms-logo-v2.webp" alt="GMS" /></span>}<span><strong>Employee Performance</strong><small>MR Engineers</small></span></div>
      {user && <div className="account"><div ref={setNotificationHost} className="notification-host" /><span className="account-name"><strong>{user.email === 'hr@mrengineers.com' ? 'HR MANAGER' : user.name}</strong><small>{user.role}</small></span>{!user.temporary && <button className="secondary" onClick={logout}>Sign out</button>}</div>}
    </div></header>
    <main className="shell">
      {error && <p className="error" role="alert">{error}</p>}
      {user?.personalWork && !user.temporary && <nav className="workspace-switch" aria-label="Workspace view">
        <button type="button" className={personalView ? 'secondary' : ''} aria-pressed={!personalView} onClick={() => setPersonalView(false)}>Admin Dashboard</button>
        <button type="button" className={personalView ? '' : 'secondary'} aria-pressed={personalView} onClick={() => setPersonalView(true)}>My Work</button>
      </nav>}
      {user === undefined ? (!error && <p>Loading…</p>) : !user || user.temporary ?
        <Login key={user?.id || 'login'} user={user} setUser={setUser} logout={logout} /> : <Dashboard key={user.id + (personalView ? "-mine" : "")} user={user} personalView={personalView} notificationHost={notificationHost} />}
    </main>
  </>;
}
