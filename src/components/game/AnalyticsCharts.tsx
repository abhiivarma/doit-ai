'use client';

import { useSyncExternalStore } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const EMPTY_SUBSCRIBE = () => () => {};

export interface TopicAccuracyDatum {
  name: string;
  accuracy: number;
  minutes: number;
}

export function AnalyticsCharts({ data }: { data: TopicAccuracyDatum[] }) {
  const mounted = useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => true,
    () => false
  );

  const hasActivity = data.some((d) => d.accuracy > 0 || d.minutes > 0);
  if (data.length === 0 || !hasActivity) {
    return (
      <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 text-center text-sm text-[#8A8F98]">
        Complete at least one focus block or recall check to view topic accuracy and time charts.
      </div>
    );
  }

  return (
    <div className="grid lg:grid-cols-2 gap-4 min-w-0">
      <div className="min-w-0 rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
        <div className="min-w-0">
          <h3 className="font-heading text-sm font-semibold text-[#F7F8F8]">
            Recall Accuracy by Topic (%)
          </h3>
          <p className="text-xs text-[#8A8F98]">Verified evidence scores vs. planned topics</p>
        </div>
        <div className="h-56 w-full min-w-0">
          {mounted ? (
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={224} initialDimension={{ width: 320, height: 224 }}>
              <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#18191A" vertical={false} />
                <XAxis dataKey="name" stroke="#8A8F98" fontSize={11} tickLine={false} />
                <YAxis width={36} domain={[0, 100]} stroke="#8A8F98" fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#141516',
                    borderColor: '#23252A',
                    borderRadius: 8,
                    color: '#F7F8F8',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="accuracy" name="Recall %" fill="#5E6AD2" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full rounded-[8px] bg-[#141516]/60" />
          )}
        </div>
      </div>

      <div className="min-w-0 rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
        <div className="min-w-0">
          <h3 className="font-heading text-sm font-semibold text-[#F7F8F8]">
            Verified Focus Time by Topic (min)
          </h3>
          <p className="text-xs text-[#8A8F98]">Actual active minutes measured on monotonic clock</p>
        </div>
        <div className="h-56 w-full min-w-0">
          {mounted ? (
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={224} initialDimension={{ width: 320, height: 224 }}>
              <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#18191A" vertical={false} />
                <XAxis dataKey="name" stroke="#8A8F98" fontSize={11} tickLine={false} />
                <YAxis width={36} stroke="#8A8F98" fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#141516',
                    borderColor: '#23252A',
                    borderRadius: 8,
                    color: '#F7F8F8',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="minutes" name="Focus Min" fill="#27A644" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full rounded-[8px] bg-[#141516]/60" />
          )}
        </div>
      </div>
    </div>
  );
}
