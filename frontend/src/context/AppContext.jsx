import { createContext, useContext, useEffect, useReducer } from 'react';
import { adoService } from '../services/api';

const AppContext = createContext(null);

const initialState = {
  // ADO
  adoConnected: false,
  adoConfig: null, // { organization, project, apiVersion } — populated once we auto-connect
  userStories: [],
  selectedStory: null,

  // Documents
  documents: [],
  parsedDocument: null,

  // Automation
  automationPlan: null,
  generatedScripts: {},
  savedScriptPaths: {}, // { 'playwright': '/path/to/script.js' }
  scriptPathForExecution: null,
  activeJob: null,

  // Execution
  executionResults: null,
  executionLogs: [],

  // Self-Healing
  healingSuggestions: null,
  unhealedFailure: null,  // Auto-populated from failed executions

  // Reports
  reports: [],
  activeReport: null,

  // Crawl-first flow
  crawlContext: null,

  // UI
  loading: false,
  error: null,
  sidebarOpen: true
};

const reducer = (state, action) => {
  switch (action.type) {
    case 'SET_LOADING':
      return { ...state, loading: action.payload, error: null };
    case 'SET_ERROR':
      return { ...state, error: action.payload, loading: false };
    case 'CLEAR_ERROR':
      return { ...state, error: null };

    // ADO
    case 'SET_ADO_CONNECTED':
      return { ...state, adoConnected: action.payload };
    case 'SET_ADO_CONFIG':
      return { ...state, adoConfig: action.payload };
    case 'SET_USER_STORIES':
      return { ...state, userStories: action.payload };
    case 'SET_SELECTED_STORY':
      return { ...state, selectedStory: action.payload };

    // Documents
    case 'SET_DOCUMENTS':
      return { ...state, documents: action.payload };
    case 'ADD_DOCUMENT':
      return { ...state, documents: [...state.documents, action.payload] };
    case 'SET_PARSED_DOCUMENT':
      return { ...state, parsedDocument: action.payload };

    // Automation
    case 'SET_AUTOMATION_PLAN':
      return { ...state, automationPlan: action.payload };
    case 'SET_GENERATED_SCRIPTS':
      return { ...state, generatedScripts: action.payload };
    case 'SET_SAVED_SCRIPT_PATH':
      return { 
        ...state, 
        savedScriptPaths: { 
          ...state.savedScriptPaths, 
          [action.payload.scriptType]: action.payload.scriptPath 
        } 
      };
    case 'SET_SCRIPT_PATH_FOR_EXECUTION':
      return { ...state, scriptPathForExecution: action.payload };
    case 'SET_ACTIVE_JOB':
      return { ...state, activeJob: action.payload };

    // Execution
    case 'SET_EXECUTION_RESULTS':
      return { ...state, executionResults: action.payload };
    case 'SET_EXECUTION_LOGS':
      return { ...state, executionLogs: action.payload };

    // Self-Healing
    case 'SET_HEALING_SUGGESTIONS':
      return { ...state, healingSuggestions: action.payload };
    case 'SET_UNHEALED_FAILURE':
      return { ...state, unhealedFailure: action.payload };
    case 'CLEAR_UNHEALED_FAILURE':
      return { ...state, unhealedFailure: null };

    // Reports
    case 'SET_REPORTS':
      return { ...state, reports: action.payload };
    case 'SET_ACTIVE_REPORT':
      return { ...state, activeReport: action.payload };

    // Crawl-first flow
    case 'SET_CRAWL_CONTEXT':
      return { ...state, crawlContext: action.payload };

    // UI
    case 'TOGGLE_SIDEBAR':
      return { ...state, sidebarOpen: !state.sidebarOpen };

    default:
      return state;
  }
};

export const AppProvider = ({ children }) => {
  const [state, dispatch] = useReducer(reducer, initialState);

  // Auto-connect to ADO on app load using saved settings.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await adoService.getStatus();
        const data = response.data?.data;
        if (!data || cancelled) return;
        if (data.configured && data.connected) {
          dispatch({ type: 'SET_ADO_CONNECTED', payload: true });
          dispatch({
            type: 'SET_ADO_CONFIG',
            payload: {
              organization: data.organization,
              project: data.project,
              apiVersion: data.apiVersion
            }
          });
        } else {
          dispatch({ type: 'SET_ADO_CONNECTED', payload: false });
        }
      } catch {
        dispatch({ type: 'SET_ADO_CONNECTED', payload: false });
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <AppContext.Provider value={{ state, dispatch }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within AppProvider');
  }
  return context;
};

export default AppContext;
