// ==============================================================================
// APNI ESTATE INTERIORS - PROJECT MILESTONE & SCHEDULE CALENDAR
// Interactive Monthly Grid, Stage Checkpoints, Date Filter & Minimal Cognitive Load
// ==============================================================================

import React, { useState, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Flag,
  CheckSquare,
  Edit2,
  Trash2
} from 'lucide-react';
import { Milestone, Task, MilestoneStatus } from '../../types';
import { formatDate } from '../../utils/formatters';
import { ProgressBar } from '../common/ProgressBar';

interface ProjectMilestoneCalendarProps {
  milestones: Milestone[];
  tasks: Task[];
  onOpenAddMilestone?: (targetDate?: string) => void;
  onEditMilestone?: (milestone: Milestone) => void;
  onDeleteMilestone?: (milestoneId: string) => void;
  onUpdateMilestone?: (id: string, updates: Partial<Milestone>) => Promise<any>;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const ProjectMilestoneCalendar: React.FC<ProjectMilestoneCalendarProps> = ({
  milestones,
  tasks,
  onOpenAddMilestone,
  onEditMilestone,
  onDeleteMilestone,
  onUpdateMilestone
}) => {
  // Determine initial calendar month based on earliest active milestone or today
  const initialDate = useMemo(() => {
    const activeMs = milestones.find(m => m.due_date && m.status !== 'completed');
    if (activeMs?.due_date) {
      const d = new Date(activeMs.due_date);
      if (!isNaN(d.getTime())) return d;
    }
    return new Date();
  }, [milestones]);

  const [currentYear, setCurrentYear] = useState(initialDate.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(initialDate.getMonth());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const todayStr = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }, []);

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  const handleToday = () => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth());
    setSelectedDateStr(todayStr);
  };

  // Build calendar matrix (42 cells: 6 weeks x 7 days)
  const calendarCells = useMemo(() => {
    const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay();
    const daysInCurrentMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(currentYear, currentMonth, 0).getDate();

    const cells: Array<{
      dayNumber: number;
      dateStr: string;
      isCurrentMonth: boolean;
      isToday: boolean;
      isSelected: boolean;
      milestones: Milestone[];
      tasks: Task[];
    }> = [];

    // Previous month filler days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const prevMonth = currentMonth === 0 ? 11 : currentMonth - 1;
      const prevYear = currentMonth === 0 ? currentYear - 1 : currentYear;
      const dateStr = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      cells.push({
        dayNumber: dayNum,
        dateStr,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDateStr,
        milestones: [],
        tasks: []
      });
    }

    // Current month days
    for (let dayNum = 1; dayNum <= daysInCurrentMonth; dayNum++) {
      const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;

      // Find matching milestones
      const dayMilestones = milestones.filter(m => {
        if (!m.due_date) return false;
        // Exact due date match or within start & due range
        if (m.due_date === dateStr) return true;
        if (m.start_date && m.due_date) {
          return dateStr >= m.start_date && dateStr <= m.due_date;
        }
        return false;
      });

      // Find matching tasks
      const dayTasks = tasks.filter(t => {
        const d = t.due_date || (t as any).dueDate;
        return d === dateStr;
      });

      cells.push({
        dayNumber: dayNum,
        dateStr,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDateStr,
        milestones: dayMilestones,
        tasks: dayTasks
      });
    }

    // Next month filler days to complete rows (up to multiple of 7, min 35)
    const remaining = (7 - (cells.length % 7)) % 7;
    const totalTarget = cells.length + remaining < 35 ? cells.length + remaining + 7 : cells.length + remaining;
    let nextDay = 1;
    while (cells.length < totalTarget) {
      const nextMonth = currentMonth === 11 ? 0 : currentMonth + 1;
      const nextYear = currentMonth === 11 ? currentYear + 1 : currentYear;
      const dateStr = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-${String(nextDay).padStart(2, '0')}`;
      cells.push({
        dayNumber: nextDay,
        dateStr,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDateStr,
        milestones: [],
        tasks: []
      });
      nextDay++;
    }

    return cells;
  }, [currentYear, currentMonth, todayStr, selectedDateStr, milestones, tasks]);

  // Milestones to display in the list below calendar
  const activeDisplayMilestones = useMemo(() => {
    if (selectedDateStr) {
      return milestones.filter(m => {
        if (!m.due_date) return false;
        if (m.due_date === selectedDateStr) return true;
        if (m.start_date && m.due_date) {
          return selectedDateStr >= m.start_date && selectedDateStr <= m.due_date;
        }
        return false;
      });
    }
    // Show all milestones relevant to the active calendar month
    return milestones.filter(m => {
      if (!m.due_date) return true;
      const [y, mth] = m.due_date.split('-').map(Number);
      return y === currentYear && mth === currentMonth + 1;
    });
  }, [selectedDateStr, milestones, currentYear, currentMonth]);

  const handleQuickMarkComplete = async (ms: Milestone) => {
    if (!onUpdateMilestone) return;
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

  const handleQuickProgressAdjust = async (ms: Milestone, pct: number) => {
    if (!onUpdateMilestone) return;
    setUpdatingId(ms.id);
    try {
      const isDone = pct >= 100;
      await onUpdateMilestone(ms.id, {
        progress: pct,
        status: isDone ? 'completed' : pct > 0 ? 'in_progress' : 'not_started',
        actual_date: isDone ? ms.actual_date || new Date().toISOString().split('T')[0] : undefined
      });
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* ── 1. CALENDAR CONTROLS & HEADER ── */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center font-bold">
              <CalendarIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                {MONTH_NAMES[currentMonth]} {currentYear}
              </h3>
              <span className="text-[11px] text-slate-400 font-medium">
                {milestones.length} stages scheduled across timeline
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToday}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Today
            </button>
            <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-white">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Previous month"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="w-[1px] h-4 bg-slate-200" />
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Next month"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            {onOpenAddMilestone && (
              <button
                type="button"
                onClick={() => onOpenAddMilestone(selectedDateStr || undefined)}
                className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all shadow-xs cursor-pointer ml-1"
              >
                Add Milestone
              </button>
            )}
          </div>
        </div>

        {/* ── 2. SEVEN-DAY CALENDAR GRID ── */}
        <div className="mt-4 border border-slate-200/80 rounded-xl overflow-hidden bg-white">
          {/* Day of week headers */}
          <div className="grid grid-cols-7 bg-slate-50/90 border-b border-slate-200/80 text-center py-2">
            {DAY_NAMES.map((d, idx) => (
              <span
                key={d}
                className={`text-[11px] font-bold uppercase tracking-wider ${
                  idx === 0 || idx === 6 ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                {d}
              </span>
            ))}
          </div>

          {/* Date cells grid */}
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {calendarCells.map((cell, idx) => {
              const hasMilestones = cell.milestones.length > 0;
              const hasTasks = cell.tasks.length > 0;

              return (
                <div
                  key={idx}
                  onClick={() => setSelectedDateStr(cell.dateStr)}
                  className={`min-h-[84px] sm:min-h-[96px] p-1.5 flex flex-col justify-between transition-colors cursor-pointer select-none ${
                    !cell.isCurrentMonth
                      ? 'bg-slate-50/40 text-slate-300'
                      : cell.isSelected
                      ? 'bg-brand-50/50 ring-2 ring-brand-500 ring-inset z-10'
                      : 'hover:bg-slate-50/70 text-slate-800'
                  }`}
                >
                  {/* Date Number Header */}
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-bold inline-flex items-center justify-center w-6 h-6 rounded-full ${
                        cell.isToday
                          ? 'bg-brand-600 text-white shadow-2xs font-extrabold'
                          : cell.isSelected
                          ? 'bg-slate-900 text-white'
                          : !cell.isCurrentMonth
                          ? 'text-slate-400'
                          : 'text-slate-700'
                      }`}
                    >
                      {cell.dayNumber}
                    </span>

                    {/* Small dot indicators */}
                    <div className="flex items-center gap-0.5">
                      {hasMilestones && (
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
                      )}
                      {hasTasks && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                      )}
                    </div>
                  </div>

                  {/* Scheduled Milestone Pills */}
                  <div className="space-y-1 my-1 overflow-hidden">
                    {cell.milestones.slice(0, 2).map((m) => {
                      const isDone = m.status === 'completed' || m.status === 'Completed' || m.progress === 100;
                      const isDelay = m.status === 'delayed' || m.status === 'Delayed';
                      const badgeColor = isDone
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                        : isDelay
                        ? 'bg-rose-100 text-rose-800 border-rose-200'
                        : 'bg-blue-100 text-blue-800 border-blue-200';

                      return (
                        <div
                          key={m.id}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold truncate border flex items-center gap-1 ${badgeColor}`}
                          title={`${m.title} (${m.progress}%)`}
                        >
                          <Flag className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{m.title}</span>
                        </div>
                      );
                    })}

                    {cell.milestones.length > 2 && (
                      <span className="text-[9px] font-bold text-slate-500 block text-right">
                        +{cell.milestones.length - 2} more
                      </span>
                    )}

                    {/* Task chips if space allows */}
                    {cell.milestones.length === 0 && cell.tasks.slice(0, 1).map(t => (
                      <div
                        key={t.id}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium truncate bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1"
                        title={t.title}
                      >
                        <CheckSquare className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                        <span className="truncate">{t.title}</span>
                      </div>
                    ))}
                  </div>

                  <div />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── 3. FILTERED STAGES FOR SELECTED DATE / ACTIVE MONTH ── */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-900">
              {selectedDateStr ? (
                <>Scheduled on {formatDate(selectedDateStr)}</>
              ) : (
                <>Stages in {MONTH_NAMES[currentMonth]} {currentYear}</>
              )}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
              {activeDisplayMilestones.length}
            </span>
          </div>

          {selectedDateStr && (
            <button
              type="button"
              onClick={() => setSelectedDateStr(null)}
              className="text-[11px] font-bold text-brand-600 hover:text-brand-700 underline cursor-pointer"
            >
              Show all month stages
            </button>
          )}
        </div>

        {activeDisplayMilestones.length === 0 ? (
          <div className="text-center py-6 text-slate-400 text-xs">
            No milestones scheduled for this date. Click &quot;Add Milestone&quot; above to set a stage.
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeDisplayMilestones.map((ms, index) => {
              const isDone = ms.status === 'completed' || ms.status === 'Completed' || ms.progress === 100;
              const isDelay = ms.status === 'delayed' || ms.status === 'Delayed';

              return (
                <div
                  key={ms.id}
                  className={`p-3 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isDone
                      ? 'bg-emerald-50/40 border-emerald-200/80'
                      : isDelay
                      ? 'bg-rose-50/40 border-rose-200/80'
                      : 'bg-slate-50/50 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-slate-900 text-white font-extrabold text-[11px] flex items-center justify-center shrink-0">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                          {ms.title}
                        </span>
                        <span
                          className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                            isDone
                              ? 'bg-emerald-100 text-emerald-800'
                              : isDelay
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {ms.status.replace('_', ' ')}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 block font-medium">
                        Target: {ms.due_date ? formatDate(ms.due_date) : 'Pending'}
                      </span>
                    </div>
                  </div>

                  {/* Actions & Fast Progress adjustment */}
                  <div className="flex items-center justify-end gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                      {[25, 50, 75, 100].map(pct => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handleQuickProgressAdjust(ms, pct)}
                          disabled={updatingId === ms.id}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                            ms.progress === pct
                              ? 'bg-brand-600 text-white border-brand-600'
                              : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>

                    {!isDone && (
                      <button
                        type="button"
                        onClick={() => handleQuickMarkComplete(ms)}
                        disabled={updatingId === ms.id}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Done</span>
                      </button>
                    )}

                    {onEditMilestone && (
                      <button
                        type="button"
                        onClick={() => onEditMilestone(ms)}
                        className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                        title="Edit Milestone"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {onDeleteMilestone && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Delete milestone "${ms.title}"?`)) onDeleteMilestone(ms.id);
                        }}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                        title="Delete Milestone"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
