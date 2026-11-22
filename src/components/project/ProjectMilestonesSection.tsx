// ==============================================================================
// APNI ESTATE INTERIORS - PROJECT MILESTONES & SCHEDULE SECTION
// Visual Calendar Schedule, Stage Progression, Task Checklists (No DPR)
// ==============================================================================

import React, { useState } from 'react';
import {
  Flag,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calendar,
  Layers,
  Edit2,
  Trash2,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronRight,
  Plus
} from 'lucide-react';
import { Milestone, Task, MilestoneStatus, Project } from '../../types';
import { formatDate } from '../../utils/formatters';
import { EmptyState } from '../common/EmptyState';
import { ProgressBar } from '../common/ProgressBar';
import { GanttChart } from './GanttChart';

interface ProjectMilestonesSectionProps {
  project: Project;
  milestones: Milestone[];
  dailyUpdates?: any[]; // Kept optional for backward compatibility if passed
  tasks: Task[];
  activeSubTab: 'timeline' | 'tasks';
  onSubTabChange: (tab: 'timeline' | 'tasks') => void;
  onOpenAddMilestone: () => void;
  onEditMilestone: (milestone: Milestone) => void;
  onDeleteMilestone: (milestoneId: string) => void;
  onUpdateMilestone: (id: string, updates: Partial<Milestone>) => Promise<any>;
  onOpenAddTask: () => void;
  onEditTask: (task: Task) => void;
  onDeleteTask: (taskId: string) => void;
  onToggleTaskComplete: (task: Task) => void;
}

const MILESTONE_STATUS_OPTIONS: Array<{ key: MilestoneStatus; label: string; color: string }> = [
  { key: 'not_started', label: 'Not Started', color: 'bg-slate-100 text-slate-700' },
  { key: 'in_progress', label: 'In Progress', color: 'bg-blue-100 text-blue-800' },
  { key: 'on_hold', label: 'On Hold', color: 'bg-amber-100 text-amber-800' },
  { key: 'delayed', label: 'Delayed', color: 'bg-rose-100 text-rose-800' },
  { key: 'completed', label: 'Completed', color: 'bg-emerald-100 text-emerald-800' }
];

