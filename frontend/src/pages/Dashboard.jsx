import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';

const statusCards = [
  { label: 'Work Items', key: 'userStories', icon: '📝', path: '/ado', tone: 'brand',   hint: 'From Azure DevOps' },
  { label: 'Documents', key: 'documents',    icon: '📄', path: '/documents', tone: 'accent', hint: 'Uploaded artifacts' },
  { label: 'Scripts',   key: 'generatedScripts', icon: '⚡', path: '/plan', tone: 'amber', hint: 'Generated so far' },
  { label: 'Reports',   key: 'reports',      icon: '📈', path: '/reports', tone: 'emerald', hint: 'Test runs archived' }
];

const actionButtons = [
  { label: 'Page Crawl',        icon: '🕷️', path: '/crawl',   desc: 'Crawl once and cache DOM context',           tone: 'brand' },
  { label: 'Plan UI Automation',icon: '📋', path: '/plan',    desc: 'Use crawl cache to plan pages & elements',   tone: 'accent' },
  { label: 'Execute Tests',     icon: '▶️', path: '/execute', desc: 'Run across Chromium, Firefox, WebKit',       tone: 'emerald' },
  { label: 'Self-Heal',         icon: '🔧', path: '/heal',    desc: 'Fix broken selectors automatically',         tone: 'sky' },
  { label: 'Analyze',           icon: '🔍', path: '/reports', desc: 'Inspect runs, flakiness & heal history',     tone: 'amber' },
  { label: 'Settings',          icon: '⚙️', path: '/settings',desc: 'ADO, credentials, model preferences',        tone: 'ink' }
];

const toneToStyle = {
  brand:   'from-brand-500/10 to-brand-500/0 text-brand-700 ring-brand-200',
  accent:  'from-accent-500/10 to-accent-500/0 text-accent-700 ring-accent-200',
  amber:   'from-amber-400/15 to-amber-400/0 text-amber-700 ring-amber-200',
  emerald: 'from-emerald-400/15 to-emerald-400/0 text-emerald-700 ring-emerald-200',
  sky:     'from-sky-400/15 to-sky-400/0 text-sky-700 ring-sky-200',
  ink:     'from-slate-400/15 to-slate-400/0 text-slate-700 ring-slate-200'
};

const Dashboard = () => {
  const { state } = useApp();

  const getCount = (key) => {
    const val = state[key];
    if (Array.isArray(val)) return val.length;
    if (typeof val === 'object' && val !== null) return Object.keys(val).length;
    return 0;
  };

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* ---------- Hero ---------- */}
      <section className="gradient-border overflow-hidden">
        <div className="relative p-8 bg-brand-soft rounded-[0.85rem]">
          <div className="absolute -top-10 -right-10 h-52 w-52 rounded-full bg-brand-gradient opacity-20 blur-3xl pointer-events-none" />
          <div className="relative flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="chip-brand">
                  <span className="status-dot bg-brand-600 animate-pulse" />
                  AI-powered
                </span>
                <span className="chip-success">
                  <span className="status-dot bg-emerald-500" />
                  Self-healing
                </span>
              </div>
              <h1 className="text-3xl md:text-[34px] font-bold text-slate-900 tracking-tight">
                Welcome back
                <span className="inline-block ml-2 animate-floatY">👋</span>
              </h1>
              <p className="text-slate-600 mt-2 max-w-xl leading-relaxed">
                Crawl pages, plan automation from DOM-aware RAG, generate Playwright tests, and let the agent heal failures — all from one workspace.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/crawl" className="btn-primary">
                🕷️ Start a Crawl
              </Link>
              <Link to="/plan" className="btn-secondary">
                📋 Plan Automation
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Status Tiles ---------- */}
      <section>
        <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3">At a glance</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {statusCards.map((card) => {
            const count = getCount(card.key);
            return (
              <Link
                key={card.key}
                to={card.path}
                className={`card card-hover p-5 relative overflow-hidden bg-gradient-to-br ${toneToStyle[card.tone]} ring-1`}
              >
                <div className="absolute -right-6 -top-6 text-7xl opacity-[0.07] select-none">
                  {card.icon}
                </div>
                <div className="relative flex items-start justify-between">
                  <span className="text-2xl">{card.icon}</span>
                  <span className="text-3xl font-bold tracking-tight">{count}</span>
                </div>
                <div className="relative mt-3">
                  <p className="text-sm font-semibold">{card.label}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{card.hint}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* ---------- Quick Actions ---------- */}
      <section>
        <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3">Quick actions</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {actionButtons.map((action, idx) => (
            <Link
              key={action.label}
              to={action.path}
              className="card card-hover p-5 group relative overflow-hidden"
              style={{ animationDelay: `${idx * 40}ms` }}
            >
              <div className="flex items-start gap-4">
                <div className={`h-11 w-11 shrink-0 rounded-xl bg-gradient-to-br flex items-center justify-center text-xl
                                 ${toneToStyle[action.tone]} ring-1`}>
                  <span className="group-hover:scale-110 transition-transform">{action.icon}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-slate-900 flex items-center justify-between gap-2">
                    <span>{action.label}</span>
                    <span className="text-slate-300 group-hover:text-brand-500 group-hover:translate-x-0.5 transition-all">→</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{action.desc}</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* ---------- Recent Activity ---------- */}
      <section>
        <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3">Recent activity</h2>
        <div className="card p-6">
          {state.executionResults ? (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    state.executionResults.status === 'passed' ? 'bg-emerald-500' : 'bg-red-500'
                  } animate-pulse`}
                />
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    Last execution · <span className="capitalize">{state.executionResults.status}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Duration {state.executionResults.duration ?? '—'} ms
                  </div>
                </div>
              </div>
              <Link to="/reports" className="text-sm text-brand-600 hover:text-brand-700 font-medium">
                View details →
              </Link>
            </div>
          ) : (
            <EmptyState />
          )}
        </div>
      </section>
    </div>
  );
};

const EmptyState = () => (
  <div className="flex flex-col items-center text-center py-6">
    <div className="h-14 w-14 rounded-full bg-brand-soft flex items-center justify-center text-2xl mb-3 animate-floatY">
      🧭
    </div>
    <p className="text-sm font-medium text-slate-800">Nothing has run yet</p>
    <p className="text-xs text-slate-500 mt-1 max-w-sm">
      Start by saving a crawl, planning automation, or connecting to Azure DevOps.
      Your recent runs will appear here.
    </p>
    <div className="mt-4 flex gap-2">
      <Link to="/crawl" className="btn-primary">Start a crawl</Link>
      <Link to="/ado" className="btn-secondary">Connect ADO</Link>
    </div>
  </div>
);

export default Dashboard;
