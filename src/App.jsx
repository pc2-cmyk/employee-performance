import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2, Clock, AlertTriangle, BarChart3, Table2, Settings,
  PlusCircle, LogOut, UserCheck, ShieldCheck, Download, Trash2,
  Calculator, Calendar, FileSpreadsheet, RefreshCw, Award
} from 'lucide-react';

const DEFAULT_TASKS = [
  { id: 't1', name: 'Daily Production Planning & BOM Check', defaultType: 'Daily Task', maxPoints: 20, allowedMins: 90 },
  { id: 't2', name: 'Job Costing & Material Sheet Update', defaultType: 'Daily Task', maxPoints: 20, allowedMins: 60 },
  { id: 't3', name: 'Vendor Follow-up & Dispatch Schedule', defaultType: 'Daily Task', maxPoints: 15, allowedMins: 45 },
  { id: 't4', name: 'Priority Task Assigned by BM Sir', defaultType: 'Assign by BM Sir', maxPoints: 25, allowedMins: 90 },
  { id: 't5', name: 'Priority Task Assigned by LM Sir', defaultType: 'LM Sir', maxPoints: 25, allowedMins: 90 },
  { id: 't6', name: 'MIS Report & Documentation', defaultType: 'Other', maxPoints: 15, allowedMins: 45 }
];

const SAMPLE_ENTRIES = [
  {
    id: 'ENT-1001',
    timestamp: '2026-11-28 17:45:00',
    employeeName: 'Nitesh Kumar',
    employeeEmail: 'pc.2@mrengineers.com',
    taskDate: '2026-11-28',
    completionDate: '2026-11-28',
    taskType: 'Daily Task',
    taskId: 't1',
    taskName: 'Daily Production Planning & BOM Check',
    received: 5,
    done: 5,
    maxPoints: 20,
    allowedMins: 90,
    actualMins: 85,
    shiftStart: '10:05',
    shiftEnd: '11:30',
    status: 'Completed',
    remarks: 'All 5 production sheets verified on time.'
  },
  {
    id: 'ENT-1002',
    timestamp: '2026-11-28 18:20:00',
    employeeName: 'Nitesh Kumar',
    employeeEmail: 'pc.2@mrengineers.com',
    taskDate: '2026-11-28',
    completionDate: '2026-11-28',
    taskType: 'Assign by BM Sir',
    taskId: 't4',
    taskName: 'Priority Task Assigned by BM Sir',
    received: 4,
    done: 3,
    maxPoints: 25,
    allowedMins: 90,
    actualMins: 108,
    shiftStart: '14:00',
    shiftEnd: '15:48',
    status: 'In Progress',
    remarks: '3 completed; 1 pending vendor rate confirmation.'
  }
];

const SAMPLE_AUDITS = [
  {
    id: 'AUD-201',
    timestamp: '2026-11-27 18:00:00',
    auditDate: '2026-11-27',
    employeeEmail: 'pc.2@mrengineers.com',
    cycle: 'Cycle 2 (Thu–Sat)',
    description: 'Minor formatting mismatch in costing summary sheet',
    penaltyPoints: 2,
    loggedBy: 'Admin'
  }
];

function calculateEntryScore(entry) {
  const received = Number(entry.received) || 0;
  const done = Number(entry.done) || 0;
  const maxPoints = Number(entry.maxPoints) || 0;
  const allowedMins = Number(entry.allowedMins) || 0;
  const actualMins = Number(entry.actualMins) || 0;

  if (received <= 0) {
    return {
      excluded: true,
      ratio: 0,
      baseEarned: 0,
      overrunMins: 0,
      timePenalty: 0,
      netPoints: 0,
      steps: [
        'Received Quantity = 0 → Task excluded from scoring denominator (0 / 0 rule).'
      ]
    };
  }

  const safeDone = Math.min(Math.max(done, 0), received);
  const ratio = safeDone / received;
  const baseEarned = Number((maxPoints * ratio).toFixed(2));

  let overrunMins = 0;
  let penaltyRate = 0;
  let timePenalty = 0;

  if (allowedMins > 0 && actualMins > allowedMins) {
    overrunMins = actualMins - allowedMins;
    // Proportional time-efficiency penalty capped at 50% of baseEarned
    penaltyRate = Math.min(overrunMins / allowedMins, 0.5);
    timePenalty = Number((baseEarned * penaltyRate).toFixed(2));
  }

  const netPoints = Number(Math.max(0, baseEarned - timePenalty).toFixed(2));

  const steps = [
    `1. Completion Ratio: ${safeDone} Done ÷ ${received} Received = ${(ratio * 100).toFixed(1)}%`,
    `2. Base Earned Points: ${maxPoints} Max Pts × ${(ratio * 100).toFixed(1)}% = ${baseEarned} pts`,
    overrunMins > 0
      ? `3. Time Overrun Penalty: ${actualMins}m actual vs ${allowedMins}m allowed (+${overrunMins}m overrun = ${(penaltyRate * 100).toFixed(1)}% penalty) → -${timePenalty} pts`
      : `3. Time Efficiency: ${actualMins}m actual ≤ ${allowedMins}m allowed → 0 penalty pts`,
    `4. Net Entry Score: ${baseEarned} - ${timePenalty} = ${netPoints} pts`
  ];

  return { excluded: false, ratio, baseEarned, overrunMins, timePenalty, netPoints, steps };
}

