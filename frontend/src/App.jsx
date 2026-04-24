import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import ADOConnect from './pages/ADOConnect';
import DocumentUpload from './pages/DocumentUpload';
import AutomationPlan from './pages/AutomationPlan';
import ScriptGeneration from './pages/ScriptGeneration';
import TestExecution from './pages/TestExecution';
import SelfHeal from './pages/SelfHeal';
import Reports from './pages/Reports';
import PageCrawler from './pages/PageCrawler';
import Settings from './pages/Settings';

const App = () => {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/ado" element={<ADOConnect />} />
            <Route path="/documents" element={<DocumentUpload />} />
            <Route path="/plan" element={<AutomationPlan />} />
            <Route path="/generate" element={<ScriptGeneration />} />
            <Route path="/execute" element={<TestExecution />} />
            <Route path="/heal" element={<SelfHeal />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/crawl" element={<PageCrawler />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
};

export default App;
