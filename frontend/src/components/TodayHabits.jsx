import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import habitsService from "../services/habitsService";
import HabitHistorySummary from "./HabitHistorySummary";
import HabitHeatmap from "./HabitHeatmap";
import { notify } from "../core/toast";
import { getApiErrorMessage } from "../core/apiError";
import { isHabitScheduledForDate } from "../utils/habitSchedule";

function compareHabitsByPriority(a, b) {
  const aDone = a.stats?.today_completed ?? false;
  const bDone = b.stats?.today_completed ?? false;

  if (aDone !== bDone) {
    return aDone ? 1 : -1;
  }

  const aStreak = a.stats?.current_streak ?? 0;
  const bStreak = b.stats?.current_streak ?? 0;

  return bStreak - aStreak;
}

function sortHabitsBySchedule(habits) {
  return [...habits].sort((a, b) => {
    const aStartTime = a.start_time?.slice(0, 5) ?? "";
    const bStartTime = b.start_time?.slice(0, 5) ?? "";

    if (aStartTime !== bStartTime) {
      if (!aStartTime) return 1;
      if (!bStartTime) return -1;
      return aStartTime.localeCompare(bStartTime);
    }

    return compareHabitsByPriority(a, b);
  });
}

function formatTimeRange(startTime, endTime) {
  if (!startTime) return "Sem horário";
  const start = startTime.slice(0, 5);
  const end = endTime ? endTime.slice(0, 5) : null;
  return end ? `${start}–${end}` : start;
}

function isHabitForToday(habit) {
  return isHabitScheduledForDate(habit, new Date());
}

export default function TodayHabits({ onHabitToggled }) {
  const [habits, setHabits] = useState([]);
  const [loadingHabits, setLoadingHabits] = useState(true);
  const [togglingHabitId, setTogglingHabitId] = useState(null);

  useEffect(() => {
    async function loadHabits() {
      try {
        const data = await habitsService.list({ include_stats: true });
        setHabits(data);
      } catch (err) {
        notify.error(getApiErrorMessage(err, "Erro ao carregar hábitos"));
      } finally {
        setLoadingHabits(false);
      }
    }

    loadHabits();
  }, []);

  async function handleToggleHabit(habitId) {
    setTogglingHabitId(habitId);

    try {
      const result = await habitsService.toggle(habitId);

      setHabits((prev) =>
        prev.map((habit) =>
          habit.id === habitId ? { ...habit, stats: result.stats } : habit,
        ),
      );
      onHabitToggled?.(habitId);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      if (detail === "Habit is before scheduled time") {
        const habit = habits.find((item) => item.id === habitId);
        const startLabel = habit?.start_time
          ? habit.start_time.slice(0, 5)
          : "o horário definido";
        notify.error(
          `Esse hábito só pode ser marcado a partir de ${startLabel}.`,
        );
      } else {
        notify.error(getApiErrorMessage(err, "Erro ao atualizar hábito"));
      }
    } finally {
      setTogglingHabitId(null);
    }
  }

  const todayHabits = sortHabitsBySchedule(habits.filter(isHabitForToday));

  return (
    <div>
      <h2 className="text-2xl font-bold mb-4">📅 Seus hábitos</h2>

      {loadingHabits ? (
        <p className="themed-muted">Carregando hábitos…</p>
      ) : todayHabits.length === 0 ? (
        <p className="themed-muted">
          Você não possui hábitos programados para hoje.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {todayHabits.map((habit) => {
            const completed = habit.stats?.today_completed;
            const isToggling = togglingHabitId === habit.id;

            return (
              <div
                key={habit.id}
                className="border themed-border rounded-lg p-4 themed-card hover:shadow-md transition"
              >
                {/* Título */}
                <Link
                  to={`/habits/${habit.id}/edit`}
                  className="text-lg font-semibold themed-link hover:underline"
                >
                  {habit.title}
                </Link>

                <div className="text-xs themed-muted mt-1">
                  ⏰ {formatTimeRange(habit.start_time, habit.end_time)}
                </div>

                {/* Badge pendente */}
                {!completed && (
                  <div className="text-xs text-red-500 font-medium mt-1">
                    • pendente hoje
                  </div>
                )}

                {/* Resumo */}
                <div className="mt-2">
                  <HabitHistorySummary habit={habit} />
                </div>

                {/* Heatmap binário */}
                <div className="mt-3">
                  <div className="text-xs themed-muted mb-1">
                    Últimos 30 dias
                  </div>
                  <HabitHeatmap
                    key={`${habit.id}-${completed ? "done" : "pending"}`}
                    habitId={habit.id}
                    days={30}
                  />
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={() => handleToggleHabit(habit.id)}
                    disabled={isToggling}
                    className={`
                      inline-flex items-center justify-center rounded-lg px-3 py-2 text-sm font-medium transition
                      ${
                        completed
                          ? "bg-green-600 text-white hover:bg-green-700"
                          : "bg-blue-600 text-white hover:bg-blue-700"
                      }
                      ${isToggling ? "cursor-not-allowed opacity-60" : ""}
                    `}
                  >
                    {isToggling
                      ? "Salvando..."
                      : completed
                        ? "Feito hoje"
                        : "Marcar como feito"}
                  </button>

                  <Link
                    to={`/habits/${habit.id}/edit`}
                    className="themed-muted text-sm hover:text-blue-600 hover:underline"
                  >
                    Ver histórico →
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