export const ProjectMilestonesSection: React.FC<ProjectMilestonesSectionProps> = ({
  project,
  milestones,
  tasks,
  activeSubTab,
  onSubTabChange,
  onOpenAddMilestone,
  onEditMilestone,
  onDeleteMilestone,
  onUpdateMilestone,
  onOpenAddTask,
  onEditTask,
  onDeleteTask,
  onToggleTaskComplete
}) => {
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedMilestoneId, setExpandedMilestoneId] = useState<string | null>(null);

  const totalMilestones = milestones.length;
  const completedCount = milestones.filter(
    m => m.status === 'completed' || m.status === 'Completed' || m.progress === 100
  ).length;
  const inProgressCount = milestones.filter(
    m => m.status === 'in_progress' || m.status === 'In Progress'
  ).length;
  const delayedCount = milestones.filter(
    m => m.status === 'delayed' || m.status === 'Delayed'
  ).length;
  const averageProgress =
    totalMilestones > 0
      ? Math.round(milestones.reduce((s, m) => s + (Number(m.progress) || 0), 0) / totalMilestones)
      : 0;

  const handleQuickMarkComplete = async (ms: Milestone) => {
    setUpdatingId(ms.id);
    try {
      await onUpdateMilestone(ms.id, {
        status: 'completed',
        progress: 100,
        actual_date: new Date().toISOString().split('T')[0]
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleQuickProgressAdjust = async (ms: Milestone, newProgress: number) => {
    setUpdatingId(ms.id);
    try {
      const isComplete = newProgress >= 100;
      await onUpdateMilestone(ms.id, {
        progress: newProgress,
        status: isComplete ? 'completed' : newProgress > 0 ? 'in_progress' : 'not_started',
        actual_date: isComplete ? ms.actual_date || new Date().toISOString().split('T')[0] : undefined
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleStatusSelect = async (ms: Milestone, newStatus: MilestoneStatus) => {
    setUpdatingId(ms.id);
    try {
      const isComplete = newStatus === 'completed' || newStatus === 'Completed';
      await onUpdateMilestone(ms.id, {
        status: newStatus,
        progress: isComplete ? 100 : ms.progress === 100 ? 50 : ms.progress,
        actual_date: isComplete ? ms.actual_date || new Date().toISOString().split('T')[0] : undefined
      });
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── 1. SCHEDULE & MILESTONES PROGRESS OVERVIEW ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Stages Done
            </span>
            <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-xs">
              <Flag className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-slate-900 mt-2 tabular-nums">
            {completedCount} <span className="text-xs font-semibold text-slate-400">of {totalMilestones}</span>
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">{averageProgress}% overall execution</span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              Active Stage
            </span>
            <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
              <Clock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-blue-600 mt-2 tabular-nums">
            {inProgressCount} <span className="text-xs font-semibold text-slate-400">in progress</span>
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">Currently on site</span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Completed
            </span>
            <span className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-emerald-600 mt-2 tabular-nums">
            {completedCount} <span className="text-xs font-semibold text-slate-400">stages</span>
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">Inspected &amp; passed</span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
              Schedule Delay
            </span>
            <span className="w-6 h-6 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center">
              <AlertTriangle className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-rose-600 mt-2 tabular-nums">
            {delayedCount} <span className="text-xs font-semibold text-slate-400">delayed</span>
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">Past target date</span>
        </div>
      </div>

      {/* ── 2. SUB-VIEW SEGMENTED SWITCHER ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => onSubTabChange('timeline')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'timeline'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-brand-600" />
            <span>Schedule &amp; Stages</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
              {milestones.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('tasks')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'tasks'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
            <span>Milestone Tasks &amp; Checklist</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
              {tasks.length}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {activeSubTab === 'timeline' && (
            <button
              type="button"
              onClick={onOpenAddMilestone}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Flag className="w-4 h-4 text-brand-400" />
              <span>Add Milestone</span>
            </button>
          )}

          {activeSubTab === 'tasks' && (
            <button
              type="button"
              onClick={onOpenAddTask}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <CheckSquare className="w-4 h-4 text-emerald-400" />
              <span>Add Task</span>
            </button>
          )}
        </div>
      </div>

      {/* ── 3. SUB-VIEW: SCHEDULE & TIMELINE VIEW ── */}
      {activeSubTab === 'timeline' && (
        <div className="space-y-6">
          <GanttChart
            projectId={project.id}
            projectName={project.name}
            startDate={project.startDate}
            deadline={project.deadline}
            milestones={milestones}
            onAddMilestone={onOpenAddMilestone}
          />

          {milestones.length === 0 ? (
            <EmptyState
              icon={Flag}
              title="No execution milestones configured"
              description="Define key stages (e.g. Civil Masonry, Electrical Piping, Woodwork Framing, Painting, Final Handover) to track progress easily."
              actionLabel="Add Milestone"
              onAction={onOpenAddMilestone}
            />
          ) : (
            <div className="space-y-3.5">
              {milestones.map((ms, index) => {
                const isComplete =
                  ms.status === 'completed' || ms.status === 'Completed' || ms.progress === 100;
                const isDelayed = ms.status === 'delayed' || ms.status === 'Delayed';
                const isOnHold = ms.status === 'on_hold' || ms.status === 'On Hold';
                const isInProgress = ms.status === 'in_progress' || ms.status === 'In Progress';

                const statusColor = isComplete
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  : isDelayed
                  ? 'bg-rose-100 text-rose-800 border-rose-200'
                  : isOnHold
                  ? 'bg-amber-100 text-amber-800 border-amber-200'
                  : isInProgress
                  ? 'bg-blue-100 text-blue-800 border-blue-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200';

                const statusLabel = isComplete
                  ? 'Completed'
                  : isDelayed
                  ? 'Delayed'
                  : isOnHold
                  ? 'On Hold'
                  : isInProgress
                  ? 'In Progress'
                  : 'Not Started';

                const milestoneTasks = tasks.filter(
                  t => (t as any).milestone_id === ms.id || (t as any).milestoneId === ms.id
                );
                const completedTasks = milestoneTasks.filter(t => t.status === 'Completed').length;
                const isExpanded = expandedMilestoneId === ms.id;

                return (
                  <div
                    key={ms.id}
                    className={`p-4 rounded-2xl border transition-all ${
                      isComplete
                        ? 'bg-emerald-50/30 border-emerald-200/70'
                        : isDelayed
                        ? 'bg-rose-50/30 border-rose-200/70'
                        : 'bg-white border-slate-200/90 hover:shadow-xs'
                    }`}
                  >
                    {/* Header Row */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
                      <div className="flex items-start gap-3">
                        <span className="w-7 h-7 rounded-xl bg-slate-900 text-white font-extrabold text-xs flex items-center justify-center shrink-0 mt-0.5">
                          {index + 1}
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-extrabold text-sm text-slate-900">{ms.title}</h4>
                            <span
                              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${statusColor}`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          {ms.description && (
                            <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{ms.description}</p>
                          )}
                        </div>
                      </div>

                      {/* Dates and Mark Complete Button (NO "+") */}
                      <div className="flex items-center gap-3">
                        <div className="text-right text-xs">
                          <span className="text-[10px] text-slate-400 font-bold block uppercase tracking-wider">
                            Target Date: {ms.due_date ? formatDate(ms.due_date) : 'Not scheduled'}
                          </span>
                          {ms.actual_date && (
                            <span className="text-[11px] font-bold text-emerald-600 block">
                              Completed: {formatDate(ms.actual_date)}
                            </span>
                          )}
                        </div>

                        {!isComplete && (
                          <button
                            type="button"
                            disabled={updatingId === ms.id}
                            onClick={() => handleQuickMarkComplete(ms)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Mark Done</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar & Quick Adjust */}
                    <div className="space-y-2 pt-2 border-t border-slate-100/80">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-700">Stage Completion:</span>
                          <span className="font-extrabold text-brand-700">{ms.progress}%</span>
                          {milestoneTasks.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedMilestoneId(isExpanded ? null : ms.id)}
                              className="text-[11px] text-slate-500 hover:text-slate-800 flex items-center gap-0.5 font-semibold ml-2 underline cursor-pointer"
                            >
                              {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                              <span>{completedTasks} of {milestoneTasks.length} tasks</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <select
                            value={ms.status}
                            onChange={(e) => handleStatusSelect(ms, e.target.value as MilestoneStatus)}
                            className="px-2 py-0.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 focus:ring-1 focus:ring-brand-500"
                          >
                            <option value="not_started">Status: Not Started</option>
                            <option value="in_progress">Status: In Progress</option>
                            <option value="on_hold">Status: On Hold</option>
                            <option value="delayed">Status: Delayed</option>
                            <option value="completed">Status: Completed</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => onEditMilestone(ms)}
                            className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                            title="Edit Milestone"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Delete milestone "${ms.title}"?`)) onDeleteMilestone(ms.id);
                            }}
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="Delete Milestone"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <ProgressBar value={ms.progress} height="sm" />

                      <div className="flex items-center gap-1 pt-0.5">
                        <span className="text-[11px] text-slate-400 font-semibold mr-1">Quick adjust:</span>
                        {[25, 50, 75, 100].map(pct => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => handleQuickProgressAdjust(ms, pct)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                              ms.progress === pct
                                ? 'bg-brand-600 text-white border-brand-600'
                                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>

                      {/* Expandable tasks under this milestone */}
                      {isExpanded && milestoneTasks.length > 0 && (
                        <div className="mt-3 p-3 bg-slate-50 rounded-xl space-y-2 border border-slate-200">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Milestone Action Items
                          </span>
                          <div className="space-y-1.5">
                            {milestoneTasks.map(t => (
                              <div
                                key={t.id}
                                className="flex items-center justify-between text-xs p-1.5 bg-white rounded-lg border border-slate-200/80"
                              >
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => onToggleTaskComplete(t)}
                                    className="cursor-pointer"
                                  >
                                    {t.status === 'Completed' ? (
                                      <CheckSquare className="w-4 h-4 text-emerald-600" />
                                    ) : (
                                      <Square className="w-4 h-4 text-slate-400" />
                                    )}
                                  </button>
                                  <span
                                    className={`font-semibold ${
                                      t.status === 'Completed'
                                        ? 'line-through text-slate-400'
                                        : 'text-slate-800'
                                    }`}
                                  >
                                    {t.title}
                                  </span>
                                </div>
                                <span className="text-[10px] font-bold text-slate-400">
                                  {t.due_date ? formatDate(t.due_date) : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── 4. SUB-VIEW: TASKS & SITE CHECKLIST ── */}
      {activeSubTab === 'tasks' && (
        <div className="space-y-4">
          {tasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No checklist tasks created for this project"
              description="Break milestones down into actionable on-site tasks, assign tradesmen or supervisors, and track completion."
              actionLabel="Add Task"
              onAction={onOpenAddTask}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-card divide-y divide-slate-100 overflow-hidden">
              {tasks.map((task) => {
                const isCompleted = task.status === 'Completed';

                return (
                  <div
                    key={task.id}
                    className={`p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors ${
                      isCompleted ? 'bg-slate-50/40' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => onToggleTaskComplete(task)}
                        className="mt-0.5 text-slate-400 hover:text-emerald-600 transition-colors cursor-pointer shrink-0"
                      >
                        {isCompleted ? (
                          <CheckSquare className="w-5 h-5 text-emerald-600" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-400" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <span
                          className={`text-xs sm:text-sm font-bold block ${
                            isCompleted ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {task.title}
                        </span>
                        {task.description && (
                          <p className="text-xs text-slate-500 mt-0.5 truncate">{task.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          {task.due_date && (
                            <span className="text-[10px] text-slate-400 flex items-center gap-1 font-semibold">
                              <Calendar className="w-3 h-3" />
                              <span>Due {formatDate(task.due_date)}</span>
                            </span>
                          )}
                          {task.priority && (
                            <span
                              className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded ${
                                task.priority === 'High'
                                  ? 'bg-rose-100 text-rose-800'
                                  : task.priority === 'Medium'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {task.priority} Priority
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditTask(task)}
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                        title="Edit Task"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Delete task "${task.title}"?`)) onDeleteTask(task.id);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        title="Delete Task"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
