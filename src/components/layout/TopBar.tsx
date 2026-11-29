import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Bell,
  LogOut,
  Settings,
  CreditCard,
  ChevronDown,
  Building2,
  Menu,
  Plus,
  FolderKanban,
  Calculator,
  Check,
  RefreshCw,
  Sparkles
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';

export const TopBar: React.FC = () => {
  const {
    currentPage,
    globalSearch,
    setGlobalSearch,
    setIsPricingModalOpen,
    setIsNewProjectModalOpen,
    notifications,
    setIsNotificationsOpen,
    setIsMobileMenuOpen,
    setCurrentPage,
    workspaceMode,
    setWorkspaceMode,
    setIsGenericQuoteModalOpen,
    projects,
    selectedProjectId,
    openProjectDetail,
    switchWorkspaceAndOpenProject
  } = useApp();

  const {
    user,
    profile,
    organization,
    currentUser,
    accessibleWorkspaces,
    hasPersonalOrganization,
    isDemoMode,
    signOut,
    daysRemaining,
    trialStatus,
    refreshWorkspaces
  } = useAuth();

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);
  const [refreshingWs, setRefreshingWs] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = notifications.filter(n => !n.read).length;

  const displayName = profile?.full_name || currentUser?.fullName || 'Studio Owner';
  const userEmail = user?.email || currentUser?.email || '';
  const studioName = organization?.name || currentUser?.studioName || 'My Studio';
  const activeRole = profile?.role || currentUser?.role || 'owner';

  const selectedProject = projects.find(p => p.id === selectedProjectId);

  const getPageTitle = () => {
    switch (currentPage) {
      case 'overview': return 'Overview';
      case 'projects': return 'Projects';
      case 'clients': return 'Clients';
      case 'leads': return 'Leads';
      case 'quotations': return 'Quotations';
      case 'change-requests': return 'Change Requests';
      case 'site-controls': return 'Site Bills';
      case 'client-portal': return 'Client Portal';
      case 'tasks': return 'Tasks';
      case 'documents': return 'Documents';
      case 'vendors': return 'Vendors';
      case 'payments': return 'Payments';
      case 'purchases': return 'Orders';
      case 'expenses': return 'Expenses';
      case 'budget': return 'Budget';
      case 'reports': return 'Reports';
      case 'team': return 'Team';
      case 'management': return 'Analytics';
      case 'branches': return 'Branches';
      case 'approvals': return 'Approvals';
      case 'roles': return 'Permissions';
      case 'export': return 'Export';
      case 'settings': return 'Settings';
      case 'project-detail': return selectedProject ? selectedProject.name : 'Project Workspace';
      case 'calendar': return 'Schedule & Tasks';
      case 'workspace': return 'Workspace';
      default: return 'Overview';
    }
  };

  const handleHeaderAction = () => {
    if (workspaceMode === 'erp') {
      setIsNewProjectModalOpen(true);
    } else {
      setCurrentPage('leads');
    }
  };

  const handleSelectWorkspaceOrProject = async (orgId: string, projectId?: string) => {
    const key = `${orgId}:${projectId || ''}`;
    setSwitchingKey(key);
    try {
      if (isDemoMode) {
        if (projectId) {
          openProjectDetail(projectId, 'Overview');
        } else {
          setCurrentPage('overview');
        }
      } else {
        await switchWorkspaceAndOpenProject(orgId, projectId);
      }
      setIsProfileMenuOpen(false);
    } catch (err: any) {
      alert(err?.message || 'Unable to switch workspace/project.');
    } finally {
      setSwitchingKey(null);
    }
  };

  const handleRefreshWorkspaces = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDemoMode) return;
    setRefreshingWs(true);
    try {
      await refreshWorkspaces();
    } finally {
      setRefreshingWs(false);
    }
  };

  const workspacesForMenu = isDemoMode
    ? [
        {
          organization_id: 'org-demo-1',
          organization_name: 'Apni Estate Studio (Demo)',
          role: 'owner' as const,
          is_personal: true,
          is_active: true,
          projects: projects.map((p) => ({
            id: p.id,
            name: p.name,
            status: p.status,
            location: p.location
          }))
        }
      ]
    : accessibleWorkspaces.length > 0
    ? accessibleWorkspaces.map((ws) => ({
        ...ws,
        projects:
          ws.organization_id === organization?.id && projects.length > 0
            ? projects.map((p) => ({
                id: p.id,
                name: p.name,
                status: p.status,
                location: p.location
              }))
            : ws.projects
      }))
    : [
        {
          organization_id: organization?.id || 'local-org',
          organization_name: studioName,
          role: activeRole,
          is_personal: true,
          is_active: true,
          projects: projects.map((p) => ({
            id: p.id,
            name: p.name,
            status: p.status,
            location: p.location
          }))
        }
      ];

  return (
    <header className="app-topbar px-3 sm:px-6 flex items-center justify-between sticky top-0 z-20 shrink-0 bg-[#1D4ED8] border-b border-blue-800/60 text-white shadow-xs">
      {/* Left: Mobile Drawer Trigger + Contextual Page Title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className="lg:hidden p-2 -ml-1 rounded-xl text-white hover:bg-white/10 transition-colors cursor-pointer min-h-[42px] min-w-[42px] flex items-center justify-center shrink-0"
          aria-label="Open Navigation Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h1 className="text-sm sm:text-base font-semibold text-white truncate">
            {getPageTitle()}
          </h1>
          {currentPage === 'project-detail' && selectedProject && (
            <p className="text-[11px] text-blue-100 font-editorial italic truncate">
              Client: {selectedProject.client}
            </p>
          )}
        </div>

        {/* Mobile & Tablet Mode Switch Pill */}
        <div className="lg:hidden flex items-center bg-blue-950/70 p-0.5 rounded-lg border border-blue-400/30 ml-1">
          <button
            type="button"
            onClick={() => setWorkspaceMode('erp')}
            className={`px-2 py-1 text-[11px] font-bold rounded-md transition-colors ${
              workspaceMode === 'erp' ? 'bg-amber-400 text-amber-950 shadow-xs' : 'text-amber-200 hover:text-white'
            }`}
          >
            ERP
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceMode('crm')}
            className={`px-2 py-1 text-[11px] font-bold rounded-md transition-colors ${
              workspaceMode === 'crm' ? 'bg-amber-400 text-amber-950 shadow-xs' : 'text-amber-200 hover:text-white'
            }`}
          >
            CRM
          </button>
        </div>
      </div>

      {/* Center: Search Input */}
      <div className="hidden md:flex items-center gap-4 flex-1 max-w-sm mx-4">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-blue-200 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search projects, clients, expenses, BOQs..."
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            className="w-full bg-blue-800/50 hover:bg-blue-800/70 focus:bg-white text-xs text-white focus:text-[#111827] placeholder-blue-200/70 focus:placeholder-slate-400 pl-9 pr-4 py-2 rounded-xl border border-blue-400/30 focus:border-white focus:outline-none focus:ring-2 focus:ring-white/30 transition-all"
          />
          {globalSearch && (
            <button
              onClick={() => setGlobalSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-blue-100 hover:text-white bg-blue-900/70 rounded px-1.5 py-0.5"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Right: Primary Action Button + Controls & Profile Switcher */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {/* Quick Generic Estimator */}
        <button
          onClick={() => setIsGenericQuoteModalOpen(true)}
          title="Open Instant Interior Quotation Estimator"
          className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold transition-colors cursor-pointer"
        >
          <Calculator className="w-3.5 h-3.5" />
          <span>Quote Estimator</span>
        </button>

        {/* Pinned Primary Action Button */}
        <button
          onClick={handleHeaderAction}
          className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-blue-50 text-[#1D4ED8] text-xs font-bold shadow-xs transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{workspaceMode === 'erp' ? 'New Project' : 'New Lead'}</span>
        </button>

        {/* Notifications Icon Button */}
        <button
          onClick={() => setIsNotificationsOpen(true)}
          className="relative p-2 rounded-xl text-blue-100 hover:text-white hover:bg-white/10 transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
          aria-label="Notifications"
        >
          <Bell className="w-4.5 h-4.5" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 min-w-[15px] h-[15px] px-1 bg-rose-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center ring-2 ring-[#1D4ED8]">
              {unreadCount}
            </span>
          )}
        </button>

        {/* Trial / Active Plan Pill */}
        <button
          onClick={() => setIsPricingModalOpen(true)}
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-semibold transition-all cursor-pointer"
        >
          <CreditCard className="w-3.5 h-3.5 text-white" />
          <span>
            {trialStatus === 'active' ? 'Active Plan' : `${daysRemaining}d Trial`}
          </span>
        </button>

        {/* Profile & Multi-Project Switcher Dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
            aria-label="Account and project switcher"
            className="flex items-center gap-1.5 p-1 rounded-xl hover:bg-white/10 transition-colors focus:outline-none cursor-pointer"
          >
            <span className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg bg-white text-[10px] font-bold text-[#1D4ED8] ring-2 ring-white/30">
              <span aria-hidden="true">{displayName.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase()}</span>
              {profile?.avatar_url && <img
                src={profile.avatar_url}
                alt=""
                className="absolute inset-0 h-full w-full rounded-lg object-cover"
                onError={(event) => { event.currentTarget.style.display = 'none'; }}
              />}
            </span>
            <ChevronDown className={`w-3.5 h-3.5 text-blue-200 transition-transform ${isProfileMenuOpen ? 'rotate-180 text-white' : ''}`} />
          </button>

          {/* Dropdown Menu */}
          {isProfileMenuOpen && (
            <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-white rounded-2xl shadow-2xl border border-[#E5E7EB] py-2 z-50 animate-in zoom-in-95 duration-150 text-slate-800">
              {/* Active Account Header */}
              <div className="px-4 py-3 border-b border-gray-100">
                <div className="font-bold text-xs text-[#111827] truncate">{displayName}</div>
                {userEmail && <div className="text-[11px] text-slate-500 truncate mt-0.5">{userEmail}</div>}
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-[#EFF6FF] text-[#1D4ED8] px-2 py-0.5 rounded border border-blue-200 truncate max-w-[160px]">
                    {studioName}
                  </span>
                  <span className="text-[10px] font-semibold capitalize bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                    {activeRole}
                  </span>
                </div>
              </div>

              {/* Workspace & Direct Project Switcher */}
              <div className="py-2 border-b border-gray-100">
                <div className="px-4 pb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Switch Project &amp; Workspace
                  </span>
                  {!isDemoMode && (
                    <button
                      type="button"
                      onClick={handleRefreshWorkspaces}
                      title="Refresh invited projects"
                      className="text-[10px] font-semibold text-[#1D4ED8] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshingWs ? 'animate-spin' : ''}`} />
                      <span>Sync</span>
                    </button>
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto px-2 space-y-1.5">
                  {workspacesForMenu.map((ws) => {
                    const isActiveWs = ws.organization_id === (organization?.id || 'org-demo-1');
                    return (
                      <div
                        key={ws.organization_id}
                        className={`rounded-xl p-1.5 transition-colors ${
                          isActiveWs ? 'bg-blue-50/70 border border-blue-100' : 'bg-slate-50/60 border border-transparent hover:border-slate-200'
                        }`}
                      >
                        {/* Workspace Row */}
                        <button
                          type="button"
                          onClick={() => handleSelectWorkspaceOrProject(ws.organization_id)}
                          disabled={switchingKey !== null}
                          className="w-full px-2 py-1.5 text-left rounded-lg hover:bg-white/80 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Building2 className={`w-3.5 h-3.5 shrink-0 ${isActiveWs ? 'text-[#1D4ED8]' : 'text-slate-400'}`} />
                            <div className="min-w-0">
                              <div className={`text-xs font-bold truncate ${isActiveWs ? 'text-[#1D4ED8]' : 'text-slate-800'}`}>
                                {ws.organization_name}
                              </div>
                              <div className="text-[10px] text-slate-500 capitalize">
                                {ws.is_personal ? 'Your Studio' : 'Invited Collaborator'} • {ws.role}
                              </div>
                            </div>
                          </div>
                          {isActiveWs && <Check className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />}
                        </button>

                        {/* Projects inside this Workspace */}
                        {ws.projects && ws.projects.length > 0 ? (
                          <div className="mt-1 pl-3 space-y-0.5">
                            {ws.projects.map((proj) => {
                              const isCurrentProj = isActiveWs && currentPage === 'project-detail' && selectedProjectId === proj.id;
                              return (
                                <button
                                  key={proj.id}
                                  type="button"
                                  onClick={() => handleSelectWorkspaceOrProject(ws.organization_id, proj.id)}
                                  disabled={switchingKey !== null}
                                  className={`w-full px-2 py-1.5 text-left rounded-lg text-[11px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                    isCurrentProj
                                      ? 'bg-[#1D4ED8] text-white font-bold shadow-2xs'
                                      : 'text-slate-700 hover:bg-white font-medium'
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5 min-w-0">
                                    <FolderKanban className={`w-3 h-3 shrink-0 ${isCurrentProj ? 'text-white' : 'text-blue-500'}`} />
                                    <span className="truncate">{proj.name}</span>
                                  </span>
                                  {isCurrentProj && <Check className="w-3 h-3 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="pl-7 py-1 text-[10px] text-slate-400 italic">
                            No projects in this studio yet
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {!hasPersonalOrganization && !isDemoMode && (
                  <div className="px-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        window.dispatchEvent(new CustomEvent('apni_estate_open_create_studio'));
                      }}
                      className="w-full py-1.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-blue-600" />
                      <span>Create My Own Studio</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Navigation Actions */}
              <div className="py-1">
                <button
                  onClick={() => {
                    setCurrentPage('settings');
                    setIsProfileMenuOpen(false);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 font-medium flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-slate-400" />
                  <span>Studio Settings</span>
                </button>

                <button
                  onClick={() => {
                    setIsPricingModalOpen(true);
                    setIsProfileMenuOpen(false);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 font-medium flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <CreditCard className="w-4 h-4 text-slate-400" />
                  <span>Plans &amp; Invoicing</span>
                </button>
              </div>

              <div className="pt-1 border-t border-gray-100">
                <button
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    signOut();
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-rose-600 hover:bg-rose-50 font-semibold flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
