'use client';

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

export interface TopicAccuracyDatum {
  name: string;
  accuracy: number;
  minutes: number;
}

export function AnalyticsCharts({ data }: { data: TopicAccuracyDatum[] }) {
  if (data.length === 0) {
    return (
      <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 text-center text-sm text-[#8A8F98]">
        Complete at least one focus block or recall check to view charts.
      </div>
    );
  }

  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
        <div>
          <h3 className="font-heading text-sm font-semibold text-[#F7F8F8]">
            Recall Accuracy by Topic (%)
          </h3>
          <p className="text-xs text-[#8A8F98]">Verified evidence scores vs. planned topics</p>
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#18191A" vertical={false} />
              <XAxis dataKey="name" stroke="#8A8F98" fontSize={11} tickLine={false} />
              <YAxis domain={[0, 100]} stroke="#8A8F98" fontSize={11} tickLine={false} />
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
        </div>
      </div>

      <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
        <div>
          <h3 className="font-heading text-sm font-semibold text-[#F7F8F8]">
            Verified Focus Time by Topic (min)
          </h3>
          <p className="text-xs text-[#8A8F98]">Actual active minutes measured on monotonic clock</p>
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#18191A" vertical={false} />
              <XAxis dataKey="name" stroke="#8A8F98" fontSize={11} tickLine={false} />
              <YAxis stroke="#8A8F98" fontSize={11} tickLine={false} />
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
        </div>
      </div>
    </div>
  );
}
