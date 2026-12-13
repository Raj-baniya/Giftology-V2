import { useId } from 'react';
import { Clock, CalendarClock } from 'lucide-react';
import { describeIstCron } from '../lib/automationSchemas';

export interface SchedulePickerInputProps {
  value: string;
  onChange: (cron: string) => void;
  id?: string;
  disabled?: boolean;
}

interface SchedulePreset {
  label: string;
  cron: string;
}

const SCHEDULE_PRESETS: readonly SchedulePreset[] = [
  { label: 'Every 5 minutes', cron: '*/5 * * * *' },
  { label: 'Every hour', cron: '0 * * * *' },
  { label: 'Daily 9:00 PM IST', cron: '0 21 * * *' },
  { label: 'Weekends 10:00 AM IST', cron: '0 10 * * 0,6' },
  { label: 'Monday 9:00 AM IST', cron: '0 9 * * 1' },
];

const WEEKDAYS: ReadonlyArray<{ value: number; short: string; label: string }> = [
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
  { value: 0, short: 'Sun', label: 'Sunday' },
];

function parseTimeAndDays(cron: string): {
  hour: number;
  minute: number;
  selectedDays: number[];
} {
  const parts = cron.trim().split(/\s+/);
  const minRaw = parts[0] ?? '0';
  const hourRaw = parts[1] ?? '21';
  const dowRaw = parts[4] ?? '*';

  const parsedMinute = /^\d+$/.test(minRaw) ? Number(minRaw) : 0;
  const parsedHour = /^\d+$/.test(hourRaw) ? Number(hourRaw) : 21;
  const minute = parsedMinute >= 0 && parsedMinute <= 59 ? parsedMinute : 0;
  const hour = parsedHour >= 0 && parsedHour <= 23 ? parsedHour : 21;

  let selectedDays: number[] = [0, 1, 2, 3, 4, 5, 6];
  if (dowRaw === '1-5') {
    selectedDays = [1, 2, 3, 4, 5];
  } else if (dowRaw === '0,6' || dowRaw === '6,0') {
    selectedDays = [0, 6];
  } else if (/^[0-7](?:,[0-7])*$/.test(dowRaw)) {
    selectedDays = Array.from(
      new Set(
        dowRaw.split(',').map((d) => {
          const n = Number(d);
          return n === 7 ? 0 : n;
        }),
      ),
    );
  }

  return { hour, minute, selectedDays };
}

function buildCronFromTimeAndDays(
  hour: number,
  minute: number,
  days: number[],
): string {
  const uniqueDays = Array.from(new Set(days)).sort((a, b) => a - b);
  let dowField = '*';
  if (uniqueDays.length > 0 && uniqueDays.length < 7) {
    const key = uniqueDays.join(',');
    if (key === '1,2,3,4,5') {
      dowField = '1-5';
    } else {
      dowField = key;
    }
  }
  return `${minute} ${hour} * * ${dowField}`;
}

export function SchedulePickerInput({
  value,
  onChange,
  id,
  disabled = false,
}: SchedulePickerInputProps) {
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const effectiveCron = value.trim() || '0 21 * * *';
  const { hour, minute, selectedDays } = parseTimeAndDays(effectiveCron);

  const timeValue = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const humanSummary = describeIstCron(effectiveCron);

  const handleTimeChange = (nextTime: string) => {
    const [hStr, mStr] = nextTime.split(':');
    const nextHour = Number(hStr);
    const nextMinute = Number(mStr);
    if (
      Number.isInteger(nextHour) &&
      Number.isInteger(nextMinute) &&
      nextHour >= 0 &&
      nextHour <= 23 &&
      nextMinute >= 0 &&
      nextMinute <= 59
    ) {
      onChange(buildCronFromTimeAndDays(nextHour, nextMinute, selectedDays));
    }
  };

  const toggleWeekday = (dayValue: number) => {
    const exists = selectedDays.includes(dayValue);
    let nextDays: number[];
    if (exists) {
      nextDays = selectedDays.filter((d) => d !== dayValue);
      if (nextDays.length === 0) {
        nextDays = [dayValue];
      }
    } else {
      nextDays = [...selectedDays, dayValue];
    }
    onChange(buildCronFromTimeAndDays(hour, minute, nextDays));
  };

  return (
    <div className="space-y-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
      {/* Presets */}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Quick IST Presets
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
            <Clock className="h-3 w-3 text-slate-500" aria-hidden="true" />
            Asia/Kolkata (IST)
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SCHEDULE_PRESETS.map((preset) => {
            const isSelected = effectiveCron === preset.cron;
            return (
              <button
                key={preset.cron}
                type="button"
                disabled={disabled}
                onClick={() => onChange(preset.cron)}
                aria-pressed={isSelected}
                className={[
                  'min-h-[44px] sm:min-h-[34px] rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]',
                  'disabled:pointer-events-none disabled:opacity-50',
                  isSelected
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
                ].join(' ')}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Time + Day-of-week selector */}
      <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-3 sm:grid-cols-[160px_1fr]">
        <div>
          <label
            htmlFor={`${baseId}-time`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Time (IST)
          </label>
          <input
            id={`${baseId}-time`}
            type="time"
            disabled={disabled}
            value={timeValue}
            onChange={(e) => handleTimeChange(e.target.value)}
            className="min-h-[44px] sm:min-h-[38px] w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-[16px] sm:text-xs font-medium tabular-nums text-[#0F172A] focus:border-[#0F172A] focus:outline-none focus:ring-1 focus:ring-[#0F172A]"
          />
        </div>

        <div>
          <span className="mb-1 block text-xs font-medium text-slate-700">
            Days of Week
          </span>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((day) => {
              const active = selectedDays.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleWeekday(day.value)}
                  aria-label={day.label}
                  aria-pressed={active}
                  className={[
                    'min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[40px] rounded-md border px-2 text-xs font-medium transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]',
                    'disabled:pointer-events-none disabled:opacity-50',
                    active
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-slate-300',
                  ].join(' ')}
                >
                  {day.short}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Custom 5-field Cron Input + Live IST Description */}
      <div className="grid grid-cols-1 gap-2 border-t border-[#E2E8F0] pt-3 sm:grid-cols-[200px_1fr] sm:items-end">
        <div>
          <label
            htmlFor={`${baseId}-cron`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            5-field Cron (IST)
          </label>
          <input
            id={`${baseId}-cron`}
            type="text"
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="0 21 * * *"
            spellCheck={false}
            autoComplete="off"
            className="min-h-[44px] sm:min-h-[38px] w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 font-mono text-[16px] sm:text-xs tabular-nums text-[#0F172A] focus:border-[#0F172A] focus:outline-none focus:ring-1 focus:ring-[#0F172A]"
          />
        </div>

        <div className="flex min-h-[38px] items-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A]">
          <CalendarClock
            className="h-4 w-4 shrink-0 text-slate-500"
            aria-hidden="true"
          />
          <span className="font-medium">{humanSummary}</span>
        </div>
      </div>
    </div>
  );
}
