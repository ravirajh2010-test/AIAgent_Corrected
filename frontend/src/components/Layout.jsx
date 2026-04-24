import { Outlet, NavLink, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';

const navSections = [
  {
    label: 'Overview',
    items: [
      { path: '/', label: 'Dashboard', icon: '📊' }
    ]
  },
  {
    label: 'Inputs',
    items: [
      { path: '/ado', label: 'Azure DevOps', icon: '🔗' },
      { path: '/documents', label: 'Documents', icon: '📄' }
    ]
  },
  {
    label: 'Build',
    items: [
      { path: '/crawl', label: 'Page Crawler', icon: '🕷️' },
      { path: '/plan', label: 'Plan Automation', icon: '📋' }
    ]
  },
  {
    label: 'Run',
    items: [
      { path: '/execute', label: 'Execute Tests', icon: '▶️' },
      { path: '/heal', label: 'Self-Heal', icon: '🔧' }
    ]
  },
  {
    label: 'Output',
    items: [
      { path: '/reports', label: 'Reports', icon: '📈' },
      { path: '/settings', label: 'Settings', icon: '⚙️' }
    ]
  }
];

const BrandMark = ({ compact }) => (
  <div className="flex items-center gap-3">
    <div
      className="relative h-9 w-9 rounded-xl bg-brand-gradient flex items-center justify-center"
      style={{ boxShadow: '0 0 0 1px rgb(99 102 241 / 0.35), 0 8px 24px -6px rgb(99 102 241 / 0.35)' }}
    >
      <span className="text-white text-lg font-bold drop-shadow-sm">QA</span>
      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
    </div>
    {!compact && (
      <div className="leading-tight">
        <div className="text-white font-semibold tracking-tight">QA Agent</div>
        <div className="text-[11px] text-slate-400 font-medium">AI Test Automation</div>
      </div>
    )}
  </div>
);

const Layout = () => {
  const { state, dispatch } = useApp();
  const location = useLocation();

  // Lookup the human-readable page title for the topbar
  const currentItem = navSections
    .flatMap((s) => s.items)
    .find((it) => it.path === location.pathname) || { label: 'AI QA Automation Platform' };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50">
      {/* ---------- Sidebar ---------- */}
      <aside
        className={`${state.sidebarOpen ? 'w-64' : 'w-[72px]'} bg-slate-950 text-slate-100
                    flex flex-col transition-all duration-300 relative`}
      >
        {/* Glow accent */}
        <div className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-brand-500/40 via-transparent to-accent-500/40 pointer-events-none" />

        <div className="px-4 py-5 border-b border-white/5 flex items-center justify-between">
          <BrandMark compact={!state.sidebarOpen} />
          <button
            onClick={() => dispatch({ type: 'TOGGLE_SIDEBAR' })}
            className="text-slate-400 hover:text-white hover:bg-white/5 p-1.5 rounded-md transition-colors"
            aria-label={state.sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {state.sidebarOpen ? '◀' : '▶'}
          </button>
        </div>

        <nav className="flex-1 py-3 px-2 overflow-y-auto scrollbar-thin">
          {navSections.map((section) => (
            <div key={section.label} className="mb-2">
              {state.sidebarOpen && (
                <div className="px-3 pt-3 pb-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  {section.label}
                </div>
              )}
              {section.items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  title={!state.sidebarOpen ? item.label : undefined}
                  className={({ isActive }) =>
                    `group relative flex items-center ${state.sidebarOpen ? 'px-3' : 'justify-center px-0'}
                     py-2.5 rounded-lg text-sm transition-all mb-0.5
                     ${isActive
                       ? 'bg-gradient-to-r from-brand-600/90 to-accent-600/60 text-white shadow-md'
                       : 'text-slate-300 hover:bg-white/5 hover:text-white'}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-white/90" />
                      )}
                      <span className={`text-lg ${isActive ? 'drop-shadow' : 'opacity-90'}`}>
                        {item.icon}
                      </span>
                      {state.sidebarOpen && (
                        <span className="ml-3 font-medium">{item.label}</span>
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* Sidebar footer */}
        <div className="border-t border-white/5 px-3 py-3">
          {state.sidebarOpen ? (
            <div className="flex items-center gap-2.5 px-2 py-2 rounded-lg bg-white/5">
              <div className="h-8 w-8 rounded-full bg-gradient-to-br from-accent-500 to-brand-500 flex items-center justify-center text-white text-xs font-bold">
                RJ
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-white truncate">Local Workspace</div>
                <div className="text-[10px] text-slate-400">v1.0 · dev</div>
              </div>
            </div>
          ) : (
            <div className="h-8 w-8 mx-auto rounded-full bg-gradient-to-br from-accent-500 to-brand-500 flex items-center justify-center text-white text-[10px] font-bold">
              RJ
            </div>
          )}
        </div>
      </aside>

      {/* ---------- Main ---------- */}
      <main className="flex-1 overflow-y-auto scrollbar-thin">
        {/* Background mesh */}
        <div className="bg-mesh">
          {/* Top Bar */}
          <header className="glass border-b border-slate-200/60 px-6 py-3.5 flex items-center justify-between sticky top-0 z-20">
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="text-[17px] font-semibold text-slate-900 tracking-tight truncate">
                {currentItem.label}
              </h2>
              <span className="hidden md:inline-flex chip-neutral">
                <span className="status-dot bg-emerald-500 animate-pulse" />
                <span>Local · Playwright</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <ADOChip connected={state.adoConnected} />
              <a
                href="http://localhost:3001/health"
                target="_blank"
                rel="noreferrer"
                className="chip-neutral hover:border-slate-300 transition-colors"
                title="Backend health"
              >
                <span className="status-dot bg-emerald-500" />
                API
              </a>
            </div>
          </header>

          {/* Error / success banner */}
          {state.error && (
            <div
              className={`mx-6 mt-4 px-4 py-3 rounded-lg flex justify-between items-start animate-fadeInUp ${
                typeof state.error === 'object' && state.error.success
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border border-red-200 text-red-800'
              }`}
            >
              <span className="text-sm leading-relaxed pr-4">
                {typeof state.error === 'object' ? state.error.message : state.error}
              </span>
              <button
                onClick={() => dispatch({ type: 'CLEAR_ERROR' })}
                className="text-current/70 hover:text-current transition-colors"
                aria-label="Dismiss"
              >
                ✕
              </button>
            </div>
          )}

          {/* Page body */}
          <div className="p-6 animate-fadeInUp">
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  );
};

const ADOChip = ({ connected }) => (
  <span className={connected ? 'chip-success' : 'chip-neutral'} title={connected ? 'Azure DevOps connected' : 'Azure DevOps not connected'}>
    <span className={`status-dot ${connected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
    ADO {connected ? 'Connected' : 'Offline'}
  </span>
);

export default Layout;
