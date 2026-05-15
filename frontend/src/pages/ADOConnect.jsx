import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { adoService } from '../services/api';

const ALL_TYPES = ['User Story', 'Issue', 'Product Backlog Item', 'Feature', 'Task', 'Bug'];

const ADOConnect = () => {
  const { state, dispatch } = useApp();
  const [connecting, setConnecting] = useState(false);
  const [loadingStories, setLoadingStories] = useState(false);
  const [selectedTypes, setSelectedTypes] = useState(ALL_TYPES);

  // Auto-load work items once ADO is connected (either from saved settings at
  // app boot, or after the user clicks Connect).
  useEffect(() => {
    if (state.adoConnected && state.userStories.length === 0 && !loadingStories) {
      loadStories(selectedTypes);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.adoConnected]);

  const handleConnect = async () => {
    setConnecting(true);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      await adoService.testConnection();
      dispatch({ type: 'SET_ADO_CONNECTED', payload: true });
      await loadStories(selectedTypes);
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Failed to connect to ADO' });
      dispatch({ type: 'SET_ADO_CONNECTED', payload: false });
    } finally {
      setConnecting(false);
    }
  };

  const loadStories = async (types) => {
    setLoadingStories(true);
    try {
      const response = await adoService.getUserStories(types || selectedTypes);
      dispatch({ type: 'SET_USER_STORIES', payload: response.data.data.stories });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: 'Failed to load work items' });
    } finally {
      setLoadingStories(false);
    }
  };

  const toggleType = (type) => {
    const next = selectedTypes.includes(type)
      ? selectedTypes.filter((t) => t !== type)
      : [...selectedTypes, type];
    setSelectedTypes(next);
    if (state.adoConnected) loadStories(next);
  };

  const typeBadgeClass = (type) => {
    switch (type) {
      case 'User Story': return 'bg-indigo-100 text-indigo-700';
      case 'Issue': return 'bg-amber-100 text-amber-700';
      case 'Bug': return 'bg-red-100 text-red-700';
      case 'Task': return 'bg-sky-100 text-sky-700';
      case 'Feature': return 'bg-purple-100 text-purple-700';
      case 'Product Backlog Item': return 'bg-emerald-100 text-emerald-700';
      default: return 'bg-gray-100 text-gray-700';
    }
  };

  const selectStory = async (story) => {
    try {
      const response = await adoService.getUserStory(story.id);
      dispatch({ type: 'SET_SELECTED_STORY', payload: response.data.data });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: 'Failed to load story details' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Azure DevOps</h1>
          <p className="text-gray-500 mt-1">Connect to ADO and browse User Stories, Issues, Tasks, Bugs, PBIs, and Features</p>
        </div>
        <button
          type="button"
          onClick={handleConnect}
          disabled={connecting}
          title={
            state.adoConnected
              ? 'Re-checks saved org/project/PAT against Azure DevOps and reloads work items. Use “Refresh” below if you only need to reload the list.'
              : 'Validate settings and load work items from Azure DevOps.'
          }
          className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50 transition-colors"
        >
          {connecting ? 'Verifying…' : state.adoConnected ? 'Test connection again' : 'Connect to ADO'}
        </button>
      </div>

      {/* Work-item type filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="text-sm text-gray-700">Include work item types:</div>
          <div className="flex flex-wrap gap-2">
            {ALL_TYPES.map((t) => {
              const active = selectedTypes.includes(t);
              return (
                <button
                  key={t}
                  onClick={() => toggleType(t)}
                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                    active ? `${typeBadgeClass(t)} border-transparent` : 'bg-white text-gray-500 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  {active ? '✓ ' : ''}{t}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Work Items List */}
      <div className="bg-white rounded-xl border border-gray-200">
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
          <h2 className="font-semibold text-gray-800">Work Items ({state.userStories.length})</h2>
          {state.adoConnected && (
            <button onClick={() => loadStories()} disabled={loadingStories} className="text-sm text-brand-600 hover:text-brand-700">
              {loadingStories ? 'Loading...' : '🔄 Refresh'}
            </button>
          )}
        </div>

        {state.userStories.length === 0 ? (
          <div className="p-12 text-center text-gray-400">
            <p className="text-4xl mb-3">📝</p>
            <p>No work items loaded. Connect to ADO first.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {state.userStories.map((story) => (
              <div
                key={story.id}
                onClick={() => selectStory(story)}
                className={`px-6 py-4 cursor-pointer hover:bg-gray-50 transition-colors ${
                  state.selectedStory?.id === story.id ? 'bg-brand-50 border-l-4 border-brand-500' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${typeBadgeClass(story.type)}`}>
                        {story.type || 'Unknown'}
                      </span>
                      <span className="text-xs font-mono text-gray-400">#{story.id}</span>
                    </div>
                    <h3 className="font-medium text-gray-800 mt-1">{story.title}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-xs px-2 py-1 rounded-full ${
                      story.state === 'Active' || story.state === 'Doing' ? 'bg-blue-100 text-blue-700' :
                      story.state === 'Closed' || story.state === 'Done' ? 'bg-gray-100 text-gray-700' :
                      story.state === 'To Do' || story.state === 'New' ? 'bg-amber-100 text-amber-700' :
                      'bg-green-100 text-green-700'
                    }`}>
                      {story.state}
                    </span>
                    <span className="text-xs text-gray-400">{story.assignedTo}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Story Details Panel */}
      {state.selectedStory && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="font-semibold text-gray-800 mb-4">Story Details</h2>
          <div className="space-y-3 text-sm">
            <div><strong>Title:</strong> {state.selectedStory.title}</div>
            <div><strong>State:</strong> {state.selectedStory.state}</div>
            <div><strong>Assigned To:</strong> {state.selectedStory.assignedTo}</div>
            {state.selectedStory.description && (
              <div>
                <strong>Description:</strong>
                <div className="mt-1 p-3 bg-gray-50 rounded text-gray-600" dangerouslySetInnerHTML={{ __html: state.selectedStory.description }} />
              </div>
            )}
            {state.selectedStory.acceptanceCriteria && (
              <div>
                <strong>Acceptance Criteria:</strong>
                <div className="mt-1 p-3 bg-green-50 rounded text-gray-600" dangerouslySetInnerHTML={{ __html: state.selectedStory.acceptanceCriteria }} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ADOConnect;
