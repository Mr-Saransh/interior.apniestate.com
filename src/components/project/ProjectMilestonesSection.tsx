// ==============================================================================
// APNI ESTATE INTERIORS - PROJECT MILESTONES & SCHEDULE SECTION
// Interactive Calendar Grid, Stage Progression, Task Checklists (Minimal Cognitive Load)
// ==============================================================================

import React, { useState } from 'react';
import {
  Flag,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calendar as CalendarIcon,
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
import { ProjectMilestoneCalendar } from './ProjectMilestoneCalendar';

interface ProjectMilestonesSectionProps {
  project: Project;
  milestones: Milestone[];
  dailyUpdates?: any[];
  tasks: Task[];
  activeSubTab: 'calendar' | 'timeline' | 'tasks';
  onSubTabChange: (tab: 'calendar' | 'timeline' | 'tasks') => void;
  onOpenAddMilestone: (targetDate?: string) => void;
  onEditMilestone: (milestone: Milestone) => void;
  onDeleteMilestone: (milestoneId: string) => void;
  onUpdateMilestone: (id: string, updates: Partial<Milestone>) => Promise<any>;
  onOpenAddTask: () => void;
  onEditTask: (task: Task) => void;
  onDeleteTask: (taskId: string) => void;
  onToggleTaskComplete: (task: Task) => void;
}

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
    <div className="space-y-5">
      {/* ── 1. MINIMAL EXECUTIVE HEADER & METRICS (LOW COGNITIVE LOAD) ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
            <Flag className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-900">Project Schedule &amp; Stages</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800">
                {averageProgress}% Execution
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 font-medium mt-0.5">
              <span>{completedCount} of {totalMilestones} Completed</span>
              <span>•</span>
              <span className="text-blue-600 font-semibold">{inProgressCount} Active</span>
              {delayedCount > 0 && (
                <>
                  <span>•</span>
                  <span className="text-rose-600 font-semibold">{delayedCount} Delayed</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* View Switcher & Action */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => onSubTabChange('calendar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'calendar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5 text-brand-600" />
              <span>Calendar</span>
            </button>

            <button
              type="button"
              onClick={() => onSubTabChange('timeline')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'timeline'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>Stage List</span>
            </button>

            <button
              type="button"
              onClick={() => onSubTabChange('tasks')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'tasks'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
              <span>Tasks ({tasks.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenAddMilestone()}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Flag className="w-4 h-4 text-brand-400" />
            <span>Add Milestone</span>
          </button>
        </div>
      </div>

      {/* ── 2. SUB-VIEW: INTERACTIVE MONTHLY CALENDAR (DEFAULT) ── */}
      {activeSubTab === 'calendar' && (
        <ProjectMilestoneCalendar
          milestones={milestones}
          tasks={tasks}
          onOpenAddMilestone={(dateStr) => onOpenAddMilestone(dateStr)}
          onEditMilestone={onEditMilestone}
          onDeleteMilestone={onDeleteMilestone}
          onUpdateMilestone={onUpdateMilestone}
        />
      )}

      {/* ── 3. SUB-VIEW: STAGES LIST & GANTT ── */}
      {activeSubTab === 'timeline' && (
        <div className="space-y-5">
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
              description="Define key stages (e.g. Civil Masonry, Electrical, Woodwork, Painting, Handover) to track schedule."
              actionLabel="Add Milestone"
              onAction={() => onOpenAddMilestone()}
            />
          ) : (
            <div className="space-y-3">
              {milestones.map((ms, index) => {
                const isComplete =
                  ms.status === 'completed' || ms.status === 'Completed' || ms.progress === 100;
                const isDelayed = ms.status === 'delayed' || ms.status === 'Delayed';
                const isInProgress = ms.status === 'in_progress' || ms.status === 'In Progress';

                const milestoneTasks = tasks.filter(
                  t => (t as any).milestone_id === ms.id || (t as any).milestoneId === ms.id
                );
                const isExpanded = expandedMilestoneId === ms.id;

                return (
                  <div
                    key={ms.id}
                    className={`p-3.5 sm:p-4 rounded-2xl border transition-all ${
                      isComplete
                        ? 'bg-emerald-50/20 border-emerald-200/60'
                        : isDelayed
                        ? 'bg-rose-50/20 border-rose-200/60'
                        : 'bg-white border-slate-200 hover:shadow-xs'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-xl bg-slate-900 text-white font-extrabold text-xs flex items-center justify-center shrink-0">
                          {index + 1}
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-sm text-slate-900">{ms.title}</h4>
                            <span
                              className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                                isComplete
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : isDelayed
                                  ? 'bg-rose-100 text-rose-800'
                                  : isInProgress
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {ms.status.replace('_', ' ')}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-400 font-medium">
                            Due: {ms.due_date ? formatDate(ms.due_date) : 'Unscheduled'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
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

                        <button
                          type="button"
                          onClick={() => onEditMilestone(ms)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Delete milestone "${ms.title}"?`)) onDeleteMilestone(ms.id);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                        <span>Completion: {ms.progress}%</span>
                        <div className="flex items-center gap-1">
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
                      </div>
                      <ProgressBar value={ms.progress} height="sm" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── 4. SUB-VIEW: SITE TASKS CHECKLIST ── */}
      {activeSubTab === 'tasks' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700">
              Checklist Items ({tasks.filter(t => t.status === 'Completed').length} of {tasks.length} Completed)
            </span>
            <button
              type="button"
              onClick={onOpenAddTask}
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
              <span>Add Task</span>
            </button>
          </div>

          {tasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No checklist tasks created"
              description="Break stages down into quick on-site tasks."
              actionLabel="Add Task"
              onAction={onOpenAddTask}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs">
              {tasks.map((task) => {
                const isCompleted = task.status === 'Completed';

                return (
                  <div
                    key={task.id}
                    className={`p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors ${
                      isCompleted ? 'bg-slate-50/40' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => onToggleTaskComplete(task)}
                        className="text-slate-400 hover:text-emerald-600 transition-colors cursor-pointer shrink-0"
                      >
                        {isCompleted ? (
                          <CheckSquare className="w-5 h-5 text-emerald-600" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-400" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <span
                          className={`text-xs sm:text-sm font-semibold block truncate ${
                            isCompleted ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {task.title}
                        </span>
                        {task.due_date && (
                          <span className="text-[10px] text-slate-400 font-medium">
                            Due {formatDate(task.due_date)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditTask(task)}
                        className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                        title="Edit Task"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Delete task "${task.title}"?`)) onDeleteTask(task.id);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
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