export default function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('gms_user_v1');
    return saved ? JSON.parse(saved) : null;
  });

  const [loginName, setLoginName] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginRole, setLoginRole] = useState('Employee');
  const [adminPinInput, setAdminPinInput] = useState('');
  const [loginError, setLoginError] = useState('');

  const [tasks, setTasks] = useState(() => {
    const saved = localStorage.getItem('gms_tasks_v1');
    return saved ? JSON.parse(saved) : DEFAULT_TASKS;
  });

  const [entries, setEntries] = useState(() => {
    const saved = localStorage.getItem('gms_entries_v1');
    return saved ? JSON.parse(saved) : SAMPLE_ENTRIES;
  });

  const [audits, setAudits] = useState(() => {
    const saved = localStorage.getItem('gms_audits_v1');
    return saved ? JSON.parse(saved) : SAMPLE_AUDITS;
  });

  const [settings, setSettings] = useState(() => {
    const saved = localStorage.getItem('gms_settings_v1');
    return saved
      ? JSON.parse(saved)
      : {
          adminPin: '2026',
          shiftStart: '10:00',
          shiftEnd: '18:30',
          appsScriptUrl: ''
        };
  });

  const [activeTab, setActiveTab] = useState('dashboard');
  const [syncStatus, setSyncStatus] = useState('');

  // Daily Entry Form State
  const todayStr = new Date().toISOString().slice(0, 10);
  const [formTaskDate, setFormTaskDate] = useState(todayStr);
  const [formCompletionDate, setFormCompletionDate] = useState(todayStr);
  const [formTaskType, setFormTaskType] = useState('Daily Task');
  const [formTaskId, setFormTaskId] = useState(DEFAULT_TASKS[0].id);
  const [formReceived, setFormReceived] = useState(1);
  const [formDone, setFormDone] = useState(1);
  const [formActualMins, setFormActualMins] = useState(60);
  const [formShiftStart, setFormShiftStart] = useState('10:00');
  const [formShiftEnd, setFormShiftEnd] = useState('11:00');
  const [formStatus, setFormStatus] = useState('Completed');
  const [formRemarks, setFormRemarks] = useState('');
  const [entryNotice, setEntryNotice] = useState('');

  // Master Sheet Filters
  const [filterEmail, setFilterEmail] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [filterDate, setFilterDate] = useState('');

  // Admin New Task State
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskType, setNewTaskType] = useState('Daily Task');
  const [newTaskPoints, setNewTaskPoints] = useState(20);
  const [newTaskMins, setNewTaskMins] = useState(60);

  // Admin Mistake Audit State
  const [auditDate, setAuditDate] = useState(todayStr);
  const [auditEmail, setAuditEmail] = useState('pc.2@mrengineers.com');
  const [auditCycle, setAuditCycle] = useState('Cycle 1 (Mon–Wed)');
  const [auditDesc, setAuditDesc] = useState('');
  const [auditPenalty, setAuditPenalty] = useState(2);

  useEffect(() => {
    localStorage.setItem('gms_tasks_v1', JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    localStorage.setItem('gms_entries_v1', JSON.stringify(entries));
  }, [entries]);

  useEffect(() => {
    localStorage.setItem('gms_audits_v1', JSON.stringify(audits));
  }, [audits]);

  useEffect(() => {
    localStorage.setItem('gms_settings_v1', JSON.stringify(settings));
  }, [settings]);

  const handleLogin = (e) => {
    e.preventDefault();
    setLoginError('');
    const cleanEmail = loginEmail.trim().toLowerCase();
    const cleanName = loginName.trim() || cleanEmail.split('@')[0];

    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setLoginError('Please enter any valid email ID (Gmail, @mrengineers.com, or any email).');
      return;
    }

    if (loginRole === 'Admin' && adminPinInput !== settings.adminPin) {
      setLoginError('Invalid Admin PIN. Default PIN is 2026.');
      return;
    }

    const userObj = {
      name: cleanName,
      email: cleanEmail,
      role: loginRole,
      loginAt: new Date().toLocaleString()
    };
    setUser(userObj);
    localStorage.setItem('gms_user_v1', JSON.stringify(userObj));
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('gms_user_v1');
  };

  const selectedTaskObj = useMemo(
    () => tasks.find((t) => t.id === formTaskId) || tasks[0],
    [tasks, formTaskId]
  );

  const livePreviewCalc = useMemo(() => {
    if (!selectedTaskObj) return null;
    return calculateEntryScore({
      received: formReceived,
      done: formDone,
      maxPoints: selectedTaskObj.maxPoints,
      allowedMins: selectedTaskObj.allowedMins,
      actualMins: formActualMins
    });
  }, [selectedTaskObj, formReceived, formDone, formActualMins]);

  const pushToGoogleSheet = async (sheetName, rowArray) => {
    if (!settings.appsScriptUrl) return;
    try {
      setSyncStatus('Syncing to Google Sheet...');
      await fetch(settings.appsScriptUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheet: sheetName, row: rowArray })
      });
      setSyncStatus('Synced with Google Sheet');
      setTimeout(() => setSyncStatus(''), 3000);
    } catch (err) {
      setSyncStatus('Saved locally (Sheet sync offline)');
    }
  };

  const handleAddEntry = async (e) => {
    e.preventDefault();
    if (!selectedTaskObj) return;

    const nowStamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const entryId = `ENT-${Date.now().toString().slice(-5)}`;
    const newEntry = {
      id: entryId,
      timestamp: nowStamp,
      employeeName: user.name,
      employeeEmail: user.email,
      taskDate: formTaskDate,
      completionDate: formCompletionDate,
      taskType: formTaskType,
      taskId: selectedTaskObj.id,
      taskName: selectedTaskObj.name,
      received: Number(formReceived),
      done: Number(formDone),
      maxPoints: Number(selectedTaskObj.maxPoints),
      allowedMins: Number(selectedTaskObj.allowedMins),
      actualMins: Number(formActualMins),
      shiftStart: formShiftStart,
      shiftEnd: formShiftEnd,
      status: formStatus,
      remarks: formRemarks.trim()
    };

    const calc = calculateEntryScore(newEntry);
    setEntries((prev) => [newEntry, ...prev]);
    setEntryNotice(`Entry ${entryId} recorded! Net Earned: ${calc.netPoints} pts.`);
    setFormRemarks('');
    setTimeout(() => setEntryNotice(''), 4000);

    await pushToGoogleSheet('Master_Entries', [
      newEntry.id, newEntry.timestamp, newEntry.employeeName, newEntry.employeeEmail,
      newEntry.taskDate, newEntry.completionDate, newEntry.taskType, newEntry.taskName,
      newEntry.received, newEntry.done, newEntry.maxPoints, calc.baseEarned,
      newEntry.allowedMins, newEntry.actualMins, calc.timePenalty, calc.netPoints,
      newEntry.status, newEntry.remarks
    ]);
  };

  const handleAddTask = (e) => {
    e.preventDefault();
    if (!newTaskName.trim()) return;
    const created = {
      id: `t-${Date.now()}`,
      name: newTaskName.trim(),
      defaultType: newTaskType,
      maxPoints: Number(newTaskPoints) || 10,
      allowedMins: Number(newTaskMins) || 60
    };
    setTasks((prev) => [...prev, created]);
    setNewTaskName('');
  };

  const handleDeleteTask = (id) => {
    if (tasks.length <= 1) return;
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleAddAudit = async (e) => {
    e.preventDefault();
    if (!auditDesc.trim()) return;
    const nowStamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const auditObj = {
      id: `AUD-${Date.now().toString().slice(-4)}`,
      timestamp: nowStamp,
      auditDate,
      employeeEmail: auditEmail.trim().toLowerCase(),
      cycle: auditCycle,
      description: auditDesc.trim(),
      penaltyPoints: Number(auditPenalty) || 0,
      loggedBy: user.name
    };
    setAudits((prev) => [auditObj, ...prev]);
    setAuditDesc('');

    await pushToGoogleSheet('Mistake_Audits', [
      auditObj.id, auditObj.timestamp, auditObj.auditDate, auditObj.employeeEmail,
      auditObj.cycle, auditObj.description, auditObj.penaltyPoints, auditObj.loggedBy
    ]);
  };

  // Dashboard Metrics (Scoped to current user if Employee, or selected filter/all for Admin)
  const scopedEntries = useMemo(() => {
    if (user?.role === 'Admin') return entries;
    return entries.filter((e) => e.employeeEmail === user?.email);
  }, [entries, user]);

  const scopedAudits = useMemo(() => {
    if (user?.role === 'Admin') return audits;
    return audits.filter((a) => a.employeeEmail === user?.email);
  }, [audits, user]);

  const summary = useMemo(() => {
    let totalMax = 0;
    let totalBase = 0;
    let totalTimePenalty = 0;
    let totalNetBeforeAudit = 0;
    let activeCount = 0;
    let excludedCount = 0;

    const byType = {
      'Daily Task': { max: 0, net: 0, count: 0 },
      'Assign by BM Sir': { max: 0, net: 0, count: 0 },
      'LM Sir': { max: 0, net: 0, count: 0 },
      'Other': { max: 0, net: 0, count: 0 }
    };

    scopedEntries.forEach((entry) => {
      const calc = calculateEntryScore(entry);
      if (calc.excluded) {
        excludedCount += 1;
        return;
      }
      activeCount += 1;
      totalMax += Number(entry.maxPoints) || 0;
      totalBase += calc.baseEarned;
      totalTimePenalty += calc.timePenalty;
      totalNetBeforeAudit += calc.netPoints;

      const tKey = byType[entry.taskType] ? entry.taskType : 'Other';
      byType[tKey].max += Number(entry.maxPoints) || 0;
      byType[tKey].net += calc.netPoints;
      byType[tKey].count += 1;
    });

    const totalMistakePenalty = scopedAudits.reduce(
      (sum, a) => sum + (Number(a.penaltyPoints) || 0),
      0
    );

    const finalNetScore = Number(Math.max(0, totalNetBeforeAudit - totalMistakePenalty).toFixed(2));
    const percentage = totalMax > 0 ? Number(((finalNetScore / totalMax) * 100).toFixed(1)) : 0;

    return {
      totalMax: Number(totalMax.toFixed(2)),
      totalBase: Number(totalBase.toFixed(2)),
      totalTimePenalty: Number(totalTimePenalty.toFixed(2)),
      totalMistakePenalty: Number(totalMistakePenalty.toFixed(2)),
      finalNetScore,
      percentage,
      activeCount,
      excludedCount,
      byType
    };
  }, [scopedEntries, scopedAudits]);

  const filteredMasterEntries = useMemo(() => {
    return entries.filter((e) => {
      if (user?.role !== 'Admin' && e.employeeEmail !== user?.email) return false;
      if (filterEmail !== 'ALL' && e.employeeEmail !== filterEmail) return false;
      if (filterType !== 'ALL' && e.taskType !== filterType) return false;
      if (filterDate && e.taskDate !== filterDate) return false;
      return true;
    });
  }, [entries, user, filterEmail, filterType, filterDate]);

  const uniqueEmails = useMemo(() => {
    return Array.from(new Set(entries.map((e) => e.employeeEmail)));
  }, [entries]);

  const exportCsv = () => {
    const headers = [
      'Entry ID', 'Timestamp', 'Employee Name', 'Email', 'Task Date', 'Completion Date',
      'Task Type', 'Task Name', 'Received', 'Done', 'Max Points', 'Base Earned',
      'Allowed Mins', 'Actual Mins', 'Time Penalty', 'Net Points', 'Status', 'Remarks'
    ];
    const rows = filteredMasterEntries.map((e) => {
      const c = calculateEntryScore(e);
      return [
        e.id, e.timestamp, e.employeeName, e.employeeEmail, e.taskDate, e.completionDate,
        e.taskType, `"${e.taskName.replace(/"/g, '""')}"`, e.received, e.done,
        e.maxPoints, c.baseEarned, e.allowedMins, e.actualMins, c.timePenalty,
        c.netPoints, e.status, `"${(e.remarks || '').replace(/"/g, '""')}"`
      ].join(',');
    });
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GMS_Master_Sheet_${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
          <div className="bg-indigo-600 p-6 text-white">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-white/15 rounded-xl">
                <Award className="w-7 h-7 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight">GMS — Goal & Marking System</h1>
                <p className="text-indigo-100 text-xs mt-0.5">MR ENGINEERS • Performance & Audit Tracker</p>
              </div>
            </div>
          </div>

          <form onSubmit={handleLogin} className="p-6 space-y-4">
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-800">
              <strong>Universal Access Enabled:</strong> Login with any Gmail ID (<code>@gmail.com</code>), company ID (<code>@mrengineers.com</code>), or any valid email address.
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Full Name</label>
              <input
                type="text"
                placeholder="e.g. Nitesh Kumar"
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Email ID (Any Gmail or Work ID)</label>
              <input
                type="email"
                placeholder="yourname@gmail.com or pc.2@mrengineers.com"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Access Role</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLoginRole('Employee')}
                  className={`py-2 px-3 rounded-lg text-sm font-medium border flex items-center justify-center gap-2 transition ${
                    loginRole === 'Employee'
                      ? 'bg-indigo-50 border-indigo-600 text-indigo-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <UserCheck className="w-4 h-4" /> Employee
                </button>
                <button
                  type="button"
                  onClick={() => setLoginRole('Admin')}
                  className={`py-2 px-3 rounded-lg text-sm font-medium border flex items-center justify-center gap-2 transition ${
                    loginRole === 'Admin'
                      ? 'bg-indigo-50 border-indigo-600 text-indigo-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" /> Admin
                </button>
              </div>
            </div>

            {loginRole === 'Admin' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Admin PIN</label>
                <input
                  type="password"
                  placeholder="Enter Admin PIN (default: 2026)"
                  value={adminPinInput}
                  onChange={(e) => setAdminPinInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  required
                />
              </div>
            )}

            {loginError && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-sm shadow-md transition"
            >
              Enter GMS Portal →
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-600 rounded-lg">
              <Award className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base tracking-tight">GMS — Goal & Marking System</span>
                <span className="text-[11px] bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 px-2 py-0.5 rounded-full font-medium">
                  MR ENGINEERS
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Shift Window: {settings.shiftStart} – {settings.shiftEnd} • {user.name} ({user.email})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {syncStatus && (
              <span className="text-xs bg-emerald-500/20 text-emerald-300 px-2.5 py-1 rounded-full flex items-center gap-1">
                <RefreshCw className="w-3 h-3" /> {syncStatus}
              </span>
            )}
            <span className="text-xs px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200 font-medium">
              {user.role}
            </span>
            <button
              onClick={handleLogout}
              className="text-xs bg-slate-800 hover:bg-red-600/90 text-slate-200 hover:text-white px-3 py-1.5 rounded-lg border border-slate-700 flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Switch ID
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex gap-1 overflow-x-auto">
          {[
            { id: 'dashboard', label: 'Dashboard & Charts', icon: BarChart3 },
            { id: 'entry', label: 'Daily Work Entry', icon: PlusCircle },
            { id: 'master', label: 'Master Sheet', icon: Table2 },
            { id: 'admin', label: 'Admin & Mistake Audit', icon: Settings }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 text-xs sm:text-sm font-medium flex items-center gap-2 border-b-2 whitespace-nowrap transition ${
                  active
                    ? 'border-indigo-400 text-white bg-white/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        {/* TAB 1: DASHBOARD */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Max Applicable Points</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">{summary.totalMax}</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  {summary.activeCount} scored • {summary.excludedCount} zero-qty excluded
                </p>
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Base Earned Points</p>
                <p className="text-2xl font-bold text-indigo-600 mt-1">{summary.totalBase}</p>
                <p className="text-[11px] text-slate-400 mt-1">Scaled by (Done ÷ Received)</p>
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Time-Efficiency Penalty</p>
                <p className="text-2xl font-bold text-amber-600 mt-1">-{summary.totalTimePenalty}</p>
                <p className="text-[11px] text-slate-400 mt-1">Overrun beyond allowed mins</p>
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Twice-Weekly Mistake Audit</p>
                <p className="text-2xl font-bold text-rose-600 mt-1">-{summary.totalMistakePenalty}</p>
                <p className="text-[11px] text-slate-400 mt-1">{scopedAudits.length} audit record(s)</p>
              </div>

              <div className="bg-indigo-600 p-4 rounded-xl text-white shadow-sm">
                <p className="text-xs font-medium text-indigo-100">Net Final Score</p>
                <div className="flex items-baseline gap-2 mt-1">
                  <p className="text-2xl font-bold">{summary.finalNetScore}</p>
                  <span className="text-sm font-semibold text-indigo-200">({summary.percentage}%)</span>
                </div>
                <p className="text-[11px] text-indigo-100 mt-1">After time & audit deductions</p>
              </div>
            </div>

            {/* Category Breakdown + Formula Explanation */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <h2 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-indigo-600" /> Performance by Task Category
                </h2>
                <div className="space-y-4">
                  {Object.entries(summary.byType).map(([cat, stats]) => {
                    const pct = stats.max > 0 ? Math.round((stats.net / stats.max) * 100) : 0;
                    return (
                      <div key={cat}>
                        <div className="flex justify-between text-xs font-medium mb-1">
                          <span className="text-slate-700">
                            {cat} <span className="text-slate-400">({stats.count} entries)</span>
                          </span>
                          <span className="text-slate-900 font-semibold">
                            {stats.net.toFixed(1)} / {stats.max.toFixed(1)} pts ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 rounded-full transition-all duration-500"
                            style={{ width: `${Math.min(pct, 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
                <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-indigo-600" /> Step-by-Step Marking Rules
                </h2>
                <ol className="text-xs text-slate-600 space-y-2 list-decimal list-inside">
                  <li>
                    <strong>Zero-Work Exclusion:</strong> Tasks with <code>0</code> received items are excluded so scores are never unfairly diluted.
                  </li>
                  <li>
                    <strong>Proportional Base Score:</strong> <code>Max Points × (Done ÷ Received)</code>.
                  </li>
                  <li>
                    <strong>Time-Efficiency Check:</strong> Work tracked within <code>{settings.shiftStart}–{settings.shiftEnd}</code>. Exceeding allowed minutes deducts proportional overrun penalty (capped at 50%).
                  </li>
                  <li>
                    <strong>Bi-Weekly Mistake Audit:</strong> Admin error deductions are subtracted twice weekly from net earned points.
                  </li>
                </ol>
              </div>
            </div>

            {/* Recent Entries with Step-by-Step Breakdown */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <h2 className="text-sm font-bold text-slate-800 mb-3">Recent Entries & Step-by-Step Calculation Log</h2>
              <div className="space-y-3">
                {scopedEntries.slice(0, 5).map((entry) => {
                  const calc = calculateEntryScore(entry);
                  return (
                    <div key={entry.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                      <div className="flex flex-wrap justify-between items-start gap-2">
                        <div>
                          <span className="text-xs font-bold text-indigo-700">{entry.id}</span>
                          <span className="mx-2 text-slate-300">•</span>
                          <span className="text-xs font-semibold text-slate-800">{entry.taskName}</span>
                          <span className="ml-2 text-[11px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                            {entry.taskType}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900">
                          Net Score: <span className="text-indigo-600">{calc.netPoints} pts</span>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-600 bg-white p-2.5 rounded border border-slate-200/80">
                        {calc.steps.map((s, idx) => (
                          <div key={idx}>{s}</div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DAILY WORK ENTRY */}
        {activeTab === 'entry' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleAddEntry}
              className="lg:col-span-2 bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Auto-Timestamped Daily Work Entry</h2>
                  <p className="text-xs text-slate-500">
                    Logging as <strong>{user.name}</strong> ({user.email}) • Shift {settings.shiftStart}–{settings.shiftEnd}
                  </p>
                </div>
                <span className="text-xs bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-md font-medium">
                  Auto-Timestamp ON
                </span>
              </div>

              {entryNotice && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" /> {entryNotice}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Task Date</label>
                  <input
                    type="date"
                    value={formTaskDate}
                    onChange={(e) => setFormTaskDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Completion Date</label>
                  <input
                    type="date"
                    value={formCompletionDate}
                    onChange={(e) => setFormCompletionDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Task Type</label>
                  <select
                    value={formTaskType}
                    onChange={(e) => setFormTaskType(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="Daily Task">Daily Task</option>
                    <option value="Assign by BM Sir">Assign by BM Sir</option>
                    <option value="LM Sir">LM Sir</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Select Configured Task</label>
                <select
                  value={formTaskId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setFormTaskId(id);
                    const found = tasks.find((t) => t.id === id);
                    if (found) {
                      setFormTaskType(found.defaultType);
                      setFormActualMins(found.allowedMins);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} (Max: {t.maxPoints} pts | Allowed: {t.allowedMins} mins)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Work Received</label>
                  <input
                    type="number"
                    min="0"
                    value={formReceived}
                    onChange={(e) => setFormReceived(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Work Done</label>
                  <input
                    type="number"
                    min="0"
                    value={formDone}
                    onChange={(e) => setFormDone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Actual Time (Mins)</label>
                  <input
                    type="number"
                    min="1"
                    value={formActualMins}
                    onChange={(e) => setFormActualMins(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="Completed">Completed</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Pending">Pending</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Task Start Time</label>
                  <input
                    type="time"
                    value={formShiftStart}
                    onChange={(e) => setFormShiftStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Task End Time</label>
                  <input
                    type="time"
                    value={formShiftEnd}
                    onChange={(e) => setFormShiftEnd(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks / Notes</label>
                <textarea
                  rows="2"
                  placeholder="Enter file details, client/vendor name, or delay reason..."
                  value={formRemarks}
                  onChange={(e) => setFormRemarks(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <button
                type="submit"
                className="w-full sm:w-auto px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-sm shadow transition"
              >
                Submit Daily Entry
              </button>
            </form>

            {/* Live Calculation Preview */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm h-fit space-y-3">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Calculator className="w-4 h-4 text-indigo-600" /> Live Score Preview
              </h3>
              {livePreviewCalc && (
                <>
                  <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-100">
                    <p className="text-xs text-indigo-700 font-medium">Estimated Net Points</p>
                    <p className="text-2xl font-bold text-indigo-900 mt-0.5">
                      {livePreviewCalc.netPoints}{' '}
                      <span className="text-xs font-normal text-indigo-600">
                        / {selectedTaskObj?.maxPoints} max
                      </span>
                    </p>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    {livePreviewCalc.steps.map((step, i) => (
                      <p key={i}>{step}</p>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: MASTER SHEET */}
        {activeTab === 'master' && (
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Master Performance Sheet</h2>
                <p className="text-xs text-slate-500">Complete audit-ready log with automatic point & penalty calculations</p>
              </div>
              <button
                onClick={exportCsv}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 shadow-sm"
              >
                <Download className="w-4 h-4" /> Export CSV / Excel
              </button>
            </div>

            {/* Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
              {user.role === 'Admin' && (
                <select
                  value={filterEmail}
                  onChange={(e) => setFilterEmail(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="ALL">All Employees</option>
                  {uniqueEmails.map((em) => (
                    <option key={em} value={em}>{em}</option>
                  ))}
                </select>
              )}
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="ALL">All Task Types</option>
                <option value="Daily Task">Daily Task</option>
                <option value="Assign by BM Sir">Assign by BM Sir</option>
                <option value="LM Sir">LM Sir</option>
                <option value="Other">Other</option>
              </select>
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="p-2.5 rounded-tl-lg">ID / Timestamp</th>
                    <th className="p-2.5">Employee</th>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Type & Task</th>
                    <th className="p-2.5 text-center">Done / Recv</th>
                    <th className="p-2.5 text-center">Time (Act/Allw)</th>
                    <th className="p-2.5 text-right">Base</th>
                    <th className="p-2.5 text-right">Penalty</th>
                    <th className="p-2.5 text-right">Net Pts</th>
                    <th className="p-2.5 rounded-tr-lg">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredMasterEntries.map((e) => {
                    const c = calculateEntryScore(e);
                    return (
                      <tr key={e.id} className="hover:bg-slate-50">
                        <td className="p-2.5">
                          <div className="font-bold text-slate-800">{e.id}</div>
                          <div className="text-[10px] text-slate-400">{e.timestamp}</div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-medium text-slate-800">{e.employeeName}</div>
                          <div className="text-[10px] text-slate-500">{e.employeeEmail}</div>
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <div>Task: {e.taskDate}</div>
                          <div className="text-[10px] text-slate-400">Done: {e.completionDate}</div>
                        </td>
                        <td className="p-2.5">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-medium mb-0.5">
                            {e.taskType}
                          </span>
                          <div className="font-medium text-slate-800">{e.taskName}</div>
                          {e.remarks && <div className="text-[10px] text-slate-500 italic">{e.remarks}</div>}
                        </td>
                        <td className="p-2.5 text-center font-semibold">
                          {e.done} / {e.received}
                        </td>
                        <td className="p-2.5 text-center">
                          <span className={e.actualMins > e.allowedMins ? 'text-amber-600 font-bold' : 'text-slate-700'}>
                            {e.actualMins}m
                          </span>{' '}
                          / {e.allowedMins}m
                        </td>
                        <td className="p-2.5 text-right">{c.baseEarned}</td>
                        <td className="p-2.5 text-right text-amber-600">-{c.timePenalty}</td>
                        <td className="p-2.5 text-right font-bold text-indigo-700">{c.netPoints}</td>
                        <td className="p-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              e.status === 'Completed'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-700'
                            }`}
                          >
                            {e.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredMasterEntries.length === 0 && (
                    <tr>
                      <td colSpan="10" className="p-6 text-center text-slate-400">
                        No entries match the current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: ADMIN & TWICE-WEEKLY MISTAKE AUDIT */}
        {activeTab === 'admin' && (
          <div className="space-y-6">
            {user.role !== 'Admin' ? (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center max-w-lg mx-auto">
                <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto mb-2" />
                <h3 className="text-sm font-bold text-slate-900">Admin Access Required</h3>
                <p className="text-xs text-slate-600 mt-1">
                  You are currently logged in as <strong>Employee</strong>. Click <strong>Switch ID</strong> in the top right and sign in with role <strong>Admin</strong> (PIN: <code>{settings.adminPin}</code>) to configure tasks, point weights, Google Sheets sync, and twice-weekly mistake audits.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Task & Point Configuration */}
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
                  <h2 className="text-sm font-bold text-slate-900">1. Configure Tasks, Max Points & Allowed Time</h2>
                  <form onSubmit={handleAddTask} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <input
                      type="text"
                      placeholder="New Task Title"
                      value={newTaskName}
                      onChange={(e) => setNewTaskName(e.target.value)}
                      className="sm:col-span-2 px-3 py-2 rounded border border-slate-300 text-xs"
                      required
                    />
                    <select
                      value={newTaskType}
                      onChange={(e) => setNewTaskType(e.target.value)}
                      className="px-3 py-2 rounded border border-slate-300 text-xs bg-white"
                    >
                      <option value="Daily Task">Daily Task</option>
                      <option value="Assign by BM Sir">Assign by BM Sir</option>
                      <option value="LM Sir">LM Sir</option>
                      <option value="Other">Other</option>
                    </select>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        placeholder="Max Pts"
                        value={newTaskPoints}
                        onChange={(e) => setNewTaskPoints(e.target.value)}
                        className="w-1/2 px-2.5 py-2 rounded border border-slate-300 text-xs"
                        required
                      />
                      <input
                        type="number"
                        placeholder="Mins"
                        value={newTaskMins}
                        onChange={(e) => setNewTaskMins(e.target.value)}
                        className="w-1/2 px-2.5 py-2 rounded border border-slate-300 text-xs"
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      className="sm:col-span-2 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded"
                    >
                      + Add Task Rule
                    </button>
                  </form>

                  <div className="divide-y divide-slate-200 max-h-64 overflow-y-auto">
                    {tasks.map((t) => (
                      <div key={t.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold text-slate-800">{t.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {t.defaultType} • <strong>{t.maxPoints} pts</strong> • {t.allowedMins} mins allowed
                          </p>
                        </div>
                        <button
                          onClick={() => handleDeleteTask(t.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                          title="Remove Task"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Twice-Weekly Mistake Audit */}
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
                  <h2 className="text-sm font-bold text-slate-900">2. Twice-Weekly Mistake Audit Deduction</h2>
                  <form onSubmit={handleAddAudit} className="space-y-2.5 bg-rose-50/60 p-3.5 rounded-lg border border-rose-200">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={auditDate}
                        onChange={(e) => setAuditDate(e.target.value)}
                        className="px-3 py-2 rounded border border-slate-300 text-xs bg-white"
                        required
                      />
                      <select
                        value={auditCycle}
                        onChange={(e) => setAuditCycle(e.target.value)}
                        className="px-3 py-2 rounded border border-slate-300 text-xs bg-white"
                      >
                        <option value="Cycle 1 (Mon–Wed)">Cycle 1 (Mon–Wed)</option>
                        <option value="Cycle 2 (Thu–Sat)">Cycle 2 (Thu–Sat)</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="email"
                        placeholder="Employee Email"
                        value={auditEmail}
                        onChange={(e) => setAuditEmail(e.target.value)}
                        className="col-span-2 px-3 py-2 rounded border border-slate-300 text-xs bg-white"
                        required
                      />
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        placeholder="Penalty Pts"
                        value={auditPenalty}
                        onChange={(e) => setAuditPenalty(e.target.value)}
                        className="px-3 py-2 rounded border border-slate-300 text-xs bg-white"
                        required
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Mistake / Error Description"
                      value={auditDesc}
                      onChange={(e) => setAuditDesc(e.target.value)}
                      className="w-full px-3 py-2 rounded border border-slate-300 text-xs bg-white"
                      required
                    />
                    <button
                      type="submit"
                      className="w-full py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded"
                    >
                      Record Mistake Deduction
                    </button>
                  </form>

                  <div className="divide-y divide-slate-200 max-h-48 overflow-y-auto">
                    {audits.map((a) => (
                      <div key={a.id} className="py-2 text-xs flex justify-between items-start gap-2">
                        <div>
                          <span className="font-bold text-rose-700">-{a.penaltyPoints} pts</span>{' '}
                          <span className="text-slate-700 font-medium">({a.employeeEmail})</span>
                          <p className="text-[11px] text-slate-500">{a.auditDate} • {a.cycle} — {a.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Shift & Google Sheets Integration Settings */}
                <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> 3. Shift Hours, Admin PIN & Optional Google Sheet Sync
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Shift Start</label>
                      <input
                        type="time"
                        value={settings.shiftStart}
                        onChange={(e) => setSettings({ ...settings, shiftStart: e.target.value })}
                        className="w-full px-3 py-2 rounded border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Shift End</label>
                      <input
                        type="time"
                        value={settings.shiftEnd}
                        onChange={(e) => setSettings({ ...settings, shiftEnd: e.target.value })}
                        className="w-full px-3 py-2 rounded border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Admin PIN</label>
                      <input
                        type="text"
                        value={settings.adminPin}
                        onChange={(e) => setSettings({ ...settings, adminPin: e.target.value })}
                        className="w-full px-3 py-2 rounded border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Google Apps Script Web App URL</label>
                      <input
                        type="url"
                        placeholder="https://script.google.com/macros/s/.../exec"
                        value={settings.appsScriptUrl}
                        onChange={(e) => setSettings({ ...settings, appsScriptUrl: e.target.value })}
                        className="w-full px-3 py-2 rounded border border-slate-300"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
